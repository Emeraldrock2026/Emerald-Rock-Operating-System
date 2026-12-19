-- Line managers: one named active line manager per person, with separate grants to decide that person's
-- leave and to decide their submitted timesheets. Additive only. Assignments change only through
-- set_line_manager() (Owner/Admin); Resource Managers cannot change them. A grant is checked live on every
-- decision, so reassignment, revocation, an inactive manager or a suspended login take effect immediately.
-- Line managers get no table access to timesheets, leave or HR records: they see only what approval_inbox() returns.

create table public.line_managers (
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  employee_id uuid not null,
  manager_employee_id uuid not null,
  approve_leave boolean not null default false,
  approve_timesheets boolean not null default false,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version integer not null default 1,
  primary key (tenant_id, employee_id),
  foreign key (tenant_id, employee_id) references public.employees (tenant_id, id) on delete restrict,
  foreign key (tenant_id, manager_employee_id) references public.employees (tenant_id, id) on delete restrict,
  check (employee_id <> manager_employee_id)
);
create index line_managers_manager_idx on public.line_managers (tenant_id, manager_employee_id);
grant select on public.line_managers to authenticated;
grant all on public.line_managers to service_role;
alter table public.line_managers enable row level security;
create policy "Owner/Admins, the person and their line manager read the assignment"
  on public.line_managers for select to authenticated
  using ((select public.hr_admin(tenant_id)) or public.hr_self(tenant_id, employee_id) or public.hr_self(tenant_id, manager_employee_id));
create trigger line_managers_stamp_insert before insert on public.line_managers for each row execute function public.stamp_insert();
create trigger line_managers_stamp_update before update on public.line_managers for each row execute function public.stamp_update();

-- Applies to every writer: only an Owner/Admin, only an active manager, never two people managing each other.
create or replace function public.guard_line_manager() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_tenant uuid := case when tg_op = 'DELETE' then old.tenant_id else new.tenant_id end;
begin
  if auth.uid() is not null and not coalesce(public.is_tenant_admin(v_tenant), false) then
    raise exception 'NOT_AUTHORISED: only an Owner/Admin can change line managers' using errcode = 'P0001';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  if tg_op = 'UPDATE' and new.employee_id <> old.employee_id then
    raise exception 'IMMUTABLE: an assignment cannot move to another person' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.employees e where e.tenant_id = new.tenant_id and e.id = new.manager_employee_id and e.active) then
    raise exception 'MANAGER_INACTIVE: choose an active person as line manager' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.line_managers x where x.tenant_id = new.tenant_id
             and x.employee_id = new.manager_employee_id and x.manager_employee_id = new.employee_id) then
    raise exception 'MANAGER_LOOP: these two people cannot be each other''s line manager' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger line_managers_guard before insert or update or delete on public.line_managers for each row execute function public.guard_line_manager();

