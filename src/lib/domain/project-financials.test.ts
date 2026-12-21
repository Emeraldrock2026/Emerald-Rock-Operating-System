import { describe, expect, it } from "vitest";
import { checkEstimate, estimateCostInput, forecastKnown, percent, portfolio, projectFinancials, shownTotal, type ProjectFacts } from "./project-financials";

const facts = (o: Partial<ProjectFacts> = {}): ProjectFacts => ({
  project_id: "p", reference: "ZZ-1", name: "Job", status: "active", client_id: "c", client_name: "Acme",
  fee: { basis: "day", original_fee: 6000, original_hours: 80, agreed_fee: 6000, budget_hours: 80, unit_rate: 600, hours_per_day: 8, monthly_amount: null, agreement_reference: "PO-1", approved: { count: 0, fee: 0, hours: 0 }, pending: { count: 0, fee: 0, hours: 0, unpriced: 0 } },
  time: { approved_hours: 40, chargeable_hours: 40, labour_cost: 1200, unrated_hours: 0, value_standard: 3600, unrated_chargeable_hours: 0, value_agreed: 3000, last_approved_date: "2026-12-10" },
  expenses: { count: 1, cost: 100, vat_unknown: 0, recharge: 120, unpriced: 0 }, budget: { basis: "cost", current: 3000 }, planned: { hours: 20, cost: 600, unrated_hours: 0, blocked_hours: 0, blocked_cost: 0 }, estimate: null,
  charges: { milestone_reached: 0, milestone_total: 0, milestone_open: 0, retainer_ended: 0, retainer_total: 0, instalment_total: 0, instalment_count: 0 },
  drafts: { count: 1, time: 500, fees: 0, expenses: 0, vat: 100, vat_unstated: 0 },
  issued: { count: 1, gross: 2544, net_time: 2000, net_fees: 0, net_expenses: 120, mismatch: 0, vat_unstated: 0, received: 1000, outstanding: 1544, overdue: 544, next_due: "2026-12-01", reversed_count: 0, reversed: 0, cancelled_count: 0, cancelled_gross: 0 },
  ...o,
});
const fee = (o: Partial<ProjectFacts["fee"]>) => ({ ...facts().fee, ...o });

