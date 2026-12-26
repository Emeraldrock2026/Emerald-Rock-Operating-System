// The 16 regression tests of the Programme Integrity Checker v0.1 source package (tests/integrity.test.mjs), run against the native
// engine with the package's synthetic fixture. Expected values are unchanged from the package.
import { describe, expect, it } from "vitest";
import demo from "./fixtures/demo.json";
import demoProfile from "./fixtures/profile.json";
import reference from "./fixtures/reference-v0.1.json";
import syntheticXer from "./fixtures/synthetic.xer?raw";
import { multiXer, xer } from "./fixtures/xer";
import { riverPayload } from "./reports";
import { assessProgramme, compareRevisions, contractReviewChecklist, DEFAULT_PROFILE, findingsCsv, listXerProjects, makeProfile, parseXer, type Programme, type Report } from "./index";

const fixture = (): Programme => structuredClone(demo) as unknown as Programme;
const profile = { allowedOpenStarts: ["1"], allowedOpenFinishes: ["5"], requireResourceLoading: true };
const check = (r: Report, id: string) => { const c = r.checks.find((x) => x.id === id); if (!c) throw Error("no check " + id); return c; };
describe("Programme integrity engine: source package regressions", () => {
  it("1. baseline, durations, float, lags, resources and logic calculations", () => {
    const r = assessProgramme(fixture(), { profile });
    for (const id of ["highDuration", "highFloat", "negativeFloat", "lags", "resources", "hardConstraints", "missedTasks", "bei"]) expect(check(r, id).status, id).toBe("fail");
    expect(check(r, "logic").status).toBe("pass");
    expect(check(r, "milestoneLogic").status).toBe("pass");
    expect(check(r, "relationshipTypes").value).toBe(100);
    expect(check(r, "bei").value).toBe(0.5);
    expect(check(r, "missedTasks").value).toBe(50);
    expect(check(r, "criticalPathTest").status).toBe("notAssessed");
    expect(check(r, "cpli").status).toBe("notAssessed");
    expect(r.summary.provisional).toBe(true);
  });
  it("2. explicit open ends; absent exemptions are flagged", () => {
    expect(check(assessProgramme(fixture()), "successorLogic").status).toBe("fail");
  });
  it("3. cycle detection excludes downstream activities", () => {
    const p = fixture(); p.relationships.push({ from: "4", to: "3", type: "FS", lagHours: 0 });
    expect(check(assessProgramme(p, { profile }), "circularLogic").findings.map((f) => f.uid).sort()).toEqual(["3", "4"]);
  });
  it("4. self cycle", () => {
    const p = fixture(); p.relationships.push({ from: "2", to: "2", type: "FS", lagHours: 0 });
    expect(check(assessProgramme(p), "circularLogic").value).toBe(1);
  });
  it("5. missing and unknown data never passes applicable checks", () => {
    const p = fixture(); p.activities[2]!.totalFloatHours = null; p.activities[2]!.status = "unknown";
    const r = assessProgramme(p);
    expect(check(r, "negativeFloat").status).toBe("notAssessed"); expect(check(r, "logic").status).toBe("notAssessed");
    p.capabilities = { relationships: false };
    expect(check(assessProgramme(p), "circularLogic").status).toBe("notAssessed");
  });
  it("6. dangling external relationship flagged", () => {
    const p = fixture(); p.relationships.push({ from: "outside", to: "3", type: "FS", lagHours: 0 });
    expect(check(assessProgramme(p), "danglingLinks").value).toBe(1);
  });
  it("7. duplicate UID blocks graph", () => {
    const p = fixture(); p.activities.push({ ...p.activities[2]! });
    const r = assessProgramme(p);
    expect(check(r, "duplicateIds").status).toBe("fail"); expect(check(r, "logic").status).toBe("notAssessed");
  });
  it("8. negative lag and out of sequence", () => {
    const p = fixture(); p.relationships[2]!.lagHours = -4;
    p.activities[2]!.actualStart = "2026-12-17T08:00:00";
    const r = assessProgramme(p); expect(check(r, "leads").status).toBe("fail"); expect(check(r, "outOfSequence").status).toBe("fail");
  });
  it("9. external scheduler evidence only when verified", () => {
    const r = assessProgramme(fixture(), { trustedScheduleEvidence: { verified: true, source: "fixture verified by test", testDelayHours: 8, projectFinishDelayHours: 8, remainingCriticalPathHours: 100, projectTotalFloatHours: -10 } });
    expect(check(r, "criticalPathTest").status).toBe("pass"); expect(check(r, "cpli").value).toBe(0.9); expect(check(r, "cpli").status).toBe("fail");
  });
  it("10. removed baseline activity, revision changes and links", () => {
    const baseline = fixture(); baseline.activities[2]!.finish = "2026-12-24T17:00:00";
    const p = fixture(); p.activities = p.activities.filter((a) => a.uid !== "3");
    const r = assessProgramme(p, { baseline, profile });
    expect(check(r, "missedTasks").findings.some((f) => f.code === "A120")).toBe(true);
    expect(compareRevisions(baseline, p).removed[0]?.code).toBe("A120");
  });
  it("11. contract dates and CSV injection guard", () => {
    const p = fixture(); p.activities[4]!.name = "=HYPERLINK(1)";
    const r = assessProgramme(p, { contractMilestones: [{ uid: "5", requiredFinish: "2027-03-01T17:00:00" }] });
    expect(check(r, "milestoneVariance").status).toBe("fail"); expect(findingsCsv(r)).toMatch(/"'=HYPERLINK/);
  });
  it("12. invalid dates and thresholds", () => {
    const p = fixture(); p.activities[2]!.finish = "2027-02-30";
    expect(check(assessProgramme(p), "badDates").status).toBe("fail");
    expect(() => makeProfile({ hoursPerDay: 0 })).toThrow();
  });
  it("13. XER parsing and units", () => {
    const p = parseXer(xer); expect(p.activities.length).toBe(2); expect(p.activities[0]?.totalFloatHours).toBe(-8); expect(p.relationships[0]?.lagHours).toBe(0); expect(p.dataDate).toBe("2026-12-26T17:00"); expect(listXerProjects(xer)[0]?.id).toBe("1");
  });
  it("14. truncated and multi-project XER rejected", () => {
    expect(() => parseXer(xer.replace("%E", ""))).toThrow();
    expect(() => parseXer(multiXer)).toThrow(/Multi-project/);
    expect(parseXer(multiXer, { projectId: "1" }).activities.length).toBe(2);
  });
  it("15. unknown XER lags are not coerced to zero", () => {
    const p = parseXer(xer.replace("PR_FS\t0", "PR_FS\t")); expect(p.relationships[0]?.lagHours).toBeNull();
    expect(check(assessProgramme(p), "lags").status).toBe("notAssessed");
  });
  it("16. contract review requires reviewer evidence and remains separate from score", () => {
    const r = contractReviewChecklist("NEC4", { completion: { status: "reviewed", evidence: "Contract milestone comparison", reviewer: "Planner" } });
    expect(r.items.find((x) => x.id === "completion")?.status).toBe("reviewed");
    expect(r.items.find((x) => x.id === "float")?.status).toBe("pending");
    expect(() => contractReviewChecklist("unknown")).toThrow();
  });
});

describe("Programme integrity engine: checks, weights and coverage", () => {
  it("keeps the package's weights and thresholds exactly", () => {
    expect(DEFAULT_PROFILE.weights).toEqual({ logic: 12, leads: 4, lags: 4, relationshipTypes: 5, hardConstraints: 7, highFloat: 6, negativeFloat: 8, highDuration: 5, invalidDates: 8, resources: 4, missedTasks: 7, criticalPathTest: 8,
      cpli: 7, bei: 7, duplicateIds: 8, danglingLinks: 8, circularLogic: 12, duplicateCodes: 3, calendar: 4, wbs: 3, outOfSequence: 6, milestoneLogic: 4, milestoneVariance: 6, badDates: 6, unknownStatus: 6, nearCritical: 0, criticalContinuity: 0, predecessorLogic: 0, successorLogic: 0 });
    expect(DEFAULT_PROFILE).toMatchObject({ id: "erc-uk-construction-v1", missingLogic: 5, leads: 0, lags: 5, fs: 90, hardConstraints: 5, highFloat: 5, negativeFloat: 0, longDuration: 5, invalidDates: 0, missingResources: 5, missedTasks: 5, cpli: 0.95, bei: 0.95, highFloatDays: 44, longDurationDays: 44, hoursPerDay: 8, requireResourceLoading: false });
  });
  it("reports every check once, and scores and covers the fixture exactly as the package does", () => {
    const r = assessProgramme(fixture(), { profile: demoProfile });
    expect(r.checks.map((c) => c.id).sort()).toEqual(["badDates", "bei", "calendar", "circularLogic", "cpli", "criticalContinuity", "criticalPathTest", "danglingLinks", "duplicateCodes", "duplicateIds", "hardConstraints", "highDuration", "highFloat", "invalidDates", "lags", "leads", "logic", "milestoneLogic", "milestoneVariance", "missedTasks", "negativeFloat", "outOfSequence", "predecessorLogic", "relationshipTypes", "resources", "successorLogic", "unknownStatus", "wbs"]);
    expect(r.profile.id).toBe("erc-demo");
    // Passing weight 89 of assessed weight 137 (score 64.96); assessed 137 of 152 applicable (coverage 90.13). The critical path test (8) and CPLI (7) are the unassessed 15; contract dates (6) are not applicable.
    expect(r.summary).toMatchObject({ activities: 5, eligible: 5, remaining: 3, relationships: 4, score: 64.96, coverage: 90.13, provisional: true, requiresReview: true, passed: 16, failed: 9, notAssessed: 2, notApplicable: 1 });
    expect(r.checks.filter((c) => c.status === "notAssessed").map((c) => c.id).sort()).toEqual(["cpli", "criticalPathTest"]);
    expect(r.disclaimer).toMatch(/not programme acceptance/);
  });
  it("a not-applicable check is left out of both score and coverage, and an unassessed one lowers coverage only", () => {
    const withResources = assessProgramme(fixture(), { profile }), without = assessProgramme(fixture(), { profile: { ...profile, requireResourceLoading: false } });
    expect(without.checks.find((c) => c.id === "resources")?.status).toBe("notApplicable");
    // Resources (weight 4) leaves both sides: 133 assessed of 148 applicable, and its failure no longer counts against the score (89 of 133).
    expect(without.summary).toMatchObject({ coverage: 89.86, score: 66.92 });
    const p = fixture(); for (const a of p.activities) delete a.wbs;
    const noWbs = assessProgramme(p, { profile });
    expect(noWbs.checks.find((c) => c.id === "wbs")?.status).toBe("notAssessed");
    // WBS (weight 3) passed before: 134 assessed of 152 applicable, 86 passing of 134.
    expect(noWbs.summary).toMatchObject({ coverage: 88.16, score: 64.18 });
    expect(withResources.summary).toMatchObject({ coverage: 90.13, score: 64.96 });
  });
  it("is deterministic: the same file and profile give the same report", () => {
    expect(assessProgramme(fixture(), { profile })).toEqual(assessProgramme(fixture(), { profile }));
  });
  it("never assesses the critical path test or CPLI from evidence that is not marked verified", () => {
    for (const ev of [null, { verified: false, source: "typed in", testDelayHours: 8, projectFinishDelayHours: 8, remainingCriticalPathHours: 100, projectTotalFloatHours: 0 }, { verified: true, source: "", testDelayHours: 8, projectFinishDelayHours: 8, remainingCriticalPathHours: 100, projectTotalFloatHours: 0 }]) {
      const r = assessProgramme(fixture(), { trustedScheduleEvidence: ev });
      expect(check(r, "criticalPathTest").status).toBe("notAssessed"); expect(check(r, "cpli").status).toBe("notAssessed");
    }
  });
});

describe("Programme integrity engine: identical to the source package", () => {
  // reference-v0.1.json is the output of the unmodified v0.1 JavaScript package for these inputs, captured when it was brought into the OS.
  const plain = (x: unknown) => JSON.parse(JSON.stringify(x)) as unknown;
  const prof = { id: "erc-demo", allowedOpenStarts: ["1"], allowedOpenFinishes: ["5"], requireResourceLoading: true };
  const base = fixture(); base.activities[2]!.finish = "2026-12-24T17:00:00";
  const cyc = fixture(); cyc.relationships.push({ from: "4", to: "3", type: "FS", lagHours: 0 }, { from: "outside", to: "3", type: "FS", lagHours: 0 }); cyc.activities[1]!.name = "=cmd";
  it("gives the same full reports, CSV, comparison and assistant payload", () => {
    expect(plain(assessProgramme(fixture(), { profile: prof }))).toEqual(reference.a);
    expect(plain(assessProgramme(fixture()))).toEqual(reference.b);
    expect(plain(assessProgramme(fixture(), { profile: prof, baseline: base, contractMilestones: [{ uid: "5", requiredFinish: "2027-03-01T17:00:00" }] }))).toEqual(reference.c);
    expect(plain(assessProgramme(cyc))).toEqual(reference.d);
    expect(plain(compareRevisions(base, fixture()))).toEqual(reference.cmp);
    expect(findingsCsv(assessProgramme(cyc))).toBe(reference.csv);
    expect(plain(riverPayload(assessProgramme(cyc)))).toEqual(reference.river);
  });
  it("reads the synthetic XER into the same programme and report", () => {
    expect(plain(parseXer(syntheticXer))).toEqual(reference.x);
    expect(plain(assessProgramme(parseXer(syntheticXer)))).toEqual(reference.xa);
  });
});
