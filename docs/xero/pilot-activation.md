# Restricted Xero Pilot: Activation Instructions

**Status 27/12/2026: locked.** Nothing below has been done except where marked Done. Each numbered step needs Dan's own
decision; none follows automatically from another. Preparing the notice, the assessment and this list is not approval
to publish, to switch on or to connect real data.

## Where Things Stand

| Item | State |
|---|---|
| Pilot sign-in storage (0124) | Done: live, empty |
| `XERO_PILOT_USER_ID`, `XERO_PILOT_BUSINESS_ID`, `XERO_PILOT_ORGANISATION_ID` | Done: saved, verified |
| `XERO_PILOT_RELEASE`, `XERO_RELEASE` | Not set (both off) |
| Pilot notice and internal terms | Draft `pilot-2026-12-27`, 8 open items (`drafts/pilot-notice-and-terms.md`) |
| Legitimate interests assessment | Draft, no conclusion (`drafts/pilot-legitimate-interests-assessment.md`) |
| Pilot notice and acceptance storage | Proposed, not applied (`proposed/xero_pilot_policy.sql`) |
| Ordinary connection's notice | Unchanged draft `2026-12-27`; not part of this pilot |

In the app (preview only): **Settings → Xero → Restricted Pilot (Preview Only) → Pilot Privacy Notice And Internal Terms**.
Today it shows the draft under "Draft For Review: Not In Force", with no tick box and no accept button.

## Steps, In Order

1. **Dan answers the open items.** Scope and duration (notice section 1), lawful basis (section 3, using the assessment),
   retention (section 8), rights handling (section 10), and which provider uncertainties (sections 4, 5, 6) he accepts
   on a recorded, time-limited basis if replies have not arrived. Qualified review is recommended and not assumed.
2. **The wording is finalised.** `src/lib/xero-pilot.policy.server.ts` is edited so that no item in square brackets
   remains (an accepted unknown is restated plainly as unknown, not deleted), then
   `bun scripts/xero-pilot-policy.ts --write` regenerates the review copy and prints the new fingerprint. If the
   date changes, the version becomes `pilot-YYYY-MM-DD`. Dan reads the regenerated review copy and approves that
   exact fingerprint.
3. **Dan approves the storage.** `docs/xero/proposed/xero_pilot_policy.sql` is applied unchanged through the
   migration workflow (two tables, three functions, both tables empty, nothing published). Verified afterwards as for
   0124: row security on, no access for signed-in users, ordinary Xero tables and functions unchanged.
   Undo: `docs/xero/rollback/xero_pilot_policy_rollback.sql`.
4. **Publication (the minimal exact step).** Two changes, made together, only on Dan's instruction naming the
   fingerprint:
   - in `src/lib/xero-pilot.policy.server.ts`, `status: "draft"` becomes `status: "published"`;
   - one data statement, printed by `bun scripts/xero-pilot-policy.ts` with the real version and fingerprint, run
     against the database with the business id taken from the `XERO_PILOT_BUSINESS_ID` setting:

     ```sql
     insert into public.xero_pilot_policy_versions (version, tenant_id, content_sha256)
     select '<version>', t.id, '<fingerprint>' from public.tenants t where t.id = '<XERO_PILOT_BUSINESS_ID>';
     ```

   The app treats the text as published only when both agree. Either alone leaves the pilot refused. This publishes
   for ERC only; no other business and not the ordinary connection.
5. **Dan accepts, himself.** In the preview: Settings → Xero → open **Read The Pilot Notice And Terms**, read it, tick
   the box, press **Record My Acceptance Of The Pilot Terms**. Nobody else can do this and it cannot be done for him.
6. **Dan confirms in Xero** that the app's callback is the preview address and that no other organisation is linked
   to the app (Xero → Settings → Connected apps for each organisation he can access).
7. **Dan decides the real organisation may be connected** (the earlier decision was that it must not be first), with
   the hosting and Xero replies in hand or their absence knowingly accepted.
8. **Switch on, separately approved:** save `XERO_PILOT_RELEASE` = `preview-uat`. `XERO_RELEASE` stays unset.
   The panel should then read **Ready To Connect** with every line Done.
9. **Use.** Connect Pilot To Xero, tick only Emerald Rock Consultancy Limited at Xero, read once, check the audit
   lines and request counts, then **Disconnect Pilot**. Remove `XERO_PILOT_RELEASE` and review.

## What Each Missing Piece Does Today

| Missing | Effect |
|---|---|
| Notice storage not applied | Status shows the line as Needed; accept, connect, callback and read are refused (`XERO_PILOT_POLICY_STORE_MISSING`) |
| Status `draft`, or any open item | Refused (`XERO_PILOT_POLICY_DRAFT`), even if a matching row were in the database |
| No row for this business, or a different version or fingerprint | Refused (`XERO_PILOT_POLICY_UNPUBLISHED`) |
| Published but not accepted by this person | Refused (`XERO_PILOT_ASSENT_REQUIRED`) |
| Ordinary notice accepted instead | Counts for nothing here; the pilot never asks the ordinary store about acceptance |
| Wording changed after acceptance | New fingerprint; refused until the new version is published and accepted |

Disconnect Pilot is never held back by any of these.

## Checks (Fixtures Only; No Real Data, No Xero, No Live Database)

- `bunx vitest run src/lib/xero-pilot.policy.test.ts src/lib/xero`
- `python3 tests/db/local/xero_pilot_policy.py` (proposed storage on a private throwaway database)
- `python3 tests/browser/xero/pilot.py 1280` and `390`
