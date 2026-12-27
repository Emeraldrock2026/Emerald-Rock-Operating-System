-- Removes the permanent-deletion feature. It cannot bring back a business that was already deleted.
drop function if exists public.platform_deleted_business_files(uuid);
drop function if exists public.platform_delete_business(uuid, text);
drop function if exists public.platform_delete_business_run(uuid, text);
drop table if exists public.platform_business_deletions;
