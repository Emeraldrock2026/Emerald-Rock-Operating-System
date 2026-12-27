# Xero Connection: Privacy Notice And Terms Of Use

> **SUPERSEDED DRAFT - NEVER PUBLISHED, NEVER ACCEPTED.** Version 2026-12-27. Replaced on 27/12/2026 by version 2026-12-27-2
> (`../full-integration-notice-and-terms.md`). Kept only so the differences can be read; the app no longer shows it.
> Original banner: DRAFT FOR DAN'S REVIEW - NOT IN FORCE. Version 2026-12-27, status `draft`.
> This wording is a proposal. It is not legal advice, has not been reviewed by a solicitor, does not claim that the
> app meets UK GDPR or Xero's requirements, and has been accepted by nobody. The app shows it only under a
> "Draft For Review" banner and the server refuses to record acceptance while the status is `draft`.
> Items in [square brackets] are unresolved and must be settled before it is published.

The text below was generated from `src/lib/xero/policy.ts` as it stood before the replacement.

## 1. Who This Applies To

This integration-only notice and these terms cover the read-only Xero connection in Emerald Rock OS, operated by EMERALD ROCK CONSULTANCY LIMITED for its own internal use. Company number: 16985953. Registered office: C/O Cloud Accounts Co (North West) Ltd, Automation House, Unit 22 Newton Road, Lowton, Warrington, England, WA3 2AP. These details are public Companies House registry evidence checked on 27/12/2026, not independent verification of filed information.

This is not the broader Emerald Rock OS privacy policy, which requires separate review. This draft is unpublished and not in force; no acceptance is collected. Approval of the disconnect rule and migration 0118 is not verification of hosting safeguards or legal compliance.

The connection can be made, used and removed only by an active Owner/Admin of the business with Commercial switched on. Accepting these terms is personal to you and to this business, and is recorded with the date and time.

## 2. What Is Read From Xero

Only two kinds of record are read, using the read-only permissions accounting.invoices.read and accounting.payments.read (with offline_access so the connection stays signed in): sales invoices in GBP that Xero shows as authorised or paid, and authorised payments against those invoices.

For each invoice: Xero's invoice identifier, invoice number, contact name, status, invoice date, due date, total, amount paid, amount credited and amount due. For each payment: Xero's payment identifier, the invoice it belongs to, date, amount and reference.

Also kept: the name and identifier of the Xero organisation you choose, Xero's identifier for the Xero user who authorised the connection, the permissions granted, and the dates of authorisation and of each refresh.

No invoices, payments or other original financial records are created, changed, sent or deleted in Xero. Removing an app connection and revoking tokens are separate security operations. The integration does not retain bank transactions, bills, payroll, contact addresses, attachments or invoice line items; it does not request those through separate endpoints.

## 3. Why It Is Read

To let an Owner/Admin compare Xero's sales invoices with invoices recorded by hand in Emerald Rock OS, and to follow chosen outstanding balances in the 13-week cash forecast. It is used for no other purpose.

[Lawful basis, controller/processor allocation between the company, Xero and hosting providers, applicable contracts, and data-rights handling require user confirmation and qualified review. Accepting integration terms is not itself a determination of lawful basis.]

## 4. Who Can See It

Application access is limited to active Owner/Admins of this business with Commercial switched on; database rules exclude Resource Managers, employees, clients and other businesses. [Provider staff, support, build workspace and cross-project infrastructure access remain unverified; application permissions alone do not establish provider isolation.]

The sign-in tokens Xero issues are encrypted before they are stored and cannot be read by any signed-in user.

## 5. No AI Or Model Use

Data read from Xero, and any figure worked out from it, is never given to River or to any other AI feature, is never included in a prompt or sent to an AI model or model provider, and is never used to train, fine tune or improve a model.

This approved restriction includes indirect cash aggregates, tool outputs and AI-accessible logs. It is an application requirement, not an assurance about unverified provider or build-agent access. Xero's terms prohibit training and fine tuning using API Data; our no-model-access restriction is broader.

## 6. Where It Is Held And Who Processes It

The data is held in the Emerald Rock OS database on Lovable Cloud. [Hosting region, sub-processors, encryption at rest, backup retention and provider staff access to be confirmed in writing by the provider; see the hosting evidence note. This section must not be published until they are.]

It is not sold or intentionally disclosed through the integration to unrelated third parties. Xero and the hosting provider necessarily process connection or hosted data. [Identify their roles, sub-processors, access, transfers and safeguards before publication; no blanket claim of no third-party processing is made.]

## 7. How Long It Is Kept, And Deletion

A successful refresh switches to a new complete copy; a failed refresh keeps the previous complete copy. Paid-invoice and payment requests use a modified-since cutoff of 400 days, not a guarantee that every returned record is dated within that period. [Retention periods for copies, metadata-only audit, acceptances, counters, logs and incident evidence require user confirmation and qualified review; the request window is not a retention schedule.]