describe("project financials", () => {
  it("day rate: earned is approved time at the agreed rate, WIP is earned less net issued fee, recharges and VAT kept apart", () => {
    const f = projectFinancials(facts());
    expect(f.earned.value).toBe(3000);
    expect(f.billing).toMatchObject({ netIssuedFee: 2000, netIssuedRecharges: 120, vatIssued: 424, grossIssued: 2544, received: 1000, outstanding: 1544, overdue: 544, notYetDue: 1000, draftsNet: 500 });
    expect(f.wip).toBe(1000);
    expect(f.overbilled).toBe(0);
    expect(f.cost).toMatchObject({ labour: 1200, expenses: 100, actual: 1300, planned: 3000, remainingAllocated: 600, toComplete: 600, toCompleteSource: "bookings", final: 1900 });
    expect(f.forecast.income).toBe(6120);
    expect(f.forecast.profit).toBe(4220);
    expect(percent(f.forecast.margin)).toBe("69%");
    expect(f.profitToDate).toBe(1700);
  });
  it("an explicit cost-to-complete estimate replaces planner bookings", () => {
    const f = projectFinancials(facts({ estimate: { as_at: "2026-12-15", progress_percent: null, cost_to_complete: 5500, note: "", recorded_at: "" } }));
    expect(f.cost).toMatchObject({ toComplete: 5500, toCompleteSource: "estimate", final: 6800 });
    expect(f.forecast.profit).toBe(-680);
    expect(f.risks.some((r) => r.level === "high" && r.text.startsWith("Forecast loss of £680.00"))).toBe(true);
    expect(f.risks.some((r) => r.text.includes("above the cost budget of £3,000.00"))).toBe(true);
  });
  it("overbilling is shown on its own, never as negative WIP", () => {
    const f = projectFinancials(facts({ issued: { ...facts().issued, net_time: 3400 } }));
    expect(f.wip).toBe(0);
    expect(f.overbilled).toBe(400);
    expect(f.risks.some((r) => r.text === "Invoiced £400.00 ahead of what has been earned.")).toBe(true);
  });
  it("fixed fee: hours and invoices never count as earned; only stated progress does", () => {
    const base = facts({ fee: fee({ basis: "fixed", agreed_fee: 10000, original_fee: 8000, approved: { count: 1, fee: 2000, hours: 10 }, unit_rate: null, hours_per_day: null }), issued: { ...facts().issued, net_time: 0, net_fees: 4000 } });
    const none = projectFinancials(base);
    expect(none.earned.value).toBeNull();
    expect(none.wip).toBeNull();
    expect(none.overbilled).toBeNull();
    expect(none.missing.some((m) => m.includes("No progress is recorded"))).toBe(true);
    const some = projectFinancials({ ...base, estimate: { as_at: "2026-12-15", progress_percent: 30, cost_to_complete: null, note: "", recorded_at: "" } });
    expect(some.earned.value).toBe(3000);
    expect(some.overbilled).toBe(1000);
    expect(some.fee).toMatchObject({ original: 8000, approved: 2000, revised: 10000 });
  });
  it("milestones earn when reached, retainers when the month has ended", () => {
    expect(projectFinancials(facts({ fee: fee({ basis: "milestone" }), charges: { ...facts().charges, milestone_reached: 1000, milestone_total: 2500, milestone_open: 1 } })).earned.value).toBe(1000);
    expect(projectFinancials(facts({ fee: fee({ basis: "retainer", agreed_fee: null }), charges: { ...facts().charges, retainer_ended: 1600, retainer_total: 2400 } })).earned.value).toBe(1600);
  });
  it("capped fee: time above the cap is not earned", () => {
    const f = projectFinancials(facts({ fee: fee({ basis: "capped", agreed_fee: 3200, unit_rate: null, hours_per_day: null }), time: { ...facts().time!, value_agreed: null } }));
    expect(f.earned).toMatchObject({ value: 3200, capped: true });
  });
  it("no fee agreement: time at each person's charge rate, original fee not invented", () => {
    const f = projectFinancials(facts({ fee: fee({ basis: null, original_fee: null, original_hours: null, unit_rate: null, hours_per_day: null }), time: { ...facts().time!, value_agreed: null } }));
    expect(f.earned.value).toBe(3600);
    expect(f.fee.original).toBeNull();
    expect(f.basisText).toBe("No fee agreement recorded");
  });
  it("missing rates withhold cost, profit and time-based earned value instead of showing zero", () => {
    const f = projectFinancials(facts({ fee: fee({ basis: "hourly", unit_rate: null, hours_per_day: null }), time: { ...facts().time!, labour_cost: null, unrated_hours: 6, value_standard: null, unrated_chargeable_hours: 6, value_agreed: null } }));
    expect(f.cost.actual).toBeNull();
    expect(f.cost.final).toBeNull();
    expect(f.forecast.profit).toBeNull();
    expect(f.earned.value).toBeNull();
    expect(f.wip).toBeNull();
    expect(f.missing.length).toBeGreaterThanOrEqual(2);
    expect(percent(f.forecast.margin)).toBe("Withheld");
  });
  it("an agreed rate still earns when the person has no charge rate", () => {
    const f = projectFinancials(facts({ time: { ...facts().time!, value_standard: null, unrated_chargeable_hours: 6 } }));
    expect(f.earned.value).toBe(3000);
  });
  it("pending requests are exposure only and unpriced recharges withhold income", () => {
    const f = projectFinancials(facts({ fee: fee({ pending: { count: 2, fee: 900, hours: 12, unpriced: 1 } }), expenses: { ...facts().expenses, unpriced: 1 } }));
    // One of the two requests has no price: the £900 is the priced part, not the pending total.
    expect(f.fee).toMatchObject({ revised: 6000, pending: null, pendingPriced: 900, pendingCount: 2, pendingUnpriced: 1 });
    expect(f.risks.some((r) => r.text === "2 additional scope requests are not approved (£900.00 priced, 1 unpriced); not part of the fee.")).toBe(true);
    expect(f.forecast.income).toBeNull();
    expect(f.risks.some((r) => r.text.includes("not part of the fee"))).toBe(true);
  });
  it("Timesheets off: nothing time-based is guessed", () => {
    const f = projectFinancials(facts({ time: null }));
    expect(f.earned.value).toBeNull();
    expect(f.cost.actual).toBeNull();
    expect(f.hours.used).toBeNull();
  });
});

