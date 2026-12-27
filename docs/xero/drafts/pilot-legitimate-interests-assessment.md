# Legitimate Interests Assessment: Restricted Xero Pilot (Preview Only)

> **Update 27/12/2026 (later the same day):** Dan confirmed that "ERC has assessed and documented legitimate interests
> for internal reconciliation". That assessment is ERC's own record, held by ERC; **this file is not that record**
> unless Dan adopts it, and it certifies nothing. The published pilot notice reports ERC's decision. The open findings
> in section 4 below are unchanged by that confirmation except item 1, and remain reasons real sign-in stays locked.
>
> **WORKING DRAFT - NOT APPROVED, NO CONCLUSION REACHED HERE.** Prepared 27/12/2026 as a working document for
> Dan to edit. It is not legal advice and has not been reviewed by a solicitor or data protection adviser. It does not
> establish that legitimate interests is the lawful basis, or that any lawful basis applies; that decision is Dan's,
> with qualified review. Statements about what the software does are taken from the code and its checks as of this
> date (see `docs/xero/pilot.md`); everything about Xero, the hosting provider and the law is marked where unverified.
> Lines beginning **Dan:** are for Dan to complete or strike out.

Structure follows the ICO's three-part test (purpose, necessity, balancing). It covers only the restricted pilot
described in `docs/xero/drafts/pilot-notice-and-terms.md`, not the ordinary Xero connection or any other part of
Emerald Rock OS.

## 0. Summary Of The Processing

| | |
|---|---|
| Who decides the purpose and means | Proposed: EMERALD ROCK CONSULTANCY LIMITED (company 16985953). **Unresolved:** controller/processor allocation between ERC, Xero and the hosting provider. |
| Who uses it | One named account (intended: Daniel Thorpe, Owner), enforced by exact account id, plus an active Owner/Admin role with Commercial on at each use. |
| What is read | From one named Xero organisation, on a manual press only: authorised and paid sales invoices (number, contact name, status, dates, total, paid, credited, outstanding, Xero's invoice id) and authorised payments (date, amount, reference, Xero's payment and invoice ids). GBP only is shown. |
| Personal data likely present | Contact names where a customer is an individual or sole trader, or where a business name contains a person's name; names or other details typed into payment references; the user's own account id and Xero user id. No special category data is expected, but free-text references are not controlled by the app. |
| What is kept by the app | No invoice or payment. Kept: one sign-in record (ids, permissions, encrypted tokens, times, a short problem code); short-lived pending sign-in records (a hash, ids, callback address, times); audit lines (ids, step, outcome code, request count, time); hourly request counts; the user's acceptance of the notice. |
| Where it runs | The app's server and database on Lovable Cloud; the user's browser. **Unverified:** region, sub-processors, transfers outside the UK, provider staff access, backups. |
| AI | None. An application rule, covered by tests, keeps Xero-derived data out of River and other AI features. |

**Dan:** confirm or correct this description, in particular who the user is and which Xero organisation is meant.

## 1. Purpose Test: Is There A Legitimate Interest?

**Interest proposed.** ERC has an interest in its director seeing the company's own outstanding and recently paid
sales invoices alongside the work recorded in Emerald Rock OS, and in testing on a very small scale whether a
read-only link to its accounting system can be operated safely before deciding whether to use one more widely.

**Whose interest.** ERC's own commercial interest (cash visibility, checking that invoiced work is being paid). A
secondary interest is risk reduction: trying the connection with one user, no stored copy and no automation should
reveal problems before anything larger is built on it.

**Benefits if it goes ahead.** Fewer manual look-ups between two systems for one person; evidence about whether the
connection, its limits and its safeguards behave as designed.

**If it does not go ahead.** Dan continues to look at the same invoices directly in Xero, to which he already has
access. Nothing is lost except convenience and the test evidence.

**Is the purpose lawful and specific?** Viewing a company's own sales ledger for credit control is an ordinary
business activity. **Unresolved:** whether the "testing a connection" element is specific enough on its own, and
whether it should be stated as time-limited.

**Dan:** state the purpose in your own words; state how long the pilot should run and what would count as finished.
**Dan:** confirm no other purpose is intended (for example reporting to others, reconciliation, forecasting).

