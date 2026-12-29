# P1.04A – Xero Profit & Loss (read-only) and River's Reading

Built 29/12/2026 in the preview only. Nothing was published, no real Xero request was made, no secret, grant,
acceptance or live record was changed, and the existing invoice/payment connection code paths are untouched apart
from the gate functions moving, unchanged, to `src/lib/xero-gates.server.ts` so both screens run the same checks.

## What exists

- **Finance > Profit & Loss (Xero)** (`?view=pnl`), linked from the director view's "Projects, WIP and margin" card
  and with its own lightbulb card. Verified owner only, in the page, on the server and in the database.
- **One GET per period** to `https://api.xero.com/api.xro/2.0/Reports/ProfitAndLoss` with `fromDate`, `toDate`,
  `standardLayout=true`, `paymentsOnly=false` (accrual). Manual refresh only; the chosen period and, when ticked, the
  comparison period (two counted requests). Dates are worked out on the server from the choice.
- **Periods**: a month (current month = month to date, labelled part month, compared with the same days of the
  month before), financial year to date (ERC year ends 31 January; compared with the same dates last year), or a date
  range of up to 365 days ending no later than today (compared with the same number of days immediately before).
- **Figures** (all Xero's): net profit or loss, operating revenue, gross profit, expenses and overheads by account,
  net margin = net profit ÷ operating revenue (income section, excluding other income; not shown when revenue is
  nought, negative or missing). Change against the prior period in £ and margin points, ranked favourable and adverse
  movements, each opening the report line behind it.
- **Check against Xero's net profit**: account lines are added and deducted by Xero's own section headings and compared
  with Xero's Net Profit line. Section totals and profit lines are never added again. Flags: missing amount, section
  that cannot be placed, section total mismatch, no net line, several net lines, duplicate account, unreconciled
  difference (more than 2p), rounding (2p or less), empty report. Missing is never shown as nought.
- **Tax** appears only if Xero's report has a tax line. Nothing is estimated from rates or bank entries.
- **Nothing from the OS** (payroll, rates, timesheets, WIP, expenses, invoices) is added to or taken from these figures.
- **River's Reading**: fixed sentences chosen by rules in `domain/xero-pnl.ts` (`pnlReading`). No AI provider, no
  River chat, no River log; River's AI code is unchanged and still cannot name Xero sources.
- **Not stored**: the report is held in the open page's memory only (not the query cache, browser storage, database
  or logs) and cleared when the business changes. Audit lines hold step, outcome code and request count only.
- **Extension point** for the next phase: `PnlOperatingSignals` in `domain/xero-pnl.ts` and the `operatingSignals`
  prop on `ProfitAndLoss`; signals sit beside Xero's figures and are never blended with them.

## The extra permission and how it is added

- Scope: `accounting.reports.profitandloss.read` only, added to the three existing read-only scopes. The ordinary
  sign-in still asks for exactly the original three (pinned by test).
- Opt-in: **Add Profit & Loss Permission** on the screen sends the owner to Xero with the four scopes. Xero's scopes
  guide states that scopes are additive when a user is sent through the flow again.
- The returned sign-in replaces the stored one only if: all four scopes were granted, it is the same Xero user as the
  stored connection, and the verified organisation was ticked in that sign-in on the same connection id.
- Decline, cancel, wrong organisation, different Xero user, missing scope, failed exchange or any error: the new
  sign-in is dropped; stored tokens, connection status, the invoice/payment copy, the cash forecast and last-error
  fields are untouched; nothing is revoked; only an organisation first linked in that very sign-in is unlinked again.
- States for this flow carry the prefix `pnl.`; the ordinary callback refuses them and the Profit & Loss callback
  refuses any other.
- Xero cannot remove one scope: withdrawing means disconnecting in Settings > Xero and connecting again.

## Controls (all must hold before a token is touched)