describe("director portfolio", () => {
  const row = (o: Partial<ProjectFacts> = {}) => { const f = facts(o); return { facts: f, fin: projectFinancials(f) }; };
  it("weights margin by totals and leaves incomplete projects out with a warning", () => {
    const a = row(), b = row({ fee: fee({ agreed_fee: 1000 }), expenses: { ...facts().expenses, recharge: 0 }, estimate: { as_at: "2026-12-01", progress_percent: null, cost_to_complete: 0, note: "", recorded_at: "" } });
    const c = row({ time: { ...facts().time!, labour_cost: null, unrated_hours: 3 } });
    const p = portfolio([a, b, c], { count: 1, gross: 1200, outstanding: 1200, items: [] });
    // a: income 6120, final 1900. b: income 1000, final 1300 (a loss). Simple average of margins would be about 19%; weighted is 55.1%.
    expect(p.forecast).toMatchObject({ projects: 2, income: 7120, finalCost: 3200, profit: 3920, excluded: 1 });
    expect(percent(p.forecast.margin)).toBe("55.1%");
    expect(p.highRisk).toBe(1);
    expect(p.actualCost).toMatchObject({ total: 2600, unknown: 1 });
    expect(p.warnings.some((w) => w.startsWith("1 of 3 projects is left out"))).toBe(true);
    expect(p.warnings.some((w) => w.includes("belongs to no project"))).toBe(true);
    expect(p.outstanding).toBe(4632);
  });
  it("no margin when nothing is complete", () => {
    expect(portfolio([row({ time: null })], { count: 0, gross: 0, outstanding: 0, items: [] }).forecast.margin).toBeNull();
  });
});

describe("estimate form", () => {
  it("accepts either figure, refuses a future date and bad numbers", () => {
    expect(checkEstimate({ progress: "30", cost: "", asAt: "2026-12-20", note: " ok " }, "2026-12-20").data).toEqual({ progress_percent: 30, cost_to_complete: null, as_at: "2026-12-20", note: "ok" });
    expect(checkEstimate({ progress: "101", cost: "-5", asAt: "2026-12-21", note: "" }, "2026-12-20").errors).toMatchObject({ progress: expect.any(String), cost: expect.any(String), asAt: expect.any(String) });
    expect(checkEstimate({ progress: "", cost: "£5,500.00", asAt: "2026-12-20", note: "" }, "2026-12-20").data?.cost_to_complete).toBe(5500);
  });
});

