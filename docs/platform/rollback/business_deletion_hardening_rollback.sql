-- Puts permanent business deletion back to the single function it was before the hardening change.
drop function if exists public.platform_delete_business(uuid, text);
alter function public.platform_delete_business_run(uuid, text) rename to platform_delete_business;
revoke execute on function public.platform_delete_business(uuid, text) from public, anon;
grant execute on function public.platform_delete_business(uuid, text) to authenticated, service_role;
