/** End-to-end format equivalence: real PP/MPP reader output, strict normalisation, unchanged deterministic engine and PDF evidence.
 * Arguments: genuine .pp path and its captured PlanSure answer JSON. These remain outside the repo because the public PP fixture has
 * no redistribution licence. MPP bytes/answers are the committed MPXJ test files. No network or app backend is used.
 * bun tests/format/plansure.ts /tmp/New_Asta.pp /tmp/pp-answer.json
 */
import { readFileSync } from "node:fs";
import { strict as assert } from "node:assert";
import { loadNativeSource, runSessionAssessment } from "../../src/lib/domain/programme-integrity/session";
import { findingsCsv } from "../../src/lib/domain/programme-integrity/reports";
import { buildIntegrityPdf } from "../../src/lib/programme-integrity-pdf";
let passed = 0;
const check = (name: string, ok: boolean) => { assert(ok, name); passed++; console.log("PASS", name); };
const context = { tenantId: "00000000-0000-4000-8000-00000000f900", userId: "00000000-0000-4000-8000-00000000f991", projectId: null };
const ppPath = process.argv[2], ppJson = process.argv[3];
if (!ppPath || !ppJson) throw Error("Supply genuine PP bytes and the reader's actual answer; nothing is faked.");
const sources = [
  ["Genuine Asta.pp", ppPath, ppJson],
  ["Genuine Project.mpp", "tools/programme-integrity-worker/fixtures/mpp14relations.mpp", "src/lib/domain/programme-integrity/fixtures/reader-mpp14relations.json"],
] as const;
for (const [name, path, answerPath] of sources) {
  const bytes = new Uint8Array(readFileSync(path));
  const loaded = await loadNativeSource(name, bytes, readFileSync(answerPath, "utf8"));
  if (loaded.state !== "ready") throw Error("not ready");
  const pp = name.endsWith(".pp");
  check(`${name}: native format preserved, with actual file fingerprint and parser version`, loaded.programme.sourceFormat === (pp ? "pp" : "mpp") && loaded.meta.sizeBytes === bytes.length && loaded.meta.parserVersion === "mpxj-16.10.0+plansure-mpxj-adapter-1.0.0");
  const result = runSessionAssessment({ current: loaded, profile: {}, context, now: new Date("2026-12-27T11:00:00Z"), confirmedDataDate: "2006-09-21T08:00" });
  const status = (id: string) => result.report.checks.find(c => c.id === id)?.status;
  check(`${name}: genuine counts reach the unchanged engine`, result.report.summary.activities === (pp ? 8 : 6) && result.report.summary.relationships === (pp ? 3 : 4));
  check(`${name}: no critical path test or CPLI invented`, status("criticalPathTest") === "notAssessed" && status("cpli") === "notAssessed");
  if (pp) {
    check("Asta: incomplete chart/link interpretation is provisional and relationship rules Not assessed", result.report.summary.provisional && status("logic") === "notAssessed" && status("leads") === "notAssessed");
    check("Asta: unavailable float stays Not assessed", status("highFloat") === "notAssessed" && status("negativeFloat") === "notAssessed");
    check("Asta: exact omitted chart totals remain in evidence", result.report.importWarnings.some(w => w.includes("28 tasks and milestones and 18 links") && w.includes("6 tasks and milestones and 3 links")));
  }
  const labels = new Map(loaded.programme.activities.map(a => [a.uid, { code: a.code ?? a.uid, name: a.name ?? "" }]));
  const pdf = await buildIntegrityPdf({ result, labels, businessName: "Synthetic Business", colour: "#0f5132", logo: null, project: null, revision: "Native Fixture", timezone: "Europe/London", contractReview: null });
  const text = pdf.text.join("\n");
  check(`${name}: real PDF has PlanSure heading, original hash, parser and file name`, new TextDecoder().decode(pdf.bytes.slice(0, 5)) === "%PDF-" && text.includes("PlanSure — Programme Integrity Assessment") && text.includes(loaded.meta.sha256) && text.includes(loaded.meta.parserVersion) && text.includes(name));
  check(`${name}: every import warning is printed unchanged in PDF`, result.report.importWarnings.every(w => text.includes(w)));
  check(`${name}: CSV exports exact check states`, findingsCsv(result.report).includes('"cpli","Critical Path Length Index","notAssessed"'));
}
console.log(`${passed} native format/engine/PDF checks passed; nothing was uploaded or saved`);
