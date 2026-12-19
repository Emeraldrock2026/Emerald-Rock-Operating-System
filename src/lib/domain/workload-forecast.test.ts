import { describe, expect, it } from "vitest";
import type { Opportunity } from "./opportunities";
import { forecastFlags, forecastPeriods, formatHours, monthViews, pipelineDemand, readWorkload, spreadOpportunity, weekdaysBetween, type WorkloadData } from "./workload-forecast";

const opp = (over: Partial<Opportunity>): Opportunity => ({ id: "o1", client_id: "c1", contact_id: null, owner_employee_id: null, title: "Tender", scope: "", stage: "pricing", submission_deadline: null, decision_date: null,
  delivery_start: null, delivery_end: null, fee: null, estimated_hours: null, win_probability: null, next_action: "", next_action_date: null, close_reason: "", closed_on: null, project_id: null, final_fee: null,
  final_budget_hours: null, version: 1, created_at: "2026-12-01T09:00:00Z", reference: null, ...over } as Opportunity);
const today = "2026-12-19"; // a Saturday
const periods = forecastPeriods(today);
const month = (m: string, from: string, to: string, capacity: number | null, booked: number | null, extra: Partial<WorkloadData["months"][number]> = {}) =>
  ({ month: m, from, to, pattern_hours: capacity, closure_hours: 0, leave_hours: 0, capacity_hours: capacity, people_without_pattern: 0, booked_hours: booked, clash_hours: 0, inactive_hours: 0, ...extra });
const data = (over: Partial<WorkloadData> = {}): WorkloadData => ({ today, to: "2027-05-31", planning_on: true, timesheets_on: true, people: 3,
  months: [month("2026-12", today, "2026-12-31", 120, 100), month("2027-01", "2027-01-01", "2027-01-31", 450, 200), month("2027-02", "2027-02-01", "2027-02-28", 440, 500), month("2027-03", "2027-03-01", "2027-03-31", 480, 0),
    month("2027-04", "2027-04-01", "2027-04-30", 460, 0), month("2027-05", "2027-05-01", "2027-05-31", 430, 0)], secured: { projects: 2, without_budget: 0, unallocated_hours: 80, list: [] }, ...over });

describe("forecast periods", () => {
  it("runs from today to the end of the fifth month after this one, with the part month labelled", () => {
    expect(periods.map((p) => [p.month, p.from, p.to])).toEqual([["2026-12", "2026-12-19", "2026-12-31"], ["2027-01", "2027-01-01", "2027-01-31"], ["2027-02", "2027-02-01", "2027-02-28"],
      ["2027-03", "2027-03-01", "2027-03-31"], ["2027-04", "2027-04-01", "2027-04-30"], ["2027-05", "2027-05-01", "2027-05-31"]]);
    expect(periods[0]!.label).toBe("December 2026 (from 19/12/2026)");
    expect(periods[1]!.label).toBe("January 2027");
    expect(forecastPeriods("2027-02-01")[0]).toMatchObject({ partial: false, label: "February 2027", to: "2027-02-28" });
    expect(forecastPeriods("2028-01-31").map((p) => p.to)).toEqual(["2028-01-31", "2028-02-29", "2028-03-31", "2028-04-30", "2028-05-31", "2028-06-30"]); // leap year, month-end start
    expect(forecastPeriods("2026-08-15").at(-1)).toMatchObject({ month: "2027-01", to: "2027-01-31" }); // across a year end
  });
  it("counts Mondays to Fridays, ends included", () => {
    expect(weekdaysBetween("2026-12-21", "2026-12-25")).toBe(5);
    expect(weekdaysBetween("2026-12-19", "2026-12-20")).toBe(0); // a weekend
    expect(weekdaysBetween("2026-12-19", "2026-12-21")).toBe(1);
    expect(weekdaysBetween("2027-01-01", "2027-01-31")).toBe(21);
    expect(weekdaysBetween("2027-01-04", "2027-01-04")).toBe(1);
    expect(weekdaysBetween("2027-01-05", "2027-01-04")).toBe(0);
    expect(weekdaysBetween("2027-03-26", "2027-03-29")).toBe(2); // over the clock change
    expect(weekdaysBetween("2026-01-01", "2026-12-31")).toBe(261);
  });
});