describe("unknown figures are withheld, true noughts are kept", () => {
  const none = { count: 0, gross: 0, outstanding: 0, items: [] };
  const row = (o: Partial<ProjectFacts> = {}) => { const f = facts(o); return { facts: f, fin: projectFinancials(f) }; };
  const unrated = (id: string) => row({ project_id: id, fee: fee({ basis: null, unit_rate: null }), time: { ...facts().time!, labour_cost: null, unrated_hours: 6, value_standard: null, unrated_chargeable_hours: 6, value_agreed: null } });
  it("pending: all priced shows the sum, all unpriced shows nothing as an amount, none pending is a true nought", () => {
    expect(projectFinancials(facts({ fee: fee({ pending: { count: 2, fee: 900, hours: 0, unpriced: 0 } }) })).fee.pending).toBe(900);
    const all = projectFinancials(facts({ fee: fee({ pending: { count: 1, fee: 0, hours: 2, unpriced: 1 } }) }));
    expect(all.fee).toMatchObject({ pending: null, pendingPriced: 0 });
    expect(all.risks.some((r) => r.text === "1 additional scope request is not approved (1 unpriced); not part of the fee.")).toBe(true);
    expect(projectFinancials(facts()).fee.pending).toBe(0);
  });
  it("a portfolio with every project known shows its totals, including a true £0.00", () => {
    const t = portfolio([row({ issued: { ...facts().issued, net_time: 3000 } })], none); // earned 3000, net issued 3000: WIP and overbilling are both truly nil
    expect(t.wip).toEqual({ total: 0, known: 1, unknown: 0 });
    expect(shownTotal(t.wip)).toEqual({ value: "£0.00", note: null, complete: true });
    expect(shownTotal(t.overbilled).value).toBe("£0.00");
    expect(shownTotal(portfolio([], none).earned).value).toBe("£0.00");
    expect(portfolio([], none).forecast).toMatchObject({ projects: 0, income: 0, profit: 0 });
  });
  it("a partial total is withheld and the known part is named as a part", () => {
    const t = portfolio([row(), row({ project_id: "b" }), unrated("u")], none);
    expect(t.earned).toEqual({ total: 6000, known: 2, unknown: 1 });
    expect(shownTotal(t.earned)).toEqual({ value: "Withheld", complete: false, note: "£6,000.00 known for 2 of 3 projects; 1 unknown, not included" });
    expect(shownTotal(t.wip)).toMatchObject({ value: "Withheld", note: "£2,000.00 known for 2 of 3 projects; 1 unknown, not included" });
    expect(t.overbilled).toEqual({ total: 0, known: 2, unknown: 1 }); // not "£0.00 overbilled": the third project could be
    expect(shownTotal(t.overbilled).value).toBe("Withheld");
    expect(shownTotal(t.actualCost).value).toBe("Withheld");
  });
  it("nothing known is withheld outright, and a forecast over no complete project is not nought", () => {
    const t = portfolio([unrated("u"), unrated("v")], none);
    expect(shownTotal(t.earned)).toEqual({ value: "Withheld", complete: false, note: "Unknown for all 2 projects" });
    expect(shownTotal(portfolio([unrated("u")], none).wip).note).toBe("Unknown for the one project");
    expect(t.forecast).toMatchObject({ projects: 0, income: null, finalCost: null, profit: null, margin: null, excluded: 2 });
    expect(shownTotal(forecastKnown(t.forecast, "profit")).value).toBe("Withheld");
  });
  it("a forecast over some projects is withheld with the known part named; over all of them it is shown", () => {
    const part = portfolio([row(), unrated("u")], none);
    expect(shownTotal(forecastKnown(part.forecast, "profit"))).toMatchObject({ value: "Withheld", note: "£4,220.00 known for 1 of 2 projects; 1 unknown, not included" });
    expect(shownTotal(forecastKnown(portfolio([row()], none).forecast, "profit"))).toEqual({ value: "£4,220.00", note: null, complete: true });
    expect(shownTotal(forecastKnown(portfolio([], none).forecast, "income")).value).toBe("£0.00");
  });
  it("a budget-only or resource-only project has true nought time and cost, and no invented fee, earned value or profit", () => {
    const f = projectFinancials(facts({ fee: fee({ basis: null, original_fee: null, original_hours: null, agreed_fee: null, budget_hours: null, unit_rate: null, hours_per_day: null }),
      time: { approved_hours: 0, chargeable_hours: 0, labour_cost: 0, unrated_hours: 0, value_standard: 0, unrated_chargeable_hours: 0, value_agreed: null, last_approved_date: null },
      expenses: { count: 0, cost: 0, vat_unknown: 0, recharge: 0, unpriced: 0 }, budget: { basis: "cost", current: 5000 }, planned: { hours: 0, cost: 0, unrated_hours: 0, blocked_hours: 0, blocked_cost: 0 },
      drafts: { ...facts().drafts, count: 0, time: 0, vat: 0 }, issued: { ...facts().issued, count: 0, gross: 0, net_time: 0, net_expenses: 0, received: 0, outstanding: 0, overdue: 0, next_due: null } }));
    expect(f.fee).toMatchObject({ original: null, revised: null });
    expect(f.cost).toMatchObject({ labour: 0, actual: 0, planned: 5000, plannedVariance: 5000 });
    expect(f.earned.value).toBe(0); expect(f.wip).toBe(0); expect(f.overbilled).toBe(0);
    expect(f.forecast).toEqual({ income: null, profit: null, margin: null });
    expect(f.missing).toContain("No agreed fee is recorded, so forecast profit and margin are withheld.");
  });
});

