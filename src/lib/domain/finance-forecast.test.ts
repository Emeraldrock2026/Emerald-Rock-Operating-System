import { describe, expect, it } from "vitest";
import {
  addMonths, billingOf, buildForecast, forecastTotals, monthFromSearch, monthLabel, parseCostsForm, pctOf, personUtilisation, teamUtilisation,
  type ForecastData, type ForecastMonthRow, type ForecastWorkRow, type UtilisationPerson,
} from "./finance-forecast";

const person = (over: Partial<UtilisationPerson> = {}): UtilisationPerson => ({
  employee_id: "e1", full_name: "A Person", job_title: "", active: true, unknown_days: 0, pattern_hours: 176, closure_hours: 16, leave_hours: 0,
  available: 160, available_elapsed: 80, planned: 120, planned_blocked: 0, overload: 0, free: 40, chargeable: 60, non_chargeable: 5, internal: 10,
  submitted: 0, unsubmitted: 0, weeks_due: 2, weeks_approved: 2, weeks_submitted: 0, weeks_missing: 0, ...over,
});

describe("months", () => {
  it("steps across a year end and words the month in British English", () => {
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(addMonths("2027-01", -1)).toBe("2026-12");
    expect(monthLabel("2026-12")).toBe("December 2026");
  });
  it("falls back to the current month for a missing or unusable link", () => {
    expect(monthFromSearch("2027-03", "2026-12-19")).toBe("2027-03");
    expect(monthFromSearch("2027-13", "2026-12-19")).toBe("2026-12");
    expect(monthFromSearch(undefined, "2026-12-19")).toBe("2026-12");
  });
});

describe("utilisation", () => {
  it("compares planned hours with the month's capacity and approved chargeable hours with capacity up to yesterday", () => {
    const u = personUtilisation(person());
    expect(u.plannedPct).toBe(75);
    expect(u.chargeablePct).toBe(75);
    expect(u.overloaded).toBe(false);
  });
  it("gives no percentage when capacity is zero or unknown, rather than 0%", () => {
    expect(pctOf(10, 0)).toBeNull();
    expect(pctOf(null, 100)).toBeNull();
    const u = personUtilisation(person({ available: 0, available_elapsed: 0, planned: 8 }));
    expect(u.plannedPct).toBeNull();
    expect(u.chargeablePct).toBeNull();
    expect(u.noCapacity).toBe(true);
    expect(personUtilisation(person({ unknown_days: 3 })).capacityUnknown).toBe(true);
  });
  it("flags overload, clashes and missing approvals", () => {
    const u = personUtilisation(person({ overload: 2, planned_blocked: 4, weeks_submitted: 1, weeks_missing: 1 }));
    expect([u.overloaded, u.conflicts, u.awaitingApproval, u.missingTime]).toEqual([true, true, true, true]);
  });
  it("weights the team ratio by hours, not by head count", () => {
    const full = person({ available: 160, available_elapsed: 80, planned: 160, chargeable: 80 });
    const part = person({ employee_id: "e2", available: 40, available_elapsed: 20, planned: 0, chargeable: 0, free: 40 });
    const t = teamUtilisation([full, part]);
    expect(t.plannedPct).toBe(80); // 160 of 200, not the 50% a plain average would give
    expect(t.chargeablePct).toBe(80);
    expect(t.available).toBe(200);
  });
  it("keeps planner or timesheet figures empty when that module is off", () => {
    const t = teamUtilisation([person({ planned: null, free: null, overload: null, planned_blocked: null }), person({ employee_id: "e2" })]);
    expect(t.planned).toBeNull();
    expect(t.plannedPct).toBeNull();
    expect(t.chargeable).toBe(120);
  });
});

const month = (m: string, over: Partial<ForecastMonthRow> = {}): ForecastMonthRow => ({
  month: m, active_people: 2, uncosted_people: 0, part_costed_people: 0, staff_cost: 6000, overheads: 1000, other_expenses: 0, costs_note: "", costs_version: 1,
  submitted_hours: 0, unsubmitted_hours: 0, unconfirmed_planned_hours: 0, ...over,
});
const work = (m: string, project_id: string, over: Partial<ForecastWorkRow> = {}): ForecastWorkRow => ({
  month: m, project_id, approved_chargeable_hours: 0, approved_non_chargeable_hours: 0, approved_value: 0, approved_unrated_hours: 0,
  planned_hours: 0, planned_value: 0, planned_unrated_hours: 0, conflict_hours: 0, ...over,
});
const data = (over: Partial<ForecastData> = {}): ForecastData => ({
  today: "2026-12-19", from: "2026-12-01", to: "2027-01-31", time_enabled: true, planner_enabled: true,
  months: [month("2026-12-01"), month("2027-01-01")],
  work: [
    work("2026-12-01", "p1", { approved_chargeable_hours: 40, approved_value: 4000, planned_hours: 30, planned_value: 3000 }),
    work("2027-01-01", "p1", { planned_hours: 50, planned_value: 5000 }),
  ],
  projects: [{ project_id: "p1", reference: "ERC-0001", name: "Fee job", status: "active", agreed_fee: 10000, lifetime_value: 4000, lifetime_unrated_hours: 0 }],
  ...over,
});

