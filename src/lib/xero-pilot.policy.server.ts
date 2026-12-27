/**
 * The restricted pilot's OWN privacy notice and internal terms, as one versioned text, kept apart from the ordinary
 * connection's text in xero/policy.ts.
 *
 * STATUS: DRAFT FOR DAN'S REVIEW. It is not legal advice, has not been reviewed by a solicitor, claims no lawful basis,
 * retention period or compliance, and is not in force. Items in [square brackets] are unresolved; a test refuses a
 * "published" status while any remain.
 *
 * Why it cannot stand in for the ordinary text, or the ordinary text for it:
 *  - its version always starts "pilot-", which the ordinary version table refuses, and the ordinary version never does;
 *  - its fingerprint covers a scope line the ordinary text does not have;
 *  - it is published and accepted only in the pilot's own tables, for one named business, through the pilot's own
 *    database functions; the ordinary gate (xero_gate / xero_assents) is never read to decide pilot acceptance.
 * Server-only (.server): the wording is handed to the browser only by the pilot's status call, at a preview address,
 * to an Owner/Admin with Commercial on in the named business, so it is not part of the published site's pages.
 */
export const XERO_PILOT_POLICY_SCOPE = "erc-restricted-pilot";
export const XERO_PILOT_VERSION = /^pilot-[0-9]{4}-[0-9]{2}-[0-9]{2}(-[0-9]{1,2})?$/;
export type XeroPilotPolicyStatus = "draft" | "published";
export interface XeroPilotPolicy { scope: string; version: string; status: XeroPilotPolicyStatus; title: string; sections: { heading: string; paragraphs: string[] }[] }

