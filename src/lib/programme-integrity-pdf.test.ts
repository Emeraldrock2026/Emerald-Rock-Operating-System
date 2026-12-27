import { describe, expect, it, vi } from "vitest";
import { PDFDocument, PDFPage } from "pdf-lib";
import demo from "./domain/programme-integrity/fixtures/demo.json";
import { contractReviewChecklist } from "./domain/programme-integrity/contract-review";
import { loadProgrammeSource, runSessionAssessment, type LoadedSource, type SessionAssessment } from "./domain/programme-integrity/session";
import type { ActivityLabels } from "./domain/programme-integrity/presentation";
import { buildIntegrityPdf, INTEGRITY_PDF_TITLE, PDF_EVIDENCE_LIMIT, type IntegrityPdfInput } from "./programme-integrity-pdf";

import { mixedComparison } from "./domain/programme-integrity/comparison-presentation.fixture";

type Ready = Extract<LoadedSource, { state: "ready" }>;
const context = { tenantId: "00000000-0000-4000-8000-00000000f900", projectId: null, userId: "00000000-0000-4000-8000-00000000f991" };
const now = new Date("2026-12-26T13:00:00Z");
const load = async (name: string, data: unknown): Promise<Ready> => { const l = await loadProgrammeSource(name, new TextEncoder().encode(JSON.stringify(data))); if (l.state !== "ready") throw Error("not ready"); return l; };
const labelsOf = (l: Ready): ActivityLabels => new Map(l.programme.activities.map((a) => [a.uid, { code: a.code ?? a.uid, name: a.name ?? "" }]));
const clone = () => JSON.parse(JSON.stringify(demo)) as { name: string; activities: Record<string, unknown>[]; relationships: unknown[] };
const profile = { allowedOpenStarts: ["1"], allowedOpenFinishes: ["5"], requireResourceLoading: true };
async function demoRun(baseline?: unknown): Promise<{ result: SessionAssessment; labels: ActivityLabels }> {
  const current = await load("Hawthorn Rev B.json", demo);
  return { result: runSessionAssessment({ current, baseline: baseline ? await load("accepted-a.json", baseline) : null, profile, context, now }), labels: labelsOf(current) };
}
const input = (r: { result: SessionAssessment; labels: ActivityLabels }, extra: Partial<IntegrityPdfInput> = {}): IntegrityPdfInput =>
  ({ ...r, businessName: "Synthetic Consultancy", colour: "#0f5c45", logo: null, project: null, revision: "", timezone: "Europe/London", contractReview: null, ...extra });
// A real 1x1 PNG.
const PNG = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));

