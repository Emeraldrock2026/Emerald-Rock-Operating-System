# PlanSure focused release — 27/12/2026

## Scope and compatibility

PlanSure is the existing native Programme Integrity Checker in Emerald Rock OS, not a new project or renamed database module.
Menu/masthead/mobile navigation, checker page/sections, project programme action, report/PDF heading and downloaded PDF/CSV/JSON names
now use exact **PlanSure** casing. Report title: **PlanSure — Programme Integrity Assessment**. URLs remain `/t/$tenantId/integrity`,
old `/t/$tenantId/projects/integrity` redirects and `?project=<id>` links. Internal engine/module/permission names stay unchanged.

The deterministic engine/source-package regression fixtures, revision comparison, tab-only session privacy, existing project/module gates
and explicit bounded Ask River handoff remain. No leave/River schema or live settings were changed. River remains off. Dan's separately
approved £20/month is not a credit conversion or permission to activate it in this work.

## Native files: factual outcome

Genuine `.pp` and `.mpp` bytes were successfully read by MPXJ 16.10.0 in a **local isolated Linux process**, then passed through strict
normalisation, the existing deterministic engine and PlanSure PDF/CSV evidence. This is real parsing, not filename sniffing alone, an
XER-export workaround, simulated output or AI inference. Content identification is followed by format-specific MPXJ `AstaFileReader`
and `MPPReader`; UniversalProjectReader was deliberately not used because it accepts other formats (including XML) by content.

**Not connected or enabled:** Java cannot run inside the app's Cloudflare workerd host. A separate authenticated Linux parser service,
reproducible image recipe and authenticated app adapter are built. No Docker runtime was available here, so the image recipe is not
validated. Dan confirmed no approved private Linux host; no host was provisioned/deployed, secrets set or customer files transferred. The app refuses native formats while
unavailable; the file picker enables them only after the validated reader's authenticated health response. This release does not claim
live native-format support until the chosen host and full connection are verified.

## Coverage, supported versions and limitations

| Evidence | Actual result | Limits |
| --- | --- | --- |
| Genuine MPP layout 9, 12, 14 test files from MPXJ LGPL test suite | Each read: 6 activities (1 summary, 5 tasks), 4 links FS/SS/FF/SF; SS + 1 day becomes 8 working hours; source dates, calendars, float preserved | These are saved layouts, not proof of every Microsoft Project version. Docs list Project 98–2019; 98 and actual latest 2016/2019/2021/365 saves not tested |
| MPP duration test | minute/hour/day/week/month → 1/60, 1, 8, 40, 160 working hours; five elapsed-unit tasks remain unknown | Duration/float checks needing those values are Not assessed, not zero |
| MPP task test | source milestone flag retained despite 40-hour duration; Must Start On hard constraint, 45% in progress with actual start | No invented actual finish or corrected milestone flag |
| MPP null task test | 3 blank rows excluded and counted; 3 summaries, 3 tasks; 7.5-hour day gives 75 hours for 10 days | Microsoft Unique IDs, not movable row IDs, drive comparison |
| MPP inserted projects | two external project references flagged; no paths followed | Relationship-dependent checks withheld/provisional; no fetching/merging external project files |
| Genuine Asta PP SQLite application version 170101 sample | Main chart: 8 activities (2 summaries, 6 tasks), 3 FS links, 16 calendars; data date 17/06/2026; duration, status, mandatory constraint preserved | File's independent inventory: 26 tasks + 2 milestones, 10 summaries, 18 links. Other charts/displaced items are not assessed. Exact omitted counts printed; relationship-dependent checks Not assessed and report provisional |
| Asta float/critical chain | no float delivered by reader → unknown, no critical flag invented | Asta buffer/critical-chain types, two-ended/max lags, categories not fully mapped or assessed |
| Critical path test and CPLI | Not assessed for every format | No scheduler/reschedule evidence exists; a file cannot inject it |
| MSPDI XML and P6 PMXML | not added (optional scope) | No secure schema identification/equivalence fixtures; rejected unopened |

Older Asta text-layout PP and encrypted PP are not validated and are refused. MPXJ docs say encrypted/password-protected PP unsupported.
Older PP may not be reliably distinguishable from encrypted/corrupt PP; the message explicitly names all three possibilities.
The public PP sample has no redistribution licence and was not committed. Public MPP files and their hashes/provenance/licence are in
`tools/programme-integrity-worker/fixtures/`. No live/client files were used.

## Security and privacy

