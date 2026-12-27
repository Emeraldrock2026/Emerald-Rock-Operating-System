-- PROPOSED, NOT APPLIED. An optional SharePoint folder address on each project.
-- Additive only: one new empty column on projects (every existing project stays empty), one checking function, one constraint and
-- one history trigger. No existing row, policy, grant or function is changed. Who may read or change the address follows the
-- existing project rules exactly: people who can see the project read it, people who can manage the project change it.
-- The OS stores an address only: no credentials, no copies, no connection to Microsoft.

-- The stored address must already be in its tidy form; src/lib/domain/sharepoint-link.ts produces that form and applies the same rules.
create function public.sharepoint_folder_url_ok(_url text) returns boolean
language sql immutable parallel safe set search_path = public as $fn$
  select coalesce((
    with parts as (
      select substring(_url from '^https://[^/?]+(/[^?]*)') as path, substring(_url from '\?(.*)$') as query
    )
    select length(_url) between 1 and 2000
      -- plain link characters only: no spaces, control characters, quotes, backslashes, @ (user names) or # anywhere
      and _url ~ '^[A-Za-z0-9:/?&=%._~!*''()+,;$-]+$'
      -- https, and the host is exactly one organisation name on sharepoint.com: no port, no extra dots, no hyphens
      -- (so never a personal OneDrive "-my" host, an admin host, or a look-alike domain)
      and _url ~ '^https://[a-z0-9]{1,63}\.sharepoint\.com/'
      and path is not null
      and path !~ '//' and path !~* '%2f|%5c|%00|%2e%2e|%25'
      -- never a system, sharing or guest page
      and path !~* '/(_layouts|_api|_vti_bin|_catalogs)(/|$)'
      -- a folder in a document library of a site or team, directly or as an "existing access" folder link; other ":x:" sharing forms are refused
      and path ~* '^/(:f:/r/)?((sites|teams)/[^/]+/[^/]+|shared%20documents(/|$))'
      and (query is null or (
        query !~ '\?'
        and not exists (
          select 1 from regexp_split_to_table(query, '&') q
          where not (
            (q ~ '^(id|rootfolder)=%2F[A-Za-z0-9_.!~*''()%-]*$'
              and q !~* '%3A%2F%2F' and q !~ '\.\.' and q !~* '%5C'
              and q !~* '%2F(_layouts|_api|_vti_bin|_catalogs)(%2F|$)')
            or q ~ '^viewid=[0-9a-fA-F-]{36}$'
            or q ~ '^(csf|web)=[01]$'))
        and (select count(*) = count(distinct split_part(q, '=', 1)) from regexp_split_to_table(query, '&') q)))
    from parts), false)
$fn$;

alter table public.projects add column sharepoint_folder_url text;

alter table public.projects add constraint projects_sharepoint_folder_url_ok
  check (sharepoint_folder_url is null or public.sharepoint_folder_url_ok(sharepoint_folder_url));

comment on column public.projects.sharepoint_folder_url is
  'Optional address of the project''s folder in SharePoint. An address only: SharePoint stays the source of truth and controls access through Microsoft sign-in. Never a sharing or token link.';

-- Setting, changing or removing the address is kept in the project''s history, like a status change.
create trigger projects_audit_sharepoint after update on public.projects for each row
  when (old.sharepoint_folder_url is distinct from new.sharepoint_folder_url and old.status is not distinct from new.status)
  execute function public.write_audit('project');