## 2. Necessity Test: Is This Processing Needed For That Purpose?

**Does the processing help achieve the purpose?** Yes for viewing invoices in one place; yes for testing the
connection, since only a real sign-in exercises Xero's consent screen, limits and revocation.

**Is it proportionate?** Factors for: one user; one organisation; read-only permissions; manual reads only; nothing
financial stored; five-minute spacing and a daily request allowance; disconnect always available. Factors against:
the same person can already see the same data in Xero, so the viewing benefit is marginal; the processing adds a new
route (app server, hosting provider, browser page) through which the data passes.

**Alternatives considered.**

| Alternative | Meets the purpose? | Why chosen or not |
|---|---|---|
| Keep looking in Xero only | Viewing: yes. Testing: no. | The least intrusive option. It should be preferred if the testing purpose is not judged worthwhile. |
| Xero's Demo Company instead of the real organisation | Testing: largely. Viewing real invoices: no. | Involves no real customer data. The earlier project decision was that the real organisation must not be the first thing connected; Dan has asked Xero whether a Demo Company test is permitted and the reply is pending. **Unresolved:** why the real organisation is needed first. |
| Manual CSV export from Xero, viewed outside the app | Viewing: yes. Testing: no. | Creates a file copy on a device, which the pilot avoids. |
| The ordinary connection (stored copies, cash forecast) | Yes | More intrusive: stores invoice and payment copies in a database shared with the published site. Kept switched off. |
| Pilot with fewer fields (for example, no contact name or reference) | Partly | Would remove most personal data from what is shown. Not built. **Unresolved:** whether contact name and payment reference are needed for the purpose; if not, they should be removed before use. |
| Pilot limited to authorised (unpaid) invoices only | Partly | Would avoid reading up to 400 days of paid invoices and payments. Not built. **Unresolved:** whether paid history is needed. |

**Dan:** say whether the Demo Company route was ruled out and why; say whether contact names, payment references and
paid history are needed. If any is not needed, the least intrusive design is to remove it before the pilot runs.

## 3. Balancing Test: Do People's Interests Override ERC's?

### 3.1 Nature Of The Data

Business invoicing data. Personal data is incidental (names of individuals who are customers or appear in
references). Not expected: special category data, criminal offence data, children's data. Financial details of
individuals are limited to what an invoice or reference shows (amounts owed to ERC, payment dates).

### 3.2 Reasonable Expectations

- ERC's customers would expect ERC's director to see invoices ERC issued to them and whether they are paid.
- They may not expect those details to pass through an additional internally built application and its hosting
  provider. **Unresolved:** whether ERC's existing customer-facing privacy information covers use of internal
  business systems and their providers. The pilot notice is shown only to the internal user, not to customers.
- The user (Dan) is informed by the pilot notice and must accept it personally before use.

### 3.3 Likely Impact And Risks

