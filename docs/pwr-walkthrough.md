# PWR01–11 implementation and verification

23 December 2026. Changes are saved on main. Development did not publish, purchase, send a message or invitation, approve ERSF03, change numbering settings, upload a real file or alter real customer/financial records. Additive schema changes were applied to Lovable Cloud; acceptance fixtures were rolled back.

## Evidence summary

- Connected fictional Hawthorn Quay MSCP walkthrough: **26 checks at 1280 px and 26 at 390 px**, each reaching archive and benchmark in **55 logged action batches**. Earlier walkthrough baseline: 78 batches. Reduction: 23 batches (29.5%). These are grouped operator steps, not a measured count of individual clicks, keystrokes or confirmations; mandatory gates were not removed.
- The UI was the actual app. Every backend and storage request was answered in memory before first navigation; all outside hosts were stopped. Synthetic identity was used, not a real login. Client submission, fictional agreement review, a second person's acknowledgement and role switching were explicit mock bridges. No claim is made of live third-party or real-storage end-to-end verification.
- Durable supplementary check: `tests/browser/pwr/check.py`, 8 checks at both widths, with real browser PDF generation/download. Desktop also checked dark appearance. It exercises primary workflow stage/filter, enquiry and own actions, unconfirmed agreement refusal, draft download, confirmed fictional final PDF, selected-version handover, feedback with no consent, withdrawn link, workflow archive versus legacy restore and employee own actions without enquiry reads.
- Focused regressions at both widths: register/navigation 14; enquiries/onboarding/proposals 7; workflow/permissions 6; agreement settings 5; delivery/programmes/close-out/PDF 10. All passed with fully synthetic sign-in and no real backend requests.
- Rule suite: **945 tests across 87 files passed**. Final-copy tests cover unconfirmed, superseded and stale preflight refusal before upload; refusal after upload; removal of only that attempt; no removal of registered issued copies; and clear reporting when cleanup fails.
- Rolled-back SQL acceptance checks earlier in this implementation: workflow **121**, enquiry onboarding **15**, pricing/final-copy gates **59**, all with no failure text. `tests/db/check_scoped.py` was rerun and passed for those files. It verifies fixture collision stops, exact synthetic tenant/key write scopes and the final rollback exception. No previously declined or unscoped SQL script was run.
- Independent review found one high issue: the earlier status-only archive restore control was hidden. It was fixed; supplementary browser checks exercise both the legacy Restore to Draft control and the fully locked workflow archive. No second review was requested or run.

## Package results