describe("PlanSure programme integrity PDF report", () => {
  it("is a real paginated PDF carrying the same score, coverage and check results as the assessment", async () => {
    const r = await demoRun(), pdf = await buildIntegrityPdf(input(r, { project: { reference: "ZZ-26-0001", name: "Synthetic quay works" }, revision: "Rev B" }));
    expect(new TextDecoder().decode(pdf.bytes.slice(0, 5))).toBe("%PDF-");
    const read = await PDFDocument.load(pdf.bytes);
    expect(read.getPageCount()).toBe(pdf.pages); expect(pdf.pages).toBeGreaterThan(2);
    expect(read.getTitle()).toContain(INTEGRITY_PDF_TITLE); expect(read.getCreationDate()?.toISOString()).toBe(now.toISOString());
    const t = pdf.text.join("\n"), s = r.result.report.summary;
    expect(s.score).toBe(64.96); expect(s.coverage).toBe(90.13);
    for (const want of [INTEGRITY_PDF_TITLE, "Integrity score: 64.96 out of 100 - provisional", "Coverage: 90.13%", "Hawthorn Rev B.json", "ZZ-26-0001 - Synthetic quay works", "Revision | Rev B", "Source format |", "Data date |",
      "Run date | 26/12/2026 13:00 (UK time, Europe/London)", "Provisional - not acceptance of the programme", `Checks by result: Pass ${s.passed}, Fail ${s.failed}, Not assessed ${s.notAssessed}, Not applicable ${s.notApplicable}`,
      "Working hours per day | 8 h", "High float activities, at most | 5%", "not a DCMA certification", "A130 · Drainage", "Total float: 400 h (50 days at 8 h/day)", "No separate accepted baseline file was supplied", "It was not saved", `Page ${pdf.pages} of ${pdf.pages}`]) expect(t).toContain(want);
    // Every check the engine reported is in the results table with its own outcome, result and threshold.
    expect(r.result.report.checks).toHaveLength(28);
    for (const c of r.result.report.checks) expect(pdf.text.some((line) => line.startsWith(`${c.label} | `))).toBe(true);
    expect(t).toMatch(/Critical path test \| Not assessed/); expect(t).toMatch(/Critical Path Length Index[^\n]* \| Not assessed/);
    expect(t).not.toMatch(/Manual contract review/);
  });
  it("falls back to the business name when there is no logo or the logo cannot be read, and uses a real logo when given", async () => {
    const r = await demoRun();
    expect((await buildIntegrityPdf(input(r))).logoUsed).toBe(false);
    const broken = await buildIntegrityPdf(input(r, { logo: { bytes: new Uint8Array([1, 2, 3, 4]), mime: "image/png" } }));
    expect(broken.logoUsed).toBe(false); expect(new TextDecoder().decode(broken.bytes.slice(0, 5))).toBe("%PDF-");
    expect(broken.text.join("\n")).toContain("Synthetic Consultancy - PlanSure — Programme Integrity Assessment");
    expect((await buildIntegrityPdf(input(r, { logo: { bytes: PNG, mime: "image/png" } }))).logoUsed).toBe(true);
    // An unusable or pale brand colour never stops the report.
    for (const colour of ["", "not-a-colour", "#ffffff"]) expect((await buildIntegrityPdf(input(r, { colour }))).pages).toBeGreaterThan(2);
  });
  it("prints the baseline comparison and a recorded contract review, kept apart from the score", async () => {
    const base = clone(); base.activities[2]!["finish"] = "2026-12-24T17:00:00";
    const r = await demoRun(base);
    const review = contractReviewChecklist("NEC4", { scope: { status: "reviewed", evidence: "Synthetic NEC4 clause 31, reviewed by the planner", reviewer: "planner@example.test" } });
    const t = (await buildIntegrityPdf(input(r, { contractReview: review }))).text.join("\n");
    for (const want of ["From accepted-a.json to Hawthorn Rev B.json", "Activities changed | 1", "Activities changed (1)", "24/12/2026 17:00 | 19/02/2027 17:00", "Manual contract review (NEC4)", "Synthetic NEC4 clause 31, reviewed by the planner", "planner@example.test", "do not change it"]) expect(t).toContain(want);
    expect(t).toContain(`Integrity score: ${r.result.report.summary.score}`);
  });
  it("paginates long evidence, wraps very long and unusual names, and caps each list with a plain note", async () => {
    const big = clone(); big.name = "Synthetic \u2192 programme with a very long name ".repeat(8) + "\u{1F3D7}";
    big.activities = Array.from({ length: 1200 }, (_, k) => ({ uid: `u${k}`, code: `A${k}`, name: k === 0 ? "X".repeat(900) : `Unlinked activity ${k} with a deliberately long description of the work in this area`, kind: "task", status: "notStarted", start: "2027-01-04T08:00:00", finish: "2027-01-08T17:00:00", durationHours: 40, totalFloatHours: 0 }));
    big.relationships = [];
    const current = await load("big.json", big);
    const result = runSessionAssessment({ current, baseline: null, profile: {}, context, now });
    const pdf = await buildIntegrityPdf(input({ result, labels: labelsOf(current) }));
    expect(pdf.pages).toBeGreaterThan(20);
    expect((await PDFDocument.load(pdf.bytes)).getPageCount()).toBe(pdf.pages);
    const t = pdf.text.join("\n");
    expect(t).toContain(`Showing the first ${PDF_EVIDENCE_LIMIT} of 1200. The spreadsheet download lists every item.`);
    expect(t).toContain("A499"); expect(t).toContain("X".repeat(900));
    // Characters the print font cannot draw are replaced, never dropped silently or allowed to break the file.
    expect(t).toContain("Synthetic -> programme");
  }, 60_000);
});

