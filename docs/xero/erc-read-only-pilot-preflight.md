# ERC Read-Only Xero Pilot: Preflight Checklist

**Date:** 27/12/2026
**Requested scope:** Dan wants to connect only EMERALD ROCK CONSULTANCY LIMITED's real Xero organisation, read-only, in the dedicated preview, with no application publication. Dan reports that the Xero and Lovable enquiries have been sent and replies are pending.

This is a preflight, not approval to connect. No Xero call, Xero sign-in, financial-record read, live database query or write, settings change, secret-value inspection or application publication was performed.

## Verified In This Preflight

| Check | Result |
|---|---|
| Four configuration settings | `XERO_CLIENT_ID`, `XERO_CLIENT_SECRET`, `XERO_REDIRECT_URI` and `XERO_TOKEN_KEY` are present by name in the project configuration and this development runtime. Values were not displayed or inspected; credential validity and the authenticated preview status were not tested. |
| Dedicated-preview callback | The saved callback compares exactly to the current dedicated preview origin plus `/xero/callback`, with no trailing slash. The value is not reproduced here. |
| Release | `XERO_RELEASE` is not present in the project configuration or this runtime, so the code defaults to off. Sign-in, callback, organisation choice and refresh therefore refuse before touching Xero. Disconnect is not release-gated. |
| Policy | The integration notice/terms are version `2026-12-27`, status `draft`; acceptance cannot be recorded while they remain a draft. |
| Existing controls | Release check first, then `finance_admin` (active Owner/Admin with Commercial), then current-policy acceptance; per-business tenant isolation; explicit organisation choice; server-only encrypted tokens; read-only scopes; manual refresh; request metering/cooldowns; metadata-only audit; no AI/model access; disconnect remains available. Migration 0118 is documented as applied on 27/12/2026 and was not re-queried in this preflight. |
| Requested permissions | `offline_access accounting.invoices.read accounting.payments.read`. No Xero write operation exists in this connection path. |
| Focused checks | 71/71 existing Xero release, OAuth, server-control and reconciliation tests passed. These use fixtures/mocks, not Xero. |

## Actual Blockers Before A Real ERC Connection

- [ ] **Vendor answers are still pending.** Lovable's project-specific hosting answers and Xero's answers on shared hosting, policy availability, plan limits and testing are not yet received. No compliance, hosting acceptance or Xero approval is inferred.
- [ ] **The notice/terms are not final.** Lawful basis, controller/processor allocation and contracts, retention/deletion, incident readiness and qualified legal review remain unresolved. A published policy version and Dan's recorded acceptance are required before the server will connect.
- [ ] **The release is off.** `XERO_RELEASE=preview-uat` requires a separate explicit approval after the other prerequisites. Do not use `approved` for this preview-only pilot.
- [ ] **The existing approved test plan says the real organisation must not be first.** Xero's Demo Company/testing answer is pending. Connecting ERC first would be a changed plan and needs Dan's explicit revised decision as well as Xero's answer; this preflight does not make that change.
- [ ] **Strict “Dan only” is not currently a code-level restriction.** The gate allows any active Owner/Admin with Commercial for the business. It does not name Dan. Current role assignments were not read.
- [ ] **Preview imports are not confined to the preview.** Preview and published use the same backend, and the Xero read queries have no preview-host check. `preview-uat` blocks new gated actions on the published host, but it does not hide existing imported copies or selected cash balances. If the published deployment includes the existing Finance/Xero/Cash screens, authorised ERC Owner/Admins could see preview-imported data there. Strict preview-only visibility needs a separate approved design/control or no real import.

## How To Restrict The Pilot To Dan And ERC

1. Use only the ERC business in the dedicated preview. Do not publish a Xero policy version for another business.
2. Ensure Dan is the only active Owner/Admin with Commercial for ERC before release, or separately approve a named-person allowlist in code. Do not change roles as part of this preflight.
3. Keep `XERO_RELEASE` limited to `preview-uat`; the exact callback host above is the only host that mode opens.
4. Have Dan personally start the connection and choose only the ERC organisation. The app must not silently switch organisations.
5. Decide explicitly whether shared preview/published read visibility is acceptable. If it is not, stop before importing real ERC data.

## Required Sequence After The Blockers Are Resolved

1. File the Lovable and Xero replies; settle the unresolved policy, hosting, retention and incident decisions and obtain the required qualified review.
2. Record Dan's decision on the pilot order (real ERC versus an approved test organisation first), the exact ERC organisation, Dan-only access and shared-backend visibility.
3. Finalise and publish the integration policy version through the approved process, then have Dan accept it in **Settings → Xero**. This is policy publication, not application publication.
4. Confirm in Xero that the Web app registration has the exact dedicated-preview callback shown in Settings → Xero and only the three read-only permissions. No secret or registration change was made in this preflight.
5. Separately approve and set `XERO_RELEASE=preview-uat` for the preview only.
6. In the dedicated preview, Dan opens **Settings → Xero** (`/t/{ERC-tenant-id}/settings/xero`) and chooses **Connect To Xero**. At Xero, Dan ticks only ERC, then chooses that organisation in the app. This sign-in has not been performed.
7. Open **My Business → Finance → Xero Reconciliation** (`/t/{ERC-tenant-id}/finance?view=xero`) and use **Refresh From Xero** manually. Do not select any Xero balance for the cash forecast unless Dan separately decides to do so.
8. Verify the consent scopes, chosen organisation, one bounded refresh, audit/request counters, no writes, no AI exposure and the disconnect/purge result. Remove `XERO_RELEASE` after the supervised pilot and review the evidence before any further connection.

## Dan's Remaining Decisions On Terms

- Lawful basis, controller/processor roles, contracts and data-rights handling.
- Retention periods for imported copies, audit, acceptances, counters, logs and incident evidence; backup deletion and safe restoration.
- Adoption of the incident procedure, escalation/deputy readiness and the restricted incident store.
- Whether Xero requires a publicly accessible privacy policy, once its reply arrives.
- Whether the provider hosting evidence is sufficient to submit to Xero, and whether Xero accepts it.
- Whether the real ERC organisation may be the first/only pilot connection.
- Whether role-based ERC restriction is sufficient or a named Dan-only control is required.
- Whether possible published-site visibility of preview imports is acceptable.
- Separate approvals for policy publication/acceptance, `preview-uat`, any real Xero sign-in and any later application publication.

## Recommendations (Not Additional Blockers)

- Keep refresh manual and do not add Xero balances to the cash forecast during the first pilot.
- Keep the application unpublished and make no external communications from the pilot.
- Preserve the enquiry replies and pilot evidence with the existing Xero documentation.
- Disconnect and remove the release setting after the supervised check; local purge does not prove upstream revocation or backup deletion.
