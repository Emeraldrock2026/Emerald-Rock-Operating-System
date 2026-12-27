// PlanSure native files. The Microsoft Project bytes are genuine files from MPXJ's own test data and the reader answers beside them
// are the PlanSure reader's real output for those exact bytes (tools/programme-integrity-worker/fixtures/PROVENANCE.md).
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import relationsAnswer from "./fixtures/reader-mpp14relations.json";
import durationAnswer from "./fixtures/reader-mpp14duration.json";
import type { MembershipContext, TenantRole } from "../permissions";
import type { ModuleId } from "../modules";
import { checkNativeAnswer, MAX_NATIVE_BYTES, nativeFileProblem, nativeParserVersion, nativeReadAllowed, readerVerified, sniffNativeFormat, sourceFormatLabel, VALIDATED_READER } from "./native";
import * as nativeModule from "./native";
import { fileFormat, IntegrityInputError, loadNativeSource, loadProgrammeSource, readNormalisedProgramme, runSessionAssessment, sha256Hex, UNAVAILABLE_MESSAGE, type LoadedSource } from "./session";

const fixture = (name: string) => new Uint8Array(readFileSync(resolve(process.cwd(), "tools/programme-integrity-worker/fixtures", name)));
const relations = fixture("mpp14relations.mpp"), durations = fixture("mpp14duration.mpp");
const sqlite = (extra = 100) => new Uint8Array([...new TextEncoder().encode("SQLite format 3"), 0, ...new Array<number>(extra).fill(1)]);
const refused = async (p: Promise<LoadedSource>) => { try { await p; } catch (e) { expect(e).toBeInstanceOf(IntegrityInputError); return (e as Error).message; } throw Error("was not refused"); };
const ready = async (name: string, bytes: Uint8Array, answer: unknown) => { const l = await loadNativeSource(name, bytes, JSON.stringify(answer)); if (l.state !== "ready") throw Error("not ready"); return l; };
const copy = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const context = { tenantId: "00000000-0000-4000-8000-00000000f900", projectId: null, userId: "00000000-0000-4000-8000-00000000f991" };

describe("PlanSure native files: recognising a file from its own bytes", () => {
  it("recognises genuine Microsoft Project bytes and the Asta database signature, and nothing else", () => {
    expect(sniffNativeFormat(relations)).toBe("mpp");
    expect(sniffNativeFormat(sqlite())).toBe("pp");
    for (const other of ["<?xml version=\"1.0\"?><Project/>", "ERMHDR\t19.12", "PK\u0003\u0004", "{\"activities\":[]}", ""]) expect(sniffNativeFormat(new TextEncoder().encode(other))).toBeNull();
  });
  it("refuses before sending: empty, over 20 MB, a name that disagrees with the contents, and unreadable layouts", () => {
    expect(nativeFileProblem("mpp", relations)).toBeNull();
    expect(nativeFileProblem("pp", sqlite())).toBeNull();
    expect(nativeFileProblem("mpp", new Uint8Array())).toBe("This file is empty.");
    expect(nativeFileProblem("pp", relations)).toContain("named .pp but its contents are a Microsoft Project file");
    expect(nativeFileProblem("mpp", sqlite())).toContain("named .mpp but its contents are a Asta Powerproject file");
    expect(nativeFileProblem("pp", new TextEncoder().encode("<1,3,Asta text layout>"))).toContain("older Powerproject layout, which has not been validated yet");
    expect(nativeFileProblem("mpp", new TextEncoder().encode("<?xml"))).toContain("isn't a Microsoft Project .mpp file");
    const big = new Uint8Array(MAX_NATIVE_BYTES + 1); big.set(relations.slice(0, 8));
    expect(nativeFileProblem("mpp", big)).toContain("larger than 20 MB");
    for (const p of [nativeFileProblem("pp", relations), nativeFileProblem("mpp", big)]) expect(p).toContain("Nothing was sent or read.");
  });
  it("treats .pp and .mpp as their own formats, and XML as unavailable", async () => {
    expect([fileFormat("a.pp"), fileFormat("A.MPP"), fileFormat("a.xml"), fileFormat("a.mpt")]).toEqual(["pp", "mpp", "unavailable", "unsupported"]);
    expect(await refused(loadProgrammeSource("a.xml", relations))).toBe(UNAVAILABLE_MESSAGE);
  });
  it("never reads a binary file in the browser: without the reader's answer it is refused, not guessed at", async () => {
    for (const n of ["p.mpp", "p.pp"]) { const m = await refused(loadProgrammeSource(n, relations)); expect(m).toContain("has not been deployed"); expect(m).toContain("Nothing was sent or read."); }
  });
});

