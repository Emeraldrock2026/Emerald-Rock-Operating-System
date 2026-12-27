# PlanSure native reader (not deployed)

PlanSure is the existing Programme Integrity Checker in Emerald Rock OS. Its URLs, deterministic engine, tab-only result, revision
comparison and River handoff are unchanged. This directory adds a real **MPXJ 16.10.0** reader for `.pp` and `.mpp` files, not a converter
by filename or an AI substitute. The older `mpxj_normalise.py` and `requirements.txt` are retained as source-package history only; **do
not use them** for deployment. Use `plansure_service.py`, `plansure_convert.py` and `requirements.lock` instead.

## What has actually been run

The Python/Java reader and authenticated HTTP wrapper were run locally in the sandbox, with genuine synthetic MPP fixtures from MPXJ's
LGPL test suite and the genuine Asta SQLite PP sample linked in issue 913. The child process had no network (Linux user/network
namespace), and no files were sent outside this sandbox. See `fixtures/PROVENANCE.md` and `docs/programme-integrity/plansure-release.md`.

**Not run:** this container image, or any deployed host. No parser service is connected to the app, so it does not enable PP/MPP in the
file picker's supported formats. It refuses them with an honest message. An authenticated server adapter and ask-before-sending UI
are built and checked with intercepted requests, but are not claimed as live native support.

The app server is Cloudflare workerd: no Java JVM or subprocesses. This separate Linux service is the viable deployment path. No
persistence or migration is needed. Hosting, external destination and deployment need Dan's separate approval.

## Local checks (no hosting)

```sh
python3.13 -m venv /tmp/plansure-venv
/tmp/plansure-venv/bin/pip install --require-hashes --no-deps -r requirements.lock
# JAVA_HOME must point to JRE/JDK 21. No downloads happen when the reader runs.
PLANSURE_PYTHON=/tmp/plansure-venv/bin/python JAVA_HOME=/path/to/jdk \
  PLANSURE_PP_FIXTURE=/path/to/New_Asta.pp python3 tests/run.py
```

Without `PLANSURE_PP_FIXTURE`, the 14 Asta checks are explicitly NOT RUN. The PP sample has no licence, so it is not redistributed.
The committed MPP samples and the two captured JSON answers under `src/lib/domain/programme-integrity/fixtures/reader-*` are unmodified
reader output for synthetic test files. No client files are used. `fixtures/PROVENANCE.md` records all hashes and expected results.

## Deployment, only after separate approval

1. Approve a dedicated Linux host/container platform, its audience (only the app server), destination and any cost. Java cannot be added
   to the existing OS server. Keep the reader private behind TLS and an unguessable service token; no browser calls it directly.
2. Build `Dockerfile`. Python 3.13 and JRE 21 base images are digest-pinned; package wheels are hash-pinned. Check image dependencies and
   licensing again before deploying. No Docker runtime was available here, so the container recipe has not been exercised here. After deploying, run `PLANSURE_HOSTED=1 PLANSURE_PP_FIXTURE=... python3 tests/run.py` and `bun tests/format/plansure-hosted.ts <pp sample>` from the app's environment.
3. Set `PLANSURE_PARSER_TOKEN` (>=32 random characters, secret). The service refuses to start without it. Default `PLANSURE_NETWORK=namespace`
   refuses reads if an empty user/network namespace cannot be made. Some container platforms prohibit this: use `platform` **only after**
   the operator verifies an enforced host outbound firewall (deny all, including DNS, HTTP, metadata and private networks). This flag is
   an operator attestation, not a firewall. The deployment must prove it; a health response alone does not prove host security.
