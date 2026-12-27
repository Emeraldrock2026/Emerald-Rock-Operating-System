/** Hosted reader, through the app's own server-side client (src/lib/plansure-reader.server.ts): the address and token come only from
 * PLANSURE_READER_URL / PLANSURE_READER_TOKEN and are never printed. Sends only the synthetic fixtures named in
 * tools/programme-integrity-worker/fixtures/PROVENANCE.md; pass the Asta sample's path to include it, otherwise it is NOT RUN.
 *   bun tests/format/plansure-hosted.ts [/path/New_Asta.pp]
 */
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { readerConfig, readerState, readNativeFile } from "../../src/lib/plansure-reader.server";
import { checkNativeAnswer, nativeReleased, type NativeFormat } from "../../src/lib/domain/programme-integrity/native";
import { loadNativeSource, runSessionAssessment } from "../../src/lib/domain/programme-integrity/session";
import { buildIntegrityPdf } from "../../src/lib/programme-integrity-pdf";

let passed = 0, failed = 0;
const notRun: string[] = [];
const check = (name: string, ok: boolean, detail = "") => { if (ok) passed++; else failed++; console.log(ok ? "PASS" : "FAIL", name, ok ? "" : detail); };
const FX = "tools/programme-integrity-worker/fixtures/";
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const context = { tenantId: "00000000-0000-4000-8000-00000000f900", userId: "00000000-0000-4000-8000-00000000f991", projectId: null };

const cfg = readerConfig(process.env);
check("the saved address and token form a usable https configuration", cfg !== null && cfg.base.startsWith("https://"));
if (!cfg) { console.log("stopped: reader settings are not available here"); process.exit(1); }
check("the app's own health check accepts the hosted reader as the validated version", (await readerState(cfg)) === "ready");
check("the app treats a wrong token as unreachable, never ready", (await readerState({ base: cfg.base, token: "x".repeat(48) })) === "unreachable");
check("the app treats a different address as unreachable", (await readerState({ base: cfg.base + "/nowhere", token: cfg.token })) === "unreachable");

async function hosted(name: string, path: string, format: NativeFormat) {
  const bytes = new Uint8Array(readFileSync(path));
  const answer = await readNativeFile(cfg!, format, bytes);
  check(`${name}: hosted reader answers`, answer.ok, answer.ok ? "" : answer.code);
  if (!answer.ok) return null;
  const checked = checkNativeAnswer(JSON.parse(answer.json), { format, sha256: sha(bytes), sizeBytes: bytes.length });
  check(`${name}: answer passes the app's strict check against this file's own fingerprint and size`, checked !== null);
  const loaded = await loadNativeSource(name, bytes, answer.json);
  check(`${name}: loads as a native source with the file's fingerprint`, loaded.state === "ready" && loaded.meta.sha256 === sha(bytes) && loaded.meta.sizeBytes === bytes.length);
  return { bytes, answer: answer.json, loaded };
}

for (const n of ["mpp14relations", "mpp14duration"]) {
  const r = await hosted(`${n}.mpp`, `${FX}${n}.mpp`, "mpp");
  if (!r) continue;
  const pinned = JSON.parse(readFileSync(`src/lib/domain/programme-integrity/fixtures/reader-${n}.json`, "utf8"));
  check(`${n}.mpp: hosted answer is identical to the answer pinned from the local reader`, JSON.stringify(JSON.parse(r.answer)) === JSON.stringify(pinned));
}
for (const n of ["mpp9relations", "mpp12relations", "mpp14task", "mpp14nulltasks", "mpp14subproject"]) await hosted(`${n}.mpp`, `${FX}${n}.mpp`, "mpp");

