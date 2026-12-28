# Restricted Xero Pilot (Preview Only): Privacy Notice And Internal Terms

> **PUBLISHED FOR EMERALD ROCK CONSULTANCY ONLY, ON DAN'S INSTRUCTION.** Version pilot-2026-12-27, status `published`, scope `erc-restricted-pilot`.
> For the restricted, preview-only pilot alone. It reports ERC's own lawful-basis decision; it is not legal advice and
> records no independent legal review. Publication is not use: the pilot is switched off and publishing recorded
> nobody's acceptance. It is in force for a person only once the same version and fingerprint are registered for the
> business in the pilot's own store and that person has accepted it themselves. Any edit to the wording changes the
> fingerprint and un-publishes it until the new version is registered and accepted again.
> It is separate from the ordinary connection's own notice (`full-integration-notice-and-terms.md`), which is published separately.
>
> Fingerprint of this exact wording (SHA-256): `524b0e63fbd1d568196f4d391d6dfee7510e401abe74d59dd340c035a2347372`

The text below is generated from `src/lib/xero-pilot.policy.server.ts`, which is what the app shows; a test fails if the two differ. To change the wording, edit that file and run `bun scripts/xero-pilot-policy.ts --write`.

## 1. What This Covers

This notice and these internal terms cover only the restricted, preview-only Xero pilot in Emerald Rock OS, operated by EMERALD ROCK CONSULTANCY LIMITED (ERC) for its own internal use. Company number: 16985953. Registered office: C/O Cloud Accounts Co (North West) Ltd, Automation House, Unit 22 Newton Road, Lowton, Warrington, England, WA3 2AP.

They do not cover the ordinary Xero connection, which has its own separate draft and stays switched off, and they are not the broader Emerald Rock OS privacy policy. Accepting this text is not acceptance of either, and accepting either would not be acceptance of this text.

The pilot is for one person, the Owner, Daniel Thorpe, in ERC's own business in Emerald Rock OS, reading ERC's own Xero organisation. Server settings limit it to that one account, that one business and that one Xero organisation, each matched by exact identifier and never by name. It works only at the one preview address registered with Xero as the callback and is refused on the published site. The named person must also be an active Owner/Admin of the business with Commercial switched on each time it is used.

Status when this version was published (27/12/2026): the pilot was switched off, no sign-in to Xero was possible and nothing had been read from Xero. Publishing this notice, and accepting it, do not switch the pilot on. Switching on is a separate decision by ERC, held back for the reasons in section 6.

No end date has been set for the pilot. Extending it to another person, business or Xero organisation, or changing what is read or stored, needs a new version of this notice.

Acceptance is personal to you, for this business and for this version only, and is recorded with the date and time. Nobody can accept on your behalf and nothing is accepted automatically.

## 2. What Is Read From Xero, And When

Xero is asked for records only when you press Read Invoices And Payments Now. There is no scheduled or background reading. After a successful read the app waits five minutes before it will ask again, and every request is counted against a daily allowance before it is sent.

The read-only permissions accounting.invoices.read and accounting.payments.read are used, with offline_access so the sign-in can be kept between reads. Each read asks for sales invoices that Xero shows as authorised, sales invoices shown as paid, and authorised payments. Paid invoices and payments are requested with a modified-since cutoff of 400 days; authorised invoices are requested without one. The cutoff is a request filter, not a promise about the dates of the records Xero returns.

Shown for each invoice in GBP: invoice number, contact name, status, invoice date, due date, total and amount outstanding; Xero's invoice identifier, amount paid and amount credited are also received. Shown for each payment against those invoices: date, the invoice number, reference and amount; Xero's payment identifier is also received. Invoices in other currencies are counted and left out.

During sign-in Xero also returns the list of organisations the signing Xero user has linked to this app. It is used only to keep the named organisation, to unlink any other organisation ticked in that sign-in, and to refuse the sign-in if another organisation was already linked. The list is not stored.

No invoice, payment or other financial record is created, changed, sent or deleted in Xero. The only changes the pilot makes at Xero are to this app's own connection: unlinking organisations and revoking the sign-in token.

## 3. Why It Is Read, And The Lawful Basis

Purpose: internal reconciliation. The named Owner/Admin compares, by eye, the sales invoices and payments in ERC's own Xero organisation with the work and invoices recorded in Emerald Rock OS, during a small internal trial of whether a read-only Xero connection can be run safely. It is used for no other purpose. Nothing from the pilot feeds Finance, the cash forecast, Xero Reconciliation, exports or reports.

