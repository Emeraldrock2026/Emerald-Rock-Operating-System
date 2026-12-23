# Emerald Rock OS — architecture and permission model

## Platform
- One shared app and one shared database. Every tenant-owned row carries `tenant_id`.
- Database: Lovable Cloud. Schema changes are versioned migrations.
- Environments: today one Lovable Cloud database serves both the preview and any published app.
  A separate production environment must be set up before live business use. The app shows the
  current environment in its header.
- Privileged keys stay server-side; the browser only holds the publishable key.

## Tenancy
- `tenants` (business settings, branding, status managed by the platform).
- `tenant_memberships` (user, tenant, role, status, commercial grant, invited/activated info).
  User identity (auth) is separate from membership. One user can hold several memberships.
- Access check used by every policy: `is_active_member(tenant_id)` = membership active AND tenant
  active, resolved from `auth.uid()` — never trusted from the browser.
- Cross-tenant links are blocked with composite foreign keys `(tenant_id, id)`, e.g. a project's
  `(tenant_id, client_id)` must reference `clients(tenant_id, id)`.
- Switching tenant clears all cached data before the next tenant loads.
- Files (logos): private bucket, access by membership lookup, not by folder name.

## Sign-in and navigation
- Email and password only; public sign-up is switched off. New people arrive through an invitation
  email and choose a password on `/reset-password?welcome=1`; existing logins are added directly and
  their invitation activates on next sign-in (`activate_my_memberships()`).
- Every business page lives under `/t/<tenantId>/…`, so direct links name the business and all
  cached data is keyed by tenant; switching business drops other tenants' cached data.
- `/select-business` returns people to their last business (stored per user in the browser) or lets
  them choose; single-business users go straight in.

## Platform administration

- Area at `/admin` (businesses list) and `/admin/businesses/<id>` (setup, Owner/Admins, suspend/reactivate). Setup counts come from `platform_tenant_overview()` (platform admins only; counts and module ids, no operational rows); setup stages are defined in `src/lib/domain/tenant-setup.ts`.
- `platform_admins` table, seeded only by a migration/SQL run by the owner. No public form or flag.
- Platform admins manage tenants, tenant status, initial owner invitations and module availability.
- Platform admin status grants **no** read access to tenant operational data (employees,
  projects, allocations, budgets). Infrastructure administrators of the backend provider can still
  access the database directly; this design does not prevent that.
- No impersonation or "view as tenant" in Release 1.

## Modules
| Identifier | Module | Depends on |
|---|---|---|
| (core) | Auth, memberships, roles, settings, module config, audit, employee directory & capacity | — |
| `clients_projects` | Clients & Projects | — |
| `resource_planning` | Resource Planning | `clients_projects` |
| `commercial` | Commercial (agreed fee, budget hours) | `clients_projects` |
| `timesheets` | Time (weekly timesheets, approval, approved client worklog, project hours review) | `clients_projects` |

- `tenant_modules` (tenant, module, enabled, changed_by, changed_at). Only platform admins write it.
- Policies on module-owned tables require `module_enabled(tenant_id, '<module>')`, so a disabled
  module rejects direct data access, not just navigation. Data is kept when disabled.
- Enable is blocked while a dependency is off; disable is blocked while a dependant is on.

## Permission matrix (tenant)
| Capability | Owner/Admin | Resource Manager | Employee |
|---|---|---|---|
| Tenant settings, users, invitations | Yes | No | No |
| Tenant audit history | Yes | No | No |
| Employee directory & capacity (manage) | Yes | Yes | Own record only (read) |
| Clients (view/manage) | Yes | Yes | No |
| Projects (view/manage) | Yes | Yes | Read basic details of allocated projects |
| Allocations (view all/manage) | Yes | Yes | View own only |
| Commercial fee & budget hours | Yes | Only with commercial grant | No |
| Commercial change history | Yes | Only with commercial grant | No |
| Own weekly timesheet (record, submit, recall) | Yes, if linked to a person | Yes, if linked | Yes, if linked |
| Other people's timesheets; approve or return | Yes (own time only as solo Owner/Admin, confirmed with a reason) | No | No |
| Approved client worklog (no private notes, no rates) | Yes | Yes | No |
| Project hours review (approved hours v budget hours) | Yes | Only with commercial grant | No |

Commercial values live in a separate `project_commercials` table so the restriction is enforced by
its own policies. The rules are mirrored in `src/lib/domain/permissions.ts` for the UI; the
database policies are the source of truth.

## Database objects (migrations in `drizzle/migrations/`)
- Core: `tenants`, `modules`, `tenant_modules`, `tenant_memberships`, `platform_admins`,
  `platform_admin_bootstrap` (service-only), `audit_log` (append-only).
- Operational: `employees`, `working_patterns`, `clients`, `projects`, `project_reference_counters`
  (service-only), `project_commercials`, `allocations`.
- Every editable table has `created_at/by`, `updated_at/by` and `version` (bumped on each update) so
  the app can detect stale edits by updating `where version = <seen>`.
- Allocations carry an optional `client_request_id` (unique per tenant) to make retries safe.
- Guards raise errors with stable prefixes the UI can translate, e.g. `EMPLOYEE_INACTIVE`,
  `PROJECT_NOT_ALLOCATABLE`, `PROJECT_HAS_FUTURE_ALLOCATIONS`, `PATTERN_REWRITES_HISTORY`,
  `MODULE_DEPENDENCY_DISABLED`, `MODULE_HAS_DEPENDANTS`, `SELF_CHANGE`, `LAST_OWNER`,
  `PLATFORM_ONLY`, `CURRENCY_LOCKED`, `CROSS_TENANT_REFERENCE`.
- Working patterns: a change may not alter capacity on past dates that already have allocations;
  add a new pattern from today instead.
- First platform admin: an approved email in `platform_admin_bootstrap` calls
  `claim_platform_admin()` after signing in with a confirmed email; the entry is then consumed.
- `tests/db/access_acceptance.sql` exercises isolation, roles, modules and guards inside one
  transaction that always rolls back. Expected result: `RESULT passes=71 fails={}`.

## Planning rules (see `src/lib/domain/`)
- Allocation dates are date-only values. Capacity comes from effective-dated working patterns.
- Allocated = sum of hours; remaining = capacity − allocated; over-allocation = anything above.
- Planned allocation % = allocated ÷ capacity; shown as "No capacity configured" when capacity is 0.
- Capacity excludes leave and public holidays in Release 1.

## Future modules (roadmap only — not built, cannot be enabled)
Expanded Commercial Reporting · CRM & Opportunities · Programme & Project
Controls · NEC/JCT Contract Registers · Documents & Project Governance · People & HR · Assets &
Equipment · Property · Advanced Reporting & Integrations.

## Module switches (stage 4)
Platform admins switch modules per business on the business page. The UI uses `switchBlockedReason()`; the database trigger `guard_tenant_module` enforces dependencies and every module table's policies call `module_enabled()`. Changes are audited (category `module`). Module pages use `RequireModule`; open sessions refresh business context every minute.

## People and working hours (stage 5)
`/t/<id>/people` lists employees (Employees see only their own linked record as "My hours"); `/t/<id>/people/<employeeId>` edits details, active status, the linked login (Owner/Admin) and working patterns. A new pattern applies from its date until the next one; earlier weeks keep their old hours. `guard_working_pattern` refuses past-dated changes once work is booked after that date; only upcoming patterns can be removed. Period and validation rules: `src/lib/domain/working-patterns.ts`.

## Clients & Projects (stage 6)
`/t/<id>/clients`, `/t/<id>/projects`, `/t/<id>/projects/<projectId>`, each wrapped in `RequireModule("clients_projects")`. `guard_project_client` refuses inactive clients on new or re-pointed projects (`CLIENT_INACTIVE`). Employees cannot read `clients`; `my_project_client_names(tenant)` returns client names only for projects the caller may see. Status changes offered in the UI come from `allowedStatusTransitions()`; closing still needs future allocations resolved (`guard_project_status`).

## Commercial
Fee and budget hours live in project_commercials (one row per project), readable/writable only via has_commercial_access (module on + Owner/Admin or Resource Manager with grant). History is read from audit_log category commercial.

## Resource planner
Weekly grid at /t/:tenantId/planner (RequireModule resource_planning). Capacity per day comes from the effective-dated working pattern for that date (capacityOn); over-allocation, out-of-dates and On Hold bookings need confirmation in the UI; the database refuses inactive people and Draft/Completed/Archived projects. Employees see only their own row, read-only.

### Lookahead, colours, gaps and internal time (migrations 0090, 0091)
- **View rules** live in `src/lib/domain/planner-view.ts` (tested): `projectColour(id)` hashes the permanent project id to one of twelve hues in two styles, so a colour never depends on the week, person, filter or load order; every chip also carries `shortCode(reference)`. Internal activities, leave and closures have fixed tokens (`--plan-*` in styles.css, never from branding).
- **Lookahead**: `from` (always a Monday), `weeks` (1, 4 or 8) and `gaps` are URL search values on `/planner`. `planEntriesQuery` reads both booking tables page by page for the whole range.
- **Gaps**: `planDay(patternHours, block, hours)` gives each day's available, booked, free and over hours; `planTotals` adds daily gaps and never nets them against over-booking. A blocked day (closure, approved leave) has no gap; work on it is a clash, reported apart. Gaps always use every booking of the day, whatever filter is showing. A person with no working pattern shows no gaps and says so.
- **Internal time**: `internal_allocations` (tenant_id, employee, activity in business_development/admin/training/management/other, date, hours, note, version). Same policies as `allocations` (managers write, employees read their own, Resource Planning on), no access for signed-out callers, `guard_internal_allocation()` applies the same person, closure and leave rules, `write_audit('allocation')` records changes, deactivating a person flags future rows. It is never read by invoicing, timesheets, project financials, utilisation or the workload forecast, so nothing billable or project-shaped comes from it.
- **Where internal time counts**: the planner, My Team and My Business planned hours (`teamWeekAllocationsQuery`), and AI rebalancing (`reserved` in `RbInput` lowers the hours a day can take). Finance utilisation, the finance forecast and the workload forecast still count project bookings only.
- **Booking**: a key chip dragged onto a day, or selected and then a day chosen (click, tap or Enter), only opens `DayDialog` prefilled with `fillHours(free)`. Saves insert a new line or update the opened line by id and version; nothing is replaced silently. Checked by `tests/db/planner_internal_acceptance.sql` (62 rolled-back checks) and `tests/browser/planner/planner.py` (mocked, 1280 and 390).


### Diary, My Team and My Space on the same plan (migration 0092)
- One source: `planEntriesQuery` (project and internal bookings), working patterns and `useAvailability` feed the Planner, My Team (`t.$tenantId.team.tsx`), the Diary week (`components/diary/diary-week.tsx`) and the My Space dashboard (`components/my-space/dashboard.tsx`). All four call `planDay`/`planTotals`/`groupDay` and `makeLook`, so colours, codes, gaps, over-booking and clashes cannot disagree. Only the Planner edits bookings; the others have no booking controls. `RangeControls` holds the shared date controls.
- My Team is read-only: 1, 4 (default) or 8 weeks from a Monday in the address, weekly booked/available, daily gaps, clash totals, a colour mix bar per person and a read-only day view (`DayView`).
- `diary_whereabouts`: one optional place per person per day (six fixed codes mirrored in `domain/whereabouts.ts`). Written only by the person (`hr_self`); read by them and by `is_tenant_manager`. Not audited, never a booking.
- `manager_flags`: function-only (no grants to signed-in users, no policies). `raise_manager_flag` addresses the caller's current active line manager and is idempotent on a request id; `my_manager_flags` and `manager_flag_inbox` are the only reads; `resolve_manager_flag` is for the raiser or the named recipient while they are still that person's line manager. A reassigned or inactive manager loses access at once and a new manager never sees flags addressed to someone else. Owner/Admins and Resource Managers get nothing. Never written to `audit_log`. Open flags to a manager count in Notifications (`flagsOpen`).
- Training expiry (`domain/training-expiry.ts`): expired, due within 30 days and completed certifications with no expiry date are separate states, from existing `training_records` under their existing policies (the person, or Owner/Admins for the team panel on My Team).
- Checks: `tests/db/diary_flags_acceptance.sql` (113, rolled back) and `tests/browser/diary/diary.py`.

