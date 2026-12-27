# Xero Connection: Security Incident Procedure

> **DRAFT FOR DAN'S REVIEW - NOT IN FORCE.** Updated 27/12/2026. Integration-only proposal, not legal advice,
> qualified review or a claim of UK GDPR/Xero compliance. No incident notifications have been sent.
> Dan's approval of migration 0118 and the disconnect purge does not approve this procedure or verify hosting.

## Who Is Responsible

- **Operator:** EMERALD ROCK CONSULTANCY LIMITED, company 16985953.
- **Registered office (public Companies House evidence, checked 27/12/2026):** C/O Cloud Accounts Co (North West) Ltd, Automation House, Unit 22 Newton Road, Lowton, Warrington, England, WA3 2AP. Companies House does not check accuracy of filed information.
- **Incident lead:** the Owner, Daniel Thorpe.
- **Official company contact for privacy, security incidents, support and data-rights enquiries:** dan@emeraldrockgroup.com (confirmed by Dan, 27/12/2026).
- **Nominated deputy incident lead when Dan is unavailable:** Megan Thorpe (confirmed by Dan, 27/12/2026). This records nomination only, not verified training or guaranteed availability. No private deputy email is inferred or published. [Escalation/coverage arrangements and readiness require confirmation before adoption.]
- **Controller/processor allocation and contractual escalation responsibilities:** [user confirmation and qualified review required].

## What Counts As An Incident

Suspected or confirmed unauthorised access, disclosure, loss, destruction, alteration or material loss of availability affecting Xero-derived data or the means to read it. Examples: exposed tokens/secrets; compromised accounts; cross-business access; data reaching AI tools, prompts, model providers or AI-accessible logs; lost administration devices; a provider breach. Treat suspicion promptly; do not wait for certainty to contain or assess.

The approved restriction excludes Xero data and derived figures, including indirect cash aggregates, from every AI feature and training. This is not assurance that unverified provider/build workspace access is safe. Broader OS incidents and privacy policy require separate review.

## Separate Clocks And Notification Decisions

Record the earliest suspicion/discovery time and the time of awareness of a personal data breach separately, with reasoning. Do not reset either clock when escalating internally or waiting for a provider. The ICO awareness test is not automatically identical to the first suspicion; assess promptly and obtain qualified advice without delaying required reporting.

| Requirement | Action |
|---|---|
| Immediate containment and assessment | Lead/deputy starts response, preserves evidence and records actions. |
| Xero developer terms clause 15 | Notify **api@support.xero.com immediately, in any event within 24 hours of discovery**, with incident details and a containment/mitigation plan. Use best efforts to resolve. |
| Xero security guidance | Immediately notify **api@xero.com** of a breach or possible breach capable of exposing Xero data, tokens or other sensitive details. Send to both Xero addresses where applicable. |
| ICO: notifiable personal data breach | Notify **without undue delay and within 72 hours of awareness**. Notification is required unless the breach is unlikely to result in a risk to people's rights and freedoms. Assess severity and likelihood, not just financial loss. If late, give reasons. |
| High risk to affected people | Inform affected individuals **without undue delay**, in clear language with likely consequences, mitigation, protective steps and a confirmed contact. This threshold is higher than ICO reporting. |
| Processor duties | A processor informs its controller **without undue delay** on awareness; confirm allocation and contractual reporting routes. Do not wait for the controller's 72-hour deadline. |
| Every personal data breach | Record facts, effects, remedial action, risk assessment and decisions, including rationale for not notifying ICO or people. |

If information is incomplete, notify when required with available information and provide phased updates without undue further delay. Do not treat 24 or 72 hours as a waiting period. Use the ICO's official reporting page linked below. Xero notification is separate from and does not replace ICO/individual notification.

Xero clause 15 restricts mentioning Xero in notifications to users/third parties without its written agreement, except where mentioning Xero to regulators is required by law. Seek prompt advice/permission as appropriate; this must not delay or suppress statutory notifications. Do not promise confidentiality that conflicts with legal duties.

## Contain And Preserve Evidence

