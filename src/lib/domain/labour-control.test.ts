import { describe, expect, it } from "vitest";
import { securedSplit, securedWork, type Row } from "./director";
import type { EmployeeRate } from "./finance";
import { bookingImpact, budgetAlerts, budgetNotifications, burnLevel, checkLevels, commissionControl, DEFAULT_LEVELS, operatingReading, unallocatedHours, type LabourSignals, type PeriodSignals } from "./labour-control";
import { projectFinancials, type ProjectFacts } from "./project-financials";

const facts = (o: Partial<ProjectFacts> = {}): ProjectFacts => ({
  project_id: "p", reference: "ZZ-1", name: "Job", status: "active", client_id: "c", client_name: "Acme",
  fee: { basis: "hourly", original_fee: 8000, original_hours: 80, agreed_fee: 8000, budget_hours: 80, unit_rate: 100, hours_per_day: null, monthly_amount: null, agreement_reference: "", approved: { count: 0, fee: 0, hours: 0 }, pending: { count: 0, fee: 0, hours: 0, unpriced: 0 } },
  time: { approved_hours: 40, chargeable_hours: 36, labour_cost: 1200, unrated_hours: 0, value_standard: 3240, unrated_chargeable_hours: 0, value_agreed: 3600, last_approved_date: "2026-12-10" },
  expenses: { count: 0, cost: 0, vat_unknown: 0, recharge: 0, unpriced: 0 }, budget: { basis: null, current: null }, planned: { hours: 20, cost: 600, unrated_hours: 0, blocked_hours: 0, blocked_cost: 0 }, estimate: null,
  charges: { milestone_reached: 0, milestone_total: 0, milestone_open: 0, retainer_ended: 0, retainer_total: 0, instalment_total: 0, instalment_count: 0 },
  drafts: { count: 0, time: 0, fees: 0, expenses: 0, vat: 0, vat_unstated: 0 },
  issued: { count: 0, gross: 0, net_time: 0, net_fees: 0, net_expenses: 0, mismatch: 0, vat_unstated: 0, received: 0, outstanding: 0, overdue: 0, next_due: null, reversed_count: 0, reversed: 0, cancelled_count: 0, cancelled_gross: 0 },
  ...o,
});
const row = (o: Partial<ProjectFacts> = {}): Row => { const f = facts(o); return { facts: f, fin: projectFinancials(f) }; };
const fee = (o: Partial<ProjectFacts["fee"]>) => ({ ...facts().fee, ...o });
const time = (o: Partial<NonNullable<ProjectFacts["time"]>>) => ({ ...facts().time!, ...o });
const sig = (o: Partial<LabourSignals> = {}): LabourSignals => ({ project_id: "p", pending: { hours: 0, cost: 0, unrated_hours: 0 }, draft_hours: 0, unrecovered: { hours: 0, cost: 0 },
  future: { hours: 20, blocked_hours: 0, mode: "agreed_hourly", value: 2000, value_unrated_hours: 0 }, unrated_people: [], po_state: null, ...o });
const rate = (from: string, salary: number, charge: number): EmployeeRate => ({ id: from, employee_id: "e", effective_from: from, annual_salary: salary, employer_ni: 0, employer_pension: 0, other_costs: 0,
  annual_productive_hours: 1600, charge_out_rate: charge, annual_cost: salary, loaded_hourly_rate: salary / 1600, note: "", version: 1 });
const RATES = [rate("2026-01-01", 40000, 90), rate("2027-01-01", 48000, 110)];
const control = (o: Partial<ProjectFacts> = {}, s: LabourSignals | null = sig(), levels = DEFAULT_LEVELS) => { const r = row(o); return commissionControl(r.facts, r.fin, s, levels); };
const codes = (c: ReturnType<typeof control>) => c.flags.map((f) => f.code);

describe("budget warning levels", () => {
  it("default to 70, 85 and 100, with anything above the last level over budget", () => {
    expect([69.9, 70, 85, 99.9, 100, 100.01].map((n) => burnLevel(n, DEFAULT_LEVELS))).toEqual(["none", "watch", "warn", "warn", "limit", "over"]);
    expect(burnLevel(null, DEFAULT_LEVELS)).toBe("none");
  });
  it("can be changed, and must rise", () => {
    expect(checkLevels({ watch: "60", warn: "80%", limit: "95" }).data).toEqual({ watch: 60, warn: 80, limit: 95 });
    expect(checkLevels({ watch: "85", warn: "70", limit: "100" }).errors.warn).toBeTruthy();
    expect(checkLevels({ watch: "0", warn: "70", limit: "250" }).data).toBeNull();
    expect(burnLevel(62, { watch: 60, warn: 80, limit: 95, version: 1 })).toBe("watch");
  });
});

