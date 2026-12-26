# Emerald Rock OS — Programme Integrity Checker
**Version 0.1.0 | Native deterministic assessment module | Source code**

This is a runnable, framework-independent first implementation of ERC's programme integrity checker, designed to be called by the existing Emerald Rock OS (React/TypeScript / Lovable or another web stack). It does not alter the live OS. The check engine is owned by the application and does not require an AI subscription, remote assessment service or scheduling-software licence to evaluate normalized data.

## Run locally

Node.js 20+; the JS engine, demonstration and tests have **no npm dependencies**.

```bash
npm test
npm start
```

Open http://127.0.0.1:8787 in your browser. Upload `fixtures/demo.json` (synthetic, no client data). Use UID `1` for the legitimate open start and `5` for the legitimate open finish; optionally enable resource loading. The application shows scores and check-level evidence, downloads JSON/CSV, and supports browser print-to-PDF. It is a local preview, not a public web server.

Command-line assessment:

```bash
npm run assess -- fixtures/demo.json --profile fixtures/profile.json --out assessment
npm run assess -- current.xer --baseline accepted.xer --project-id 123 --baseline-project-id 123 --out assessment
```

The command writes `assessment.json` (all evidence), `assessment.csv` (Excel-readable findings), and `assessment-river.json` (bounded AI context). The real XLSX and branded PDF production exporters are integration tasks; the preview offers CSV and print/PDF instead.

## Source tree

- `src/integrity.mjs` — canonical model, profile, validation, checks, exact graph cycle detection, scoring.
- `src/xer.mjs` — direct XER parser (single selected project); list projects separately.
- `src/revisions.mjs` — revision comparison with unique stable activity code matching.
- `src/reports.mjs` — export findings and structured River payload.
- `src/contract-review.mjs` — NEC3, NEC4, JCT and generic manual evidence review prompts (no automatic compliance decision).
- `adapters/mpxj_normalise.py` — optional local Java/MPXJ worker for Asta PP, MPP and XML; see below.
- `examples/server.mjs` / `preview.html` — local UI and HTTP example.
- `examples/cli.mjs` — file assessment and audit hashes.
- `tests/` and `fixtures/` — regression tests and synthetic example.

## File formats

| Format | Route in this package | Validation status |
|---|---|---|
| P6 .xer | Native JS parser | Unit-tested with synthetic XER; real-project validation pending |
| Normalized .json | Direct engine model | Regression tests and preview API exercised |
| Asta .pp | Optional isolated MPXJ worker | Python syntax checked, not runtime tested with PP |
| Microsoft .mpp | Optional isolated MPXJ worker | Not runtime tested with MPP |
| Microsoft MSPDI XML / P6 PMXML | Optional isolated MPXJ worker | Not runtime tested with XML |

MPXJ is an open-source schedule import library, separate from the ERC assessment engine. Its documented supported data sources include PP, MPP, XER and both XML flavours. Password-protected PP files are not supported. The worker does not attempt to bypass protection or decode proprietary file formats itself.

Worker setup (Java present and Python 3 environment):

```bash
python -m venv .venv
# Activate the virtual environment for your platform, then:
python -m pip install -r adapters/requirements.txt
python adapters/mpxj_normalise.py my-project.pp > my-project.json
npm run assess -- my-project.json --out pp-assessment
```

For multi-project inputs, choose a verified project using `--index N` (zero-based) in the worker or `--project-id ID` for XER. The direct XER parser rejects an ambiguous multi-project file instead of silently merging projects. The worker may require field mapping changes for particular schedule versions. Validate activity type, status, critical flags, resources, WBS and constraints against original authoring tools before deployment.

## OS integration

Use the library from your trusted backend job, not unrestricted anonymous browsers:

