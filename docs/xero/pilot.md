# Restricted Xero Pilot (Preview Only)

**Built 27/12/2026 on Dan's instruction. Real access is OFF.** Building this is not approval to connect real data. No Xero call, sign-in, financial-record read, live database change, role or secret change, policy publication, acceptance, release setting, deployment or external message was made.

## Scope

One named person (Dan Thorpe), as an active Owner/Admin with Commercial on, in one named business (EMERALD ROCK CONSULTANCY LIMITED), reading one named Xero organisation's sales invoices and payments, read-only, by hand, from the dedicated preview only. No River or other AI, no background reading, nothing visible on the published site.

## How It Is Kept Apart

- **Own switch.** `XERO_PILOT_RELEASE=preview-uat` opens it. It refuses while `XERO_RELEASE` is anything but off, and the ordinary connection never looks at the pilot, so the two cannot hold a sign-in together. `XERO_RELEASE` stays unset.
- **Nothing financial is stored.** A read returns invoices and payments to the person who asked and to nowhere else: not the database, not a cache, not a log, not the audit trail. The screen keeps them in memory; leaving, reloading or **Clear From Screen** removes them.
- **Own server-only sign-in storage** (`xero_pilot_connections`, `xero_pilot_states`; applied to live 27/12/2026, empty). Signed-in users have no access of any kind. It never writes `xero_connections`, `xero_tokens`, stored copies, cash selections or exports, so Finance, Xero Reconciliation, cash, history, exports and the published site show nothing from the pilot.
- **AI.** The tables match the existing AI block (`AI_FORBIDDEN_SOURCE`), River's allowlists name nothing from Xero, and a test fails if AI code references the pilot.

## Server Settings Required (Names Only; Values Are Not Guessed)

| Setting | Value |
|---|---|
| `XERO_PILOT_USER_ID` | Dan's account id in this app, exact lower-case id |
| `XERO_PILOT_BUSINESS_ID` | ERC's business id in this app (the id in the page address after `/t/`), exact lower-case id |
| `XERO_PILOT_ORGANISATION_ID` | ERC's Xero organisation (tenant) id, exact lower-case id |
| `XERO_PILOT_RELEASE` | `preview-uat` — last, and only on separate approval |

A missing, malformed, upper-case, padded, all-zero or repeated id closes the pilot. Names are never matched: an organisation with the right name and another id is refused. The four existing Xero app settings and the registered callback are unchanged.

## Checks On Every Pilot Step (Connect, Callback, Read)

1. The request is to the exact preview host saved as the Xero callback (not the published site, a custom domain, a published-build preview or another preview); a browser `Origin`, when sent, must match.
2. Pilot switch on, ordinary release off, three ids saved.
3. The signed-in person and the business are exactly the allowlisted ids (one refusal that names neither).
4. The database, as that person: active Owner/Admin with Commercial on (`finance_admin`).
5. The database: the pilot's **own** notice and terms, published for this business in the exact wording in the code, accepted by that person. The ordinary connection's notice and acceptances are never consulted, and a pilot acceptance never counts for the ordinary connection (see Pilot Notice below).
6. Server code repeats 2–3 on its first line, and requires its storage, the request limits/audit (0118) and an unused ordinary connection.

Callback: the state is pilot-marked, stored as a hash, single-use, and must have been started by the same person for the allowlisted business. Sign-in: only the allowlisted organisation is kept; any other ticked organisation is unlinked first; if the named one is missing, or the same Xero user had already linked another organisation to this app, everything granted is removed at Xero, the token revoked and nothing stored. Read: the stored sign-in must be this person's and for the organisation named now, or nothing is sent; every request carries only that organisation's id. Existing scopes, request metering, cooldown, daily budget, sealed tokens (pilot-only binding) and metadata-only audit are reused. **Disconnect** needs only check 4 and works with the pilot closed.

## Pilot Notice, Terms And Acceptance (Published For ERC Only 27/12/2026; No Acceptance Recorded; Sign-In Locked)

