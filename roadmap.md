# Emerald Rock OS — Release 1 (multi-tenant brief)

- [x] Planning rules and automatic checks (dates, capacity, totals, modules, permissions, references)
- [x] Architecture, tenant model and permission matrix documented (docs/architecture.md)
- [x] Backend connected (Lovable Cloud)
- [ ] Connect GitHub (blocked: owner connects it in Settings)
- [x] First platform administrator email received
- [x] 1. Schema, tenant isolation policies, audit log (migrations) — 50 database checks pass
- [x] 2. Invitation sign-in, memberships, tenant switching, app layout, Users settings
- [x] 3. Platform administration: create, suspend/reactivate, invite first Owner/Admin, setup status
- [x] 4. Module configuration and enforcement
- [x] 5. Employee directory and effective-dated capacity
- [x] 6. Clients & Projects
- [x] 7. Commercial fields and restricted access
- [x] 8. Resource Planning (grid; list on small screens)
- [x] 9. Adaptive overview and CSV exports
- [ ] 9b. Audit history views (not yet requested)
- [ ] 10. Demo tenants (Emerald Rock, Harbour Planning Demo) and acceptance testing
- [ ] Before live use: separate production project, backup and recovery demonstrated

## Project modules (brief: Configurable Project Module, 09/11/2026)
Platform admin switches project modules per business; project admins pick from those per project. Email issue deferred.
- [x] P1 Foundation: project details (description, address, organisations, team, key dates, contract), project module catalogue + per-project selection, project templates, shared record structure (refs, status, history, comments, links), project dashboard
- [x] P2 Photos (mobile capture, multi-upload, folders, captions, previews) and Documents (folders, versions, permissions, default folder structure)
- [x] P3 Drawings register, revision matrix, upload-new-revision, latest vs authorised status
- [x] P4 AI drawing comparison + change control register (no duplicates, reviewer accepts findings)
- [x] P5 Shared PDF service; progress reports; delay reports (issue history, no email yet)
- [x] P6 Registers: RFIs, early warnings, programmes
- [x] P7 QA, handover, RAMS, deliveries, procurement, assets & plant
- [ ] P8 Email issue (needs sending domain) — blocked: user chose later
- [x] Stage 10 demo businesses + acceptance testing — after project modules

## Live project performance dashboard (brief: 09/11/2026)
Replace placeholder dashboard content with live metrics, charts, key-date comparisons, commercial forecasts and an explainable health score. Semantic status colours (green/amber/red/neutral), never colour alone; branding for ordinary series. "Not available" rather than zero for unimplemented metrics; missing budgets/forecasts shown as missing, never zero.
- [x] D1 Live KPI cards + layout: compact header, reporting-period controls (this week / this month / last month / custom), last-refreshed, metric definitions in src/lib/domain/dashboard.ts with tests, clickable cards opening filtered registers, consolidated outstanding actions from enabled modules
- [x] D2 Register and activity charts: RFI/EWN open-vs-closed + weekly raised-vs-closed + ageing, photo upload trend, reports issued by period, QA completions and pass/fail; chart segments open underlying records
- [x] D3 Milestones planned vs forecast: baseline/forecast/actual dates, variance in days (calendar vs working labelled), source programme revision, stale/missing forecast flags, upcoming 4 weeks; baselines never silently replaced (done: dates, calendar-day variance, flags, baseline history; open: link to source programme revision, upcoming-4-weeks view)
- [x] D4 Commercial forecast: budget basis per project (expenditure/revenue/cost), original budget + adjustments + forecast final account + variance, pending change exposure separate, "Forecast not entered" where absent, commercial permission enforced (done: basis type, original budget, append-only audited adjustments, basis-aware favourable/adverse variance, mobile + Resource Manager checked)
- [x] D5 Explainable health score: documented rule-based 0–100 score with per-project configurable audited weights, coverage/freshness, critical overrides, three priority actions, AI narrative via AI Gateway GPT-6.1 Terra (validated citations, separate facts/interpretation, failures leave score available); 173 domain tests, 22 isolated health permission checks and 66 full access checks pass; desktop/mobile + live Gateway explanation verified on Harbour demo only
- [x] D6 Dashboard settings: business-level ordered widgets, display-only register status mappings, default health weights and freshness thresholds; preserve/reset project weight overrides; 179 domain tests, 19 isolated settings checks and 71 full access checks pass; demo save/read-back/restore and phone layout verified, real projects untouched
- [x] D1–D6 combined acceptance: settings, project overrides, actual restricted browser roles, business/project switches, desktop/mobile navigation; fixed phone header overflow and 1,000-row truncation, verified 2,105-row exact links; 181 regressions pass. Temporary memberships removed, isolated demo suspended, existing access/settings/modules and real project fingerprints unchanged. Coverage/limitations: docs/dashboard-acceptance.md.

## Client onboarding and profiles (brief: 10/11/2026)
- [x] C1 Client profiles foundation: existing CRM client cards, company identity/group, reusable multi-role contacts, relationship/next action, unverified submissions, owner-reviewed verified profile changes and audit. Signed-in demo flow/mobile passed; 184 domain tests and 14 rolled-back profile access/guard checks passed. Existing role boundaries retained; logos, configurable delegation, client documents, payment/opportunity data and default/appointment impact review remain later scope.
- [x] C2 Appointments: multiple engagements, explicit entities, staged services, contact links, frozen identity and confirmed commercial defaults; client spreadsheet. Signed-in isolated owner/RM/viewer/unassigned and phone checks passed; 191 regressions and 22 rolled-back appointment checks. Temporary access removed and demo suspended; real fingerprints unchanged. Coverage limits and deferred PO-document/sensitive-review work: docs/client-appointments-acceptance.md.
- [ ] C3 Guided onboarding: configurable required fields, pending information, separate proposal/commencement/invoice readiness, authorised exceptions and approvals.
- [ ] C4 Extended CRM: opportunities, payment RAG, client documents/activity, delegated field permissions, affected-appointment review, protected exports/search/AI.
- [ ] C5 Optional external submissions: secure expiring invitations and internal review queue; sending deferred.