describe("PlanSure native files: the reader's answer is tied to the chosen file", () => {
  it("reads the genuine Microsoft Project file: five tasks, the four link types, the one-day lag and stored float", async () => {
    expect(relationsAnswer.source.sha256).toBe(await sha256Hex(relations));
    const l = await ready("Works Rev C.mpp", relations, relationsAnswer);
    expect(l.meta).toEqual({ fileName: "Works Rev C.mpp", sizeBytes: relations.length, sha256: relationsAnswer.source.sha256, format: "mpp", parserVersion: nativeParserVersion });
    expect(l.programme.sourceFormat).toBe("mpp");
    expect(l.programme.activities.map((a) => [a.uid, a.kind, a.durationHours, a.totalFloatHours, a.critical])).toEqual([["0", "summary", 24, 0, true], ["1", "task", 8, 0, true], ["2", "task", 8, 0, true], ["3", "task", 8, 0, true], ["4", "task", 8, 0, true], ["5", "task", 8, 8, false]]);
    expect(l.programme.relationships).toEqual([{ from: "1", to: "2", type: "FS", lagHours: 0 }, { from: "2", to: "3", type: "SS", lagHours: 8 }, { from: "3", to: "4", type: "FF", lagHours: 0 }, { from: "4", to: "5", type: "SF", lagHours: 0 }]);
    expect(l.programme.dataDate).toBeNull();
    expect(l.programme.warnings?.some((w) => w.includes("converted from"))).toBe(false);
    expect(l.programme.warnings?.[0]).toContain("Read directly from the Microsoft Project file with MPXJ 16.10.0");
  });
  it("refuses an answer for another file, another size, another format or from another reader version", async () => {
    const bad = "The reader's answer did not pass PlanSure's checks, so it was discarded. Nothing was assessed.";
    expect(await refused(loadNativeSource("a.mpp", durations, JSON.stringify(relationsAnswer)))).toBe(bad);
    const change = (f: (a: typeof relationsAnswer) => void) => { const a = copy(relationsAnswer); f(a); return JSON.stringify(a); };
    for (const answer of [
      change((a) => { a.source.sizeBytes += 1; }), change((a) => { a.source.format = "pp"; }), change((a) => { a.programme.sourceFormat = "pp"; }),
      change((a) => { a.parser.mpxj = "16.12.2"; }), change((a) => { a.parser.adapter = "someone-else"; }), change((a) => { a.schema = "plansure-native-2"; }),
      change((a) => { a.inventory.read.activities = 5; }), change((a) => { a.programme.relationships.pop(); }), "not json", "null", "[]",
    ]) expect(await refused(loadNativeSource("a.mpp", relations, answer))).toBe(bad);
  });
  it("still copies the programme field by field: a wrong type inside a matching answer is refused, an unexpected field is dropped", async () => {
    const wrong = copy(relationsAnswer) as unknown as { programme: { activities: Record<string, unknown>[] } };
    wrong.programme.activities[1]!["durationHours"] = "8";
    expect(await refused(loadNativeSource("a.mpp", relations, JSON.stringify(wrong)))).toContain("did not pass PlanSure's checks");
    const extra = copy(relationsAnswer) as unknown as { programme: Record<string, unknown> & { activities: Record<string, unknown>[] } };
    extra.programme["trustedScheduleEvidence"] = { verified: true }; extra.programme.activities[1]!["smuggled"] = 1;
    const l = await ready("a.mpp", relations, extra);
    expect(JSON.stringify(l.programme)).not.toMatch(/smuggled|trustedScheduleEvidence/);
  });
  it("needs the file's own totals for an Asta file, so what was not read can be stated", () => {
    const sha256 = "a".repeat(64), pp = copy(relationsAnswer) as unknown as Record<string, Record<string, unknown>>;
    pp["source"] = { ...pp["source"], format: "pp", sha256, sizeBytes: 10 }; pp["programme"]!["sourceFormat"] = "pp";
    expect(checkNativeAnswer(pp, { format: "pp", sha256, sizeBytes: 10 })).toBeNull();
    pp["inventory"]!["file"] = { tasks: 26, milestones: 2, summaries: 10, hammocks: 0, links: 18, calendars: 16 };
    expect(checkNativeAnswer(pp, { format: "pp", sha256, sizeBytes: 10 })?.inventory).toEqual({ activities: 6, relationships: 4, calendars: 2, fileTotals: { tasks: 26, milestones: 2, summaries: 10, links: 18 } });
  });
  it("cannot be imitated by a .json file that says it came from Microsoft Project", () => {
    const p = readNormalisedProgramme(JSON.stringify(relationsAnswer.programme));
    expect(p.sourceFormat).toBe("normalized");
    expect(p.warnings?.some((w) => w.includes("converted from \"mpp\" outside Emerald Rock OS"))).toBe(true);
  });
});