## Rebalancing suggestions
suggestRebalance (src/lib/rebalance.functions.ts) runs as the signed-in user (RLS), requires is_tenant_manager + resource_planning, sends only this business's week (ids, names, job titles, hours; no emails or commercial data) to the AI Gateway, then filters every proposal through validateProposals (src/lib/domain/rebalance.ts). Changes are saved only after the user confirms, version-checked.

## Branding and appearance
Tenants carry brand_colour (primary), accent_colour (navigation), logo_path, logo_dark_path and default_appearance; Owner/Admins edit them (existing tenant update policy). Logos are in the private tenant-branding bucket under <tenant_id>/, readable by members, writable by that business's Owner/Admins; shown through short-lived signed links. user_preferences holds each person's Light/Dark/System choice (own row only). Checks: tests/db/branding_acceptance.sql.

## Overview cards and CSV exports (stage 9)
Which cards and exports a person gets is decided by `overviewCards` / `availableExports` in `src/lib/domain/exports.ts`, derived from `can()`. Exports are built in the browser from ordinary reads, so row-level policies (tenant, module switches, role, commercial grant) decide every row; the fees export only exists for people with commercial access while Commercial is on. Cells that start with = + - @ are prefixed with ' to stop spreadsheet formula injection.

## Project groundwork (project stage 1)
- Project modules (15) sit in `modules` with kind='project'. Platform admin switches them per business; project admins (Owner/Admin, Resource Manager, or a project team member with role Project admin) choose from those per project (`project_modules`). Switching off hides records and blocks new ones; Project admins can still read historic records.
- `project_team` (project_admin / member / viewer), `project_organisations`, `project_key_dates`, `project_folders`, project fields for description, address and contract.
- `project_templates` (Owner/Admin): modules + folder paths; `apply_project_template()` skips modules not on for the business.
- Shared records: `project_records`, `record_links` (target shown via `linked_record_summary()`, which explains restrictions rather than breaking), `record_comments`; all audited under category project_detail. `project_activity()` feeds the project dashboard.
- Checks: tests/db/project_foundation_acceptance.sql and the project section of access_acceptance.sql.

## Project photos and documents (stage P2)
- `project_files` (one row per photo/document, module `photos` or `documents`, optional folder, caption, tags) and append-only `project_file_versions`.
- Files live in the private `project-files` bucket at `<tenant>/<project>/<module>/<file>/<upload>-<name>`. Storage policies parse the path: read = can_view_project and (module active or project manager); upload = can_contribute_project and module active. No update/delete policies, so versions are immutable.
- New files and new versions are registered only through `record_project_file_version()`, which re-checks access, the path and that the object exists; `current_version` cannot be changed directly.
- Contributors can add folders while Photos or Documents is active. Checks: `tests/db/project_files_acceptance.sql`.

## Drawing register (stage P3)
- A drawing is a `project_records` row (module `drawings`, `fields.number` unique per project, `fields.discipline`). Its files are one `project_files` row (module `drawings`) whose versions back each revision.
- `drawing_revisions`: revision code, rank (series order then number), revision date, received date, file version, and a separate `authorised` flag (at most one per drawing). Inserted only by `add_drawing_revision()`, which enforces the project's sequence (`drawing_register_settings`: series such as P,C or A-Z, digit count) and that each revision is later than the latest. Uploading never authorises; `set_drawing_authorised()` is project-admin only and refused when the module is off.
- `drawing_revision_rank()` mirrors `parseRevision` in src/lib/domain/drawings.ts. Checks: `tests/db/drawings_acceptance.sql`.
- Project access helpers (`can_view/contribute/manage_project`, `project_module_active`) always return true/false (migration 0012); before that a null result let `if not ...` checks in functions pass.

## AI drawing comparison and change register (stage P4)
- `compareDrawingRevisions` (src/lib/compare.functions.ts, signed-in) checks `can_compare_drawing()` as the user, reads both revision files through the user's own access, sends them to the AI Gateway, cleans the output with `cleanFindings` (src/lib/domain/comparison.ts), then stores the run with `save_drawing_comparison()` (server-only, service role). Failed or unreadable runs are recorded as failed with no findings.
- `comparison_findings` are unique per (from revision, to revision, fingerprint), so reruns update "last seen" and never duplicate; reviewer decisions survive reruns.
- `review_comparison_finding()` (project admins, Drawings on): reject, accept or amend. Accept/amend needs Change control on and creates or appends to one draft `project_records` change (module change_control) per revision pair, linked to the drawing. Findings in a non-draft change are locked. No approval, entitlement or valuation fields exist.
- Checks: `tests/db/comparison_acceptance.sql` (run via the SQL tool).

## Progress and delay reports (P5)
- Drafts are `project_records` (modules progress_reports / delay_reports) with content in `fields`; contributors draft, project admins issue.
- Issuing builds a branded PDF from a snapshot, stores it in project-files under the report module, and calls `issue_project_report()`. `report_issues` (select-only) keeps issue number, snapshot, content hash and exact file version. Identical re-issues are refused (DUPLICATE_ISSUE); edits after loading are refused (STALE_EDIT).
- Module off: no new drafts or issues; project admins still see history. Checks: tests/db/reports_acceptance.sql.

## RFIs, early warnings and programmes (P6)
- All three are `project_records`; module fields live in `fields`. Shared comments (`record_comments`) and links (`record_links`, shown through `linked_record_summary`, which explains restricted links) are used by every register.
- `guard_register_record()` checks allowed statuses, sets `is_closed`, needs a response before an RFI is responded/closed, and a programme file before a programme is current. Closing, reopening, making current or superseding is for project admins. Making a programme current supersedes the previous one.
- Stage P7 adds QA, handover, RAMS, deliveries, procurement and assets and plant to the same guard: QA needs a result before passed/failed; procurement needs a supplier before awarded/ordered; handover and RAMS need a file before submitted/accepted/approved, and once accepted/approved the file cannot be swapped (`FILE_LOCKED`). Uploading never changes status, so RAMS are only approved by a project admin. Admin-only statuses: QA closed, handover accepted, RAMS approved/rejected/superseded, delivery cancelled, procurement awarded/closed. Closed records get `completed_on`. Checks: `tests/db/registers_stage7_acceptance.sql`.
- A procurement package can only become ordered from awarded (`guard_procurement_order()`, `ORDER_NEEDS_AWARD`), so the admin-only award step cannot be skipped.
- Reference codes: `record_reference_code()` (e.g. PRO progress reports, PRG programmes, DEL delay reports, DLV deliveries, PCM procurement).
- Checks: tests/db/registers_acceptance.sql.

## Milestones (dashboard stage 3)
- `project_milestones` (baseline, forecast, actual, database-stamped forecast_updated_on) follows the Programmes project module: viewers read while it is on, project admins also read historic; project admins add, contributors update forecast/actual.
- Baselines change only via `set_milestone_baseline()` (project admin, module on, version check, reason for any re-baseline). Every baseline is written to append-only `milestone_baselines`; direct baseline updates are refused (BASELINE_LOCKED).
- Checked by `tests/db/milestones_acceptance.sql`.

## Commercial forecast (dashboard stage 4)
- `project_commercials` also holds forecast_final_account, forecast_note and database-stamped forecast_updated_on (same commercial-only policies).
- `change_estimates` (one per change register item) is readable only with commercial access on projects the person can view; writes need change control on for the project. Checked by `tests/db/commercial_forecast_acceptance.sql`.

### Budget basis and adjustments (dashboard stage 4)
- `project_commercials.budget_basis` (revenue | expenditure | cost) and `original_budget` (backfilled from agreed fee). Same commercial-access policies as the fee.
- `budget_adjustments`: append-only (guard trigger raises ADJUSTMENT_LOCKED on update/delete), reason required, non-zero amount, audited under 'commercial'. Read/insert need commercial access and project view. Verified by `tests/db/budget_basis_acceptance.sql`.
- Variance compares forecast with original + adjustments; on revenue a higher forecast is favourable, on expenditure/cost it is adverse.

## Health score (dashboard stage 5)
- `project_health_settings`: per-project relative integer weights 0–100 (defaults actions 30, milestones 30, QA 20, commercial 20). At least one positive. Read: project viewer with Clients & Projects on. Insert/update: project manager with module on. Composite project FK, version stamps and append-only audit events; no delete grant.
- `getProjectHealth` authenticates every request, checks project/business access and active modules, reads all pages under user RLS and calculates `projectHealth` in `src/lib/domain/health.ts`. Commercial inputs are never read or returned without `has_commercial_access`. No shared health score cache/table: users with different access can see different explicitly scoped scores.
- Rule version 1: dated open actions = share not overdue ×100; milestones = average clamp(100 − positive variance in calendar days ×100/28 −25 if stale); QA = passed/(passed+failed) ×100; commercial = clamp(100 − adverse variance/current adjusted budget ×500 −25 if stale). Actual milestone date takes precedence. Positive budget is required; revenue shortfall and expenditure/cost overrun are adverse. Forecast update older than 28 days or absent is stale. Pending estimated changes remain separate.
- Available positive-weight dimensions are normalised; missing never means zero or success. Coverage = available weight/applicable positive weight; disabled/restricted/zero-weight inputs are excluded. Missing/stale inputs make the score provisional. Green ≥80, amber ≥50, red <50. Unresolved failed QA or an unachieved milestone >14 days late caps at 49 regardless of weights. No available data means Not available.
- Three priority actions are deterministic, ordered by adverse/missing/stale severity then label. Gateway GPT-6.1 Terra (user-selected permitted alternative) writes interpretation only from the first 40 authorised evidence sources; citation IDs are validated, supplied facts displayed separately, no automatic generation/replay or saving. AI failure leaves scoring intact. Evidence links open register items or the milestones/commercial section.
- Checks: `health.test.ts` and rolled-back `tests/db/health_acceptance.sql`; all real projects remain untouched.