-- Is the signed-in person the active line manager of this person, with this grant, right now?
create or replace function public.line_manager_of(_tenant uuid, _employee uuid, _kind text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(auth.uid() is not null and public.is_active_member(_tenant) and exists (
    select 1 from public.line_managers lm
    join public.employees m on m.tenant_id = lm.tenant_id and m.id = lm.manager_employee_id
    where lm.tenant_id = _tenant and lm.employee_id = _employee
      and lm.employee_id <> lm.manager_employee_id
      and m.user_id = auth.uid() and m.active
      and case _kind when 'leave' then lm.approve_leave when 'timesheets' then lm.approve_timesheets else false end), false)
$$;
revoke execute on function public.guard_line_manager(), public.line_manager_of(uuid, uuid, text) from public, anon, authenticated;

-- Assign, change or (with _manager null) remove a person's line manager. Owner/Admin only, version-checked, audited.
create or replace function public.set_line_manager(_tenant uuid, _employee uuid, _manager uuid, _leave boolean, _timesheets boolean, _version integer)
returns integer language plpgsql security definer set search_path = public as $$
declare cur public.line_managers; v_ver integer; v_email text; v_old jsonb; v_new jsonb;
begin
  if auth.uid() is null or not coalesce(public.is_tenant_admin(_tenant), false) then
    raise exception 'NOT_AUTHORISED: only an Owner/Admin can change line managers' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.employees e where e.tenant_id = _tenant and e.id = _employee) then
    raise exception 'NOT_AUTHORISED: that person is not in this business' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('line_manager:' || _tenant::text, 0));
  select * into cur from public.line_managers where tenant_id = _tenant and employee_id = _employee for update;
  if found and cur.version is distinct from _version then
    raise exception 'STALE_RECORD: changed elsewhere' using errcode = 'P0001';
  end if;
  if not found and _version is not null then
    raise exception 'STALE_RECORD: changed elsewhere' using errcode = 'P0001';
  end if;
  if cur.employee_id is not null then
    v_old := jsonb_build_object('manager_employee_id', cur.manager_employee_id, 'approve_leave', cur.approve_leave, 'approve_timesheets', cur.approve_timesheets);
  end if;
  if _manager is null then
    if cur.employee_id is null then return null; end if;
    delete from public.line_managers where tenant_id = _tenant and employee_id = _employee;
  else
    if _manager = _employee then
      raise exception 'MANAGER_SELF: a person cannot be their own line manager' using errcode = 'P0001';
    end if;
    if not exists (select 1 from public.employees e where e.tenant_id = _tenant and e.id = _manager) then
      raise exception 'MANAGER_INACTIVE: choose an active person as line manager' using errcode = 'P0001';
    end if;
    v_new := jsonb_build_object('manager_employee_id', _manager, 'approve_leave', coalesce(_leave, false), 'approve_timesheets', coalesce(_timesheets, false));
    if cur.employee_id is null then
      insert into public.line_managers (tenant_id, employee_id, manager_employee_id, approve_leave, approve_timesheets)
      values (_tenant, _employee, _manager, coalesce(_leave, false), coalesce(_timesheets, false)) returning version into v_ver;
    else
      update public.line_managers set manager_employee_id = _manager, approve_leave = coalesce(_leave, false), approve_timesheets = coalesce(_timesheets, false)
      where tenant_id = _tenant and employee_id = _employee returning version into v_ver;
    end if;
  end if;
  select email into v_email from auth.users where id = auth.uid();
  insert into public.audit_log (tenant_id, category, action, record_table, record_id, actor_id, actor_email, old_values, new_values)
  values (_tenant, 'employee', case when _manager is null then 'delete' when v_old is null then 'insert' else 'update' end,
          'line_managers', _employee::text, auth.uid(), v_email, v_old, v_new);
  return v_ver;
end $$;

-- ============ Timesheets: Owner/Admin as before, or the person's line manager with the timesheet grant ============
create or replace function public.decide_timesheet(_timesheet uuid, _version integer, _decision text, _reason text default null, _confirm_self boolean default false)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_sheet public.timesheets;
  v_self boolean;
  v_admin boolean;
  v_reason text := btrim(coalesce(_reason, ''));
  v_ver integer;
begin
  select * into v_sheet from public.timesheets where id = _timesheet for update;
  if not found
     or auth.uid() is null
     or not coalesce(public.module_enabled(v_sheet.tenant_id, 'timesheets'), false) then
    raise exception 'NOT_AUTHORISED: you cannot approve or return this timesheet' using errcode = 'P0001';
  end if;
  v_admin := coalesce(public.is_tenant_admin(v_sheet.tenant_id), false);
  v_self := exists (select 1 from public.employees e where e.tenant_id = v_sheet.tenant_id and e.id = v_sheet.employee_id and e.user_id = auth.uid());
  if not v_admin and (v_self or not public.line_manager_of(v_sheet.tenant_id, v_sheet.employee_id, 'timesheets')) then
    raise exception 'NOT_AUTHORISED: you cannot approve or return this timesheet' using errcode = 'P0001';
  end if;
  if v_sheet.status <> 'submitted' then
    raise exception 'NOT_SUBMITTED: only a timesheet awaiting approval can be decided' using errcode = 'P0001';
  end if;
  if v_sheet.version is distinct from _version then
    raise exception 'STALE_RECORD: changed elsewhere' using errcode = 'P0001';
  end if;
  if length(v_reason) > 2000 then
    raise exception 'REASON_TOO_LONG: keep the reason under 2,000 characters' using errcode = 'P0001';
  end if;

  if _decision = 'return' then
    if v_reason = '' then
      raise exception 'RETURN_REASON_REQUIRED: say what needs changing' using errcode = 'P0001';
    end if;
    update public.timesheets
    set status = 'returned', decided_at = now(), decided_by = auth.uid(), return_reason = v_reason
    where id = _timesheet returning version into v_ver;
    perform public.log_timesheet_event(v_sheet.tenant_id, _timesheet, 'returned',
      jsonb_build_object('reason', v_reason) || case when v_admin then '{}'::jsonb else jsonb_build_object('via', 'line_manager') end);
  elsif _decision = 'approve' then
    if v_self then
      if exists (select 1 from public.tenant_memberships m
                 where m.tenant_id = v_sheet.tenant_id and m.role = 'owner_admin' and m.status = 'active'
                   and m.user_id is distinct from auth.uid()) then
        raise exception 'SELF_APPROVAL_NOT_ALLOWED: another Owner/Admin must approve your time' using errcode = 'P0001';
      end if;
      if not coalesce(_confirm_self, false) or v_reason = '' then
        raise exception 'SELF_APPROVAL_CONFIRM: confirm that you are approving your own time and give a reason' using errcode = 'P0001';
      end if;
    end if;
    update public.timesheets
    set status = 'approved', decided_at = now(), decided_by = auth.uid(), return_reason = null,
        self_approved = v_self, self_approval_reason = case when v_self then v_reason end
    where id = _timesheet returning version into v_ver;
    perform public.log_timesheet_event(v_sheet.tenant_id, _timesheet,
      case when v_self then 'self_approved' else 'approved' end,
      (case when v_reason = '' then '{}'::jsonb else jsonb_build_object('reason', v_reason) end)
        || case when v_admin then '{}'::jsonb else jsonb_build_object('via', 'line_manager') end);
  else
    raise exception 'BAD_TIMESHEET_DECISION: choose approve or return' using errcode = 'P0001';
  end if;
  return v_ver;