describe("forecast", () => {
  it("adds approved work to yesterday and planned work from today, then takes off staff cost and business costs", () => {
    const [dec] = buildForecast(data());
    expect(dec?.workValue).toBe(7000);
    expect(dec?.totalCost).toBe(7000);
    expect(dec?.surplus).toBe(0);
    expect(dec?.marginPct).toBe(0);
  });
  it("reports planned value beyond the remaining fee, in date order", () => {
    const [dec, jan] = buildForecast(data());
    // fee 10,000 less 4,000 approved leaves 6,000: December's 3,000 fits, January's 5,000 goes 2,000 over
    expect(dec?.aboveFee).toBe(0);
    expect(jan?.aboveFee).toBe(2000);
    expect(jan?.workValue).toBe(5000);
  });
  it("leaves work with no agreed fee out of the value and shows it as uncertain", () => {
    const d = data({
      work: [work("2026-12-01", "p2", { planned_hours: 10, planned_value: 900, planned_unrated_hours: 2 })],
      projects: [{ project_id: "p2", reference: "ERC-0002", name: "No fee", status: "active", agreed_fee: null, lifetime_value: 0, lifetime_unrated_hours: 0 }],
    });
    const [dec] = buildForecast(d);
    expect(dec?.workValue).toBe(0);
    expect(dec?.uncertainHours).toBe(10);
    expect(dec?.uncertainValue).toBe(900);
    expect(dec?.missing).toEqual([]); // unrated hours on uncounted work do not block the month
    expect(billingOf(0)).toBe("zero_fee");
  });
  it("withholds the value while counted hours have no rate", () => {
    const d = data({ work: [work("2026-12-01", "p1", { planned_hours: 10, planned_value: 500, planned_unrated_hours: 5 })] });
    const [dec] = buildForecast(d);
    expect(dec?.workValue).toBeNull();
    expect(dec?.surplus).toBeNull();
    expect(dec?.missing).toEqual(["rates"]);
  });
  it("treats costs not entered as missing, and an entered 0 as a real answer", () => {
    const [dec, jan] = buildForecast(data({ months: [month("2026-12-01", { overheads: null }), month("2027-01-01", { overheads: 0, other_expenses: 0 })] }));
    expect(dec?.surplus).toBeNull();
    expect(dec?.missing).toEqual(["overheads"]);
    expect(jan?.totalCost).toBe(6000);
    expect(jan?.surplus).toBe(-1000);
  });
  it("withholds staff cost while an active person has no rate", () => {
    const [dec] = buildForecast(data({ months: [month("2026-12-01", { uncosted_people: 1 })] }));
    expect(dec?.staffCost).toBeNull();
    expect(dec?.missing).toEqual(["staff_cost"]);
  });
  it("gives no margin when there is no work value to divide by", () => {
    const [dec] = buildForecast(data({ work: [] }));
    expect(dec?.surplus).toBe(-7000);
    expect(dec?.marginPct).toBeNull();
  });
  it("cannot tell fee risk when Timesheets is off, and flags the month as uncapped", () => {
    const d = data();
    d.projects[0]!.lifetime_value = null;
    const [dec] = buildForecast(d);
    expect(dec?.aboveFee).toBeNull();
    expect(dec?.uncapped).toBe(true);
    expect(dec?.downsideSurplus).toBeNull();
    expect(dec?.surplus).toBe(0); // the main forecast is unchanged
    expect(forecastTotals(buildForecast(d)).uncappedMonths).toBe(2);
  });
  it("gives a downside view that leaves out planned value above the remaining fee", () => {
    const months = buildForecast(data());
    expect(months[0]?.downsideValue).toBe(7000);
    expect(months[1]?.downsideValue).toBe(3000); // 5,000 planned less 2,000 above the fee left
    expect(months[1]?.surplus).toBe(-2000);
    expect(months[1]?.downsideSurplus).toBe(-4000);
    const t = forecastTotals(months);
    expect(t.downsideValue).toBe(10000);
    expect(t.downsideSurplus).toBe(-4000);
    expect(t.uncappedMonths).toBe(0);
  });
  it("withholds the downside view when the main surplus is withheld", () => {
    const [dec] = buildForecast(data({ months: [month("2026-12-01", { overheads: null })] }));
    expect(dec?.downsideValue).toBe(7000);
    expect(dec?.downsideSurplus).toBeNull();
  });
  it("withholds a total if any month behind it is withheld", () => {
    const full = forecastTotals(buildForecast(data()));
    expect(full.workValue).toBe(12000);
    expect(full.surplus).toBe(-2000);
    expect(full.aboveFee).toBe(2000);
    const short = forecastTotals(buildForecast(data({ months: [month("2026-12-01"), month("2027-01-01", { other_expenses: null })] })));
    expect(short.surplus).toBeNull();
    expect(short.workValue).toBe(12000);
    expect(short.incompleteMonths).toBe(1);
    expect(short.missing).toEqual(["other_expenses"]);
  });
});

describe("monthly business costs form", () => {
  it("keeps blank as not entered and 0 as zero", () => {
    expect(parseCostsForm({ overheads: "", other_expenses: "0", note: "" }).value).toEqual({ overheads: null, other_expenses: 0, note: "" });
    expect(parseCostsForm({ overheads: "£1,250.50", other_expenses: "", note: " Rent " }).value).toEqual({ overheads: 1250.5, other_expenses: null, note: "Rent" });
  });
  it("refuses negative, malformed and oversized amounts", () => {
    expect(parseCostsForm({ overheads: "-5", other_expenses: "", note: "" }).errors.overheads).toBeTruthy();
    expect(parseCostsForm({ overheads: "1.234", other_expenses: "", note: "" }).errors.overheads).toBeTruthy();
    expect(parseCostsForm({ overheads: "", other_expenses: "1000000000", note: "" }).errors.other_expenses).toBeTruthy();
  });
});
