# PlanSure — Programme Integrity

PlanSure is the existing Emerald Rock Programme Integrity Checker v0.1, built into Emerald Rock OS as native code (26/12/2026), renamed 27/12/2026 without changing URLs or database identifiers.

For the native PP/MPP work, exact current capabilities, deployment gates and verification, read `plansure-release.md` and `tools/programme-integrity-worker/README.md`. Older notes below describe the first browser-only release; native formats are still disabled until the isolated reader is deployed and the connected runtime verified. The original package guide is kept in
`source-package-README-v0.1.md`.

## What is live in the code

| Part | Where |
| --- | --- |
| Deterministic engine (checks, weights, thresholds, coverage) | `src/lib/domain/programme-integrity/integrity.ts` |
| P6 XER reader | `…/xer.ts` |
| Revision comparison, CSV and assistant payload, contract review prompts | `…/revisions.ts`, `…/reports.ts`, `…/contract-review.ts` |
| OS layer: file limits, strict JSON reading, fingerprint, session assessment, bounded River context | `…/session.ts`, `src/lib/programme-integrity.worker.ts` (local browser worker with a 30-second limit and cancellation) |
| Who may use it | `…/access.ts` |
| Wording and profile form | `…/presentation.ts` |
| Page | `/t/$tenantId/projects/integrity` (`src/routes/_authenticated/t.$tenantId.projects.integrity.tsx`), sections `?view=comparison|contract|river`, project label `?project=<id>` |
| Screen | `src/components/programme-integrity/` |
| Entry points | Main menu > PlanSure (`/t/$tenantId/integrity`, also in the phone menu); a project's Programmes section > Check a programme file. The old `/projects/integrity` address redirects |
| PDF report | `src/lib/programme-integrity-pdf.ts`: real PDF built in the browser from the on-screen result, business logo or name, session-local download |

The engine is a typed port preserving the package’s calculations. `fixtures/reference-v0.1.json` holds the output of the unmodified JavaScript package for the
synthetic fixture and a synthetic XER; `integrity.test.ts` requires the native engine to reproduce it exactly, alongside the package's own 16 regression tests.
One deliberate hardening: XER status, activity type and link codes are looked up in Maps, so a value such as `constructor` in a file is "not recognised" rather than something else.

## Rules

- **Session only.** XER/JSON are read in the browser. Native PP/MPP (only after approved reader deployment) need explicit consent to a transient isolated read; files are never stored, and no database row is written. `PERSISTENCE_AVAILABLE` in `session.ts` is `false`; the screen says so and shows no history.
- **Access.** Active members of an active business with Clients & Projects and Programmes switched on (`canUseProgrammeIntegrity`), enforced by `RequireModule` and the page. A project label is allowed only when the exact-project reads through the existing client (limited by the database to the person's own projects) return the project and Programmes is on for it (`projectBinding`). The checker reads no other stored data.
- **Formats.** `.xer` and normalised `.json`, up to 50 MB. `.pp`, `.mpp` and `.xml` are refused with a plain message: the MPXJ worker (`tools/programme-integrity-worker/`) has now been implemented and locally validated with genuine files, but is not deployed or connected. No native conversion happens in the running OS until that gate is met.
- **Damaged or ambiguous input is refused.** Truncated or malformed XER, unknown activity types, wrong JSON types and oversized files stop before any assessment. A multi-project XER asks which project; projects are never merged.
- **Critical path test and CPLI are always "Not assessed".** `runSessionAssessment` has no input for scheduler evidence, and normalised JSON is copied field by field so a file cannot smuggle it in. There is no native rescheduling.
- **The score is never acceptance.** It is shown as provisional whenever coverage is incomplete or blockers exist, with coverage and the count of unassessed checks. "DCMA-inspired", never DCMA certification.
- **River.** River handoff is implemented with explicit permission-aware confirmation; AI is off. The "For River" section shows and downloads the bounded payload (failed and unassessed checks, at most 15 examples each, strings shortened, bound to business, project and file hash). Nothing is called automatically.
- **Exports.** Spreadsheet CSV (formula-leading cells neutralised, UTF-8 BOM for Excel), full JSON (with the session audit and any manual contract review), print.
- **Contract review.** Manual prompts for NEC3, NEC4, JCT and other forms; an item counts only with recorded evidence; never part of the score.

## Not built, and why

| Gated | Needs |
| --- | --- |
| Saved, versioned assessment history | Dan's approval to apply `proposed/programme_assessments.sql` (additive; not applied, kept outside `drizzle/migrations`), then a server function that re-runs the engine on the stored original file and saves through `save_programme_assessment()`. The acceptance check alongside it is a skeleton that has not been run. |
| Asta `.pp`, Microsoft `.mpp`, MSPDI XML, P6 PMXML | An isolated MPXJ worker (Java + Python), dependency pinning, and validation against real files from each tool. |
| Critical path test, CPLI | A real scheduler reschedule and independently verified evidence bound to the exact revision. |
| River explanation | A River integration with tenant and project permission checks; the bounded payload is ready for it. |
| Real-file validation | The engine has only been run on synthetic data. Compare against known good and deliberately defective P6 exports before relying on scores. |

## Checks

`bunx vitest run src/lib/domain/programme-integrity` · `python3 tests/browser/programme-integrity/check.py [1280|390]` (fully mocked; no database request is forwarded).