| Risk | Likelihood (proposed) | Severity (proposed) | Evidence and mitigation in place | Residual / unresolved |
|---|---|---|---|---|
| Someone other than the named user reads invoices through the pilot | Low | Medium | Exact-id allowlist for person, business and organisation; role check in the database at each use; preview address only; refused on the published site; tests cover other owner, other business, other address. | Depends on the security of Dan's sign-in to the app and to Xero, which the pilot does not strengthen. |
| Stored sign-in tokens are obtained and used to read the Xero organisation | Low | High | Tokens encrypted (AES-GCM) with a key held as a server setting and bound to the pilot and business; table has no access for signed-in users; read-only permissions limit what a token can do; disconnect revokes. | **The build tooling has platform-level access to the database and to server settings**, so encryption does not protect against that route. Provider staff access is unverified. Raised with the provider; no reply yet. |
| Invoice data retained somewhere unintended | Low to medium | Medium | App code stores, caches and logs none of it; reply marked no-store; held in page memory only; tests check browser storage and the absence of writes. | Provider request logging, memory and backups are unverified. Screenshots, copies and browser extensions on the user's device are outside the app's control. |
| The sign-in reaches a second Xero organisation | Low | High | Only the named organisation is kept; others ticked are unlinked; sign-in refused and revoked if another organisation was already linked; every read names only the pinned organisation. | Confirm in Xero, before use, that no other organisation is linked to this app. |
| Data passes to an AI model | Low | High (Xero terms) | Application rule and tests keep Xero sources out of AI code. | Not an assurance about provider or build-tool access; the user is told not to paste what is shown into any AI tool. |
| Data is processed outside the UK without appropriate safeguards | Unknown | Medium | None evidenced. | **Unverified:** hosting region, sub-processors, transfer mechanism. Cannot be assessed until the provider replies. |
| Xero's developer terms are breached (for example the "no shared hosts" condition) | Unknown | Medium to high for ERC | Enquiries sent to Xero and the provider (per Dan, 27/12/2026). | Replies pending. A contractual risk to ERC rather than a risk to individuals, but relevant to whether to proceed. |
| Preview and published site share one database | Certain (by design) | Low for the pilot | The pilot stores no financial data; its tables are unreadable by any signed-in user; audit lines hold codes and counts only. | Audit lines and request counts are readable by Owner/Admins with Commercial on through the published site too. |
| Incident not handled within Xero's 24 hours or the ICO's 72 hours | Low | Medium | Draft incident procedure; named lead and nominated deputy. | Procedure not adopted; deputy's training and availability not verified. |

**Dan:** review the proposed likelihood and severity entries; they are suggestions, not findings.

### 3.4 Safeguards And Individuals' Control

- Minimisation: nothing financial stored; manual reads; one user; GBP sales invoices and payments only.
- Transparency: internal notice to the user. **Unresolved:** whether, and how, customers should be told (ERC's
  general privacy information).
- Rights: because no copy is held, access, correction and erasure requests concern ERC's Xero records. If legitimate
  interests is relied on, individuals have a right to object; **unresolved:** how an objection would be received and
  acted on (contact: dan@emeraldrockgroup.com) and within what time.
- Opt-out: not offered to customers. Withdrawal by the user: Disconnect Pilot, always available.
- Retention: **not decided** for the sign-in record, audit lines, acceptances, request counts or logs.

### 3.5 Provisional View (Not A Conclusion)

Arguments that the balance may favour ERC: the data is ERC's own business information that the same person already
sees; very small scale; no stored copy; strong application-level restrictions; easy to stop.

Arguments against, or reasons it cannot yet be concluded: the viewing benefit is marginal because a less intrusive
route exists (Xero itself, or a Demo Company for testing); hosting location, provider access and backups are
unverified; build-tool access to tokens and key is a known gap; retention is undecided; customers have not been told.

**Dan:** record your decision here, with date, and who reviewed it: proceed / proceed with changes / do not proceed.
If another lawful basis is preferred, record which and why, and this assessment should be marked superseded.

## 4. Unresolved Findings (Must Be Closed Or Knowingly Accepted Before Use)

1. Lawful basis: decided by ERC (legitimate interests, per Dan 27/12/2026) in its own documented assessment; this working draft is not reviewed or approved, and no independent legal review is recorded.
2. Controller/processor allocation and the contracts that apply (Xero developer terms; hosting provider terms) not confirmed.
3. Hosting region, sub-processors, any transfer outside the UK and its safeguards, encryption at rest, backup retention, request logging and provider staff access: unverified, replies pending.
4. Build tooling has platform-level access to the database and server settings, including where encrypted tokens and their key are held.
5. Whether the real organisation may be connected before a Demo Company test; Xero's reply pending.
6. Whether contact name, payment reference and paid history are necessary; if not, remove before use.
7. Retention periods for sign-in record, audit lines, acceptances, request counts and logs.
8. Whether customers need to be informed, and how objections and other rights requests are handled.
9. Incident procedure not adopted; deputy readiness not verified.
10. Pilot duration and review date not set.

## 5. Record

| | |
|---|---|
| Prepared | 27/12/2026, as a draft for review |
| Reviewed by | **Dan:** name and role of any qualified reviewer |
| Decision and date | **Dan:** |
| Next review | **Dan:** date, or the event that triggers one (for example a new notice version, a provider reply, any change to what is read or stored) |