## Business dashboard configuration (dashboard stage 6)
- `tenant_dashboard_settings` holds validated ordered/visible widgets, display-only register status colours, default health weights and separate milestone/commercial freshness thresholds (integer 1–365 calendar days). No row means the original six widgets, 30/30/20/20 weights and 28-day freshness, so deployment does not write to existing businesses.
- Read: active business member with Clients & Projects on; write: business Owner/Admin with that module on. No delete grant. Database validation, version stamps and append-only audit prevent invalid settings, stale edits and cross-business writes. Settings contain no project facts or commercial values; every dashboard read still uses project/module/RLS access.
- Widgets render in configured order. Hiding a widget does not delete records or remove its inputs from health. Disabled modules and restricted commercial widgets remain unavailable even when configured visible.
- Business weights are live defaults for projects without explicit overrides. Existing project weights remain explicit overrides. Project managers can save overrides or select “Use business weights”; the latter sets `inherit_business_weights` without deleting history. Business admins do not silently overwrite project choices.
- Freshness is strictly older than the chosen threshold, or missing an update date; milestone flags, commercial warning and health stale deductions agree. Scoring formulas, 14-day milestone critical override and unresolved failed-QA override are unchanged.
- Status colours label dashboard outstanding-action statuses only. They never change open/closed totals, QA pass/fail charts, deadlines, approvals or health outcomes. Colour labels and overdue warnings remain visible. Business/project module switches retain authority.
- Changes apply on dashboard load/refetch; saving invalidates this business's cached reads. AI explanations always calculate from a fresh authorised snapshot including current settings.
- Tests: `dashboard-settings.test.ts`, `tests/db/dashboard_settings_acceptance.sql`, and the extended full access acceptance transaction; fixtures are isolated and rolled back.
- D6 verification: 179 domain checks, 19 settings permission/validation checks and 71 full access checks passed. Demo settings were saved/read back/restored through the UI; existing project overrides survived, freshness applied, desktop/phone rendering had no overflow or runtime errors. Real business/project data was not edited.

## Client profiles (C1)
- Existing `clients` remain the legal-entity anchor, with whitelisted non-financial identity/relationship JSON, an immutable internal reference, optional tenant-composite `client_groups` link and evidence-stamped identity verification. No existing clients are copied, merged or automatically verified.
- `client_contacts` stores one person's multiple roles per client. Existing inline CRM contacts and project organisations are retained; linking those to future appointment roles requires deliberate reconciliation, not automatic matching.
- C1 uses the existing safe access boundary: active business managers with Clients & Projects enabled view/create/edit identity and contacts. Employees/project viewers do not gain whole-client access; platform administrator status alone grants none. Only business Owner/Admin verifies identity or accepts/rejects proposals. Delegated/project-scoped profile projections and configurable field permissions are later scope, not claimed as implemented.
- `client_profile_changes` is read-only through the Data API; authenticated guarded functions submit/review proposals. After identity is verified, name/profile/group edits require a proposal. Acceptance version-checks the original, records the decision and resets verification; evidence must be checked again. Direct verification stamps and verified identity replacements are refused by a trigger. Client/contact/group/proposal changes use append-only audit; owners alone can read this history under existing policies.
- Company numbers remain text, including leading zeroes. UK number formats are checked; other jurisdictions remain unverified rather than applying UK rules or pretending a registry lookup occurred. Recording an identity check requires complete core identity fields and an explicit evidence source. Placeholder information stays incomplete.
- Relationship status, identity completeness/verification and onboarding approval are distinct. Onboarding approval remains Not assessed. Opportunity/payment measures are Not available, never invented; no commercial, debt or payment defaults are permitted in profile JSON. No new exports, notifications, documents or AI exposure are enabled in this stage.
- Existing project financials, signed/issued files and project fields are never mutated by a client profile update. Guided readiness rules and external submissions remain later stages.

## Client appointments (C2)
- Multiple `project_appointments` per project store independent services, date-only stages, explicit contracting/invoicing entities and frozen entity-name snapshots. Entity/project links are immutable after creation; client changes never synchronise into appointments.
- Read requires `can_view_project`; create/edit requires `can_manage_project`, both of which enforce business membership and Clients & Projects availability. Appointment contacts are links to existing active contacts of either named entity, not copies. Narrow authenticated functions return only linked contact details to project viewers and selectable entities/contacts to project managers; they do not unlock the whole client directory.
- `client_commercial_defaults` and `appointment_commercials` are separately commercial-protected. Commercial appointment access additionally requires project visibility; editing additionally requires project management. No commercial values live in operational records, identity JSON, exports or AI inputs.
- Default copying is explicit, captures source version and resets confirmation. Later client-default edits never rewrite appointment terms. Service stages have separate scope and dates; fees are never presumed to cover another engagement.
- Appointment documents link an exact existing project file version, checked against that project's module availability. No files are duplicated. Stamped versions support stale-edit refusal and changes are audited through client/commercial categories.
- The client directory is now a horizontally scrollable spreadsheet with linked client names; profile summaries remain at the top of individual profiles.
- Guided approvals/readiness, configurable delegation, PO document handling and affected-appointment review remain later scope; execution status and term confirmation are not onboarding approval.

## Appointment PO documents and readiness requirements
- PO documents link an exact project file version from appointment_commercials (po_file_id/po_file_version), so only commercial users see them; guard_po_document() requires the file to belong to the appointment's project with its module active.
- tenant_readiness_settings holds per-business boolean requirements (Owner/Admin write, active members read, audited); readinessRequirements() in src/lib/domain/readiness.ts applies defaults for missing keys.

## Time (ERC internal release 1; migrations 0039–0040)
- Tables `timesheets` (one per tenant, person and Monday `week_start`), `timesheet_lines` and append-only `timesheet_events`. Signed-in users have SELECT only; every write goes through SECURITY DEFINER functions that lock the timesheet row, check the caller and compare `version` (`STALE_RECORD`).
- Identity: `my_timesheet_employee()` uses the employee row whose `user_id` is the caller. No link means `NOT_LINKED`; nothing is inferred from email. The screen sends Owner/Admins to People to link the login.
- `open_timesheet(tenant, monday, generate)` creates the week if absent. With `generate`, this week's allocations for that person are copied once (`generated_at`, unique `(timesheet_id, source_allocation_id)`); repeats and later plan changes never alter the timesheet. Planned lines keep project, date and `planned_hours`, and cannot be removed (set hours to 0).
- `save_timesheet` replaces the whole line set in one transaction: date inside the week, hours 0–24 (two decimals), at most 24 h a day, project in the same business, not Draft/Archived, and either a manager or planned on it. `submit_timesheet` needs hours and a client narrative on chargeable time. `recall_timesheet` returns a submitted week to draft.
- `decide_timesheet` is Owner/Admin only: return needs a reason; approving your own time is refused while another active Owner/Admin exists, and otherwise needs `_confirm_self` and a reason (`self_approved`, `self_approval_reason`, `self_approved` event, audit). Transitions are also enforced by `guard_timesheet`; approved timesheets and their lines are locked for every writer.
- Read access: own timesheets, or all for Owner/Admin, only while the Time module is on. Lines and events follow their timesheet. Audit category `timesheet` (Owner/Admin).
- `client_worklog(tenant, from, to, project)`: approved project lines only, for managers; returns no private notes and no rates. CSV built by `worklogCsvRows` with formula-safe cells.
- `project_hours_review(tenant, project)`: lifetime approved hours (chargeable, non-chargeable) against `project_commercials.budget_hours`, signed remaining, and draft/submitted/returned hours separately. `budget_hours` null means not set (remaining null), distinct from 0. Requires Time on and `has_commercial_access()`; a project outside the business is refused. Internal lines, including leave, are never included. Mirrored by `src/lib/domain/hours-review.ts`.
- Working hours in Time come from the person's own effective-dated working pattern (`weekCapacity`), so part-time patterns apply. Leave is an internal category: it is taken off working hours once and is not counted as worked or project time.
- Rules mirrored and tested in `src/lib/domain/timesheets.ts` and `hours-review.ts`. Checks: `tests/db/timesheets_acceptance.sql` (67) and `tests/db/project_hours_review_acceptance.sql` (34), both rolled back.
- Not built: approval by anyone other than Owner/Admin, unlocking an approved week, a leave calendar, time by appointment, billable/invoiced/paid states, Xero.

## Home and navigation
- My Day / My Team / My Business: `canSeeTeam` and `canSeeBusiness` in `src/lib/domain/navigation.ts` (both built on `can()`) decide the menu items and guard the `/team` and `/overview` pages; a direct link without the permission shows a message and requests no team or business data. The database policies still decide every row. My Team (`src/lib/domain/team.ts`) uses the existing people, working-pattern and allocation reads for the current Monday week; a person with no working pattern is "working hours not set" and is never given an assumed figure. The module catalogue is read only by Settings → Modules, and only for `tenant.settings.manage`.
- `/t/$tenantId` is the personal Home; the business Overview moved unchanged to `/t/$tenantId/overview`. Home reads only the signed-in person's own person record, their own allocations from today to the Sunday of next week (`myScheduleQuery`, always filtered by their `employee_id`, whatever their role), their own draft/returned timesheets and, for approvers only, a count of submitted timesheets. It never writes and never opens a timesheet. Each read is skipped when its module or permission is off.
- `AppShell` draws the frame: a masthead (`src/components/app/masthead.tsx`; `mastheadFor` picks the title and drawing from the address and open section) and one rail, fixed on the right from `lg` up and a right-hand drawer below it. The rail and masthead share the `.nav-surface` tokens; `.nav-emerald-rock` applies only on the standard colours. Search lists `mainNav`, `settingsNav`, `timeNav` and the open page's sections, so it can never offer a page the menu would not.
- The navigation is one right-hand panel built from `mainNav`, `settingsNav` and `timeNav` in `src/lib/domain/navigation.ts` (all derived from `can()`). Settings and Time submenus are links; pages with in-page sections (project detail, client profile) register them with `useSectionNav` from `src/components/app/section-nav.tsx` instead of drawing tabs.
- The Emerald Rock masthead applies only when a business uses the standard accent colour; otherwise the panel uses the business's accent colour and logo.

## People → My space (migrations 0041, 0042)
- Core People feature (no module). UI permissions `hr.own` (every active role) and `hr.admin` (Owner/Admin only) mirror the database helpers `hr_self(tenant, employee)` (signed in, active member, linked to that active person), `hr_admin(tenant)` and `hr_can_view`. Resource Managers have neither helper for other people. Linking a login to a person stays Owner/Admin-only (`guard_employee`).
- Tables: `diary_entries` (author only: `author_id = auth.uid()` and `hr_self`; a relinked login never sees earlier entries), `check_ins` + `check_in_actions`, `performance_reviews` (`guard_performance_review`: reflection only by the person while open; feedback, goals and completion only by an Owner/Admin who is not the person), `training_records`, `employee_private_profiles` (written only by the person; read by them and Owner/Admins), `leave_periods` (Owner/Admin writes; no overlaps; cannot shrink below booked leave), `leave_requests` and `employee_documents` (read-only tables; written only by functions).
- Leave: `request_leave`, `withdraw_leave`, `decide_leave`, `cancel_leave`. Each takes a per-person advisory lock, so two requests cannot both pass the overlap and entitlement checks. Hours come from `leave_day_hours` (the pattern in force each day; a day with no pattern is refused, never defaulted). Pending and approved hours both count against the entitlement. Bank holidays are not modelled. The same rules are mirrored for the form in `src/lib/domain/my-space.ts`.
- Files: private bucket `employee-documents` (PDF only, 10 MB). Path `<tenant>/<employee>/<payslip|contract>/<document id>.pdf`. Upload policy: Owner/Admin of that tenant, person in that tenant, document id not yet registered. Read policy: Owner/Admin of that tenant, or the person for an exact registered, non-withdrawn row. No update or delete policies. `register_employee_document` rebuilds the path server-side and checks the stored object is a PDF within size; `void_employee_document` withdraws a record without deleting the file. The app downloads with the signed-in session; no signed or public links are created.
- Leave and closure days: since migration 0043 `leave_day_hours` counts 0 on a closure day, so new requests leave them out. Requests made earlier keep their hours; `leave_calendar_conflicts` lists them and `reconcile_leave_closures` (Owner/Admin, version-checked) is the only thing that reprices one.
- HR content is not written to `audit_log`. Query keys start `["tenant", tenantId, "space", employeeId, …]`, so switching business drops them.

