# Current Work

- [x] Leave policy, explicit employee allowance and full/AM/PM requests; partial availability, unapplied forward/rollback SQL, private database and desktop/phone tests.
- [x] River verified-owner/scoped-grant gates, owner Control Centre, emergency disable, minimised audit and disabled provider readiness; unapplied SQL/rollback and private tests.
- [x] Full rule suite, production build/typecheck, strict mocked People/Integrity/PDF/register/River regressions; review finding fixed and documented.
- [x] Leave and River owner-control migrations applied (0116, 0117) and Dan recorded as verified owner of Emerald Rock Consultancy, 27/12/2026.
- [x] GOV.UK England/Wales holidays 2026–2029 imported and 25-day January policy saved for Emerald Rock Consultancy; no allowances or grants written.
- [ ] Dan to confirm the signed-in checks in preview (holidays listed, Part Of Day offered, River/Control Centre owner-only).
- [ ] River AI (outside PlanSure): Dan separately approves £20/month only with a verified enforceable cap; ledger approval, genuine cost-ceiling verification and usage-limit setup remain outstanding. Do not convert pounds to assumed credits; provider OFF during PlanSure work.
- [ ] Publish to the existing audience once Dan confirms the signed-in checks (approved in principle 27/12/2026; no audience change).

## PlanSure (Current Request)

- [x] Rename visible checker and reports without changing URLs or identifiers.
- [x] Implement isolated MPXJ reader with genuine PP/MPP local checks and fail-closed authenticated adapter.
- [x] Finish native browser/error/cancellation journeys, regression suite and production build (234 browser checks, 1,158 rules).
- [x] Record verification, licences, deployment prerequisites and known coverage limits (66 native reader checks; 15 format/engine/PDF checks).
- [x] Dan approved and provisioned the reader host (DigitalOcean London); address and token saved as server-only secrets; release lock added (native files preview-only until `PLANSURE_NATIVE_RELEASE=approved`).
- [x] Hosted validation: Microsoft Project passes end to end through the reader and the app's server client; Asta refused by the host (no-execute /tmp); fixed in adapter 1.0.1.
- [x] Reader rebuilt from a7f9262 (adapter 1.0.1): hosted reader 61/61 and app server client 47/47 including Asta; hosted Asta answer identical to local; mocked browser 12 per width.
- [x] Dan reports successful authenticated preview UAT and a detailed PDF; user-reported, not automated verification. UK date correction retained.
- [x] Comparison presentation: labelled red changes/added/deleted, green unchanged, relationship-only changes explicit, print-legible PDF; mixed-status light/dark desktop/mobile checks and 1,180 tests passed.
- [ ] Waits on Dan: explicit PlanSure release approval before `PLANSURE_NATIVE_RELEASE` or publication. No real client files until then.

## Xero Compliance Remediation (Current Request)

- [x] Default-off server release gate, acceptance check, request budget/lease/cooldown, metadata-only audit, safer disconnect, callback address cleaning, River/AI block (preview code only).
- [x] Database proposal reviewed and applied as 0118; rollback under docs/xero; 124 private database checks; drafts of the notice, terms and incident procedure; hosting evidence and provider questions.
- [x] Dan approved the database change and the disconnect deletion rule; applied unchanged as migration 0118 (27/12/2026), verified by structure and counts only.
- [x] Updated policy/incident drafts and canonical text from Companies House, ICO and Xero primary sources; migration/purge approvals resolved; unsent provider/Xero enquiries prepared.
- [ ] Waits on Dan and qualified review: draft adoption, escalation/coverage readiness, lawful basis, controller/processor allocation and retention periods. Official contact dan@emeraldrockgroup.com and Megan Thorpe’s deputy nomination confirmed. ICO/Xero deadlines sourced; case-specific decisions pending.
- [ ] Waits on the hosting provider and Xero: written answers in docs/xero/hosting-evidence.md; whether a Demo Company test is allowed.
- [ ] Not to be done without separate approval: adding `XERO_RELEASE`, any real Xero sign-in, publication.

