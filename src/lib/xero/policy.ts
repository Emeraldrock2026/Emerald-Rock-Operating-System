/**
 * The privacy notice and terms a person must accept before connecting Xero, as one versioned text.
 *
 * STATUS: DRAFT FOR DAN'S REVIEW. It is not legal advice, has not been reviewed by a solicitor and is not in force.
 * While `status` is "draft" the server refuses to record anyone's acceptance, and the database (once the
 * controls are installed) has no published version to accept either. Publishing is a separate, approved step:
 * change `status`, and record the same version and fingerprint in the database. Items in [square brackets] are
 * unresolved and must be settled before publishing.
 */
export type XeroPolicyStatus = "draft" | "published";
export interface XeroPolicySection { heading: string; paragraphs: string[] }
export interface XeroPolicy { version: string; status: XeroPolicyStatus; title: string; sections: XeroPolicySection[] }

export const XERO_POLICY: XeroPolicy = {
  version: "2026-12-27",
  status: "draft",
  title: "Xero Connection: Privacy Notice And Terms Of Use",
  sections: [
    { heading: "1. Who This Applies To", paragraphs: [
      "This integration-only notice and these terms cover the read-only Xero connection in Emerald Rock OS, operated by EMERALD ROCK CONSULTANCY LIMITED for its own internal use. Company number: 16985953. Registered office: C/O Cloud Accounts Co (North West) Ltd, Automation House, Unit 22 Newton Road, Lowton, Warrington, England, WA3 2AP. These details are public Companies House registry evidence checked on 27/12/2026, not independent verification of filed information.",
      "This is not the broader Emerald Rock OS privacy policy, which requires separate review. This draft is unpublished and not in force; no acceptance is collected. Approval of the disconnect rule and migration 0118 is not verification of hosting safeguards or legal compliance.",
      "The connection can be made, used and removed only by an active Owner/Admin of the business with Commercial switched on. Accepting these terms is personal to you and to this business, and is recorded with the date and time.",
    ] },
    { heading: "2. What Is Read From Xero", paragraphs: [
      "Only two kinds of record are read, using the read-only permissions accounting.invoices.read and accounting.payments.read (with offline_access so the connection stays signed in): sales invoices in GBP that Xero shows as authorised or paid, and authorised payments against those invoices.",
      "For each invoice: Xero's invoice identifier, invoice number, contact name, status, invoice date, due date, total, amount paid, amount credited and amount due. For each payment: Xero's payment identifier, the invoice it belongs to, date, amount and reference.",
      "Also kept: the name and identifier of the Xero organisation you choose, Xero's identifier for the Xero user who authorised the connection, the permissions granted, and the dates of authorisation and of each refresh.",
      "No invoices, payments or other original financial records are created, changed, sent or deleted in Xero. Removing an app connection and revoking tokens are separate security operations. The integration does not retain bank transactions, bills, payroll, contact addresses, attachments or invoice line items; it does not request those through separate endpoints.",
    ] },
    { heading: "3. Why It Is Read", paragraphs: [
      "To let an Owner/Admin compare Xero's sales invoices with invoices recorded by hand in Emerald Rock OS, and to follow chosen outstanding balances in the 13-week cash forecast. It is used for no other purpose.",
      "[Lawful basis, controller/processor allocation between the company, Xero and hosting providers, applicable contracts, and data-rights handling require user confirmation and qualified review. Accepting integration terms is not itself a determination of lawful basis.]",
    ] },
    { heading: "4. Who Can See It", paragraphs: [
      "Application access is limited to active Owner/Admins of this business with Commercial switched on; database rules exclude Resource Managers, employees, clients and other businesses. [Provider staff, support, build workspace and cross-project infrastructure access remain unverified; application permissions alone do not establish provider isolation.]",
      "The sign-in tokens Xero issues are encrypted before they are stored and cannot be read by any signed-in user.",
    ] },
    { heading: "5. No AI Or Model Use", paragraphs: [
      "Data read from Xero, and any figure worked out from it, is never given to River or to any other AI feature, is never included in a prompt or sent to an AI model or model provider, and is never used to train, fine tune or improve a model.",
      "This approved restriction includes indirect cash aggregates, tool outputs and AI-accessible logs. It is an application requirement, not an assurance about unverified provider or build-agent access. Xero's terms prohibit training and fine tuning using API Data; our no-model-access restriction is broader.",
    ] },
    { heading: "6. Where It Is Held And Who Processes It", paragraphs: [
      "The data is held in the Emerald Rock OS database on Lovable Cloud. [Hosting region, sub-processors, encryption at rest, backup retention and provider staff access to be confirmed in writing by the provider; see the hosting evidence note. This section must not be published until they are.]",
      "It is not sold or intentionally disclosed through the integration to unrelated third parties. Xero and the hosting provider necessarily process connection or hosted data. [Identify their roles, sub-processors, access, transfers and safeguards before publication; no blanket claim of no third-party processing is made.]",
    ] },
    { heading: "7. How Long It Is Kept, And Deletion", paragraphs: [
      "A successful refresh switches to a new complete copy; a failed refresh keeps the previous complete copy. Paid-invoice and payment requests use a modified-since cutoff of 400 days, not a guarantee that every returned record is dated within that period. [Retention periods for copies, metadata-only audit, acceptances, counters, logs and incident evidence require user confirmation and qualified review; the request window is not a retention schedule.]",
      "Dan approved the disconnect purge rule and migration 0118 on 27/12/2026. Disconnect purges imported Xero invoice/payment copies, selected cash forecast balances, contact links, tokens, pending sign-ins and the connection record; Xero identifiers on export records are cleared. Independently created OS invoices, receipts, drafts, cash balances and outflows remain. Metadata-only audit, acceptances and request counters remain. Purging imported copies is irreversible locally and does not delete original Xero data. Selected Xero balances disappear from the forecast; independently recorded OS figures are preserved.",
      "Upstream connection removal and token revocation are attempted independently. Local purge is not proof that Xero confirmed revocation; an unconfirmed result requires follow-up in Xero's Connected Apps. [Database backups may retain deleted data until expiry; exact retention, restoration handling and deletion guarantees remain outstanding with the provider.]",
    ] },
    { heading: "8. Your Responsibilities", paragraphs: [
      "Connect only the Xero organisation that belongs to this business, and only if you are authorised to do so. Do not export or pass on the Xero data seen here outside the business. Disconnect if you stop being responsible for the business's finances.",
      "Tell the person responsible for incidents straight away if you suspect that the connection or its data has been accessed by someone who should not have it.",
    ] },
    { heading: "9. Security Incidents", paragraphs: [
      "The person responsible for incidents is the Owner, Daniel Thorpe. The official company contact for privacy, security incidents, support and data-rights enquiries is dan@emeraldrockgroup.com. Dan nominated Megan Thorpe as deputy incident lead when he is unavailable; this records nomination only, not verified training or guaranteed availability. No private deputy email is published. Xero developer terms clause 15 requires immediate notification, in any event within 24 hours of discovery, to api@support.xero.com with incident details and a containment/mitigation plan. Xero's security guidance requires immediate notification of a breach or possible breach to api@xero.com.",
      "Separately, ICO guidance requires notification of a notifiable personal data breach without undue delay and within 72 hours of awareness, unless it is unlikely to risk people's rights and freedoms. High-risk breaches require affected people to be notified without undue delay. All personal data breaches must be documented, including reasons for not reporting; processors must notify the controller without undue delay. The Xero deadline is separate and shorter. [Case-specific risk assessment, controller/processor responsibilities and adoption of the incident procedure require qualified review.]",
    ] },
    { heading: "10. Changes And Withdrawing", paragraphs: [
      "If this text changes, a new version is issued and the connection cannot be used again until an Owner/Admin has accepted the new version. You can withdraw at any time by disconnecting in Settings > Xero. For support and data-rights enquiries, contact dan@emeraldrockgroup.com.",
    ] },
  ],
};

