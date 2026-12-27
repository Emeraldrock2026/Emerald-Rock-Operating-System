# Xero Connection: Privacy Notice And Terms Of Use

> **DRAFT FOR DAN'S REVIEW - NOT IN FORCE.** Version 2026-12-27, status `draft`.
> This wording is a proposal. It is not legal advice, has not been reviewed by a solicitor, does not claim that the
> app meets UK GDPR or Xero's requirements, and has been accepted by nobody. The app shows it only under a
> "Draft For Review" banner and the server refuses to record acceptance while the status is `draft`.
> Items in [square brackets] are unresolved and must be settled before it is published.

The text below is generated from `src/lib/xero/policy.ts`, which is what the app shows; a test fails if the two differ.

## 1. Who This Applies To

This notice and these terms apply to the read-only Xero connection in Emerald Rock OS, operated by Emerald Rock Consultancy Ltd for its own internal use. [Registered office and company number to be confirmed.]

The connection can be made, used and removed only by an active Owner/Admin of the business with Commercial switched on. Accepting these terms is personal to you and to this business, and is recorded with the date and time.

## 2. What Is Read From Xero

Only two kinds of record are read, using the read-only permissions accounting.invoices.read and accounting.payments.read (with offline_access so the connection stays signed in): sales invoices in GBP that Xero shows as authorised or paid, and authorised payments against those invoices.

For each invoice: Xero's invoice identifier, invoice number, contact name, status, invoice date, due date, total, amount paid, amount credited and amount due. For each payment: Xero's payment identifier, the invoice it belongs to, date, amount and reference.

Also kept: the name and identifier of the Xero organisation you choose, Xero's identifier for the Xero user who authorised the connection, the permissions granted, and the dates of authorisation and of each refresh.

Nothing is created, changed, sent or deleted in Xero. Bank transactions, bills, payroll, contacts' addresses, attachments and line items are not requested.

## 3. Why It Is Read

To let an Owner/Admin compare Xero's sales invoices with invoices recorded by hand in Emerald Rock OS, and to follow chosen outstanding balances in the 13-week cash forecast. It is used for no other purpose.

## 4. Who Can See It

Only active Owner/Admins of this business with Commercial switched on. Resource Managers, employees, clients and other businesses on the system cannot see it; this is enforced in the database, not only on screen.

The sign-in tokens Xero issues are encrypted before they are stored and cannot be read by any signed-in user.

## 5. No AI Or Model Use

Data read from Xero, and any figure worked out from it, is never given to River or to any other AI feature, is never included in a prompt or sent to an AI model or model provider, and is never used to train, fine tune or improve a model.

## 6. Where It Is Held And Who Processes It

The data is held in the Emerald Rock OS database on Lovable Cloud. [Hosting region, sub-processors, encryption at rest, backup retention and provider staff access to be confirmed in writing by the provider; see the hosting evidence note. This section must not be published until they are.]

It is not sold, and is not shared with any other third party.

## 7. How Long It Is Kept, And Deletion

Each refresh replaces the previous copy in full. Paid invoices and payments are read for the last 400 days only.

When the connection is disconnected, the tokens, the copy of invoices and payments and the Xero balances chosen for the cash forecast are deleted, and Xero is asked to remove the connection. Invoices, receipts and cash figures you recorded yourself are not affected. A minimal record of who connected, refreshed and disconnected, and when, is kept without names, amounts or Xero identifiers. [Subject to Dan's approval of the deletion rule; database backups may hold deleted data until they expire, period to be confirmed by the provider.]

## 8. Your Responsibilities

Connect only the Xero organisation that belongs to this business, and only if you are authorised to do so. Do not export or pass on the Xero data seen here outside the business. Disconnect if you stop being responsible for the business's finances.

Tell the person responsible for incidents straight away if you suspect that the connection or its data has been accessed by someone who should not have it.

## 9. Security Incidents

The person responsible for incidents is the Owner, Daniel Thorpe. [Operational contact email to be confirmed.] The incident procedure requires Xero to be told immediately, and in any event within 24 hours of discovery, and sets out when affected people and regulators are told. [UK GDPR reporting steps to be verified separately.]

## 10. Changes And Withdrawing

If this text changes, a new version is issued and the connection cannot be used again until an Owner/Admin has accepted the new version. You can withdraw at any time by disconnecting in Settings > Xero. [Support and data-rights contact to be confirmed.]

---

## Unresolved Before Publishing

1. Registered office and company number of Emerald Rock Consultancy Ltd.
2. Operational contact email for incidents (responsible role: Owner, Daniel Thorpe).
3. Support and data-rights contact.
4. Hosting: region, sub-processors, encryption at rest, backup retention, provider staff access (see `../hosting-evidence.md`).
5. Dan's decision on the disconnect deletion rule (section 7) and how long backups may hold deleted data.
6. UK GDPR position (lawful basis, whether invoice contact names are personal data in practice, ICO reporting steps), to be verified separately.
7. Legal review of the whole text.

## Publishing (A Separate, Approved Step)

1. Settle the items above and edit `src/lib/xero/policy.ts`; set a new `version` and `status: "published"`.
2. With the proposed database controls applied, record that version and its fingerprint in `xero_policy_versions` (service role only).
3. Fingerprint (SHA-256) of this draft wording, for reference only: `c250da6e383f96a70ada241c4d8dfcbd9f6b160a1dc12fbbcc60aa960f60d9b3`.
4. Any later change of wording needs a new version, which withdraws every earlier acceptance.