## Restricted Xero Pilot (Current Request)

- [x] Dan-only, ERC-only, one pinned organisation, preview-only, nothing-stored pilot path built and switched off; panel in Settings > Xero; fixture, private-database and desktop/phone browser checks (docs/xero/pilot.md).
- [x] All three pilot ids saved and verified (27/12/2026); pilot-only notice and internal terms (draft `pilot-2026-12-27`), separate acceptance path, review UI, legitimate interests assessment draft and activation instructions prepared; nothing published.
- [x] Pilot notice `pilot-2026-12-27` published for ERC only on Dan's instruction (27/12/2026); storage applied as 0125; acceptance recordable only by the server after its checks; no acceptance recorded, both switches off.
- [ ] Waits on Dan: read and accept the pilot notice himself in the preview; hosting/Xero replies (new notice version if they change it); confirm callback and no other linked organisation in Xero; separate decision to set XERO_PILOT_RELEASE (docs/xero/pilot-activation.md).

## Xero Full Integration, Ordinary Flow (Current Request)

- [x] Ordinary flow tied on the server to the verified ERC business, named owner and Xero organisation (fail closed); unrelated organisations never unlinked; revoke only when nothing else is linked.
- [x] Finance > Xero Reconciliation rebuilt: summary, ageing, customer balances and concentration, invoices with filters/search/detail, receipts and part-payments, exceptions; cash selection unchanged and never double-counted.
- [x] Settings > Xero: eight setup steps, separate personal acceptance, pilot panel last.
- [x] Access fix approved by Dan and applied (0126, 0127): only the verified owner reads or manages anything from Xero, in the database and on the server, including inside the cash forecast; disconnect is owner-only. Private database and screen checks for a second Owner/Admin. See docs/xero/full-integration.md section 5.
- [x] Notice corrected to version `2026-12-27-3` (overclaims removed, access described as enforced); `-2` superseded.
- [x] Notice `2026-12-27-3` published on Dan's explicit instruction (28/12/2026): fingerprint verified against the code, status `published`, one matching row recorded; not accepted, release off, Xero not connected, app not deployed.
- [x] Dan accepted `2026-12-27-3` himself (28/12/2026 00:29 UTC); on his instruction `XERO_RELEASE=preview-uat` set (dedicated preview address only; pilot switch absent; published site refused; nothing sent to Xero).
- [ ] Waits on Dan: confirm in Xero the callback address and that no other organisation is linked; connect and first refresh himself; hosting/Xero replies still pending (new notice version if they change it); confirm ERC's assessment covers a stored copy; decide whether the published pilot notice should get the same corrections. `approved` release and deployment need separate instructions.

## Emerald Rock Interior Artwork

- [x] Exact supplied construction WebP in Home/My Day greeting only, identity- and palette-scoped; login, masthead and data panels unchanged.
- [x] Original and locally served bytes match SHA-256; 11 focused tests, 12 synthetic browser scenarios (1280/390, light/dark, navigation, tenant isolation, login), clean typecheck and production build. No real signed-in UAT or publication.

## Full Business Reset (Proposal Only)

- [x] Read-only inventory of all eight businesses; proposed reset SQL and plan in docs/tenant-reset; private rehearsal 36 checks including first-run set-up. Nothing deleted.
- [ ] Waits on Dan: backup seen, database export and 68 stored files downloaded, then final confirmation naming the eight IDs.
- [ ] After approval only: apply unchanged, verify, remove stored files, create the new business, repoint the Home artwork to its new ID.

## Admin-First Landing (Preview Only)

- [x] Database-verified platform administrators land on Platform Administration after sign-in; explicit navigation never bounced; account menu link back. 4 rule tests, 28 synthetic screen scenarios at 1280/390.
- [ ] Dan to confirm with a real sign-in in preview (not automated).

## Permanent Business Deletion

