// How PlanSure writes dates for people: DD/MM/YYYY for programme dates (as text, never time-zone shifted) and DD/MM/YYYY HH:mm in
// UK time for when a report was produced. Machine values (JSON, CSV evidence, fingerprints, comparisons, scoring) must not change.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import demo from "./fixtures/demo.json";
import relationsAnswer from "./fixtures/reader-mpp14relations.json";
import { goodXer } from "./fixtures/release-pair";
import { formatSourceDate, reportFileStamp, reportTimestamp, sourceDate } from "./dates";
import { buildProfile, comparedValue, describeFinding, emptyProfileForm, type ActivityLabels } from "./presentation";
import { findingsCsv } from "./reports";
import { assessmentJson, loadNativeSource, loadProgrammeSource, runSessionAssessment, sha256Hex, type LoadedSource, type SessionAssessment } from "./session";
import { buildIntegrityPdf } from "../../programme-integrity-pdf";

type Ready = Extract<LoadedSource, { state: "ready" }>;
const context = { tenantId: "00000000-0000-4000-8000-00000000f900", projectId: null, userId: "00000000-0000-4000-8000-00000000f991" };
const enc = (s: string) => new TextEncoder().encode(s);
const ready = (l: LoadedSource): Ready => { if (l.state !== "ready") throw Error("not ready"); return l; };
const labelsOf = (l: Ready): ActivityLabels => new Map(l.programme.activities.map((a) => [a.uid, { code: a.code ?? a.uid, name: a.name ?? "" }]));
const pdfText = async (result: SessionAssessment, labels: ActivityLabels) =>
  (await buildIntegrityPdf({ result, labels, businessName: "Synthetic Consultancy", colour: "#0f5c45", logo: null, project: null, revision: "", contractReview: null })).text.join("\n");
const ISO_LIKE = /\b\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2})/;
const TZ = process.env["TZ"];
afterEach(() => { if (TZ === undefined) delete process.env["TZ"]; else process.env["TZ"] = TZ; });

describe("programme (source) dates", () => {
  it("writes day before month, so 3 April and 4 March cannot be confused", () => {
    expect(formatSourceDate("2026-04-03")).toBe("03/04/2026");
    expect(formatSourceDate("2026-03-04")).toBe("04/03/2026");
    expect(formatSourceDate("2026-12-27")).toBe("27/12/2026");
  });
  it("never guesses at a day-first, month-first or otherwise ambiguous value", () => {
    for (const v of ["03/04/2026", "04-03-2026", "3 Apr 2026", "2026-4-3", "20260403", "2026-04-03T08:00Z", "2026-04-03T08:00+01:00", "Tue Apr 03 2026", 1775203200000, new Date(0), {}]) expect(formatSourceDate(v)).toBeNull();
    expect(sourceDate("03/04/2026")).toBe('Unreadable date (written in the file as "03/04/2026")');
  });
  it("accepts 29 February only in a leap year, and refuses impossible days", () => {
    expect(formatSourceDate("2028-02-29")).toBe("29/02/2028");
    expect(formatSourceDate("2000-02-29T17:00")).toBe("29/02/2000 17:00");
    for (const v of ["2027-02-29", "2100-02-29", "2026-02-30", "2026-04-31", "2026-13-01", "2026-00-10", "2026-06-00", "2026-06-10T24:00", "2026-06-10T08:60"]) expect(formatSourceDate(v)).toBeNull();
  });
  it("keeps date-only values date-only and keeps a time the file gave, midnight included", () => {
    expect(formatSourceDate("2026-12-27")).toBe("27/12/2026");
    expect(formatSourceDate("2026-12-27T00:00")).toBe("27/12/2026 00:00");
    expect(formatSourceDate("2026-12-27T00:00:00")).toBe("27/12/2026 00:00");
    expect(formatSourceDate("2026-12-26 17:00")).toBe("26/12/2026 17:00"); // as written in a P6 export
    expect(formatSourceDate("2026-12-31T23:59:00")).toBe("31/12/2026 23:59");
    expect(formatSourceDate("2026-12-31T23:59:30")).toBe("31/12/2026 23:59:30"); // seconds shown only when the file has them
  });
  it("leaves wall-clock times alone across UK clock changes and on any device time zone", () => {
    for (const zone of ["Europe/London", "America/Los_Angeles", "Pacific/Kiritimati", "Asia/Kolkata", "UTC"]) {
      process.env["TZ"] = zone;
      expect(formatSourceDate("2026-03-29T01:30")).toBe("29/03/2026 01:30"); // a time UK clocks skip
      expect(formatSourceDate("2026-10-25T01:30")).toBe("25/10/2026 01:30"); // a time UK clocks repeat
      expect(formatSourceDate("2026-06-30T00:00")).toBe("30/06/2026 00:00");
      expect(formatSourceDate("2026-01-01")).toBe("01/01/2026");
    }
  });
  it("says so when a date is missing or unreadable", () => {
    for (const v of [null, undefined, "", "   "]) { expect(sourceDate(v)).toBe("None"); expect(sourceDate(v, "Not in file")).toBe("Not in file"); }
    expect(sourceDate("soon")).toBe('Unreadable date (written in the file as "soon")');
    expect(sourceDate(20260403)).toContain("Unreadable date");
  });
});

