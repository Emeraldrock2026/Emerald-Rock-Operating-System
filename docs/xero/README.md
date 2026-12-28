# Xero Connection: Compliance Remediation (27/12/2026)

> **Restricted pilot (27/12/2026):** a separate, Dan-only, preview-only, nothing-stored pilot path is built and switched off; see [pilot.md](pilot.md). It does not change or open the connection described below. Its own notice and terms (published for ERC only on 27/12/2026, not yet accepted, sign-in still locked), a working legitimate interests assessment and exact activation steps are in [pilot-activation.md](pilot-activation.md); the notice and terms below are the ordinary connection's and are unchanged.

Status: **code in preview; database controls applied to the shared database on 27/12/2026 as migration
`0118_xero_compliance_controls` with Dan's approval (see "Applied" below).** No call was made to Xero, no release
setting was added, nothing was published, and no client or financial data was read. The connection remains switched
off for everyone. This document does not claim compliance or Xero's approval.

> **Full integration (27/12/2026, later):** the ordinary flow is now the complete ongoing read-only integration, tied to the verified ERC business, owner and organisation, with its own notice; see [full-integration.md](full-integration.md). Notice version `2026-12-27-3` was published on Dan's instruction on 28/12/2026 and is accepted by nobody; the connection is still switched off and not connected, and the app has not been deployed.

Related: `hosting-evidence.md`, `drafts/full-integration-notice-and-terms.md` (replaces the superseded `drafts/superseded/privacy-notice-and-terms-2026-12-27.md`), `drafts/incident-procedure.md`,
`erc-read-only-pilot-preflight.md` (current preflight; Dan reports the provider enquiries sent, replies pending),
`drizzle/migrations/0118_xero_compliance_controls.sql`, `rollback/xero_compliance_controls_rollback.sql`.

> **Access update, 27/12/2026 (migrations 0126 and 0127).** Where this document says "Owner/Admin with Commercial on" for reading Xero records, managing chosen balances or disconnecting, the rule is now narrower: the **verified owner of the business only** (who must also be an active Owner/Admin with Commercial on). See [full-integration.md](full-integration.md) section 5.

## What Changed In Code

