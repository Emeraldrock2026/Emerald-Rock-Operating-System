# Xero Connection: Hosting Evidence (27/12/2026)

Xero's security requirements for developers say: "don't use shared hosts, as there's a chance that other users will
be able to access your Xero API credentials ... or ... the data once it arrives in your database", and its terms
(clause 15) require security measures to be documented in writing. This note separates what has been **shown** from
what the provider's general documentation **states** and what is **unresolved**. General documentation is not treated
as enough to meet Xero's hosting condition. Nothing here is a claim of compliance or of Xero's approval.

The linked [Xero security page](https://developer.xero.com/partner/security-requirements-for-developer-partners)
and [developer terms](https://developer.xero.com/xero-developer-platform-terms-conditions) were re-read on
27/12/2026 for the draft update. Clause 15 requires written security measures and immediate notification,
no later than 24 hours from discovery. The security page requires immediate notification of possible breaches.
No provider response or independent hosting assessment has been obtained. The observations below are dated
evidence from earlier checks, not fresh infrastructure verification during the draft-only update.

## Shown By Checks On This Project

| Fact | How it was checked |
|---|---|
| The preview address serves only over HTTPS with strict transport security; plain http redirects to https | Request to the preview address, 27/12/2026 |
| The preview address refuses visitors who are not signed in to Lovable (401) | Same request |
| The published address has a different host name from the preview | Project settings |
| The database pooler address is in `eu-central-1` (an EU region, **not the UK**) | Backend project information, 27/12/2026 |
| The backend is managed by Lovable; one instance serves both preview and the published app | Backend project information |
| All ten existing Xero tables have row security on; tokens and sign-in states are unreadable to every signed-in user; no table is writable by signed-in users; none is in a realtime publication | Read-only queries on the live database, 27/12/2026 |
| The live database holds no Xero connection, token, copy or cash choice | Read-only existence checks, 27/12/2026 |
| Xero secrets are read only in server code; the browser bundle has setting names (shown as setup help) but no values | Code search and tests |
| Tokens are encrypted by the app (AES-256-GCM, bound to the business) before storage | Tests in `src/lib/xero/oauth.test.ts` |
| The build environment used to develop this project can see that the Xero secrets exist (presence checks pass there) | Presence checks, values never printed |

## Stated In Lovable's Documentation (Not Independently Verified)

- Each project using the built-in backend has its own isolated database; one project cannot read another's.
- Secrets belong to one project, are encrypted, write-only in the interface, and injected into its backend at runtime.
- One database backup a day, kept for roughly 14 days; backups cover database structure and data, not secrets.
- A changed secret reaches the preview at once and the published app at its next publish.
- The region is fixed when the backend is created and can be seen under Database > Manage > Settings > Database location.
- Lovable's project tools can read the database under the project's "Read database" permission (default: always allow).

## Unresolved: Needs The Provider's Written Answer

The documentation checked does not state these. Each is a question to put to Lovable (and through it, the underlying
database and hosting providers), with the answer kept on file:

1. **Tenancy.** Is this project's database a dedicated instance or shared infrastructure? What separates it (compute, storage, network, credentials) from other customers' projects? Is the server runtime that holds the secrets shared with other customers' code, and how is it isolated?
2. **Encryption at rest.** Are the database, its backups and stored secrets encrypted at rest? With what, and who holds the keys?
3. **Backups.** Exact retention; where backups are held; whether deleted rows persist in backups and for how long; who can restore.
4. **Region and transfers.** Confirm the database region and whether any data, backup, log or secret is stored or processed outside the UK/EU. List sub-processors.
5. **Staff and support access.** Which Lovable (and sub-processor) staff can read this project's database, logs or secrets, under what authorisation, and is that access logged and reviewable by us?
6. **Build workspace access.** What can the AI build agent and its sandbox read (database rows, secret values, logs)? Can that access be switched off or limited for this project, and is it logged? Who else in the Lovable workspace can open this project, its secrets or its database?
7. **Preview and production.** Can preview and published use separate databases and separate secrets? If not, what stops a preview-only change from affecting production data?
8. **Logs.** Do platform request logs or analytics record query strings (the Xero callback carries a one-time code), request bodies or response bodies? Retention and access?
9. **Assurance.** Current independent reports or certifications (for example SOC 2 Type II, ISO 27001) covering Lovable Cloud and the underlying providers; date and scope.
10. **Breach notification.** How and how quickly Lovable tells a customer of a security incident affecting their project; the contact route.
11. **Deletion.** What happens to data, backups and secrets when a project or workspace is deleted, and how long it takes.

## Unresolved: Needs Xero's Answer

1. Whether Lovable Cloud, as described in the provider's answers above, satisfies "don't use shared hosts" for a single-organisation app used only by EMERALD ROCK CONSULTANCY LIMITED.
2. Whether a privacy policy shown inside the signed-in app is enough, or whether it must be on a public website.
3. Confirmation of the free-plan limits applied to this app (documentation read 27/12/2026: 60 calls a minute, 1,000 a day per connected organisation, 5 at once, Retry-After on excess).
4. Whether a second Xero app or the Demo Company may be used for testing under the single-organisation plan (see the test plan in `README.md`).

## Consequences For Design Already Made

- Because preview and production share one database and secrets, the release gate is enforced on the server and is off unless a setting is added deliberately; `preview-uat` opens previews only.
- Because the region is the EU, the draft privacy notice leaves the hosting section unresolved rather than stating a location.
- Because the build environment can see the secrets, question 6 must be answered before real financial data is connected.

## Resolved Versus Still Outstanding

- Dan approved migration 0118 and the future disconnect purge; the exact migration was applied on 27/12/2026.
  This is application scope approval, not verification of hosting or legal compliance.
- Local imported copies, selections, contact links and tokens are purged on disconnect; independent OS records,
  metadata-only audit, acceptances and counters remain. Original Xero financial records are never deleted.
- Backup expiry, provider/log deletion, restoration handling and upstream revocation confirmation remain separate
  requirements. Local purge does not prove any of them.
- The broader no-AI-access rule is approved; it does not demonstrate that provider/build-agent access can be
  excluded. Require written evidence before holding Xero data in that environment.

## Ready-To-Send Lovable Enquiry — Not Sent

**Subject: Project-specific hosting/security evidence before a read-only Xero connection**

We operate EMERALD ROCK CONSULTANCY LIMITED (16985953) and are assessing a read-only Xero integration in our
existing Emerald Rock OS project. Xero is disabled; no organisation data is connected. Please provide written,
project-specific evidence, not general marketing assurances, addressing:

1. Dedicated versus shared compute/database/storage/runtime; tenant and cross-project network/credential isolation,
   including other customers, workspace members, staff and sub-processors. How is shared-host credential/data exposure prevented?
2. Encryption of database, backups and secrets at rest/in transit, key custody and privileged access auditing.
3. Confirm actual region and all data/log/backup/secret processing locations, transfers and sub-processors.
4. What preview and the AI build agent/sandbox can access: rows, secret values and logs; controls to prevent Xero data
   or derived cash figures reaching models/tools/training, and auditable restrictions on workspace/support access.
5. Whether preview and production can have separate databases/secrets; otherwise the controls preventing development
   from reading or changing production records. Our current project shares one backend.
6. Backup/log retention, query-string/body capture (OAuth codes), deletion after disconnect/project deletion,
   restoration permissions and prevention of restored tokens/data reappearing after purge.
7. Incident detection, evidence preservation, customer notification timing/channel and processor duties that allow
   us to meet Xero's immediate/24-hour and UK GDPR notifiable-breach deadlines. Relevant scoped assurance reports
   and contractual data-processing safeguards.

Please identify what can be verified for this project, what needs configuration and any unmet requirement. No
credentials or financial payloads are attached. We will give the resulting hosting description to Xero for its
separate assessment; we are not asking you to certify Xero compliance.

## Ready-To-Send Xero Enquiry — Not Sent

**Subject: Single-organisation £0 app — hosting safeguards and safe Demo Company test**

EMERALD ROCK CONSULTANCY LIMITED (16985953) has a single-organisation Web OAuth 2.0 app on the **£0 plan
(GBP)**. No real or Demo Company has been connected. Planned scopes are only `offline_access`,
`accounting.invoices.read` and `accounting.payments.read`; there are no financial write operations.

We use Lovable Cloud; preview/published currently share a backend and secrets, with a default-off server gate.
We are obtaining project-specific evidence of tenancy/credential separation, encryption, staff/build-agent access,
region/transfers, backups/logs/deletion and incident notification. We prohibit Xero data and derived aggregates from
all AI tools/models/training. Please confirm:

1. What evidence and isolation controls satisfy your “don't use shared hosts” requirement, including build-agent
   access, and whether this architecture is acceptable once the written provider evidence is supplied. We do not
   assume approval from HTTPS or a SaaS label.
2. Required privacy-policy/terms availability (including website/public access), assent records, retention/deletion
   and incident evidence; how local purge and unconfirmed upstream revocation should be handled. Confirm current
   clause 15 notification at api@support.xero.com and security guidance at api@xero.com.
3. Does a Demo Company connection use the one permitted organisation connection on this £0 plan? Can we use a
   separate test app/organisation without affecting a production organisation or incurring fees? Confirm applicable
   daily/minute/concurrency limits; we have budget/cooldown/429 controls and will not connect to discover plan behaviour.
4. Once prerequisites and separate approvals are met, is this supervised plan acceptable: isolated synthetic Demo
   Company only, exact preview callback, three read-only scopes, one bounded refresh, audit/limits verification,
   confirmed revocation and local purge, then gate off — with no production organisation authorised?

Please identify required evidence or changes before any authorisation. No credentials or financial records are
included. These questions do not represent a connection, support submission, Xero approval or compliance claim.

## Next Approval Sequence

The official contact dan@emeraldrockgroup.com and Megan Thorpe’s deputy nomination are confirmed. Dan still confirms retention/role and incident-readiness decisions; qualified review settles
lawful basis, contracts and the integration drafts (broader OS notice separately). Obtain provider evidence and Xero's
hosting/demo answer. Only then seek separate approvals for final policy publication/recording, isolated synthetic
UAT configuration and Demo Company authorisation. Keep `XERO_RELEASE` unset until those approvals; no real
organisation, live deletion, migrations or publication is part of this draft update.
