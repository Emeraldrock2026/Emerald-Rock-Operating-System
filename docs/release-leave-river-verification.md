# Leave And Owner-Only River — Verification

Continued existing main from `6081068`; preserved People, project/register workflows, deterministic Integrity checker and PDF, and River return state. No shared schema or data changes, AI call, purchase, notification, invitation/email sending, external worker deployment or publication. Synthetic test actions were intercepted before first navigation; private SQL ran only in a local PostgreSQL Unix-socket instance.

## Results

- Full rule suite: **1,131 passed, 102 files** (`bunx vitest run --maxWorkers=2`).
- Latest platform typecheck: **build OK**; production `bun run build`: **passed**.
- Private leave SQL/RLS/locking tests: **145 passed, 0 failed**. Legacy full-day records, half slots, balance, approved vs pending, sickness isolation, holiday substitutes, boundaries/leap/timezone, planner capacity, draft actuals, three concurrent request pairs and rollback exercised.
- Private River SQL/RLS tests: **94 passed, 0 failed**, including rollback. No owner inferred, owner vs all staff roles, inactive membership, cross-tenant, scope validation, direct-table denial, protected identity, revoke, emergency off, blank/unverified monetary controls and minimised audit.
- Private legacy SQL with appropriate synthetic calendar coverage: **My Space 167/167, line managers 150/150, sickness 107/107**, both before and after proposals. No old source changed to pass these: the local harness supplies the new required dated holiday coverage inside synthetic transactions.
- Strict mocked browsers at **both 1280×1800 and 390px**: **148 checks per width, 296 total**:
  - People invite 9, Save And Invite 8, detail sign-in 6, invitations/resend/withdraw/reset 7, leave allowance 5.
  - Integrity full checker/branded PDF 33, good/bad XER/JSON release 7.
  - River permissions/provider mocks 25, Integrity round trip/privacy 7.
  - Register 14, core regressions 12, new policy/half-day/owner Control Centre 15.
- An independent review found a refused project cleared the whole River session. Fixed to clear on `no_access` only; project-unavailable retains the handoff. Added integrity-only scoped project-binding and generation-time revocation tests. No outstanding high finding from that review.

## Test Repairs And Limits

The original River return sign-out test always supplied a synthetic signed-in session after logout and expected a phone drawer that was no longer present. It now performs a mocked logout and explicit mocked sign-in in the same document; both widths pass without relaxing privacy assertions.

Some **older broad SQL acceptance files are not green even on the unchanged schema**: `access_acceptance.sql` stops on obsolete resource-manager/commercial expectation and an array-concatenation error; `working_calendar_acceptance.sql` includes resource-manager allocation writes now denied by current project access; `member_invitations_acceptance.sql` attempts a table read while an anonymous role is still set. They were not rewritten or treated as passed. `access_acceptance.sql` was extended with two new conditional fail-closed capability checks, but its earlier legacy failure prevents reaching them. Dedicated new SQL/RLS tests and current strict People/register browsers cover the new permissions. These are reported as legacy verification limits, not hidden failures.

PostgreSQL 17 replay used minimal local auth/storage stand-ins, not hosted sign-in or the real managed backend. Target functions' fingerprints were compared by read-only queries and matched the old local replay; forward migration refuses changes to those prerequisites. No shared function was altered. Real-world contract variations, actual user identity establishment and live provider usage/credit ceiling enforcement are not verified. UI revalidates River every five seconds/focus; server revocation is immediate per request, not instant push removal from an already-rendered screen.

Official holiday calendar source: https://www.gov.uk/bank-holidays.json, checked 26/12/2026, England/Wales 2021–2029. 2026–2029 public dates are a test fixture only. New-schema requests fail closed when imported coverage is absent/wrong region/outside known years. Existing leave is never silently repriced. Part-year and carry-over rules remain unspecified; explicit contract amounts remain authoritative.

## Changed Areas And Safe Activation