- Wording: `src/lib/xero-pilot.policy.server.ts` (server-only; sent to the browser only by the pilot's status call, at a preview address, to an Owner/Admin with Commercial on in the named business). Review copy: `drafts/pilot-notice-and-terms.md`. Regenerate with `bun scripts/xero-pilot-policy.ts --write`.
- Separation: pilot versions are named `pilot-YYYY-MM-DD` (refused by the ordinary version table; ordinary names are refused by the pilot's); the fingerprint covers a scope line; publication and acceptance live in the pilot's own proposed tables, per business, behind `xero_pilot_policy_gate()` and `record_xero_pilot_assent()`.
- Published on Dan's instruction: version `pilot-2026-12-27`, registered for ERC in the pilot's own store with the code's fingerprint. Publishing recorded nobody's acceptance and changed no switch.
- Refused while: the storage is not applied, the status is `draft`, any item in square brackets remains, no matching row is published for this business, or this person has not accepted that exact version.
- Acceptance: only the named person, at the registered preview address, with the ordinary connection off; the tick box is never pre-ticked, is locked until the text has been opened, and the server needs the version and fingerprint shown plus an explicit confirmation. Signed-in users cannot call the database function that records an acceptance; only the server can, for the signed-in person, after those checks, and the database re-checks the role. The pilot switch need not be on, so acceptance can precede switching on.
- Storage: `drizzle/migrations/0125_xero_pilot_policy.sql`, applied to live 27/12/2026 exactly as tested; undo `rollback/xero_pilot_policy_rollback.sql`.
- Lawful basis: Dan confirmed that ERC has assessed and documented legitimate interests for internal reconciliation; that record is ERC's. `drafts/pilot-legitimate-interests-assessment.md` is a working draft prepared here, not ERC's record, and still lists open findings.
- Exact activation steps: `pilot-activation.md`.

## In The App

**Settings → Xero → Restricted Pilot (Preview Only)**: Locked/Ready/Signed In, the list of what is still needed, **Connect Pilot To Xero**, **Read Invoices And Payments Now**, **Clear From Screen**, **Disconnect Pilot**. Away from a preview address the panel is absent.

## Database Change (Applied To Live 27/12/2026)

`drizzle/migrations/0124_xero_pilot_store.sql`, byte-identical to the file Dan approved (two additive tables, at most one sign-in, no grants or policies for users); undo: `docs/xero/rollback/xero_pilot_store_rollback.sql`. Needed because tokens must stay on the server between sign-in and a read, and must not use the tables the published site reads. Until approved and applied the pilot reports its storage as missing and refuses.

## Coverage (Fixtures Only)

- `src/lib/xero/pilot.test.ts`, `src/lib/xero-pilot.server.test.ts`: allowlist, switches, address, organisation pinning, callback, read, disconnect, isolation and AI exclusion, against a stand-in database and stand-in Xero.
- `python3 tests/db/local/xero_pilot.py`: the applied storage file and its undo on a private throwaway database.
- `python3 tests/browser/xero/pilot.py 1280` and `390`: the panel with every server answer mocked.

Not covered: a real Xero sign-in or read; the real preview's own answer about its address (the check is fail-closed, so a mismatch leaves the pilot locked).

## Remaining Steps, In Order (Each Needs Dan's Own Decision)

1. Hosting and Xero replies received and filed; terms, lawful basis, retention and incident decisions settled with qualified review.
2. Decide that the real ERC organisation may be the first connection (the earlier plan said it must not be).
3. Done 27/12/2026: storage applied; both tables empty, row security on, no policies, no access for signed-in users or visitors; ordinary Xero tables and policies unchanged.
4. Pilot notice published 27/12/2026. Dan reads and accepts it himself in the preview (`pilot-activation.md`).
5. Save the three ids as server settings; confirm Dan is the person and ERC the business on the panel.
6. Confirm in Xero that the app's callback is the preview address and no other organisation is linked to it.
7. Separately approve and save `XERO_PILOT_RELEASE=preview-uat`.
8. Dan connects, ticking only ERC; reads once; checks the audit and request counters; disconnects. Then remove the switch and review.

## Set-Up State (27/12/2026)

- Saved as server settings: `XERO_PILOT_USER_ID`, `XERO_PILOT_BUSINESS_ID`. Taken from the only business on the database (active, not demo): its recorded owner is the single login for Dan's address, an active Owner/Admin, with Commercial and Clients & Projects on.
- Saved 27/12/2026: `XERO_PILOT_ORGANISATION_ID`, the value Dan supplied from Xero's API Explorer; all three ids verified as valid and distinct.
- Not set: `XERO_PILOT_RELEASE`, `XERO_RELEASE`. Pilot notice published for ERC; not accepted by anyone. Sign-in stays locked.
