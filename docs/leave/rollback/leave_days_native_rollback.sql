-- Rollback for the leave-in-days change (leave_days_native). Run as ONE transaction.
-- It removes what that change added and puts the nine replaced functions back exactly as they were. Data held only in the new
-- columns and tables (days, leave types, dates of birth, service dates, checklists, written policy versions) is lost; leave
-- requests, periods, hours and sickness records themselves are kept. Files in the leave-policies store are not touched.
drop policy if exists "Leave policy files: authorised people read" on storage.objects;
drop policy if exists "Leave policy files: Owner/Admins upload" on storage.objects;
drop policy if exists "Leave policy files: Owner/Admins remove unused files" on storage.objects;
drop function if exists public.leave_book(uuid, uuid, text, date, date, text, text, text, uuid), public.leave_move(uuid, uuid, date, date, text, text, integer),
  public.leave_overview(uuid, uuid, date), public.leave_reports(uuid), public.company_availability(uuid, date, date), public.leave_facts(uuid, uuid),
  public.set_leave_facts(uuid, uuid, date, date, integer), public.set_leave_year(uuid, uuid, date, numeric, text, integer),
  public.set_leave_rules(uuid, numeric, integer, boolean, integer, numeric, numeric, boolean, integer), public.save_leave_checklist(uuid, uuid, jsonb, text),
  public.save_leave_policy_doc(uuid, text, text, integer), public.set_leave_policy_pdf(uuid, text, text, bigint, integer),
  public.release_leave_policy_doc(uuid, integer), public.leave_policy_object_ok(text, boolean), public.sickness_can_manage(uuid, uuid),
  public.leave_check(uuid, uuid, text, date, date, text, text, uuid, boolean), public.leave_period_for(uuid, uuid, date, date, boolean),
  public.leave_annual_guard(uuid, uuid, date, date, numeric, uuid), public.leave_entitlement(uuid, uuid, date, date);
