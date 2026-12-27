-- ROLLBACK for leave_policy_half_days.sql. NOT APPLIED. Run as ONE transaction.
-- It stops before changing anything if a half-day request is still pending or booked: a half day cannot be held in the
-- earlier structure without changing somebody's balance, so withdraw, decline or cancel those first.
-- Declined, withdrawn and cancelled half-day requests keep their hours; only the am/pm marker is lost.
-- Loses: the saved leave policy and any explicit per-person allowances (the app then shows the standard 25 days again).
do $$ begin
  if exists (select 1 from public.leave_requests where status in ('pending', 'approved') and (first_part <> 'full' or last_part <> 'full')) then
    raise exception 'ROLLBACK_BLOCKED: half-day leave is still pending or booked';
  end if;
end $$;
drop function public.request_leave(uuid, date, date, text, text, text);
drop function public.availability_blocks(uuid, date, date);
drop function public.leave_policy(uuid);
drop function public.set_leave_policy(uuid, numeric, integer, boolean, integer);
drop function public.set_leave_allowance(uuid, uuid, numeric, text, integer);

-- The seven functions exactly as they were before the change.
CREATE OR REPLACE FUNCTION public.request_leave(_tenant uuid, _from date, _to date, _note text DEFAULT ''::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_emp uuid; v_period public.leave_periods; v_hours numeric; v_missing integer; v_days jsonb; v_used numeric; v_id uuid;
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
  perform public.hr_leave_lock(v_emp);
  select * into v_period from public.leave_periods p
  where p.tenant_id = _tenant and p.employee_id = v_emp and p.starts_on <= _from and p.ends_on >= _to;
  if not found then
    raise exception 'LEAVE_OUTSIDE_PERIOD: those dates are not inside one of your leave periods' using errcode = 'P0001';
  end if;
  select coalesce(sum(x.hours), 0), count(*) filter (where not x.has_pattern),
         coalesce(jsonb_agg(jsonb_build_object('date', x.day, 'hours', x.hours) order by x.day) filter (where x.hours > 0), '[]'::jsonb)
    into v_hours, v_missing, v_days
  from public.leave_day_hours(_tenant, v_emp, _from, _to) x;
  if v_missing > 0 then
    raise exception 'LEAVE_NO_PATTERN: working hours are not set for some of those dates' using errcode = 'P0001';
  end if;
  if v_hours <= 0 then
    raise exception 'LEAVE_NO_WORKING_HOURS: you have no working hours on those dates' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.leave_requests r where r.tenant_id = _tenant and r.employee_id = v_emp
             and r.status in ('pending', 'approved') and r.starts_on <= _to and r.ends_on >= _from) then
    raise exception 'LEAVE_OVERLAP: you already have leave requested or booked on some of those dates' using errcode = 'P0001';
  end if;
  select coalesce(sum(r.hours), 0) into v_used from public.leave_requests r where r.period_id = v_period.id and r.status in ('pending', 'approved');
  if v_used + v_hours > v_period.entitlement_hours then
    raise exception 'LEAVE_OVERBOOKED: that needs % hours but only % remain', v_hours, v_period.entitlement_hours - v_used using errcode = 'P0001';
  end if;
  insert into public.leave_requests (tenant_id, employee_id, period_id, starts_on, ends_on, hours, day_hours, note, requested_by)
  values (_tenant, v_emp, v_period.id, _from, _to, v_hours, v_days, left(coalesce(_note, ''), 1000), auth.uid())
  returning id into v_id;
  return v_id;
end $function$

;
CREATE OR REPLACE FUNCTION public.availability_blocks(_tenant uuid, _from date, _to date)
 RETURNS TABLE(employee_id uuid, day date)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_all boolean; v_me uuid;
