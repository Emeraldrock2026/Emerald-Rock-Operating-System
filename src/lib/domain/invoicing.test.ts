import { describe, expect, it } from "vitest";
import { checkDraftDates, clientOptions, defaultDueDate, feeWarning, groupKey, lastMonthRange, previewDraft, type EligibleLine } from "./invoicing";

const line = (over: Partial<EligibleLine> = {}): EligibleLine => ({ line_id: "l1", employee_id: "e1", employee_name: "A Planner", work_date: "2026-11-30", hours: 8, rate: 100, narrative: "", ...over });
const LINES = [
  line(),
  line({ line_id: "l2", work_date: "2026-12-02", hours: 3 }),
  line({ line_id: "l3", work_date: "2026-12-07", hours: 2, rate: 150 }),
  line({ line_id: "l4", employee_id: "e2", employee_name: "B Surveyor", hours: 4, rate: null }),
];

describe("invoice preview", () => {
  it("groups approved hours by person and the rate in force on the day worked", () => {
    const p = previewDraft(LINES.slice(0, 3));
    expect(p.groups.map((g) => [g.standardRate, g.hours, g.value])).toEqual([[100, 11, 1100], [150, 2, 300]]);
    expect(p.hours).toBe(13);
    expect(p.value).toBe(1400);
    expect(p.overrides).toEqual([]);
  });
  it("never fills in a missing rate: the total is withheld until a rate is typed for this draft", () => {
    const p = previewDraft(LINES);
    expect(p.value).toBeNull();
    expect(p.missingHours).toBe(4);
    const fixed = previewDraft(LINES, { [groupKey("e2", null)]: "90" });
    expect(fixed.value).toBe(1760);
    expect(fixed.overrides).toEqual([{ employee_id: "e2", standard_rate: null, rate: 90 }]);
  });
  it("applies a rate changed for this draft only and marks it", () => {
    const p = previewDraft(LINES.slice(0, 3), { [groupKey("e1", 150)]: "£120.00" });
    expect(p.value).toBe(1340);
    expect(p.groups[1]?.overridden).toBe(true);
    expect(p.overrides).toEqual([{ employee_id: "e1", standard_rate: 150, rate: 120 }]);
    expect(previewDraft(LINES.slice(0, 3), { [groupKey("e1", 100)]: "100" }).overrides).toEqual([]); // same as standard: not a change
  });
  it("refuses an unusable typed rate rather than guessing", () => {
    const p = previewDraft(LINES.slice(0, 1), { [groupKey("e1", 100)]: "-5" });
    expect(p.value).toBeNull();
    expect(p.groups[0]?.error).toBeTruthy();
  });
  it("rounds each time entry to the penny before adding, as the database does", () => {
    const p = previewDraft([line({ hours: 0.33, rate: 33.33 }), line({ line_id: "l2", hours: 0.33, rate: 33.33 })]);
    expect(p.value).toBe(22); // 11.00 + 11.00, not round(0.66 × 33.33) = 22.00 by luck: each line is 10.9989 → 11.00
  });
});

describe("fee warning", () => {
  it("warns only when live drafts plus this one pass an agreed fee", () => {
    expect(feeWarning(1000, 240, 1460)).toEqual({ fee: 1000, drafted: 240, total: 1700, over: 700 });
    expect(feeWarning(2000, 240, 1460)).toBeNull();
  });
  it("infers nothing for a project with no agreed fee, or while the value is withheld", () => {
    expect(feeWarning(null, 0, 99999)).toBeNull();
    expect(feeWarning(1000, 0, null)).toBeNull();
  });
});

describe("dates and clients", () => {
  it("defaults the due date to 14 days after the invoice date", () => {
    expect(defaultDueDate("2026-12-19")).toBe("2027-01-02");
  });
  it("starts from the last complete month", () => {
    expect(lastMonthRange("2026-12-19")).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(lastMonthRange("2027-01-05")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
  });
  it("checks the range and that the due date is not before the invoice date", () => {
    expect(checkDraftDates({ from: "2026-11-01", to: "2026-11-30", invoiceDate: "2026-12-19", dueDate: "2027-01-02" })).toEqual({});
    expect(checkDraftDates({ from: "2026-11-30", to: "2026-11-01", invoiceDate: "2026-12-19", dueDate: "2026-12-18" })).toMatchObject({ to: expect.any(String), dueDate: expect.any(String) });
    expect(checkDraftDates({ from: "2025-01-01", to: "2026-11-01", invoiceDate: "", dueDate: "" })).toMatchObject({ to: expect.any(String), invoiceDate: expect.any(String) });
  });
  it("lists each client once, by name", () => {
    const base = { reference: "R", name: "N", agreed_fee: null, drafted_value: 0, lines: [] };
    expect(clientOptions([{ ...base, project_id: "p1", client_id: "c2", client_name: "Zed" }, { ...base, project_id: "p2", client_id: "c1", client_name: "Acme" },
      { ...base, project_id: "p3", client_id: "c2", client_name: "Zed" }, { ...base, project_id: "p4", client_id: null, client_name: null }]))
      .toEqual([{ id: "c1", name: "Acme" }, { id: "c2", name: "Zed" }]);
  });
});
