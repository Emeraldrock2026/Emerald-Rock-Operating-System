-- PROPOSED rollback only, NOT APPLIED. Run in one transaction after separate approval and export of needed control audit.
-- Provider must be none before and after. Missing capability denies all River access in this release.
-- Existing memberships/project permissions/financial or HR data are not changed.
drop function public.river_set_grant(uuid,uuid,text[],integer);
drop function public.river_set_settings(uuid,boolean,integer,integer,integer,numeric,integer);
drop function public.river_control_view(uuid);
drop function public.river_access(uuid);
drop table public.river_control_events;
drop table public.river_grants;
drop table public.river_settings;
drop function public.river_owner(uuid);
drop trigger tenants_owner_guard on public.tenants;
drop function public.guard_tenant_owner();
alter table public.tenants drop column owner_user_id;