begin
  if auth.uid() is null or not coalesce(public.is_active_member(_tenant), false) then return; end if;
  if _from is null or _to is null or _to < _from or _to - _from > 100 then
    raise exception 'BAD_RANGE: choose up to 100 days' using errcode = 'P0001';
  end if;
  v_all := coalesce(public.is_tenant_manager(_tenant), false) and coalesce(public.module_enabled(_tenant, 'resource_planning'), false);
  select e.id into v_me from public.employees e where e.tenant_id = _tenant and e.user_id = auth.uid();
  return query
    select distinct x.employee_id, d::date
    from (
      select r.employee_id, r.starts_on, r.ends_on from public.leave_requests r
      where r.tenant_id = _tenant and r.status = 'approved' and r.starts_on <= _to and r.ends_on >= _from
      union all
      select s.employee_id, s.starts_on, s.ends_on from public.sickness_absences s
      where s.tenant_id = _tenant and s.status = 'recorded' and s.starts_on <= _to and s.ends_on >= _from
    ) x
    cross join lateral generate_series(greatest(x.starts_on, _from)::timestamp, least(x.ends_on, _to)::timestamp, interval '1 day') d
    where v_all or x.employee_id = v_me;
end $function$

;
CREATE OR REPLACE FUNCTION public.employee_absent(_tenant uuid, _employee uuid, _day date)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(
    exists (select 1 from public.leave_requests r where r.tenant_id = _tenant and r.employee_id = _employee
            and r.status = 'approved' and r.starts_on <= _day and r.ends_on >= _day)
    or exists (select 1 from public.sickness_absences s where s.tenant_id = _tenant and s.employee_id = _employee
            and s.status = 'recorded' and s.starts_on <= _day and s.ends_on >= _day), false)
$function$