## Working calendar and availability (migrations 0043, 0044)
- `calendar_closures` (bank holidays and company shutdowns; a shutdown may be a range of up to 61 days) and `tenant_calendar_settings` (region, last refresh, coverage). Every active member reads them; nobody writes directly. `import_bank_holidays`, `add_shutdown` and `remove_shutdown` are Owner/Admin-only functions and write an entry to `audit_log` (category `tenant`, table `calendar_closures`).
- Bank holidays: `src/lib/calendar.functions.ts` fetches https://www.gov.uk/bank-holidays.json on the server, validates it (`parseBankHolidays`), and returns a preview (`holidayPreview`) with a fingerprint. Confirming fetches again and applies only when the fingerprint matches. The import adds dates from 1 January of the current year, removes only future dates that are no longer listed for the region, never touches past dates and is repeat-safe.
- Availability = the working pattern, less closure days and approved leave (`availableHours`, `dayBlock` in `src/lib/domain/calendar.ts`). `availability_blocks(tenant, from, to)` returns only `(employee_id, day)` for approved leave: everyone for managers when Resource Planning is on, otherwise the caller's own days. Planner, My Team, My Business, My Day, the diary and AI rebalancing all use it; none reads leave rows.
- `guard_allocation` refuses new work, moved work and extra hours on a closure day (`DATE_CLOSED`) or approved leave (`PERSON_UNAVAILABLE`) on every path. Work already booked is kept and shown as a clash; reducing, annotating or removing it is allowed. `calendar_booking_clashes` lists it for Owner/Admins.
- `open_timesheet(..., generate)` leaves planned work on blocked days out and records `planned_lines` and `skipped_unavailable` in the `generated` event; the screen message is built from those counts (`draftMessage`).
- Checks: `tests/db/working_calendar_acceptance.sql` (115, rolled back).

## Employee CV (migrations 0045, 0046)
- `employee_cv_source(tenant, employee)` is the only source: `hr_can_view` (the person or an Owner/Admin), returning name, job title, projects the person was planned on up to today (name, client name, first and last date, `ongoing` when work is still planned later) and completed courses and certificates. Project history is omitted when Projects or Resource Planning is off, and limited by `can_view_project`. No notes, private profile, leave, reviews, pay, fees, hours or contacts; development goals are excluded.
- `src/lib/domain/cv.ts` re-applies the allowlist (`parseCvSource`), holds the choices and builds the document; `src/lib/cv-pdf.ts` draws the A4 PDF in the browser with pdf-lib. Choices live in component state keyed by business and person and are never stored or uploaded.
- Checks: `tests/db/cv_acceptance.sql` (40, rolled back), `src/lib/domain/cv.test.ts`.

## Line managers and approvals (migration 0047)

`line_managers` holds at most one row per person: the manager (an active person in the same business, never the person themselves, never two people managing each other) and two independent grants, `approve_leave` and `approve_timesheets`. The table is read-only to signed-in users (Owner/Admins, the person and the manager can read a row); it changes only through `set_line_manager()`, which is Owner/Admin only, version-checked and written to `audit_log` (category `employee`, table `line_managers`). A guard trigger applies the same rules to every writer.

`line_manager_of(tenant, employee, kind)` is the single live check: signed in, active member of an active business, linked to the active manager record, grant switched on. It is evaluated on every decision, so reassignment, revocation, an inactive manager or a suspended login take effect immediately. `decide_timesheet()` and `decide_leave()` accept an Owner/Admin as before, or a caller for whom that check passes; all original controls (Time module, status, version, reasons, entitlement, no self-decision, solo-founder self-approval) are unchanged, and line-manager decisions are marked `via: line_manager` in the timesheet history. `cancel_leave()` stays Owner/Admin only.

A line manager gains no row access. `approval_summary()` (counts, used by the menu and My Day) and `approval_inbox()` (items) are the only way they see anything, and the inbox returns allowlisted fields only: person, dates, hours, the work breakdown and client narrative, and the leave request's own note. It never returns private timesheet notes, entitlements, HR notes, pay or fees, and names a project only when `can_view_project()` passes for the caller. Timesheets are returned only while the Time module is on. `src/lib/domain/approvals.ts` re-applies the allowlist when reading the answer.

| | Owner/Admin | Line manager (grant on) | Resource Manager | Employee |
|---|---|---|---|---|
| Assign or remove a line manager | Yes | No | No | No |
| Decide a direct report's leave / timesheet | Yes (anyone's but their own) | Yes, direct reports only | No | No |
| Cancel booked leave | Yes | No | No | No |
| Read leave records, entitlements, private notes | Yes | No | No | Own only |

Time's weekly available hours come from `weekAvailable()` (domain/hours-review.ts): the working pattern less closure days and the person's booked leave, by the same `dayBlock` rule as the planner. Leave recorded on a day that is already blocked is not taken off twice (`leaveStillToDeduct()`); recorded hours are never changed.

### Notifications (migration 0049)

Notifications are derived, never stored. `useMyNotifications()` (src/lib/notifications-data.ts) is the one read shared by the menu badge, My Day's Outstanding card and the Notifications and Approvals page, so their counts cannot disagree; My Team reads the same `approval_summary()`. It reads only the signed-in person's own rows through existing row-level rules (own returned/draft timesheets, own open employee-owned check-in actions, own training expiring within 30 days) plus the approval counts. `src/lib/domain/notifications.ts` builds the list (one entry per record, keyed so nothing repeats) and the short My Day lines. Because nothing is stored, an item disappears on the next read after it is resolved or decided; no emails or push messages exist.

The page lives at the existing `/t/$tenantId/approvals` route. Everyone active sees "For you"; the approvals sections and `approval_inbox()` are requested only when `canSeeApprovals()` holds, and the database still decides the items. `my_line_manager()` returns only the caller's own manager's name, the two grants and whether the manager is active, so a person learns who decides their leave and time without reading `employees`.

`approval_inbox()` blanks `client_narrative` on lines whose project the caller cannot open (`can_view_project()`), as well as leaving the project unnamed.

## Finance: rates and project fee performance (Phase 2, first slice)
- Gate: `finance_admin(tenant)` = active Owner/Admin of an active business with Commercial and Clients & Projects on. It is narrower than `has_commercial_access()`: a Resource Manager with the commercial grant keeps fees, budgets and the hours review but never Finance. UI mirror: permission `finance.manage`, `canSeeFinance`/`financeNav` in domain/navigation.ts; the page is `/t/$tenantId/finance` (a section of My Business in the right menu, no main menu item).
- `employee_rates`: one row per person per start date (salary, employer NI, employer pension, benefits/other, annual productive hours > 0, hourly charge-out ex VAT; all amounts ≥ 0). `annual_cost` and `loaded_hourly_rate` are generated columns. Read policy is `finance_admin`; there are no write grants, so every change goes through `set_employee_rate()` (add, or correct with a version check; duplicate start date refused) and `remove_employee_rate()`.
- `employee_rate_changes`: append-only history written by a trigger (guard refuses update/delete). Rates are deliberately NOT written to `audit_log`, because commercial audit rows are readable by Resource Managers with the commercial grant.
- `project_fee_performance(tenant, project?)`: approved timesheet lines only; each hour uses the rate with the latest start date on or before its work date. Chargeable value = chargeable hours × charge-out; labour cost = all approved project hours × loaded rate; contribution = value − cost. A money figure is null while any hour behind it has no rate; with Timesheets off every hours and money figure is null and fees/budgets are still returned. No statutory or default figures exist anywhere.
- Wording, percentages, fee position and totals (only when every project is complete) live in src/lib/domain/finance.ts. Finance queries use `["tenant", tenantId, "finance", …]` with no cache retention. Nothing is added to exports.
- Checks: `tests/db/finance_acceptance.sql` (run through the SQL tool; always rolls back). Expected: `RESULT passes=118 fails=`.

## Finance: utilisation, forecast and hiring scenario (Phase 2, second slice)
- Same gate (`finance_admin`). Migration 0052. `finance_day_capacity()` is internal (no execute for app roles): per person per day, the working pattern in force, closures and approved leave; a closed or leave day has 0 available hours whichever applies, so nothing is deducted twice.
- `finance_utilisation(tenant, month)` returns hours only (no pay or rates): available, planned, free, overload, hours planned on blocked days, approved chargeable / non-chargeable / internal up to yesterday, submitted and unsubmitted hours, and weeks approved / awaiting / missing. Planner off → planned figures null; Timesheets off → actuals null.
- `finance_forecast(tenant, from, months)` separates approved chargeable time (work date < today) from planner allocations (date ≥ today), each valued at the charge-out rate in force that day; blocked-day allocations are reported as conflicts and not valued. Staff cost = each active person's `annual_cost` ÷ days in that year, per calendar day with a rate in force. "Today" is the business timezone date.
- `finance_month_costs` (overheads, other expenses; null = not entered, 0 = none) is written only by `set_finance_month_costs()` with a version check; `finance_month_cost_changes` is append-only. Neither reaches `audit_log`.
- src/lib/domain/finance-forecast.ts combines the rows: planned work counts only on projects with an agreed fee > 0 (no fee = uncertain, £0 = non-billable); fee risk is cumulative per project against fee less approved value to date; work value, staff cost, total cost and surplus are each withheld while an input is missing. The downside view removes planned value above the fees left and is "uncapped" (null) where the fee left can't be told.
- src/lib/domain/hiring-scenario.ts is a browser-only scenario (nothing saved, no request): annual cost by calendar day from the start date, capacity by fraction of the start month, additional hours only; baseline and with-hire surplus side by side on both views; withheld months stay withheld. The panel is keyed on business and forecast date, so it clears on switching business.
- Checks: `tests/db/finance_forecast_acceptance.sql` (dates relative to today; always rolls back). Expected: `RESULT passes=80 fails=`.

## Finance: invoice drafts for hourly billing (Phase 2, third slice)
- Same gate (`finance_admin`); creating also needs Timesheets on. Migration 0053. Internal records only: nothing is sent, posted or marked paid, and nothing reaches `audit_log`.
- `invoice_eligible_lines()` (internal) = approved `project_chargeable` timesheet lines with hours > 0, not on a live draft, with the charge-out rate in force on the work date. Only `client_narrative` is read; `private_note`, pay and cost never are.
- `invoice_eligible(tenant, from, to)` returns those lines by project with client, agreed fee and value already on live drafts. `create_invoice_draft()` takes the preview's expected line count, hours and value (mismatch → `STALE_PREVIEW`), optional per-draft rate overrides keyed by person and standard rate (a missing rate is refused unless one is given), and a request id (a repeat returns the first draft). It takes a per-project advisory lock, snapshots header and lines, and numbers the draft `DRAFT-0001…` per business (never reused).
- Double billing is stopped by the partial unique index `invoice_draft_lines_one_live (tenant_id, timesheet_line_id) where active`. Lines are frozen (trigger allows only active true → false). `set_invoice_draft_status()` handles review / withdraw review / void with a version check; void needs a reason, is final, and releases the lines. `invoice_draft_events` is the kept history.
- Preview grouping, per-line rounding, fee warning (only against an entered agreed fee; nothing inferred or capped) and the 14-day default due date live in src/lib/domain/invoicing.ts.
- Checks: `tests/db/invoice_drafts_acceptance.sql` (always rolls back). Expected: `RESULT passes=61 fails=`.

### Xero CSV export (manual import)