describe("spreading an opportunity", () => {
  it("spreads over the weekdays of the whole interval, then keeps only what is inside each period", () => {
    // 21/12/2026 to 15/01/2027: 20 weekdays; 9 in December (21st to 31st), 11 in January.
    const s = spreadOpportunity(opp({ delivery_start: "2026-12-21", delivery_end: "2027-01-15", estimated_hours: 100, fee: 10000, win_probability: 50 }), periods);
    expect(s.shares).toEqual([9 / 20, 11 / 20, 0, 0, 0, 0]);
    expect([s.before, s.after, s.missing]).toEqual([0, 0, []]);
  });
  it("clips work that started before today or runs past the last period, without squeezing it into the window", () => {
    // 07/12/2026 to 01/01/2027: 20 weekdays; 10 before today (7th to 18th), 9 in the rest of December, 1 in January.
    const early = spreadOpportunity(opp({ delivery_start: "2026-12-07", delivery_end: "2027-01-01" }), periods);
    expect(early.shares).toEqual([9 / 20, 1 / 20, 0, 0, 0, 0]);
    expect(early.before).toBe(0.5);
    // 24/05/2027 to 04/06/2027: 10 weekdays; 6 in May (the 31st is a Monday), 4 after the window.
    const late = spreadOpportunity(opp({ delivery_start: "2027-05-24", delivery_end: "2027-06-04" }), periods);
    expect(late.shares).toEqual([0, 0, 0, 0, 0, 0.6]);
    expect(late.after).toBe(0.4);
    const gone = spreadOpportunity(opp({ delivery_start: "2026-11-02", delivery_end: "2026-12-18" }), periods);
    expect([gone.shares!.reduce((a, b) => a + b, 0), gone.before]).toEqual([0, 1]);
    const boundary = spreadOpportunity(opp({ delivery_start: "2027-01-29", delivery_end: "2027-02-01" }), periods); // Friday and Monday either side of a month end
    expect(boundary.shares).toEqual([0, 0.5, 0.5, 0, 0, 0]);
  });
  it("cannot place work with missing, reversed or weekend-only dates, and names every missing input", () => {
    expect(spreadOpportunity(opp({}), periods)).toMatchObject({ shares: null, missing: ["dates", "hours", "fee", "probability"] });
    expect(spreadOpportunity(opp({ delivery_start: "2027-01-04", estimated_hours: 10, fee: 1, win_probability: 0 }), periods)).toMatchObject({ shares: null, missing: ["dates"] });
    expect(spreadOpportunity(opp({ delivery_start: "2027-02-01", delivery_end: "2027-01-01" }), periods).shares).toBeNull();
    expect(spreadOpportunity(opp({ delivery_start: "2026-12-19", delivery_end: "2026-12-20" }), periods).shares).toBeNull();
  });
});