describe("report timestamps", () => {
  it("are DD/MM/YYYY HH:mm in UK time, in winter and summer, on any device time zone", () => {
    for (const zone of ["Europe/London", "America/Los_Angeles", "Pacific/Kiritimati", "UTC"]) {
      process.env["TZ"] = zone;
      expect(reportTimestamp("2026-12-27T13:41:00.000Z")).toBe("27/12/2026 13:41");
      expect(reportTimestamp("2026-07-01T13:41:00.000Z")).toBe("01/07/2026 14:41");
      expect(reportTimestamp("2026-04-03T08:05:00Z")).toBe("03/04/2026 09:05");
    }
  });
  it("follows the UK clock changes", () => {
    expect(reportTimestamp("2026-03-29T00:59:00Z")).toBe("29/03/2026 00:59");
    expect(reportTimestamp("2026-03-29T01:00:00Z")).toBe("29/03/2026 02:00");
    expect(reportTimestamp("2026-10-25T00:30:00Z")).toBe("25/10/2026 01:30");
    expect(reportTimestamp("2026-10-25T01:30:00Z")).toBe("25/10/2026 01:30");
  });
  it("writes midnight as 00:00 and rolls the day in UK time, not UTC", () => {
    expect(reportTimestamp("2026-12-27T00:00:00.000Z")).toBe("27/12/2026 00:00");
    expect(reportTimestamp("2026-06-30T23:30:00Z")).toBe("01/07/2026 00:30");
    expect(reportFileStamp("2026-06-30T23:30:00Z")).toBe("2026-07-01");
    expect(reportFileStamp("2026-12-27T13:41:00.000Z")).toBe("2026-12-27");
    expect(reportTimestamp("2028-02-29T12:00:00Z")).toBe("29/02/2028 12:00");
  });
  it("does not guess when the instant has no offset or is not a date", () => {
    for (const v of [null, undefined, "", "2026-12-27T13:41", "2026-12-27", "27/12/2026 13:41", "yesterday", 0]) expect(reportTimestamp(v)).toBe("Not recorded");
  });
});

describe("dates inside findings and revision differences", () => {
  it("formats the date fields of a finding and leaves everything else as it was", () => {
    const d = describeFinding({ uid: "9", code: "M900", reason: "Late", requiredFinish: "2027-03-04T17:00", finish: "2027-04-03T17:00:00", baselineFinish: "2028-02-29", actualFinish: null, calendarDaysLate: 30, durationHours: 16 }, new Map(), 8);
    expect(d.detail).toBe("Required by: 04/03/2027 17:00 · Finish in file: 03/04/2027 17:00 · Baseline finish: 29/02/2028 · Actual finish: None · Calendar days late: 30 · Duration: 16 h (2 days at 8 h/day)");
    // A value the engine itself reports as malformed is shown exactly as written, never re-read.
    expect(describeFinding({ uid: "1", reason: "Malformed start", field: "start", observed: "03/04/2026" }, new Map(), 8).detail).toBe("Field: start · Value in file: 03/04/2026");
  });
  it("formats compared dates and leaves other compared values alone", () => {
    expect(comparedValue("finish", "2026-12-24T17:00:00", 8)).toBe("24/12/2026 17:00");
    expect(comparedValue("actualStart", null, 8)).toBe("None");
    expect(comparedValue("start", "24.12.2026", 8)).toContain("Unreadable date");
    expect(comparedValue("name", "2026-12-24 works", 8)).toBe("2026-12-24 works");
    expect(comparedValue("durationHours", 8, 8)).toBe("8 h (1 days at 8 h/day)");
  });
});

