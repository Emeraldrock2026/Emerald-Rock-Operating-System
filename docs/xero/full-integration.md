# Xero: Full Ongoing Read-Only Integration (Ordinary Flow)

Prepared 27/12/2026 on Dan's instruction to build the complete integration through the ordinary flow, without
requiring the restricted pilot first.

**State on 28/12/2026 at 00:33 UTC: on Dan's explicit instruction the server setting `XERO_RELEASE` was added with
the value `preview-uat` (ordinary full integration, the dedicated preview callback address only). Checked first:
Dan's own acceptance of `2026-12-27-3` with the matching fingerprint for ERC (recorded 00:29 UTC), the callback
address, and the identity settings. `XERO_PILOT_RELEASE` remains absent. The published site and every other address
stay refused, the app was not deployed, and nothing was sent to Xero: no sign-in, no consent, no read. Connecting and
refreshing remain Dan's own actions. The hosting provider's and Xero's replies remain outstanding.**

**Fix on 28/12/2026 (00:45 UTC): step 6 stayed "Next" after the release.** Cause, shown by requests to the running
preview server: it receives every request on a local address behind the platform's proxy (it refuses requests that
name the public host), so the old rule, which compared the address the server received with the callback host, could
never match there. The rule now opens only when the platform's own start-up settings say this process is the preview's
server for exactly the callback host and the browser's Origin is exactly that address, or when the server received the
request on that host directly. A forwarded header can only refuse. The published site's server has no such start-up
settings and stays refused. Settings > Xero now says whether the switch is off or the page is at another address,
offers a new-tab link to the same page at the dedicated address, rechecks when the tab is returned to and has Check
Again. Limitation: not observed on Dan's own signed-in session; Origin is a browser guarantee, not proof against a
non-browser caller, who would still need Dan's sign-in and every other gate. The restricted pilot uses the older
address rule and remains off.

**Earlier on 28/12/2026: notice version `2026-12-27-3` is published on Dan's explicit instruction (section 4, step 3),
exactly as he reviewed it, and recorded once in the database. It has been accepted by nobody. Both release switches
are absent, Xero is not connected, nothing was sent to Xero, no financial record was read and the app was not
deployed. Publishing the notice made no new claim about the hosting provider's or Xero's replies, which remain
outstanding.**