describe("opportunity demand", () => {
  const list = [
    opp({ id: "a", title: "A", delivery_start: "2026-12-21", delivery_end: "2027-01-15", estimated_hours: 100, fee: 10000, win_probability: 50 }),
    opp({ id: "b", title: "B", delivery_start: "2027-01-04", delivery_end: "2027-01-29", estimated_hours: 80, fee: null, win_probability: 25 }),
    opp({ id: "c", title: "C", delivery_start: "2027-01-04", delivery_end: "2027-01-29", estimated_hours: null, fee: 6000, win_probability: null }),
    opp({ id: "d", title: "D", estimated_hours: 500, fee: 50000, win_probability: 90 }), // no dates
    opp({ id: "w", title: "Won", stage: "won", delivery_start: "2027-01-04", delivery_end: "2027-01-29", estimated_hours: 999, fee: 99999, win_probability: 100 }),
    opp({ id: "l", title: "Lost", stage: "lost", delivery_start: "2027-01-04", delivery_end: "2027-01-29", estimated_hours: 999, fee: 99999, win_probability: 100 }),
    opp({ id: "n", title: "No bid", stage: "no_bid", delivery_start: "2027-01-04", delivery_end: "2027-01-29", estimated_hours: 999, fee: 99999, win_probability: 100 }),
  ];
  const d = pipelineDemand(list, periods);
  it("weights hours and fees by win probability and also shows every open opportunity won", () => {
    expect(d.periods[0]).toMatchObject({ weightedHours: 22.5, allWonHours: 45, weightedFee: 2250, allWonFee: 4500, count: 1 });
    // January: A 55 h (27.5 weighted, £5,500 / £2,750); B 80 h (20 weighted, no fee); C £6,000 all won only.
    expect(d.periods[1]).toMatchObject({ weightedHours: 47.5, allWonHours: 135, weightedFee: 2750, allWonFee: 11500, count: 3, hoursUnknown: 1, feeUnknown: 1, probabilityUnknown: 1 });
    expect(d.total).toMatchObject({ weightedHours: 70, allWonHours: 180, weightedFee: 5000, allWonFee: 16000, count: 3 });
  });
  it("leaves won, lost and no-bid work out, so won work is not counted twice", () => {
    expect(d.excluded).toEqual({ won: 1, lost: 1, no_bid: 1 });
    expect(d.open).toBe(4);
    expect(d.rows.map((r) => r.opportunity.id).sort()).toEqual(["a", "b", "c", "d"]);
    expect(d.total.allWonHours).toBeLessThan(999);
  });
  it("never treats a missing input as zero, and puts what needs fixing first", () => {
    expect(d.undated).toBe(1);
    expect(d.rows[0]).toMatchObject({ opportunity: { id: "d" }, inWindow: null, weightedHours: null, weightedFee: null });
    expect(d.rows.find((r) => r.opportunity.id === "c")).toMatchObject({ weightedHours: null, weightedFee: null, spread: { missing: ["hours", "probability"] } });
    expect(d.rows.find((r) => r.opportunity.id === "a")).toMatchObject({ weightedHours: 50, weightedFee: 5000, inWindow: 1 });
    const zero = pipelineDemand([opp({ delivery_start: "2027-01-04", delivery_end: "2027-01-29", estimated_hours: 40, fee: 4000, win_probability: 0 })], periods);
    expect(zero.total).toMatchObject({ weightedHours: 0, allWonHours: 40, probabilityUnknown: 0 }); // a typed 0% is a real answer
  });
  it("sets demand against remaining capacity, month by month", () => {
    const v = monthViews(data(), d, periods);
    expect(v[0]).toMatchObject({ capacity: 120, booked: 100, remaining: 20, afterWeighted: -2.5, afterAllWon: -25 });
    expect(v[1]).toMatchObject({ remaining: 250, afterWeighted: 202.5, afterAllWon: 115 });
    expect(v[2]).toMatchObject({ remaining: -60, afterWeighted: -60 }); // over-booked already
    const off = monthViews(data({ planning_on: false, months: data().months.map((m) => ({ ...m, capacity_hours: null, booked_hours: null })) }), d, periods);
    expect(off[1]).toMatchObject({ capacity: null, remaining: null, afterWeighted: null, afterAllWon: null, demand: { allWonHours: 135 } });
  });
  it("says plainly what it doesn't know", () => {
    const clean = pipelineDemand([list[0]!], periods);
    expect(forecastFlags(data(), clean, monthViews(data(), clean, periods))).toEqual([]);
    const messy = data({ timesheets_on: false, secured: { projects: 3, without_budget: 2, unallocated_hours: 0, list: [] },
      months: data().months.map((m, i) => (i === 1 ? { ...m, people_without_pattern: 1, clash_hours: 7.5, inactive_hours: 4 } : m)) });
    const flags = forecastFlags(messy, d, monthViews(messy, d, periods)).join(" | ");
    for (const want of ["1 active person has no working pattern", "7.5 h booked on leave or closure days is not counted", "4 h is booked to people who are no longer active", "1 open opportunity has no usable delivery dates",
      "1 dated opportunity has no estimated hours", "1 dated opportunity has no fee", "1 dated opportunity has no win probability", "2 live projects have no budget hours", "Timesheets are switched off"]) expect(flags).toContain(want);
    expect(forecastFlags(data({ planning_on: false }), clean, [])[0]).toContain("Resource Planning is switched off");
  });
});

describe("reading the database reply", () => {
  it("keeps unknown as unknown and refuses a malformed reply", () => {
    const r = readWorkload({ today, to: "2027-05-31", planning_on: false, timesheets_on: true, people: 2, months: [{ month: "2026-12", from: today, to: "2026-12-31", capacity_hours: null, booked_hours: null }],
      secured: { projects: 1, without_budget: 1, unallocated_hours: 0, list: [{ id: "p", reference: "ERC-1", name: "P", status: "active", budget_hours: null, worked_hours: 3, booked_hours: null, unallocated_hours: null }] } });
    expect(r?.months[0]).toMatchObject({ capacity_hours: null, booked_hours: null });
    expect(r?.secured.list[0]).toMatchObject({ budget_hours: null, unallocated_hours: null, worked_hours: 3 });
    expect(readWorkload({ today })).toBeNull();
    expect(readWorkload(null)).toBeNull();
    expect(formatHours(1234.5)).toBe("1,234.5 h");
    expect(formatHours(-2.5)).toBe("-2.5 h");
  });
});
