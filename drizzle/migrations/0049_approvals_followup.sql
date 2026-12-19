-- Review finding: a line manager who cannot open a project must not read its client narrative either.
-- The project was already left unnamed; the narrative is now blank for such lines. Owner/Admins see everything as before.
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
            'planned_hours', l.planned_hours, 'actual_hours', l.actual_hours,
            'client_narrative', case when l.project_id is null or v_admin or coalesce(public.can_view_project(l.tenant_id, l.project_id), false)
                                     then l.client_narrative else '' end)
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

-- The signed-in person's own line manager, by name only, so they know who decides their leave and time
-- without being given the people directory. Null when none is assigned.
create or replace function public.my_line_manager(_tenant uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_me uuid; v jsonb;
begin
  if auth.uid() is null or not coalesce(public.is_active_member(_tenant), false) then
    raise exception 'NOT_AUTHORISED: this is not available to you in this business' using errcode = 'P0001';
  end if;
  select e.id into v_me from public.employees e where e.tenant_id = _tenant and e.user_id = auth.uid() and e.active;
  if v_me is null then return null; end if;
  select jsonb_build_object('name', m.full_name, 'approve_leave', lm.approve_leave, 'approve_timesheets', lm.approve_timesheets, 'active', m.active)
    into v
  from public.line_managers lm
  join public.employees m on m.tenant_id = lm.tenant_id and m.id = lm.manager_employee_id
  where lm.tenant_id = _tenant and lm.employee_id = v_me;
  return v;
end $$;
revoke execute on function public.my_line_manager(uuid) from public, anon;
grant execute on function public.my_line_manager(uuid) to authenticated, service_role;