```js
import {
  parseXer, listXerProjects, assessProgramme,
  compareRevisions, findingsCsv, riverPayload, contractReviewChecklist
} from "./src/index.mjs";

const programme = parseXer(decodedXerText, { projectId: selectedProjectId });
const report = assessProgramme(programme, {
  profile: {
    id: "erc-nec4-earthworks-v1",
    hoursPerDay: 8,
    highFloatDays: 44,
    longDurationDays: 44,
    missingLogic: 5,
    allowedOpenStarts: ["101"],
    allowedOpenFinishes: ["205"],
    requireResourceLoading: false
  },
  baseline: acceptedBaselineProgramme, // same project, normalized and approved by user
  contractMilestones: [{ uid: "205", requiredFinish: "2027-05-19T17:00:00" }]
});
const comparison = compareRevisions(acceptedBaselineProgramme, programme);
const manualReview = contractReviewChecklist("NEC4");
const evidenceForRiver = riverPayload(report);
const csv = findingsCsv(report);
```

Suggested integration sequence:
1. Project Controls > Programme Register > upload revision. Preserve **original** bytes in a private tenant/project object store. Compute SHA-256 from bytes before parsing; record uploader, original filename, source format, project/revision ID, selected baseline, upload time and content hash.
2. Server creates a queued assessment job. A restricted worker validates size/type, normalizes the file, and evaluates with a versioned profile. Keep uploaded documents confidential; no external upload required. Reject parsing errors, encrypted files and ambiguous multi-project selections.
3. Persist full report and revision comparison against immutable assessment ID. Persist engine version, parser version, thresholds, exemptions, evidence, coverage, warnings and separate reviewer sign-off. Any rerun produces another assessment, not an overwrite.
4. UI uses summary cards + check table with drill-down to activity IDs. Show provisional, not-assessed and not-applicable statuses. The check table's report data is the single source of truth. Never generate scores in the AI assistant.
5. For SaaS tenancy, foreign keys should bind project/revision/assessment to a tenant; enforce tenant and project membership server-side with database RLS and private object storage policies. Do not accept tenant IDs, storage paths, baseline associations, verified scheduler evidence or reviewer identity merely because they arrived from the browser. Validate baseline belongs to the same tenant/project.
6. Allow River to interpret only the typed findings on request. Restrict context to permitted project and assessment; treat all imported strings as untrusted data. Do not automatically submit programme acceptance or give contractual conclusions.

**No live OS database migration or deployment included:** schema, role policy and storage layout must be matched to the existing project; applying invented table names to production would risk data integrity. The HTTP example only binds loopback, has upload limits and origin checks, but intentionally lacks production authentication, job isolation, malware scanning and rate limiting.

## Canonical data contract

```ts
type Activity = {
  uid: string;                   // unique source record identity, not position/row number
  code?: string | null;          // confirmed stable ID for revision comparison
  name?: string | null;
  kind: "task" | "milestone" | "summary" | "wbs" | "loe" | "hammock" | "external";
  status: "notStarted" | "inProgress" | "complete" | "unknown";
  start?: string | null; finish?: string | null; // exported schedule-local values
  actualStart?: string | null; actualFinish?: string | null;
  durationHours?: number | null; remainingDurationHours?: number | null;
  totalFloatHours?: number | null;
  hardConstraint?: boolean | null; constraint?: string | null;
  calendarId?: string | null; wbs?: string | null;
  hasResource?: boolean; critical?: boolean;
  baselineStart?: string | null; baselineFinish?: string | null;
};
type Relationship = {
  from: string; to: string; // predecessor UID -> successor UID
  type: "FS" | "SS" | "FF" | "SF" | null;
  lagHours: number | null;
};
type Programme = {
  name: string; sourceFormat: string; projectId?: string;
  dataDate?: string | null;
  activities: Activity[]; relationships: Relationship[];
  calendarIds?: string[];
  capabilities?: {relationships?: boolean; resources?: boolean;
    actualDates?: boolean; calendar?: boolean; wbs?: boolean};
  warnings?: string[];
};
```

Dates use ISO local schedule time (no timezone offsets); compare in a common schedule-local time basis. Supply status date exactly, including time of day. Duration, lag and total float quantities are source working hours or approximate conversion to that unit, not elapsed calendar days. Do not convert days to 24 hours or assume every task works the same calendar. A profile's hours/day defines the threshold conversion only.

## Assessment methodology