describe("commission control", () => {
  it("measures burn from approved project time only, chargeable or not", () => {
    const c = control({}, sig({ pending: { hours: 30, cost: 900, unrated_hours: 0 }, draft_hours: 12 }));
    expect(c.burn).toEqual({ used: 40, revised: 80, percent: 50, level: "none" });
    expect(c.hours).toMatchObject({ pending: 30, draft: 12, left: 40, usableBooked: 20, unallocated: 20, overbooked: 0 });
    expect(codes(c)).toContain("PENDING_TIME");
  });
  it("counts an approved variation's hours once and keeps a pending one apart", () => {
    const c = control({ fee: fee({ budget_hours: 100, approved: { count: 1, fee: 2000, hours: 20 }, pending: { count: 1, fee: 500, hours: 10, unpriced: 0 } }) });
    expect(c.burn.revised).toBe(100);
    expect(c.hours.pendingVariation).toBe(10);
    expect(codes(c)).toContain("EXTRA_UNAPPROVED");
  });
  it("shows an overspend in full without hiding or capping it", () => {
    const c = control({ time: time({ approved_hours: 95 }) });
    expect(c.burn).toMatchObject({ percent: 118.75, level: "over" });
    expect(c.flags.find((f) => f.code === "OVER")).toMatchObject({ level: "high" });
    expect(c.hours.unallocated).toBe(0);
    expect(c.hours.overbooked).toBe(20);
  });
  it("says extra hours earn nothing on a fixed fee", () => {
    const c = control({ fee: fee({ basis: "fixed", unit_rate: null }), time: time({ approved_hours: 90 }) });
    expect(c.flags.find((f) => f.code === "OVER")?.text).toContain("extra hours earn nothing");
  });
  it("flags burn ahead of stated progress, and a stale estimate", () => {
    const c = control({ time: time({ approved_hours: 60 }), estimate: { as_at: "2026-12-01", progress_percent: 50, cost_to_complete: 500, note: "", recorded_at: "" } });
    expect(c).toMatchObject({ progress: 50, ahead: 25, etc: "stale" });
    expect(codes(c)).toEqual(expect.arrayContaining(["AHEAD", "STALE_ETC", "WATCH"]));
    expect(control({ estimate: { as_at: "2026-12-12", progress_percent: 50, cost_to_complete: 500, note: "", recorded_at: "" } }).etc).toBe("current");
  });
  it("flags missing rates, an awaited purchase order, rework and bookings on blocked days", () => {
    const c = control({ planned: { hours: 20, cost: null, unrated_hours: 4, blocked_hours: 8, blocked_cost: null } },
      sig({ unrated_people: [{ id: "e2", name: "Zz Two" }], po_state: "pending", unrecovered: { hours: 4, cost: 100 } }));
    expect(codes(c)).toEqual(expect.arrayContaining(["NO_RATE", "NO_PO", "UNRECOVERED", "CLASH"]));
    expect(c.hours).toMatchObject({ usableBooked: 12, blocked: 8, unallocated: 28 });
    expect(control({}, sig({ po_state: "received" })).flags.some((f) => f.code === "NO_PO")).toBe(false);
    expect(control({}, sig({ po_state: null })).flags.some((f) => f.code === "NO_PO")).toBe(false);
  });
  it("never invents a burn figure when hours or time are missing", () => {
    expect(control({ fee: fee({ budget_hours: null }) }).burn).toMatchObject({ percent: null, level: "none" });
    expect(control({ time: null }).burn.percent).toBeNull();
  });
});

describe("booking impact in the planner", () => {
  const base = () => { const r = row(); return { rates: RATES, today: "2026-12-15", facts: r.facts, fin: r.fin, previousHours: 0 }; };
  it("costs at the person's rate on the booked day and values at the agreed rate first", () => {
    const a = bookingImpact({ ...base(), date: "2026-12-20", hours: 8 });
    expect(a).toMatchObject({ cost: 200, value: 800, counts: true });
    expect(bookingImpact({ ...base(), date: "2027-01-05", hours: 8 })).toMatchObject({ cost: 240, value: 800 });
    expect(a.after).toMatchObject({ booked: 28, hoursLeftAfterBookings: 12, finalCost: 2000, profit: 6000 });
    expect(a.after.margin).toBeCloseTo(0.75);
  });
  it("uses a day rate pro rata, and the person's rate when nothing is agreed", () => {
    const d = row({ fee: fee({ basis: "day", unit_rate: 600, hours_per_day: 8 }) });
    expect(bookingImpact({ ...base(), facts: d.facts, fin: d.fin, date: "2026-12-20", hours: 4 }).value).toBe(300);
    const n = row({ fee: fee({ basis: "capped", unit_rate: null }) });
    expect(bookingImpact({ ...base(), facts: n.facts, fin: n.fin, date: "2026-12-20", hours: 4 }).value).toBe(360);
  });
  it("gives a fixed fee no extra income, only cost", () => {
    const f = row({ fee: fee({ basis: "fixed", unit_rate: null }), estimate: null });
    expect(bookingImpact({ ...base(), facts: f.facts, fin: f.fin, date: "2026-12-20", hours: 8 })).toMatchObject({ cost: 200, value: null });
  });
  it("moves by the difference on an edit and back again on removal", () => {
    expect(bookingImpact({ ...base(), date: "2026-12-20", hours: 6, previousHours: 8 }).after).toMatchObject({ booked: 18, finalCost: 1750 });
    expect(bookingImpact({ ...base(), date: "2026-12-20", hours: 0, previousHours: 8 }).after).toMatchObject({ booked: 12, finalCost: 1600 });
  });
  it("withholds cost when there is no rate, and never counts a past booking", () => {
    const a = bookingImpact({ ...base(), rates: [], date: "2026-12-20", hours: 8 });
    expect(a).toMatchObject({ cost: null, value: 800 });
    expect(a.after.finalCost).toBeNull();
    const past = bookingImpact({ ...base(), date: "2026-12-01", hours: 8 });
    expect(past.counts).toBe(false);
    expect(past.after).toMatchObject({ booked: 20, finalCost: 1800 });
  });
  it("leaves a recorded cost-to-complete estimate in charge of the forecast", () => {
    const e = row({ estimate: { as_at: "2026-12-12", progress_percent: 50, cost_to_complete: 900, note: "", recorded_at: "" } });
    const a = bookingImpact({ ...base(), facts: e.facts, fin: e.fin, date: "2026-12-20", hours: 8 });
    expect(a.after.finalCost).toBe(2100);
    expect(a.notes.join(" ")).toContain("estimate");
  });
  it("warns but does not stop a booking beyond the hours left", () => {
    expect(bookingImpact({ ...base(), date: "2026-12-20", hours: 30 }).notes.join(" ")).toContain("Booking is not stopped");
  });
});