- [x] Delete Permanently on a business's Platform Administration page (suspended businesses only, name typed exactly); applied as migration 0119 (adds only); rollback in docs/platform/rollback. 34 private database checks, 5 server rule tests, 6 screen scenarios.
- [x] 27/12/2026: deletion records show Dan removed seven businesses; live Emerald Rock (5ee27623…) remains with no projects. Their 66 stored files are gone; 2 Emerald Rock branding images remain. The one-off reset proposal is no longer needed.

## SharePoint Folder Link On Projects (Preview Only)

- [x] Optional SharePoint Folder address per project (Details: add/change/remove/open; Documents: open). Address only; strict safety rules; degrades cleanly before the database update. 55 rule tests, 105 private database checks, 16 screen scenarios. See docs/sharepoint/README.md.
- [x] Database change applied 28/12/2026 as migration 0135 (P1.02, authorised by Dan); the link is also asked for at project set-up. Evidence: docs/projects/P1.02-project-setup.md.
- [ ] After approval: apply unchanged, verify live, move the file reference, try one real folder link with Dan's Microsoft sign-in.

## Professional Profile, Skills, Experience And Development Pathway (Preview Only)

- [x] My Space/People → Professional Profile: collapsible profile (summary, years, title, private black-and-white photo), employment history, memberships, skills rated 1–5, project experience (linked ERC projects once each plus historic entries, with contract type), read-only Development Pathway, completion indicator.
- [x] Training & Competence shows proficiencies from the same ratings, apart from expiry states; CV preview and PDF use the saved sections with per-item selection; Settings → Development Pathway for Owner/Admins.
- [x] 124 private database checks, rule tests, 42 mocked screen scenarios at 1280 and 390. See docs/career/README.md.
- [ ] Waits on Dan: approval to apply docs/career/proposed/career_profile.sql (adds only) and create the private employee-photos file store. Until then nothing can be saved there.
- [ ] After approval: apply unchanged, create the store, verify live, then Dan tries it with his real sign-in.


## Our Space and Knowledge Forums (27/12/2026)
- [x] Home becomes Our Space; the earlier dashboard stays at My Day Overview
- [x] Company updates, founder's note, recognition, events and Knowledge Forums built and tested privately
- [x] Database change approved and applied as 0121_our_space (27/12/2026), verified live with rollback-only checks
- [ ] Waiting on Dan: try Our Space with his own sign-in in preview

## My Diary And My Team Refinements (27/12/2026)

- [x] Prepare additive private storage and rollback; rehearse hours, blocks, team scope and first sign-in rules in a disposable database.
- [x] Build the personal week grid, forms, read-only shared days and mocked Outlook overlay without changing existing notes, flags or operational pages.
- [x] 51 diary/team browser checks (desktop/mobile/dark), 28 admin-landing and 21 Our Space regressions, 1,392 unit/server tests, 134 isolated database checks; clean typecheck/build and privacy review. Exact approvals and limitations: docs/diary/README.md.
- [x] Supported per-person Outlook connector client linked; authenticated/minimised read-only overlay prepared, separate encrypted-storage proposal rehearsed. No real Microsoft account action.
- [x] Outlook connection storage approved and applied 27/12/2026 (0123); 120 rolled-back live checks, no test data left.
- [ ] Dan: confirm the Entra registration (callback, delegated Calendars.ReadBasic, account type), then try Connect Outlook and a fresh sign-in in preview himself.
- [x] My Diary storage approved and applied 27/12/2026 (0122), byte-for-byte; nothing else applied, not published.

## Plan (28/12/2026)
- [x] Integrated programme home/editor, calendar and finish-to-start rules, autosave, templates, PDF preview/export and proposal appendix.
- [x] Additive storage privately verified before application (0128/0129); linked-object and tenant permissions enforced server-side; issued appendices immutable.
- [x] Private permissions/regressions, desktop/phone isolated workflows and actual A4/A3 PDF visual review.
- [ ] Dan: real signed-in preview UAT with his own programme and proposal; nothing published and no live test data inserted.