- Request authenticated by the existing server middleware. Current active member, active business, Projects+Programmes and named
  project assignment/module are checked using the caller's restricted database client before file bytes are read and before an answer
  is returned. Another tenant's/project's ID is not sufficient. Errors refuse, never widen access; no grants or privileged reads.
- Native transfer requires a separate explicit Send And Read action. XER/JSON remain browser-only. Filename stays in browser; parser
  sees generated name, format and bytes only. Consent is checked server-side. No raw programme ever goes to River.
- Service authenticated with long server-only token; fixed configured HTTPS destination, no redirects or caller-supplied URL/path.
- Parser child runs in an empty network namespace locally; production needs verified namespace isolation or enforced platform egress
  denial. Operator `platform` attestation is not itself a firewall. Prove the host before activation; never trust a health flag as a security audit.
- 20 MiB native input (XER/JSON 50 MiB); 100k activities/500k links; two parsing slots per service; 60s wall/90s CPU; 512 MiB JVM heap;
  8 MiB streamed app response. Production host memory/CPU/process limits mandatory. Oversize/refused/malformed/encrypted inputs get no score.
- Separate generated private temporary folder per request, deleted after completion/failure/timeout; killed process group on timeout.
  Cancellation discards the app answer immediately; remote process may finish within 60s then cleans up. No immediate remote cancellation claim.
- No XML reader, arbitrary path, archive extraction or URL input; XXE/SSRF/zip-bomb payloads cannot reach such paths. Malformed/truncated
  file refusals checked. MPXJ recovered/ignored errors reject the import rather than silently losing rows.
- No file-content/name logging; Java output discarded, operational logs only numeric request/size/time, format and outcome. No persistence,
  storage rows, background retention, new migrations or database writes. Both app and browser verify original byte SHA-256/size/format and
  exact pinned parser versions. Normalized values copied field by field; unsupported values null/absent, never fabricated zeros.

## Verification

Detailed counts are recorded after the final runs below. Tests use synthetic public files or intercepted requests only.

- Full rules: 1,158 passed across 104 test files (including native source/gate/format/refusal/unit/coverage and PDF evidence checks).
- Private parser HTTP/format/security/limits tests: 66 passed, 0 failed, with genuine PP and MPP. Without PP supplied: 52 passed, 14 NOT RUN.
- Real format → strict normalization → deterministic engine → branded PDF/CSV: 15 passed, 0 failed (genuine PP/MPP, no network).
- Production Vite build passed. Latest platform build/typecheck entries are clean.
- Independent read-only review: clean, 0 critical/high.
- Desktop 1280×1800 / mobile 390×1800: **234 passed, 0 failed** (117 per width): native consent/read/error/cancel/PDF 9; existing integrity
  33; XER good/bad release/PDF 7; River return/privacy 7; River mocked flow 25; prior leave/River release controls 15; People invitations 7;
  Project Register 14. Every request intercepted; no live database, parser host or AI call. Stale help-text/button assertions were corrected
  to the actual renamed source and all affected journeys rerun; no known failed check remains.
- Native screenshots and real downloaded PDF text checked; source hash, exact imported evidence, PlanSure title and filenames retained.
- Raw unsigned endpoint requests were blocked with HTTP 403 by the server's origin policy; this is not claimed as exercising authenticated
  handler/RLS integration. Server gate rules were tested with synthetic reads. Real signed-in deployment and RLS integration remain gated.
- The image build, deployed runtime/TLS/egress/memory bounds and actual current-authoring-version files have not been verified. The app
  connection is deliberately not activated. Local parser runs and mocked browser tests are not production hosting verification.

## Deployment approval and rollback

Read `tools/programme-integrity-worker/README.md` for the complete build/deployment contract. Separate approval must name a dedicated Linux
host/destination and any hosting cost; establish TLS/token, no-outbound sandbox and resource limits, build/test the pinned image and prove
full authenticated native-read/cleanup/access-loss journeys there. Only then set the two server secrets and consider separately approved
publication to the unchanged audience/domain. No deployment, spend or publication occurred in this build.

Disable by removing the reader connection/secrets and stopping the service. XER/JSON continue working; no data/schema rollback needed.
A normal code rollback preserves old URLs. Do not roll back prior leave/River migrations.

## Changed areas

- Existing app: navigation/masthead/integrity route/project action; checker/result/export/PDF wording and filenames; browser-only worker
  dispatch for hash-validated native answers. No route/identifier changes.