export const XERO_PILOT_POLICY: XeroPilotPolicy = {
  scope: XERO_PILOT_POLICY_SCOPE,
  version: "pilot-2026-12-27",
  status: "draft",
  title: "Restricted Xero Pilot (Preview Only): Privacy Notice And Internal Terms",
  sections: [
    { heading: "1. What This Covers", paragraphs: [
      "This notice and these internal terms cover only the restricted, preview-only Xero pilot in Emerald Rock OS, operated by EMERALD ROCK CONSULTANCY LIMITED for its own internal use. Company number: 16985953. Registered office: C/O Cloud Accounts Co (North West) Ltd, Automation House, Unit 22 Newton Road, Lowton, Warrington, England, WA3 2AP.",
      "They do not cover the ordinary Xero connection, which has its own separate draft and stays switched off, and they are not the broader Emerald Rock OS privacy policy. Accepting this text is not acceptance of either, and accepting either would not be acceptance of this text.",
      "The pilot is limited by server settings to one named person's account, one named business in Emerald Rock OS and one named Xero organisation, each matched by exact identifier and never by name. It works only at the one preview address registered with Xero as the callback and is refused on the published site. The named person must also be an active Owner/Admin of that business with Commercial switched on each time it is used.",
      "[Scope to be confirmed by Dan: that the pilot is for Daniel Thorpe alone, as Owner, to view Emerald Rock Consultancy's own sales invoices and payments for the purpose in section 3; how long the pilot is intended to run; and when it will be reviewed or closed.]",
      "Acceptance is personal to you, for this business and for this version only, and is recorded with the date and time. Nobody can accept on your behalf and nothing is accepted automatically.",
    ] },
    { heading: "2. What Is Read From Xero, And When", paragraphs: [
      "Xero is asked for records only when you press Read Invoices And Payments Now. There is no scheduled or background reading. After a successful read the app waits five minutes before it will ask again, and every request is counted against a daily allowance before it is sent.",
      "The read-only permissions accounting.invoices.read and accounting.payments.read are used, with offline_access so the sign-in can be kept between reads. Each read asks for sales invoices that Xero shows as authorised, sales invoices shown as paid, and authorised payments. Paid invoices and payments are requested with a modified-since cutoff of 400 days; authorised invoices are requested without one. The cutoff is a request filter, not a guarantee about the dates of the records Xero returns.",
      "Shown for each invoice in GBP: invoice number, contact name, status, invoice date, due date, total and amount outstanding; Xero's invoice identifier, amount paid and amount credited are also received. Shown for each payment against those invoices: date, the invoice number, reference and amount; Xero's payment identifier is also received. Invoices in other currencies are counted and left out.",
      "During sign-in Xero also returns the list of organisations the signing Xero user has linked to this app. It is used only to keep the named organisation, to unlink any other organisation ticked in that sign-in, and to refuse the sign-in if another organisation was already linked. The list is not stored.",
      "No invoice, payment or other financial record is created, changed, sent or deleted in Xero. The only changes the pilot makes at Xero are to this app's own connection: unlinking organisations and revoking the sign-in token.",
    ] },
    { heading: "3. Why It Is Read", paragraphs: [
      "To let the named Owner/Admin view the business's own outstanding and recently paid sales invoices inside Emerald Rock OS during a short internal trial, and to establish whether a read-only Xero connection works safely before any wider use is considered. It is used for no other purpose. Nothing from the pilot feeds Finance, the cash forecast, Xero Reconciliation, exports or reports.",
      "[Lawful basis: not yet determined. A legitimate interests assessment has been drafted for Dan's review; it is not approved and its conclusion is open. Controller/processor allocation between the company, Xero and the hosting provider also requires Dan's confirmation and qualified review. Accepting these terms is not itself a determination of lawful basis.]",
    ] },
    { heading: "4. What Is Shown And Not Saved", paragraphs: [
      "The invoices and payments Xero returns pass through the app's server to your browser and are held only in the memory of the open page. The app does not write them to its database, a cache, browser storage, a log or the audit trail, and the server's reply is marked not to be stored. Leaving the page, reloading it, changing business or pressing Clear From Screen removes them.",
      "[What the hosting provider's own infrastructure may record while the figures pass through it, such as request logs or memory, is unverified pending the provider's written reply.]",
      "Because the figures exist only on your screen, you are responsible for who can see that screen and for any screenshot, copy or print you make. The app cannot control or delete those.",
    ] },
    { heading: "5. What Is Stored", paragraphs: [
      "One sign-in record, in a table used only by the pilot: your account identifier, the business identifier, the Xero organisation's identifier, Xero's connection identifier, Xero's identifier for the Xero user who signed in, the permissions granted, the access and refresh tokens in encrypted form, and the times of sign-in, token expiry, token renewal, the last read and the last problem (with a short code for that problem). It holds no organisation name, invoice, payment, contact or amount, and the database allows at most one such record.",
      "While a sign-in is in progress: a fingerprint of the single-use sign-in state, your account identifier, the business identifier, the callback address and the times it expires and was used. A state lasts ten minutes; states more than a day old are removed when a later sign-in is started.",
      "Tokens are encrypted with AES-GCM before they are stored, using a key held as a server setting and bound to the pilot and this business, so a stored token copied elsewhere cannot be opened. Database rules give signed-in users and visitors no access of any kind to these two tables; only the app's server reads them.",
      "[The tooling used to build this app has platform-level access to the database and to server settings, which is how it applied and checked this storage. Whether and how the hosting provider's staff, support or tooling can reach the stored tokens or the key is unverified and has been raised with the provider.]",
      "In the Xero audit trail shared with the ordinary connection, one line for each pilot step (starting a sign-in, completing it, a read, a disconnect): the business identifier, your account identifier, the step, a short outcome code, the number of requests made and the time. It has no free-text field and holds no name, amount or Xero identifier. Lines cannot be changed or removed. Database rules let Owner/Admins of this business with Commercial switched on read them, and the published site uses the same database.",
      "Request counters for this business: the number of requests to Xero in each hour, and the allowance, waiting period and any block Xero asked for. Hourly counts older than 72 hours are removed when later requests are counted.",
      "Your acceptance of this text: your account identifier, the business identifier, the version, a fingerprint of the exact wording and the time. It is kept in the pilot's own table, separate from acceptances of the ordinary connection's text, and cannot be changed or removed.",
      "Server log lines written by the pilot contain a fixed message or a short outcome code only, never what Xero returned or what you sent.",
    ] },
    { heading: "6. Who Can See It, And Who Processes It", paragraphs: [
      "In the app, only the one named account, and only while it is an active Owner/Admin of the named business with Commercial switched on. Other Owner/Admins, Resource Managers, employees, clients and other businesses are refused, and away from the registered preview address the pilot is not offered and the server refuses it.",
      "Xero processes the sign-in and supplies the records. The app's server and database run on Lovable Cloud. The pilot does not sell the data or intentionally disclose it to anyone else.",
      "[The hosting provider's role, sub-processors, hosting region, whether any processing takes place outside the UK and under which safeguards, encryption at rest, backup retention and staff access are unverified. Dan reports that written enquiries were sent to the hosting provider and to Xero on 27/12/2026 and that replies are pending. This text must not be published as final while they are outstanding unless Dan decides to proceed on a recorded, time-limited basis.]",
    ] },
    { heading: "7. No AI Or Model Use", paragraphs: [
      "What the pilot reads from Xero, and anything worked out from it, is not given to River or to any other AI feature in the app, is not included in a prompt or sent to an AI model or model provider, and is not used to train, fine tune or improve a model. This is an application rule checked by tests; it is not an assurance about unverified provider or build-tooling access.",
      "Do not paste, upload or describe what the pilot shows into any AI tool, including the tools used to build this app.",
    ] },
    { heading: "8. How Long It Is Kept, And Deletion", paragraphs: [
      "The app stores no invoice or payment from the pilot, so there is none for it to delete. Original records stay in Xero and are not affected.",
      "Disconnect Pilot removes the stored sign-in and any pending sign-in, and asks Xero to unlink the organisation and to revoke the token, each attempted on its own. It works when the pilot is switched off and needs no acceptance. If Xero does not confirm, you are told, and the app must then be removed under Connected apps in Xero as well.",
      "Audit lines, your acceptance and request counters remain after a disconnect. [Retention periods for the sign-in record, audit lines, acceptances, request counters and logs are not decided and require Dan's confirmation and qualified review. Database backups may retain removed rows until they expire; backup retention is unverified with the provider.]",
    ] },
    { heading: "9. Your Responsibilities", paragraphs: [
      "Sign in only as a Xero user authorised for the named organisation, and tick only that organisation when Xero asks which to connect. Use the pilot only at the registered preview address, on a device and screen you control.",
      "Use what you see only for the purpose in section 3. Do not export, copy, screenshot or pass it on beyond what that purpose needs, and do not enter it elsewhere in Emerald Rock OS as if it had been checked.",
      "Disconnect when the trial ends, if you stop being responsible for the business's finances, or if you suspect the connection or what it shows has reached someone who should not have it; then report it as in section 11.",
    ] },
    { heading: "10. Rights And Contact", paragraphs: [
      "The records may include personal data about other people, such as a contact name on an invoice or a name in a payment reference, as well as your own account and Xero user identifiers. UK data protection law gives people rights over their personal data, including to be informed, to ask for access, correction, erasure or restriction, to object in some circumstances, and to complain to the Information Commissioner's Office.",
      "Because the pilot stores no invoice or payment, a request about that information concerns the business's records in Xero rather than a copy held here. For any privacy, data-rights, security or support enquiry about the pilot, contact dan@emeraldrockgroup.com. [Which rights apply depends on the lawful basis, which is not yet determined; how requests are handled and answered requires Dan's confirmation and qualified review.]",
    ] },
    { heading: "11. Security Incidents", paragraphs: [
      "The person responsible for incidents is the Owner, Daniel Thorpe, at dan@emeraldrockgroup.com. Dan nominated Megan Thorpe as deputy incident lead when he is unavailable; this records nomination only, not verified training or guaranteed availability. Xero developer terms clause 15 requires immediate notification, in any event within 24 hours of discovery, to api@support.xero.com with incident details and a containment/mitigation plan. Xero's security guidance requires immediate notification of a breach or possible breach to api@xero.com.",
      "Separately, ICO guidance requires notification of a notifiable personal data breach without undue delay and within 72 hours of awareness, unless it is unlikely to risk people's rights and freedoms, and all personal data breaches must be documented. The Xero deadline is separate and shorter. [Case-specific risk assessment and adoption of the incident procedure require qualified review.]",
    ] },
    { heading: "12. Changes And Withdrawing", paragraphs: [
      "Any change to this wording is a new version with a new fingerprint. The pilot then cannot be used until you have read and accepted the new version; an earlier acceptance counts for nothing. A version published for this business does not apply to any other business or to the ordinary Xero connection.",
      "You can stop at any time by pressing Disconnect Pilot in Settings > Xero. The record that you accepted this version remains as history.",
    ] },
  ],
};