describe("what is shown for each kind of file, and what must not change", () => {
  it("P6 XER: data date, contract date and milestone finish read day-first; scoring, CSV and JSON keep the file's own values", async () => {
    const loaded = ready(await loadProgrammeSource("good.xer", enc(goodXer)));
    const m = loaded.programme.activities.find((a) => a.code === "M900")!;
    const profile = buildProfile({ ...emptyProfileForm(), openStarts: "M000", openFinishes: "M900" }, loaded.programme);
    if (!profile.ok) throw Error(profile.error);
    const run = (now: Date) => runSessionAssessment({ current: loaded, profile: profile.profile, contractMilestones: [{ uid: m.uid, requiredFinish: "2027-01-02T17:00" }], context, now });
    const a = run(new Date("2027-06-30T23:30:00Z")), b = run(new Date("2027-01-04T09:00:00Z"));
    expect(a.report.programme.dataDate).toBe(loaded.programme.dataDate); // still exactly as in the file
    const text = await pdfText(a, labelsOf(loaded));
    expect(text).toContain(`Data date | ${formatSourceDate(loaded.programme.dataDate)} (from the file)`);
    expect(text).toContain("Run date | 01/07/2027 00:30 (UK time, Europe/London)");
    expect(text).toContain("Required by: 02/01/2027 17:00");
    expect(text).toContain(`Finish in file: ${formatSourceDate(m.finish)}`);
    expect(text).not.toMatch(ISO_LIKE);
    // Machine outputs are untouched, and the run time never changes the result.
    expect(findingsCsv(a.report)).toContain('""requiredFinish"":""2027-01-02T17:00""');
    expect(JSON.parse(assessmentJson(a)).report.programme.dataDate).toBe(loaded.programme.dataDate);
    expect(a.audit.createdAt).toBe("2027-06-30T23:30:00.000Z");
    expect(a.report).toEqual(b.report); expect(a.audit.source.sha256).toBe(b.audit.source.sha256);
  });
  it("Microsoft Project MPP (genuine bytes and reader answer): confirmed data date and import note read day-first", async () => {
    const bytes = new Uint8Array(readFileSync(resolve(process.cwd(), "tools/programme-integrity-worker/fixtures/mpp14relations.mpp")));
    const loaded = ready(await loadNativeSource("relations.mpp", bytes, JSON.stringify(relationsAnswer)));
    const a = runSessionAssessment({ current: loaded, profile: {}, context, now: new Date("2026-12-27T13:41:00Z"), confirmedDataDate: "2009-04-03T08:00" });
    expect(a.report.programme.dataDate).toBe("2009-04-03T08:00");
    expect(a.report.importWarnings).toContain("The file carried no readable data date. 03/04/2009 08:00 was confirmed by the person running the check.");
    const text = await pdfText(a, labelsOf(loaded));
    expect(text).toContain("Data date | 03/04/2009 08:00 (confirmed by the person running the check)");
    expect(text).toContain("Run date | 27/12/2026 13:41 (UK time, Europe/London)");
    expect(text).not.toMatch(ISO_LIKE);
    const one = relationsAnswer.programme.activities.find((x) => x.uid === "1")!;
    expect(one.start).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    expect(loaded.programme.activities.find((x) => x.uid === "1")?.start).toBe(one.start); // the value read from the file is unchanged
  });
  it("Asta-shaped answer (synthetic bytes, not a genuine .pp): the same display rules apply", async () => {
    const bytes = new Uint8Array([...enc("SQLite format 3"), 0, ...new Array<number>(100).fill(1)]);
    const answer = JSON.parse(JSON.stringify(relationsAnswer)) as { source: Record<string, unknown>; programme: Record<string, unknown>; inventory: Record<string, unknown> };
    answer.source = { ...answer.source, format: "pp", sha256: await sha256Hex(bytes), sizeBytes: bytes.length }; answer.programme["sourceFormat"] = "pp";
    answer.inventory["file"] = { tasks: 26, milestones: 2, summaries: 10, hammocks: 0, links: 18, calendars: 16 };
    const loaded = ready(await loadNativeSource("chart.pp", bytes, JSON.stringify(answer)));
    const a = runSessionAssessment({ current: loaded, profile: {}, context, now: new Date("2026-03-29T01:00:00Z"), confirmedDataDate: "2009-03-29T01:30" });
    const text = await pdfText(a, labelsOf(loaded));
    expect(text).toContain("Data date | 29/03/2009 01:30 (confirmed by the person running the check)");
    expect(text).toContain("Run date | 29/03/2026 02:00 (UK time, Europe/London)");
    expect(text).not.toMatch(ISO_LIKE);
  });
  it("revision comparison: changed dates read day-first in the PDF while the comparison keeps the file's values", async () => {
    const current = ready(await loadProgrammeSource("b.json", enc(JSON.stringify(demo))));
    const base = JSON.parse(JSON.stringify(demo)) as { activities: Record<string, unknown>[] };
    const before = base.activities[2]!["finish"]; base.activities[2]!["finish"] = "2026-12-24T17:00:00";
    const a = runSessionAssessment({ current, baseline: ready(await loadProgrammeSource("a.json", enc(JSON.stringify(base)))), profile: {}, context, now: new Date("2026-12-27T13:41:00Z") });
    const change = a.comparison!.changed.flatMap((c) => c.changes).find((c) => c.field === "finish")!;
    expect([change.previous, change.current]).toEqual(["2026-12-24T17:00:00", before]);
    const text = await pdfText(a, labelsOf(current));
    expect(text).toContain(`24/12/2026 17:00 | ${formatSourceDate(before)}`);
    expect(text).not.toMatch(ISO_LIKE);
  });
});
