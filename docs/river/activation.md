# River Owner-Only Controls — Activation Gate

**Provider remains `none`. No model request, paid activation, live database write or publication was made.**

## What Is Built

- `/t/$tenantId/river`: verified owner or explicit owner-granted member only; other Owner/Admins, directors, resource managers, employees and clients denied by default. Ownership is never inferred from email, name, creator or admin role.
- `/t/$tenantId/control-centre`: verified owner only, including during emergency disable. Per-user read-only `projects` / `integrity` grants, revoke, emergency off, preparation-only request/input/output/requested-budget settings and minimised audit history. Links from River and the account menu are owner-gated. No sensitive HR/payroll/finance/file/action scopes exist.
- `docs/river/proposed/river_owner_controls.sql`: separate **unapplied** additive source, outside migration history. Adds protected `tenants.owner_user_id`; no owner is seeded, no live grant, no budget approved. Owner identity must be established separately through a privileged, reviewed, authenticated UUID mapping. Active tenant membership and Owner/Admin role must still agree with the protected owner UUID.
- Main menu, direct pages, both context/answer server functions and Integrity Ask River use the database capability. Missing old schema or malformed/error capability fails closed. On current shared schema River is unavailable to everyone, not offered as if owner checks existed.
- Server rechecks membership, capability, actual project access and modules on every request, immediately before generating and again before releasing an answer. Revocation/emergency-off denies the next request immediately. An already-open UI checks every five seconds and on focus; this is not instant push delivery. Conversation clears on `no_access`; a merely refused project does not destroy the assessment handoff. Integrity-only grantees may retain the authorised project binding, but no workflow or project list is read for them.
- Integrity results and conversation remain tab-memory only. Findings attach on explicit Ask River, transmit only after confirmation, and are bounded/unverified. No score alteration, professional acceptance or persisted chat.

## Provider And Money

Lovable AI adapter is preserved, tested offline with SDK/provider mocks only. Optional OpenAI is documented as future, not connected. `RIVER_PROVIDER = "none"` remains unchanged.

All budget values start **null/unapproved**, not 50 or any assumed amount. A requested budget is not a provider-enforced credit ceiling. Monthly request/input/output bounds can be recorded after schema activation but are preparation settings: there is no trustworthy provider usage feed, durable call reservation or genuine verified credit ceiling yet. `callControls()` returns null in production, so **even changing the provider flag alone cannot allow a paid call**. `answerRiver` rejects unverified controls. Test-only controls/fake providers are labelled offline fixtures, not actual spend. No savings or spend is fabricated.

Before paid activation a separate implementation/approval must supply verified usage, atomic durable reservations and a confirmed provider/workspace credit ceiling, and prove maximum input/output bounds against that ceiling. No ad-hoc abuse-rate limiter has been added. Stop is user cancellation, not proof a provider stopped billing; no timer abort or automatic retry is introduced.

## Separate Approvals Needed

1. Apply the proposed owner-control schema to shared Lovable Cloud as one approved migration. Do not auto-apply from source files.
2. Establish Dan's protected owner UUID for the correct tenant using authenticated identity and reviewed membership — **no email/name matching or live update during development**. Also ensure auth identity is verified; synthetic tests use invented UUIDs only.
3. Any live grant, policy/budget setting or emergency toggle is a separate authorised data action. Grants never widen existing RLS/project/module access.
4. Implement and independently verify real usage/credit ceiling controls before requesting AI activation. Then secure editor/provider setup and an explicitly approved fictional smoke test; no secret should be pasted into chat.
5. Publication only after separate approval. No deployment by this agent.

## Rollback

Prefer emergency-off plus provider `none`, preserving audit and grant history. A separately approved rollback may remove the new RPCs, grants/settings/events and protected owner column only after exporting needed control history. Missing capability automatically denies access. No existing memberships, project roles, files or financial records need to change. `proposed/river_owner_controls_rollback.sql` is prepared and exercised only in the private synthetic database. It removes the additions without changing memberships. It is not auto-applied or executed on the shared database.

## Tests

`python3 tests/db/local/river_owner.py`: private local PostgreSQL, actual RLS/function grants and mutations with synthetic identities. Checks no-owner fail closed, owner vs admin/manager/employee, status, cross-tenant, protected owner, sensitive scopes, explicit grants, revoke, emergency-off, null budget, minimised audit and owner suspension. No hosted calls.

`src/lib/domain/river/controls.test.ts`, `river.server.test.ts`: offline capability, scopes, input limits, source safety, unconfirmed/bounded attachment, provider absent/SDK failure, unverified budgets, grant removal, post-generation revocation and integrity-only binding.

`tests/browser/release-controls/check.py`, existing `tests/browser/river/check.py` and `return_journey.py`: intercepted before navigation, real UI/local engine, synthetic backend/provider only, desktop/390px. Actual generation is not verified and remains off.