CREATE OR REPLACE FUNCTION public.decide_leave(_tenant uuid, _request uuid, _approve boolean, _note text, _version integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_emp uuid; v_admin boolean; r public.leave_requests; p public.leave_periods; v_used numeric;
begin
  v_admin := public.hr_admin(_tenant);
  select employee_id into v_emp from public.leave_requests where id = _request and tenant_id = _tenant;
  if not v_admin and (v_emp is null or not public.line_manager_of(_tenant, v_emp, 'leave')) then
    raise exception 'NOT_AUTHORISED: you cannot decide this leave' using errcode = 'P0001';
  end if;
  if v_emp is null then raise exception 'LEAVE_NOT_FOUND: that leave request does not exist' using errcode = 'P0001'; end if;
  if exists (select 1 from public.employees e where e.id = v_emp and e.user_id = auth.uid()) then
    raise exception 'LEAVE_SELF_DECISION: you cannot decide your own leave; another Owner/Admin must' using errcode = 'P0001';
  end if;
  perform public.hr_leave_lock(v_emp);
  select * into r from public.leave_requests where id = _request for update;
  if r.version <> _version then raise exception 'STALE_RECORD: this request has changed' using errcode = 'P0001'; end if;
  if r.status <> 'pending' then raise exception 'LEAVE_NOT_PENDING: this request has already been dealt with' using errcode = 'P0001'; end if;
  if _approve is null then raise exception 'LEAVE_BAD_DATES: choose approve or decline' using errcode = 'P0001'; end if;
  if not _approve and length(btrim(coalesce(_note, ''))) = 0 then
    raise exception 'LEAVE_REASON_REQUIRED: give a reason' using errcode = 'P0001';
  end if;
  if _approve then
    select * into p from public.leave_periods where id = r.period_id;
    select coalesce(sum(x.hours), 0) into v_used from public.leave_requests x where x.period_id = r.period_id and x.status in ('pending', 'approved');
    if v_used > p.entitlement_hours or r.starts_on < p.starts_on or r.ends_on > p.ends_on then
      raise exception 'LEAVE_OVERBOOKED: approving this would go over the entitlement for the period' using errcode = 'P0001';
    end if;
  end if;
  update public.leave_requests set status = case when _approve then 'approved' else 'declined' end,
    decided_by = auth.uid(), decided_at = now(), decision_note = left(btrim(coalesce(_note, '')), 1000) where id = _request;
end $function$;
CREATE OR REPLACE FUNCTION public.cancel_leave(_tenant uuid, _request uuid, _note text, _version integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_emp uuid; r public.leave_requests;
begin
  if not public.hr_admin(_tenant) then
    raise exception 'NOT_AUTHORISED: only an Owner/Admin can cancel booked leave' using errcode = 'P0001';
  end if;
  select employee_id into v_emp from public.leave_requests where id = _request and tenant_id = _tenant;
  if v_emp is null then raise exception 'LEAVE_NOT_FOUND: that leave request does not exist' using errcode = 'P0001'; end if;
  perform public.hr_leave_lock(v_emp);
  select * into r from public.leave_requests where id = _request for update;
  if r.version <> _version then raise exception 'STALE_RECORD: this request has changed' using errcode = 'P0001'; end if;
  if r.status <> 'approved' then raise exception 'LEAVE_NOT_APPROVED: only booked leave can be cancelled' using errcode = 'P0001'; end if;
  if length(btrim(coalesce(_note, ''))) = 0 then raise exception 'LEAVE_REASON_REQUIRED: give a reason' using errcode = 'P0001'; end if;
  update public.leave_requests set status = 'cancelled', decided_by = auth.uid(), decided_at = now(), decision_note = left(btrim(_note), 1000) where id = _request;
end $function$;
CREATE OR REPLACE FUNCTION public.record_sickness(_tenant uuid, _employee uuid, _from date, _to date, _request uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_self boolean; v_active boolean; v_id uuid; v_emp uuid;
begin
  if auth.uid() is null or not coalesce(public.is_active_member(_tenant), false) then
    raise exception 'NOT_AUTHORISED: sickness reporting is not available to you in this business' using errcode = 'P0001';
  end if;
  v_self := coalesce(public.hr_self(_tenant, _employee), false);
  if not v_self then
    if not coalesce(public.hr_admin(_tenant), false) then
      raise exception 'NOT_AUTHORISED: sickness can be recorded only by the person themselves or an Owner/Admin' using errcode = 'P0001';
    end if;
    select e.active into v_active from public.employees e where e.tenant_id = _tenant and e.id = _employee;
    if not found then
      raise exception 'NOT_AUTHORISED: that person does not belong to this business' using errcode = 'P0001';
    end if;
    if not coalesce(v_active, false) then
      raise exception 'SICKNESS_INACTIVE: sickness cannot be recorded for an inactive person' using errcode = 'P0001';
    end if;
  end if;
  if _request is null then
    raise exception 'SICKNESS_BAD_REQUEST: the request could not be identified; try again' using errcode = 'P0001';
  end if;
  perform public.hr_leave_lock(_employee);
  select s.id, s.employee_id into v_id, v_emp from public.sickness_absences s where s.tenant_id = _tenant and s.request_id = _request;
  if found then
    if v_emp = _employee then return v_id; end if;
    raise exception 'SICKNESS_BAD_REQUEST: that request was already used for someone else' using errcode = 'P0001';
  end if;
  perform public.sickness_check(_tenant, _employee, _from, _to, null);
  insert into public.sickness_absences (tenant_id, employee_id, starts_on, ends_on, request_id, recorded_by, recorded_for_self)
  values (_tenant, _employee, _from, _to, _request, auth.uid(), v_self) returning id into v_id;
  insert into public.sickness_absence_events (tenant_id, absence_id, employee_id, action, starts_on, ends_on, actor_name, by_self)
  values (_tenant, v_id, _employee, 'recorded', _from, _to, public.sickness_actor_name(_tenant), v_self);
  return v_id;
end $function$;
CREATE OR REPLACE FUNCTION public.change_sickness(_tenant uuid, _absence uuid, _from date, _to date, _version integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_emp uuid; v_self boolean; s public.sickness_absences;
begin
  select a.employee_id into v_emp from public.sickness_absences a where a.id = _absence and a.tenant_id = _tenant;
  v_self := v_emp is not null and coalesce(public.hr_self(_tenant, v_emp), false);
  if auth.uid() is null or v_emp is null or not (v_self or coalesce(public.hr_admin(_tenant), false)) then
    raise exception 'NOT_AUTHORISED: sickness can be changed only by the person themselves or an Owner/Admin' using errcode = 'P0001';
  end if;
  perform public.hr_leave_lock(v_emp);
  select * into s from public.sickness_absences where id = _absence for update;
  if s.status = 'cancelled' then raise exception 'SICKNESS_CANCELLED: that sickness record has been cancelled' using errcode = 'P0001'; end if;
  if s.starts_on = _from and s.ends_on = _to then return; end if;
  if s.version <> _version then raise exception 'STALE_RECORD: this sickness record has changed' using errcode = 'P0001'; end if;
  perform public.sickness_check(_tenant, v_emp, _from, _to, _absence);
  update public.sickness_absences set starts_on = _from, ends_on = _to, version = version + 1, updated_at = now() where id = _absence;
  insert into public.sickness_absence_events (tenant_id, absence_id, employee_id, action, starts_on, ends_on, previous_starts_on, previous_ends_on, actor_name, by_self)
  values (_tenant, _absence, v_emp, 'changed', _from, _to, s.starts_on, s.ends_on, public.sickness_actor_name(_tenant), v_self);
end $function$;
CREATE OR REPLACE FUNCTION public.cancel_sickness(_tenant uuid, _absence uuid, _version integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_emp uuid; v_self boolean; s public.sickness_absences;
begin
  select a.employee_id into v_emp from public.sickness_absences a where a.id = _absence and a.tenant_id = _tenant;
  v_self := v_emp is not null and coalesce(public.hr_self(_tenant, v_emp), false);
  if auth.uid() is null or v_emp is null or not (v_self or coalesce(public.hr_admin(_tenant), false)) then
    raise exception 'NOT_AUTHORISED: sickness can be cancelled only by the person themselves or an Owner/Admin' using errcode = 'P0001';
  end if;
  perform public.hr_leave_lock(v_emp);
  select * into s from public.sickness_absences where id = _absence for update;
  if s.status = 'cancelled' then return; end if;
  if s.version <> _version then raise exception 'STALE_RECORD: this sickness record has changed' using errcode = 'P0001'; end if;
  update public.sickness_absences set status = 'cancelled', version = version + 1, updated_at = now() where id = _absence;
  insert into public.sickness_absence_events (tenant_id, absence_id, employee_id, action, starts_on, ends_on, actor_name, by_self)
  values (_tenant, _absence, v_emp, 'cancelled', s.starts_on, s.ends_on, public.sickness_actor_name(_tenant), v_self);
end $function$;
CREATE OR REPLACE FUNCTION public.guard_leave_period()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_used numeric;
begin
  perform public.hr_leave_lock(new.employee_id);
  if exists (select 1 from public.leave_periods p where p.tenant_id = new.tenant_id and p.employee_id = new.employee_id
             and p.id <> new.id and p.starts_on <= new.ends_on and p.ends_on >= new.starts_on) then
    raise exception 'LEAVE_PERIOD_OVERLAP: this person already has a leave period covering some of those dates' using errcode = 'P0001';
  end if;
  if tg_op = 'UPDATE' then
    if exists (select 1 from public.leave_requests r where r.period_id = new.id and r.status in ('pending', 'approved')
               and (r.starts_on < new.starts_on or r.ends_on > new.ends_on)) then
      raise exception 'LEAVE_PERIOD_IN_USE: leave already requested or booked falls outside those dates' using errcode = 'P0001';
    end if;
    select coalesce(sum(r.hours), 0) into v_used from public.leave_requests r where r.period_id = new.id and r.status in ('pending', 'approved');
    if v_used > new.entitlement_hours then
      raise exception 'LEAVE_PERIOD_IN_USE: % hours are already booked or pending in this period', v_used using errcode = 'P0001';
    end if;
  end if;
  return new;
end $function$;
CREATE OR REPLACE FUNCTION public.request_leave(_tenant uuid, _from date, _to date, _note text DEFAULT ''::text, _first_part text DEFAULT 'full'::text, _last_part text DEFAULT 'full'::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_emp uuid; v_period public.leave_periods; v_hours numeric; v_missing integer; v_days jsonb; v_used numeric; v_id uuid;
  v_first text := coalesce(_first_part, 'full'); v_last text := coalesce(_last_part, 'full'); v_bad integer;
begin
  if auth.uid() is null or not coalesce(public.is_active_member(_tenant), false) then
    raise exception 'NOT_AUTHORISED: leave is not available to you in this business' using errcode = 'P0001';
  end if;
  select e.id into v_emp from public.employees e where e.tenant_id = _tenant and e.user_id = auth.uid() and e.active;
  if v_emp is null then
    raise exception 'HR_NOT_LINKED: your login is not linked to an active person record' using errcode = 'P0001';
  end if;
  if _from is null or _to is null or _to < _from or _to - _from > 365 then
    raise exception 'LEAVE_BAD_DATES: choose a first and last day, with the last day on or after the first' using errcode = 'P0001';
  end if;
  if v_first not in ('full', 'am', 'pm') or v_last not in ('full', 'am', 'pm')
     or (_from = _to and v_first <> v_last) or (_from < _to and (v_first = 'am' or v_last = 'pm')) then
    raise exception 'LEAVE_BAD_PART: one day can be a full day, a morning or an afternoon; several days can start with an afternoon and end with a morning' using errcode = 'P0001';
  end if;
  if (v_first <> 'full' or v_last <> 'full') and not coalesce((select p.half_days from public.tenant_leave_policies p where p.tenant_id = _tenant), true) then
    raise exception 'LEAVE_HALF_DAYS_OFF: half days are switched off in this business''s leave policy' using errcode = 'P0001';
  end if;
  perform public.hr_leave_lock(v_emp);
  select * into v_period from public.leave_periods p
  where p.tenant_id = _tenant and p.employee_id = v_emp and p.starts_on <= _from and p.ends_on >= _to;
  if not found then
    raise exception 'LEAVE_OUTSIDE_PERIOD: those dates are not inside one of your leave periods' using errcode = 'P0001';
  end if;
  -- New requests require dated England/Wales coverage. No repeated-year assumptions or unknown bank holiday deductions.
  if not exists(select 1 from public.tenant_calendar_settings c where c.tenant_id=_tenant and c.holiday_region='england-and-wales'
    and c.holidays_from is not null and c.holidays_to is not null
    and _from >= make_date(extract(year from c.holidays_from)::int,1,1)
    and _to <= make_date(extract(year from c.holidays_to)::int,12,31)) then
    raise exception 'LEAVE_HOLIDAY_COVERAGE: import the official England and Wales bank holidays covering these dates before requesting leave';
  end if;
  select coalesce(sum(y.hours), 0), count(*) filter (where not y.has_pattern), count(*) filter (where y.part <> 'full' and y.day_hours <= 0),
         coalesce(jsonb_agg(jsonb_build_object('date', y.day, 'hours', y.hours, 'part', y.part) order by y.day) filter (where y.hours > 0), '[]'::jsonb)
    into v_hours, v_missing, v_bad, v_days
  from (select x.day, x.has_pattern, x.hours as day_hours, public.leave_part_on(_from, _to, v_first, v_last, x.day) as part,
               case when public.leave_part_on(_from, _to, v_first, v_last, x.day) = 'full' then x.hours else round(x.hours / 2, 2) end as hours
        from public.leave_day_hours(_tenant, v_emp, _from, _to) x) y;
  if v_missing > 0 then
    raise exception 'LEAVE_NO_PATTERN: working hours are not set for some of those dates' using errcode = 'P0001';
  end if;
  if v_bad > 0 then
    raise exception 'LEAVE_PART_NOT_WORKING: a half day has to fall on a working day that is not a closure day' using errcode = 'P0001';
  end if;
  if v_hours <= 0 then
    raise exception 'LEAVE_NO_WORKING_HOURS: you have no working hours on those dates' using errcode = 'P0001';
  end if;
  -- Two requests may share a date only as that morning against that afternoon.
  if exists (
    select 1 from public.leave_requests r
    cross join lateral generate_series(greatest(r.starts_on, _from)::timestamp, least(r.ends_on, _to)::timestamp, interval '1 day') d
    where r.tenant_id = _tenant and r.employee_id = v_emp and r.status in ('pending', 'approved') and r.starts_on <= _to and r.ends_on >= _from
      and (public.leave_part_on(r.starts_on, r.ends_on, r.first_part, r.last_part, d::date) = 'full'
           or public.leave_part_on(_from, _to, v_first, v_last, d::date) = 'full'
           or public.leave_part_on(r.starts_on, r.ends_on, r.first_part, r.last_part, d::date) = public.leave_part_on(_from, _to, v_first, v_last, d::date))) then
    raise exception 'LEAVE_OVERLAP: you already have leave requested or booked on some of those dates' using errcode = 'P0001';
  end if;
  select coalesce(sum(r.hours), 0) into v_used from public.leave_requests r where r.period_id = v_period.id and r.status in ('pending', 'approved');
  if v_used + v_hours > v_period.entitlement_hours then
    raise exception 'LEAVE_OVERBOOKED: that needs % hours but only % remain', v_hours, v_period.entitlement_hours - v_used using errcode = 'P0001';
  end if;
  insert into public.leave_requests (tenant_id, employee_id, period_id, starts_on, ends_on, hours, day_hours, note, requested_by, first_part, last_part)
  values (_tenant, v_emp, v_period.id, _from, _to, v_hours, v_days, left(coalesce(_note, ''), 1000), auth.uid(), v_first, v_last)
  returning id into v_id;
  return v_id;
end $function$;
CREATE OR REPLACE FUNCTION public.leave_policy(_tenant uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare p public.tenant_leave_policies;
begin
  if auth.uid() is null or not coalesce(public.is_active_member(_tenant), false) then
    raise exception 'NOT_AUTHORISED: leave is not available to you in this business' using errcode = 'P0001';
  end if;
  select * into p from public.tenant_leave_policies where tenant_id = _tenant;
  return jsonb_build_object('full_time_days', coalesce(p.full_time_days, 25), 'year_start_month', coalesce(p.year_start_month, 1),
    'half_days', coalesce(p.half_days, true), 'version', coalesce(p.version, 0), 'saved', p.tenant_id is not null);
end $function$;
CREATE OR REPLACE FUNCTION public.approval_inbox(_tenant uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_admin boolean; v_time boolean; v_me uuid; v_ts jsonb := '[]'::jsonb; v_leave jsonb;
begin
  if auth.uid() is null or not coalesce(public.is_active_member(_tenant), false) then
    raise exception 'NOT_AUTHORISED: approvals are not available to you in this business' using errcode = 'P0001';
  end if;
  v_admin := coalesce(public.is_tenant_admin(_tenant), false);
  v_time := coalesce(public.module_enabled(_tenant, 'timesheets'), false);
  select e.id into v_me from public.employees e where e.tenant_id = _tenant and e.user_id = auth.uid() and e.active;
  if v_time then
    select coalesce(jsonb_agg(s.item order by s.week_start, s.person, s.id), '[]'::jsonb) into v_ts from (
      select t.id, t.week_start, e.full_name as person, jsonb_build_object(
        'id', t.id, 'version', t.version, 'employee_id', t.employee_id, 'person', e.full_name,
        'own', t.employee_id is not distinct from v_me,
        'week_start', t.week_start, 'submitted_at', t.submitted_at,
        'hours', (select coalesce(sum(l.actual_hours), 0) from public.timesheet_lines l where l.tenant_id = t.tenant_id and l.timesheet_id = t.id),
        'lines', (select coalesce(jsonb_agg(jsonb_build_object(
            'work_date', l.work_date, 'kind', l.kind, 'internal_category', l.internal_category,
            'project', case when l.project_id is null then null
                            when coalesce(public.can_view_project(l.tenant_id, l.project_id), false) then p.reference || ' ' || p.name
                            else 'Project not open to you' end,
            'planned_hours', l.planned_hours, 'actual_hours', l.actual_hours,
            'client_narrative', case when l.project_id is null or v_admin or coalesce(public.can_view_project(l.tenant_id, l.project_id), false)
                                     then l.client_narrative else '' end)
            order by l.work_date, l.kind, l.id), '[]'::jsonb)
          from public.timesheet_lines l
          left join public.projects p on p.tenant_id = l.tenant_id and p.id = l.project_id and public.can_view_project(l.tenant_id, p.id)
          where l.tenant_id = t.tenant_id and l.timesheet_id = t.id)) as item
      from public.timesheets t
      join public.employees e on e.tenant_id = t.tenant_id and e.id = t.employee_id
      where t.tenant_id = _tenant and t.status = 'submitted'
        and (v_admin or (t.employee_id is distinct from v_me and public.line_manager_of(_tenant, t.employee_id, 'timesheets')))
      order by t.week_start, e.full_name, t.id limit 200) s;
  end if;
  select coalesce(jsonb_agg(s.item order by s.starts_on, s.person, s.id), '[]'::jsonb) into v_leave from (
    select r.id, r.starts_on, e.full_name as person, jsonb_build_object(
      'id', r.id, 'version', r.version, 'employee_id', r.employee_id, 'person', e.full_name,
      'starts_on', r.starts_on, 'ends_on', r.ends_on, 'hours', r.hours, 'day_hours', r.day_hours,
      'note', r.note, 'requested_at', r.requested_at) as item
    from public.leave_requests r
    join public.employees e on e.tenant_id = r.tenant_id and e.id = r.employee_id
    where r.tenant_id = _tenant and r.status = 'pending' and r.employee_id is distinct from v_me
      and (v_admin or public.line_manager_of(_tenant, r.employee_id, 'leave'))
    order by r.starts_on, e.full_name, r.id limit 200) s;
  return jsonb_build_object('admin', v_admin, 'time_on', v_time, 'timesheets', v_ts, 'leave', v_leave);
end $function$;
drop function if exists public.leave_request_days(numeric, jsonb), public.leave_service(uuid, uuid, date), public.leave_base(uuid, uuid, date, date),
  public.leave_week(uuid, uuid, date), public.leave_year_bounds(uuid, date);
drop table public.leave_checklists, public.leave_policy_documents, public.employee_leave_facts;
alter table public.leave_requests drop column client_request_id, drop column birthday_on, drop column on_behalf, drop column days, drop column leave_type;
alter table public.leave_periods drop column days_source, drop column entitlement_days;
comment on column public.leave_periods.entitlement_hours is null;
alter table public.tenant_leave_policies drop column birthday_leave, drop column service_max_days, drop column service_extra_days, drop column service_step_years;