- Leave: `src/lib/domain/leave-days.ts`, `leave-policy.test.ts`, `calendar.ts`, `my-space.ts`, `planner-view.ts`, `absence.ts`, `approvals.ts`, associated tests; `src/lib/leave-data.ts`; leave screen, policy settings card, Planner/Diary/My Team markers and reduced capacity.
- River: `src/lib/domain/river/{access,controls}.ts`, server/read functions, capability reads, owner Control Centre and authenticated control functions, dedicated route, main menu/account links, Integrity Ask River and session revalidation; offline tests.
- Unapplied SQL/rollback: `docs/leave/proposed/` and `docs/river/proposed/`. **Outside migration history, never auto-applied.**
- Private test harness/tests: `tests/db/local/{pg,leave_half_days,river_owner,regressions}.py`, synthetic hosted-schema shim; strict browsers under `tests/browser/release-controls/` and current regression journeys.
- Deployment/prerequisites/rollback/limitations: `docs/leave/half-days-migration.md`, `docs/river/activation.md`, updated architecture and this report.

Pending separate approvals: apply leave schema; apply River control schema; establish Dan's protected authenticated tenant-owner UUID; import official calendar/configure live policies or grants. **AI is a later gate**: genuine usage and credit-ceiling controls must first be implemented and verified, then separately authorised. No budget amount is assumed, provider stays `none`, `callControls()` stays unverified and refuses generation. Publication is also separate.

## Activation, 27/12/2026 (After Dan's Approval)

Target confirmed before any change: Lovable Cloud instance bound to this project, business **Emerald Rock Consultancy** (active, created 23/12/2026). Read-only preflight: migration history consistent at 116 entries; none of the new tables, columns or functions existed; all eight prerequisite fingerprints matched; no bank holidays or calendar settings anywhere; two leave periods (200 h each) and one pending request, all untouched afterwards.

- `0116_leave_policy_half_days` and `0117_river_owner_controls`: applied through the migration tool, each in one transaction, byte-identical to the reviewed files. History now 118 entries. Five new tables, all with row-level security, one read policy each, no write access for signed-in or signed-out roles, no access at all for signed-out visitors (confirmed through the public API: nine refusals, and an attempt to clear the owner changed nothing).
- Set-up for Emerald Rock Consultancy only: 32 GOV.UK England and Wales bank holidays 2026–2029, coverage dates, 25-day January policy, verified owner. Three audit entries. No grants, settings, allowances, leave periods, requests, emails or test records were created.
- **Not done on the shared database:** any check as a signed-in person. Dan should confirm in the preview: Settings → Working Calendar lists the holidays; My Space → Leave offers Part Of Day; River and Control Centre open for him and not for the other member.
- River spending: adapter records token counts; server reserves before calling and refuses without a reservation; ledger SQL proposed, not applied. Provider `none`; no model call, purchase, top-up or limit change was made.
- Results: rule suite **1,136 passed, 102 files**; private database checks leave **145/145**, River owner **94/94**, River ledger **52/52**, legacy line managers **150/150** and sickness **107/107** on old and new schema.
- Rollback: the two files under `docs/*/rollback/` (private-tested, not run). The leave rollback refuses while a half-day request is pending or approved and would remove the saved policy; the River rollback removes the owner record and controls. Imported holidays would be removed through Settings → Working Calendar or a separately approved change. A full database restore is the daily backup (More → Database → Manage → Backups) — its latest timestamp was not visible to the agent, and a restore would also discard everything saved after it.
- **Not published.** The published site still runs the previous release against the new database; the old leave request call keeps working (the two new parts default to full days).

- Mocked browser checks re-run at 1280 and 390: leave policy/half days/Control Centre 15, River permissions 25, Integrity round trip 7 per width — **94 passed**. An independent review of the spending enforcement found one high issue (a granted person could read whole-business usage totals through the proposed controls function); fixed in the proposed SQL and covered by a new check.
