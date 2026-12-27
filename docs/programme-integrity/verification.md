# Programme Integrity Checker v0.1 — OS integration and verification

## What Dan can review

On current main, preserving People commit `ffcde2e`. Open **Projects > More > Programme integrity check**, or a project's **Programmes > Check a programme file**.

Route: `/t/$tenantId/projects/integrity`, optionally `?project=<permitted project UUID>`. Sections are Assessment, Revision comparison, Contract review, For River; URL fields `view`, `q` and `status` keep section/find/filter state. No new register, global visual redesign, permission grant or backend setting.

The real package engine is native TypeScript, not AI scoring or a mock screen. It reads `.xer` and strict normalised `.json`, computes deterministic results, and shows score, weighted coverage, provisional state and all 28 checks grouped with evidence. The synthetic package fixture gives **64.96/100, 90.13% coverage, provisional**, 16 passes, 9 failures, 2 not assessed and 1 not applicable. Critical-path continuity is a separate zero-weight diagnostic and does not substitute for the critical path test.

The screen supports 50 MB limits, original-byte SHA-256, explicit selection for multi-project XER, missing data-date confirmation, adjustable ERC thresholds/hours, explicit legitimate open ends, optional resource loading, accepted-baseline confirmation, original source dates/hours, warnings, activity find/filter, CSV and JSON downloads, and browser Print. A local browser worker runs imports and checks off the UI thread; it can be cancelled and has a 30-second limit. A damaged selected baseline cannot be silently ignored. Embedded baseline dates carry an explicit unverified-identity/completeness warning.

Separate revision comparison uses unique stable activity IDs; manual NEC3/NEC4/JCT review notes never change the deterministic score. River has no connection here: a separate section exposes only bounded findings labelled with the business/project/file hash, without calling anything. No automatic AI call occurs on upload or run.

## Exact source locations

| Files | Purpose |
| --- | --- |
| `src/lib/domain/programme-integrity/{types,integrity,xer,revisions,reports,contract-review,session,access,presentation,index}.ts` | Canonical model, native engine, parser, comparison, safe exports, manual prompts, session boundary, permission mirror and wording |
| `src/lib/domain/programme-integrity/{integrity,session}.test.ts` and `fixtures/` | 43 tests, including all 16 original regressions; demo/profile, synthetic XER and exact original-package output |
| `src/lib/programme-integrity.worker.ts`, `programme-integrity-jobs.ts` | Local browser execution, cancellation/time limit; no network/storage |
| `src/lib/programme-integrity-data.ts` and `.test.ts` | Exact permitted project's display fields and Programmes switch only; 2 mocked read-scope tests |
| `src/components/programme-integrity/{integrity-checker,integrity-results,integrity-extras}.tsx` | Native forms, summary, grouped evidence, exports, comparison, manual review and River payload |
| `src/routes/_authenticated/t.$tenantId.projects.integrity.tsx` | Existing authenticated business/module gates, optional permitted project label, sections and URL state |
| `src/routes/_authenticated/t.$tenantId.projects.$projectId.tsx` | Programme check link within the existing Programmes section |
| `src/lib/domain/navigation.ts` and `.test.ts` | Role/module-aware Projects More menu entry; existing menu tests extended |
| `src/components/app/app-shell.tsx` | Print-only suppression of rail/mobile bar and right rail space; screen appearance unchanged |
| `tests/browser/programme-integrity/check.py` | Repeatable fully mocked native UI journey, imports, outputs and access checks |
| `tools/programme-integrity-worker/{mpxj_normalise.py,requirements.txt,README.md}` | Original optional MPXJ worker retained; not deployed |
| `docs/programme-integrity/` | Original package README, feature notes, unapplied history proposal, evidence and limits |
| `docs/architecture.md`, `AGENTS.md`, `roadmap.md` | Current architecture and outstanding gated work |

## Verification

All browser contexts install request interception **before first navigation**. Auth and stored data are synthetic, every outside host/server call is stopped, and all backend requests are fulfilled locally. Only local app code is allowed through. No real data, invitations, resets, email, files or storage uploads were used.

| Check | Result |
| --- | --- |
| Unmodified source package `node --test` in `/tmp` | 16/16 passed |
| Native engine and session tests | 43/43 passed; full reports/parser output/CSV/comparison/payload match the unmodified package's captured outputs |
| Narrow exact-project data tests | 2/2 passed |
| Existing navigation tests | 18/18 passed |
| Full rule suite | 1,001/1,001 passed across 91 files |
| Native checker browser journey, desktop 1280×1800 / phone 390×844 | 24 checks per width; desktop dark mode, phone light mode |
| Existing People detail sign-in / Add person / invitation checks | 6 / 10 / 8 per width, all passed |
| Existing register/planner/time/expenses/My space/navigation sweep | 12 per width, all passed |
| Build/typecheck | Latest platform check clean; no manual `tsc` |
| Independent review | Clean: 0 critical, 0 high; subsequent changes narrowed project reads and blocked damaged baselines |
| Print report | Browser-generated A4 PDF opened/extracted, 7 pages, includes score, all check names and evidence; browser Print action exercised |