Dan approved the disconnect purge rule and migration 0118 on 27/12/2026. Disconnect purges imported Xero invoice/payment copies, selected cash forecast balances, contact links, tokens, pending sign-ins and the connection record; Xero identifiers on export records are cleared. Independently created OS invoices, receipts, drafts, cash balances and outflows remain. Metadata-only audit, acceptances and request counters remain. Purging imported copies is irreversible locally and does not delete original Xero data. Selected Xero balances disappear from the forecast; independently recorded OS figures are preserved.

Upstream connection removal and token revocation are attempted independently. Local purge is not proof that Xero confirmed revocation; an unconfirmed result requires follow-up in Xero's Connected Apps. [Database backups may retain deleted data until expiry; exact retention, restoration handling and deletion guarantees remain outstanding with the provider.]

## 8. Your Responsibilities

Connect only the Xero organisation that belongs to this business, and only if you are authorised to do so. Do not export or pass on the Xero data seen here outside the business. Disconnect if you stop being responsible for the business's finances.

Tell the person responsible for incidents straight away if you suspect that the connection or its data has been accessed by someone who should not have it.

## 9. Security Incidents

The person responsible for incidents is the Owner, Daniel Thorpe. The official company contact for privacy, security incidents, support and data-rights enquiries is dan@emeraldrockgroup.com. Dan nominated Megan Thorpe as deputy incident lead when he is unavailable; this records nomination only, not verified training or guaranteed availability. No private deputy email is published. Xero developer terms clause 15 requires immediate notification, in any event within 24 hours of discovery, to api@support.xero.com with incident details and a containment/mitigation plan. Xero's security guidance requires immediate notification of a breach or possible breach to api@xero.com.

Separately, ICO guidance requires notification of a notifiable personal data breach without undue delay and within 72 hours of awareness, unless it is unlikely to risk people's rights and freedoms. High-risk breaches require affected people to be notified without undue delay. All personal data breaches must be documented, including reasons for not reporting; processors must notify the controller without undue delay. The Xero deadline is separate and shorter. [Case-specific risk assessment, controller/processor responsibilities and adoption of the incident procedure require qualified review.]

## 10. Changes And Withdrawing

If this text changes, a new version is issued and the connection cannot be used again until an Owner/Admin has accepted the new version. You can withdraw at any time by disconnecting in Settings > Xero. For support and data-rights enquiries, contact dan@emeraldrockgroup.com.

---

## Resolved Approvals And Evidence

- Public Companies House name, number and registered office checked on 27/12/2026 (filed registry evidence, not independently verified accuracy).
- Dan approved the irreversible imported-copy disconnect purge and additive migration 0118; applied unchanged on 27/12/2026. Neither approval verifies hosting or legal compliance. Backup retention/deletion remains outstanding.
- ICO and Xero public notification requirements checked; case-specific allocation and qualified review remain pending.
- Dan confirmed dan@emeraldrockgroup.com for privacy, security incidents, support and data-rights enquiries and nominated Megan Thorpe as deputy incident lead when unavailable (27/12/2026). Nomination alone does not verify training or availability.

## Unresolved Before Publishing

1. Incident record owner/store, escalation/coverage arrangements and readiness. Official contact dan@emeraldrockgroup.com and Megan Thorpe’s deputy nomination are confirmed; nomination does not establish training or guaranteed availability. No private deputy email is published.
2. Lawful basis, controller/processor allocation, contracts, rights handling and qualified review. Integration assent is not a lawful-basis determination.
3. Retention periods for copies, audit, acceptances, counters, logs and incident evidence; backup expiry, deletion and safe restore.
4. Written hosting evidence: separation, region/transfers, sub-processors, encryption at rest, staff/support/build access, logs and incident notification. See ../hosting-evidence.md.
5. Legal review and adoption of this integration-only notice/terms and incident procedure; broader OS privacy policy is a separate review.
6. Xero confirmation of hosting acceptability, website/privacy availability and a safe Demo Company test on the £0 plan.

## Primary Sources Checked 27/12/2026

- [Companies House registry](https://find-and-update.company-information.service.gov.uk/company/16985953).
- [ICO breach guide](https://ico.org.uk/for-organisations/report-a-breach/personal-data-breach/personal-data-breaches-a-guide).
- [Xero developer terms](https://developer.xero.com/xero-developer-platform-terms-conditions), page last updated 4 December 2025; clauses 9 and 15 and AI training restriction.
- [Xero security requirements](https://developer.xero.com/partner/security-requirements-for-developer-partners), including website-accessible privacy policy and hosting restriction.

These sources do not verify provider safeguards or supply legal approval. No Xero authorisation/API calls or provider enquiries were made.

## Publishing (A Separate, Approved Step — Not Performed)

1. Settle the unresolved items and approve the final wording; issue a new policy version with status published only under separate approval. The draft remains version 2026-12-27, status draft.
2. Migration 0118 is already applied; recording a published version/fingerprint in xero_policy_versions is a separate live write requiring approval. No version or assent is recorded by this update.
3. SHA-256 of current draft wording, reference only: `ac8c9e6adb64c203f1fcc4901855ba2cfea86e6b0656ae4feffca188f2465fb9`.
4. Later wording changes require a new version/fingerprint and renewed acceptance. XERO_RELEASE stays unset; gate activation, any Xero sign-in and publication each require separate approval.
