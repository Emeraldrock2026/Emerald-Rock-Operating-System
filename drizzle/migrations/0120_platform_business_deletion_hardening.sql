-- Narrows who can reach the part of permanent business deletion that builds its commands as it runs.
-- The existing function keeps its body exactly and becomes an internal step that no signed-in or signed-out caller
-- can run. The function the app calls is replaced by a short, fixed one that checks the caller is a platform
-- administrator and only then hands over. Changes no row, table, policy or trigger; deletes nothing.

alter function public.platform_delete_business(uuid, text) rename to platform_delete_business_run;
revoke execute on function public.platform_delete_business_run(uuid, text) from public, anon, authenticated, service_role;
comment on function public.platform_delete_business_run(uuid, text) is
  'Internal step of platform_delete_business(). Not callable through the API; repeats every check itself.';

create function public.platform_delete_business(_tenant uuid, _confirm text)
returns jsonb language plpgsql security definer set search_path = public as $fn$
begin
  if not coalesce(public.is_platform_admin(), false) then
    raise exception 'NOT_AUTHORISED: only a platform administrator can delete a business' using errcode = 'P0001';
  end if;
  return public.platform_delete_business_run(_tenant, _confirm);
end
$fn$;
revoke execute on function public.platform_delete_business(uuid, text) from public, anon;
grant execute on function public.platform_delete_business(uuid, text) to authenticated, service_role;