Lawful basis: ERC confirmed on 27/12/2026, through its Owner, Daniel Thorpe, that it has assessed and documented legitimate interests as its lawful basis for this internal reconciliation. That assessment is ERC's own record and is held by ERC. This notice reports ERC's decision; it is not legal advice and it does not record an independent legal review.

ERC treats itself as the organisation responsible for this processing (the controller). How Xero and the hosting provider describe their own roles under their terms has not been separately confirmed by ERC.

## 4. What Is Shown And Not Saved

The invoices and payments Xero returns pass through the app's server to your browser and are held only in the memory of the open page. The app does not write them to its database, a cache, browser storage, a log or the audit trail, and the server's reply is marked not to be stored. Leaving the page, reloading it, changing business or pressing Clear From Screen removes them.

ERC does not know what the hosting provider's own infrastructure records while the figures pass through it, such as request logs. This is one of the open points in section 6.

Because the figures exist only on your screen, you are responsible for who can see that screen and for any screenshot, copy or print you make. The app cannot control or delete those.

## 5. What Is Stored

One sign-in record, in a table used only by the pilot: your account identifier, the business identifier, the Xero organisation's identifier, Xero's connection identifier, Xero's identifier for the Xero user who signed in, the permissions granted, the access and refresh tokens in encrypted form, and the times of sign-in, token expiry, token renewal, the last read and the last problem (with a short code for that problem). It holds no organisation name, invoice, payment, contact or amount, and the database allows at most one such record.

While a sign-in is in progress: a fingerprint of the single-use sign-in state, your account identifier, the business identifier, the callback address and the times it expires and was used.

Tokens are encrypted with AES-GCM before they are stored, using a key held as a server setting and bound to the pilot and this business, so a stored token copied elsewhere cannot be opened. Database rules give signed-in users and visitors no access of any kind to these two tables; only the app's server reads them.

The tooling used to build this app has platform-level access to the database and to server settings; that is how this storage was installed and checked. Encryption therefore does not protect the stored tokens against that route. Whether and how the hosting provider's staff or support can reach them is not known to ERC.

In the Xero audit trail shared with the ordinary connection, one line for each pilot step (starting a sign-in, completing it, a read, a disconnect): the business identifier, your account identifier, the step, a short outcome code, the number of requests made and the time. It has no free-text field and holds no name, amount or Xero identifier. Database rules let Owner/Admins of this business with Commercial switched on read these lines, and the published site uses the same database.

Request counters for this business: the number of requests to Xero in each hour, and the allowance, waiting period and any block Xero asked for.

Your acceptance of this text: your account identifier, the business identifier, the version, a fingerprint of the exact wording and the time. It is kept in the pilot's own table, separate from acceptances of the ordinary connection's text.

Server log lines written by the pilot contain a fixed message or a short outcome code only, never what Xero returned or what you sent.

## 6. Who Receives It, Where It Is Held, And What Is Not Yet Known

In the app, only the one named account can use the pilot, and only while it is an active Owner/Admin of the named business with Commercial switched on. Other Owner/Admins, Resource Managers, employees, clients and other businesses are refused, and away from the registered preview address the pilot is not offered and the server refuses it.

Recipients: Xero, which handles the sign-in and supplies the records, and Lovable, the hosting provider, on whose service (Lovable Cloud) the app's server and database run. The pilot does not sell the information or intentionally disclose it to anyone else.

Known about hosting, from checks on this project on 27/12/2026: the database's connection address was in the eu-central-1 region, which is in the European Union and outside the UK; one database serves both the preview and the published site; the preview address is served over HTTPS and refuses visitors who are not signed in to Lovable. The UK treats European Economic Area countries as providing adequate protection for transfers of personal data. The provider's documentation states that the database is backed up daily and backups are kept for roughly 14 days; ERC has not verified that.

Not known to ERC when this version was published: where the app's server code, logs, backups and server settings are processed; the provider's sub-processors; whether any processing takes place outside the UK and the European Economic Area and under which safeguards; which provider staff or tools can reach the database, logs or settings; and whether the hosting arrangement meets Xero's developer terms. ERC reports that written questions were sent to the hosting provider and to Xero on 27/12/2026 and that no reply had been received.

Restriction: for those reasons real sign-in to Xero stays switched off pending that evidence. If the answers, or anything else, make a statement in this notice materially wrong or incomplete, this version will be replaced by a new one, and the pilot cannot be used until you have read and accepted the new version.

## 7. No AI Or Model Use