;
CREATE OR REPLACE FUNCTION public.absence_calendar(_tenant uuid, _from date, _to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_me uuid; v_admin boolean; v_people jsonb; v_days jsonb; v_reports integer;
begin
  if auth.uid() is null or not coalesce(public.is_active_member(_tenant), false) then
    raise exception 'NOT_AUTHORISED: the leave and absence calendar is not available to you in this business' using errcode = 'P0001';
  end if;
  if _from is null or _to is null or _to < _from or _to - _from > 62 then
    raise exception 'BAD_RANGE: choose up to nine weeks' using errcode = 'P0001';
  end if;
  v_admin := coalesce(public.hr_admin(_tenant), false);
  v_me := public.flag_me(_tenant);
  with scope as (
    select e.id, e.full_name, (v_admin or e.id = v_me) as private
    from public.employees e
    where e.tenant_id = _tenant and e.active
      and (v_admin or e.id = v_me or (v_me is not null and exists (
        select 1 from public.line_managers lm where lm.tenant_id = _tenant and lm.employee_id = e.id and lm.manager_employee_id = v_me)))
  ), spans as (
    select r.employee_id, r.starts_on, r.ends_on, case r.status when 'approved' then 'leave' else 'pending' end as kind
    from public.leave_requests r where r.tenant_id = _tenant and r.status in ('approved', 'pending') and r.starts_on <= _to and r.ends_on >= _from
    union all
    select s.employee_id, s.starts_on, s.ends_on, 'sickness'
    from public.sickness_absences s where s.tenant_id = _tenant and s.status = 'recorded' and s.starts_on <= _to and s.ends_on >= _from
  ), days as (
    select distinct sc.id as employee_id, d::date as day, case when sc.private then sp.kind else 'unavailable' end as kind
    from scope sc join spans sp on sp.employee_id = sc.id
    cross join lateral generate_series(greatest(sp.starts_on, _from)::timestamp, least(sp.ends_on, _to)::timestamp, interval '1 day') d
    cross join lateral (select x.hours, x.has_pattern from public.leave_day_hours(_tenant, sc.id, d::date, d::date) x) h
    where (sc.private or sp.kind <> 'pending') and (not h.has_pattern or h.hours > 0)
  )
  select coalesce((select jsonb_agg(jsonb_build_object('id', sc.id, 'full_name', sc.full_name) order by lower(sc.full_name), sc.id) from scope sc), '[]'::jsonb),
         coalesce((select jsonb_agg(jsonb_build_object('employee_id', dd.employee_id, 'day', dd.day, 'kind', dd.kind) order by dd.employee_id, dd.day, dd.kind) from days dd), '[]'::jsonb),
         (select count(*) from scope sc where sc.id is distinct from v_me)
  into v_people, v_days, v_reports;
  return jsonb_build_object('scope', case when v_admin then 'all' when v_reports > 0 then 'reports' when v_me is not null then 'own' else 'none' end,
    'me', v_me, 'people', v_people, 'days', v_days);
end $function$

;
CREATE OR REPLACE FUNCTION public.guard_allocation()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_status public.project_status;
  v_active boolean;
  v_closure text;
begin
  select active into v_active from public.employees where tenant_id = new.tenant_id and id = new.employee_id;
  if not found then
    raise exception 'CROSS_TENANT_REFERENCE: that person does not belong to this business' using errcode = '23503';
  end if;
  select status into v_status from public.projects where tenant_id = new.tenant_id and id = new.project_id;
  if not found then
    raise exception 'CROSS_TENANT_REFERENCE: that project does not belong to this business' using errcode = '23503';
  end if;
  if (tg_op = 'INSERT' or new.employee_id <> old.employee_id) and not v_active then
    raise exception 'EMPLOYEE_INACTIVE: inactive people cannot receive new allocations' using errcode = 'P0001';
  end if;
  if (tg_op = 'INSERT' or new.project_id <> old.project_id or new.allocation_date <> old.allocation_date)
     and v_status in ('draft', 'completed', 'archived') then
    raise exception 'PROJECT_NOT_ALLOCATABLE: % projects cannot receive allocations', v_status using errcode = 'P0001';
  end if;
  -- Work already booked stays; only new work, moved work and extra hours are checked.
  if tg_op = 'INSERT' or new.employee_id <> old.employee_id or new.allocation_date <> old.allocation_date
     or new.project_id <> old.project_id or new.hours > old.hours then
    v_closure := public.calendar_closure_name(new.tenant_id, new.allocation_date);
    if v_closure is not null then
      raise exception 'DATE_CLOSED: the business is closed on that date (%)', v_closure using errcode = 'P0001';
    end if;
    if public.employee_absent(new.tenant_id, new.employee_id, new.allocation_date) then
      raise exception 'PERSON_UNAVAILABLE: that person is not available on that date' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $function$

;
CREATE OR REPLACE FUNCTION public.guard_internal_allocation()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_active boolean;
  v_closure text;
begin
  select active into v_active from public.employees where tenant_id = new.tenant_id and id = new.employee_id;
  if not found then
    raise exception 'CROSS_TENANT_REFERENCE: that person does not belong to this business' using errcode = '23503';
  end if;
  if (tg_op = 'INSERT' or new.employee_id <> old.employee_id) and not coalesce(v_active, false) then
    raise exception 'EMPLOYEE_INACTIVE: inactive people cannot receive new allocations' using errcode = 'P0001';
  end if;
  -- Time already planned stays; only new time, moved time and extra hours are checked.
  if tg_op = 'INSERT' or new.employee_id <> old.employee_id or new.allocation_date <> old.allocation_date or new.hours > old.hours then
    v_closure := public.calendar_closure_name(new.tenant_id, new.allocation_date);
    if v_closure is not null then
      raise exception 'DATE_CLOSED: the business is closed on that date (%)', v_closure using errcode = 'P0001';
    end if;
    if public.employee_absent(new.tenant_id, new.employee_id, new.allocation_date) then
      raise exception 'PERSON_UNAVAILABLE: that person is not available on that date' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $function$

;
CREATE OR REPLACE FUNCTION public.finance_day_capacity(_tenant uuid, _from date, _to date)
 RETURNS TABLE(employee_id uuid, day date, pattern_hours numeric, closed boolean, on_leave boolean, available numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select e.id, d::date, w.h, c.closed, l.on_leave,
         case when w.h is null then null when c.closed or l.on_leave then 0 else w.h end
  from public.employees e
  cross join generate_series(_from::timestamp, _to::timestamp, interval '1 day') d
  left join lateral (
    select (array[wp.mon_hours, wp.tue_hours, wp.wed_hours, wp.thu_hours, wp.fri_hours, wp.sat_hours, wp.sun_hours])[extract(isodow from d)::int] as h
    from public.working_patterns wp
    where wp.tenant_id = _tenant and wp.employee_id = e.id and wp.effective_from <= d::date
    order by wp.effective_from desc limit 1) w on true
  cross join lateral (select exists (select 1 from public.calendar_closures cc
    where cc.tenant_id = _tenant and cc.starts_on <= d::date and cc.ends_on >= d::date) as closed) c
  cross join lateral (select public.employee_absent(_tenant, e.id, d::date) as on_leave) l
  where e.tenant_id = _tenant
$function$

;
revoke execute on function public.request_leave(uuid, date, date, text) from public, anon;
grant execute on function public.request_leave(uuid, date, date, text) to authenticated;
revoke execute on function public.availability_blocks(uuid, date, date) from public, anon;
grant execute on function public.availability_blocks(uuid, date, date) to authenticated, service_role;

CREATE OR REPLACE FUNCTION public.open_timesheet(_tenant uuid, _week_start date, _generate boolean DEFAULT false)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_emp uuid;
  v_new uuid;
  v_sheet public.timesheets;
  v_n integer := 0;
  v_skipped integer := 0;
begin
  v_emp := public.my_timesheet_employee(_tenant);
  if _week_start is null or extract(isodow from _week_start) <> 1 then
    raise exception 'BAD_WEEK: a timesheet week starts on a Monday' using errcode = 'P0001';
  end if;
  insert into public.timesheets (tenant_id, employee_id, week_start)
  values (_tenant, v_emp, _week_start)
  on conflict (tenant_id, employee_id, week_start) do nothing
  returning id into v_new;
  if v_new is not null then
    perform public.log_timesheet_event(_tenant, v_new, 'created', '{}'::jsonb);
  end if;
  select * into v_sheet from public.timesheets
  where tenant_id = _tenant and employee_id = v_emp and week_start = _week_start for update;
  if coalesce(_generate, false) and v_sheet.generated_at is null then
    if v_sheet.status not in ('draft', 'returned') then
      raise exception 'TIMESHEET_LOCKED: this timesheet has been submitted or approved' using errcode = 'P0001';
    end if;
    if coalesce(public.module_enabled(_tenant, 'resource_planning'), false) then
      select count(*) into v_skipped from public.allocations a
      where a.tenant_id = _tenant and a.employee_id = v_emp and a.allocation_date between _week_start and _week_start + 6
        and (public.calendar_closure_name(_tenant, a.allocation_date) is not null
             or public.employee_absent(_tenant, v_emp, a.allocation_date));
      insert into public.timesheet_lines (tenant_id, timesheet_id, work_date, kind, project_id, planned_hours, actual_hours, source_allocation_id)
      select a.tenant_id, v_sheet.id, a.allocation_date, 'project_chargeable', a.project_id, a.hours, a.hours, a.id
      from public.allocations a
      where a.tenant_id = _tenant and a.employee_id = v_emp and public.can_view_project(_tenant, a.project_id)
        and a.allocation_date between _week_start and _week_start + 6
        and public.calendar_closure_name(_tenant, a.allocation_date) is null
        and not public.employee_absent(_tenant, v_emp, a.allocation_date)
      order by a.allocation_date, a.created_at, a.id
      on conflict (timesheet_id, source_allocation_id) do nothing;
      get diagnostics v_n = row_count;
    end if;
    update public.timesheets set generated_at = now() where id = v_sheet.id;
    perform public.log_timesheet_event(_tenant, v_sheet.id, 'generated', jsonb_build_object('planned_lines', v_n, 'skipped_unavailable', v_skipped));
  end if;
  return v_sheet.id;
end $function$;
drop function public.employee_partial_booking_clash(uuid,uuid,date);
drop function public.guard_part_absence(uuid, uuid, date, uuid, numeric);
drop function public.employee_part_absent_hours(uuid, uuid, date);
alter table public.leave_requests drop constraint leave_requests_parts_check, drop column first_part, drop column last_part;
drop function public.leave_part_on(date, date, text, text, date);
drop table public.employee_leave_allowances;
drop table public.tenant_leave_policies;