| Package | What changed | Evidence and limits |
| --- | --- | --- |
| PWR01 | Stored workflow stage, next action, owner and due are authoritative in register, enquiry, proposal summary, project header/dashboard and own actions. Stage filters use workflow stages; commercial outcome stays separate. Transitions replace stale actions and retain history. Legacy records keep their previous next actions. | Connected checks; register overlay rule tests; rolled-back default-action/event checks; durable UI stage/filter/My Day/employee checks. Legacy stage remains available only where no workflow exists. No new commercial reporting metric was invented. |
| PWR02 | Projects > New enquiry opens an inline native form and continues directly to the created enquiry; filter/back state preserved. Signing, onboarding and appointment links carry that record's context. | Connected journey plus register/enquiry regressions at both widths. No old list used as the creation detour. |
| PWR03 | Enquiry onboarding preselects the original enquiry/client; approval links back rather than reserving another enquiry/reference. Standalone forms default to no new enquiry, with explicit existing-link/new-work choices. | Connected approval left one enquiry/reference; rolled-back tests cover repeat approval, another live form, an already-linked enquiry, different clients and roles. Lock-based server checks are present; no parallel live concurrency/load test was performed. |
| PWR04 | Unconfirmed or stale agreement blocks visible final-copy controls, with a director resolution link; draft previews remain. Preflight runs before final PDF generation and again before upload by direct callers. Finalise retains server checks. Refused uploads are removed without touching issued copies; failed cleanup is reported. | Connected unconfirmed refusal had zero upload/finalise calls; durable fictional final PDF generation/download; pricing SQL checks; direct-call unit tests. Real storage outages/recovery were not exercised. |
| PWR05 | Workflow archive sets the project lifecycle to archived, clears action owner/due, updates register/filter display and locks project/setup/register/file edits while preserving reads/history/downloads. Older status-only archives retain Restore to Draft. | Connected archive/register/benchmark; direct-path rolled-back SQL refusals; durable UI archive-versus-legacy checks. No real project was archived or restored. |
| PWR06 | Proposal address/summary, single signer, agreed appointment fee/hours, PO discrepancy notice and accepted launch scope/deliverables/hours/dates are reused. Typed values win; launch prefill contains no fees. | Connected checks exercised these prefills; launch SQL checks and employee launch-pack regression verify no fee disclosure. Ambiguous multi-signer cases remain a human choice rather than an invented email. |
| PWR07 | Disabled project sections hidden even for administrators; module management retained in setup/settings. Role-specific sections and independent full-width project tabs retain back/refresh state. | Connected check and register regression at both widths, including disabled Photos direct-link message, assignment controls and role restrictions. Existing history remains stored; switching a section off does not delete it. |
| PWR08 | Create new revision carries programme ID, type/classification, contract/clause and contractual dates, links previous submission and clears the revision's own dates/evidence/status. Existing type chains remain independent. Submission is visibly blocked until saved-version integrity review; late badge is red. | Connected Rev A 25 September to Rev B 5 October against 30 September: +10 movement, +5 late; original retained. Carry/reset rules and programme health tests; programme review regressions. No production programme changed. |
| PWR09 | Explicit client handover link shares only selected exact versions, expires and can be revoked; human chooses recipient and confirms suitability. Feedback and testimonial consent are separate; no automatic send or sent state. | Connected create/download/respond/revoke; SQL selected-version, permission, one-response and revoke checks; durable download byte equality, no assumed consent and withdrawn-link UI check. Real public hosting, external delivery and clock-based browser expiry were not exercised. A downloaded copy cannot be recalled by revoking its link. |
| PWR10 | Schedule dates printed once; agreement heading kept with following text; wording is “an 8-hour working day”. | PDF layout rule tests; real browser-generated 2-page fictional final PDF text assertions and page inspection. Real ERSF03 was not edited/approved. |
| PWR11 | Connected journey completed on desktop and phone, with all data and storage intercepted, explicit human mock bridges and no bypasses of mandatory checks. | 55 grouped action batches versus 78. Regressions and durable supplementary test above passed. The original temporary full-journey harness/screenshots were lost when the sandbox restarted; its successful outputs are recorded in the conversation. The smaller focused harness is now saved in the project for repeatable checks. |

## Fictional PDF evidence

The confirmed sample was generated by the actual app in Chromium, not substituted with a prepared PDF. It contains 88 hours inclusive of 2 hours set-up at £75/hour: £6,600 net, £1,320 VAT and £7,920 gross. It prints 55p mileage, monthly last-Thursday invoicing and 14-day payment terms. The handover download matched the generated PDF bytes exactly. Its agreement consists only of fictional test clauses.

One desktop sample: 5,933 bytes, SHA-256 `cf46d4602f9070d8f368398f3b7aa5890fa591f2d1b61861d00f1ce7366f448a`. A phone sample: 5,936 bytes, SHA-256 `7d9eae01d8fb51884c6c9e2c3d9ecb6bd823a97661b15c276ec70fe6298bae7f`. New generations have different metadata and hashes; byte equality is checked within each generation/handover pair.

## What remains deliberately unverified or requires Dan

- **ERSF03:** Dan must prepare and confirm the corrected agreement version and resolve its written cross-references in Commission settings before real final copies using it can be made. No real version was confirmed or changed.
- **Live rollout:** no publication or check of the published site's current version was performed. Saved source changes do not establish which version the public URL serves.
- **Live services:** no real signing, invitations, client submission, storage upload, handover delivery or payment/financial change. Production concurrency and storage interruption recovery were not load-tested.
- **Test scope:** synthetic UI mocks prove the interaction path; the rolled-back SQL tests separately exercise stored permissions and gates. They are not a replacement for an authorised live operational rollout.

## Repeatable checks

Run `bun run test -- --maxWorkers=2`. For page checks run with `PYTHONDONTWRITEBYTECODE=1` to avoid changing tracked Python cache files:

- `python3 tests/browser/pwr/check.py 1280` and `390`
- `python3 tests/browser/nav/register.py 1280` and `390`
- `python3 tests/browser/crm/enquiry.py 1280` and `390`
- `python3 tests/browser/commission/workflow.py 1280` and `390`
- `python3 tests/browser/commission/agreement.py 1280` and `390`
- `python3 tests/browser/commission/delivery.py 1280` and `390`

Do not run SQL acceptance files casually: retain their collision guard, exact synthetic scopes and always-rollback behaviour. No live record is a test fixture.