describe("earned value against invoices, to the penny", () => {
  it("fully invoiced at the same per-line pennies: no WIP and no overbilling", () => {
    // 3 x 1 h at 650 a day of 7.5 h: each line 86.67, so 260.01 earned and 260.01 on the invoice (260.00 would be total-then-round).
    const f = projectFinancials(facts({ fee: fee({ unit_rate: 650, hours_per_day: 7.5 }), time: { ...facts().time!, value_agreed: 260.01 }, issued: { ...facts().issued, net_time: 260.01 } }));
    expect(f.wip).toBe(0); expect(f.overbilled).toBe(0);
    expect(f.risks.some((r) => r.text.startsWith("Invoiced"))).toBe(false);
  });
  it("a genuine penny either way is still shown", () => {
    const under = projectFinancials(facts({ time: { ...facts().time!, value_agreed: 260.01 }, issued: { ...facts().issued, net_time: 260 } }));
    expect(under.wip).toBe(0.01); expect(under.overbilled).toBe(0);
    const over = projectFinancials(facts({ time: { ...facts().time!, value_agreed: 260 }, issued: { ...facts().issued, net_time: 260.01 } }));
    expect(over.wip).toBe(0); expect(over.overbilled).toBe(0.01);
    expect(over.risks.some((r) => r.text === "Invoiced £0.01 ahead of what has been earned.")).toBe(true);
  });
  it("pennies add up exactly across many lines and projects", () => {
    const rows = Array.from({ length: 7 }, (_, i) => { const f = facts({ project_id: `p${i}`, time: { ...facts().time!, value_agreed: 86.67 }, issued: { ...facts().issued, net_time: 86.66 } }); return { facts: f, fin: projectFinancials(f) }; });
    expect(portfolio(rows, { count: 0, gross: 0, outstanding: 0, items: [] }).wip.total).toBe(0.07);
  });
});

describe("estimate input, UK money and percentages", () => {
  const check = (progress: string, cost: string) => checkEstimate({ progress, cost, asAt: "2026-12-20", note: "" }, "2026-12-20");
  it.each([["£12.50", 12.5], ["£1,250", 1250], ["1250", 1250], ["1,250.00", 1250], ["£1,234,567.89", 1234567.89], ["0", 0], ["  £99  ", 99], ["0.05", 0.05]])("cost %s is %d", (raw, want) => {
    const c = check("", raw);
    expect(c.errors).toEqual({}); expect(c.data?.cost_to_complete).toBe(want); expect(c.data?.progress_percent).toBeNull();
  });
  it.each(["12.50£", "£ 12.50", "££12", "1,25", "12,50", "1,2500", ",250", "1,250,", "1250,000.5", "0,250", "£00,000", "012,500", "12.5", "12.505", "12.", ".50", "-5", "+5", "1 250", "12%", "1e3", "twelve", "£"])("cost %s is refused", (raw) => {
    const c = check("", raw);
    expect(c.data).toBeNull(); expect(c.errors.cost).toContain("such as 1,250 or 12.50"); expect(c.errors.progress).toBeUndefined();
  });
  it.each([["30", 30], ["45.5", 45.5], ["45.25%", 45.25], ["0", 0], ["100", 100], ["100%", 100], [" 7 ", 7]])("progress %s is %d", (raw, want) => {
    const c = check(raw, "");
    expect(c.errors).toEqual({}); expect(c.data?.progress_percent).toBe(want); expect(c.data?.cost_to_complete).toBeNull();
  });
  it.each(["£30", "30 %", "%30", "30%%", "1,00", "45.255", "100.01", "101", "-1", "30.", ".5", "1000", "thirty"])("progress %s is refused", (raw) => {
    const c = check(raw, "");
    expect(c.data).toBeNull(); expect(c.errors.progress).toContain("Enter a percentage from 0 to 100"); expect(c.errors.cost).toBeUndefined();
  });
  it("both boxes may be left empty, which clears both figures", () => {
    expect(check("", "  ").data).toEqual({ progress_percent: null, cost_to_complete: null, as_at: "2026-12-20", note: "" });
  });
  it.each([[12.5, "12.50", 12.5], [null, "", null], [0, "0.00", 0]])("saved cost %s reopens as %s and saves again", (saved, prefill, want) => {
    const cost = estimateCostInput(saved);
    expect(cost).toBe(prefill);
    const c = check("", cost);
    expect(c.errors).toEqual({});
    expect(c.data?.cost_to_complete).toBe(want);
  });
  it("refuses an amount above the limit", () => {
    expect(check("", "1,000,000,000").errors.cost).toBeDefined();
    expect(check("", "999,999,999.99").data?.cost_to_complete).toBe(999999999.99);
  });
});