| Area | Change |
|---|---|
| Release gate | Server setting `XERO_RELEASE`. Absent, blank or anything else = off. `preview-uat` opens only the one preview address registered as the Xero callback; `approved` opens every address. Checked first in the four server functions and again on the first line of each server step, before the database or Xero is touched. Disconnect never asks. |
| Acceptance | Each gated function then requires an active Owner/Admin with Commercial on, and that person's acceptance of the current published notice for that business (database function `xero_gate`). The notice is a draft, so the server refuses to record acceptance at all. |
| Request limits | Every call to Xero is reserved in the database before it is sent: budget 800 in 24 hours (never above 1,000), one refresh at a time (3-minute lease), 5-minute cooldown after success, 1 minute after failure, at most 50 calls per refresh, 250 ms between calls. A "too many requests" answer stops the step and nothing more is sent until Xero's Retry-After has passed (15 minutes if none given; 1 minute to 1 day). |
| Audit | One line per step: business, person, step, outcome code, call count. No free-text column. Append-only. |
| Disconnect | Always available. Removing the connection and revoking the token at Xero are tried independently, so revocation is still attempted when no access token can be obtained. Tokens Xero issues during a sign-in that cannot be recorded are handed back. |
| Callback | The one-time code and state are removed from the address and history as the page starts, before any result is shown; the page sends no referrer. |
| AI | River's server code can read only from a short list of named tables and functions; Xero, cash, invoice and finance sources are refused by name. River's instructions and its "never given" list name Xero. |
| Choosing an organisation | Stops at the first organisation Xero does not unlink (including a rate limit or this app's own limits): the sign-in stays pending and is never recorded as connected with another organisation still authorised. |
| Old schema | With the controls absent (as before 0118, or after a rollback), every gated step returns "controls missing" and nothing is sent; disconnect behaves exactly as before. |
| Scopes | Unchanged: `offline_access accounting.invoices.read accounting.payments.read` (confirmed on Xero's scopes page, read 27/12/2026). No write call exists in the app. |

## Applied: Database Change (Approved By Dan, 27/12/2026)

Applied byte for byte through the migration tool as `drizzle/migrations/0118_xero_compliance_controls.sql`
(SHA-256 `520dc593df4f5749db82ede8930eeb7e3b4a5b61257df533573fccff9c9053eb`, identical to the file reviewed at `e3f7e87`).

Evidence read from the shared database, structure and counts only:

| Check | Before | After |
|---|---|---|
| Migration history | 118, consistent | 119, consistent |
| Tables / functions / policies / triggers in `public` | 154 / 452 / 224 / 263 | 159 / 461 / 228 / 267 (+5 / +9 / +4 / +4, exactly the file) |
| Fingerprints of every pre-existing function body, column, policy, table grant, function grant, trigger and row-security flag | recorded | identical |
| Rows in the nine existing Xero tables | 0 in each | 0 in each |
| Rows in the five new tables | - | 0 in each (no policy version, so nobody can accept) |
| General audit log rows / businesses | 3,081 / 8 | 3,081 / 8 |
| New tables | - | row security on all five; signed-in people read only (four tables, Owner/Admin with Commercial on, own business); policy versions server-only; none in a live-update publication |
| New functions | - | signed-in people may run only `xero_gate` and `record_xero_assent`; the other seven are server-only |
| Signed-out requests | - | all five tables and `xero_gate` refused (401, permission denied) |
| `XERO_RELEASE` | unset | unset |

No sample row was written to the shared database and no deleting function was run there. Functional behaviour is
proved on the private local database only. The platform's advisor notes one missing index
(`xero_assents.policy_version`); it is outside the approved scope and was not added.

- **Adds** five tables (`xero_policy_versions`, `xero_assents`, `xero_audit_events`, `xero_limits`, `xero_request_usage`) and nine functions. All new tables have row security; only Owner/Admins with Commercial on can read acceptances, audit lines and usage for their own business; nobody signed in can write to any of them directly.
- **Changes nothing existing**: no existing table, row, function, policy or grant is altered, and applying it deletes nothing.
- **Effect on applying**: none visible. The gate stays off, no policy version exists, so every Xero step is still refused.
- **The one deleting function**, `xero_disconnect_purge`, runs only when an Owner/Admin disconnects. See below.
- **Prerequisites**: migrations 0059, 0061, 0062, 0075, 0076 (pre-application history was 118 of 118; post-application history is 119).
- **Rollback**: `rollback/xero_compliance_controls_rollback.sql` drops the nine functions and five tables, losing recorded acceptances, audit lines and counters (export first if needed). The app then refuses every gated step again.
- **Tests**: `tests/db/local/xero_controls.py`, 124 checks on a private local database against the applied migration file, including apply, rollback and re-apply.

## Approved: Disconnect Deletion Rule (Dan, 27/12/2026)

Dan approved this rule and acknowledged that purging the imported copies is irreversible; original data in Xero is never touched. It is now what disconnect does (`xero_disconnect_purge`):

- **Purged for that business:** the copy of Xero invoices and payments, Xero balances chosen for the cash forecast (including ones already removed from it), Xero contact links, tokens, pending sign-ins, the connection record; Xero identifiers on any export record are blanked.
- **Kept:** every invoice, receipt, draft, cash balance and outflow recorded in the OS; the audit trail; acceptances; the request counters (so reconnecting cannot reset the daily budget).
- **Effect on the cash forecast:** none on the totals. Today, after a disconnect, chosen Xero balances already stop counting and are listed as "disconnected"; with the purge they no longer appear at all. The test compares the forecast before and after: the Xero item goes and every OS-recorded figure is identical.
- **Not reversible:** the purged copy cannot be restored except by reconnecting and refreshing; the choice of which balances to follow would need to be made again.
- **Live impact now:** nil. The live tables it touches are all empty.

## Other Approvals Needed Before Any Real Connection

1. ~~The two approvals above (database change; deletion rule).~~ Given and applied 27/12/2026.
2. The privacy notice and terms: Dan's review, the unresolved items, legal review, then publishing a version.
3. The incident procedure: contact dan@emeraldrockgroup.com and nominated deputy Megan Thorpe are confirmed; escalation/coverage readiness, case-specific roles/risk assessment and qualified adoption remain. ICO reporting requirements are now sourced, not a pending factual lookup.
4. Hosting: written answers to the provider questions in `hosting-evidence.md`, and Xero's view on the shared-host condition.
5. Adding `XERO_RELEASE` (a separate, explicit step; `preview-uat` first).
6. Publication (the published site receives secret changes only at a publish).

## Test Plan Without Risk To The Production Organisation

The single-organisation plan allows one connection, so the production organisation must not be the first thing connected.

1. **Now, no Xero at all (done):** unit tests with a scripted stand-in for Xero, database checks on a private database, browser checks with stand-in server answers.
2. **Ask Xero first:** whether the Demo Company (or a trial organisation) may be connected under this app, and whether connecting it uses the plan's one connection. Do not assume.
3. **If Xero confirms, supervised preview test:** the database change is applied; publish a policy version (approved), set `XERO_RELEASE=preview-uat`, connect the Demo Company only, from the preview address in its own browser tab. Check: consent screen shows only the three read-only permissions; organisation choice; one refresh; audit lines; request counter; cooldown; disconnect confirmed by Xero and "Connected apps" in Xero empty afterwards; purge left nothing.
4. **Remove `XERO_RELEASE`** after the test. Review results before any decision about the real organisation.
5. **If Xero does not allow a test organisation:** stop; the remaining option is a second developer app for testing, which also needs Xero's agreement.

## Verified, And Not

Verified with made-up data only: see the results in the commit message and the final report. **Not performed:** any call to
Xero, any real sign-in, the signed-in preview, the published site, any functional (row-writing) test on the shared database, pacing
against real response times, and Xero's or the hosting provider's confirmation of anything.

## Draft Evidence Update (27/12/2026)

Company registry details and ICO/Xero notification requirements now appear in the two drafts and source-of-truth policy text. Status remains draft/unpublished; no assent, policy version or release setting was written. Migration 0118 and the approved disconnect purge are resolved; backup deletion/retention, hosting assurances, escalation/coverage readiness, lawful basis, controller/processor allocation, retention schedule and qualified review remain unresolved. Public evidence is not provider/legal approval.

Ready-to-send, unsent provider and Xero enquiries are in `hosting-evidence.md`; they contain no credentials or client records. Next: Dan supplies the missing operational decisions, obtains the written provider/Xero answers, and commissions qualified review. Only then separately approve policy publication/recording and an isolated synthetic Demo Company UAT. No real organisation connection is authorised.

Verification for this draft-only update: `bun run test --maxWorkers=2 src/lib/xero/release.test.ts src/lib/xero/oauth.test.ts src/lib/xero.server.test.ts` **61 passed, 0 failed** (3 files); policy review text matches canonical sections exactly and its SHA-256 is current. Production `bun run build` passed; platform typecheck/build entry says build OK. A presence-only check confirmed `XERO_RELEASE` unset. No database test/query/write, authenticated browser journey, provider enquiry submission or OAuth/API call was performed in this update. The public document fetches above are evidence reads, not Xero API calls.

## Confirmed Contact And Deputy (27/12/2026)

Dan confirmed dan@emeraldrockgroup.com as the official company contact for privacy, security incidents, support and data-rights enquiries and nominated Megan Thorpe as deputy incident lead when he is unavailable. Canonical policy text, matching review draft and incident procedure record these facts without a private deputy email or any assertion of training/guaranteed availability. Policy remains draft/unpublished; no assent/version/release setting was written. Hosting/legal/retention decisions and incident readiness remain outstanding.

Contact follow-up verification: **62/62** focused policy/OAuth/safeguard tests passed across three files, including exact review-text parity, current fingerprint and no inferred deputy address. Platform typecheck/build OK; production build passed. Presence-only check confirmed `XERO_RELEASE` unset. No live migration, database write, OAuth/API call, external contact or publication occurred; no authenticated browser journey was run.
