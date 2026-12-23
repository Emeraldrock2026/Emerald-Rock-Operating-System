# Invitations, access and clean workspace — report (23/12/2026)

## What changed
- **Invite** (Settings > Users, and beside each person without a sign-in in People): Employee, Resource Manager or Owner/Admin (director). The person receives an email link and chooses their own password; nobody else sets, sees or stores it.
- **Link to an existing profile** when inviting. A profile already linked to another sign-in, or a sign-in already linked to another profile, is refused before any email is sent.
- **Status**: "Invitation pending" until the person first signs in, then "Active", with invited and activated dates.
- **Resend** and **Withdraw** for pending invitations; **Send password reset** for active members. Withdrawn invitations and removed people can be invited again; history is kept.
- **Server-side rules** (migration 0115, additive only): Owner/Admins of that business only; a platform administrator may invite or withdraw an Owner/Admin. The caller is checked before the privileged email step runs.
- Nothing was deleted or altered in existing records. No table, column or policy was removed.

## Checks run (made-up people only; no invitation or reset email was sent)
| Check | Result |
| --- | --- |
| Database rules, rolled back (`tests/db/member_invitations_acceptance.sql`) | 49 passed, 0 failed |
| Order-of-work rules (`src/lib/members.server.test.ts`) | 11 passed |
| Starter and director journey on the real screens (`tests/browser/people/invitations.py`) | 8 of 8 at 1280 and at 390 |
| Regression sweep: register, planner, My week, expenses, My space/diary, menu, as Owner/Admin and Employee (`tests/browser/regression/core.py`) | 12 of 12 at 1280 and at 390 |
| Existing isolated page checks: register 14, enquiry 7, sign-in branding, each at 1280 and 390 | all passed |
| All rule tests | 956 passed across 88 files |
| Independent code review of the change | clean: 0 critical, 0 high |

The database check covers, each as a refused or empty result: manager, employee, other business, pending invitation, withdrawn invitation and signed-out visitor trying to invite, resend, withdraw or request a reset; an employee raising her own role; a pending or withdrawn person reading people, projects, pay rates or private details; managers and employees reading pay rates, private details or the membership list; another business reading anything. It also confirms an accepted director has director access in her own business only, and a starter sees only her own starter tasks.

### Limits
- The real email step (the sign-in service sending the invitation or reset) was **not** exercised: doing so would send a real email. It is the same service call the app already used for invitations.
- "Clients" have no sign-in in this app; their only routes are the tokenised onboarding and handover pages, which were covered by the earlier PWR checks and not re-run here. Signed-out reads of people and pay were checked here.
- Older page checks that sign in for real (planner, diary, people absence/starters/training/performance/documents, fees, finance, invoices, signing, onboarding tracker) were **not run**, because they let reads through to the database. The sweep above replaces them only as an "opens without error, right menu" check, not as a behavioural test.
- Withdrawing an invitation removes access to the business; the unused sign-in itself is left in place (deleting it would be destructive).

## Live workspace (read-only counts; nothing changed)
New workspace "Emerald Rock" (active):
- Retained: both logos, 19 module switches (same as before), commission settings with the rate card, agreement terms (1), project template (1), proposal template (1), numbering settings (next number 562, reserved through 561).
- No clients, projects or enquiries. No per-person cost rates (there were none in the old workspace either).
- **Not owner-only**: 2 memberships (Owner/Admin and one active Employee, added 21:09 on 23/12/2026), 2 People profiles, and 1 approved timesheet for the week of 21/12/2026 with 3 lines, none against a project. These look like real use after the workspace was created; they were not touched.
- **Project number history**: the 5 register entries exist only in the old workspace. The sequence position was carried, so new numbers continue correctly, but the register in the new workspace is empty.

Old workspace "Emerald Rock — Pre-launch archive": suspended, 1 Owner/Admin membership, with its 3 clients, 4 projects, 2 enquiries, 4 people, 2 timesheets and 5 number register entries intact. It is recoverable by reactivating it in platform administration.

Other suspended businesses (three demo fixtures from November, one empty business, and one active business with only an invited owner) were left as they are.

## Proposed data change — needs Dan's approval, not executed
Only if the number register history should be visible in the new workspace:
1. Read the 5 old register entries and confirm with Dan which references they are.
2. In one reviewed step, insert copies into the new workspace's register marked as historic, without project links (the projects stay in the archive). The old entries are not changed or removed.
3. Verify: new workspace shows 5 historic entries, next number still 562, old workspace count still 5.
4. Undo, if needed: remove exactly those 5 copied entries by id.
Whether the second person and the approved timesheet should stay is Dan's decision; no removal is proposed.

## Deployment
The database rules are already in place (preview and the published app share one backend). The screens — Resend, Withdraw, Send password reset, profile linking, the People sign-in column — reach the published app only when it is next published. Nothing was published.