describe("secured work split and hours not yet booked", () => {
  const rows = [row(), row({ project_id: "d", status: "draft" }), row({ project_id: "h", status: "on_hold" }), row({ project_id: "r", time: time({ approved_hours: 95 }) }), row({ project_id: "x", status: "completed" })];
  it("puts every live project in exactly one group, adding up to the total", () => {
    const sp = securedSplit(rows), all = securedWork(rows);
    expect([sp.supported.live, sp.at_risk.live, sp.awaiting.live, sp.on_hold.live]).toEqual([1, 1, 1, 1]);
    expect(sp.supported.remaining + sp.at_risk.remaining + sp.awaiting.remaining + sp.on_hold.remaining).toBe(all.remaining);
    expect(all.live).toBe(4);
  });
  it("is remaining authorised hours less usable bookings, with missing budgets and clashes named", () => {
    const u = unallocatedHours([row(), row({ project_id: "n", fee: fee({ budget_hours: null }) }), row({ project_id: "b", planned: { hours: 20, cost: 600, unrated_hours: 0, blocked_hours: 8, blocked_cost: 240 } }), row({ project_id: "x", status: "archived" })]);
    expect(u).toEqual({ hours: 48, counted: 2, live: 3, noBudget: 1, timeOff: 0, clash: 8, overbooked: 0 });
  });
});

describe("action centre budget alerts", () => {
  it("carry hours and percentages only, one per live project, worst first", () => {
    const a = budgetAlerts([row({ project_id: "o", reference: "ZZ-2", time: time({ approved_hours: 95 }) }), row(), row({ project_id: "w", reference: "ZZ-3", time: time({ approved_hours: 60 }) }), row({ project_id: "x", status: "completed", time: time({ approved_hours: 95 }) })],
      [sig({ project_id: "w", unrecovered: { hours: 2, cost: 50 } })], DEFAULT_LEVELS);
    expect(a.map((x) => [x.project_id, x.level])).toEqual([["o", "high"], ["w", "watch"]]);
    expect(a.every((x) => !x.text.includes("£"))).toBe(true);
    expect(budgetNotifications(a)[0]).toMatchObject({ key: "budget:o", kind: "budget", link: { to: "finance", project: "o" } });
  });
});

describe("operating figures beside Xero's Profit & Loss", () => {
  const period: PeriodSignals = { from: "2026-11-01", to: "2026-11-30", approved_hours: 100, chargeable_hours: 80, labour_cost: 2500, unrated_hours: 0, pending_hours: 6, projects: [{ project_id: "p", hours: 100, chargeable_hours: 80, cost: 2500 }] };
  it("states hours, chargeable share and work cost, and says the cost is already inside Xero's expenses", () => {
    const r = operatingReading(period, true, [row()], DEFAULT_LEVELS);
    expect(r.signals.map((x) => x.value)).toEqual(["100 h", "80%", "£2,500.00", "6 h"]);
    expect(r.points[0]).toContain("50% of its revised hours");
    expect(r.cautions.join(" ")).toMatch(/already inside Xero's expenses/);
    expect(r.cautions.join(" ")).toMatch(/no cause is claimed/);
  });
  it("withholds the cost when an hour has no rate and never shows nought in its place", () => {
    expect(operatingReading({ ...period, labour_cost: null, unrated_hours: 10 }, true, [], DEFAULT_LEVELS).signals[2]).toMatchObject({ value: "Withheld" });
  });
  it("says plainly when it is not available", () => {
    expect(operatingReading(null, false, [], DEFAULT_LEVELS)).toMatchObject({ signals: [] });
  });
});
