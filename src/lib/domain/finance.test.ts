import { describe, expect, it } from "vitest";
import { EMPTY_RATE_FORM, feePerformance, feePosition, parseRateForm, performanceTotals, previewDerived, rateDerived, rateOn, rateSummary, type FeePerformanceRow, type RateForm } from "./finance";
import { can, type MembershipContext } from "./permissions";
import { canSeeFinance, financeNav, mainNav } from "./navigation";
import type { ModuleId } from "./modules";

const form = (over: Partial<RateForm> = {}): RateForm => ({ effective_from: "2026-01-01", annual_salary: "60,000", employer_ni: "6000", employer_pension: "3000", other_costs: "1000", annual_productive_hours: "1400", charge_out_rate: "£100.00", note: "", ...over });
const row = (over: Partial<FeePerformanceRow> = {}): FeePerformanceRow => ({
  project_id: "p", project_reference: "ERC-0001", project_name: "Project", project_status: "active", agreed_fee: 2000, budget_hours: 10, time_enabled: true,
  approved_chargeable: 10, approved_non_chargeable: 4, approved_hours: 14, chargeable_value: 1040, labour_cost: 720, contribution: 320,
  unrated_chargeable_hours: 0, unrated_hours: 0, unrated_people: 0, first_approved_date: "2026-11-30", last_approved_date: "2026-12-07", ...over,
});
const ctx = (over: Partial<MembershipContext> = {}): MembershipContext => ({
  role: "owner_admin", status: "active", commercialAccess: true, tenantActive: true,
  enabledModules: new Set<ModuleId>(["clients_projects", "resource_planning", "commercial", "timesheets"]), ...over,
});

describe("employee rates", () => {
  it("derives annual cost and the fully loaded hourly rate from the entered parts only", () => {
    expect(rateDerived({ annual_salary: 60000, employer_ni: 6000, employer_pension: 3000, other_costs: 1000, annual_productive_hours: 1400 })).toEqual({ annualCost: 70000, loadedHourly: 50 });
    expect(rateDerived({ annual_salary: 30000, employer_ni: 0, employer_pension: 0, other_costs: 0, annual_productive_hours: 1300 }).loadedHourly).toBe(23.0769);
  });
  it("accepts a complete form, including explicit zeros", () => {
    const r = parseRateForm(form({ employer_ni: "0", employer_pension: "0", other_costs: "0" }));
    expect(r.errors).toEqual({});
    expect(r.value).toMatchObject({ annual_salary: 60000, employer_ni: 0, charge_out_rate: 100, annual_productive_hours: 1400 });
  });
  it("never assumes a missing amount: every blank is an error", () => {
    const r = parseRateForm(EMPTY_RATE_FORM);
    expect(r.value).toBeNull();
    expect(Object.keys(r.errors).sort()).toEqual(["annual_productive_hours", "annual_salary", "charge_out_rate", "effective_from", "employer_ni", "employer_pension", "other_costs"]);
  });
  it("refuses negatives, bad numbers and productive hours of 0 or less", () => {
    expect(parseRateForm(form({ annual_salary: "-1" })).errors.annual_salary).toBeTruthy();
    expect(parseRateForm(form({ employer_ni: "12.345" })).errors.employer_ni).toBeTruthy();
    expect(parseRateForm(form({ charge_out_rate: "abc" })).errors.charge_out_rate).toBeTruthy();
    expect(parseRateForm(form({ annual_productive_hours: "0" })).errors.annual_productive_hours).toBe("Annual productive hours must be more than 0.");
    expect(parseRateForm(form({ annual_productive_hours: "-5" })).value).toBeNull();
    expect(parseRateForm(form({ effective_from: "01/01/2026" })).errors.effective_from).toBeTruthy();
  });
  it("shows no derived preview until every part is usable, and never divides by zero", () => {
    expect(previewDerived(form())).toEqual({ annualCost: 70000, loadedHourly: 50 });
    expect(previewDerived(form({ employer_pension: "" }))).toBeNull();
    expect(previewDerived(form({ annual_productive_hours: "0" }))).toBeNull();
  });
  it("applies the rate in force on the work date", () => {
    const rates = [{ effective_from: "2026-01-01", v: 100 }, { effective_from: "2026-12-07", v: 120 }];
    expect(rateOn(rates, "2026-12-06")?.v).toBe(100);
    expect(rateOn(rates, "2026-12-07")?.v).toBe(120);
    expect(rateOn(rates, "2025-12-31")).toBeNull();
  });
  it("summarises today's rate, the next one and history newest first", () => {
    const rates = [{ effective_from: "2026-01-01" }, { effective_from: "2027-04-01" }, { effective_from: "2027-01-01" }];
    const s = rateSummary(rates, "2026-12-19");
    expect(s.current?.effective_from).toBe("2026-01-01");
    expect(s.next?.effective_from).toBe("2027-01-01");
    expect(s.all.map((r) => r.effective_from)).toEqual(["2027-04-01", "2027-01-01", "2026-01-01"]);
    expect(rateSummary([{ effective_from: "2027-01-01" }], "2026-12-19").current).toBeNull();
  });
});