- No connection to Xero. `src/lib/domain/xero-export.ts` reads the business's own blank Xero sales invoice template in the browser (headings only, Xero column names only, no repeats, never uploaded or stored), keeps its heading row byte for byte, and fills only ContactName, InvoiceNumber, Reference, InvoiceDate, DueDate (DD/MM/YYYY), Description, Quantity (hours), UnitAmount (rate ex VAT), AccountCode, TaxType and Currency (GBP). Total and TaxAmount stay blank; tax is never worked out.
- One row per person and rate. Where Quantity × UnitAmount would differ by a penny from the draft, that person's entries are written one per row; the file is offered only when it equals the draft's hours and value.
- Text is written as typed (commas, quotes, Unicode, leading zeros). Values that start with `=`, `+`, `-` or `@`, or hold control characters, are refused in the form and by the database rather than altered.
- `record_invoice_export()` (finance_admin) re-checks at export time: draft still `reviewed`, version unchanged, total equals the draft, Xero number differs from the internal reference and is not used by another draft, repeat needs `_confirm_repeat`. It writes `invoice_draft_exports` (select-only, update refused, not in `audit_log`) and returns the frozen lines the file is built from.
- `invoice_eligible()` marks entries that were on an exported draft (`exported_before`), and the void dialog warns that Xero is not changed.
- `confirm_invoice_draft()` wraps `create_invoice_draft()` and refuses with `STALE_PREVIEW` unless the entries drafted are exactly those previewed.
- Checks: `tests/db/invoice_export_acceptance.sql` (always rolls back). Expected: `RESULT passes=64 fails=`.

## Finance: cash flow and payment tracking (Phase 2, fifth slice)
- Tables (select-only for `finance_admin`, no write policies, nothing in `audit_log`): `issued_invoices` (gross GBP, unique live invoice number, optional `draft_id` unique while live, expected date, follow-up note, cancel fields, `source` manual/xero), `invoice_receipts` (append-only; a reversal is a negative row pointing at the receipt, once), `issued_invoice_events`, `cash_balances` (append-only; latest entry is in use), `cash_outflows` + `cash_outflow_changes`, `cash_settings` (optional reserve). View `issued_invoice_balances` (security invoker) adds received and outstanding.
- Writes only through `record_issued_invoice`, `record_invoice_receipt`, `reverse_invoice_receipt`, `set_invoice_follow_up`, `cancel_issued_invoice`, `set_cash_opening_balance`, `set_cash_reserve`, `save_cash_outflow`, `set_cash_outflow_status`: all check `finance_admin`, versions, request ids (repeat confirm = one record) and limits (receipt ≤ outstanding, no future actual dates).
- `guard_issued_invoice` keeps number, client, dates and gross total fixed; `guard_issued_draft` stops a reviewed draft linked to a live issued invoice being voided or sent back, so its hours cannot be billed again.
- `cash_position()` returns today (business time zone), the balance in use, receipts and paid outflows dated after the balance date (each once), open invoices and planned outflows. `src/lib/domain/cash-flow.ts` buckets them into 13 Monday weeks: expected date else due date; a passed date with no new one is listed, not forecast; late unpaid outflows count in the current week; balances withheld with no opening balance.
- Checks: `tests/db/cash_flow_acceptance.sql` (always rolls back). Expected: `RESULT passes=167 fails=`.

