# SharePoint Folder link on projects

Status (28/12/2026): **applied** as migration `0135_project_sharepoint_link.sql` after Dan's authorisation (P1.02), byte-identical to the
reviewed proposal. Read-only check afterwards: optional empty column, constraint, history trigger and checking function present; project
rules unchanged (4); no project held a link. The optional question is also asked when a project is first set up (see P1.02 evidence,
`docs/projects/P1.02-project-setup.md`).

## What it does
- Each project may hold one optional SharePoint folder address. SharePoint stays the source of truth: the OS stores an address only —
  no credentials, no Microsoft sign-in, no Graph or connector calls, no copies, no look-ups, pings or redirects.
- Project → Details shows **SharePoint Folder** (Add / Change / Remove for people who can manage the project; Open for everyone who can see it).
  Project → Documents shows **Open SharePoint Folder** above the existing documents, which are unchanged and separate.
- The link opens in a new tab with `noopener noreferrer` and no referrer. SharePoint decides access through the person's Microsoft sign-in.
- Not shown to clients: there are no client sign-ins, and client token pages, exports, PDFs, River and the project list never select the column.

## Rules (src/lib/domain/sharepoint-link.ts, mirrored by sharepoint_folder_url_ok())
Accepted: `https://<name>.sharepoint.com/` where `<name>` is letters and digits only, pointing at a folder in a document library of a
site or team (`/sites/<site>/<library>/…`, `/teams/…`, root `/Shared Documents/…`), a library view of a folder (`…/Forms/AllItems.aspx?id=/…`),
or a "People With Existing Access" folder link (`/:f:/r/…`). Stored tidy: host lower-cased; only `id`, `rootfolder`, `viewid`, `csf`, `web` kept;
the viewer's own details, tracking fields, the short `e` code and any `#…` are dropped.
Refused: anything not https; user name/password; ports; look-alike or extra-dot hosts; `-my` (personal OneDrive) and `-admin` hosts;
sharing links (`/:f:/s/…`, `/:x:/…` etc.); `_layouts`, `_api`, guest-access pages; token-like fields; site home pages; over 2,000 characters.
Shared cases for both the app and the database: src/lib/domain/sharepoint-link.cases.json.

## Database change (applied 28/12/2026 as migration 0135) — additive only:
1. function `sharepoint_folder_url_ok(text)`;
2. new empty column `projects.sharepoint_folder_url` (every existing project stays empty);
3. constraint so only a tidy, accepted address (or nothing) can be stored;
4. history trigger so setting, changing or removing the address is in the project's audit trail.
No existing row, policy, grant or function changes. Access follows the existing project rules: `can_view_project` to read, `can_manage_project`
to change (Owner/Admin, project admin, or a Resource Manager on the team).
Rollback: `docs/sharepoint/rollback/project_sharepoint_link_rollback.sql` (drops the column, so saved addresses are lost; needs approval).

## Evidence
- `src/lib/domain/sharepoint-link.test.ts` — 55 rule tests.
- `tests/db/local/sharepoint_link.py` — 105 checks in a private local database: roles, cross-business attempts, signed-out, every accepted and
  refused case at the constraint, untidy forms, removal, audit rows, module switch, new business, business deletion, rollback to an identical structure.
- `tests/browser/sharepoint-link/check.py` — 16 mocked screen scenarios at 1280 and 390, including before the database update.

## Limits
- Not tried with a real Microsoft account or real SharePoint link; no request is ever made to check that a folder exists.
- UK/commercial `sharepoint.com` only; government-cloud hosts, custom vanity domains and root-site libraries other than Shared Documents are refused.
- Folder names containing `%`, `@` or a backslash are refused. If SharePoint ever requires the dropped `e` code, the browser-address form still works.
- The address is included in a project's audit snapshot (Owner/Admin-visible), like the rest of the project row.