**Earlier state on 27/12/2026 after Dan approved the access fix: code in the preview; two access-only database changes
applied (0126 and 0127, section 5), which add rules and change no data. Nothing was published, deployed, switched on,
signed in to, sent to Xero or accepted. Xero is not connected.** Read-only counts taken on 27/12/2026 at the start of the work:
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
- **Verified owner only, in the database as well (added on Dan's approval, 27/12/2026).** Every managing step also
  asks the database whether the signed-in person is the verified owner it records for the business
  (`xero_named_reader`, from `tenants.owner_user_id`). So the server settings and the database must both name the
  same person. Readiness on Settings > Xero is still answered for any Owner/Admin with Commercial on, as yes/no values
  only; such a person who is not the owner sees one owner-only note and no control, notice, setup or pilot panel.
- **Disconnect** needs the database's verified owner and nothing else: not the release gate, the server settings or
  acceptance. The owner can therefore always remove a connection, and nobody else can.

## 3. The Notice: Exact Differences

Three texts now exist. The full integration notice and the pilot's are each published, separately; neither is accepted.

| | Earlier ordinary draft | **Full integration (this build)** | Pilot notice |
|---|---|---|---|
| Version | `2026-12-27` | `2026-12-27-3` (replaces `-2`, also never published) | `pilot-2026-12-27` |
| Status | superseded, never published or accepted | **published 28/12/2026 on Dan's instruction; not accepted** | published for ERC only; not accepted |
| Fingerprint | n/a | `859d69fe879e174acd163f07efdf70b1c1d865cffa7727c0e26c3088ef1e044e` | `524b0e63fbd1d568196f4d391d6dfee7510e401abe74d59dd340c035a2347372` |
| File | `drafts/superseded/…-2026-12-27.md` (and `…-2026-12-27-2.md`) | `drafts/full-integration-notice-and-terms.md` | `drafts/pilot-notice-and-terms.md` |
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

### Version `2026-12-27-3` Compared With `2026-12-27-2` (Corrections Of 27/12/2026)

Version `-2` was never published or accepted. `-3` corrects statements that claimed more than the app can show, and
brings "who can see it" into line with the access changes.

| Section | Was | Now |
|---|---|---|
| 1 | Limits described as server settings only | Two records must agree (server settings and the database's verified owner); stated as rules in the app and database, not about the provider or build tooling |
| 1 | "Nobody can accept on your behalf" | The app has no such feature and the database refuses acceptance for anyone but the verified owner |
| 2 | "There is no scheduled or background reading"; "No … record is created, changed, sent or deleted in Xero" | What the app asks for and sends: read permissions only, no such request |
| 3 | "It is used for no other purpose" | The app uses it for nothing else; people's own use is in section 8 |
| 4 | A copied token "cannot be opened"; "only the app's server reads them" | Fails to open in another business's record; anyone with both value and key could open it; scoped to people signed in to the app |
| 4 | App log lines described without limit | Adds that what the hosting platform records, including the callback address carrying Xero's single-use code, is not known |
| 5 | Other Owner/Admins could read the copy, choose balances and disconnect | **Verified owner only** for all of it; no second person can be authorised without a new version; other Owner/Admins get a forecast with the Xero part withheld; the one kept double-counting rule and what it reveals |
| 5 | "does not sell … or intentionally disclose"; preview "refuses visitors"; "The UK treats EEA…" | "The app sends it to no one else", sub-processors unknown; "in the one request checked"; stated as ERC's understanding, no advice taken |
| 5 | A wrong statement "will be replaced" | ERC will replace it; the app cannot tell by itself that a fact has changed |
| 6 | "is never given to River … never used to train" | What the app's code does and has no feature for; not an assurance about provider or tooling |
| 7 | Disconnect "works when the connection is switched off" | Only the verified owner can disconnect; for them it always works |
| 9 | Copy "can be removed in full by disconnecting" | Removed from the app's database, subject to backups and provider logs |
| 10 | Xero and ICO requirements stated as fact | As ERC read or understands them on 27/12/2026; check the current terms |
| 11 | A material change "will always be made this way" | ERC's undertaking; the app enforces reacceptance of wording, not the undertaking |

The published **pilot** notice (`pilot-2026-12-27`) was not touched. It uses some of the same firmer phrases (for
example on tokens and AI). Correcting it means a new pilot version and a new publication row, which needs Dan's
instruction; see section 6.

Full integration compared with the pilot notice: the pilot shows figures on screen and stores none; this one stores a
copy and feeds Reconciliation and chosen cash balances. Titles, version forms, stores and fingerprints differ, each
says it does not count for the other, and tests check all of that.

## 4. Exact Steps To Publish And Activate (Each Needs Dan's Own Instruction)

Steps 1, 3 and 4 are done. Steps 5 onwards have not been done and each still needs Dan's own instruction or action.

1. **Done on 28/12/2026:** Dan approved version `2026-12-27-3` with its fingerprint. For any later wording: read `drafts/full-integration-notice-and-terms.md` (or Settings > Xero > Privacy Notice
   And Terms). Any edit changes the fingerprint; rerun `bun scripts/xero-policy.ts --write`.
2. **Decide the outstanding points in section 6**, in particular whether ERC's documented assessment covers a stored
   copy, and whether to wait for the hosting and Xero replies.
3. **Done on 28/12/2026 at 00:22 UTC, on Dan's explicit instruction.** Checked first, all matching: the fingerprint
   recomputed from the wording in the code (`859d69fe…1e044e`), version `2026-12-27-3`, no bracketed item, 0 earlier
   versions, 0 acceptances, 0 connections, one business only (ERC) with dan@emeraldrockgroup.com as verified owner
   and sole active Owner/Admin, 12 owner-only read rules and the acceptance guard in place. Then `status` became
   `published` with no change to the wording, and one row was added, guarded so that it is added only while the list
   is empty; the version is also the table's key, so it cannot be recorded twice. Read back: exactly one row, same
   version and fingerprint, not retired. A test now pins the published fingerprint, so any edit to the wording fails
   and needs a new version and approval. The procedure for a later version remains: set `status: "published"` in `src/lib/xero/policy.ts`, then
   run the statement printed by `bun scripts/xero-policy.ts`:
   `insert into public.xero_policy_versions (version, content_sha256) values ('2026-12-27-3', '<fingerprint>');`
   Verify read-only that the row matches the code. This publishes wording only.
4. **Done on 27/12/2026:** the access changes in section 5 are applied. Nothing further is needed here.
5. **Accept it yourself** (not done; available now with release off): sign in to the preview as
   dan@emeraldrockgroup.com, choose Emerald Rock, open Settings > Xero, go to the Privacy Notice And Terms card, open
   "Read (Version 2026-12-27-3)", tick the box and press Record My Acceptance. Nobody can do this for you. It is
   recorded once per person, business and version and does not switch the connection on.
6. **Confirm in Xero** (not done; only Dan can see Xero's side): checked on 28/12/2026 without contacting Xero, the
   saved `XERO_REDIRECT_URI` is exactly the main preview address followed by `/xero/callback`, over HTTPS with
   nothing after it. Still for Dan: the app's redirect URI in Xero equals that address exactly, and under Connected apps no other
   organisation is linked to this app.
7. **Release**: add the server setting `XERO_RELEASE`. `preview-uat` opens only the one preview address registered as
   the callback; `approved` opens every address and is needed for the published site. This needs no deployment for
   the preview. The published site additionally needs the app to be published, which is a separate approval.
8. **Connect**: Settings > Xero > Connect To Xero, tick only ERC's organisation, then Use This Organisation.
9. **First refresh**: Finance > Xero Reconciliation > Refresh From Xero.

To stop at any point: Disconnect (always available to the verified owner, and only to them), and remove
`XERO_RELEASE`.

Every step from 3 onwards must be done signed in as Dan in ERC. Another Owner/Admin sees an owner-only note on
Settings > Xero and is refused by the server and the database at each step.

## 5. Database Access Changes Applied On Dan's Approval (27/12/2026)

Both add rules only. No table, column, row, role or membership was changed and nobody gained access. Each was run on a
private copy first, and each has an undo file in `rollback/` that the tests prove restores the previous state exactly.

| Migration | What it does | Private checks |
|---|---|---|
| `0126_xero_named_owner_reads` | Only the verified owner (who must still be an active Owner/Admin with Commercial on) reads the connection, refresh runs, invoice copies, payment copies and chosen balances. The database records acceptance of the ordinary notice only for the verified owner. | 92 (`xero_named_owner_reads.py`) |
| `0127_xero_owner_only_management` | Closes what 0126 could not: the cash forecast gives anyone else no Xero connection details, chosen balances or payment total and marks the Xero part as withheld; choosing, re-dating and removing Xero balances, contact links, invoice settings, the draft-creation switch and releasing a push record are verified owner only; acceptances, audit trail, contact links, push records, request limits and usage and invoice settings are readable by the verified owner only. | 124 (`xero_owner_only.py`) |

"Verified owner" is `tenants.owner_user_id`, which only the server or a platform migration can set; an Owner/Admin
cannot make themselves the owner (tested). With no owner recorded, nobody reads or manages anything from Xero.

Read-only verification on the shared database after applying: see the commit message and the summary given to Dan
(owner recorded for ERC, 12 owner-only read rules present, the ten changed functions carry the owner check, 0 Xero
connections, tokens, copies, selections, acceptances or audit lines, both release switches absent).

## 6. Limitations And Outstanding Points

1. **One kept rule reveals one fact to other Owner/Admins.** Recording an invoice by hand is refused when its number
   is already counted from Xero (`guard_issued_vs_xero`), to stop double counting. A second Owner/Admin who types such
   a number learns that that number is followed from Xero; no amount, customer or date. Removing the rule for
   non-owners would let the same money be counted twice in the owner's forecast, so it is kept and stated in the notice.
   A second Owner/Admin's cash forecast also leaves out Xero balances, so it can differ from the owner's; it says so.
1a. **No way to authorise a second person exists.** "Unless explicitly authorised" is met by there being no
   authorisation at all: only the verified owner. Adding a named second person would need a database change, a
   server change and a new notice version.
1b. **Platform-level access is outside these rules.** The hosting provider and the build tooling can reach the
   database and server settings; the notice says so. The rules above govern people signed in to the app.
1c. **The published pilot notice still has the firmer wording** that was corrected in the ordinary notice. It is in
   force for nobody (0 acceptances) and the pilot is locked. Correcting it needs a new pilot version and publication.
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
| Private database: named-owner reads and owner-only acceptance (0126) | 92 |
| Private database: owner-only management and cash forecast withholding (0127) | 124 |
| Private database: existing Xero controls / pilot storage / pilot notice | 124 / 44 / 70 (unchanged) |
| Private database: business deletion / reset rehearsal / River owner controls / line managers / sickness | 39 / 36 / 94 / 150 / 107 (unchanged) |
| Private database: older cash forecast / Xero cash / Xero acceptance files, before and after the change | 167 / 69 / 70 (fixtures now name a verified owner) |
| Screens: Xero Reconciliation and cash forecast (`tests/browser/xero/reconciliation.py`) | 17 at 1280 and 17 at 390, including a second Owner/Admin |
| Screens: Settings > Xero (`check.py`) | 13 at 1280 and 390, including a second Owner/Admin |
| Screens: pilot panel (`pilot.py`) | 17 at 1280 and 390 (unchanged) |

Covered: credits, voided/deleted/draft invoices, bills and credit notes, duplicates on either side, blank numbers, GBP
against other and missing currencies, due-today, day 7/8, day 30/31, ageing at 30/31/60/61/90/91 days, year end and
leap day, pence rounding, part-payments, cancelled records, cash double-counting, authorisation by role, business and
person, missing identifiers, organisation mismatch, pre-existing links, disconnect without identity, stale copy,
refused refresh, empty states and phone width.

Not tested: anything against the real Xero or the shared database, and a real sign-in.
