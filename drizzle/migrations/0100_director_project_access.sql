-- 1. Who is on a project: an active, linked person with an active membership, on its team.
create or replace function public.project_role_of(_tenant uuid, _project uuid)
returns text language sql stable security definer set search_path to 'public' as $$
  select pt.project_role from public.project_team pt
  join public.employees e on e.tenant_id = pt.tenant_id and e.id = pt.employee_id
  where pt.tenant_id = _tenant and pt.project_id = _project
    and e.user_id = auth.uid() and e.active
    and public.is_active_member(_tenant)
  limit 1
$$;

-- An Owner/Admin anywhere; a Resource Manager only on projects whose team they are on.
create or replace function public.project_scope_manager(_tenant uuid, _project uuid)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select coalesce(public.is_tenant_admin(_tenant)
    or (public.has_tenant_role(_tenant, array['resource_manager']::public.tenant_role[]) and public.project_role_of(_tenant, _project) is not null), false)
$$;
revoke all on function public.project_scope_manager(uuid, uuid) from public, anon;
grant execute on function public.project_scope_manager(uuid, uuid) to authenticated, service_role;

create or replace function public.can_view_project(_tenant uuid, _project uuid)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select coalesce(public.module_enabled(_tenant, 'clients_projects') and (
    public.is_tenant_admin(_tenant) or public.project_role_of(_tenant, _project) is not null), false)
$$;

create or replace function public.can_contribute_project(_tenant uuid, _project uuid)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select coalesce(public.module_enabled(_tenant, 'clients_projects') and (
    public.project_scope_manager(_tenant, _project) or public.project_role_of(_tenant, _project) in ('project_admin','member')), false)
$$;

create or replace function public.can_manage_project(_tenant uuid, _project uuid)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select coalesce(public.module_enabled(_tenant, 'clients_projects') and (
    public.project_scope_manager(_tenant, _project) or public.project_role_of(_tenant, _project) = 'project_admin'), false)
$$;

-- 2. Projects: only Owner/Admins create; changes follow project access.
alter policy "Managers can add projects" on public.projects
  with check (public.module_enabled(tenant_id, 'clients_projects') and public.is_tenant_admin(tenant_id));
alter policy "Managers can update projects" on public.projects
  using (public.can_manage_project(tenant_id, id)) with check (public.can_manage_project(tenant_id, id));

-- 3. Project team: only Owner/Admins give or take away access.
alter policy "Project admins add team members" on public.project_team
  with check (public.module_enabled(tenant_id, 'clients_projects') and public.is_tenant_admin(tenant_id));
alter policy "Project admins change team members" on public.project_team
  using (public.module_enabled(tenant_id, 'clients_projects') and public.is_tenant_admin(tenant_id))
  with check (public.module_enabled(tenant_id, 'clients_projects') and public.is_tenant_admin(tenant_id));
alter policy "Project admins remove team members" on public.project_team
  using (public.module_enabled(tenant_id, 'clients_projects') and public.is_tenant_admin(tenant_id));

create or replace function public.guard_project_team()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v_user uuid; v_active boolean;
begin
  -- Only a person newly put on a team is checked; existing memberships and role changes are left alone.
  if auth.uid() is null or (tg_op = 'UPDATE' and new.employee_id = old.employee_id and new.project_id = old.project_id) then return new; end if;
  select e.user_id, e.active into v_user, v_active from public.employees e where e.tenant_id = new.tenant_id and e.id = new.employee_id;
  if not found or not coalesce(v_active, false) or v_user is null
     or not exists (select 1 from public.tenant_memberships m where m.tenant_id = new.tenant_id and m.user_id = v_user and m.status = 'active') then
    raise exception 'PROJECT_ACCESS_PERSON: only active people with an active login can be given project access' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function public.guard_project_team() from public, anon, authenticated;
create trigger project_team_guard before insert or update on public.project_team for each row execute function public.guard_project_team();

