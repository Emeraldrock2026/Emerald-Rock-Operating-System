# Xero: Full Ongoing Read-Only Integration (Ordinary Flow)

Prepared 27/12/2026 on Dan's instruction to build the complete integration through the ordinary flow, without
requiring the restricted pilot first.

**State after this build: code in the preview only. Nothing was published, deployed, switched on, signed in to, sent to
Xero, accepted or written to the shared database.** Read-only counts taken on 27/12/2026 at the start of the work:
1 business, 1 active Owner/Admin in it, a verified owner recorded for it, 0 Xero connections, 0 ordinary notice
versions, 0 ordinary acceptances, 0 pilot acceptances, 0 Xero audit lines. This document does not claim compliance,
legal review, verified hosting or Xero's approval.

Related: [README.md](README.md) (controls, 0118), [pilot.md](pilot.md) and [pilot-activation.md](pilot-activation.md)
(the pilot, unchanged and secondary), [hosting-evidence.md](hosting-evidence.md),
[drafts/full-integration-notice-and-terms.md](drafts/full-integration-notice-and-terms.md).

## 1. What The Ordinary Flow Now Does

| Area | Behaviour |
|---|---|
| Settings > Xero | Eight setup steps in order with Done / Next / To Do; connection state (not connected, awaiting confirmation, connected, needs connecting again), last successful refresh, last problem, disconnect; release and safeguards; the notice with its own separate acceptance; the technical setup. The pilot panel is last on the page and appears only at the preview address. |
| Finance > Xero Reconciliation | Connection card with manual refresh, freshness and errors, then five sections: **Summary** (outstanding, overdue, due in 7 and 30 days, ageing, customer concentration, counts against your records), **Invoices** (filters, search, per-customer narrowing, expandable detail with payments and the record held here, selection for the cash forecast), **Customers** (balances, overdue, share), **Receipts** (payments in the copy, part-payments, credits), **Exceptions** (missing on either side, duplicates, unnumbered, total and outstanding discrepancies). The section is in the page address (`?view=xero&tab=…`). |
| Cash forecast | Unchanged rules: only invoices the owner ticks, only the outstanding balance, only from a copy under 24 hours old, stops counting after 7 days, never twice with an invoice recorded by hand (checked on screen and again in the database), credits never become cash, Xero payments never added to the bank balance. |
| Rules | All figures come from `src/lib/domain/xero-receivables.ts` and `xero-sync.ts`; screens only lay them out. |

## 2. Safeguards Kept, And What Was Added

Kept unchanged: release gate off by default, Owner/Admin with Commercial on checked in the database, personal
acceptance of the exact published wording, read-only scopes (`offline_access accounting.invoices.read
accounting.payments.read`), manual refresh only, every request metered before it is sent (800 a day, 50 a refresh,
5-minute wait), copy replaced whole or not at all, AI exclusion, disconnect purge, metadata-only audit.

Added in this build (`src/lib/xero/identity.ts`, enforced in `xero.functions.ts` and again in `xero.server.ts`):

- **Verified identity, fail closed.** Sign-in, the callback, confirming the organisation, refreshing and recording
  acceptance all require the business to be the verified business and the person to be the named owner, and only the
  verified Xero organisation can be confirmed or read. The three identifiers are the existing server-only settings
  (`XERO_PILOT_USER_ID`, `XERO_PILOT_BUSINESS_ID`, `XERO_PILOT_ORGANISATION_ID`), each verified on 27/12/2026. A
  missing, malformed, nil or repeated value closes the flow for everyone. Values are never returned or logged; the
  settings page receives three booleans.
- **Nothing else is shared with the pilot.** The ordinary flow does not read the pilot's switch, notice, acceptances
  or tables, and a pilot acceptance cannot open it. The pilot still refuses while `XERO_RELEASE` is on or an ordinary
  connection exists, so the two can never hold a sign-in together.
- **Unrelated organisations are not disconnected.** An organisation that was already linked to the app before a
  sign-in is never unlinked on the owner's behalf; it is left as it was, counted in the answer and never read. A
  sign-in is revoked at Xero only when Xero's own list shows no other organisation linked, because revocation ends
  every link that Xero user made. When Xero cannot be asked, nothing is revoked blind and the result is reported as
  unconfirmed. A stored connection for any other organisation is refused at refresh and left in place for the owner
  to disconnect.
- **Disconnect** still needs only the Owner/Admin check, so a connection can always be removed.

## 3. The Notice: Exact Differences

Three texts now exist. Only the pilot's is published.