1. `XERO_RELEASE` open for this address (existing rule). 2. Verified person/business/organisation server settings
(existing). 3. Database: `finance_admin` + `xero_named_reader` (existing). 4. Ordinary notice accepted (existing).
5. `XERO_PNL_RELEASE` set (same two values as `XERO_RELEASE`; never open where the ordinary switch is closed).
6. Profit & Loss notice published and accepted by the verified owner. 7. Connection is `connected`, for the verified
organisation, with the scope recorded. Every call goes through `metered()` against the existing daily budget.

Database (migration `0139_xero_pnl_controls.sql`, additive; rollback `docs/xero/rollback/xero_pnl_controls_rollback.sql`):
`xero_pnl_policy_versions` (empty), `xero_pnl_assents`, `xero_pnl_audit_events`, `xero_pnl_gate()`,
`record_xero_pnl_assent()`, `xero_pnl_audit_write()`. Owner-only reads; the server role can only read the tables;
acceptance is `auth.uid()` only; acceptances and audit lines are append-only.

## Current state (nothing is live)

- Notice `pnl-2026-12-29` in `src/lib/xero/pnl.ts`: **awaiting Dan's review**, not published, no version row, so
  nobody can accept and nothing can be read. `XERO_PNL_RELEASE` is not set.

## Owner set-up for commissioning (P1.07) – each step needs Dan's own instruction

1. In the Xero developer portal, confirm the app has been assigned `accounting.reports.profitandloss.read` (granular
   scopes) and that the exact scope name is as Xero lists it for this app. If the name differs, it is one constant
   (`XERO_PNL_SCOPE`) and one sentence in the notice (new version).
2. Review the Profit & Loss notice. On instruction to publish: set its status to `published`, and add one row for
   the ERC business to `xero_pnl_policy_versions` with the version and the fingerprint (`xeroPolicySha256(XERO_PNL_POLICY)`).
3. Complete the ordinary connection's own outstanding steps (release, hosting evidence, connect) if not already done.
4. Add the server setting `XERO_PNL_RELEASE` (preview test value or `approved`).
5. In the preview as Dan: Finance > Profit & Loss > accept the notice > Add Profit & Loss Permission > approve at
   Xero ticking only ERC's organisation > Refresh From Xero. Compare one closed month with Xero's own report.
6. UAT items to confirm with real Xero: the connection's auth-event id updates on re-consent (otherwise the upgrade
   is refused safely as "wrong organisation"); section headings in ERC's standard layout are all placed; whether Xero
   answers a missing scope with 401 or 403 (both are handled as a refusal without marking the connection).

## Evidence (made-up data only)

- Private database `tests/db/local/xero_pnl.py`: 84 passed, 0 failed (additive, owner-only, cross-notice isolation,
  append-only, rollback).
- `src/lib/domain/xero-pnl.test.ts`: 29 passed (amounts, signs, reconciliation, flags, comparison bridge, periods, reading).
- `src/lib/xero-pnl.server.test.ts`: 25 passed (scope isolation, switches, identity, decline/wrong organisation/other
  user/failed exchange keep the prior sign-in and copy, metering, audit, nothing stored).
- Existing Xero suites (`src/lib/xero`, `xero.server`, pilot): pass; three source-reading tests now read the gates
  from their new file with the same assertions. Full unit suite: 1,719 passed.
- Browser `tests/browser/xero/pnl.py`: 11 checks at 1280 and 11 at 390 (owner-only, awaiting-notice lock, manual
  refresh, figures, River's Reading, drill to evidence, refusal). `tests/browser/xero/reconciliation.py`: 17 at 1280.

## Limitations

- No real Xero reply has been parsed; fixtures follow Xero's documented report shape.
- Sections Xero titles in an unrecognised way are listed but excluded from the check (flagged), never guessed.
- "Expenses And Overheads" includes any "Less …" section Xero prints (for example a tax section).
- No stored history or trend; each visit starts empty by design. No export or PDF.
- Employee cost, project controls and the operating comparison are the next turn.
- `tests/browser/finance/director.py` needs a signed-in sandbox session and was not run successfully this turn.
