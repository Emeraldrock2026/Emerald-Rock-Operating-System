# Leave in days — 28 December 2026

## Where to use it
- **My Space → Leave**: calendar first, From/To, Annual/Birthday, full/AM/PM boundaries, day preview, explicit request; balance in days, named approver, existing notifications. Click/keyboard date alternatives and drag-selection. Eligible future requests may be dragged or changed, but nothing saves until confirmation; booked moves need a new approval.
- **Approvals**: line manager/Owner/Admin decisions with day charges and reasons for decline. Never self-approval. Missing/unavailable manager has an explicit other-Owner/Admin fallback; with none, contact HR and requests stay pending.
- **Leave → Record Leave On Their Behalf**, also on **People → Leave & Absence**: current managers record for direct reports; Owner/Admins support other people. All requested types; Annual alone debits annual allowance. No employee Report Sickness control or self-service sickness write. Sickness history remains private on the employee's HR leave profile.
- **Company Availability**: eight weeks, previous/next week/Today, same discreet icon for every absence, AM/PM and cover; working/non-working and bank holidays distinct. Fully sanitised by the database; no new access to colleagues' raw records.
- **HR: Private Leave Facts And Entitlement**: Owner/Admin only, missing service/birthday facts and reviewed year totals in days. Existing hours survive. Ambiguous conversion and variable/unequal patterns require review, not invented accrued rights.
- **Enforced Leave Settings**: Owner/Admin settings, separate from written policy. ERC's authorised 25/5/+1/30 and birthday gift are enabled; other businesses do not inherit them.
- **Leave Policy And Documents**: substantial ERC draft offered only to ERC, editable/saveable version/date, never auto-saved/released. Private PDF upload/replace/download, 10 MB. Only explicit confirmed Release To Staff makes it current; staff see current only, Owner/Admins retain history. No OS publication or external sending.
- **Private optional checklist** on planned Annual/Birthday: client notice, approved OOO, named handover, inbox, to-do and optional travel. Not an approval gate, no sickness/bereavement checklist.

## Applied workflow and preservation
`0130_leave_days_native.sql` and `0131_leave_review_guards.sql` were privately replayed/tested before application. Functions were compared against the installed live definitions. `leave-policies` was created via the Storage API, private, 10 MB, PDF only; it is deliberately not inserted into storage.buckets in SQL. Read-only live verification: 0 requests, 0 sickness, 0 checklist/facts/documents; the existing period still 200.00 hours, version 1, no native days written. No policy was released, no test rows inserted, no accrued rights overwritten.

ERC rules: 25 days full time, separate England/Wales bank holidays, completed-five-year service days from anniversary to 30 maximum, one gifted day per birthday with weekend-adjacent working-week window. Birthday identity protects the year boundary; gift expires within its window, no new annual forfeiture. Part-time entitlement uses equivalent weeks; protected statutory rights, pay, notice, carry-over and uncertain contractual cases are for HR, not fabricated calculations. The written draft explains this and gives examples.

The earlier hours remain only the internal scheduling/capacity adapter. Older requests read saved full/half-day entries for day charge. Older entitlement conversion is read-only; ambiguous values round up for display and require HR to confirm before a new annual request. Existing exceptions/contractual totals take priority. Missing service details and changed/unequal schedules block until reviewed; no birthday date is guessed.

## Evidence
- 235 private PostgreSQL checks: rights preservation; annual/half-day and birthday calculations; anniversary and cap; part time; no self-approval/sickness; manager scope; missing facts; overlap/concurrent balance/birthday; year boundary; private checklist; policy versions/storage; tenant/suspended/signed-out denial; business deletion; rollback and replay.
- 11 integrated browser checks each at 1280×1800 and 390×1800 using fully intercepted fixtures. Actual generated and uploaded PDF downloads; byte-identical upload/download; replacement/new file, explicit release, reload; calendar click/drag/date alternative, requests/refusals/moves, manager sickness, inbox approval and sanitised eight weeks. Desktop drag move opens confirmation without saving.
- 1,604 automated tests pass, including new native-day and actual policy PDF tests and existing Plan column/legend tests. Build/type checks pass.
- Legacy access transaction: 82 passes after vs 74 before Plan/Leave; five identical pre-existing failures concerning legacy project/commercial expectations. Six new leave grant checks and two Plan checks pass. No expectation was loosened.

## Limitations
- Real-account save, upload and manager UAT were not performed: no live test writes.
- Browser fixtures test screen behaviour; private PostgreSQL tests test actual enforcement. No hosted storage upload was used to test permissions, to avoid a live file write.
- PDF signature/size checks are not malware scanning; HR must upload trusted policy files.
- Touch hardware gestures and screen-reader assistive software were not tested; tap/date-input/keyboard alternatives exist.
- No policy released on Dan's behalf. The prewritten ERC draft must be reviewed/saved, and explicitly released when he chooses. Missing service/DOB or uncertain individual entitlements need HR completion/review before using those rules.

Independent review's bucket finding was a false positive: the bucket was created through the prescribed Storage API before migration 0130 and read-only live verification confirmed it. Do not follow its suggested SQL bucket insertion: the platform requires the Storage API.
