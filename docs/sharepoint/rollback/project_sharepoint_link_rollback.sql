-- Removes the SharePoint folder address feature from the database. Any addresses saved on projects are lost (the SharePoint folders
-- themselves are never touched). History rows already written stay. Needs Dan's approval: it drops a column.
drop trigger if exists projects_audit_sharepoint on public.projects;
alter table public.projects drop constraint if exists projects_sharepoint_folder_url_ok;
alter table public.projects drop column if exists sharepoint_folder_url;
drop function if exists public.sharepoint_folder_url_ok(text);