The browser journey exercises: blank state, JSON fixture score/coverage/states, real evidence, filters/find, actual CSV/JSON downloads, Print action, bounded River payload, evidence-only contract review export, optional baseline confirmation and comparison, missing data date, replacement clearing the old score, damaged JSON/baseline, unavailable MPP, ambiguous XER selection, warnings, phone control fit, refresh clearing history, all staff roles, unassigned/unavailable project, business/project module-off, suspended/invited/removed memberships, suspended business, signed-out visitor/client. Mocked refusal demonstrates UI behaviour; it is not a fresh live database policy audit.

Commands: `bun run test --maxWorkers=2`; `python3 tests/browser/programme-integrity/check.py 1280` and `390`; the three `tests/browser/people/` checks and `tests/browser/regression/core.py` at both widths. No older real-session test scripts were run.

## Explicitly gated / unverified

- **Persistence unavailable.** Results exist only in memory in the browser tab (`src/lib/integrity-session.ts`: the latest result for the same person, business and project, kept across in-app navigation such as Ask River and back) and disappear on reload, sign-out, business change, loss of access, Clear result or choosing another file. Nothing is uploaded or added to the register. `PERSISTENCE_AVAILABLE=false`. `docs/programme-integrity/proposed/programme_assessments.sql` is an additive, unapplied draft outside migration history, covering immutable project/revision/file bindings, uploader, source hashes, versions, profile, report, coverage, access policy and server-only saving. Its SQL acceptance file is an explicitly unfinished scaffold, **not executed or a claim of passing database tests**. Before approval, finish synthetic SQL fixtures/assertions, verify source/baseline bindings and add validated file-version foreign keys. No new schema was applied.
- **PP, MPP, MSPDI XML and PMXML unavailable.** Worker source is retained but not deployed; no binary/XML parser or hidden conversion exists. Needs isolated worker deployment and real-file validation. No paid service or secret was requested.
- **Critical path test and CPLI Not assessed.** No calendar-aware reschedule or trusted external scheduler evidence is available. The browser-facing runner has no evidence-verification input; JSON cannot smuggle one in.
- **No River call.** The permitted bounded JSON is available to review/download; an authenticated project-scoped integration would need separate implementation/approval.
- **Synthetic validation only.** No real P6 files, large real schedules, iOS Safari downloads, external scheduler, real clients or published deployment checked. XER mapping still requires validation against known-good/defective native exports before relying on it professionally. Baseline identity is a human confirmation, not proof of contractual acceptance.
- **Shared backend unchanged.** No migration execution, deletion, live record write, role change, email, publishing, seed data, purchases or external activation. Live/archive separation and prior People code remain intact. The feature reaches the published app only after Dan's release review and publication.

## Follow-up, 26/12/2026: own menu item and PDF report

Built on top of `b2b0f46` and the later People commit `ef0b3b4`; the engine, fixtures and earlier tests are unchanged.

| Change | Files |
| --- | --- |
| Programme Integrity is a main-menu item (rail and phone drawer) at `/t/$tenantId/integrity`, for active members with Projects and Programmes on; removed from Projects > More; old address redirects | `src/lib/domain/navigation.ts` (+ test), `src/components/app/app-shell.tsx`, `masthead.tsx`, `section-nav.tsx`, `src/routes/_authenticated/t.$tenantId.integrity.tsx`, `t.$tenantId.projects.integrity.tsx` (redirect), `t.$tenantId.projects.$projectId.tsx` (link) |
| Downloadable PDF report from the exact on-screen result; optional typed revision label | `src/lib/programme-integrity-pdf.ts` (+ test), `src/components/programme-integrity/integrity-checker.tsx`, `integrity-results.tsx` |
| Evidence and comparison wording shared by the screen and the PDF | `src/lib/domain/programme-integrity/presentation.ts`, `integrity-extras.tsx` |