## Interface improvement programme (brief: 10/11/2026)
Sharper, more compact interface; targeted CRM/onboarding/project-setup fixes. Preserve data and functionality; no rebuilds or duplicate structures. Staged per brief; owner chose to work through all stages.
- [x] I1a Stage 1 (part): PageHeader with breadcrumb/status/primary-action slots; client directory uses stable short references CLI-0001… (immutable internal CL-… kept; allocation guarded, never renumbered); Mark inactive moved to overflow menu; client profile rebuilt with one compact header (badges, reference, legal name, group) and tabs Overview / Company / Contacts / Appointments / Commercial defaults / Activity & history; overview shows owner, primary contact, next action, identity progress, live projects, outstanding setup; placeholder "Not available" metrics removed. Verified desktop + phone, no overflow, 189+3 domain tests pass.
- [x] I2a Stage 2 (part): legacy card contacts migrated into shared contacts (D Morgan, Morgan Sindall); "Existing CRM contact" split removed; duplicate contacts flagged for review (never auto-merged).
- [x] I2b Structured client fields: relationship owner = active business user select; regions/sectors configurable multi-select; client type selection; next action with owner/due/status; accounting contact ID restricted; prospect-with-live-projects review prompt. Owner select from active members, configurable region/sector/client-type options (managers edit via Field options), next action owner/due/done, admin-only accounting ID, unmapped values preserved and flagged; guard whitelist extended; verified save/read-back, real record restored.
- [~] I3 Stage 3: appointment onboarding staged form (client/scope → contacts → appointment & PO → invoicing → review) with draft saving; PO document capture; readiness indicators (appointment/PO/invoicing route) and proposal/commence/invoice readiness with configurable requirements; missing items become assigned actions; authorised commencement exceptions with reason + follow-up + audit.
- [ ] I4 Stage 4: module clarity (business-available vs project-enabled vs implemented); project setup checklist (team, appointment, scope, modules, key dates, commercial baseline); project dashboard sharpening (compact header, collapsed health methodology, "Not set" commercial).
- [ ] I5 Stage 5: permission review — separate resource-allocation authority from client identity/appointment/fee/project-config authority; verify backend enforcement, exports and AI explanations; responsive + light/dark sweep; final summary of changes/migrations/tests/gaps.
  - I3 progress: readiness domain (src/lib/domain/readiness.ts, 8 tests) — appointment/PO/invoicing-route states (missing, awaiting verification/approval, confirmed, not required, authorised exception), ready-to-propose/commence/invoice flags, placeholders never complete, gaps become named actions. ReadinessStrip on the appointment screen (full strip for commercial users, appointment status only otherwise). Commencement exceptions: audited commencement_exception on appointment terms requiring authoriser, reason and follow-up date (database-guarded), with authorise/withdraw UI. Verified on isolated demo; access removed and demo re-suspended. Open: staged 5-step appointment form with draft saving, PO document capture, configurable readiness requirements, missing items as assigned tasks.
  - I3 progress 2: appointment editor is now the brief's five-step form (Client and scope / Contacts / Appointment and PO / Invoicing / Review) with Save draft on every step; new appointments save a draft first, then contacts, PO and invoicing unlock; review step shows the readiness strip. Verified on isolated demo desktop + phone, no overflow; demo re-suspended. Open: PO document capture, configurable readiness requirements, missing items as assigned tasks.
  - I3 progress 3: PO document capture (exact stored project-file version on the commercial-only appointment terms, database-checked to the same project with Documents on, audited) and business-configurable readiness requirements (Owner/Admin edits via Clients → Readiness requirements; everyone in the business reads; unknown or non-boolean values refused). 207 domain tests; tests/db/po_readiness_acceptance.sql 14 rolled-back checks (owner, RM without commercial, viewer). Open: missing items as assigned tasks (deferred to I4 setup checklist).

## ERC internal release 1 — Time (brief: 18/12/2026)
Revised scope: timesheets and approval are now in scope for Emerald Rock Consultancy's internal use. External SaaS sales, subscriptions and payroll remain out. (Later added: My space, internal invoice drafts and a Xero CSV file for manual import; see Finance below.)
- [x] T1 Time area: weekly timesheets per linked person and Monday week; explicit once-only draft from planned work; planned vs actual, split/add/remove, chargeable/non-chargeable/internal; private note and client narrative; save, submit, recall, Owner/Admin approve or return with reason, resubmit; approved weeks locked; history and audit; solo-founder self-approval with confirmation and reason; unlinked logins routed to People; approved-only client worklog with safe CSV. Migration 0039; tests/db/timesheets_acceptance.sql (67 rolled-back checks passed 18/12/2026).
- [x] T2 Restricted project hours review (19/12/2026): approved hours (chargeable/non-chargeable) vs budget hours, signed remaining/overrun, unapproved hours separate, missing budget distinct from zero, link to the approved worklog filtered to project and dates; commercial access enforced in the database (migration 0040); personal working hours (part-time, 8 h day) shown in Time; leave never counted as worked or project time. Emerald Rock's default day for new people set to 8 h; existing patterns untouched. 235 domain tests; tests/db/project_hours_review_acceptance.sql 34 rolled-back checks passed.
- [ ] Time screens not yet checked in a browser (module is off everywhere); earlier database check scripts not re-run after 0039/0040.
- [x] Timesheets is switched on for Emerald Rock and off for the other businesses (read 19/12/2026; switched by the platform administrator, not during development).
- [ ] Later: time by client/appointment, invoiced → paid tracking, unlocking an approved week. (Done since: Xero draft CSV, leave calendar, line-manager approval.)