describe("PlanSure native files: what the source cannot supply stays Not assessed", () => {
  const run = async (name: string, bytes: Uint8Array, answer: unknown) => runSessionAssessment({ current: await ready(name, bytes, answer), confirmedDataDate: "2009-03-25T08:00", profile: { allowedOpenStarts: ["1"], allowedOpenFinishes: ["5"] }, context, now: new Date("2026-12-27T10:00:00Z") });
  const status = (r: Awaited<ReturnType<typeof run>>, id: string) => r.report.checks.find((c) => c.id === id)?.status;
  it("keeps the critical path test and CPLI Not assessed, records the confirmed data date and names the reader", async () => {
    const r = await run("a.mpp", relations, relationsAnswer);
    expect([status(r, "criticalPathTest"), status(r, "cpli")]).toEqual(["notAssessed", "notAssessed"]);
    expect(r.audit.dataDateSource).toBe("confirmed by the person running the check");
    expect(r.audit.source.parserVersion).toBe(`mpxj-${VALIDATED_READER.mpxj}+${VALIDATED_READER.adapter}`);
    expect(r.report.programme.sourceFormat).toBe("mpp");
    expect(r.report.summary.relationships).toBe(4);
    expect(status(r, "leads")).toBe("pass"); expect(status(r, "relationshipTypes")).toBe("fail");
  });
  it("leaves elapsed durations unknown: the duration and float checks are Not assessed, the score is provisional and the reason is printed", async () => {
    const l = await ready("d.mpp", durations, durationAnswer);
    expect(l.programme.activities.filter((a) => a.durationHours === null).map((a) => a.uid)).toEqual(["6", "7", "8", "9", "10"]);
    expect(l.programme.activities.filter((a) => a.durationHours === 0)).toEqual([]);
    const r = await run("d.mpp", durations, durationAnswer);
    expect([status(r, "highDuration"), status(r, "highFloat"), status(r, "negativeFloat")]).toEqual(["notAssessed", "notAssessed", "notAssessed"]);
    expect(r.report.summary.provisional).toBe(true);
    expect(r.report.importWarnings.some((w) => w.startsWith("5 activity durations are in elapsed or percentage units"))).toBe(true);
  });
});