| | Earlier ordinary draft | **Full integration (this build)** | Pilot notice |
|---|---|---|---|
| Version | `2026-12-27` | `2026-12-27-2` | `pilot-2026-12-27` |
| Status | superseded, never published or accepted | **final wording awaiting approval, not in force** | published for ERC only; not accepted |
| Fingerprint | n/a | `419203165b1a3ffc89b1b2c792211c367fd6608acf6c61582b723e343ad871cb` | `524b0e63fbd1d568196f4d391d6dfee7510e401abe74d59dd340c035a2347372` |
| File | `drafts/superseded/…-2026-12-27.md` | `drafts/full-integration-notice-and-terms.md` | `drafts/pilot-notice-and-terms.md` |
| Store | none | `xero_policy_versions` / `xero_assents` | `xero_pilot_policy_versions` / `xero_pilot_assents` |

Full integration compared with the earlier ordinary draft:

1. **Placeholders removed.** The draft had seven bracketed items (lawful basis, roles, provider access, hosting,
   recipients, retention, incident review). Each is now a plain statement of what is known, what is not known, or
   what has not been decided.
2. **Lawful basis stated as ERC's own decision**: legitimate interests for internal reconciliation, confirmed by Dan
   on 27/12/2026, with an explicit statement that this is not legal advice and records no independent legal review.
3. **Rights added**: access, correction, erasure, restriction, objection at any time, one-month response, the ICO's
   name, address and helpline. The draft had only a contact address.
4. **Who can use it** changed from "any Owner/Admin with Commercial on" to the one named owner, verified business and
   verified organisation, with the honest note on what a second Owner/Admin could still read.
5. **What is stored** is now itemised: the copy, connection record, encrypted tokens, sign-in state, chosen balances,
   audit line contents, counters, acceptance, and the fact that build tooling has platform access.
6. **Retention is stated as criteria, not a period**: replaced on refresh, kept until refresh or disconnect, not
   deleted by age, what disconnect removes and keeps, 72-hour counters, backups unverified. It says plainly that no
   fixed period has been set.
7. **Hosting**: the known facts from 27/12/2026 and a list of what is not known, including encryption at rest.
8. **Purpose** widened to match the new screens (ageing, customer balances, exceptions) while staying "internal
   reconciliation".
9. **Removed**: references to approvals of migration 0118 as if they were notice content.

Full integration compared with the pilot notice: the pilot shows figures on screen and stores none; this one stores a
copy and feeds Reconciliation and chosen cash balances. Titles, version forms, stores and fingerprints differ, each
says it does not count for the other, and tests check all of that.

## 4. Exact Steps To Publish And Activate (Each Needs Dan's Own Instruction)

Nothing below has been done.

1. **Approve the wording.** Read `drafts/full-integration-notice-and-terms.md` (or Settings > Xero > Privacy Notice
   And Terms). Any edit changes the fingerprint; rerun `bun scripts/xero-policy.ts --write`.
2. **Decide the outstanding points in section 6**, in particular whether ERC's documented assessment covers a stored
   copy, and whether to wait for the hosting and Xero replies.
3. **Publish the notice** (one code change, one data row): set `status: "published"` in `src/lib/xero/policy.ts`, then
   run the statement printed by `bun scripts/xero-policy.ts`:
   `insert into public.xero_policy_versions (version, content_sha256) values ('2026-12-27-2', '<fingerprint>');`
   Verify read-only that the row matches the code. This publishes wording only.
4. **Optional, recommended before step 6:** approve and apply `proposed/xero_named_owner_reads.sql` (section 5).
5. **Accept it yourself** in Settings > Xero, signed in as Dan in ERC. Nobody can do this for you.
6. **Confirm in Xero**: the app's redirect URI equals `XERO_REDIRECT_URI` exactly, and under Connected apps no other
   organisation is linked to this app.
7. **Release**: add the server setting `XERO_RELEASE`. `preview-uat` opens only the one preview address registered as
   the callback; `approved` opens every address and is needed for the published site. This needs no deployment for
   the preview. The published site additionally needs the app to be published, which is a separate approval.
8. **Connect**: Settings > Xero > Connect To Xero, tick only ERC's organisation, then Use This Organisation.
9. **First refresh**: Finance > Xero Reconciliation > Refresh From Xero.

To stop at any point: Disconnect (always available), and remove `XERO_RELEASE`.

## 5. Proposed, Unapplied Database Change