const rel = await hosted("Genuine Project.mpp", `${FX}mpp14relations.mpp`, "mpp");
if (rel && rel.loaded.state === "ready") {
  const result = runSessionAssessment({ current: rel.loaded, profile: {}, context, now: new Date("2026-12-27T11:00:00Z"), confirmedDataDate: "2006-09-21T08:00" });
  const status = (id: string) => result.report.checks.find(c => c.id === id)?.status;
  check("mpp: 6 activities and 4 links reach the engine; critical path test and CPLI stay Not assessed", result.report.summary.activities === 6 && result.report.summary.relationships === 4 && status("criticalPathTest") === "notAssessed" && status("cpli") === "notAssessed");
  const labels = new Map(rel.loaded.programme.activities.map(a => [a.uid, { code: a.code ?? a.uid, name: a.name ?? "" }]));
  const pdf = await buildIntegrityPdf({ result, labels, businessName: "Synthetic Business", colour: "#0f5132", logo: null, project: null, revision: "Hosted Fixture", timezone: "Europe/London", contractReview: null });
  const text = pdf.text.join("\n");
  check("mpp: PDF from the hosted read has the PlanSure heading, the file's fingerprint and every import warning", new TextDecoder().decode(pdf.bytes.slice(0, 5)) === "%PDF-" && text.includes("PlanSure — Programme Integrity Assessment") && text.includes(rel.loaded.meta.sha256) && result.report.importWarnings.every(w => text.includes(w)));
  // A tampered or mismatched answer must not load.
  const other = new Uint8Array(readFileSync(`${FX}mpp14duration.mpp`));
  check("an answer for one file is refused for another", checkNativeAnswer(JSON.parse(rel.answer), { format: "mpp", sha256: sha(other), sizeBytes: other.length }) === null);
}

const refuse = async (name: string, bytes: Uint8Array, format: NativeFormat, codes: string[]) => { const a = await readNativeFile(cfg, format, bytes); check(name, !a.ok && codes.includes(a.code), a.ok ? "read" : a.code); };
const mpp = new Uint8Array(readFileSync(`${FX}mpp14relations.mpp`));
await refuse("password-protected file is refused as encrypted", new Uint8Array(readFileSync(`${FX}readpassword9.mpp`)), "mpp", ["encrypted"]);
await refuse("Microsoft Project bytes sent as Asta are a mismatch", mpp, "pp", ["mismatch"]);
await refuse("truncated file is refused as damaged", mpp.slice(0, 40000), "mpp", ["damaged"]);
await refuse("random bytes behind a genuine signature are refused", new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, ...crypto.getRandomValues(new Uint8Array(5000))]), "mpp", ["damaged"]);
await refuse("text is refused as unrecognised", new TextEncoder().encode("not a programme"), "mpp", ["unrecognised"]);
let contacted = false;
const over = await readNativeFile(cfg, "mpp", new Uint8Array(20 * 1024 * 1024 + 1), async (i, init) => { contacted = true; return fetch(i, init); });
check("an oversized file is refused by the app before the reader is contacted", !over.ok && over.code === "too_large" && !contacted);
const ac = new AbortController(); ac.abort();
const cancelled = await readNativeFile(cfg, "mpp", mpp, fetch, ac.signal);
check("a cancelled read is reported as cancelled", !cancelled.ok && cancelled.code === "cancelled");
const wrong = await readNativeFile({ base: cfg.base, token: "x".repeat(48) }, "mpp", mpp);
check("a read with a wrong token is refused and tells the app nothing but unreachable", !wrong.ok && wrong.code === "unreachable", wrong.ok ? "read" : wrong.code);

const pp = process.argv[2];
if (pp) {
  const r = await hosted("Genuine Asta.pp", pp, "pp");
  if (r && r.loaded.state === "ready") {
    const result = runSessionAssessment({ current: r.loaded, profile: {}, context, now: new Date("2026-12-27T11:00:00Z"), confirmedDataDate: "2026-06-17T00:00" });
    const status = (id: string) => result.report.checks.find(c => c.id === id)?.status;
    check("Asta: 8 activities and 3 links; provisional; logic, leads and float checks Not assessed; omitted chart totals in evidence", result.report.summary.activities === 8 && result.report.summary.relationships === 3 && result.report.summary.provisional && status("logic") === "notAssessed" && status("leads") === "notAssessed" && status("highFloat") === "notAssessed" && status("negativeFloat") === "notAssessed" && result.report.importWarnings.some(w => w.includes("28 tasks and milestones and 18 links") && w.includes("6 tasks and milestones and 3 links")));
  }
} else notRun.push("Asta .pp through the app (pass the sample's path)");

// The release lock, with this project's real addresses.
check("release lock: preview address allowed, published address refused while the release setting is absent", nativeReleased("id-preview--33227cd4-f4b1-569a-b159-ba78dade449c.lovable.app", undefined) && !nativeReleased("emerald-crew-compass.lovable.app", undefined) && !nativeReleased("emerald-crew-compass.lovable.app", "") && !nativeReleased("emerald-crew-compass.lovable.app", "true"));
check("the release setting is absent in this environment", process.env["PLANSURE_NATIVE_RELEASE"] === undefined);
console.log(`\nplansure hosted (app client): ${passed} passed, ${failed} failed${notRun.length ? "; NOT RUN: " + notRun.join("; ") : ""}`);
process.exit(failed ? 1 : 0);