/** The exact text a person accepts, in one fixed form. The scope line is part of it, so it can never equal the ordinary text. */
export function xeroPilotPolicyText(policy: XeroPilotPolicy = XERO_PILOT_POLICY): string {
  return [`[scope: ${policy.scope}]`, `${policy.title} (version ${policy.version})`, ...policy.sections.flatMap((s) => [s.heading, ...s.paragraphs])].join("\n\n");
}
export async function xeroPilotPolicySha256(policy: XeroPilotPolicy = XERO_PILOT_POLICY): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(xeroPilotPolicyText(policy))));
  return Array.from(d, (b) => b.toString(16).padStart(2, "0")).join("");
}
/** Items still open in the wording. A text with any of these is not ready to publish. */
export const xeroPilotPolicyOpenItems = (policy: XeroPilotPolicy = XERO_PILOT_POLICY): string[] =>
  policy.sections.flatMap((s) => s.paragraphs.flatMap((p) => [...p.matchAll(/\[[^\]]+\]/g)].map((m) => `${s.heading}: ${m[0].slice(0, 80)}`)));

/** What the pilot's own database function answers, as the signed-in person, for one business. */
export interface PilotPolicyGate { scope: string | null; policyVersion: string | null; contentSha256: string | null; assented: boolean; assentedAt: string | null }
export type PilotAssentProblem = "XERO_PILOT_POLICY_STORE_MISSING" | "XERO_PILOT_POLICY_DRAFT" | "XERO_PILOT_POLICY_UNPUBLISHED" | "XERO_PILOT_ASSENT_REQUIRED";
/**
 * Whether the pilot text is published for this business exactly as written here. Refuses a text that is not the
 * pilot's (wrong scope or a version without "pilot-"), a draft, wording with open items, and anything the pilot's own
 * store does not list as current for this business.
 */
