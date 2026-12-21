import { describe, expect, it } from "vitest";
import { buildCashForecast, type CashPosition, type OpenInvoice } from "./cash-flow";
import { capacityAhead, cashHeadline, openPipeline, outstandingApprovals, rankProjects, securedWork, upcomingDeadlines, type Row } from "./director";
import type { Opportunity } from "./opportunities";
import { canSeeBusiness, canSeeFinance } from "./navigation";
import type { MembershipContext } from "./permissions";
import { portfolio, projectFinancials, type ProjectFacts } from "./project-financials";
import type { MonthView } from "./workload-forecast";

const facts = (o: Partial<ProjectFacts> = {}): ProjectFacts => ({
  project_id: "p", reference: "ZZ-1", name: "Job", status: "active", client_id: "c", client_name: "Acme",
  fee: { basis: "day", original_fee: 6000, original_hours: 80, agreed_fee: 6000, budget_hours: 80, unit_rate: 600, hours_per_day: 8, monthly_amount: null, agreement_reference: "PO-1", approved: { count: 0, fee: 0, hours: 0 }, pending: { count: 0, fee: 0, hours: 0, unpriced: 0 } },
  time: { approved_hours: 40, chargeable_hours: 40, labour_cost: 1200, unrated_hours: 0, value_standard: 3600, unrated_chargeable_hours: 0, value_agreed: 3000, last_approved_date: "2026-12-10" },
  expenses: { count: 0, cost: 0, vat_unknown: 0, recharge: 0, unpriced: 0 }, budget: { basis: null, current: null }, planned: { hours: 20, cost: 600, unrated_hours: 0, blocked_hours: 0, blocked_cost: 0 }, estimate: null,
  charges: { milestone_reached: 0, milestone_total: 0, milestone_open: 0, retainer_ended: 0, retainer_total: 0, instalment_total: 0, instalment_count: 0 },
  drafts: { count: 0, time: 0, fees: 0, expenses: 0, vat: 0, vat_unstated: 0 },
  issued: { count: 0, gross: 0, net_time: 0, net_fees: 0, net_expenses: 0, mismatch: 0, vat_unstated: 0, received: 0, outstanding: 0, overdue: 0, next_due: null, reversed_count: 0, reversed: 0, cancelled_count: 0, cancelled_gross: 0 },
  ...o,
});
const row = (o: Partial<ProjectFacts> = {}): Row => { const f = facts(o); return { facts: f, fin: projectFinancials(f) }; };
const fee = (o: Partial<ProjectFacts["fee"]>) => ({ ...facts().fee, ...o });
const time = (o: Partial<NonNullable<ProjectFacts["time"]>>) => ({ ...facts().time!, ...o });

describe("remaining secured work", () => {
  it("is the revised fee less earned on live projects, with approved variations in once and pending left out", () => {
    const s = securedWork([
      row(), // 6000 fee, 3000 earned
      row({ project_id: "v", fee: fee({ basis: "fixed", original_fee: 8000, agreed_fee: 10000, approved: { count: 1, fee: 2000, hours: 0 }, pending: { count: 1, fee: 900, hours: 0, unpriced: 0 } }), estimate: { as_at: "2026-12-01", progress_percent: 30, cost_to_complete: null, note: "", recorded_at: "" } }), // 10000 fee, 3000 earned
    ]);
    expect(s).toMatchObject({ remaining: 10000, fee: 16000, earned: 6000, counted: 2, live: 2, noFee: 0, earnedUnknown: 0 });
  });
  it("leaves out projects with no fee or no earned value instead of counting them as nought, and never goes below nothing on a project", () => {
    const s = securedWork([
      row({ project_id: "a", fee: fee({ basis: null, agreed_fee: null }) }),
      row({ project_id: "b", fee: fee({ basis: "fixed", unit_rate: null }) }), // no progress stated
      row({ project_id: "c", fee: fee({ agreed_fee: 2000 }) }), // earned 3000 on a 2000 fee
      row({ project_id: "d", status: "completed" }),
      row({ project_id: "e", status: "draft" }),
    ]);
    expect(s).toMatchObject({ remaining: 3000, counted: 2, live: 4, noFee: 1, earnedUnknown: 1 });
  });
});

