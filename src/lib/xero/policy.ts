/**
 * The privacy notice and terms a person must accept before connecting Xero, as one versioned text.
 *
 * STATUS: DRAFT FOR DAN'S REVIEW. It is not legal advice, has not been reviewed by a solicitor and is not in force.
 * While `status` is "draft" the server refuses to record anyone's acceptance, and the database (once the proposed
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
      "This notice and these terms apply to the read-only Xero connection in Emerald Rock OS, operated by Emerald Rock Consultancy Ltd for its own internal use. [Registered office and company number to be confirmed.]",
      "The connection can be made, used and removed only by an active Owner/Admin of the business with Commercial switched on. Accepting these terms is personal to you and to this business, and is recorded with the date and time.",
    ] },
    { heading: "2. What Is Read From Xero", paragraphs: [
      "Only two kinds of record are read, using the read-only permissions accounting.invoices.read and accounting.payments.read (with offline_access so the connection stays signed in): sales invoices in GBP that Xero shows as authorised or paid, and authorised payments against those invoices.",
      "For each invoice: Xero's invoice identifier, invoice number, contact name, status, invoice date, due date, total, amount paid, amount credited and amount due. For each payment: Xero's payment identifier, the invoice it belongs to, date, amount and reference.",
      "Also kept: the name and identifier of the Xero organisation you choose, Xero's identifier for the Xero user who authorised the connection, the permissions granted, and the dates of authorisation and of each refresh.",
      "Nothing is created, changed, sent or deleted in Xero. Bank transactions, bills, payroll, contacts' addresses, attachments and line items are not requested.",
    ] },
    { heading: "3. Why It Is Read", paragraphs: [
      "To let an Owner/Admin compare Xero's sales invoices with invoices recorded by hand in Emerald Rock OS, and to follow chosen outstanding balances in the 13-week cash forecast. It is used for no other purpose.",
    ] },
    { heading: "4. Who Can See It", paragraphs: [
      "Only active Owner/Admins of this business with Commercial switched on. Resource Managers, employees, clients and other businesses on the system cannot see it; this is enforced in the database, not only on screen.",
      "The sign-in tokens Xero issues are encrypted before they are stored and cannot be read by any signed-in user.",
    ] },
    { heading: "5. No AI Or Model Use", paragraphs: [
      "Data read from Xero, and any figure worked out from it, is never given to River or to any other AI feature, is never included in a prompt or sent to an AI model or model provider, and is never used to train, fine tune or improve a model.",
    ] },
    { heading: "6. Where It Is Held And Who Processes It", paragraphs: [
      "The data is held in the Emerald Rock OS database on Lovable Cloud. [Hosting region, sub-processors, encryption at rest, backup retention and provider staff access to be confirmed in writing by the provider; see the hosting evidence note. This section must not be published until they are.]",
      "It is not sold, and is not shared with any other third party.",
    ] },
    { heading: "7. How Long It Is Kept, And Deletion", paragraphs: [
      "Each refresh replaces the previous copy in full. Paid invoices and payments are read for the last 400 days only.",
      "When the connection is disconnected, the tokens, the copy of invoices and payments and the Xero balances chosen for the cash forecast are deleted, and Xero is asked to remove the connection. Invoices, receipts and cash figures you recorded yourself are not affected. A minimal record of who connected, refreshed and disconnected, and when, is kept without names, amounts or Xero identifiers. [Subject to Dan's approval of the deletion rule; database backups may hold deleted data until they expire, period to be confirmed by the provider.]",
    ] },
    { heading: "8. Your Responsibilities", paragraphs: [
      "Connect only the Xero organisation that belongs to this business, and only if you are authorised to do so. Do not export or pass on the Xero data seen here outside the business. Disconnect if you stop being responsible for the business's finances.",
      "Tell the person responsible for incidents straight away if you suspect that the connection or its data has been accessed by someone who should not have it.",
    ] },
    { heading: "9. Security Incidents", paragraphs: [
      "The person responsible for incidents is the Owner, Daniel Thorpe. [Operational contact email to be confirmed.] The incident procedure requires Xero to be told immediately, and in any event within 24 hours of discovery, and sets out when affected people and regulators are told. [UK GDPR reporting steps to be verified separately.]",
    ] },
    { heading: "10. Changes And Withdrawing", paragraphs: [
      "If this text changes, a new version is issued and the connection cannot be used again until an Owner/Admin has accepted the new version. You can withdraw at any time by disconnecting in Settings > Xero. [Support and data-rights contact to be confirmed.]",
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
