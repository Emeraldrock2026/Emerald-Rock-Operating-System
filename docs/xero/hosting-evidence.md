# Xero Connection: Hosting Evidence (27/12/2026)

Xero's security requirements for developers say: "don't use shared hosts, as there's a chance that other users will
be able to access your Xero API credentials ... or ... the data once it arrives in your database", and its terms
(clause 15) require security measures to be documented in writing. This note separates what has been **shown** from
what the provider's general documentation **states** and what is **unresolved**. General documentation is not treated
as enough to meet Xero's hosting condition. Nothing here is a claim of compliance or of Xero's approval.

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

1. Whether Lovable Cloud, as described in the provider's answers above, satisfies "don't use shared hosts" for a single-organisation app used only by Emerald Rock Consultancy Ltd.
2. Whether a privacy policy shown inside the signed-in app is enough, or whether it must be on a public website.
3. Confirmation of the free-plan limits applied to this app (documentation read 27/12/2026: 60 calls a minute, 1,000 a day per connected organisation, 5 at once, Retry-After on excess).
4. Whether a second Xero app or the Demo Company may be used for testing under the single-organisation plan (see the test plan in `README.md`).

## Consequences For Design Already Made

- Because preview and production share one database and secrets, the release gate is enforced on the server and is off unless a setting is added deliberately; `preview-uat` opens previews only.
- Because the region is the EU, the draft privacy notice leaves the hosting section unresolved rather than stating a location.
- Because the build environment can see the secrets, question 6 must be answered before real financial data is connected.