end $$;

-- ============ Leave: Owner/Admin as before, or the person's line manager with the leave grant ============
create or replace function public.decide_leave(_tenant uuid, _request uuid, _approve boolean, _note text, _version integer)
returns void language plpgsql security definer set search_path = public as $$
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
end $$;

-- ============ Approvals centre ============
-- What the caller may decide: everything in the business for an Owner/Admin, direct reports with the matching
-- grant for a line manager. Timesheets only while Time is switched on. Counts only.
create or replace function public.approval_summary(_tenant uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_admin boolean; v_time boolean; v_me uuid; v_ts integer := 0; v_leave integer := 0; v_grants integer := 0;
begin
  if auth.uid() is null or not coalesce(public.is_active_member(_tenant), false) then
    raise exception 'NOT_AUTHORISED: approvals are not available to you in this business' using errcode = 'P0001';
  end if;
  v_admin := coalesce(public.is_tenant_admin(_tenant), false);
  v_time := coalesce(public.module_enabled(_tenant, 'timesheets'), false);
  select e.id into v_me from public.employees e where e.tenant_id = _tenant and e.user_id = auth.uid() and e.active;
  select count(*) into v_grants from public.line_managers lm
  where lm.tenant_id = _tenant and lm.manager_employee_id = v_me and (lm.approve_leave or (v_time and lm.approve_timesheets));
  if v_time then
    select count(*) into v_ts from public.timesheets t
    where t.tenant_id = _tenant and t.status = 'submitted'
      and (v_admin or (t.employee_id is distinct from v_me and public.line_manager_of(_tenant, t.employee_id, 'timesheets')));
  end if;
  select count(*) into v_leave from public.leave_requests r
  where r.tenant_id = _tenant and r.status = 'pending' and r.employee_id is distinct from v_me
    and (v_admin or public.line_manager_of(_tenant, r.employee_id, 'leave'));
  return jsonb_build_object('approver', v_admin or v_grants > 0, 'admin', v_admin, 'time_on', v_time, 'timesheets', v_ts, 'leave', v_leave);
end $$;

-- The items themselves, with only what a decision needs: dates, hours and the work breakdown.
-- Never private timesheet notes, entitlements, HR notes, pay or fees. A project the caller cannot open is not named.
create or replace function public.approval_inbox(_tenant uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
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
            'planned_hours', l.planned_hours, 'actual_hours', l.actual_hours, 'client_narrative', l.client_narrative)
            order by l.work_date, l.kind, l.id), '[]'::jsonb)
          from public.timesheet_lines l
          left join public.projects p on p.tenant_id = l.tenant_id and p.id = l.project_id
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
end $$;

revoke execute on function public.set_line_manager(uuid, uuid, uuid, boolean, boolean, integer),
  public.approval_summary(uuid), public.approval_inbox(uuid) from public, anon;
grant execute on function public.set_line_manager(uuid, uuid, uuid, boolean, boolean, integer),
  public.approval_summary(uuid), public.approval_inbox(uuid) to authenticated, service_role;
revoke all on public.line_managers from anon, public;
revoke insert, update, delete, truncate, references, trigger on public.line_managers from authenticated;
