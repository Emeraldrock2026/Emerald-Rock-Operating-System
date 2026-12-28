-- P1.03 personal tasks: an active membership and an active linked person are both required, just like My Space.
-- Strengthens only the new personal_tasks policies; changes no existing grants, memberships, roles or business rows.
create function public.personal_tasks_access(_tenant uuid) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.is_active_member(_tenant) and exists (select 1 from public.employees e where e.tenant_id = _tenant and e.user_id = auth.uid() and e.active), false)
$$;
revoke execute on function public.personal_tasks_access(uuid) from public, anon;
grant execute on function public.personal_tasks_access(uuid) to authenticated, service_role;
alter policy personal_tasks_read on public.personal_tasks using (user_id = (select auth.uid()) and (select public.personal_tasks_access(tenant_id)));
alter policy personal_tasks_add on public.personal_tasks with check (user_id = (select auth.uid()) and (select public.personal_tasks_access(tenant_id)));
alter policy personal_tasks_edit on public.personal_tasks using (user_id = (select auth.uid()) and (select public.personal_tasks_access(tenant_id))) with check (user_id = (select auth.uid()) and (select public.personal_tasks_access(tenant_id)));
alter policy personal_tasks_remove on public.personal_tasks using (user_id = (select auth.uid()) and (select public.personal_tasks_access(tenant_id)));
