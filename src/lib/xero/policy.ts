/**
 * The privacy notice and terms a person must accept before using the ordinary, ongoing read-only Xero connection, as
 * one versioned text. It describes the full integration: a stored copy, Xero Reconciliation and chosen balances in
 * the cash forecast. It is separate from the restricted preview trial's notice, which has its own wording, version
 * names, storage and acceptances; accepting either never counts for the other.
 *
 * STATUS: PUBLISHED ON DAN'S INSTRUCTION (28/12/2026), version 2026-12-27-3, exactly as he reviewed it. It reports
 * ERC's own lawful-basis decision; it is not legal advice and records no independent legal review. Publication is not
 * acceptance and not use: it counts for a person only once that person has accepted this exact version themselves, and
 * the connection stays off until it is separately released. The same version and fingerprint are recorded once in the
 * database. ANY change to the wording changes the fingerprint and un-publishes it: the database row would no longer
 * match, so give changed wording a new version and a new approval. A test pins the published fingerprint.
 */
export type XeroPolicyStatus = "draft" | "awaiting-approval" | "published";
export interface XeroPolicySection { heading: string; paragraphs: string[] }
export interface XeroPolicy { version: string; status: XeroPolicyStatus; title: string; sections: XeroPolicySection[] }

export const XERO_POLICY: XeroPolicy = {
  version: "2026-12-27-3",
  status: "published",
  title: "Xero Connection (Read-Only, Ongoing): Privacy Notice And Terms Of Use",
  sections: [
    { heading: "1. What This Covers", paragraphs: [
      "This notice and these terms cover the ongoing, read-only Xero connection in Emerald Rock OS: Settings > Xero, Finance > Xero Reconciliation and the Xero balances you choose to follow in the 13-week cash forecast. It is operated by EMERALD ROCK CONSULTANCY LIMITED (ERC) for its own internal use. Company number: 16985953. Registered office: C/O Cloud Accounts Co (North West) Ltd, Automation House, Unit 22 Newton Road, Lowton, Warrington, England, WA3 2AP.",
      "They are not the broader Emerald Rock OS privacy policy. They are also separate from the notice for the restricted preview trial of Xero, which reads figures to the screen and stores none of them. That trial has its own wording, versions and record of acceptance. Accepting this text is not acceptance of the trial's, and accepting the trial's is not acceptance of this text.",
      "The connection is limited to one account (the Owner, Daniel Thorpe), ERC's own business in Emerald Rock OS and ERC's own Xero organisation. Two separate records must agree: server settings holding the exact identifiers of that account, business and organisation, and the database's own record of the verified owner of the business. The app's server refuses signing in to Xero, confirming the organisation and refreshing for any other person, business or organisation, and for everyone if any of those identifiers is missing. The named person must also be an active Owner/Admin of the business with Commercial switched on each time.",
      "These are rules in the app and its database. They are not a statement about the hosting provider or the tooling used to build the app, whose access is described in sections 4 and 5.",
      "Status when this version was prepared (27/12/2026): the connection was switched off, no sign-in to Xero was possible, nothing had been read from Xero and nothing from Xero was stored. Publishing this notice, and accepting it, do not switch the connection on. Switching on is a separate decision by ERC.",
      "Acceptance is personal to you, for this business and for this version only, and is recorded with the date and time. The app has no feature that accepts for you or on your behalf, and the database refuses to record an acceptance for anyone other than the verified owner of the business.",
    ] },
    { heading: "2. What Is Read From Xero, And When", paragraphs: [
      "The app asks Xero for records only when you press Refresh From Xero. It contains no scheduled or background reading. After a successful refresh the app waits five minutes before it will ask again, one refresh makes at most 50 requests, and every request is counted against a daily allowance before it is sent.",
      "The read-only permissions accounting.invoices.read and accounting.payments.read are used, with offline_access so the sign-in can be kept between refreshes. Each refresh asks for sales invoices that Xero shows as authorised, sales invoices shown as paid, and authorised payments. Paid invoices and payments are requested with a modified-since cutoff of 400 days; authorised invoices are requested without one. The cutoff is a request filter, not a promise about the dates of the records Xero returns.",
      "Kept for each sales invoice in GBP: Xero's invoice identifier, invoice number, contact name, status, invoice date, due date, total, amount paid, amount credited and amount due. Kept for each authorised payment against those invoices: Xero's payment identifier, the invoice it belongs to, date, amount and reference. Invoices in other currencies are counted and left out, not converted. Draft, voided and deleted invoices, bills and credit notes on their own are not kept.",
      "The app does not request or keep bank transactions, bills, payroll, contact addresses, emails or phone numbers, attachments or invoice line items.",
      "During sign-in Xero also returns the organisations the signing Xero user has linked to this app. The names and identifiers of those ticked in that sign-in are held until you confirm the organisation, and are then cleared. Only ERC's verified organisation can be confirmed. Another organisation first linked in that sign-in is unlinked from this app; one that was already linked before it is left exactly as it was and is never read.",
      "The app asks Xero for read permissions only and sends no request that creates, changes, sends or deletes an invoice, payment or other financial record in Xero. The only changes it asks Xero to make are to this app's own link: unlinking an organisation and revoking the sign-in.",
    ] },
    { heading: "3. Why It Is Read, And The Lawful Basis", paragraphs: [
      "Purpose: internal reconciliation. An Owner/Admin compares the sales invoices and payments in ERC's own Xero organisation with the invoices recorded in Emerald Rock OS; sees what Xero says is outstanding, overdue and falling due, by age and by customer; sees where the two sets of records differ; and follows chosen outstanding balances in the 13-week cash forecast. The app uses it for nothing else; what a person does with what they see is covered in section 8.",
      "Lawful basis: ERC confirmed on 27/12/2026, through its Owner, Daniel Thorpe, that it has assessed and documented legitimate interests as its lawful basis for internal reconciliation. That assessment is ERC's own record and is held by ERC. This notice reports ERC's decision; it is not legal advice and it does not record an independent legal review.",
      "ERC treats itself as the organisation responsible for this processing (the controller). How Xero and the hosting provider describe their own roles under their terms has not been separately confirmed by ERC.",
    ] },
    { heading: "4. What Is Stored", paragraphs: [
      "The copy: the invoice and payment details listed in section 2, from the most recent successful refresh only, with the time of that refresh, how many invoices and payments it held, how many invoices in other currencies were left out and the date used as the 400-day cutoff.",
      "The connection: the name and identifier of the Xero organisation, Xero's connection identifier, Xero's identifier for the Xero user who signed in, the permissions granted, your account identifier, and the times of sign-in, confirmation, the last successful refresh and the last problem (with a short code for that problem).",
      "The sign-in: the access and refresh tokens in encrypted form, with their expiry and renewal times. Tokens are encrypted with AES-GCM before they are stored, using a key held as a server setting, and each is tied to this business, so a stored token copied into another business's record fails to open. Anyone who holds both the stored value and the key could open it. Database rules give people signed in to the app no access to the tokens; within the app only its server reads them. While a sign-in is in progress the app also holds a fingerprint of the single-use sign-in state, your account identifier, the business identifier, the callback address and the times it expires and was used.",
      "Balances you choose for the cash forecast: for each chosen invoice, Xero's organisation and invoice identifiers, the invoice number, contact name, due date, total and amount outstanding when chosen, any expected date you set, who chose it and when, and who removed it and when.",
      "The Xero audit trail: one line for each step (starting a sign-in, completing it, confirming the organisation, a refresh, a disconnect, an acceptance): the business identifier, the account identifier, the step, a short outcome code, the number of requests made, the notice version where relevant and the time. It has no free-text field and holds no name, amount or Xero identifier.",
      "Request counters for this business: the number of requests to Xero in each hour, and the allowance, waiting period and any block Xero asked for.",
      "Your acceptance of this text: your account identifier, the business identifier, the version, a fingerprint of the exact wording and the time.",
      "The tooling used to build this app has platform-level access to the database and to server settings. Encryption therefore does not protect the stored tokens against that route, and the stored copy is not encrypted by the app. The log lines the connection itself writes contain a fixed message or a short outcome code only, not what Xero returned or what you sent. What the hosting platform records about requests on its own account is not known to ERC; that includes the address of the sign-in callback, which briefly carries Xero's single-use sign-in code.",
    ] },
    { heading: "5. Who Can See It, Who Receives It, Where It Is Held, And What Is Not Yet Known", paragraphs: [
      "In the app, only the verified owner of the business can sign in to Xero, confirm the organisation, refresh, disconnect, choose or remove balances for the cash forecast, or read the stored copy, the connection details, the chosen balances, the audit trail, the counters and the record of acceptance. Database rules refuse everyone else who signs in to the app: other Owner/Admins, Resource Managers, employees, clients and other businesses. No way of authorising a second person has been built; adding one would need a change to the app and a new version of this notice.",
      "Another Owner/Admin with Commercial switched on can still open the cash forecast. Theirs is worked out without anything from Xero, shows no Xero organisation, balance or payment, and says that the Xero part was withheld, so it can differ from the owner's. One rule is deliberately kept for everyone, to stop double counting: an invoice cannot be recorded by hand under a number that is already being followed from Xero. A person who types such a number is told so, which confirms that one number they already typed is followed from Xero; no amount, customer or date is shown.",
      "Recipients: Xero, which handles the sign-in and supplies the records, and Lovable, the hosting provider, on whose service (Lovable Cloud) the app's server and database run. The app sends the information to no one else. The companies the hosting provider itself relies on are not known to ERC (see below).",
      "Known about hosting, from checks on this project on 27/12/2026: the database's connection address was in the eu-central-1 region, which is in the European Union and outside the UK; one database serves both the preview and the published site; the preview address was served over HTTPS and, in the one request checked, refused a visitor who was not signed in to Lovable. ERC's understanding is that UK law currently treats European Economic Area countries as providing adequate protection for transfers of personal data; ERC has not taken advice on how that applies here. The provider's documentation states that the database is backed up daily and backups are kept for roughly 14 days; ERC has not verified that.",
      "Not known to ERC when this version was prepared: where the app's server code, logs, backups and server settings are processed; the provider's sub-processors; whether any processing takes place outside the UK and the European Economic Area and under which safeguards; which provider staff or tools can reach the database, logs or settings; whether the database is encrypted at rest; and whether the hosting arrangement meets Xero's developer terms. ERC reports that written questions were sent to the hosting provider and to Xero on 27/12/2026 and that no reply had been received.",
      "If the answers, or anything else, make a statement in this notice materially wrong or incomplete, ERC will replace this version with a new one. The app then refuses to use the connection until you have read and accepted the new version. The app cannot tell by itself that a fact has changed: issuing the new version is ERC's responsibility.",
    ] },
    { heading: "6. No AI Or Model Use", paragraphs: [
      "The app does not give data read from Xero, or any figure worked out from it, including cash forecast totals that contain a chosen Xero balance, to River or to any other AI feature in the app, does not include it in a prompt or send it to an AI model or model provider, and has no feature that uses it to train, fine tune or improve a model. This is a rule in the app's code, checked by tests. It is not an assurance about what the hosting provider or the build tooling can reach or do, which is described in sections 4 and 5 and is not fully known to ERC.",
      "Do not paste, upload or describe what the connection shows into any AI tool, including the tools used to build this app.",
    ] },
    { heading: "7. How Long It Is Kept, And Deletion", paragraphs: [
      "No fixed retention period in days or months has been set. The copy is kept until one of the following happens.",
      "A successful refresh replaces the whole copy and deletes the earlier one in the same step. A refresh that fails keeps the earlier copy unchanged. If you do not refresh, the copy stays as it is: it is marked as old after 24 hours, and balances chosen from it stop counting in the cash forecast once it is more than 7 days old, but it is not deleted by age.",
      "Disconnect removes the copy of invoices and payments, the balances chosen for the cash forecast (including ones already removed from it), the stored tokens, any pending sign-in and the connection record, and asks Xero to unlink the organisation. The sign-in is revoked at Xero only when Xero shows that no other organisation is linked to this app, because revoking ends every link. If Xero does not confirm, you are told, and the app must then be removed under Connected apps in Xero as well. Only the verified owner can disconnect. For that person it works when the connection is switched off, when the server settings are missing and without any acceptance.",
      "Disconnect does not delete anything in Xero, and does not remove invoices, receipts, drafts, bank balances or outflows that were recorded in Emerald Rock OS by hand.",
      "Kept after a disconnect: the audit trail, your acceptance and the request counters. Audit lines and acceptances cannot be changed or removed through the app and no end date has been set for them. Hourly request counts older than 72 hours are removed the next time a request to Xero is counted; if no further request is made they remain until then. A business that holds any Xero record cannot be deleted from Emerald Rock OS through the app.",
      "A balance you remove from the cash forecast stops counting at once; a record that it was chosen and removed is kept until a disconnect.",
      "Backups and provider logs are outside the app's control. Rows removed from the database may remain in the provider's backups until those expire; the only figure ERC holds for that is the provider's documented, unverified, roughly 14 days.",
    ] },
    { heading: "8. Your Responsibilities", paragraphs: [
      "Sign in only as a Xero user authorised for ERC's organisation, and tick only that organisation when Xero asks which to connect.",
      "Use what you see only for the purpose in section 3. Do not export, copy or pass it on beyond what that purpose needs. A difference shown between Xero and Emerald Rock OS is information only: check it before changing a record in either.",
      "Disconnect if you stop being responsible for the business's finances, or if you suspect the connection or its data has reached someone who should not have it; then report it as in section 10.",
    ] },
    { heading: "9. Rights, Objection And Contact", paragraphs: [
      "The records may include personal data about other people, such as a contact name on an invoice or a name in a payment reference, as well as your own account and Xero user identifiers. UK data protection law gives people rights over their personal data: to be informed, to ask for access, correction, erasure or restriction, and to object.",
      "Because ERC's stated basis is legitimate interests, a person whose data is involved can object to this processing at any time. ERC must then stop unless it can show compelling legitimate grounds that override the person's interests, or needs the data for legal claims.",
      "The copy held here follows Xero: a correction is made in Xero and reaches the copy at the next refresh, and the copy held in the app's database is removed by disconnecting, subject to what section 7 says about backups and provider logs. Original records in Xero are ERC's accounting records and are handled there.",
      "Contact for any privacy, data-rights, objection, security or support matter about the connection: dan@emeraldrockgroup.com. UK data protection law generally requires a response to a rights request within one month.",
      "Anyone can also complain to the UK regulator, the Information Commissioner's Office: ico.org.uk, helpline 0303 123 1113, Wycliffe House, Water Lane, Wilmslow, Cheshire, SK9 5AF.",
    ] },
    { heading: "10. Security Incidents", paragraphs: [
      "The person responsible for incidents is the Owner, Daniel Thorpe, at dan@emeraldrockgroup.com. Dan nominated Megan Thorpe as deputy incident lead when he is unavailable; this records nomination only, not verified training or guaranteed availability. No private deputy email is published. As ERC read them on 27/12/2026, Xero's developer terms (clause 15) require immediate notification, in any event within 24 hours of discovery, to api@support.xero.com with incident details and a containment/mitigation plan, and Xero's security guidance requires immediate notification of a breach or possible breach to api@xero.com. Check Xero's current terms at the time; they can change.",
      "Separately, as ERC understands ICO guidance, it requires notification of a notifiable personal data breach without undue delay and within 72 hours of awareness, unless it is unlikely to risk people's rights and freedoms; high-risk breaches require affected people to be told without undue delay; and all personal data breaches must be documented. The Xero deadline is separate and shorter. The written incident procedure for the Xero connection is still a draft and has not been formally adopted.",
    ] },
    { heading: "11. Changes And Withdrawing", paragraphs: [
      "Any change to this wording is a new version with a new fingerprint. The connection then cannot be used until you have read and accepted the new version; an earlier acceptance counts for nothing. ERC undertakes to make any material change to what is read, stored, who can see it, who receives it, where it is held, the purpose or the lawful basis in this way; the app enforces reacceptance of new wording but cannot enforce that undertaking.",
      "The verified owner can stop at any time by disconnecting in Settings > Xero. The record that you accepted this version remains as history.",
    ] },
  ],
};

/** Items still open in the wording. A text with any of these is not ready to publish. */
export const xeroPolicyOpenItems = (policy: XeroPolicy = XERO_POLICY): string[] =>
  policy.sections.flatMap((s) => s.paragraphs.flatMap((p) => [...p.matchAll(/\[[^\]]+\]/g)].map((m) => `${s.heading}: ${m[0].slice(0, 80)}`)));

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
  if (policy.status !== "published" || xeroPolicyOpenItems(policy).length) return "XERO_POLICY_DRAFT";
  if (!gate.policyVersion || gate.policyVersion !== policy.version || gate.contentSha256 !== sha256) return "XERO_POLICY_UNPUBLISHED";
  return gate.assented ? null : "XERO_ASSENT_REQUIRED";
}