`proposed/xero_named_owner_reads.sql` (rollback in `rollback/`). Additive: two functions, five restrictive read
policies and one trigger, so that only the verified owner (who must still be an active Owner/Admin with Commercial on) can read the
connection, refresh runs, invoice copies, payment copies and chosen balances directly, and so that the database itself
records acceptance of the ordinary notice only for the verified owner (today the app's server refuses anyone else, but
the database function alone would accept any Owner/Admin with Commercial on once a version is published). It changes no role, table, row,
existing policy or function. 92 private-database checks pass (`tests/db/local/xero_named_owner_reads.py`), including
that undoing it restores the previous state exactly.

Today this changes nothing in practice, because the verified owner is the only Owner/Admin in ERC. It matters only if
another Owner/Admin is added.

## 6. Limitations And Outstanding Points

1. **Reads and acceptance are not yet limited to the named owner in the database.** Until the proposed change is
   applied, another Owner/Admin could record their own acceptance by calling the database directly; it would open
   nothing, but the row could not be removed. Server steps are; direct reads follow the
   Finance rule until the proposed change is applied. Even then, the cash forecast function and the three
   chosen-balance functions run with their own rights and check the Finance rule, so a second Owner/Admin would still
   see and manage chosen Xero balances in Cash. Closing that means replacing those functions and is not attempted.
2. **The ordinary notice store is not per business.** `xero_policy_versions` has no business column, so a published
   version is the current version for every business. Only ERC exists, and the verified-identity rule stops any other
   business using the connection, but the wording must not be assumed suitable for another business.
3. **Legitimate interests assessment.** The working draft in `drafts/pilot-legitimate-interests-assessment.md` was
   written for the pilot, which stores no figures. The notice reports Dan's confirmation that ERC has documented its
   assessment for internal reconciliation; whether that record covers a stored copy, customer balances and the cash
   forecast is for ERC to confirm before publication.
4. **Provider evidence still outstanding**: processing locations, sub-processors, staff access, encryption at rest,
   backup retention (documented as about 14 days, unverified), and whether hosting meets Xero's developer terms. The
   notice says so. The stored copy makes these matter more than they did for the pilot.
5. **Revocation behaviour at Xero is assumed, not tested.** The code assumes revoking a sign-in ends every link that
   Xero user made to the app, and that a link first created in a sign-in has equal created and updated times. Both
   are handled conservatively (leave alone, report unconfirmed) and neither has been exercised against Xero.
6. **Customer grouping is by contact name.** No contact identifier is stored, so same-named contacts merge and a
   renamed contact splits. Storing an identifier would need a schema change and a new notice version.
7. **Payments are not a full history**: only those Xero changed within its 400-day request filter.
8. **GBP only.** Other currencies are counted and left out, never converted.
9. **Matching is by invoice number only.** Duplicates and unnumbered invoices are flagged, not resolved.
10. **Up to 5,000 records per request type per refresh**; beyond that the refresh is refused and the earlier copy kept.
11. **The published site** cannot use the connection until the app is published and `XERO_RELEASE` is `approved`.
12. **The incident procedure is still a draft**, as the notice states.
13. The ordinary notice refers to "the restricted preview trial" so that the two cannot be confused. That sentence is
    visible wherever the ordinary notice is shown, including the published site once published.

## 7. Tests (Made-Up Data Only)

| Suite | Result |
|---|---|
| Rule and server tests (`bunx vitest run`) | see the commit message for the full count; new: `xero-receivables.test.ts` (20), `identity.test.ts` (6), 9 verified-identity server tests, rewritten notice tests |
| Private database: named-owner reads and owner-only acceptance | 92 |
| Private database: existing Xero controls / pilot storage / pilot notice | 124 / 44 / 70 (unchanged) |
| Screens: Xero Reconciliation (`tests/browser/xero/reconciliation.py`) | 15 at 1280 and 15 at 390 |
| Screens: Settings > Xero (`check.py`) | 11 at 1280 and 390 |
| Screens: pilot panel (`pilot.py`) | 17 at 1280 and 390 (unchanged) |

Covered: credits, voided/deleted/draft invoices, bills and credit notes, duplicates on either side, blank numbers, GBP
against other and missing currencies, due-today, day 7/8, day 30/31, ageing at 30/31/60/61/90/91 days, year end and
leap day, pence rounding, part-payments, cancelled records, cash double-counting, authorisation by role, business and
person, missing identifiers, organisation mismatch, pre-existing links, disconnect without identity, stale copy,
refused refresh, empty states and phone width.

Not tested: anything against the real Xero or the shared database, and a real sign-in.
