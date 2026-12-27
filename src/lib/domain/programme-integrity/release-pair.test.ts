import { describe, expect, it } from "vitest";
import { badXer, goodXer, KNOWN_DEFECTS, pairXer, undatedXer } from "./fixtures/release-pair";
import { buildProfile, emptyProfileForm } from "./presentation";
import { IntegrityInputError, loadProgrammeSource, riverContext, runSessionAssessment, UNAVAILABLE_MESSAGE, type SessionAssessment } from "./session";
import { findingsCsv } from "./reports";

const bytes = (s: string) => new TextEncoder().encode(s);
const NOW = new Date("2027-01-04T09:00:00Z");
/** The same path the screen takes: read the file, declare the two legitimate open ends, run the engine. */
async function assess(text: string, name: string, o: { project?: string; dataDate?: string } = {}): Promise<SessionAssessment> {
  const loaded = await loadProgrammeSource(name, bytes(text), o.project);
  if (loaded.state !== "ready") throw new Error(`not ready: ${loaded.state}`);
  const profile = buildProfile({ ...emptyProfileForm(), openStarts: "M000", openFinishes: "M900" }, loaded.programme);
  if (!profile.ok) throw new Error(profile.error);
  return runSessionAssessment({ current: loaded, profile: profile.profile, ...(o.dataDate ? { confirmedDataDate: o.dataDate } : {}), context: { tenantId: "00000000-0000-4000-8000-00000000f900", projectId: null, userId: "u" }, now: NOW });
}
const byStatus = (a: SessionAssessment, status: string) => a.report.checks.filter((c) => c.status === status).map((c) => c.id).sort();
const found = (a: SessionAssessment, id: string) => a.report.checks.find((c) => c.id === id)!.findings.map((f) => f.code ?? `${f.from}>${f.to}`);
const NOT_ASSESSED = ["bei", "cpli", "criticalContinuity", "criticalPathTest", "missedTasks"];

describe("a known-good control P6 export", () => {
  it("fails nothing, and still does not claim what it could not assess", async () => {
    const a = await assess(goodXer, "good.xer");
    expect(byStatus(a, "fail")).toEqual([]);
    expect(byStatus(a, "notAssessed")).toEqual(NOT_ASSESSED);
    expect(byStatus(a, "notApplicable")).toEqual(["milestoneVariance", "resources"]);
    expect(a.report.summary).toMatchObject({ activities: 8, relationships: 7, score: 100, failed: 0, notAssessed: 5, provisional: true });
    // A clean result is still partial: the five unassessed checks hold coverage below 100%.
    expect(a.report.summary.coverage).toBe(80.41);
    expect(a.report.programme).toMatchObject({ name: "ZZ-GOOD Hawthorn Quay control", sourceFormat: "xer", dataDate: "2027-01-04T08:00" });
  });
});

describe("the same programme with eight known defects", () => {
  it("reports each defect on the activity that carries it, and nothing on the control activities", async () => {
    const a = await assess(badXer, "bad.xer");
    expect(byStatus(a, "fail")).toEqual(["hardConstraints", "highDuration", "highFloat", "invalidDates", "leads", "logic", "negativeFloat", "outOfSequence", "predecessorLogic", "successorLogic"]);
    expect(found(a, "logic")).toEqual(["B200"]);
    expect(found(a, "predecessorLogic")).toEqual(["B200"]);
    expect(found(a, "successorLogic")).toEqual(["B200"]);
    expect(found(a, "leads")).toEqual(["202>221"]);
    expect(found(a, "hardConstraints")).toEqual(["B230"]);
    expect(found(a, "negativeFloat")).toEqual(["B240"]);
    expect(found(a, "highDuration")).toEqual(["B250"]);
    expect(found(a, "highFloat")).toEqual(["B260"]);
    expect(found(a, "invalidDates")).toEqual(["B270"]);
    // B270 was also made to start before its predecessor, which is the one out-of-sequence link.
    expect(found(a, "outOfSequence")).toEqual(["200>227"]);
    // One 80-hour lag among the 20 links into unfinished activities is exactly at the 5% limit: listed as evidence, correctly not a failure.
    expect(a.report.checks.find((c) => c.id === "lags")).toMatchObject({ status: "pass", numerator: 1, denominator: 20, value: 5, threshold: 5 });
    expect(found(a, "lags")).toEqual(["203>222"]);
    const flagged = new Set(a.report.checks.flatMap((c) => c.findings.map((f) => f.code)).filter((c): c is string => !!c));
    expect([...flagged].sort()).toEqual(Object.keys(KNOWN_DEFECTS).filter((k) => k !== "B210" && k !== "B220").sort());
    for (const control of ["duplicateIds", "duplicateCodes", "circularLogic", "danglingLinks", "calendar", "wbs", "badDates", "relationshipTypes", "unknownStatus", "milestoneLogic"]) expect(a.report.checks.find((c) => c.id === control)?.status).toBe("pass");
  });
  it("scores lower than the control, with the same coverage and the same unassessed checks", async () => {
    const [good, bad] = [await assess(goodXer, "good.xer"), await assess(badXer, "bad.xer")];
    expect(bad.report.summary.score).toBeLessThan(good.report.summary.score!);
    expect(bad.report.summary).toMatchObject({ activities: 16, relationships: 21, failed: 10, coverage: 80.41, provisional: true });
    expect(byStatus(bad, "notAssessed")).toEqual(NOT_ASSESSED);
    for (const id of ["criticalPathTest", "cpli"]) expect(bad.report.checks.find((c) => c.id === id)).toMatchObject({ status: "notAssessed", value: null, findings: [] });
  });
  it("gives the same result every time and carries the defects into the spreadsheet and the River excerpt unchanged", async () => {
    const [a, b] = [await assess(badXer, "bad.xer"), await assess(badXer, "bad.xer")];
    expect(JSON.stringify(a.report)).toBe(JSON.stringify(b.report));
    const csv = findingsCsv(a.report);
    for (const code of ["B200", "B230", "B240", "B250", "B260", "B270"]) expect(csv).toContain(`"${code}"`);
    const river = riverContext(a);
    expect(river.payload.summary.score).toBe(a.report.summary.score);
    expect(river.payload.findings.map((f) => f.id).sort()).toEqual([...byStatus(a, "fail"), ...NOT_ASSESSED].sort());
  });
});

