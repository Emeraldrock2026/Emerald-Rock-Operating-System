<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project rules
- Business rules (capacity, totals, module dependencies, permission matrix, project references) live as pure functions in `src/lib/domain/` with tests beside them; UI and server code call these rather than re-implementing them, so the rules are tested once.
- Allocation and capacity dates are date-only `YYYY-MM-DD` strings, never Date objects, so timezone conversion cannot shift work to another day.
- Tenant isolation is enforced in the database (tenant_id on every tenant row, composite tenant foreign keys, membership- and module-checked policies); `src/lib/domain/permissions.ts` only mirrors it for the UI.
- Architecture and the permission matrix are documented in `docs/architecture.md`; keep it in step with schema changes.
- Database access rules are verified by `tests/db/access_acceptance.sql` (one rolled-back transaction); extend and re-run it whenever policies, guards or tables change.
- Business-scoped pages live under `src/routes/_authenticated/t.$tenantId.*` and their query keys start with `["tenant", tenantId, …]`, so switching business can drop other tenants' cache and direct links always name the business.
- Navigation comes from `mainNav`/`settingsNav` in domain/navigation.ts (via `can()`); add an item only when its page exists, its module is on and the role permits it. AppShell draws one rail (fixed right on desktop, right drawer on phones) and the masthead; a page's masthead title and drawing come from `mastheadFor` in masthead.tsx, so pages never draw their own banner.
- Every module page wraps its content in `RequireModule` (src/components/app/require-module.tsx) and is listed in navigation only when its module is on, so direct links to switched-off modules show a clear message while the database still refuses the data.
- AI rebalancing suggestions are re-checked by validateProposals in src/lib/domain/rebalance.ts before display; never show or save raw model output, since it can break capacity rules.
- Business branding is applied as CSS variables on <html> by AppShell (brandStyle in src/lib/branding.ts, .brand-scope in styles.css) and only overrides primary/ring/navigation tokens, so status colours never follow branding and portals match.
- Light/dark: personal choice in user_preferences, business default on tenants; localStorage mirrors both for the no-flash head script in __root.tsx (src/lib/appearance.ts).
- Project-level modules live in the same `modules` catalogue (kind='project'); a project module is usable only when on for the business (platform admin) AND chosen for the project (`project_module_active()`), so one switch path enforces both. Project access goes through `can_view_project` / `can_contribute_project` / `can_manage_project` helpers.
- Register-style items in every project module share `project_records` (auto references PROJECT-MOD-0001, links, comments, audit); add module-specific columns via `fields` or a side table rather than a new parallel record system.
- Project files are stored once in the private project-files bucket and registered only via record_project_file_version(); storage policies parse the path, so access follows project roles and module switches without copying files.
- Database permission helpers must return true/false, never null (wrap in coalesce), because plpgsql 'if not helper()' silently passes on null.
- AI comparison findings are saved only by the server via save_drawing_comparison() (service role) after can_compare_drawing() passes as the user, so users cannot insert fabricated findings directly.
- Issued reports are built in the browser (src/lib/report-pdf.ts) only from a frozen snapshot, stored as a project file version and registered via issue_project_report(), which checks project admin, module, stale version and duplicate content hash; report_issues has no write policies, so issued copies never change.
- Register status rules for every register-style project module are enforced by guard_register_record() and mirrored in REGISTERS in src/lib/domain/registers.ts (add a module to both); record reference codes come from record_reference_code() so modules with similar names never share a code.
- Project dashboard figures come from src/lib/domain/dashboard.ts (periodRange, moduleKpis, consolidatedActions) and only count modules active for the project; reads rely on project_records RLS, so no extra permission logic lives in the UI.
- Milestone baselines change only through set_milestone_baseline(); milestone_baselines is append-only; variance/stale rules live in domain/milestones.ts. Milestones follow the Programmes project module switch.
- Change estimates live in change_estimates (commercial-access policies), never in project_records fields, so project viewers never receive money values; forecast/variance/exposure rules live in src/lib/domain/commercial.ts and missing values display as 'Forecast not entered'/'Not estimated', never zero.
- Budget basis (revenue/expenditure/cost) and original budget sit on project_commercials; budget_adjustments is append-only (guard trigger refuses update/delete) and audited, and current budget = original + adjustments via basisForecast in src/lib/domain/commercial.ts, so every comparison uses the same basis rules.
- Health scoring lives in domain/health.ts; the health function reads as the user, skips inactive modules and restricted commercial inputs, and checks AI citations against that snapshot.
- Dashboard settings: validated in domain/dashboard-settings.ts and a database guard; project overrides win; display mappings never change rules.

- Dashboard and linked lists use readAllPages with unique ordering.
- Client identity, groups, contacts and appointments use tenant-composite links. Verified identity changes require reviewed proposals; appointment identity snapshots never auto-sync. Defaults and appointment terms stay separately commercial-protected, never in profile JSON.
- HR data: only hr_self/hr_admin; never logged.
- Availability: dayBlock (domain/calendar.ts); planners read availability_blocks(), never leave.
- CV: only employee_cv_source() plus unsaved typed text.
- Line managers: only line_manager_of() in decide_*/approval_inbox(); no manager table policies.
- Finance (rates, labour cost, contribution, cash): finance_admin() only (Owner/Admin + Commercial), never has_commercial_access(); rates change only via set_employee_rate()/remove_employee_rate() and never reach audit_log or exports; money rules in domain/finance.ts.
- Finance forecast: approved (before today) vs planned (today on); incomplete totals withheld in domain/finance-forecast.ts; hiring scenario never saved.
- Invoice drafts: created/changed only via create_invoice_draft()/set_invoice_draft_status(); one live draft per timesheet line (partial unique index); lines are a frozen copy without private notes, pay or cost; never sent, posted or paid.
- Xero export: manual CSV only via record_invoice_export() on reviewed drafts; template headings kept exactly, tax type typed never derived, risky text refused not altered.
- Cash flow: issued invoices, receipts, balances and outflows are typed, changed only via finance_admin functions; amounts and receipts are never edited, only cancelled/reversed with a reason; weekly bucketing lives in domain/cash-flow.ts.
- Xero: per-business read-only OAuth, never the workspace connector (xero.functions.ts; finance_admin checked first). Tokens/states service-role only, sealed (XERO_TOKEN_KEY); copies switch via xero_activate_run().
- Xero in cash: only xero_cash_selections count; never both sides; payments never become receipts.
- Business development: bd_access() gate; tables read-only, writes via functions; Won only via confirm_opportunity_appointment(). Proposals: save_proposal_draft()/finalise_proposal() only (no numbers issued; PDF from the frozen snapshot); pence in domain/proposals.ts. Templates: content.tender via tenant_proposal_templates; stages are the only fee lines.
- Workload forecast: workload_forecast() totals only; spread in domain/workload-forecast.ts.
- Numbering: project_numbering_settings row = project_numbers register (function-only; numbering_issue() once confirmed); else the counter. Old refs: project_reference_aliases.
- Signing: proposal_signings is function-only; DocuSign is server-only and demo=true, which the appointment gate never accepts. Companies House is optional and token-gated.