## Plan PDF Column Selection (28/12/2026)
- [x] PDF follows all six selected columns in editor order, with dynamic widths and calculated summary/milestone cells.
- [x] Immediate preview invalidation, saved export/appendix agreement and unchanged prior attachment verified using isolated fixtures.
- [x] Actual PDF header/value/swatch and multi-page regression coverage for A4/A3; no database changes or publication.

## Plan Legend Items (28/12/2026)
- [x] Add Legend Item (colour, label) before or after activities; edit, remove, reset; usable as bar colours; never recolours activities.
- [x] Legend wraps in the PDF on A4/A3 with pagination making room; same in preview, downloads, home exports and new appendices.
- [ ] Dan's real-account check of saving and attaching (isolated fixtures only so far).

## Calendar-First Leave In Days (28/12/2026)
- [x] Private database checks; additive native-days and manager-only sickness rules; preserve legacy rights.
- [x] Calendar request/move, line-manager approvals, manager on-behalf records and private holiday checklist.
- [x] Sanitised eight-week availability calendar for all staff; days throughout leave and approvals.
- [x] Editable, versioned draft leave policy, explicit release and private PDF upload/download.
- [x] Regression, privacy and desktop/mobile checks; review, documentation and commit. No publication or live test writes.

- [ ] Dan: review/save the ERC policy draft and choose whether to release it; complete missing private leave facts or HR-review uncertain entitlements. Real-account UAT remains untested.

## OS refinement
- [x] Phase 1 (28/12/2026): slim lifecycle rail, masthead logo, floating River panel, lightbulb crib cards, bell as Action Centre.
- [x] Library (28/12/2026): controlled documents with types, references, classification, workflow, files, exports, acknowledgements and retention review.
- [x] Library integration (28/12/2026): editable crib cards with permitted Library links, River Library scope (off by default) with local look-up, Assist With River, ISO 9001:2026 references, dump-and-restore check.
- [ ] Waits on Dan: switch River's Library access on per person in Control Centre if wanted; review card wording; confirm signed in. River AI answers and Assist still wait on the approved, verified usage cap.

## P1.03 People & HR Development
- [x] Career profile and private JPEG photo store: 124 isolated checks; additive change applied.
- [x] Recruitment, personal tasks and offboarding: 175 isolated checks; additive change applied, no business rows created.
- [x] Recruitment screen, private To Do List and Today shortcut, optional ERC levels, HR-only offboarding linked.
- [x] Targeted browser checks (15+15 People, 43+43 career/CV, 11+11 leave), role/project/leave/performance regression, 1,665 tests and clean build; independent review clean; docs/people/P1.03-people-hr.md.
- [ ] P1.07: Dan’s full real-account UAT, real HR/recruitment/pathway/retention setup and commissioning; no publication in this package.

## P1.04A Xero Profit & Loss (preview only)
- [x] Read-only Xero Profit & Loss screen in Finance, owner-only, manual refresh, periods, prior comparison, check against Xero's net profit, ranked movements, evidence drill, rule-based River's Reading; additive approval records (0139); docs/xero/profit-and-loss.md.
- [ ] Next turn: employee cost, project controls and same-period operating comparison beside Xero (extension point `PnlOperatingSignals`).
- [ ] P1.07 (waits on Dan): review and publish the Profit & Loss notice, confirm the scope in the Xero developer portal, set `XERO_PNL_RELEASE`, real opt-in and UAT.

## P1.04B Labour Control (29/12/2026)

- [x] Rate entry on person record and onboarding; planner Finance Impact; commission control with 70/85/100 warnings; Action Centre; secured split and unbooked hours; operating figures beside Profit & Loss. Migration 0140. Evidence in docs/finance/P1.04B-labour-control.md.
- [ ] P1.07: real rates, warning levels, one real commission and one closed month checked with a real account.