describe("projects ranked by risk", () => {
  it("puts high risks first, then watch items, then missing information, then the thinnest margin", () => {
    const loss = row({ project_id: "loss", reference: "ZZ-4", estimate: { as_at: "2026-12-01", progress_percent: null, cost_to_complete: 9000, note: "", recorded_at: "" } });
    const overdue = row({ project_id: "watch", reference: "ZZ-3", issued: { ...facts().issued, count: 1, gross: 1200, net_time: 1000, outstanding: 1200, overdue: 1200 } });
    const missing = row({ project_id: "missing", reference: "ZZ-2", time: time({ labour_cost: null, unrated_hours: 6 }) });
    const fine = row({ project_id: "fine", reference: "ZZ-1", estimate: { as_at: "2026-12-01", progress_percent: null, cost_to_complete: 500, note: "", recorded_at: "" } });
    const r = rankProjects([fine, missing, overdue, loss]);
    expect(r.map((x) => x.facts.project_id)).toEqual(["loss", "watch", "missing", "fine"]);
    expect(r.map((x) => x.state)).toEqual(["risk", "watch", "incomplete", "clear"]);
    expect(r[0]?.headline).toContain("Forecast loss of");
    expect(r[3]?.headline).toBeNull();
  });
});

const inv = (o: Partial<OpenInvoice>): OpenInvoice => ({ id: "i", invoice_number: "ZZ-INV-1", client_id: "c", client_name: "Acme", issue_date: "2026-12-01", due_date: "2026-12-28", gross_total: 1200, received: 0, outstanding: 1200, expected_date: null, follow_up_note: "", last_received_on: null, version: 1, ...o });
const cash = (o: Partial<CashPosition> = {}): CashPosition => ({ today: "2026-12-21", opening: { balance_date: "2026-12-21", amount: 5000, note: "", recorded_at: "" }, reserve: 4000, reserve_version: 1, actual_in: [], actual_out: [], open_invoices: [], xero: null, planned_out: [], ...o });

describe("cash headline", () => {
  it("compares the lowest forecast balance with the reserve", () => {
    const h = cashHeadline(buildCashForecast(cash({ planned_out: [{ id: "o", planned_date: "2026-12-29", description: "Rent", amount: 2500, version: 1 }], open_invoices: [inv({ due_date: "2027-01-12" })] })));
    expect(h).toMatchObject({ state: "below_reserve", balanceToday: 5000, reserve: 4000, headroom: -1500, firstBelow: "2026-12-28" });
    expect(h.lowest).toMatchObject({ amount: 2500, today: false });
    expect(h.missing).toEqual([]);
  });
  it("withholds the balance when no opening balance is entered and says a reserve is not set", () => {
    const h = cashHeadline(buildCashForecast(cash({ opening: null, reserve: null })));
    expect(h).toMatchObject({ state: "no_balance", balanceToday: null, lowest: null, headroom: null });
    expect(h.missing).toEqual(["No opening bank balance is entered, so the forecast balance and its lowest point are withheld.", "No cash reserve is set, so the lowest balance is not compared with anything."]);
  });
  it("names overdue invoices left out of the forecast and late payments, and flags a negative balance before the reserve", () => {
    const h = cashHeadline(buildCashForecast(cash({ open_invoices: [inv({ due_date: "2026-12-01" })], planned_out: [{ id: "o", planned_date: "2026-12-10", description: "VAT", amount: 6000, version: 1 }] })));
    expect(h.state).toBe("negative");
    expect(h.lowest?.amount).toBe(-1000);
    expect(h.missing).toEqual(["1 overdue invoice (£1,200.00) has no new expected date and is left out of the forecast, not assumed collected.", "1 planned payment (£6,000.00) dated before today is not marked paid and is counted in the first week."]);
  });
  it("is above the reserve when nothing takes it below", () => {
    expect(cashHeadline(buildCashForecast(cash()))).toMatchObject({ state: "above_reserve", headroom: 1000 });
    expect(cashHeadline(buildCashForecast(cash({ reserve: null })))).toMatchObject({ state: "no_reserve", headroom: null });
  });
});

const opp = (o: Partial<Opportunity>): Opportunity => ({ id: "o1", client_id: "c", contact_id: null, owner_employee_id: "e", title: "Tender A", scope: "", stage: "pricing", submission_deadline: null, decision_date: null, delivery_start: null, delivery_end: null,
  fee: 10000, estimated_hours: 100, win_probability: 50, next_action: "", next_action_date: null, close_reason: "", closed_on: null, project_id: null, final_fee: null, final_budget_hours: null, version: 1, created_at: "", reference: null, ...o });