4. Read-only filesystem, private `/tmp` tmpfs (at least 256 MB; it may be no-execute, since from adapter 1.0.1 the image carries the
   SQLite driver's native library at `/app/native` and Asta reading no longer loads anything from `/tmp`), 1 GiB container memory, CPU and process limit, no root, no extra
   capabilities, no-new-privileges. The example Docker run command in the Dockerfile is guidance, not deployment permission. Default
   namespace isolation may require host configuration; never relax it silently.
5. Put the reader URL and the same token in the app's server-only secrets `PLANSURE_READER_URL` and `PLANSURE_READER_TOKEN`, never VITE
   variables. TLS URL only (localhost HTTP allowed solely for isolated tests). Do not change application access settings or publish yet.
6. As a real signed-in authorised member, verify health, consent, native PP/MPP reads, source counts/units/progress and SHA-256, error
   cases, permission loss during a read, temporary-file cleanup, TLS and outbound denial. Verify no content reaches logs. Run the app's
   production build and desktop/mobile checks; use sanitised fixtures only until this integration is accepted.
7. Only then separately approve release publication to the existing audience/domain. The app enables native formats only if health
   reports the exact validated adapter/MPXJ version, both formats, size limit, no persistence and isolation. No extra grants are created.

## Contract, bounds and cleanup

- `GET /v1/health` and `POST /v1/read` both require `Authorization: Bearer <service token>`; no unauthenticated metadata is returned.
- Read: raw bytes, `X-PlanSure-Format: pp|mpp`. No filename, tenant details or user identity is sent to the reader. There are no paths,
  URLs, archives, commands, queries, external documents, uploads to storage, or database credentials in its contract.
- The app rechecks authenticated active tenant membership, active tenant, Projects and Programmes and project assignment/module
  (when named) **before file bytes are read** and again before returning the answer. It requires explicit consent. It uses the caller's
  restricted client, not a privileged client. All lookup failures refuse access.
- Limits: 20 MiB native input (XER/JSON remain 50 MiB); 100,000 activities / 500,000 links; two active reader processes per service;
  60-second wall limit, 90 CPU seconds, 512 MiB JVM heap. App accepts at most 8 MiB response, streamed/bounded. Oversized output is refused.
  A host-level memory/process bound is still required. More than two reads are refused, not queued.
- One private temporary directory per read (mode 0700), generated filename only. Removed in a `finally` after success, failure, timeout
  or error; timeout kills the whole child process group. Browser cancellation aborts the app request and ignores a late answer; the reader
  may continue until completion or its 60-second bound, then deletes files. There is no promise of immediate remote cancellation.
- Binary formats only: SQLite signature plus required Asta tables, or OLE2 signature plus MPPReader. No UniversalProjectReader: it would
  also accept mislabelled XML or archives. Format-specific MPXJ readers then establish the actual application/type. XML, zip files and
  other layouts are refused unopened. No XML reader is invoked; XXE/SSRF inputs cannot reach XML parsing.
- Minimal reader logs: outcome code, numeric request id, format, byte count and duration. Java stdout/stderr discarded. No names,
  content, access token, caller address or raw parser errors. No audit/database writes.
- All answers carry exact original SHA-256, size, format and pinned parser versions. App and browser re-check them; normalized values
  are copied field by field. Missing/elapsed/unsupported values are null/absent, never a pretend zero. MPXJ recovered/ignored errors refuse the whole import.

## What is and is not assessed

- MPP layouts 9, 12, 14 were read successfully (2000–2003, 2007, 2010+); these tests do not prove every later Microsoft Project release.
  MPXJ documents 98–2019 reading, but Project 98 and actual 2016/2019/2021/365 saves were not available here.
- PP SQLite application version 170101 read successfully. The sample's main chart has 8 activities/3 links; the whole file has 28
  tasks/milestones/18 links. Independent read-only SQLite counts expose the difference. Other charts/displaced tasks are not silently
  claimed as assessed. Asta relationship-dependent checks stay Not assessed and the assessment is provisional because chart/link
  semantics are not fully validated. The older PP layout and encrypted PP are refused, not advertised as supported.
- Stored local dates remain local strings; no rescheduling/timezone shifts. Working duration conversion uses the file's own unit defaults.
  Elapsed and percent units stay unknown; source critical flags are not invented when float is unavailable. MSP summary/milestone flags
  remain source flags (milestones may have non-zero duration). Microsoft Unique IDs, not movable row numbers, identify activities.
- Embedded baselines, Asta buffers/critical chain and separate start/end/max lag rules are not assessed. Inserted MPP projects are not
  fetched; warnings and relationship capability mark them incomplete/provisional. Critical path test/CPLI always stay Not assessed.
- MSPDI XML and P6 PMXML are optional and were deliberately not added: no validated schema/equivalence fixtures yet. XER reader and
  deterministic source-package fixtures are unchanged.

## Disable/rollback

Remove/disable the two app reader secrets, stop the isolated service, and leave XER/JSON available. No stored data or schema exists to
roll back. Revert the UI/reader code via a normal release if required, preserving the existing `/t/$tenantId/integrity` and compatibility
redirect. Leave/River migrations and live state are outside this work and must not be rolled back.