export function pilotPublicationProblem(policy: XeroPilotPolicy, sha256: string, gate: PilotPolicyGate | null): Exclude<PilotAssentProblem, "XERO_PILOT_ASSENT_REQUIRED"> | null {
  if (!gate) return "XERO_PILOT_POLICY_STORE_MISSING";
  if (policy.scope !== XERO_PILOT_POLICY_SCOPE || !XERO_PILOT_VERSION.test(policy.version)) return "XERO_PILOT_POLICY_UNPUBLISHED";
  if (policy.status !== "published" || xeroPilotPolicyOpenItems(policy).length) return "XERO_PILOT_POLICY_DRAFT";
  if (gate.scope !== XERO_PILOT_POLICY_SCOPE || !gate.policyVersion || gate.policyVersion !== policy.version || gate.contentSha256 !== sha256) return "XERO_PILOT_POLICY_UNPUBLISHED";
  return null;
}
/** Use is allowed only when that exact published text has been accepted by this person for this business. */
export function pilotAssentProblem(policy: XeroPilotPolicy, sha256: string, gate: PilotPolicyGate | null): PilotAssentProblem | null {
  return pilotPublicationProblem(policy, sha256, gate) ?? (gate?.assented === true ? null : "XERO_PILOT_ASSENT_REQUIRED");
}