## Home and navigation (brief: 19/12/2026)
- [x] N1 Personal Home is the landing page for every role: UK date, first name from the linked person record, My day (own planned work today, then the rest of this week or next week) and Outstanding (own returned/draft timesheets, timesheets awaiting an approver's decision). Read-only; never creates a timesheet; loading, failure, unlinked and empty states are distinct. Rules in src/lib/domain/home.ts.
- [x] N2 One sticky right-hand navigation replaces the left sidebar and the tab rows in Settings, Time, project detail and client profile; Home pinned first, Overview kept at /overview with its original content and permissions; phone bar keeps Home visible and opens a right-hand drawer. Rules in src/lib/domain/navigation.ts.
- [x] N4 My Day / My Team / My Business: Home heading is My Day; My Team at /team (team-wide plan permission + Resource Planning; planned hours, over working hours, no planned work, working hours not set; rules in src/lib/domain/team.ts); Overview renamed My Business at /overview for Owner/Admins and managers, insights first; module list moved to Settings → Modules only (read-only, Owner/Admin).
- [x] N3 Emerald Rock masthead (mark, petrol/graphite, contour lines) for businesses on the standard colours; businesses with their own colours keep their logo and colours.
- [ ] Checked with a mock harness only (167 checks, desktop and phone); not yet seen signed in against real data. Uploaded logos are not shown in the masthead for businesses on the standard colours.

## People → My space (brief: 19/12/2026)
- [x] S1 Database: nine tables, leave and document functions, private employee-documents storage with path-bound rules (migrations 0041, 0042); 167 rolled-back access checks.
- [x] S2 My space for the linked person and Owner/Admin sections on the person page; right-hand contextual menu; unlinked and inactive states.
- [ ] S3 Not built yet: reminders for check-ins and expiring training, a history log for HR changes, leave requested on someone's behalf. (Leave in the planner and the bank-holiday calendar: done in W1.)


## Phase 1 — Working calendar, leave and availability (brief: 19/12/2026)
- [x] W1 Settings → Working calendar (Owner/Admin): UK region, bank holidays from the official GOV.UK list via preview then confirm, company shutdowns incl. ranges; closure days non-working; new leave leaves them out; existing leave and bookings flagged for reconciliation, never repriced silently; approved leave blocks availability and cancelling releases it; planner, My Team, My Business, diary and My Day use available hours; new bookings refused on blocked days in the database; draft timesheet leaves blocked days out. Migrations 0043, 0044; tests/db/working_calendar_acceptance.sql (115 rolled-back checks).
- [ ] W1 browser regression with the mock harness deferred at the owner's request (script prepared, not yet run).

## Phase 1 — Employee CV generator (brief: 19/12/2026)
- [x] CV1 People → My space and Owner/Admin → individual: branded A4 PDF with preview; editable summary, role and bullet contributions; selectable project experience from real allocation history and completed training; customisations kept only in the current preview; allowlisted fields only; self or Owner/Admin enforced in the database. Migrations 0045, 0046; tests/db/cv_acceptance.sql (40 rolled-back checks); 84 mock browser checks incl. downloaded PDFs, desktop and phone.

## Phase 1 — Line managers and Approvals centre (brief: 19/12/2026)
- [x] LM1 Owner/Admin assigns or removes a named active line manager per person, with independent leave and timesheet approval grants; Approvals centre in the right-hand menu for direct reports (plus existing Owner/Admin scope), linked from My Day; Time's weekly available hours use closure days and booked leave. Migrations 0047, 0048 (review fix: kept work on a blocked day cannot move project); tests/db/line_managers_acceptance.sql (143 rolled-back checks).
- [x] LM2 In-app Notifications and Approvals centre on the existing Approvals destination: own reminders for every active linked person (returned/draft timesheets, open check-in actions, training expired or due within 30 days), approval alerts, short form on My Day, same counts on My Team, own line manager shown by name; nothing stored, so items clear when resolved; no emails or push. Review fix: narrative withheld for projects a line manager cannot open (migration 0049). Mock browser regression of the working calendar (incl. GOV.UK preview/confirm and Time available hours), notifications and manager approvals, desktop and phone.
- [ ] LM3 Email or push notifications; signed-in check against real data (not started; needs the owner's go-ahead).
- [ ] CV later: project role on the CV, photo, saved CV versions, Word export, tenant logo in the on-screen preview.

## Visual system from the owner's ten designs (brief: 19/12/2026)
- [x] V1 Shared frame: black full-width masthead (real UK date, area name, line drawing per area from `mastheadFor`), fixed black right rail on desktop (lockup, grouped items, emerald active item, pinned Home, Settings and person at the foot), slim sticky Home + Menu bar with a right-hand drawer on phones, search of permitted pages, bell to notifications, Diary shortcut. Artwork is cut from the designs as drawings only (no figures, text or controls) and stored as assets.
- [x] V2 Pages: sign-in (black with skyline), Settings hub of cards at /settings, My space profile/leave/development/document shortcuts, training cards, diary week grid (no times), My Team week grid (availability only), timesheet week-at-a-glance table, My Business figure cards, larger headings, pastel status pills. No schema, data or permission change; no finance or course features added.
- [x] V3 Review fixes from LM2: a renewed certificate clears its expired reminder; an inactive person record is explained rather than shown "no notifications".
- [ ] V4 Not yet restyled beyond the shared frame and tokens: Planner grid, project detail tabs' inner panels, client profile, platform administration, select-business. Signed-in check against real data still outstanding.
- [x] V5 Phone menu acceptance (brief 19/12/2026 10:15): Home + Menu always visible, no reserved menu width, right drawer with contextual menu, closes on same-page selection and Escape, Settings and account reachable, no sideways overflow from wide tables; desktop and narrow phone; artwork usage confirmed.

## Phase 2 — Finance, first slice (brief: 19/12/2026 11:25)
- [x] F1 Finance under My Business (Owner/Admin with Commercial on only): dated employee cost and charge-out rates with kept history, and project fee performance from approved time at the rate in force on the day worked; incomplete money figures withheld; budgets still shown with Timesheets off. Migrations 0050, 0051; tests/db/finance_acceptance.sql (118 rolled-back checks); rules in src/lib/domain/finance.ts.
- [x] F2 Focused acceptance (brief 19/12/2026 11:42): owner-only access vs commercial manager/employee denial, tenant scope, rates by work date, non-chargeable cost, missing rates, typecheck/build, desktop and phone mock checks, navigation, limitations, commit. Result: database 118 passed; rule tests 348; typecheck and build clean; Finance mock screens 254 passed; phone menu regression 376 passed. Not seen signed in against real data.
- [x] F3 Utilisation (brief 19/12/2026 12:03): month selector, person and team available/planned/free/overloaded hours, approved chargeable against elapsed capacity, missing approvals; hours only.
- [x] F4 Six-month forecast: approved to yesterday + planned from today at dated rates, staff cost by calendar day, owner-entered monthly overheads and other expenses with history, withheld incomplete totals, drill-down by project.
- [x] F5 Hiring scenario and downside view (brief 19/12/2026 12:23): one extra hire against the forecast, baseline beside scenario, additional hours only, nothing saved; downside excludes planned value above fees left, uncapped months flagged.
- [x] F6 Invoice preparation (brief 19/12/2026 12:33): hourly drafts per project from approved chargeable hours at dated rates, explicit per-draft rates, fee overrun warning, frozen snapshot, no double billing, review and void with reason and history. Internal only.
- [x] F7 Xero CSV export (brief 19/12/2026 12:45): reviewed drafts only, business's own blank Xero template read in the browser, explicit Xero contact, invoice number, account code and tax type, file reconciled to the draft, export recorded, repeat needs confirmation. Manual import only; no connection to Xero. Also fixed two review findings on F6 (penny rounding in the preview; draft confirmation now checks the exact time entries).
- [x] F8 Cash flow and payment tracking (brief 19/12/2026 17:28): issued invoices recorded by hand (gross GBP, unique number, optional link to one reviewed draft, which is then locked), receipts with part payments and reversals, expected dates and follow-up notes, dated opening balance, planned and paid outflows, optional reserve, 13-week forecast. Typed records only; no bank or Xero connection.
- [x] F9 Xero read-only connection (brief 19/12/2026 17:46): per-business OAuth in Settings > Xero (not the shared workspace connector), single-use state, protected refresh tokens, explicit organisation choice, disconnect; manual Refresh in Finance reading ACCREC authorised/paid GBP invoices and payments into separate snapshots; separate reconciliation list, never counted in the manual cash position. Fixture tests only.
- [ ] F10 Later: reconcile Xero snapshots to cash; browser checks of the cash screens on desktop and phone.
- [ ] Not yet: a live Xero connection (the export is a CSV for manual import only), editing a draft's dates or reference after creation (void and re-draft), VAT, expenses, fixed-fee or stage invoices.
- [ ] Later: saved hiring scenarios; start and leaving dates for people (staff cost currently runs from the first rate; inactive people are left out).
- [ ] F3 Not built: live Xero connection, sent or posted invoices, payment tracking, expenses and subcontract costs, per-project forecasts to completion, rate import, per-project or per-client rates.
- [x] F8 Final Phase 2 acceptance (brief 19/12/2026 13:01): checks re-run, stale README and roadmap statements corrected. No features added.

- [x] F10 Xero balances chosen into the cash forecast (reviewed, followed by InvoiceID, never doubled)
- [x] F10a Final cash/Xero acceptance: part-paid 1000/400 example, stale and duplicate cases, DB rollback, mocked sync, desktop and phone screens, docs with limits, callback and scope requirements

## Phase 3 — Business development (brief: 19/12/2026 19:26)
- [x] B1 My Business > Opportunities: persisted opportunity and tender register (client, contact, responsible person, eight stages, deadlines, fee excl. VAT, hours, win probability, next action), stage history with reasons, version guard, dated client activity with follow-ups, filters and search, quick counts, open gross and weighted fee with missing inputs stated, My Day actions, client profile section. Confirmed appointment marks Won and creates one linked draft project atomically. Commercial access only (`bd_access`). Migrations 0063, 0064; tests/db/opportunities_acceptance.sql (124 rolled-back checks); rules in src/lib/domain/opportunities.ts; 22 mock browser checks at 1280 and 390 px.
- [x] B2 Proposal and quotation generator on the opportunity: saved drafts, draft PDF preview, immutable Rev A/B final copies, official reference required for ERC, no sending (19/12/2026).
- [x] B2a Optional ERC tender planning steps inside the proposal generator (six steps, save and resume, stage-driven fee, readiness checks); typed text no longer lost when a colleague saves the same draft (19/12/2026).
- [x] B3 Six-month workload forecast from Opportunities: capacity, booked and remaining hours against weighted and all-won open opportunities; read-only (19/12/2026).
- [ ] B2b Waiting on Dan: confirm the introduction, fee-basis, client information and exclusion wording; supply facilities/insurance wording and the current consultancy agreement text if they should be offered.
- [x] B1a Review of B1: edits now use the version loaded when the form opened (a stale save is refused, not overwritten); an opportunity's client is locked once activity is linked to it.
- [x] N1 Project numbering standard (brief 19/12/2026 19:45): COMPANY-YY-NNNN-SECTOR-SERVICE for Emerald Rock only; number register, historic references, former references searchable, Settings > Project numbering launch review, owner-confirmed next number (still unconfirmed after 0559), sector and service on new projects, opportunity reservation carried to award. Three approved projects renumbered. Migrations 0065 to 0067; tests/db/project_numbering_acceptance.sql (102 of 103 rolled-back checks passed; the one failure was the script, re-checked alone); 34 mock browser checks at 1280 and 390 px.
- [ ] N2 Waiting on Dan: confirm the next number in Settings > Project numbering; register the remaining used numbers (0554, 0557 to 0559 and any earlier ones).
- [ ] N3 Not built: record references issued before the change keep the old project reference; no CSV export of the register; a typed historic reference can't be corrected, only removed and re-entered while unlinked.
- [ ] B3 Capacity forecast from the pipeline.
- [ ] B4 Full browser regression; signed-in check against real data.
- [ ] Not built in B1: editing or deleting a recorded activity, changing a follow-up after recording, reopening a won opportunity, pipeline CSV export, linking an opportunity to an existing project.

## Client onboarding, proposal signing and appointment (briefs 20/12/2026)
- [x] O1 Client onboarding: invitation link, no-login client form, staged review, corrections, approve once into client, contacts and opportunity, form PDF.
- [x] O2 Optional Companies House lookup on the client form (server-side, by number, confirm before filling, typing by hand always works). Off until COMPANIES_HOUSE_API_KEY is added; mock-tested only.
- [x] S1 Proposal approval and signing tracker (Opportunities > Approval and signing): internal review, named signer from onboarding, manual issue, reminder, decline/withdraw, hand-archived signed PDF and certificate (private), PO status, history, dashboard figures. Migrations 0078, 0079; tests/db/signing_acceptance.sql (21 rolled-back checks); tests/browser/signing (15 mock checks at 1280 and 390 px).
- [x] S2 Appointment gate: a tracked proposal holds the appointment until its newest copy is signed; the signed record opens the existing appointment form with signature and PO status shown; nothing is confirmed automatically.
- [x] S3 DocuSign adapter, demo environment only, off until its four settings exist and an Owner/Admin switches it on. Demo results are labelled DEMO and never open the appointment gate. Mock provider tests only; never run against DocuSign.
- [ ] S4 Not built: live (production) DocuSign, automatic reminders or emails, signing links inside the proposal editor per copy, PO document upload on the signing record (PO readiness on the project is unchanged), Companies House lookup inside the internal client form.

## Commercial stabilisation (20/12/2026)
- [x] C1 One money calculation for invoice drafts (time + expenses = net, VAT, gross) across Billing, draft list and detail, Cash hints, evidence pack and manual export; itemised expenses; manual CSV refused for recharges or inconsistent totals (screen and database)
- [x] C2 Appointment terms screen typed; 12 project module labels corrected with a parity test
- [x] C3 Evidence pack on reviewed drafts: receipts ticked explicitly, skipped files listed
- [x] C4 Final invoice: business invoice details, confirmed numbering, create once, branded PDF from the frozen copy, record as issued in Cash once, cancel with reason
- [ ] C5 Not built: storing the final PDF file itself (it is rebuilt from the frozen copy each download), final invoices in the Cash list labelled as created here, an audit-log entry per final invoice action, direct Xero draft export (still off)


## Fee management and variation control (brief: 20/12/2026)
- [x] F1 Database: opt-in fee agreements, variations with approval evidence, agreed charges, cap guard on every draft, charges on drafts and final invoices (migration 0083); rolled-back checks in tests/db/fee_management_acceptance.sql
- [x] F2 Screens: fee and variation management reachable from Finance and the project page (desktop and phone): basis and rates, original vs revised, warnings and cap status, quotation PDF, decision evidence, agreed charges to a reviewed invoice
- [x] F3 Page checks with made-up data (tests/browser/fees/fees.py, 11 at 1280 and 390), tests, typecheck, build
- [x] F5 Fee billing (brief 20/12/2026 21:23, migrations 0084-0085): agreed hourly and pro-rated day rates on single, bulk preview and creation, PDF and Xero file; no time on new drafts for fixed, retainer and milestone projects (expenses still recharge); earlier drafts kept; agreed charges in the evidence pack; totals name agreed charges. Checks: tests/db/fee_billing_acceptance.sql (30), fee_cap_guard_acceptance.sql (8), tests/browser/fees/fee_billing.py (10 at 1280 and 390)
- [ ] F4 Later: agreed charges offered in Billing's bulk screen; milestone charges linked to programme milestones; issued-by-hand invoices with no draft counted against the fee; two-session race test; fee_management_acceptance.sql to be re-run in full after 0084 (its time-on-fixed case now expects FEE_TIME_COVERED)

## Project financial dashboard, WIP and director overview (brief: 20/12/2026 22:11)
- [x] D1 Database (migrations 0086-0087): finance_admin-only project_financials() facts; estimates kept as history with a per-project revision deciding which is current; tests/db/project_financials_acceptance.sql (34, run three times in a row)
- [x] D2 Rules in src/lib/domain/project-financials.ts with tests: earned value by fee basis, WIP and overbilling, final cost, forecast profit and margin, risks, missing data, weighted portfolio margin
- [x] D3 Project financial screen in Finance (Project financials and WIP) and on the project page, desktop and phone, with estimate history
- [x] D4 Director overview with drill-down, weighted margin from totals, incomplete data warnings
- [x] D5 Page checks with made-up figures (tests/browser/finance/project_financials.py, 8 at 1280 and 390), tests, typecheck
- [ ] D6 Later: tie a hand-recorded invoice to a project; a way to record progress on agreed variation charges on time-based fees so they can count as earned (now flagged); per-project estimate of forecast income where no fee is recorded; export of the overview

## Director's business dashboard on My Business (brief: 20/12/2026 22:34)
- [x] M1 Director overview on My Business for Owner/Admins with Commercial on only: projects, WIP, overbilling and weighted margin; remaining secured work (with its definition) beside weighted open opportunities, never added; invoices outstanding and overdue (gross); lowest 13-week cash balance against the reserve; utilisation and six-month capacity; approvals waiting; deadlines for 14 days; projects ranked by risk; links to each detailed screen
- [x] M2 Rules in src/lib/domain/director.ts with tests; every figure reuses portfolio(), buildCashForecast(), pipelineSummary(), monthViews() and teamUtilisation()
- [x] M3 WIP gaps: planner bookings on closure days or approved leave reported per project (migration 0088) and flagged, still counted; agreed charges for extra work that no earned figure includes are named with their amount
- [x] M4 Checks: tests/db/project_financials_acceptance.sql (38, rolled back); tests/browser/finance/director.py (9 at 1280 and 390: mixed missing data, role restriction, drill-through); rule tests, typecheck
- [ ] M5 Later: partial-day leave counts the whole day as blocked; deadlines cover opportunities, invoices due and project key dates only (not programme milestones or register items); approvals count timesheets, leave, expenses and unapproved scope requests only; no trend over time or export; a project with planner bookings but no fee, time, expenses or invoices is not listed

## Four finance fixes (brief: 21/12/2026 07:38)
- [x] X1 Unknown figures withheld, not £0: a portfolio or secured-work total with any project unknown reads "Withheld" with the known part named beside it; pending requests not all priced are not totalled; a forecast over no complete project is withheld; true noughts stay £0.00
- [x] X2 Estimate input: £12.50, £1,250 and 45.5% accepted; misplaced or repeated symbols, bad comma grouping, one or three decimal places on money, the other field's unit and inner spaces refused; blanks stay optional
- [x] X3 Projects with only a budget, a budget adjustment or planner bookings are listed (migration 0089); permissions and business boundary unchanged
- [x] X4 Time at a person's rate is valued line by line like invoice drafts (migration 0089); agreed hourly and day rates already were; a genuine penny difference still shows
- [x] Checks: tests/db/project_financials_fixes_acceptance.sql (15) and project_financials_acceptance.sql (38), rolled back; rule tests; tests/browser/finance/director.py (10) and project_financials.py (8) at 1280 and 390
- [ ] X5 Later: a draft made at a typed per-draft rate still differs from earned value by design; an empty project (nothing on it at all) is still not listed

## Resource Planner lookahead (21/12/2026)
- [x] R1 Stable project colours with codes and a searchable colour key; 1, 4 and 8 week lookahead from a chosen Monday; red daily gaps with separate clash and over-booking warnings; Gaps only; fill remaining hours
- [x] R2 Internal activities (business development, administration, training, management, other) stored in internal_allocations (migrations 0090, 0091); approved leave and closures shown in set colours with no reasons
- [x] R3 Drag a chip onto a day, or select then tap or press Enter; always confirmed before saving
- [ ] R4 Later: internal planned time is not yet in Finance utilisation, the finance forecast, the workload forecast, My Day or the draft timesheet; partial-day leave still blocks the whole day; internal activities are a fixed list; no drag to move an existing booking; colours can repeat beyond 24 projects (the code tells them apart)

## Diary, My Team and My Space on one plan (21/12/2026)
- [x] T1 Diary: weekly personal planner from the Planner's own bookings (read-only), whereabouts per day, private notes kept private, flags to the current line manager with open/resolved
- [x] T2 My Team: read-only 1, 4 or 8 week workload with weekly summaries, daily gaps, clash totals, colour mix, day drill-in and whereabouts
- [x] T3 My Space: employee dashboard (today, week ahead, action items, training expiry, quick links) with its own menu entry; training expiry for Owner/Admins on My Team
- [ ] T4 Later: My Day still lists project work only (no internal time); whereabouts are not shown to line managers without planning rights; flags have no reply thread; training reminders for managers are Owner/Admin only

## Training & Competence matrix (21/12/2026)
- [x] H1 Undated certificate no longer hides an expired or due one of the same title (reminders and notifications)
- [x] H2 People > Training & competence: person by qualification grid (cards on phones), search, status filter, counts, expiry priorities; Owner/Admins see everyone, line managers their current direct reports read-only
- [ ] H3 Later: no list of required qualifications per role, so "No record" is never a gap; titles match only when typed the same; no export; line managers cannot record on a report's behalf
- [x] L1 Annual leave & absence (Phase 3): holiday summary (entitlement, approved, pending, remaining) in My Space; full-day sickness reported by the person or an Owner/Admin, extended, corrected or cancelled with history, never from holiday, no reasons kept; holiday and sickness never overlap; People > Leave & absence week calendar with scopes decided in the database; sickness blocks capacity everywhere booked holiday does
- [ ] L2 Later: part-day sickness or holiday; sickness in Notifications; a multi-week or month calendar; a line manager without planning rights still does not see My Team; finance wording still says "approved leave" in places where sickness is now included

## Employee onboarding & probation (21/12/2026)
- [x] E1 Plan on adding a person (opt-out), explicit start for existing people, checklist by stage with responsible party, review dates, Owner/Admin-only outcomes; manager and My Space views; database, rule and desktop/phone page checks
- [ ] E2 Later: starter actions are not in Notifications; a plan's start date cannot be changed; "before start" tasks are overdue at once when someone is added on or after their start date

## Employment documents & policy acknowledgements (Phase 4, 21/12/2026)
- [x] D1 People > Documents & policies for Owner/Admins: versioned private PDF policies and handbooks issued to chosen active people after a review step; a contract goes to one person and reuses their stored contract; My Space section where the person opens the PDF and acknowledges that exact version; register with pending, overdue, acknowledged, expired and due in 30 days; database (125, rolled back), rule (15) and desktop/phone page checks (10 each)
- [ ] D2 Later: no withdrawal of a version issued by mistake (issue a new version instead); reminders are on the register and My Space only, not in Notifications; a contract cannot be uploaded from this page (add it under the person's Employment contracts first); recipients are not carried to a new version unless chosen; nothing confirms the PDF was opened before acknowledging

## Performance & development (Phase 5, 21/12/2026)
- [x] P1 Conversations: four kinds with suggested agendas and timings (15, 30, 10 and 45 minutes), optional prompts, short shared notes with who-can-see stated first, both sides' commitments, done/reopen, open actions brought forward without copies, schedule next check-in
- [x] P2 Quarterly reviews: person's reflection and feedback for their manager; line manager or another Owner/Admin writes feedback and commitments; no ratings
- [x] P3 Development plan in My Space: career direction, next steps, objectives with success measure, target date, support, progress, status and an optional link to an existing course or certificate (never awarded by the link)
- [x] P4 People > Performance & development: overview of next meetings and outstanding commitments for current direct reports (line managers) or everyone (Owner/Admins), with a person page; database (129, rolled back), rule (24) and desktop/phone page checks (9 each)
- [ ] P5 Later: a new line manager does not inherit earlier shared conversations or reviews; earlier records can never be shared with a manager; no calendar invitations or reminders in Notifications for conversations; a conversation's kind and planned date cannot be changed on screen after scheduling (cancel and plan again); the plan is read by the current line manager, whoever that is; one objective links to at most one course

## Navigation and project-first CRM (brief: 21/12/2026)
- [x] V1 Short role-aware primary menu (Home / Projects / Resources / People / My Space / Business; employees Home / My Projects / My Work / My Space, My Team for line managers), area tabs under the masthead on desktop and phone, back links from records, bell for notifications and approvals, Settings in the account menu. Rules and tests in domain/navigation.ts.
- [x] V2 Project Register as the Projects home: one row per enquiry or project joined by the real link, lost/no-bid/archived kept, stage, owner and next step, search and stage/client filters in the address, New enquiry primary. Rules and tests in domain/project-register.ts; page check tests/browser/nav/register.py (11 at 1280, 11 at 390).
- [x] V3 People opens on a searchable directory with team tabs; My Space sections clustered.
- [ ] V4 Later: shortcut buttons on People, Pipeline and My Business still repeat some tabs; enquiry "received" date and declined-by-client are not separate fields (only Lost / No bid exist); the register reads all rows then filters in the browser; client portal remains token-only links.

## HR programme — paused (21/12/2026), order kept
- [ ] Phase 6 Role competencies
- [ ] Phase 7 Recruitment
- [ ] Phase 8 Offboarding
- [ ] Phase 9 Director HR analytics

## Simpler Projects (brief: 22/12/2026)
- [x] S1 One register, no Projects tab strip; tools behind More (projectTools); enquiry page with workflow; back keeps filters.
- [x] S2 Register table and filters (exact stage, client, lead, sector, work type, text, missing reference), director win rate, real project next step from key dates.
- [x] S3 Reference on receipt: receive_enquiry() (migration 0102), tests/db/enquiry_reference_acceptance.sql (18 rolled-back checks).
- [x] S4 Project page: sections in the address, one drawn at a time; slim dashboard; photos by date under Photos only.
- [x] S5 (migration 0103) Reference enforced for every new enquiry (deferred database check, onboarding approval numbered in the same step, direct saves refused); closed enquiries take a missing reference without reopening; register filters travel in detail page addresses (validated); tests/browser/strict.py answers every data request locally, used by tests/browser/crm/enquiry.py (7 at 1280 and 390) and tests/browser/nav/register.py (14 and 14); enquiry_reference_acceptance.sql 42 rolled-back checks.
- [ ] S6 Still open: onboarding_acceptance.sql and project_numbering_acceptance.sql not re-run after 0103; tests/browser/onboarding/tracker.py and other older page checks still let reads through; a won legacy enquiry needs its project numbered first (Settings > Project numbering).

## Director-controlled project access (brief: 21/12/2026)
- [x] A1 Database (migration 0100): Owner/Admin or project team only; team changes, project creation, number register, commercial history and pipeline Owner/Admin only; bookings never grant; fees, hours review, worklog, client names, planner bookings, timesheets and expenses follow project access. tests/db/project_access_acceptance.sql: 159 rolled-back checks.
- [x] A2 Screens: Project team tab, Owner/Admin-only New project and pipeline, "Project not shared with you" for unshared bookings, manager totals for unseen bookings. Page check tests/browser/nav/register.py (13 at 1280 and 390).
- [x] A3 Follow-up (migration 0101, review finding): hours and expenses already on an unshared project can only be left or reduced, never added to, reworded or submitted. Own CV confirmed to list assigned projects only (employee_cv_source already filtered by can_view_project). Checks extended to 159: CV before/after/removed, stored file read and upload, approver and planner redaction, number register, commercial history.
- [ ] A4 Still open: approver and planner redaction not page-checked; older database check files not re-run against the new rules; managers still read every client record (kept by decision); a person's own bookings still carry the unshared project's internal id.

## Commission workflow PW01–PW12 (brief: 23/12/2026)
- [x] Pricing priority: Stage 0 two hours once, total hours with remaining allowance, simple or detailed split, 55p mileage for new proposals, one schedule and fee summary (database + editor + PDF)
- [x] PW01 eight-stage workflow with gates, mandatory checks, exceptions, hold, history, crib cards on enquiry and project pages
- [x] PW02 Commission settings: rate card, defaults, dropdown lists, contract profiles, guidance versions, agreement review
- [x] PW03 approved onboarding form linked once and used to fill proposal client details
- [x] PW04 service templates for 12 services, combine, add/remove/reorder, conflicting exclusions flagged
- [x] PW05 fee schedule in the real proposal editor, PDF, immutable revisions; ERSF03 stored for ERC with numbering review gate
- [x] PW06 appointment gate reuses signing and purchase order records; documented director exception
- [x] PW07 launch pack versions and acknowledgements for the allocated team
- [x] PW08 programme register fields, movement, float, trend, health; independent programme types
- [x] PW09 integrity checklist and reviewer approval before issue
- [x] PW10 delivery: hours and fee against budget for directors; changes through existing variations
- [x] PW11 close-out, debrief actions, commercial close, read-only archive and benchmark
- [x] PW12 rolled-back database checks (109), rule tests, mocked page checks desktop and phone
- [ ] Open: Dan to confirm ERSF03 clause numbering (no clause 10 in the supplied text) in Settings > Commission settings before any proposal with the agreement can be finalised
- [x] 23/12/2026 follow-up (migrations 0109, 0110): fee schedule is the only route for every new draft, revision and final copy (old tender steps and manual lines retired, earlier drafts converted on opening, issued copies untouched); Schedule 1 dates; editable VAT rate; proposal, approval and issue gated by stage and hold in the database; review fixes (programme review bypass, pre-project information, exceptions never skip mandatory checks, closing note director-only); programme document version pickers; delivery changes; Commission benchmark page; master service template editor; debrief action tick fixed
- [x] Checks 23/12/2026: pricing 51, workflow 93, proposals 59 (rewritten), registers 23 (rewritten, isolated), signing 21, placeholder 7, all rolled back; 928 rule tests; page checks desktop and phone: commission/delivery.py 10, commission/workflow.py 6, crm/enquiry.py 7, nav/register.py 14
- [x] 23/12/2026 (migration 0111): database checks pinned to exact made-up records and businesses with an id collision stop and tests/db/check_scoped.py; the three removal-refused proposal checks restored; Commission settings show a numbering check for the agreement text and let a director save a corrected version (new unconfirmed version, earlier versions kept); a draft holding a superseded agreement version cannot be made final
- [ ] Waiting on Dan: prepare and confirm the corrected ERSF03 version in Settings > Commission settings (Compensation 10 to Entire Agreement 17; decide the 11.1, 12.1 and 15.2 references). Version 1 is stored unconfirmed and unchanged
- [ ] Open: Schedule 1 has no tender return date or key review dates of its own (an earlier draft's are carried into Assumptions); VAT default percentage is not a master setting (20% unless typed on the proposal); programme document links accept any stored version on the project, not a file type; the benchmark holds only commissions archived through the workflow; a demo business left by a check on 10/11/2026 (id ending da16) is still in the database; client PO upload and reconciliation reuse the existing signing and appointment screens

## Walkthrough corrections PWR01–11 (23/12/2026)
- [x] Database: authoritative actions on transition, enquiry-linked onboarding and duplicate stop, final-copy pre-check, archive lifecycle/read-only, selected-version client handover (0112–0114); rolled-back checks workflow 121, onboarding 15, pricing 59.
- [x] Screens: inline enquiry, connected signing/onboarding, agreement blocked before final generation, workflow summary, launch/appointment prefill, programme new revision and review blocker, handover and feedback.
- [x] Isolated connected desktop/phone journey: 26 checks each, 55 grouped action batches vs 78; focused repeatable PWR checks 8 each; register/enquiry/workflow/agreement/delivery regressions 14/7/6/5/10 each; 945 rule tests. Review finding fixed (legacy status-only archive restore), final-copy direct preflight/cleanup tests added, evidence and limitations in docs/pwr-walkthrough.md.
- [ ] Waiting on Dan: corrected ERSF03 review before any real final copy; no publication or live-service rollout performed.

## Invitations, access and clean workspace (brief: 23/12/2026)
- [x] Invitations (migration 0115): invite as Employee, Resource Manager or Owner/Admin, link to a People profile, pending until first sign-in, send again, withdraw, password reset email for own members; Users and People screens; rules in members.server.ts.
- [x] Checks, made-up people only, no email sent: database 49 rolled back (roles, other business, pending and withdrawn invitations, signed-out visitor, pay rates and private details), rule tests 11, page journey 8 at 1280 and 390, regression sweep 12 at 1280 and 390, independent review clean.
- [ ] Waiting on Dan: the live workspace holds a second active person and one approved timesheet added on 23/12/2026 (not owner-only); the five project number register entries remain only in the pre-launch archive (the next number 562 and reserved range to 561 were carried). Decide whether to keep, and approve the copy plan in docs/invitations-access-report.md before anything is changed.
- [ ] Open: no real invitation or reset email has been sent as a test; older page checks (planner, diary, people, fees, finance, invoices, signing, onboarding tracker) still use a real sign-in and were not run; no admin "force sign-out"; a withdrawn invitation leaves the unused sign-in in place with no access.

## Programme integrity checker (26/12/2026)
- [x] Native engine, XER/JSON import, session assessment UI, project entry points, comparison, contract review and safe exports
- [x] Synthetic desktop/phone checks (24 each), original 16 engine regressions, 1,001 rule tests and existing People/core regressions; clean build; docs/programme-integrity/verification.md
- [x] Own Programme Integrity menu item (desktop and phone) at its own address; branded downloadable PDF report from the on-screen result, session-local; 33 synthetic checks at 1280 and 390
- [ ] Immutable history design/source only — waits for Dan’s approval to apply; binary formats and scheduler evidence remain unavailable

## People login access (23/12/2026, Development & Testing draft)
- [x] Invite to OS on People, the profile and Add person (Save and invite / Save profile only); statuses; explicit link of an existing login with no role change; refusals and retries; Owner/Admin only on the server
- [x] Checks: 18 rule tests (963 in all), page check people/invite.py 9 of 9 at 1280 and 390, typecheck clean
- [x] Refresh reconciliation: preserved main's invitation dry-run/atomic save, exact saved profile IDs, resend/withdraw/reset actions and mobile header wrapping alongside the draft's explicit Invite to OS controls.
- [x] Reconciliation checks: 1017 rule tests, independent review clean; isolated Settings recovery checks 6/6 at desktop and phone; repeated status labels combined so People shows one status with the existing recovery links.
- [ ] Open: the real email and login service was not exercised; older unrelated page checks not re-run in this draft.

## River AI assistant — Phase 1, read-only (26/12/2026)
- [x] Own River menu item and chat page; project selector limited to authorised projects; session-only conversation; Ask River from a completed programme integrity check with explicit confirmation
- [x] Server-side access checks, allowlisted reads, bounded request, replaceable provider, stand-in model in tests; docs/river/README.md
- [ ] Waiting on Dan: approve turning on the built-in AI for River (uses workspace AI credits), then one supervised real question; no real model call has been made
- [ ] Later phases, not built: per-business River switch, usage allowances, permission tiers and approved actions

## Release verification (26/12/2026, requested 19:18)
- [x] Programme Integrity: fictional good/bad P6 XER pair (7 rule tests), multi-project, missing data date, unusable files, PDF inspection, clearer unsupported-format wording; release.py 7 checks at 1280 and 390
- [x] Build clean, 1,073 rule tests; River 25, Integrity 33, release 7, People invite 9, Settings invitations 7, core 12 at both widths; River provider left off
- [x] people/add_and_invite.py (8) and people/detail_sign_in.py (6) rewritten for the current People controls; pass at 1280 and 390
- [x] Programme Integrity result kept in tab memory across Ask River and back, access rechecked, return link in River; return_journey.py 7 at both widths; 1,079 rule tests

## OS usability, 26/12/2026
- [x] Rename the primary creation button to New Projects, keeping the enquiry and numbering workflow
- [x] Title Case headings, menus, tabs, buttons, field labels and standalone shortcuts; preserve prose, data and acronyms
- [x] Name and test the existing rule that hides switched-off project features from menus, tabs and dashboard cards, keeping Setup switches
- [x] 25-day calendar-year standard allowance as an explicit pre-fill for a new period, day figures alongside hours, existing entitlements untouched
- [ ] Waiting on Dan's approval and leave policy: half-day storage and partial availability, configurable business default; proposal in docs/leave/half-days-proposal.md, not applied
- [x] Mocked desktop/phone checks recorded in docs/usability-verification.md; 1,095 rule tests, build/typecheck clean