-- 4. Planner bookings: managers read and change only bookings on projects they are on; people still see their own.
alter policy "Managers see all allocations; employees see their own" on public.allocations
  using (public.module_enabled(tenant_id, 'resource_planning') and (
    public.is_tenant_admin(tenant_id)
    or (public.is_active_member(tenant_id) and employee_id = public.current_employee_id(tenant_id))
    or (public.is_tenant_manager(tenant_id) and public.can_view_project(tenant_id, project_id))));
alter policy "Managers can add allocations" on public.allocations
  with check (public.module_enabled(tenant_id, 'resource_planning') and public.project_scope_manager(tenant_id, project_id));
alter policy "Managers can update allocations" on public.allocations
  using (public.module_enabled(tenant_id, 'resource_planning') and public.project_scope_manager(tenant_id, project_id))
  with check (public.module_enabled(tenant_id, 'resource_planning') and public.project_scope_manager(tenant_id, project_id));
alter policy "Managers can remove allocations" on public.allocations
  using (public.module_enabled(tenant_id, 'resource_planning') and public.project_scope_manager(tenant_id, project_id));

-- Hours booked on projects the manager cannot see, as totals only, so capacity and clashes stay right.
create or replace function public.planner_hidden_bookings(_tenant uuid, _from date, _to date)
returns table(employee_id uuid, day date, hours numeric)
language plpgsql stable security definer set search_path to 'public' as $$
declare v_me uuid;
begin
  if auth.uid() is null or not coalesce(public.is_tenant_manager(_tenant), false)
     or not coalesce(public.module_enabled(_tenant, 'resource_planning'), false) then return; end if;
  if coalesce(public.is_tenant_admin(_tenant), false) then return; end if;
  if _from is null or _to is null or _to < _from or _to - _from > 100 then
    raise exception 'BAD_RANGE: choose up to 100 days' using errcode = 'P0001';
  end if;
  select e.id into v_me from public.employees e where e.tenant_id = _tenant and e.user_id = auth.uid() and e.active;
  return query
    select a.employee_id, a.allocation_date, sum(a.hours)
    from public.allocations a
    where a.tenant_id = _tenant and a.allocation_date between _from and _to
      and a.employee_id is distinct from v_me
      and not exists (select 1 from public.project_team pt where pt.tenant_id = _tenant and pt.project_id = a.project_id and pt.employee_id = v_me)
    group by a.employee_id, a.allocation_date;
end $$;
revoke all on function public.planner_hidden_bookings(uuid, date, date) from public, anon;
grant execute on function public.planner_hidden_bookings(uuid, date, date) to authenticated, service_role;

-- 5. Money and registers follow project access; the number register and commercial history are Owner/Admin only.
alter policy "Commercial users can see fees and budget hours" on public.project_commercials
  using (public.has_commercial_access(tenant_id) and public.can_view_project(tenant_id, project_id));
alter policy "Commercial users can add fees and budget hours" on public.project_commercials
  with check (public.has_commercial_access(tenant_id) and public.can_view_project(tenant_id, project_id));
alter policy "Commercial users can change fees and budget hours" on public.project_commercials
  using (public.has_commercial_access(tenant_id) and public.can_view_project(tenant_id, project_id))
  with check (public.has_commercial_access(tenant_id) and public.can_view_project(tenant_id, project_id));
alter policy "Managers read the number register" on public.project_numbers
  using (public.module_enabled(tenant_id, 'clients_projects') and public.is_tenant_admin(tenant_id));
alter policy "Audit visibility follows the source information" on public.audit_log
  using ((category = 'commercial' and public.has_commercial_access(tenant_id) and public.is_tenant_admin(tenant_id))
    or (category <> 'commercial' and public.is_tenant_admin(tenant_id))
    or (category = any (array['tenant', 'module']) and public.is_platform_admin()));

-- 6. The enquiry pipeline, proposals, signing and the workload forecast are Owner/Admin only.
create or replace function public.bd_access(_tenant uuid)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select coalesce(auth.uid() is not null and public.is_tenant_admin(_tenant) and public.has_commercial_access(_tenant), false)
$$;