What the pilot reads from Xero, and anything worked out from it, is not given to River or to any other AI feature in the app, is not included in a prompt or sent to an AI model or model provider, and is not used to train, fine tune or improve a model. This is an application rule checked by tests; it is not an assurance about provider or build-tooling access, which is described in sections 5 and 6.

Do not paste, upload or describe what the pilot shows into any AI tool, including the tools used to build this app.

## 8. How Long It Is Kept, And Deletion

Invoices and payments: not stored by the app, so there is none for it to delete. They stay on your screen until you leave or reload the page, change business or press Clear From Screen. Original records stay in Xero and are not affected.

The sign-in record is kept until you press Disconnect Pilot, or until the business or your account is removed from Emerald Rock OS. A sign-in state lasts ten minutes; used or expired states are removed when you disconnect, and states more than a day old are removed when a later sign-in is started.

Disconnect Pilot removes the stored sign-in and any pending sign-in, and asks Xero to unlink the organisation and to revoke the token, each attempted on its own. It works when the pilot is switched off and needs no acceptance. If Xero does not confirm, you are told, and the app must then be removed under Connected apps in Xero as well.

Hourly request counts older than 72 hours are removed the next time a request to Xero is counted; if no further request is made they remain until then.

Audit lines and your acceptance are kept as the record of who did what and which wording was accepted. They cannot be changed or removed through the app and no end date has been set for them; they remain after a disconnect.

Backups and provider logs are outside the app's control. Rows removed from the database may remain in the provider's backups until those expire; the only figure ERC holds for that is the provider's documented, unverified, roughly 14 days.

## 9. Your Responsibilities

Sign in only as a Xero user authorised for the named organisation, and tick only that organisation when Xero asks which to connect. Use the pilot only at the registered preview address, on a device and screen you control.

Use what you see only for the purpose in section 3. Do not export, copy, screenshot or pass it on beyond what that purpose needs, and do not enter it elsewhere in Emerald Rock OS as if it had been checked.

Disconnect when the trial ends, if you stop being responsible for the business's finances, or if you suspect the connection or what it shows has reached someone who should not have it; then report it as in section 11.

## 10. Rights, Objection And Contact

The records may include personal data about other people, such as a contact name on an invoice or a name in a payment reference, as well as your own account and Xero user identifiers. UK data protection law gives people rights over their personal data: to be informed, to ask for access, correction, erasure or restriction, and to object.

Because ERC's stated basis is legitimate interests, a person whose data is involved can object to this processing at any time. ERC must then stop unless it can show compelling legitimate grounds that override the person's interests, or needs the data for legal claims. The simplest way to act on an objection here is to stop using the pilot and disconnect it.

Because the pilot stores no invoice or payment, a request for access, correction or erasure of that information concerns ERC's records in Xero rather than a copy held here. Requests about what the pilot does store (section 5) can be made in the same way.

Contact for any privacy, data-rights, objection, security or support matter about the pilot: dan@emeraldrockgroup.com. UK data protection law generally requires a response to a rights request within one month.

Anyone can also complain to the UK regulator, the Information Commissioner's Office: ico.org.uk, helpline 0303 123 1113, Wycliffe House, Water Lane, Wilmslow, Cheshire, SK9 5AF.

## 11. Security Incidents

The person responsible for incidents is the Owner, Daniel Thorpe, at dan@emeraldrockgroup.com. Dan nominated Megan Thorpe as deputy incident lead when he is unavailable; this records nomination only, not verified training or guaranteed availability. Xero developer terms clause 15 requires immediate notification, in any event within 24 hours of discovery, to api@support.xero.com with incident details and a containment/mitigation plan. Xero's security guidance requires immediate notification of a breach or possible breach to api@xero.com.

Separately, ICO guidance requires notification of a notifiable personal data breach without undue delay and within 72 hours of awareness, unless it is unlikely to risk people's rights and freedoms, and all personal data breaches must be documented. The Xero deadline is separate and shorter. The written incident procedure for the Xero connection is still a draft and has not been formally adopted.

## 12. Changes And Withdrawing

Any change to this wording is a new version with a new fingerprint. The pilot then cannot be used until you have read and accepted the new version; an earlier acceptance counts for nothing. A material change to what is read, stored, who receives it, where it is held, the purpose or the lawful basis will always be made this way. A version published for this business does not apply to any other business or to the ordinary Xero connection.

You can stop at any time by pressing Disconnect Pilot in Settings > Xero. The record that you accepted this version remains as history.