The 14 DCMA categories are represented in a configurable **ERC profile inspired by DCMA**, not a claim of exact DCMA certification. The GAO Schedule Assessment Guide lists the categories; NASA's published assessment reference illustrates thresholds such as 5% missing logic, 90% FS relationships, and 44 working days. ERC intentionally assesses the remaining eligible activity population rather than restricting all structural checks to baselined tasks; current original duration is used instead of the baseline detail-planning rolling-wave population. These choices are documented per check.

- Exclude summaries, WBS, level-of-effort, hammock, and external placeholders from structural task metrics; count excluded links separately. Identified legitimate open ends are explicit exemptions.
- Compare using full precision then round displayed percentages/ratios. Score = weighted pass points / assessed weight × 100. Coverage = assessed weight / applicable configured weight × 100. Unavailable checks do not score. Score is provisional when coverage is incomplete or blockers exist; never treat a high score as programme acceptance.
- **Logic:** missing predecessor OR successor / incomplete eligible activities; separate diagnostics for each direction. Cycle detection is graph-based. Unresolved external links must be reviewed.
- **Lead/lag/relationship type:** links into incomplete eligible activities. Lag null is not zero.
- **Constraints:** use adapter-mapped hard constraints; unknown mappings make metric unavailable. Review mapping with planner and source-system settings.
- **Float/durations:** use source duration and float; 44 workdays × configured hours/day by default; no CPM recalculation performed. High duration excludes milestones.
- **Invalid dates:** actual dates after the data date, incomplete forecast dates before it, status/actual conflicts, malformed/reversed date diagnostics.
- **Resources:** only when profile requires loading; counts recorded assignment presence (not adequacy or productivity).
- **Missed baseline activities:** accepted baseline tasks due by data date with missing/late completion. BEI includes completed baselined tasks including early completions divided by tasks due. Separate baseline file is preferable. If only embedded baseline finish dates appear, confirm baseline identity and completeness before analysis; excluded missing baseline dates can understate scope. Baseline match uses unique stable activity code, not row index.
- **Critical path test:** genuinely requires a native scheduler reschedule with a controlled delay and comparison; reported not assessed by default. Verified evidence must be independently generated and bound to this exact revision. A critical flag adjacency diagnostic is separate and not a substitute.
- **CPLI:** only with verified external values: (remaining critical path length + project total float) / remaining critical path length. Do not infer from float on individual tasks.
- **Out-of-sequence:** simple source actual endpoint chronology for nonnegative-lag dependencies, no calendar/lags simulation. Review with native retained logic/progress override settings.
- **Contract dates:** compare actual or forecast finish against user-supplied relevant contractual milestone dates. Manual NEC/JCT review prompts do not establish compliance, accepted-programme status or entitlement.

Method references:
- GAO, Schedule Assessment Guide (GAO-16-89G): https://www.gao.gov/assets/gao-16-89g.pdf
- NASA, Schedule Assessment reference: https://www.nasa.gov/wp-content/uploads/2023/06/07-schedule-assessment-for-dummies-jd-r2.pdf
- MPXJ supported formats: https://www.mpxj.org/supported-formats/
- Asta reader and encrypted file limitation: https://www.mpxj.org/howto-read-asta/
- MPXJ Python package usage: https://github.com/joniles/mpxj/blob/master/src.python/mpxj/README.md
- MPXJ Java API: https://www.mpxj.org/apidocs/org/mpxj/Task.html

## Production acceptance gates

The 16 regression tests exercise synthetic data. The local preview HTTP endpoint and CLI were exercised successfully. No genuine project schedules were available for this development. Before release, compare against known well-formed and deliberately defective Asta, P6 and MSP schedules, including multi-calendar, LOE, inter-project links, leads/lags, constraints, split activities, retained logic, baseline deletions, and revisions. Confirm working-hour conversions and P6 constraint code mapping. Verify worker runtime and pin all resolved third-party dependencies with hashes after review. Add a real scheduler for native CPM perturbation, production exporters, authorization and persistent audit storage. Validate larger files in a resource-constrained process without outbound network or external file access, and add per-tenant job quotas.

ERC should own and maintain a versioned benchmark test suite; this protects the credibility of the score and is a differentiator when selling the module.