-- 7. Client names on project lists only for projects the person can see.
create or replace function public.my_project_client_names(_tenant uuid)
returns table(project_id uuid, client_name text)
language sql stable security definer set search_path to 'public' as $$
  select p.id, c.name
  from public.projects p
  join public.clients c on c.tenant_id = p.tenant_id and c.id = p.client_id
  where p.tenant_id = _tenant
    and public.is_active_member(_tenant)
    and public.can_view_project(_tenant, p.id)
$$;

-- 8. Existing functions are changed from their installed definitions, so later rules in them are kept.
create function pg_temp.patch_fn(_name text, _from text, _to text, _regex boolean) returns void language plpgsql as $$
declare v_oid oid; v_def text; v_new text; v_n int;
begin
  select count(*), min(p.oid) into v_n, v_oid from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = _name;
  if v_n <> 1 then raise exception 'patch %: expected one function, found %', _name, v_n; end if;
  v_def := pg_get_functiondef(v_oid);
  v_new := case when _regex then regexp_replace(v_def, _from, _to) else replace(v_def, _from, _to) end;
  if v_new = v_def then raise exception 'patch %: nothing matched %', _name, _from; end if;
  execute v_new;
end $$;

select pg_temp.patch_fn('client_worklog', 'and (_project is null or l.project_id = _project)',
  'and (_project is null or l.project_id = _project)' || E'\n    and public.can_view_project(_tenant, p.id)', false);
select pg_temp.patch_fn('project_hours_review', 'p.id = _project)) then', 'p.id = _project and public.can_view_project(_tenant, p.id))) then', false);
select pg_temp.patch_fn('project_hours_review', 'and (_project is null or p.id = _project)',
  'and (_project is null or p.id = _project)' || E'\n    and public.can_view_project(_tenant, p.id)', false);
select pg_temp.patch_fn('save_timesheet',
  'not coalesce\(public\.is_tenant_manager\(v_sheet\.tenant_id\), false\)\s+and not coalesce\(public\.employee_allocated_to\(v_sheet\.tenant_id, v_project\), false\)',
  'not coalesce(public.can_view_project(v_sheet.tenant_id, v_project), false)', true);
select pg_temp.patch_fn('save_timesheet', 'you can only record time on projects you are planned on', 'you can only record time on projects you have been given access to', false);
select pg_temp.patch_fn('save_expense',
  'not coalesce\(public\.is_tenant_manager\(_tenant\), false\)\s+and not coalesce\(public\.employee_allocated_to\(_tenant, v_project\), false\)',
  'not coalesce(public.can_view_project(_tenant, v_project), false)', true);
select pg_temp.patch_fn('save_expense', 'you can only record expenses on projects you are planned on', 'you can only record expenses on projects you have been given access to', false);
-- A draft timesheet takes planned work only from projects the person has been given access to.
select pg_temp.patch_fn('open_timesheet',
  '(select a\.tenant_id, v_sheet\.id, a\.allocation_date, ''project_chargeable'', a\.project_id, a\.hours, a\.hours, a\.id\s+from public\.allocations a\s+where a\.tenant_id = _tenant and a\.employee_id = v_emp)',
  '\1 and public.can_view_project(_tenant, a.project_id)', true);
-- Approvers who are not on a project see the hours and amounts, not the project's reference or name.
select pg_temp.patch_fn('approval_inbox', 'left join public.projects p on p.tenant_id = l.tenant_id and p.id = l.project_id',
  'left join public.projects p on p.tenant_id = l.tenant_id and p.id = l.project_id and public.can_view_project(l.tenant_id, p.id)', false);
select pg_temp.patch_fn('expense_inbox', 'left join public.projects p on p.tenant_id = x.tenant_id and p.id = x.project_id',
  'left join public.projects p on p.tenant_id = x.tenant_id and p.id = x.project_id and public.can_view_project(x.tenant_id, p.id)', false);
drop function pg_temp.patch_fn(text, text, text, boolean);