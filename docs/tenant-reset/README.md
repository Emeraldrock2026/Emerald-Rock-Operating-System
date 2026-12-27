# Full business reset — proposal (NOT APPLIED)

Prepared 27/12/2026 at Dan's request: remove all eight existing businesses, including live Emerald Rock and the Pre-launch
archive, so a fresh Emerald Rock Consultancy business can be created from the platform admin area. Nothing has been deleted.
Final confirmation is still required. Preview and the published app share one database, so the reset takes effect in both at once.

Proposed SQL: `proposed/tenant_reset.sql` (SHA-256 `8d6ad4138ecabed2894fa520f70fe490a718a9d2f847721fdb017a31ee163bb7`). Rehearsal: `python3 tests/db/local/tenant_reset.py`
(private local PostgreSQL, made-up data, 36 checks).

## Exact targets (read-only inventory, 27/12/2026, counts only)

| Business | ID | Status | Logins | Projects | Stored files | Audit rows |
|---|---|---|---|---|---|---|
| Roofdec (Harbour Planning Demo) | 8a22502a-072a-4d17-92b2-03f6482ff26a | suspended, demo | 2 | 1 | 18 | 237 |
| Emerald Rock — Pre-launch archive | 9dc6a64c-5c2c-4b23-885c-a1fed0adc2a7 | suspended | 1 | 4 | 48 | 454 |
| Stage 6 Test (removed) | 682c3f5b-e0d3-4474-9671-40ff90fb8cb4 | suspended | 0 | 0 | 0 | 25 |
| D Morgan | 47258429-c71c-4891-b293-3b83dcfd1d26 | active | 1 (invited) | 0 | 0 | 24 |
| Dashboard Acceptance Demo | 00000000-0000-0000-0000-00000000da16 | suspended, demo | 0 | 1 | 0 | 2,188 |
| Client Profile Acceptance Demo | 00000000-0000-0000-0000-00000000c116 | suspended, demo | 0 | 0 | 0 | 31 |
| Appointment Demo | 00000000-0000-0000-0000-00000000ca02 | suspended, demo | 0 | 1 | 0 | 52 |
| Emerald Rock (live) | 5ee27623-d3c2-4297-9129-01f24455bd09 | active | 2 | 0 | 2 | 70 |

Totals: 8 businesses; 6,206 rows in 70 of 152 business tables (3,081 audit, 2,159 register records, 7 projects, 7 clients,
11 employees, 6 memberships, 5 reserved project numbers, 32 calendar closures, 3 timesheets, 1 leave request); 35 record counters;
68 stored files, 144 MB (59 project files, 9 branding images). All Xero tables: 0 rows. Scheduled jobs: none.

## What is removed and what is kept

Removed permanently: every row above, including the whole audit trail, reserved project numbers and reference counters, bank
holidays and leave policy, branding settings, module switches, memberships and the pending invitation.

Kept: application code and login screen; all four sign-in accounts (the auth area is never touched; removing any account needs
separate approval); Dan as platform admin; the module catalogue; personal light/dark choices; storage buckets; all secrets
(PlanSure and Xero, with Xero still gated off); multi-business capability. Nothing outside this app is touched (SharePoint
originals, Xero, the PlanSure host).

## Ordered steps (none taken yet)

1. Dan checks **More → Database → Manage → Backups** shows a backup from today (the agent cannot see backups).
2. Dan runs **More → Database → Manage → Settings → Export data** and keeps the download. This is the only full copy that outlasts the ~14-day backups.
3. Dan downloads the 68 stored files from **More → Storage** (backups and the export do not include stored files).
4. Dan notes anything to re-enter: last confirmed project number, historic references, leave policy, people.
5. Dan gives final confirmation naming the eight IDs. The SQL is then applied unchanged (file hash re-checked first; any platform approval card is shown, not assumed).
6. Read-only verification: zero businesses, four sign-in accounts, one platform admin, structure unchanged.
7. Stored files are removed through the storage service (the database refuses SQL deletion of files). Until then they stay but nobody can open them, because access depends on the deleted businesses.
8. Dan signs in, opens Platform Admin, creates the business, adds himself as Owner/Admin, then switches modules on.

## Safeguards in the SQL

One statement, so any refusal or error changes nothing. Refuses unless exactly these eight IDs are present; refuses if any Xero
table holds a row and never switches Xero's keep-forever protection off; refuses if a business table is not linked as expected;
foreign keys stay enforced; the app's 263 audit/keep-forever row triggers on these tables are paused by name and verified back on;
checks every table is empty and the kept counts are unchanged before finishing. Does nothing on a database with no businesses.

## Rehearsal evidence (private database only)

- Varied data kept from 24 acceptance files: 38 businesses, 3,042 rows in 92 of 152 tables, all removed; kept counts and a
  fingerprint of every trigger, function, policy, grant and constraint identical before and after.
- The file exactly as written, on the eight reviewed IDs: completes; second run does nothing.
- Refusals: different businesses, one business missing, a Xero record present — each changed nothing.
- First run: platform admin with no memberships sees no businesses, creates one (new ID, active, 19 module rows all off), adds
  himself as Owner/Admin; another signed-in person sees nothing and cannot create a business; signed-out cannot either.
- The rehearsal found that projects, reserved numbers and opportunities point at each other, so a table-by-table order fails;
  the SQL now removes everything in one statement.
- Live structure matches the rehearsal on tables (159), linked business tables (152) and paused triggers (263).

## Not verified / limits

- Not run against the real database in any form, including a rolled-back trial.
- Backups and the export have not been seen by the agent. A restore is all-or-nothing and reverts everything written after the snapshot.
- Whether the platform accepts this statement as written will only be known when it is submitted for approval.
- The real storage service's file removal was not rehearsed (the private copy only stands in for it).

## Consequences to plan for

- No in-app record of the reset remains (the audit trail is removed); this file, the export and the change history are the record.
- Project numbering: the register and counters restart empty; the next number must be confirmed again before use.
- The new business gets a new ID. The Home greeting artwork is tied to the current live ID and will need pointing at the new one.
- River owner verification, bank holidays 2026–2029, leave policy, branding, numbering settings and people must be set up again.
- Three sign-in accounts other than Dan will see "No Business Access Yet" until invited.

## Rollback

Before applying: nothing to undo. After applying: only by restoring a daily backup from before the reset (whole database, in
place) or by loading the export into a separate project. Deleted stored files return only from Dan's download.