## Finance: read-only Xero connection (Phase 2, sixth slice)
- Per business, standard authorisation-code flow, scopes `offline_access accounting.invoices.read accounting.payments.read`. Settings from the server environment only: `XERO_CLIENT_ID`, `XERO_CLIENT_SECRET`, `XERO_REDIRECT_URI` (must be this app's `/xero/callback`, https, exact), `XERO_TOKEN_KEY`.
- `xero_oauth_states` (hash only, user + business + callback, 10 minutes, marked used in the statement that reads it) and `xero_tokens` (AES-256-GCM sealed with the business id as bound data) have no grants to signed-in users. `xero_connections`, `xero_sync_runs`, `xero_invoice_snapshots`, `xero_payment_snapshots` are select-only for `finance_admin`.
- Flow: `startXero` → Xero → `/xero/callback` page → `completeXero` (business taken from the state, then `finance_admin` re-checked) stores status `pending` with only the organisations of this grant (`authentication_event_id`) → `chooseXeroOrganisation` (explicit; others unlinked at Xero) → `connected`. A connected business must disconnect before another sign-in; nothing rebinds silently. `disconnectXero` deletes the Xero connection, revokes the refresh token only when no other business shares that Xero user, and always removes local tokens and copies.
- Refresh rotation: `usableAccessToken` takes a 30-second lease on the stored refresh token, stores the new pair before returning, and marks `reauthorise` on `invalid_grant`.
- `refreshXero`: GET only; reads every page (100 a page, 50 pages max, otherwise fails) of ACCREC AUTHORISED invoices, PAID invoices and payments changed in 400 days; `buildXeroSnapshot` keeps GBP only, once each, with Xero's own paid/credited/due; rows are stored under a new run and `xero_activate_run()` (service role only) switches to it only if every row is there and the organisation has not changed, deleting the old run in the same step.
- The copy never feeds `cash_position()`; `reconcileXero` lines it up with `issued_invoices` by number for display only.
- Checks: `tests/db/xero_acceptance.sql` (always rolls back). Expected: `RESULT passes=70 fails=`.

## Finance: chosen Xero balances in the cash forecast (Phase 2, seventh slice)
- `xero_cash_selections` (select-only for `finance_admin`; soft-removed rows kept) holds one live row per Xero organisation + InvoiceID. Written only by `select_xero_invoices_for_cash()` (latest run, connected, copy under 24 hours, AUTHORISED with amount due > 0, not already chosen, no live hand-recorded invoice with that number; all-or-nothing; request id), `set_xero_cash_expected_date()` and `remove_xero_cash_selection()` (version-checked).
- `xero_cash_items()` (internal) joins live choices to the current copy and returns a state: `counted`, `paid`, `nothing_due`, `missing`, `recorded_by_hand`, `disconnected`, `other_organisation`, `no_copy`, `too_old` (copy older than 7 days). Figures are Xero's own total, paid, credited and due; credits are never turned into cash.
- `cash_position()` adds `xero` (connection status, as-at time, last error, `paid_after_balance`, items). Receipts, balances and `open_invoices` are unchanged: Xero payments never enter `actual_in`. `buildCashForecast` buckets only `counted` items by expected date, else due date; past or missing dates are listed, not forecast.
- Both directions of double counting are closed under one advisory lock: choosing refuses a hand-recorded number, and trigger `guard_issued_vs_xero` refuses a hand record of a counted Xero number. A Xero invoice later renumbered onto a hand-recorded number becomes `recorded_by_hand`.
- Checks: `tests/db/xero_cash_acceptance.sql` (always rolls back). Expected: `RESULT passes=69 fails=`.

## Business development: opportunities and client activity (Phase 3, first slice; migrations 0063, 0064)
- Gate: `bd_access(tenant)` = `has_commercial_access` wrapped to true/false (active Owner/Admin, or Resource Manager with the commercial grant, with Clients & Projects and Commercial on). The UI mirror is `canSeeOpportunities` in domain/navigation.ts. No new grant exists for anyone else.
- Tables `opportunities`, `opportunity_events` (stage history; updates refused by trigger) and `client_activities` have one select policy each (`bd_access`) and no write privileges for signed-in or signed-out roles. Client, contact, responsible person, opportunity and project links are tenant-composite foreign keys; contact and opportunity must also belong to the same client.
- Writes: `save_opportunity` (jsonb input validated in the function, request id for creation, version guard for edits, closed ones refused), `set_opportunity_stage` (reason required for lost/no bid, reopen allowed, Won refused), `log_client_activity` (request id, no future dates, follow-up needs date and action), `complete_client_follow_up`.
- `confirm_opportunity_appointment` locks the opportunity, requires explicit confirmation, a final fee and budget hours above 0, then inserts the project (existing triggers assign the reference, refuse inactive clients and write audit) as Draft, inserts `project_commercials`, marks the opportunity Won with the project link and writes the history row, all in one transaction. The same request id returns the same project; a different one is refused; a partial unique index allows one opportunity per project.
- Opportunities and activity are audited under the commercial category. Nothing in planning, finance or cash reads these tables, and the project is created as Draft, so prospective work is never planned, billed or counted.
- Permission matrix addition: Opportunities, client contact log, follow-ups, appointment confirmation — Owner/Admin yes; Resource Manager only with commercial access; Employee no.

## Proposal and quotation generator (Phase 3; migrations 0068–0070)
- Lives at `/t/$tenantId/opportunities/$opportunityId/proposal`, linked from the opportunity detail. Same gate as opportunities: `bd_access()` in policies, `bd_guard()` in every function, and in the storage policies.
- `opportunity_proposals`: one working draft per opportunity (`content` jsonb, `version`). Written only by `save_proposal_draft()`, which locks the opportunity, refuses closed stages and stale versions, and runs `proposal_clean()` (known fields only, typed, within limits). Internal fields are never part of the content.
- Money is whole pence: hours in hundredths x rate in pence rounded to the penny, or a fixed amount; VAT at 20% only when the document says so, taken once on the subtotal. `proposal_totals()` mirrors `proposalTotals` in `src/lib/domain/proposals.ts`.
- `opportunity_proposal_revisions`: Rev A, B ... (`proposal_revision_code`). Inserted only by `finalise_proposal()`; update and delete are refused by trigger for everyone (a cascade from the business or opportunity excepted). Each row holds the frozen snapshot (reference, revision, client, consultancy, content, totals, valid-until), the stored PDF path, its SHA-256 and size.
- Finalising: the browser builds the PDF (`src/lib/proposal-pdf.ts`) from a snapshot, uploads it to the private `proposals` bucket at `<tenant>/<opportunity>/<uuid>.pdf`, then calls `finalise_proposal()` with that snapshot. The function rebuilds the snapshot from the rows and refuses unless the two are identical, the file exists and is unused, the draft is complete, the version matches and something changed since the last revision. Repeat requests return the same revision.
- Reference: a business with a `project_numbering_settings` row cannot finalise until the opportunity has its reserved reference. Nothing in the generator calls `numbering_issue()`; businesses without the standard finalise without a project reference.
- Drafts are previewed in the browser only, marked on every page, and never stored. Nothing is sent, signed or issued. Finalising adds a `proposal` event to the opportunity history; the opportunity row itself is not changed.
- Tests: `tests/db/proposals_acceptance.sql`, `src/lib/domain/proposals.test.ts`, `src/lib/domain/tender-template.test.ts`, `src/lib/proposal-pdf.test.ts`.
- Guided ERC tender planning template (migration 0070): optional, inside the same draft as `content.tender` (`src/lib/domain/tender-template.ts`, `src/components/opportunities/tender-steps.tsx`). `tenant_proposal_templates` (read-only to commercial users, no write path from the app) lists which business may use it; only Emerald Rock is seeded and `save_proposal_draft()` refuses the template elsewhere (`PROPOSAL_TEMPLATE`). `proposal_clean()` tidies the template with `proposal_tender_clean()` and replaces the fee lines with `proposal_tender_lines()` (one hours x rate line per included stage), so the stages are the single source of the total. `proposal_problems()` adds: dates, tender return date and time, project summary, payment terms, a titled and priced included stage, no price left on an excluded stage (`stage_stale`), and no `[Date]`/`[Time]` placeholder anywhere in the content. `opportunity_proposals.resume_step` remembers the step and is not part of the frozen snapshot. No past job's client, hours or rates are held in the template; agreement text is only what the user pastes, otherwise the PDF states that a separate agreement is required. The editor no longer remounts on a version change: a newer saved draft replaces the form only after the user's own save or when nothing was typed, otherwise a notice offers "Load the latest draft" and saving stays blocked.
- Permission matrix addition: proposal drafts, final copies and stored PDFs — Owner/Admin yes; Resource Manager only with commercial access; Employee no.

## Project numbering standard (migrations 0065 to 0067)
- A business uses the standard when it has a `project_numbering_settings` row (`reserved_through`, `next_number`, confirmation stamp). Without one, `assign_project_reference()` keeps the old per-business counter. Only Emerald Rock has a row; it is created by migration 0067, which is skipped where that business does not exist.
- `project_numbers` is the register: one row per number (unique per business by number and by reference), `source` issued or historic, optional `project_id` and `opportunity_id`. `project_reference_aliases` keeps former references (append-only). All three tables are select-only for signed-in roles: settings and register for Owner/Admin and Resource Manager, aliases for anyone who can view the project.
- Numbers are issued only by `numbering_issue()` (internal), which locks the settings row, refuses until `next_number` is confirmed, and uses the UK date for YY. It is called by the project insert trigger (sector and service required) and by `reserve_opportunity_number()` (`bd_access`).
- Owner/Admin actions: `register_historic_number` (exact typed reference, earlier numbers only once live, optional attach to a project with no registered number), `assign_project_number`, `remove_historic_number` (unlinked historic entries, reason, audited) and `confirm_next_project_number` (explicit confirmation, above `reserved_through` and every registered number, can only be raised).
- `guard_project_status()` still refuses any reference change, except onto the one register row that already names that project, and only for a project with no registered number.
- `confirm_opportunity_appointment()` gives the project the opportunity's reserved number unchanged; an unnumbered opportunity needs a sector and service and takes the next number then. A number reserved for an opportunity cannot be taken by a directly created project.
- Permission matrix: read register = Owner/Admin, Resource Manager; reserve for opportunity = commercial access; register historic, assign, remove, confirm next = Owner/Admin; Employee = none.
- Not changed: `project_records` references issued before a project was renumbered keep the old project reference; report snapshots and appointment identity snapshots are untouched.

## Workload forecast (Phase 3; migration 0071)
- `/t/$tenantId/opportunities/forecast`, linked from Opportunities. Read-only. Same gate as Opportunities (`bd_guard()` inside `workload_forecast(_tenant)`, `canSeeOpportunities` in the UI); no new permission, table or policy.
- `workload_forecast()` (security definer, stable) returns totals only for six periods from today (tenant time zone) to the end of the fifth month after this one: pattern hours, closure hours, approved-leave hours, capacity (via `finance_day_capacity()`, active people only), people without a pattern, booked hours, booked hours on leave/closure days (`clash_hours`, not counted as booked, as in the finance forecast) and hours booked to inactive people. No person, leave reason or closure name is returned. Null, never zero, when Resource Planning is off.
- Secured work not yet booked: live projects (draft, active, on hold) with budget hours, less approved timesheet hours (null when Timesheets is off) and allocations from today. Undated, so shown beside the months, not in them.
- Opportunity demand is worked out in `src/lib/domain/workload-forecast.ts` from the opportunities the user can already read: open stages only; hours and fee spread over Mondays to Fridays of the whole delivery interval, then clipped to each period; weighted by win probability, plus an all-won view; missing dates, hours, fee or probability are counted and named, never zero. Proposal revisions are not read.
- Tests: `tests/db/workload_forecast_acceptance.sql`, `src/lib/domain/workload-forecast.test.ts`.
- Permission matrix addition: workload forecast — Owner/Admin yes; Resource Manager only with commercial access; Employee no; other businesses no.

## Proposal approval, signing and the appointment gate (0078, 0079)
`proposal_signings` tracks one frozen proposal revision through review, approved, issued and signed (or revise, declined, withdrawn, superseded); `proposal_signing_events` is its append-only history. Rows are readable with `bd_access` and change only through `start_proposal_signing`, `decide_proposal_signing`, `record_signing_issue`, `set_signing_reminder`, `set_signing_po`, `record_signed_copy` and `close_proposal_signing`; only the newest revision of an open opportunity can be put forward and one live record per revision is allowed. Signed PDFs and certificates sit in the private `signed-proposals` bucket under `tenant/opportunity/signing/uuid.pdf`. A hand-archived copy is never `verified`. The `signing_docusign_*` functions are service-role only and are called from `signing.functions.ts` after `bd_access` passes as the user; the adapter (`docusign.server.ts`) talks to DocuSign's demo host only, has no callback, and every envelope it records is `demo = true`. `opportunities_signing_gate` refuses Won while the newest tracked copy is unsigned (`SIGNING_REQUIRED`) or signed only in demo (`SIGNING_DEMO`); a demo-signed record can be withdrawn so the copy can be put forward again and archived by hand. Signing never changes the opportunity's stage. UI rules mirror this in `domain/signing.ts`.

Companies House: `companies-house.server.ts` looks a company up by number when `COMPANIES_HOUSE_API_KEY` exists; `findCompany` requires a working onboarding token, returns only the public register entry, saves nothing, and the form fills nothing until the person confirms.

## Invoice money and final invoices (migrations 0080–0082)
- `invoice_draft_money()` (service role only) and `src/lib/domain/invoice-money.ts` are the one calculation: labour (`total_value`) + `expense_total` = net; VAT and gross only when a rate is stated (0 is stated, null is not). Both check the stored totals against the frozen lines.
- `record_invoice_export()` refuses drafts with recharged expenses (`EXPORT_HAS_EXPENSES`) or inconsistent totals (`EXPORT_INCONSISTENT`); the screen shows the same block.
- `invoice_settings` (legal details, prefix, next number, numbering confirmation) and `final_invoices` (own number, frozen snapshot + SHA-256, one live per draft) are read-only to finance admins; writes only via `set_invoice_settings`, `confirm_invoice_numbering`, `generate_final_invoice`, `issue_final_invoice`, `cancel_final_invoice`. A guard trigger keeps the snapshot immutable; another stops a draft with a live final invoice being voided or un-reviewed.
- `issue_final_invoice()` is the only link to `issued_invoices`, through the existing `record_issued_invoice()` rules, once. Manual entry in Cash is unchanged. The PDF (`src/lib/final-invoice-pdf.ts`) is rebuilt from the snapshot on each download and is byte-identical.
- Checks: `tests/db/final_invoice_acceptance.sql` (54), `tests/browser/invoices/invoice.py` (17 at 1280 and 390).


## Fee management and variation control (migration 0083)
Opt-in per project: a row in `project_fee_agreements` (basis fixed/hourly/day/retainer/milestone/capped, original fee and hours, hours per day, reference, appointment). Without one, nothing changes for the project.
- **Originals and revised figures.** The agreement keeps the originals; `project_commercials.agreed_fee`/`budget_hours` are the revised figures. `guard_fee_managed_commercials` refuses a direct change to them on a managed project; only `set_fee_agreement()` (until a variation is approved or a charge planned) and an approval in `move_fee_variation()` write them, under the same per-project advisory lock invoice drafts take.
- **Variations** (`fee_variations`, references `VAR-0001…` from a tenant counter, history in `fee_variation_events`, table changes in `audit_log`): draft → submitted (recorded by hand, nothing is sent) → approved / rejected / withdrawn. Approval needs authoriser, date and evidence reference, is idempotent on its request id, refuses an out-of-date version, adds price and hours once, and appends one `budget_adjustments` row when the dashboard budget is on a revenue basis.
- **Ceiling.** `guard_invoice_draft_fee` (after insert/update on `invoice_drafts`) refuses any draft that takes time plus agreed charges on live drafts above the fee for fixed, milestone and capped bases (`FEE_CAP_EXCEEDED`). It covers `create_invoice_draft`, `create_invoice_batch` and `create_fee_charge_draft`. Hourly, day and retainer bases, and unmanaged projects, are warned only. Expenses are outside the fee.
- **Agreed charges** (`fee_charges`): instalments (fixed fee, or any basis when tied to an approved variation), one retainer charge per month, milestones (draftable once a reached date is recorded). `create_fee_charge_draft()` (finance_admin) makes a draft with no timesheet lines; frozen copies sit in `invoice_draft_charges`, one live draft per charge, released when the draft is voided. `invoice_drafts.fee_total` is a third part of net in `invoice_draft_money()` and `domain/invoice-money.ts`; the final invoice snapshot carries `charges`. The time-only CSV and Xero push refuse drafts with charges.
- **Access.** `fee_access()` = commercial access + can view the project, for agreements, variations and charges. `fee_position()` returns billing and hours only to `finance_admin()`. All tables are read-only to clients; writes are function-only.
- **Screens.** `components/fees/fee-management.tsx` on the project page and in Finance → Fees and variations; rules in `domain/fees.ts`; quotation PDF in `lib/fee-quote-pdf.ts` (client-safe fields only).
- **Checks.** `tests/db/fee_management_acceptance.sql` (rolled back), `tests/browser/fees/fees.py` (mocked saves).
- **Not covered.** Invoices recorded by hand in Cash without a draft are not counted against the fee; agreed charges are not offered in the bulk Billing screen or the evidence pack; change-register estimates and variation prices are separate figures.
- **Time under a fee agreement (migration 0084).** `fee_time_rule(tenant, project)` is the one rule: fixed, retainer and milestone = `blocked` (the fee is recovered through agreed charges, so `create_invoice_draft`, `create_invoice_batch` and a before-insert trigger on `invoice_draft_lines` all refuse time with `FEE_TIME_COVERED`; expenses still recharge); hourly with a unit rate = `agreed_hourly`; day with a unit rate and hours per day = `agreed_day` (value = hours x day rate / hours per day, rounded once, never from the rounded hourly figure); otherwise the person's charge rate. `invoice_priced_lines` prices time for both previews (`invoice_eligible`, `billing_candidates`) and both creation routes, so they cannot disagree. Draft lines freeze `rate_basis`, `day_rate` and `hours_per_day`. A typed rate is refused on an agreed-rate project. The cap guard skips drafts that are not growing, so drafts made before an agreement can still be reviewed. Costs of hours are untouched. Mirrored in `timeRuleFor`/`agreedTimeValue` (domain/fees.ts); the Xero file writes agreed day-rate time as one row per person at the stored amount.

## Project financials, WIP and director overview (migrations 0086-0087)
- **Facts.** `project_financials(tenant, project?)` (security definer, `finance_admin` only, own business only) returns facts per project: fee and hours with approved and pending variations, approved time (cost at the cost rate, value at the person's rate and at the agreed rate via `fee_time_rule`), approved expenses, cost budget, planner bookings from today, the current estimate, agreed charges, live drafts not issued, issued invoices (net from the draft behind them, gross as recorded), receipts with reversals, cancelled invoices. Issued invoices with no draft carry no project: they are returned apart as `unlinked` and are in no project figure.
- **Estimates.** `project_financial_estimates` is append-only (trigger refuses update and delete; no write grants). `set_project_estimate()` is idempotent on a request id. A before-insert trigger hands out `revision` per project under an advisory lock; the highest revision is current. Neither `created_at`, `as_at` nor `id` decides order. History is returned for a single project.
- **Rules** live in `src/lib/domain/project-financials.ts`: earned value by basis (agreed-rate time; person's-rate time when no rate is agreed, held at a capped fee; milestones reached; retainer months ended; stated progress on a fixed fee), WIP = earned less net issued fee with overbilling apart, cost to complete = the estimate, else the cost of bookings, final cost, forecast income = revised fee plus priced recharges, profit, margin, risks and missing inputs. A figure resting on a missing input is null. `portfolio()` adds totals over known figures and a margin from total profit over total income for complete projects only.
- **Screens.** `src/components/finance/project-financials.tsx`: Finance view `dashboard` (overview, `project` search param for drill-down) and a panel on the project page for Finance users.

## Director's business dashboard (migration 0088)
- **Where.** `DirectorDashboard` (src/components/business/director-dashboard.tsx) is rendered on My Business only when `canSeeFinance` is true, mirroring `finance_admin()`; for anyone else no finance read is requested, and the database refuses them anyway. No new permission, table or policy.
- **No second calculation.** `src/lib/domain/director.ts` only arranges results of existing rules: `projectFinancials()`/`portfolio()`, `buildCashForecast()`, `pipelineSummary()`, `pipelineDemand()`/`monthViews()`, `teamUtilisation()`, `approval_summary()`, `expense_inbox()`. The one new read is unachieved `project_key_dates` due within 14 days (row-level rules apply).
- **Definitions.** Remaining secured work = revised fee less earned on draft, active and on-hold projects, floored at nothing per project, over projects where both are known; pending requests, recharges, VAT and opportunities are out. Open opportunities are shown beside it and never added; an open opportunity already tied to a project is dropped so work is counted once. Invoices are gross (incl. VAT) and called invoiced, never turnover or revenue. A total with nothing known is "Withheld".
- **Bookings on non-working days.** `project_financials()` reports `planned.blocked_hours` and `blocked_cost` (allocations from today on a `calendar_closures` day or the person's approved leave). They stay inside booked hours and cost and raise a watch risk; the workload forecast separately leaves them out of booked hours, as before.

## Project financial corrections (migration 0089)
- **Unknown is never nought.** `portfolio()` totals are `Known { total, known, unknown }`; `shownTotal()` shows the amount only when every project is known, otherwise "Withheld" with the known part named as a part. `fee.pending` is null while any pending request is unpriced. Forecast totals are null when no project is complete. A true zero stays £0.00.
- **Estimate input.** `checkEstimate` accepts `£?` + digits or correctly grouped thousands + optional two-digit pence for money, and digits with up to two decimals + optional trailing `%` for progress. Only outer spaces are trimmed.
- **Rounding.** `project_financials()` values time at a person's rate as the sum of per-line rounded amounts, the same expression invoice drafts use; agreed hourly and day rates already did.
- **Listing.** A project is listed when it has a fee, budget hours, original budget, budget adjustment, fee agreement, approved time or expenses, any planner booking, a draft, an issued invoice or an estimate.

## Training & Competence matrix (migrations 0093, 0094)
- No new table. `training_matrix(tenant)` (security definer, authenticated only) is the single read: it decides scope before retrieval — every active person for `hr_admin`, current direct reports (a `line_managers` row naming the caller's own active person record, approval grants not needed) otherwise, nobody else — and returns only person id/name/job title and record id/kind/title/status/completed/expiry for courses and certificates. Notes, providers, goals, cancelled records and inactive people never leave the database. `training_records` policies are unchanged, so line managers still cannot read or write the table.
- Rules live in `src/lib/domain/training-matrix.ts`: one cell per person and title (matched ignoring case and spacing) with six states — expired, due soon (30 days), in date, no expiry date, in progress, no record. The latest known expiry decides; an undated record never supersedes a dated one (same rule as `training-expiry.ts` and `notifications.ts`). Wording never implies a requirement or verified competence.
- Page: `people/training` (search `person`, `qualification`, `status` in the address), linked from the My Team training panel, the My Space training card and People. Updates happen only on the existing training screen (People > person for Owner/Admins, My Space for oneself); the matrix re-reads on every visit.
- Checks: `tests/db/training_matrix_acceptance.sql` (46, rolled back), `src/lib/domain/training-matrix.test.ts`, `tests/browser/people/training_matrix.py`.

## Employee onboarding & probation (migration 0095)
- Separate from client onboarding (`employee_` prefix). Tables `employee_onboarding_plans` (one per person), `employee_onboarding_tasks`, `employee_probation_reviews`, `employee_probation_decisions` (append-only, revisioned) and `employee_onboarding_events` have no grants or policies: everything goes through checked functions.
- Read: `employee_onboarding(tenant)` only. Every plan with outcomes and history for `hr_admin`; active current direct reports' tasks and review dates for a line manager, never outcomes or history; the caller's own starter tasks and review dates as `mine`.
- Writes: `add_employee_with_onboarding` / `start_employee_onboarding` (hr_admin, one plan per person, replayed by request id), `set_onboarding_task_done` (admin any, manager manager tasks, starter own; version-checked), `set_probation_review_held` (admin or current manager; only admin clears), task/review/probation edits and `record_probation_decision` (hr_admin only). A decision never changes employment status, login or access, and nothing is decided automatically.
- Rules and form checks: `src/lib/domain/starters.ts`; data: `starters-data.ts`; screens: `components/people/starters.tsx`, route `people/onboarding` (`person` in the address), Add person on People, the person record card and the My Space dashboard card.
- Checks: `tests/db/employee_onboarding_acceptance.sql` (179, rolled back), `src/lib/domain/starters.test.ts`, `tests/browser/people/starters.py` (mocked, 8 checks at 1280 and 390).

## Annual leave and absence (migration 0096)
- Storage: `sickness_absences` (first and last day, recorded/cancelled, request id, version) and append-only `sickness_absence_events`. Neither has grants or policies: every read and write goes through functions. No reason, diagnosis or note column exists, and nothing is written to `audit_log`.
- Writes: `record_sickness` (the person via `hr_self`, or `hr_admin` for an active person; replay-safe on the request id), `change_sickness` and `cancel_sickness` (same two callers; stale versions refused; a repeat of the same change or cancellation is a no-op). All take the per-person `hr_leave_lock`, so holiday and sickness cannot race.
- Overlap, both ways: `sickness_check` refuses sickness over recorded sickness, booked holiday or a pending request; trigger `guard_leave_sickness` on `leave_requests` refuses holiday over recorded sickness.
- Reads: `sickness_records(tenant, employee)` for the person or an Owner/Admin only. `absence_calendar(tenant, from, to)` decides scope before returning anything: every active person for Owner/Admins, the caller plus current active direct reports for a line manager, otherwise the caller only. A kind (holiday, sickness, pending) is returned only for the caller's own days or to Owner/Admins; everyone else's days come back as `unavailable`, and pending requests not at all. Closure days and non-working days are left out.
- Capacity: `employee_absent(tenant, employee, day)` (booked holiday or recorded sickness; not callable by signed-in users) is what `guard_allocation`, `guard_internal_allocation`, `open_timesheet`, `finance_day_capacity` and `project_financials` now ask, patched from their installed definitions. `availability_blocks` returns sickness days with the same scope as before, so the Planner, My Team and Diary follow without new client logic.
- Client: rules in `src/lib/domain/absence.ts`; `src/lib/absence-data.ts`; `components/my-space/sickness.tsx` (holiday summary and sickness inside the My Space leave section); `components/people/absence-calendar.tsx`; page `people/absence` (search `from`). Query keys sit under the existing `calendar` and `space` keys so existing saves refresh them.
- Checks: `tests/db/sickness_absence_acceptance.sql` (107, rolled back), `src/lib/domain/absence.test.ts`, `tests/browser/people/absence.py`.

## Employment documents and policy acknowledgements (migrations 0097, 0098)
- `hr_documents` (policy, handbook or contract; a contract names its one person), `hr_document_versions` (numbered, labelled, optional acknowledge-by and expiry/review dates, request id) and `hr_document_assignments` (one per person and version, with the single acknowledgement). No grants or policies: function-only. `guard_hr_document_history()` refuses every update or delete except the one-off acknowledgement.
- Files: private bucket `hr-documents`, path `<tenant>/<document>/<version>.pdf`. Upload only by an Owner/Admin of that business before the version exists; read by an Owner/Admin or an active person the exact version was assigned to (`can_read_hr_document_object`). A contract version points at an existing `employee_documents` contract instead, so no second copy is stored and the existing bucket rules apply.
- Writes: `issue_hr_document` (hr_admin; replay-safe on request id; stale version count and repeated labels refused; recipients must be active people of the business; contracts exactly one person with their own unissued stored contract), `add_hr_document_recipients` (current version, never contracts), `acknowledge_hr_document` (hr_self only, the exact latest version, once; never on behalf).
- Reads: `hr_document_register(tenant)` for Owner/Admins; `employee_hr_documents(tenant, employee)` for the person or an Owner/Admin. Managers get nothing. States and reminders (pending, overdue, superseded; expired, due in 30 days) are worked out in `src/lib/domain/hr-documents.ts`. Nothing is emailed and nothing is written to audit_log.
- Checks: `tests/db/hr_documents_acceptance.sql` (125, rolled back; storage writes name one made-up file by bucket, path and id) and `tests/browser/people/documents.py` (mocked, 1280 and 390).

## Performance and development (migration 0099)
- `check_ins` gained `meeting_type` (check_in, development, support, quarterly_review) and `shared_manager_id`; `performance_reviews` gained `shared_manager_id`, `upward_feedback` and `upward_at`. Existing rows keep their data, are regular check-ins and are unshared. Existing table policies (the person and Owner/Admins) are unchanged.
- Sharing is fixed at creation: `guard_check_in_share()` and `guard_performance_review()` set `shared_manager_id` to `perf_current_manager()` only for rows created through the functions (transaction-local flag), null it on any direct insert and never let it change. A line manager can open a record only while `perf_shared_with_me()` holds: it was shared with them and they are still the current, active manager of an active person. A later manager inherits nothing; earlier records are never opened to managers.
- Writes: `save_meeting`, `save_meeting_action` (self, Owner/Admin, or manager on shared records; client ids make creates replay-safe; versions refuse stale saves), `start_review`, `save_review_reflection` (person only), `save_review_feedback` (shared manager or another Owner/Admin, never the person), `save_development_plan` and `save_development_goal` (person only).
- `development_plans` and `development_goals` have no grants or policies (function-only). A goal may reference one of the person's own non-cancelled course or certificate records; nothing ever writes to `training_records` from here.
- Reads: `performance_person(tenant, employee)` returns what the viewer may see (self, admin or manager); `performance_overview(tenant)` lists every active person for Owner/Admins or current active direct reports for a line manager, shared records only. No rating or score columns exist.
- Agendas, sharing wording, carried-forward actions, objective checks and overview ordering live in `src/lib/domain/performance.ts`. Checks: `tests/db/performance_acceptance.sql` (129, rolled back, exact fixture ids) and `tests/browser/people/performance.py` (mocked, 1280 and 390).

## Navigation and the Project Register (21/12/2026)
The primary menu (`mainNav`), the tabs of each area (`areaTabs`), the highlighted tab (`activeTab`) and back links (`backLink`) are pure functions in `src/lib/domain/navigation.ts`; AppShell draws them. They only mirror permissions: every page still gates itself and the database decides the data. The Project Register (`src/lib/domain/project-register.ts`) is a read-only view joining `projects` and `opportunities` by `opportunities.project_id`; it adds no table, stage or status. Opportunities, clients and people are requested only for viewers the existing gates allow (`canSeeOpportunities`, `projects.view_all`).

## Director-controlled project access (migration 0100, 21/12/2026)
`can_view_project` is true only for an Owner/Admin (`is_tenant_admin`) or an active, linked person on the project's `project_team` (`project_role_of`). `project_scope_manager` gives a Resource Manager their manager duties only on projects whose team they are on; `can_contribute_project` and `can_manage_project` build on it. Planner bookings never grant access. `project_team` and project creation are writable by Owner/Admins only; `guard_project_team` refuses people who are inactive or have no active login. `allocations` are readable by Owner/Admins, by the booked person, and by managers for projects they can see; `planner_hidden_bookings()` gives managers the remaining hours as per-person, per-day totals. `project_commercials`, `project_hours_review`, `client_worklog`, `my_project_client_names`, `save_timesheet`, `save_expense`, `open_timesheet`, `approval_inbox` and `expense_inbox` all apply `can_view_project`. `bd_access`, `project_numbers` and commercial `audit_log` rows are Owner/Admin only. Token routes for clients are unchanged.
- Migration 0101: `save_timesheet`, `submit_timesheet`, `save_expense` and `move_expense` also check `can_view_project` for lines and expenses that already exist: an existing line on an unshared project may be left unchanged or reduced, never increased, moved, reworded or submitted; existing rows are kept.
- `employee_cv_source()` filters project history by `can_view_project`, so a non-director's own CV lists assigned projects only while Owner/Admins get the full history.

## Simpler Projects (migration 0102, 22/12/2026)
- Projects has no area tabs. `projectTools()` in `domain/navigation.ts` lists the existing tools (pipeline totals, clients, client onboarding, approval & signing, workload forecast) for the register's More menu; `backLink()` returns every tool page and enquiry to the register, and a proposal to its enquiry. The register's last filters are kept in memory (`src/lib/register-return.ts`) so Back returns to the same view.
- The register (`domain/project-register.ts`) is still a view over projects and opportunities joined only by `opportunity.project_id`. Rows carry the exact stage (`e:<stage>` / `p:<status>`), lead, sector and service (project codes, else parsed from the official reference), the enquiry outcome and a reference gap flag. `winRate()` = Won / (Won + Lost) over the rows in view; `projectNext()` takes the earliest outstanding `project_key_dates` row (read for all visible projects by `openKeyDatesQuery`, RLS decides which).
- An enquiry has its own page, `/t/$tenantId/opportunities/$opportunityId`, drawing the same detail and dialogs as the pipeline list. The pipeline list remains at `/opportunities` for totals and follow-ups.
- Reference on receipt: `receive_enquiry(tenant, data, request_id, sector, service, number)` calls `save_opportunity()` then `reserve_opportunity_number()` in one transaction, so on the numbering standard a new enquiry is never saved without its number; a retry with the same request id returns the same enquiry and number. Checks: `tests/db/enquiry_reference_acceptance.sql`.
- Reference enforced (migration 0103): a deferred constraint trigger (`opportunities_reference_required`) refuses, at the end of the transaction, any new enquiry without a reference on a business with numbering settings, so every insert path is covered; `opportunities_reference_keep` refuses changing or clearing a reference. `approve_client_onboarding()` takes `sector`/`service` (or `number_id`) in its decision and calls `reserve_opportunity_number()` in the same transaction. `reserve_opportunity_number()` no longer refuses closed enquiries: lost and no-bid take a number with their outcome untouched; a won enquiry is linked to its project's `project_numbers` row and refused (`NUMBERING_PROJECT_FIRST`) until the project has one.
- Return state: detail pages (project, enquiry, proposal) carry `from`, the register filters as a query string, validated by `returnSearch()`/`parseReturn()` in `domain/project-register.ts`; it is never an address. AppShell's back link uses it, falling back to the in-memory copy.
- Page checks under `tests/browser` that import `strict.py` answer every data request from made-up records, stop server functions and forward nothing but sign-in.
- The project page keeps `tab` (and `more` for detailed analytics) in the address and draws only the chosen section: dashboard, details, financials (commercial view), team, appointments, module sections, setup. A section that is not available (module off, no right) shows a message instead of content. Photos are listed only in the Photos section, grouped by the day first added (`photosByDay`).


## Commission workflow, pricing and master settings (migrations 0104–0108, 23/12/2026)
- Master settings: `commission_settings` (+ append-only `_history`), read by `commission_settings_current()` and changed by `save_commission_settings()`; `bd_access` only. `commission_settings_default()` holds general starting values with no rates. Emerald Rock's rate card and ERSF03 text are rows for that tenant only; no rate or agreement wording is in app code (tests use made-up fixtures).
- Agreement text: `commission_terms`, versioned and immutable. A proposal's `content.commission.agreement` must equal a version the tenant holds (`save_proposal_draft`), and `finalise_proposal` refuses until `review_commission_terms()` has confirmed that version's clause numbering. Merge fields (`{{invoice_frequency}}`, `{{payment_days}}`, `{{project_number}}`, client details) are filled at print time by `mergeAgreement()` so the invoicing phrase is the same everywhere.
- Fee schedule: `content.commission` in a proposal draft. `proposal_commission_clean/_lines/_problems` (mirrored by `domain/commission-schedule.ts`) make Stage 0 exactly 200 hundredths of an hour at the agreed rate, once; total hours include it; undistributed delivery hours are one line; a detailed split must reconcile before issue. A schedule and the older tender template cannot be used together. New proposals default mileage to 55p; nothing existing is rewritten.
- Workflow: `commissions` (one per enquiry/project), append-only `commission_events`, `commission_checks`. `commission_state()` is the single read (never writes; derives the stage when no record exists). `commission_advance()` moves one stage forward when `commission_missing()` (facts read from existing enquiry, onboarding, proposal, signing, project, team, launch pack and close-out records) and the mandatory checks of the current guidance version are met, or with an Owner/Admin's written exception for `registration`, `signed`, `purchase_order` or `acknowledgements` only. Backward moves need a reason and clear later checks. The workflow never changes an enquiry's stage or a project's status.
- Guidance: `workflow_guidance` (append-only versions per stage) over `workflow_guidance_default()`; members read, Owner/Admins save.
- Access: `bd_access` for everything before the project; from mobilisation on, Owner/Admin or `can_manage_project` acts and `can_view_project` reads. `commission_state()` strips enquiry, proposal, signing, purchase order and commercial facts for anyone without `bd_access`. All tables are select-only for `authenticated`; `commission_closeouts.benchmark` is not readable as a column (`commission_benchmark_read()` only).
- Mobilisation: `commission_launch_packs` (append-only versions; hours, never fees) and `commission_launch_acks` (self only, team members only).
- Programmes: fields live in `project_records.fields` (programme ID, type, dates, float, document references); `guard_programme_revision()` requires an approved `programme_reviews` row for exactly the version being issued and freezes type/ID/revision afterwards; `supersede_programmes()` only supersedes the same type. Movement, trend and health are computed in `domain/programme-register.ts` from typed dates only.
- Close-out: `commission_closeouts` (handover = selected stored file versions, feedback, testimonial consent, debrief), `commission_actions` (owners), `close_commercial()` (`bd_guard`), benchmark frozen at archive from approved timesheet hours, approved variation hours and issued invoices.
- Checks: `tests/db/commission_pricing_acceptance.sql` (36), `tests/db/commission_workflow_acceptance.sql` (73), `tests/browser/commission/workflow.py` (6, fully mocked).

## Fee schedule as the only proposal route, gates and delivery controls (migrations 0109, 0110, 23/12/2026)
- `save_proposal_draft()` refuses content without `commission` (`PROPOSAL_SCHEDULE`) and `proposal_clean()` still refuses `commission` together with `tender`, so the retired tender steps and manual fee lines cannot be saved by any client. `finalise_proposal()` refuses a stored earlier draft until it has been converted and saved. Issued revisions are immutable and untouched.
- The browser converts an earlier draft on opening (`domain/proposal-default.ts`, `withSchedule`): the old template's own Stage 0 becomes the fixed two hours, the total hours are kept (so a split may need reconciling), terms start from the master settings, nothing is estimated. `domain/tender-template.ts` only reads the old shape; the old editor, its PDF branch and its wording are gone.
- `content.vat_rate` (hundredths of a percent, optional, 2000 when absent) is used by `proposal_totals()` and `proposalTotals()`; `content.commission.dates` holds the Schedule 1 commencement and completion; `commission_dates`, `commission_dates_order` and `commission_scope` are issue problems in both the database and `commissionProblems()`.
- `proposal_stage_guard(tenant, opportunity)` (not callable by clients) is called by `save_proposal_draft`, `finalise_proposal`, `start_proposal_signing` and `record_signing_issue`: refused before the Proposal stage (`PROPOSAL_STAGE`) and while on hold (`PROPOSAL_HOLD`). The proposal route shows the same lock.
- Review fixes: `guard_programme_revision()` refuses a type added after issue and any field, title or description change in the same update that issues a typed programme; `commission_state()` blanks action, owner, due date, evidence and hold reason for non-directors before mobilisation and filters events by `coalesce(from_stage, to_stage)`; `commission_advance()` clears action and evidence on entering mobilisation and never lets an exception skip a mandatory check; `commissions`, `commission_events` and `commission_checks` are readable by `bd_access` only (others go through `commission_state()`); `commission_closeouts.commercial_note` is not granted and is read through `commission_benchmark_read()`.
- Programme document links: fields `pdf_doc`, `narrative_doc`, `correspondence_doc` hold `<file id>:<version>` and the guard requires that version to exist on the same project; earlier typed `*_ref` text is shown read-only. The native file stays the record's own upload.
- `commission_delivery(tenant, project)` and `commission_benchmarks(tenant)` are `bd_guard` reads; arithmetic is in `domain/commission.ts` (`deliveryPosition`, `benchmarkTotals`), which never derives a figure from a missing one.
- Master service templates live in `commission_settings.settings.services`; `serviceTemplates()` overlays them on the starting templates and a schedule copies stages when filled.
- Page checks: `tests/browser/commission/delivery.py` (strict mocks; `Strict.patches` answers updates, `Strict.urls` records which columns were asked for).

## Agreement numbering review and scoped database checks (migration 0111, 23/12/2026)
- `domain/agreement-numbering.ts` reads a stored agreement text and reports skipped section numbers, what consecutive numbering would be, duplicate numbers and every "clause n.n" reference with the clause it points to (`numberingFindings`); `closeGaps` renumbers sections and sub-clauses in a draft without touching wording. It never decides which number is right.
- `components/commission/agreement-card.tsx` shows that check, the stored note, the saved versions and a director's corrected version, saved through `save_commission_terms()` as the next version (unconfirmed). `guard_commission_terms()` keeps every stored version unchanged; only `review_commission_terms()` confirms, and only when a director ticks the confirmation. No code path confirms or corrects by itself.
- `finalise_proposal()` refuses a draft whose agreement version is not the newest stored one (`PROPOSAL_TERMS_SUPERSEDED`), as well as an unconfirmed one (`PROPOSAL_TERMS_REVIEW`). Issued revisions keep the text they were issued with.
- Database acceptance files for proposals, registers, commission pricing, commission workflow and signing: every UPDATE and DELETE, including refused ones and ones built as text, names an exact made-up key and the made-up business; counts are limited to the made-up businesses; each file raises `FIXTURE_COLLISION` before its first write if a made-up id exists; each ends by raising, so the transaction rolls back whether it passes or fails. `python3 tests/db/check_scoped.py` checks this without connecting to a database.
- Page check: `tests/browser/commission/agreement.py` (strict mocks, made-up wording).
