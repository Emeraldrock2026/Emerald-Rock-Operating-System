# Restricted Xero Pilot: Activation Instructions

**Status 27/12/2026, 23:08 UTC: notice published for ERC; sign-in to Xero locked.** On Dan's instruction ("Publish
pilot-only terms for Dan and ERC, keeping real sign-in locked pending checks") the pilot's own notice and terms were
published for Emerald Rock Consultancy only. Nobody's acceptance was recorded, no switch was changed, Xero was not
contacted, the app was not deployed and the ordinary connection's draft is unchanged. Each remaining step needs Dan's
own decision.

## Where Things Stand

| Item | State |
|---|---|
| Pilot sign-in storage (0124) | Live, empty |
| Pilot notice and acceptance storage (0125) | Live since 27/12/2026; no access for signed-in users or visitors; acceptances can be written only by the app's server through its own checked function |
| Pilot notice and internal terms | **Published for ERC only**: version `pilot-2026-12-27`, fingerprint `524b0e63fbd1d568196f4d391d6dfee7510e401abe74d59dd340c035a2347372`; code status `published`; one matching row in the pilot's own store |
| Dan's acceptance | **Not recorded** (0 acceptances). Only Dan can record it, in the preview |
| `XERO_PILOT_USER_ID`, `XERO_PILOT_BUSINESS_ID`, `XERO_PILOT_ORGANISATION_ID` | Saved, verified |
| `XERO_PILOT_RELEASE`, `XERO_RELEASE` | Not set (both off) |
| Lawful basis | Dan confirmed 27/12/2026: "ERC has assessed and documented legitimate interests for internal reconciliation". The notice reports that as ERC's own decision; no independent legal review is recorded |
| Hosting and Xero replies | Pending. The notice states that real sign-in stays off pending that evidence |
| Ordinary connection's notice | Unchanged draft `2026-12-27`; 0 versions published, 0 acceptances |

## What Dan Does Next, In The Preview

1. Open the dedicated preview, sign in as dan@emeraldrockgroup.com, choose Emerald Rock Consultancy.
2. Go to **Settings → Xero**. In **Restricted Pilot (Preview Only)** find **Pilot Privacy Notice And Internal Terms**; it
   should show **Awaiting Your Acceptance**. (If it shows "Draft For Review", reload once; if it persists, report the
   exact wording shown.)
3. Open **Read The Pilot Notice And Terms (Version pilot-2026-12-27)** and read all twelve sections. The fingerprint at
   the foot should be the one above.
4. Only if he agrees: tick the box and press **Record My Acceptance Of The Pilot Terms**. The badge becomes
   **Accepted By You** with the date and time. The panel stays **Locked**, with one line still Needed: "The pilot has
   been switched on".

Accepting does not switch anything on and contacts nobody.

## Remaining Steps Before Any Real Sign-In (Each Separately Decided)

5. Hosting and Xero replies received and filed in `hosting-evidence.md`. If they make any statement in the notice
   materially wrong or incomplete, a **new version** is needed first (see below).
6. Dan confirms in Xero that the app's callback is the preview address and that no other organisation is linked to
   the app.
7. Dan decides the real organisation may be connected (the earlier decision was that it must not be first).
8. Separately approved: save `XERO_PILOT_RELEASE` = `preview-uat`. `XERO_RELEASE` stays unset. The panel should then
   read **Ready To Connect**.
9. Connect Pilot To Xero, tick only Emerald Rock Consultancy Limited at Xero, read once, check the audit lines and
   request counts, then **Disconnect Pilot**. Remove `XERO_PILOT_RELEASE` and review.

**Does switching on need a separate update?** Not a deployment and not a code change: step 8 is one server setting,
which the preview picks up at once. The OS is not published as part of this. A notice update *is* needed first if the
replies or anything else change what the notice says.

## Issuing A New Version (Any Change To The Wording)

Any edit to `src/lib/xero-pilot.policy.server.ts`, however small, changes the fingerprint; from that moment the pilot
is refused for everyone (`XERO_PILOT_POLICY_UNPUBLISHED`) until all of this is done, on Dan's instruction:

1. Edit the wording and set a new version `pilot-YYYY-MM-DD` (add `-2`, `-3` for a second version on one day). No
   item in square brackets may remain.
2. `bun scripts/xero-pilot-policy.ts --write` regenerates `drafts/pilot-notice-and-terms.md` and prints the fingerprint
   and the one statement to run. Dan approves that fingerprint.
3. Run the printed statement as a data change with the business id from `XERO_PILOT_BUSINESS_ID`:

   ```sql
   insert into public.xero_pilot_policy_versions (version, tenant_id, content_sha256)
   select '<version>', t.id, '<fingerprint>' from public.tenants t where t.id = '<XERO_PILOT_BUSINESS_ID>';
   ```

4. Dan reads and accepts the new version himself. The earlier acceptance stays as history and counts for nothing.

To withdraw the notice without replacing it, retire the current row (`retired_at`); the pilot is then refused.

## What Each Missing Piece Does

| Missing | Effect |
|---|---|
| Not accepted by this person (today's state) | Connect, callback and read refused (`XERO_PILOT_ASSENT_REQUIRED`) |
| Pilot switch off (today's state) | Refused first (`XERO_NOT_RELEASED`), whatever has been accepted |
| Code status `draft`, or any item in square brackets | Refused (`XERO_PILOT_POLICY_DRAFT`), even with a matching row |
| No row for this business, or a different version or fingerprint | Refused (`XERO_PILOT_POLICY_UNPUBLISHED`) |
| Ordinary notice accepted instead | Counts for nothing; the pilot never asks the ordinary store about acceptance |
| Acceptance attempted from a browser, the published site or by anyone but the named person | Refused: signed-in users cannot call the recording function; the server records only after the address, person, business, ordinary-off and wording checks |

Disconnect Pilot is never held back by any of these.

## Verified On Live After Publication (Read-Only, 27/12/2026)

- One pilot version: `pilot-2026-12-27`, for ERC, fingerprint equal to the code's, not retired. 0 pilot acceptances.
- Ordinary connection: 0 published versions, 0 acceptances, 0 connections. Pilot: 0 sign-ins, 0 pending sign-ins.
- Both new tables: row security on, no policies, no rights of any kind for signed-in users or visitors. Server role:
  read-only on acceptances; read, add and retire on versions.
- Recording function: not callable by signed-in users or visitors; callable by the server. Gate function: callable by
  signed-in users (it answers only an Owner/Admin with Commercial on), not by visitors.
- Running server: business setting equals the business published for; `XERO_PILOT_RELEASE` and `XERO_RELEASE` absent.
- Xero audit trail 0 lines; general audit log unchanged at 83.

Not verified: the panel as Dan sees it in the hosted preview (it needs his sign-in at the preview address), and any
real acceptance.

## Checks (Fixtures Only; No Real Data, No Xero)

- `bunx vitest run src/lib/xero-pilot.policy.test.ts src/lib/xero`
- `python3 tests/db/local/xero_pilot_policy.py` (the applied storage on a private throwaway database)
- `python3 tests/browser/xero/pilot.py 1280` and `390`

Undo for the storage: `docs/xero/rollback/xero_pilot_policy_rollback.sql` (loses acceptance history).