describe("PlanSure native files: when the reader may be offered and to whom", () => {
  const health = { ok: true, service: "plansure-native-reader", schema: "plansure-native-1", adapter: VALIDATED_READER.adapter, mpxj: VALIDATED_READER.mpxj, formats: ["pp", "mpp"], maxBytes: MAX_NATIVE_BYTES, networkIsolation: "namespace", storesFiles: false };
  it("accepts only the validated reader that keeps nothing and has no network", () => {
    expect(readerVerified(health)).toBe(true);
    expect(readerVerified({ ...health, networkIsolation: "platform" })).toBe(true);
    for (const h of [{ ...health, mpxj: "16.12.2" }, { ...health, adapter: "x" }, { ...health, networkIsolation: "none" }, { ...health, storesFiles: true }, { ...health, formats: ["mpp"] }, { ...health, maxBytes: 50 * 1024 * 1024 }, { ...health, ok: false }, { ...health, schema: "v2" }, { ...health, service: "other" }, null, "ok", []]) expect(readerVerified(h)).toBe(false);
  });
  const ctx = (role: TenantRole, o: Partial<MembershipContext> = {}): MembershipContext => ({ role, status: "active", commercialAccess: false, tenantActive: true, enabledModules: new Set<ModuleId>(["clients_projects", "programmes"]), ...o });
  it("follows the page's rule on the server: active member, Projects and Programmes on, and the named project open with Programmes on", () => {
    for (const r of ["owner_admin", "resource_manager", "employee"] as const) expect(nativeReadAllowed({ access: ctx(r), activeMember: true, project: null })).toBe(true);
    expect(nativeReadAllowed({ access: ctx("employee"), activeMember: true, project: { viewable: true, programmesOn: true } })).toBe(true);
    for (const denied of [
      { access: null, activeMember: true, project: null }, { access: ctx("employee"), activeMember: false, project: null },
      { access: ctx("employee", { status: "suspended" }), activeMember: true, project: null }, { access: ctx("owner_admin", { tenantActive: false }), activeMember: true, project: null },
      { access: ctx("owner_admin", { enabledModules: new Set<ModuleId>(["clients_projects"]) }), activeMember: true, project: null },
      { access: ctx("owner_admin", { enabledModules: new Set<ModuleId>(["programmes"]) }), activeMember: true, project: null },
      { access: ctx("employee"), activeMember: true, project: { viewable: false, programmesOn: true } }, { access: ctx("owner_admin"), activeMember: true, project: { viewable: true, programmesOn: false } },
    ]) expect(nativeReadAllowed(denied)).toBe(false);
  });
  it("names the source plainly in reports", () => {
    expect([sourceFormatLabel("pp"), sourceFormatLabel("mpp"), sourceFormatLabel("xer")]).toEqual(["Asta Powerproject .pp, read by the PlanSure reader", "Microsoft Project .mpp, read by the PlanSure reader", "xer"]);
  });
});

describe("PlanSure native files: the published site stays off until release is recorded", () => {
  const { isPreviewHost, nativeReleased } = nativeModule;
  it("recognises this project's previews and nothing that merely looks like one", () => {
    for (const h of ["id-preview--33227cd4-f4b1-569a-b159-ba78dade449c.lovable.app", "id-preview-6--33227cd4-f4b1-569a-b159-ba78dade449c.lovable.app", "preview--emerald-crew-compass.lovable.app", "project--33227cd4-f4b1-569a-b159-ba78dade449c-dev.lovable.app", "33227cd4-f4b1-569a-b159-ba78dade449c.lovableproject.com", "localhost"]) expect(isPreviewHost(h), h).toBe(true);
    for (const h of ["emerald-crew-compass.lovable.app", "project--33227cd4-f4b1-569a-b159-ba78dade449c.lovable.app", "os.emeraldrockgroup.com", "id-preview--x.lovable.app.evil.com", "preview.lovable.app", "lovable.app", ""]) expect(isPreviewHost(h), h).toBe(false);
  });
  it("keeps the published site and custom domains off whatever else is set, until the release setting says approved", () => {
    for (const setting of [undefined, "", "yes", "true", "Approved", "approved "]) {
      expect(nativeReleased("emerald-crew-compass.lovable.app", setting)).toBe(false);
      expect(nativeReleased("os.emeraldrockgroup.com", setting)).toBe(false);
    }
    expect(nativeReleased("emerald-crew-compass.lovable.app", "approved")).toBe(true);
    expect(nativeReleased("id-preview--33227cd4-f4b1-569a-b159-ba78dade449c.lovable.app", undefined)).toBe(true);
  });
});