- `src/lib/domain/programme-integrity/native.ts` and tests; `session.ts` strict native copy path; original scoring unchanged.
- `src/lib/plansure-reader.server.ts` / `.functions.ts` and tests: access, consent, fixed HTTPS adapter, limits/hash checks, revocation.
- `tools/programme-integrity-worker/`: reader/wrapper, pinned container/wheels, notices/provenance/public MPP fixtures, isolated tests.
- Relevant browser mock/journey tests; format/PDF equivalence checks; docs/memory/architecture notes. Generated files and migration history untouched.

Final code is saved on main; the closing reply records the exact commit. Starting release was `4bede56`; `895c4fa` is the intermediate PlanSure checkpoint.

## Release lock for native files (27/12/2026)

Entering `PLANSURE_READER_URL` and `PLANSURE_READER_TOKEN` does not switch Asta and Microsoft Project reading on for the published
site. The server offers native files only when the request arrived on a preview host, or when the server-only setting
`PLANSURE_NATIVE_RELEASE` is exactly `approved`. On the published site and any custom domain, without that setting, the status is
`not_released` and a read is refused before the reader is contacted (`nativeReleased` in `src/lib/domain/programme-integrity/native.ts`).

- Hosted reader checked from the build environment on 27/12/2026: publicly trusted certificate (Let's Encrypt) for
  `plansure-reader.emeraldrockgroup.com`, `/v1/health` without a token answers 401, plain http redirects to https.
- Release step, only after authenticated end-to-end checks, synthetic PP and MPP results and Dan's explicit UAT approval: add
  `PLANSURE_NATIVE_RELEASE=approved`, then publish. Rollback: delete that setting (native files stop at once on the published site),
  or delete the token to stop them everywhere.

## Hosted reader validation (27/12/2026, from c3d3daa)

Target: `https://plansure-reader.emeraldrockgroup.com` (DigitalOcean, London), reader image at adapter 1.0.0. Only the synthetic fixtures
in `tools/programme-integrity-worker/fixtures/PROVENANCE.md` were sent. The token was read from the environment and never printed.

Run and passed
- Trusted certificate; https only; 401 for no token, a wrong token, another auth scheme and a token in the query string; TLS 1.1 refused;
  port 8080 not reachable from outside; no cross-origin headers (a browser cannot call the reader).
- Authenticated health: MPXJ 16.10.0, formats pp and mpp, 20 MiB, storesFiles false, isolation `platform` (the host's own statement).
- `PLANSURE_HOSTED=1 python3 tests/run.py`: 49 passed, 1 failed. All Microsoft Project content checks (layouts 9, 12, 14: counts, four
  link types, lag, dates, durations, units, elapsed left unknown, milestone, hard constraint, 45% progress, blank rows, inserted
  projects), all refusals (password-protected, mismatch, truncated, XML entity, zip, random bytes, non-Asta database, unknown format,
  empty, genuinely oversized body 413, other paths 404) and the busy answer (429) passed.
- `bun tests/format/plansure-hosted.ts` (the app's own server client): 43 passed, 1 failed. Hosted answers for mpp14relations and
  mpp14duration are identical to the pinned local answers; every answer passed the strict fingerprint and size check; engine and PDF
  from a hosted read; wrong token and wrong address read as unreachable; oversized refused before contact; cancel.
- App server: a cross-site request is 403; a same-site request with no sign-in or a forged sign-in token is refused as Unauthorized.
- Built browser files contain no reader address, setting name or token; the token is in no repository or log file.
- Release lock with the project's real preview and published addresses; mocked browser journeys at 1280 and 390 (12 each), including
  not released, unverified and unreachable.

Failed: Asta on the host
- The one failure in both runs: the genuine Asta sample is refused as `damaged` by the host, though the same bytes read locally.
- Cause reproduced locally: Asta files are SQLite; the SQLite driver unpacks its native library into the temporary folder and loads it,
  and a no-execute `/tmp` (Docker's default for `--tmpfs`) refuses that. Microsoft Project files do not use it.
- Fix (adapter 1.0.1): the image now carries the library at `/app/native` (`PLANSURE_SQLITE_LIB_DIR`), so `/tmp` stays no-execute.
  Local reader checks: 68 passed, including an Asta read from a no-execute temporary folder. The image build itself was not run here.
- The app now accepts only adapter 1.0.1, so the host as deployed reads as `unverified` and native files are refused everywhere until
  the host is rebuilt from this commit and restarted. The new health answer (adapter 1.0.1) is the evidence that it was.

Not run
- Asta content checks against the host (11 in the reader run, 4 in the app run): blocked by the failure above.
- A real signed-in person reading a file through the preview against the live reader, including membership, suspended business,
  project and module refusals and loss of access during a read: no test sign-in exists, and none was created. Those rules are covered
  by unit tests with stand-ins only.
- On the host itself: no temporary files left, log holds outcome codes only, outbound traffic blocked, forced time limit.
- The published site: it does not yet contain this code, so the lock was checked as a rule, not on the live site.
- Workerd (the published runtime) calling the reader; the app client was run under Bun.

Token rotation: the reader takes a single token at start, so once restarted with the new one the old cannot be accepted. The container's
start time (`docker inspect -f '{{.State.StartedAt}}' <container>`) being later than the rotation is non-secret evidence of that.

## Hosted reader re-validation after rebuild (27/12/2026, reader built from a7f9262)

Health (authenticated, trusted Let's Encrypt certificate for the exact name, valid to 27/03/2027): adapter `plansure-mpxj-adapter-1.0.1`,
MPXJ 16.10.0, formats pp/mpp, 20 MiB, storesFiles false, isolation "platform". The Asta blocker above is cleared.

| Where | What | Result |
| --- | --- | --- |
| Hosted | `PLANSURE_HOSTED=1 tests/run.py` straight at the reader (MPP layouts 9/12/14, units, elapsed, Asta, refusals, concurrency) | 61 passed, 0 failed; 5 host-only checks not run |
| Hosted | App server client (`tests/format/plansure-hosted.ts`, Bun) incl. Asta, pinned-answer identity, PDF, release lock rule | 47 passed, 0 failed |
| Hosted | Asta answer for SHA-256 `02d889fd…4ff0dde` compared with a fresh local read | byte-for-byte identical JSON: 8 read (2 summaries, 6 tasks), 3 links, 16 calendars; file holds 26 tasks, 2 milestones, 10 summaries, 18 links |
| Hosted | Extra requests: no token, wrong token, other scheme, token in address, no/unknown format, GET/PUT, traversal path, password-protected, 21 MB declared and 21 MB chunked, browser preflight | all refused (401, 400, 404, 501, 422, 413); a small chunked MPP is read normally |
| Local | `tests/run.py` with the pinned JRE and locked packages | 68 passed, 0 failed |
| Local | `tests/format/plansure.ts` (engine, CSV, PDF), once with the local and once with the hosted Asta answer | 15 passed each |
| Local | Rule tests / production build | 1,160 passed (104 files) / clean; browser bundle holds no reader address, setting name, token or `/v1/read` |
| Local app server | Server functions: cross-site 403; same-site with no or forged sign-in "Unauthorized" | 8 of 8 refused |
| Mocked browser | `tests/browser/plansure/check.py` at 1280 and 390 (stand-in reader answers) | 12 passed each |
| Mocked browser | Integrity and XER release journeys at 1280 and 390 | 33 + 7 passed each |

Still not run: a real signed-in person in the preview (membership, suspended business, project, module and mid-read access loss are
covered only by rule tests with stand-ins); the Asta journey in a browser; workerd calling the reader; the published site; and the
host-only checks (no temporary files, log content, outbound block, forced time limit).

Observation, no change made: an unauthenticated PUT or OPTIONS gets the web server's generic 501 page rather than 401. It carries no
data and touches no file.

Host-only diagnostics (no secrets printed):

```sh
C=$(docker ps -q --filter ancestor=<reader image>)
docker inspect -f '{{.State.StartedAt}} net={{.HostConfig.NetworkMode}} ro={{.HostConfig.ReadonlyRootfs}} caps={{.HostConfig.CapDrop}}' $C
docker exec $C sh -c 'ls -A /tmp | wc -l'                       # expect 0 between reads
docker exec $C sh -c 'cat /sys/class/net/*/operstate; ls /sys/class/net'   # expect lo only
docker logs --since 1h $C 2>&1 | grep -vE '^\{"(request|service)": ' | head   # expect nothing: every line is a count/size/time/outcome record
```

## User acceptance report and date presentation (27/12/2026)

**User-reported, not automated proof.** Dan reported that he tested PlanSure by hand in the signed-in preview, that it worked and
that the PDF was very detailed. This is recorded as his report. It was not observed or repeated here, it does not say which file
types or journeys he exercised, and it is not evidence that every workflow passes. It is not release approval:
`PLANSURE_NATIVE_RELEASE` stays unset and nothing was published.

He also reported strange date formatting. Found: programme dates were shown exactly as held (`2026-12-24T17:00:00`), the on-screen
run time was a raw UTC value (`2026-12-27T13:41:00.000Z`) and the PDF run date carried a comma.

Now, in `src/lib/domain/programme-integrity/dates.ts` (display only):

| What | Shown as | Rule |
| --- | --- | --- |
| Programme (source) dates: data date, findings, revision differences, the confirmed-data-date note | `DD/MM/YYYY`, or `DD/MM/YYYY HH:mm` when the file gives a time (seconds only if not zero) | Re-arranged as text from the file's own local value; never a Date object, never shifted between time zones; a date-only value stays date-only |
| Run date (screen and PDF) | `DD/MM/YYYY HH:mm (UK time)` | A real instant shown in Europe/London, whatever the device or business time zone |
| Missing | `None` / `none` | Never a zero or a guess |
| Not a year-first date (for example `03/04/2026`) | `Unreadable date (written in the file as "…")` | Day/month order is never guessed |

Unchanged on purpose: values held in the result, scoring, comparisons, durations, fingerprints, the JSON download, the River
payload and the CSV (its columns are identifiers, counts and an `Evidence JSON` column for re-import; it has no separate
human-readable date column). Download file names keep a year-first day so they sort, now taken from the UK day of the run.
A value the engine reports as malformed is still shown exactly as written. PDF document metadata keeps the true instant.

Checked: `dates.test.ts` (16 tests: day/month ambiguity, leap years, UK clock changes, midnight, missing values, five device time
zones, XER and genuine MPP display and PDF text, revision differences, machine outputs unchanged). Asta display was checked with an
Asta-shaped answer over synthetic bytes, not a genuine `.pp` file (the sample has no redistribution licence and was not fetched
again; no new external call was made). Full rule suite 1,176 passed; mocked journeys at 1280 and 390: integrity 33, XER release 7,
PlanSure 13, River return 7 per width; build clean. Not run: the signed-in preview with these changes, the hosted reader, the
published site.

## Revision Comparison Presentation (27/12/2026)

Dan's authenticated preview UAT report is **user-reported**: PlanSure works, the PDF is very detailed, and he particularly likes
revision comparison. It is not an automated authenticated check or approval to publish/enable native formats for the published site.

Presentation only:
- Changed activity fields: red status with icon and explicit Changed label, pale red row tint and red left accent.
- Added and removed activities/relationships: red change treatment with distinct Added / Deleted labels, never Unchanged.
- Relationship-only changed activities: labelled Changed separately, using the existing relationship differences; activity-field
  counts remain untouched. Both ends of a changed relationship are excluded from the green unchanged list.
- Unchanged activities: green icon/status/label, pale green row tint and green left accent. Means no differences in the fields and
  relationships the existing comparison covers; not a claim that calendars or every source property were compared.
- Excluded activity kinds remain excluded. The current file's existing activity labels carry their eligibility in tab memory; no
  new persistence, source bytes or extra programme fields are retained.
- PDF adds an explicit status column and the same print-legible tints/accents, including unchanged and relationship-only rows.
  Existing comparison detail, branding, pagination, fingerprints and UK date correction remain intact. CSV/JSON remain unchanged
  machine exports; no colour formatting can be represented in CSV and no presentation classifications are added to JSON.
- Dark comparison labels use a scoped brighter red: the first browser check found 4.46:1 contrast; the scoped correction passes
  4.5:1 in both themes at both tested widths. No other status label is restyled.

Verification: 1,180/1,180 tests across 107 files, including four added comparison tests (two display classifications, one UI test,
one PDF drawing test) and all 16 UK date cases. Mixed-status mocked browser: 6/6 checks at 1280 and 6/6 at 390, each covering light
and dark, actual computed tint/accent and badge contrast, wrapping/no page overflow, and downloaded PDF text. Comparison pages 8
and 9 of the synthetic nine-page PDF rendered and visually inspected: no clipping/overlap or print-legibility defect found.

No real signed-in UI check by the agent, hosted reader call, real client file transfer, publication, migration, setting change or
paid activation was performed for this presentation request. Native release lock remains unchanged.

Wider browser regression completed successfully after the comparison commit: 120/120 mocked checks (60 per width at 1280 and
390: integrity 33, XER release/PDF 7, native PlanSure 13, River return 7). Together with the new mixed-comparison journeys this is
132/132 mocked browser checks. Every intercepted run reported no forwarded database requests or unexpected saves. These do not
constitute real authenticated UAT or hosted-reader verification. No app code changed after the clean build and 1,180-test run.