describe("dates, several projects and unusable files", () => {
  it("asks which project when one export holds both, and each then matches its own file exactly", async () => {
    const choose = await loadProgrammeSource("pair.xer", bytes(pairXer));
    expect(choose).toMatchObject({ state: "chooseProject", projects: [{ id: "1", name: "ZZ-GOOD Hawthorn Quay control" }, { id: "2", name: "ZZ-BAD Hawthorn Quay defects" }] });
    const [g, b] = [await assess(pairXer, "pair.xer", { project: "1" }), await assess(pairXer, "pair.xer", { project: "2" })];
    expect(g.report.checks).toEqual((await assess(goodXer, "good.xer")).report.checks);
    expect(b.report.checks).toEqual((await assess(badXer, "bad.xer")).report.checks);
    await expect(loadProgrammeSource("pair.xer", bytes(pairXer), "3")).rejects.toBeInstanceOf(IntegrityInputError);
  });
  it("will not run without a data date, and records that a confirmed one came from the person", async () => {
    await expect(assess(undatedXer, "undated.xer")).rejects.toThrow("Confirm the data date");
    await expect(assess(undatedXer, "undated.xer", { dataDate: "04/01/2027" })).rejects.toBeInstanceOf(IntegrityInputError);
    const a = await assess(undatedXer, "undated.xer", { dataDate: "2027-01-04T08:00" });
    expect(a.audit.dataDateSource).not.toBe("file");
    expect(a.report.programme.dataDate).toBe("2027-01-04T08:00");
    expect(byStatus(a, "fail")).toEqual([]);
  });
  it("refuses damaged, mislabelled and unsupported files in plain words, assessing nothing", async () => {
    const refuse = async (name: string, text: string) => loadProgrammeSource(name, bytes(text)).then(() => "accepted", (e: unknown) => (e instanceof IntegrityInputError ? e.message : "wrong error"));
    expect(await refuse("cut.xer", goodXer.slice(0, 900))).toMatch(/Nothing was assessed\.$/);
    expect(await refuse("renamed.xer", "PK\u0003\u0004 not a programme")).toMatch(/Nothing was assessed\.$/);
    expect(await refuse("empty.xer", "")).toBe("This file is empty.");
    expect(await refuse("notes.pdf", "x")).toContain("Choose a Primavera P6 .xer export, an Asta .pp file, a Microsoft Project .mpp file or a normalised .json programme");
    expect(await refuse("programme.xml", goodXer)).toBe(UNAVAILABLE_MESSAGE);
    for (const name of ["programme.pp", "programme.mpp"]) expect(await refuse(name, goodXer)).toMatch(/has not been deployed\. Nothing was sent or read\./);
    expect(UNAVAILABLE_MESSAGE).toContain("Nothing was read or converted.");
    expect(UNAVAILABLE_MESSAGE).toContain("export it from your planning tool as a Primavera P6 .xer file");
  });
});