describe("project fee performance", () => {
  it("reports overrun hours, value against fee and contribution", () => {
    const p = feePerformance(row());
    expect(p.time).toBe("recorded");
    expect(p.hours).toEqual({ state: "overrun", remaining: -4, overrun: 4 });
    expect(p.fee).toEqual({ state: "within", remaining: 960, usedPct: 52 });
    expect(p.contributionPct).toBe(30.8);
    expect(p.value).toBe("ok");
    expect(p.cost).toBe("ok");
  });
  it("shows value above the fee as a signed negative remainder", () => {
    expect(feePosition(1000, 1250)).toEqual({ state: "over", remaining: -250, usedPct: 125 });
  });
  it("keeps a missing fee distinct from a fee of zero and never divides by zero", () => {
    expect(feePosition(null, 500)).toEqual({ state: "not_set", remaining: null, usedPct: null });
    expect(feePosition(0, 0)).toEqual({ state: "zero", remaining: 0, usedPct: null });
    expect(feePosition(0, 80)).toEqual({ state: "over", remaining: -80, usedPct: null });
  });
  it("withholds money figures while approved hours have no rate", () => {
    const p = feePerformance(row({ chargeable_value: null, labour_cost: null, contribution: null, unrated_hours: 3, unrated_chargeable_hours: 3, unrated_people: 1 }));
    expect(p.value).toBe("missing_rates");
    expect(p.cost).toBe("missing_rates");
    expect(p.fee).toBeNull();
    expect(p.contributionPct).toBeNull();
    expect(p.hours?.remaining).toBe(-4);
  });
  it("still values chargeable time when only non-chargeable hours lack a rate", () => {
    const p = feePerformance(row({ labour_cost: null, contribution: null, unrated_hours: 2 }));
    expect(p.value).toBe("ok");
    expect(p.fee?.usedPct).toBe(52);
    expect(p.cost).toBe("missing_rates");
  });
  it("handles a non-billable project: no value, a cost, and no percentage", () => {
    const p = feePerformance(row({ agreed_fee: 500, budget_hours: 20, approved_chargeable: 0, approved_non_chargeable: 3, approved_hours: 3, chargeable_value: 0, labour_cost: 180, contribution: -180 }));
    expect(p.fee).toEqual({ state: "within", remaining: 500, usedPct: 0 });
    expect(p.contributionPct).toBeNull();
  });
  it("marks everything unavailable when Timesheets is off, keeping fee and budget", () => {
    const r = row({ time_enabled: false, approved_chargeable: null, approved_non_chargeable: null, approved_hours: null, chargeable_value: null, labour_cost: null, contribution: null, unrated_hours: null, unrated_chargeable_hours: null, unrated_people: null });
    expect(feePerformance(r)).toEqual({ time: "off", hours: null, value: "time_off", cost: "time_off", fee: null, contributionPct: null });
    expect(r.agreed_fee).toBe(2000);
    expect(performanceTotals([r])).toMatchObject({ approvedHours: null, chargeableValue: null, labourCost: null, contribution: null, incompleteProjects: 0 });
  });
  it("says there is no approved time rather than showing a result", () => {
    expect(feePerformance(row({ approved_chargeable: 0, approved_non_chargeable: 0, approved_hours: 0, chargeable_value: 0, labour_cost: 0, contribution: 0 })).time).toBe("none");
  });
  it("totals only when every project is complete", () => {
    const a = row();
    const b = row({ project_id: "b", chargeable_value: 0, labour_cost: 180, contribution: -180, approved_hours: 3 });
    expect(performanceTotals([a, b])).toEqual({ projects: 2, approvedHours: 17, chargeableValue: 1040, labourCost: 900, contribution: 140, contributionPct: 13.5, incompleteProjects: 0, unratedHours: 0 });
    const c = row({ project_id: "c", chargeable_value: null, labour_cost: null, contribution: null, unrated_hours: 3 });
    expect(performanceTotals([a, c])).toMatchObject({ approvedHours: 28, chargeableValue: null, labourCost: null, contribution: null, contributionPct: null, incompleteProjects: 1, unratedHours: 3 });
    expect(performanceTotals([])).toMatchObject({ projects: 0, approvedHours: null, chargeableValue: null });
  });
});

describe("Finance access", () => {
  it("is for an active Owner/Admin with Commercial on", () => {
    expect(can(ctx(), "finance.manage")).toBe(true);
    expect(canSeeFinance(ctx())).toBe(true);
    expect(financeNav(ctx()).map((f) => f.view)).toEqual([undefined, "dashboard", "utilisation", "forecast", "fees", "billing", "invoices", "profit", "cash", "xero", "pnl", "rates"]);
  });
  it("is never for a Resource Manager, even with commercial access", () => {
    const rm = ctx({ role: "resource_manager", commercialAccess: true });
    expect(can(rm, "commercial.view")).toBe(true);
    expect(can(rm, "finance.manage")).toBe(false);
    expect(financeNav(rm)).toEqual([]);
    expect(canSeeFinance(ctx({ role: "employee" }))).toBe(false);
  });
  it("goes when Commercial is off, the membership is not active or the business is suspended", () => {
    expect(canSeeFinance(ctx({ enabledModules: new Set<ModuleId>(["clients_projects", "timesheets"]) }))).toBe(false);
    expect(canSeeFinance(ctx({ status: "suspended" }))).toBe(false);
    expect(canSeeFinance(ctx({ tenantActive: false }))).toBe(false);
    expect(canSeeFinance(null)).toBe(false);
  });
  it("stays available with Timesheets off and is in the main menu only for the people the gate lets in", () => {
    const noTime = ctx({ enabledModules: new Set<ModuleId>(["clients_projects", "commercial"]) });
    expect(canSeeFinance(noTime)).toBe(true);
    expect(mainNav(ctx(), false).some((i) => i.label === "Finance")).toBe(canSeeFinance(ctx()));
    expect(mainNav(ctx({ status: "suspended" }), false).some((i) => i.label === "Finance")).toBe(false);
    expect(mainNav(ctx({ role: "resource_manager", commercialAccess: true }), false).some((i) => i.label === "Finance")).toBe(false);
  });
});