/** The exact text a person accepts, in one fixed form, so a fingerprint of it identifies the wording. */
export function xeroPolicyText(policy: XeroPolicy = XERO_POLICY): string {
  return [`${policy.title} (version ${policy.version})`, ...policy.sections.flatMap((s) => [s.heading, ...s.paragraphs])].join("\n\n");
}

export async function xeroPolicySha256(policy: XeroPolicy = XERO_POLICY): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(xeroPolicyText(policy))));
  return Array.from(d, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Acceptance can be recorded only for a published text that is exactly the one the database lists as current. */
export function xeroAssentProblem(policy: XeroPolicy, sha256: string, gate: { policyVersion: string | null; contentSha256: string | null; assented: boolean } | null): "XERO_CONTROLS_MISSING" | "XERO_POLICY_DRAFT" | "XERO_POLICY_UNPUBLISHED" | "XERO_ASSENT_REQUIRED" | null {
  if (!gate) return "XERO_CONTROLS_MISSING";
  if (policy.status !== "published") return "XERO_POLICY_DRAFT";
  if (!gate.policyVersion || gate.policyVersion !== policy.version || gate.contentSha256 !== sha256) return "XERO_POLICY_UNPUBLISHED";
  return gate.assented ? null : "XERO_ASSENT_REQUIRED";
}