describe("open opportunities beside secured work", () => {
  it("weights open opportunities only; won work is a project and is not counted again", () => {
    const p = openPipeline([opp({}), opp({ id: "o2", fee: 4000, win_probability: 25 }), opp({ id: "won", stage: "won", project_id: "p", fee: 99999, win_probability: 100 }), opp({ id: "lost", stage: "lost" })], "2026-12-21");
    expect(p.summary).toMatchObject({ open: 2, weighted: 6000, gross: 14000, weightedMissing: 0 });
    expect(p.notes).toEqual([]);
  });
  it("never treats a missing fee or probability as nought, and drops an open opportunity that already has a project", () => {
    const p = openPipeline([opp({}), opp({ id: "o2", fee: null }), opp({ id: "o3", win_probability: null }), opp({ id: "o4", project_id: "p", fee: 50000 })], "2026-12-21");
    expect(p.summary).toMatchObject({ open: 3, weighted: 5000, gross: 20000, weightedMissing: 2, grossMissing: 1 });
    expect(p.alreadyProjects).toBe(1);
    expect(p.notes).toEqual(["2 open opportunities have no fee or no win probability and are left out of the weighted figure.", "1 open opportunity has no fee entered.", "1 open opportunity already has a project and is left out, so the work is not counted twice."]);
  });
});

const view = (label: string, capacity: number | null, booked: number | null, weightedHours = 0): MonthView => ({
  period: { month: "2026-12", from: "2026-12-21", to: "2026-12-31", label, partial: false }, capacity, booked, remaining: capacity === null || booked === null ? null : capacity - booked,
  demand: { weightedHours, allWonHours: 0, weightedFee: 0, allWonFee: 0, count: 0, hoursUnknown: 0, feeUnknown: 0, probabilityUnknown: 0 }, afterWeighted: null, afterAllWon: null, closure: 0, leave: 0, clash: 0, inactive: 0, withoutPattern: 0 });

describe("forward capacity", () => {
  it("adds the periods up and names the ones that are overbooked", () => {
    const c = capacityAhead([view("December 2026", 100, 120, 10), view("January 2027", 300, 200, 40)]);
    expect(c).toMatchObject({ capacity: 400, booked: 320, remaining: 80, weightedHours: 50, afterWeighted: 30, short: ["December 2026"] });
  });
  it("withholds totals when a period is unknown", () => {
    expect(capacityAhead([view("December 2026", null, null), view("January 2027", 300, 200)])).toMatchObject({ capacity: null, booked: null, remaining: null, afterWeighted: null });
    expect(capacityAhead([])).toBeNull();
  });
});

describe("outstanding approvals", () => {
  it("adds what is known and marks the total partial when a count is unavailable", () => {
    const rows = [row({ fee: fee({ pending: { count: 2, fee: 900, hours: 0, unpriced: 1 } }) })];
    expect(outstandingApprovals({ approver: true, admin: true, timeOn: true, timesheets: 3, leave: 1 }, 4, rows)).toEqual({ timesheets: 3, leave: 1, expenses: 4, variations: 2, total: 10, partial: false });
    expect(outstandingApprovals({ approver: true, admin: true, timeOn: false, timesheets: 0, leave: 2 }, null, null)).toEqual({ timesheets: null, leave: 2, expenses: null, variations: null, total: 2, partial: true });
    expect(outstandingApprovals(null, null, null)).toMatchObject({ timesheets: null, leave: null, total: 0, partial: true });
  });
});

describe("upcoming deadlines", () => {
  it("lists tender deadlines, actions, invoices due and project key dates for 14 days, with missed ones first", () => {
    const d = upcomingDeadlines("2026-12-21",
      [opp({ submission_deadline: "2026-12-30", next_action: "Call the client", next_action_date: "2026-12-18" }), opp({ id: "o2", title: "Far tender", submission_deadline: "2027-02-01" }), opp({ id: "o3", stage: "won", submission_deadline: "2026-12-22" })],
      [inv({ due_date: "2026-12-28" }), inv({ id: "late", due_date: "2026-12-01" }), inv({ id: "paid", outstanding: 0, due_date: "2026-12-23" }), inv({ id: "far", due_date: "2027-01-20" })],
      [{ id: "k1", project_id: "p", label: "Planning submission", due_on: "2027-01-04", project: "ZZ-1 Job", status: "active" }, { id: "k2", project_id: "p", label: "Old date", due_on: "2026-12-10", project: "", status: "on_hold" },
        { id: "k3", project_id: "x", label: "Closed job date", due_on: "2026-12-05", project: "ZZ-9 Done", status: "completed" }, { id: "k4", project_id: "y", label: "Archived", due_on: "2026-12-22", project: "", status: "archived" }, { id: "k5", project_id: "z", label: "Unknown project", due_on: "2026-12-22", project: "", status: null }], () => "Acme");
    expect(d.to).toBe("2027-01-04");
    expect(d.items.map((i) => [i.date, i.kind, i.overdue])).toEqual([["2026-12-10", "project", true], ["2026-12-18", "action", true], ["2026-12-28", "invoice", false], ["2026-12-30", "tender", false], ["2027-01-04", "project", false]]);
    expect(d.overdue).toBe(2);
    expect(d.items[1]?.text).toBe("Tender A · Acme: Call the client");
    expect(d.items[2]?.text).toBe("ZZ-INV-1 · Acme: £1,200.00 outstanding incl. VAT");
    expect(d.items[4]?.text).toBe("ZZ-1 Job: Planning submission");
  });
  it("a source that isn't available contributes nothing", () => {
    expect(upcomingDeadlines("2026-12-21", null, null, null).items).toEqual([]);
  });
});