1. Record discovery/awareness, affected service/business, suspected scope and current access. Secure available metadata-only audit and relevant evidence in a restricted incident store **before local purge where safe and feasible**, without delaying urgent containment or notification. Preserve timestamps, provenance, hashes and an access/action log. Never copy secrets or raw financial payloads into chat, routine logs or tickets. Any essential sensitive evidence needs restricted handling and an approved retention decision.
2. Disable the server Xero release gate through the approved operational process; do not change unrelated access. Disconnect remains available even with the gate off. Suspend compromised access and revoke sessions through authorised procedures; avoid changes to unrelated users.
3. Use Settings > Xero > **Disconnect** when authorised. Connection removal and token revocation at Xero are attempted independently; the approved local purge can complete even if Xero cannot confirm revocation. Record the result, not an assumption of upstream success. An unconfirmed result requires a responsible operator to check/remove the app in Xero's Connected Apps and obtain confirmation through the appropriate Xero channel. Do not retry blindly, reconnect or refresh to test containment.
4. **Approved irreversible local purge:** imported invoice/payment copies, selected Xero cash balances, contact links, tokens, pending sign-ins and connection are removed; Xero identifiers on export records are cleared. Independent OS records, metadata-only audit, acceptances and counters remain. Original Xero financial records are never deleted. Selected Xero balances disappear from the forecast; independent OS figures remain. Capture essential evidence safely first; local deletion does not establish deletion from backups or upstream revocation.
5. If credentials may be exposed, have the authorised administrator rotate/revoke the relevant Xero client credentials and project secrets using secure settings, recording only metadata. Replacing the token encryption key can make stored tokens unreadable and impede revocation: preserve a safe revocation path first where possible. Do not assume changing a key revokes Xero grants; never expose or retain old keys in incident tickets.
6. Preserve audit/log evidence; do not erase it to conceal an incident. Ask the provider to preserve relevant access/request evidence and confirm containment, affected resources and notification times. Backups, provider logs and build-agent access remain unverified. A restore must not silently reintroduce purged data, tokens or active connections: require an approved deletion/revocation reconciliation before reuse.

These are proposed future operational actions, not authority to execute live actions during development.

## Restricted Incident Record And Messages

Record who discovered it; suspicion, discovery and awareness times (UTC and Europe/London with offset); facts and confidence; affected categories and approximate people/records; likely effects; actions and evidence chain; risk and no-report rationale; notification deadlines, recipients, copies and updates; root cause, remedial work and closure approval. Keep the register access-controlled, separate from AI tools and routine app logs. [Store, access owner and retention period require confirmation and qualified review.]

The app audit supports chronology using business/user identifiers, action/outcome codes, timestamps and request counts only; it contains no names, Xero identifiers, amounts, tokens or payloads and is not a complete incident record.

**Xero message outline (not sent):** Subject: Security incident — [registered app name] — [discovery date/time]. Identify the company and confirmed reply contact; describe the issue, affected data categories and scope, discovery time, containment/mitigation plan, confirmed versus unconfirmed revocation, and next update. Never include secrets or financial payloads; provide sensitive evidence only through an agreed secure channel.

**ICO/individual notifications:** include the nature of the breach, categories/approximate numbers where possible, confirmed contact, likely consequences and mitigation. Document phased updates and no-report decisions. Confirm relevant regulator(s) if people outside the UK are affected.

## Recovery And Unresolved Decisions

Reconnect only after cause/impact are resolved, revocation and safe restoration are checked, the Owner approves in writing, required notifications are addressed, and the reviewed policy/release prerequisites are separately approved. No automatic release or reconnect. Review after each incident and at least annually [review owner/date pending].

Official contact and Megan Thorpe's nomination are resolved. Outstanding: escalation/coverage arrangements and readiness; lawful basis; controller/processor roles and contracts; qualified risk/escalation review; incident store and retention; provider incident route/timing, log evidence, backup expiry and restore/deletion handling. Migration 0118 and disconnect purge approval are **resolved**; draft adoption and provider/legal verification are not.

## Primary Sources Checked 27/12/2026

- [Companies House registry](https://find-and-update.company-information.service.gov.uk/company/16985953) — public filed identity only.
- [ICO personal data breaches guide](https://ico.org.uk/for-organisations/report-a-breach/personal-data-breach/personal-data-breaches-a-guide) — risk thresholds, 72-hour deadline, processors, records and phased notification.
- [ICO reporting route](https://ico.org.uk/for-organisations/report-a-breach/) — linked from that guide; reporting workflow not exercised.
- [Xero developer terms](https://developer.xero.com/xero-developer-platform-terms-conditions) — current page says last updated 4 December 2025; clauses 9 and 15.
- [Xero security requirements](https://developer.xero.com/partner/security-requirements-for-developer-partners) — immediate possible-breach notification, secure hosting, operational access and website privacy policy.

Related: `../hosting-evidence.md`, `full-integration-notice-and-terms.md`. No provider response or Xero approval is represented by these public sources.
