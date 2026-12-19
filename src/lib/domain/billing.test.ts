import { describe, expect, it } from "vitest";
import { batchItems, billingTotals, profit, projectBilling, timeValue, vatOn, type BillProject, type ProfitRow } from "./billing";

const t = (id: string, hours: number, rate: number | null, held = false) => ({ id, employee_id: "e", person: "P", date: "2026-12-01", hours, rate, narrative: "", activity: "", held });
const x = (id: string, amount: number | null, held = false) => ({ id, person: "P", date: "2026-12-01", category: "travel", details: "d", amount, has_receipt: true, held });
const project = (over: Partial<BillProject> = {}): BillProject => ({ project_id: "p1", reference: "R", name: "N", client_id: "c1", client_name: "Acme", po_reference: "PO-1", time: [t("a", 4, 90), t("b", 3, 90), t("c", 2, null), t("d", 5, 90, true)], expenses: [x("x", 55), x("y", null), x("z", 10, true)], ...over });
const row = (over: Partial<ProfitRow> = {}): ProfitRow => ({
  project_id: "p", project_reference: "R", project_name: "N", project_status: "active", agreed_fee: 5000, budget_hours: 100, time_enabled: true, approved_chargeable: 7, approved_non_chargeable: 1,
  approved_hours: 8, chargeable_value: 630, labour_cost: 230, contribution: 400, unrated_chargeable_hours: 0, unrated_hours: 0, unrated_people: 0, first_approved_date: null, last_approved_date: null,
  expense_count: 2, expense_cost: 145, expense_vat_unknown: 0, expense_recharge: 165, expense_unpriced: 0, drafted_time: 630, drafted_expenses: 165, ...over,
});

describe("billing", () => {
  it("values time to the penny", () => {
    expect(timeValue({ hours: 7.25, rate: 92.5 })).toBe(670.63);
    expect(timeValue({ hours: 1, rate: null })).toBe(0);
  });
  it("counts only what can be drafted and names what is blocked", () => {
    expect(projectBilling(project())).toMatchObject({ hours: 7, timeValue: 630, expenses: 55, lines: 2, expenseCount: 1, heldHours: 5, unratedHours: 2, heldExpenses: 1, unpricedExpenses: 1, noClient: false });
    expect(projectBilling(project({ client_id: null }))).toMatchObject({ hours: 0, timeValue: 0, noClient: true });
    expect(billingTotals([project(), project({ project_id: "p2" })])).toMatchObject({ timeValue: 1260, expenses: 110, projects: 2 });
  });
  it("builds one draft per project from ticked, unblocked items only", () => {
    const items = batchItems([project(), project({ project_id: "p2", client_id: null })], new Set(["a", "c", "d", "x", "y", "z"]), { p1: " PO-9 " });
    expect(items).toEqual([{ project_id: "p1", po_reference: "PO-9", note: "", line_ids: ["a"], expense_ids: ["x"], expected_value: 415 }]);
    expect(batchItems([project()], new Set(), {})).toEqual([]);
  });
  it("adds VAT only at a stated rate", () => {
    expect(vatOn(795, 20)).toEqual({ vat: 159, gross: 954 });
    expect(vatOn(0.05, 20)).toEqual({ vat: 0.01, gross: 0.06 });
    expect(vatOn(795, 0)).toEqual({ vat: 0, gross: 795 });
    expect(vatOn(795, null)).toEqual({ vat: null, gross: null });
  });
  it("works out margin and recovery, and withholds them when an input is missing", () => {
    const ok = profit(row());
    expect(ok).toMatchObject({ income: 795, cost: 375, margin: 420, feeLeft: 4370, expenseGap: -20, unknowns: [] });
    expect(ok.recovery).toBeCloseTo(0.875);
    expect(ok.feeUsed).toBeCloseTo(0.126);
    const missing = profit(row({ chargeable_value: null, labour_cost: null, unrated_hours: 2, agreed_fee: null, expense_unpriced: 1, expense_vat_unknown: 1 }));
    expect(missing).toMatchObject({ income: null, cost: null, margin: null, marginPct: null, feeUsed: null, feeLeft: null });
    expect(missing.unknowns).toHaveLength(4);
    expect(profit(row({ time_enabled: false, approved_hours: null, approved_chargeable: null })).recovery).toBeNull();
  });
});