it("prints PlanSure branding and exact native-file evidence without claiming a browser-only read", async () => {
  const { readFileSync } = await import("node:fs");
  const { resolve } = await import("node:path");
  const { default: native } = await import("./domain/programme-integrity/fixtures/reader-mpp14duration.json");
  const { loadNativeSource } = await import("./domain/programme-integrity/session");
  const bytes = new Uint8Array(readFileSync(resolve(process.cwd(), "tools/programme-integrity-worker/fixtures/mpp14duration.mpp")));
  const loaded = await loadNativeSource("Duration Evidence.mpp", bytes, JSON.stringify(native));
  if (loaded.state !== "ready") throw Error("not ready");
  const result = runSessionAssessment({ current: loaded, confirmedDataDate: "2009-03-25T08:00", profile: {}, context, now });
  const pdf = await buildIntegrityPdf(input({ result, labels: labelsOf(loaded) }));
  const text = pdf.text.join("\n");
  expect(text).toContain("PlanSure — Programme Integrity Assessment");
  expect(text).toContain("Microsoft Project .mpp, read by the PlanSure reader");
  expect(text).toContain(native.source.sha256);
  expect(text).toContain("5 activity durations are in elapsed or percentage units");
  expect(text).not.toContain("programme file was not uploaded");
  expect(text).toContain("Critical Path Length Index");
  expect(result.report.checks.find((c) => c.id === "cpli")?.status).toBe("notAssessed");
});

it("prints mixed comparison statuses with red/green row accents, pale tints and unchanged UK dates, without mutating the result", async () => {
  const { old, current, labels } = mixedComparison();
  const result = runSessionAssessment({ current: await load("mixed-b.json", current), baseline: await load("mixed-a.json", old), profile: {}, context, now });
  const before = JSON.stringify(result), rectangles = vi.spyOn(PDFPage.prototype, "drawRectangle"), written = vi.spyOn(PDFPage.prototype, "drawText");
  try {
    const pdf = await buildIntegrityPdf(input({ result, labels }));
    const t = pdf.text.join("\n");
    for (const want of ["Changed | DATE", "Changed | DURATION", "Changed | LOGIC", "Unchanged | STEADY", "Added | ADDED", "Deleted | DELETED", "29/02/2028 | 01/03/2028", "Activities changed | 2", "Activities unchanged (1)"]) expect(t).toContain(want);
    expect(JSON.stringify(result)).toBe(before);
    // Actual PDF drawing calls, not a styling snapshot: both row strips, tints and coloured status text must be drawn.
    for (const red of [true, false]) {
      expect(rectangles.mock.calls.some(([o]) => o?.width === 2 && o.color?.type === "RGB" && (red ? o.color.red > o.color.green : o.color.green > o.color.red))).toBe(true);
      expect(rectangles.mock.calls.some(([o]) => o?.width && o.width > 500 && o.color?.type === "RGB" && (red ? o.color.red === 0.99 && o.color.green === 0.95 : o.color.red === 0.94 && o.color.green === 0.98))).toBe(true);
      expect(written.mock.calls.some(([text, o]) => text === (red ? "Changed" : "Unchanged") && o?.color?.type === "RGB" && (red ? o.color.red > o.color.green : o.color.green > o.color.red))).toBe(true);
    }
    expect((await PDFDocument.load(pdf.bytes)).getPageCount()).toBe(pdf.pages);
  } finally { rectangles.mockRestore(); written.mockRestore(); }
});