describe("project flags carried to the portfolio", () => {
  it("bookings on closure or leave days are flagged and stay in the cost of bookings", () => {
    const r = row({ planned: { hours: 20, cost: 600, unrated_hours: 0, blocked_hours: 6, blocked_cost: 172.5 } });
    expect(r.fin.cost.remainingAllocated).toBe(600);
    expect(r.fin.flags).toMatchObject({ blockedHours: 6, blockedCost: 172.5, uncountedExtra: null });
    expect(r.fin.risks).toContainEqual({ level: "watch", text: "6 h of planner bookings from today fall on a closure day or approved leave (£172.50 of the cost of bookings). They are still counted until they are moved in the Planner." });
    const t = portfolio([r, row({ project_id: "q" })], { count: 0, gross: 0, outstanding: 0, items: [] });
    expect(t.blocked).toEqual({ projects: 1, hours: 6 });
    expect(t.warnings).toContain("6 h of planner bookings on 1 project fall on closure days or approved leave. They are still in the cost of bookings until moved in the Planner.");
  });
  it("blocked hours with no cost rate are flagged without an amount", () => {
    const r = row({ planned: { hours: 3, cost: null, unrated_hours: 3, blocked_hours: 1, blocked_cost: null } });
    expect(r.fin.risks.some((k) => k.text === "1 h of planner bookings from today fall on a closure day or approved leave. They are still counted until they are moved in the Planner.")).toBe(true);
  });
  it("agreed charges for extra work on a time-based fee are named as uncounted, never added to earned", () => {
    const r = row({ charges: { ...facts().charges, instalment_count: 2, instalment_total: 1500 } });
    expect(r.fin.earned.value).toBe(3000);
    expect(r.fin.flags.uncountedExtra).toEqual({ count: 2, amount: 1500 });
    const fixed = row({ project_id: "f", fee: fee({ basis: "fixed", unit_rate: null }), charges: { ...facts().charges, instalment_count: 1, instalment_total: 600 } });
    expect(fixed.fin.flags.uncountedExtra).toBeNull();
    const t = portfolio([r, fixed], { count: 0, gross: 0, outstanding: 0, items: [] });
    expect(t.uncountedExtra).toEqual({ projects: 1, count: 2, amount: 1500 });
    expect(t.warnings).toContain("£1,500.00 of agreed charges for approved extra work on 1 project is in no earned or WIP figure, because nothing records progress on it.");
  });
});

describe("who sees the director overview", () => {
  const ctx = (role: MembershipContext["role"], commercialAccess: boolean, modules: string[]): MembershipContext => ({ role, status: "active", tenantActive: true, commercialAccess, enabledModules: new Set(modules) } as MembershipContext);
  const all = ["clients_projects", "resource_planning", "commercial", "timesheets"];
  it("only an Owner/Admin with Commercial switched on", () => {
    expect(canSeeFinance(ctx("owner_admin", true, all))).toBe(true);
    expect(canSeeFinance(ctx("owner_admin", true, ["clients_projects", "resource_planning"]))).toBe(false);
    const rm = ctx("resource_manager", true, all);
    expect(canSeeBusiness(rm)).toBe(true); // still sees My Business
    expect(canSeeFinance(rm)).toBe(false); // but not the director overview
    expect(canSeeFinance(ctx("employee", false, all))).toBe(false);
    expect(canSeeFinance(null)).toBe(false);
  });
});