Checked, synthetic data only, every request intercepted before first navigation (`tests/browser/programme-integrity/check.py`, 33 checks at 1280 and at 390): menu item opens the checker without reading the project register; shown or absent by Programmes switch for Owner/Admin, Resource Manager and Employee; the downloaded file starts `%PDF-`, has 8 pages for the package fixture, each numbered "Page n of N", and its extracted text holds the header details, 64.96 / 90.13%, thresholds, every section and activity evidence on later pages; the baseline comparison and a recorded NEC4 review appear; a synthetic PNG logo is embedded on every page, and no logo or an unreadable logo falls back to the business name; PDF, CSV, JSON and Print controls fit at 390. Rule tests in `src/lib/programme-integrity-pdf.test.ts` add a 1,200-activity programme (over 20 pages, 500-item cap note, 900-character name wrapped, unsupported characters replaced).

Limits: the PDF uses the standard Helvetica print font, so characters outside Western European text print as "?". Only PNG and JPEG logos can be placed; an SVG logo prints the business name. The real business logo was not read during testing. The revision label is typed, not read from the file. Each evidence list prints its first 500 items; the CSV holds all. Nothing is saved: the earlier gates (history migration unapplied, PP/MPP/XML unavailable, critical path test and CPLI not assessed, no River call) are unchanged.


## Release verification, 26/12/2026

Fictional data only; every request intercepted before navigation; nothing uploaded, saved, converted or emailed.

- **Good/bad P6 pair** (`src/lib/domain/programme-integrity/fixtures/release-pair.ts`, `release-pair.test.ts`, 7 tests). The control programme fails nothing and scores 100, still provisional at 80.41% coverage with five checks Not assessed (critical path test, CPLI, critical continuity, missed tasks, BEI). The defective programme scores 52.94 with 10 failed checks, each naming its known activity: B200 missing logic, A110→B210 lead, B230 hard constraint, B240 negative float, B250 long duration, B260 high float, B270 actual date after the data date and out of sequence. One 80-hour lag (B220) is listed as evidence and correctly passes at the 5% limit.
- **Screen and downloads** (`tests/browser/programme-integrity/release.py`, 7 checks at 1280 and 390): menu entry, both files, on-screen score equal to the JSON, CSV and an 8-page PDF with the business logo on every page, numbered pages and evidence on later pages; the control PDF contains no defect code. Two projects in one XER wait for a choice; a file with no data date waits for confirmation; cut-off, mislabelled, empty and wrong-type files are refused; a selected authorised project appears in the PDF and an unassigned one offers no file controls.
- **Unsupported formats**: `.pp`, `.mpp` and `.xml` are refused, not converted. The message now tells the person to export a Primavera P6 `.xer` from their planning tool if it offers one. Whether a particular Asta or Microsoft Project version can export `.xer` was not checked.
- **History**: none is kept; the empty state says so.
- Existing journeys re-run at both widths: `check.py` 33, River 25, People `invite.py` 9, Settings `invitations.py` 7 (updated to start from Settings > Users), core 12. Rule tests 1,073. Build clean.
- Not verified: real programme files, the real Emerald Rock logo, the published app.

## Release quality fixes, 26/12/2026 (evening)

Fictional data only; every request intercepted before navigation; River's provider left off.

- **Ask River and back** (`src/lib/integrity-session.ts`, 6 rule tests; `tests/browser/river/return_journey.py`, 7 checks at 1280 and 390): River shows "Back to your programme check"; the same score, counts and revision label return and still make a genuine PDF; findings stay unshared until confirmed; nothing in browser storage, cookies or a browser database; dropped on Clear result, reload, sign-out, removal from the project team and Programmes switched off for the project; a project's result never shows under another project or none. Arriving with a project in the address now asks the database again before showing anything.
- **People checks retargeted**: `people/add_and_invite.py` (8 checks) and `people/detail_sign_in.py` (6 checks) now drive the current Add person, Invite to OS and OS access controls, keeping the original coverage (one profile per double press, plan and no-plan saves, failed send and retry, existing login linked not re-invited, Resource Manager and Employee see no access controls and never request logins).
- Both widths: return journey 7, River 25, `check.py` 33, release 7, add_and_invite 8, detail_sign_in 6, invite 9, invitations 7, core 12. Rule tests 1,079. Build and typecheck clean.
- Limits: the file itself is not kept, so re-running needs it chosen again and the profile boxes return to defaults; sign-out is checked with a made-up sign-in; the HTTP-failure branch of Save and invite and the real email and login service were not exercised.

## PlanSure focused release, 27/12/2026

Current native-format evidence and exact test counts are in `plansure-release.md`. PlanSure has been renamed without URL/schema changes; genuine PP/MPP parsing is implemented and locally tested, but native uploads stay disabled because Dan confirmed no approved parser host. The Docker recipe/deployed runtime is not verified. Full rules: 1,158/1,158; private native reader: 66/66; native-format engine/PDF/CSV: 15/15; mocked browser: 234/234 (117 each at 1280 and 390). Production build and platform typecheck clean; independent review no critical/high. No migration, live writes, AI activation, deployment or publication.
