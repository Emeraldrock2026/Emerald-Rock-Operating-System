import { describe, expect, it } from "vitest";
import { availability, availableHours, closedDays, dayBlock, dayPart, holidayCover, parseBankHolidays } from "./calendar";
import type { WorkingPattern } from "./capacity";
import official from "./fixtures/gov-uk-bank-holidays-england-and-wales.json";
import { weekAvailable } from "./hours-review";
import { defaultLeavePeriod, leaveAllowanceProblem, leavePolicyProblem, leaveYear, leaveYearOf, nextOpenLeaveYear, parseLeavePolicy, requestEnds, requestParts, requestPartsText, STANDARD_LEAVE_POLICY } from "./leave-days";
import { leaveBalance, leaveRequestCheck, type LeaveRequest } from "./my-space";
import { planDay } from "./planner-view";
import { parseAbsenceCalendar, absenceCell, cellLabel } from "./absence";

const full75: WorkingPattern[] = [{ effectiveFrom: "2020-01-01", hours: [7.5, 7.5, 7.5, 7.5, 7.5, 0, 0] }];
const full8: WorkingPattern[] = [{ effectiveFrom: "2020-01-01", hours: [8, 8, 8, 8, 8, 0, 0] }];
const threeDay: WorkingPattern[] = [{ effectiveFrom: "2020-01-01", hours: [8, 8, 8, 0, 0, 0, 0] }];
const mornings: WorkingPattern[] = [{ effectiveFrom: "2020-01-01", hours: [4, 4, 4, 4, 4, 0, 0] }];
// The official GOV.UK list for England and Wales, copied on 26/12/2026, as the closure days a business would import.
const closures = official.events.map((e) => ({ name: e.title, starts_on: e.date, ends_on: e.date }));
const closed = (from: string, to: string) => closedDays(closures, from, to);

describe("leave policy", () => {
  it("is 25 days from 1 January with half days allowed until a business saves its own", () => {
    expect(STANDARD_LEAVE_POLICY).toEqual({ fullTimeDays: 25, yearStartMonth: 1, halfDays: true, version: 0, saved: false });
    expect(parseLeavePolicy({ full_time_days: 26.5, year_start_month: 4, half_days: false, version: 3, saved: true })).toEqual({ fullTimeDays: 26.5, yearStartMonth: 4, halfDays: false, version: 3, saved: true });
  });
  it("reads nothing from a malformed policy rather than guessing", () => {
    for (const bad of [null, [], {}, { full_time_days: "lots", year_start_month: 1, half_days: true, version: 0 }, { full_time_days: 25.3, year_start_month: 1, half_days: true, version: 0 }, { full_time_days: 25, year_start_month: 13, half_days: true, version: 0 }, { full_time_days: 25, year_start_month: 1, half_days: "yes", version: 0 }]) expect(parseLeavePolicy(bad)).toBeNull();
  });
  it("accepts whole and half days from 0 to 60 and a real month", () => {
    expect(leavePolicyProblem(25, 1)).toBeNull();
    expect(leavePolicyProblem(27.5, 12)).toBeNull();
    for (const [d, m] of [[25.25, 1], [61, 1], [-1, 1], [25, 0], [25, 13], [Number.NaN, 1]] as const) expect(leavePolicyProblem(d, m)).not.toBeNull();
    expect(leaveAllowanceProblem(15, "Contract dated 01/02/2027")).toBeNull();
    expect(leaveAllowanceProblem(15, "  ")).not.toBeNull();
  });
  it("runs a leave year from the first of its month to the day before, through leap years", () => {
    expect(leaveYear({ yearStartMonth: 1 }, 2027)).toEqual({ starts_on: "2027-01-01", ends_on: "2027-12-31" });
    expect(leaveYear({ yearStartMonth: 4 }, 2027)).toEqual({ starts_on: "2027-04-01", ends_on: "2028-03-31" });
    expect(leaveYear({ yearStartMonth: 3 }, 2027)).toEqual({ starts_on: "2027-03-01", ends_on: "2028-02-29" });
    expect(leaveYear({ yearStartMonth: 3 }, 2028)).toEqual({ starts_on: "2028-03-01", ends_on: "2029-02-28" });
    expect(leaveYearOf({ yearStartMonth: 4 }, "2027-03-31")).toBe(2026);
    expect(leaveYearOf({ yearStartMonth: 4 }, "2027-04-01")).toBe(2027);
    expect(nextOpenLeaveYear(2027, [{ starts_on: "2027-04-01", ends_on: "2028-03-31" }], { yearStartMonth: 4 })).toBe(2028);
  });
});

describe("suggested entitlement for a new leave period", () => {
  it("gives full-time people the policy's days at their own full day", () => {
    expect(defaultLeavePeriod(2027, full75)).toMatchObject({ days: 25, entitlement_hours: 187.5, reason: "ok" });
    expect(defaultLeavePeriod(2027, full8, { fullTimeDays: 28, yearStartMonth: 4 })).toMatchObject({ starts_on: "2027-04-01", ends_on: "2028-03-31", days: 28, entitlement_hours: 224, reason: "ok" });
    expect(defaultLeavePeriod(2027, mornings)).toMatchObject({ days: 25, dayHours: 4, entitlement_hours: 100, reason: "ok" });
  });
  it("gives part-time people the same number of weeks of their own working week", () => {
    // 25 days is five working weeks; three 8 h days a week is 24 h, so 120 h, which is 15 of their days.
    expect(defaultLeavePeriod(2027, threeDay)).toMatchObject({ days: 15, dayHours: 8, entitlement_hours: 120, reason: "pro_rata" });
    const uneven: WorkingPattern[] = [{ effectiveFrom: "2020-01-01", hours: [7.5, 7.5, 3.7, 0, 0, 0, 0] }];
    // 5 × 18.7 = 93.5 exactly; a figure between quarter hours is rounded up, never down.
    expect(defaultLeavePeriod(2027, uneven).entitlement_hours).toBe(93.5);
    expect(defaultLeavePeriod(2027, uneven, { fullTimeDays: 25.5, yearStartMonth: 1 }).entitlement_hours).toBe(95.5);
  });
  it("uses a person's explicit allowance as given, without pro-rating it", () => {
    expect(defaultLeavePeriod(2027, threeDay, STANDARD_LEAVE_POLICY, 18)).toMatchObject({ days: 18, entitlement_hours: 144, reason: "allowance" });
    expect(defaultLeavePeriod(2027, full75, STANDARD_LEAVE_POLICY, 30)).toMatchObject({ days: 30, entitlement_hours: 225, reason: "allowance" });
    expect(defaultLeavePeriod(2027, [], STANDARD_LEAVE_POLICY, 30)).toMatchObject({ entitlement_hours: null, reason: "no_pattern" });
  });
});

describe("England and Wales bank holidays from GOV.UK", () => {
  it("is the official list, with substitute days, and parses as the import expects", () => {
    expect(official).toMatchObject({ source: "https://www.gov.uk/bank-holidays.json", division: "england-and-wales", retrieved: "2026-12-26" });
    const sub = official.events.filter((e) => e.substitute).map((e) => `${e.date} ${e.title}`);
    expect(sub).toEqual(["2026-12-28 Boxing Day", "2027-12-27 Christmas Day", "2027-12-28 Boxing Day", "2028-01-03 New Year's Day"]);
    expect(official.events.filter((e) => e.date.startsWith("2027"))).toHaveLength(8);
    const parsed = parseBankHolidays({ "england-and-wales": { events: official.events.map((e) => ({ date: e.date, title: e.title })) } }, "england-and-wales", "2026-12-26");
    expect("events" in parsed && parsed.events.length).toBe(32);
  });
  const period = { id: "p", starts_on: "2027-01-01", ends_on: "2027-12-31", entitlement_hours: 187.5 };
  const check = (from: string, to: string, extra = {}) => leaveRequestCheck({ from, to, periods: [period], requests: [], patterns: full75, closed: closed(from, to), ...extra });
  it("never takes a bank holiday or its substitute day out of the allowance", () => {
    expect(check("2027-03-25", "2027-03-30")).toMatchObject({ problem: null, hours: 15, dayCount: 2, closed: [{ date: "2027-03-26", name: "Good Friday" }, { date: "2027-03-29", name: "Easter Monday" }] });
    const xmas = check("2027-12-24", "2027-12-31");
    expect(xmas.days.map((d) => d.date)).toEqual(["2027-12-24", "2027-12-29", "2027-12-30", "2027-12-31"]);
    expect(xmas.closed.map((d) => d.date)).toEqual(["2027-12-27", "2027-12-28"]);
    expect(check("2027-05-03", "2027-05-03").problem).toBe("no_hours");
    // The whole of 2027 costs 253 working days: 261 weekdays less 8 bank holidays, none counted twice.
    expect(leaveRequestCheck({ from: "2027-01-01", to: "2027-12-31", periods: [{ ...period, entitlement_hours: 5000 }], requests: [], patterns: full75, closed: closed("2027-01-01", "2027-12-31") }).dayCount).toBe(253);
  });
  it("counts a bank holiday inside a company shutdown once", () => {
    const both = closedDays([...closures, { name: "Christmas Shutdown", starts_on: "2027-12-24", ends_on: "2027-12-31" }], "2027-12-20", "2027-12-31");
    expect(both.get("2027-12-27")).toBe("Christmas Day, Christmas Shutdown");
    expect(leaveRequestCheck({ from: "2027-12-20", to: "2027-12-31", periods: [period], requests: [], patterns: full75, closed: both })).toMatchObject({ hours: 30, dayCount: 4 });
  });
  it("gives a part-time person nothing extra for a bank holiday on a day they don't work, and costs nothing on one they do", () => {
    // Good Friday 2027 is not one of this person's days; Easter Monday is.
    expect(leaveRequestCheck({ from: "2027-03-22", to: "2027-04-02", periods: [period], requests: [], patterns: threeDay, closed: closed("2027-03-22", "2027-04-02") })).toMatchObject({ hours: 40, dayCount: 5 });
  });
  it("refuses a half day on a bank holiday, a substitute day or a weekend", () => {
    expect(check("2027-03-26", "2027-03-26", { first: "am" }).problem).toBe("part_not_working");
    expect(check("2027-12-27", "2027-12-27", { first: "pm" }).problem).toBe("part_not_working");
    expect(check("2027-04-10", "2027-04-10", { first: "am" }).problem).toBe("part_not_working");
    expect(check("2027-04-10", "2027-04-13", { first: "pm" }).problem).toBe("part_not_working");
  });
  it("treats a year the import does not reach as unknown, never as having the same dates", () => {
    const settings = { holiday_region: "england-and-wales", holidays_from: "2026-01-01", holidays_to: "2029-12-26" };
    expect(holidayCover(settings, "2029-12-31")).toEqual({ state: "covered" });
    expect(holidayCover(settings, "2030-01-01")).toEqual({ state: "beyond", knownTo: "2029-12-31" });
    expect(holidayCover(null, "2027-01-01")).toEqual({ state: "not_imported" });
    expect(holidayCover({ holiday_region: null, holidays_from: null, holidays_to: null }, "2027-01-01")).toEqual({ state: "not_imported" });
    expect(closed("2030-01-01", "2030-12-31").size).toBe(0);
  });
});

describe("half-day requests", () => {
  const period = { id: "p", starts_on: "2027-01-01", ends_on: "2028-12-31", entitlement_hours: 187.5 };
  const req = (starts_on: string, ends_on: string, hours: number, status: string, day_hours?: unknown): LeaveRequest => ({ id: `${starts_on}${ends_on}${status}${hours}`, period_id: "p", starts_on, ends_on, hours, status, ...(day_hours === undefined ? {} : { day_hours }) });
  const check = (from: string, to: string, first: "full" | "am" | "pm", last: "full" | "am" | "pm", requests: LeaveRequest[] = []) => leaveRequestCheck({ from, to, first, last, periods: [period], requests, patterns: full75, closed: closed(from, to) });
  it("takes half the day's hours and half a day from the balance", () => {
    expect(check("2027-03-03", "2027-03-03", "am", "am")).toMatchObject({ problem: null, hours: 3.75, dayCount: 0.5, remainingAfter: 183.75 });
    expect(check("2027-03-04", "2027-03-08", "pm", "am")).toMatchObject({ problem: null, hours: 15, dayCount: 2 });
    expect(leaveBalance(period, [req("2027-03-03", "2027-03-03", 3.75, "approved"), req("2027-03-04", "2027-03-04", 3.75, "pending"), req("2027-03-05", "2027-03-05", 3.75, "cancelled"), req("2027-03-08", "2027-03-08", 3.75, "declined")])).toEqual({ entitlement: 187.5, booked: 3.75, pending: 3.75, remaining: 180 });
  });
  it("allows a morning and an afternoon on one date and refuses the same slot or a full day over it", () => {
    const am = req("2027-03-03", "2027-03-03", 3.75, "pending", [{ date: "2027-03-03", hours: 3.75, part: "am" }]);
    expect(check("2027-03-03", "2027-03-03", "pm", "pm", [am]).problem).toBeNull();
    expect(check("2027-03-03", "2027-03-03", "am", "am", [am]).problem).toBe("overlap");
    expect(check("2027-03-03", "2027-03-03", "full", "full", [am]).problem).toBe("overlap");
    expect(check("2027-03-02", "2027-03-03", "full", "am", [am]).problem).toBe("overlap");
    expect(check("2027-03-03", "2027-03-04", "pm", "full", [am]).problem).toBeNull();
    for (const status of ["declined", "withdrawn", "cancelled"]) expect(check("2027-03-03", "2027-03-03", "am", "am", [{ ...am, status }]).problem).toBeNull();
  });
  it("treats a request saved before half days existed as full days", () => {
    const old = req("2027-03-01", "2027-03-02", 15, "approved", [{ date: "2027-03-01", hours: 7.5 }, { date: "2027-03-02", hours: 7.5 }]);
    expect(requestEnds(old)).toEqual({ first: "full", last: "full" });
    expect(requestEnds(req("2027-03-01", "2027-03-02", 15, "approved"))).toEqual({ first: "full", last: "full" });
    expect(requestPartsText(old)).toBe("Full Days");
    expect(check("2027-03-02", "2027-03-02", "pm", "pm", [old]).problem).toBe("overlap");
    expect(requestPartsText(req("2027-03-04", "2027-03-08", 15, "approved", [{ date: "2027-03-04", hours: 3.75, part: "pm" }, { date: "2027-03-05", hours: 7.5, part: "full" }, { date: "2027-03-08", hours: 3.75, part: "am" }]))).toBe("Afternoon (PM) First, Morning (AM) Last");
    expect(requestParts({ starts_on: "2027-03-04", ends_on: "2027-03-08", first: "pm", last: "am" }).map((d) => d.part)).toEqual(["pm", "full", "full", "full", "am"]);
  });
  it("counts 29 February and stops at the end of the leave period", () => {
    expect(check("2028-02-28", "2028-03-01", "full", "full")).toMatchObject({ problem: null, hours: 22.5, dayCount: 3 });
    expect(leaveRequestCheck({ from: "2027-12-31", to: "2028-01-04", periods: [{ ...period, ends_on: "2027-12-31" }], requests: [], patterns: full75 }).problem).toBe("outside_period");
  });
});

describe("half days in the plan", () => {
  const blocks = [{ employee_id: "a", day: "2027-03-04", part: "pm", hours: 3.75 }, { employee_id: "a", day: "2027-03-05", part: "full", hours: null }, { employee_id: "b", day: "2027-03-04" }, { employee_id: "c", day: "2027-03-04", part: "am", hours: "3.75" }, { employee_id: "c", day: "2027-03-04", part: "pm", hours: 3.75 }, { employee_id: "d", day: "2027-03-04", part: "am", hours: null }];
  const av = availability(closures, blocks, "2027-03-01", "2027-03-31");
  it("leaves the other half of a half day available and blocks whole days", () => {
    expect(dayBlock(av, "a", "2027-03-04")).toBeNull();
    expect(dayPart(av, "a", "2027-03-04")).toEqual({ part: "pm", hours: 3.75 });
    expect(availableHours(full75, av, "a", "2027-03-04")).toBe(3.75);
    expect(dayBlock(av, "a", "2027-03-05")).toEqual({ kind: "away" });
    expect(availableHours(full75, av, "a", "2027-03-05")).toBe(0);
  });
  it("reads a row with no part (before half days existed), two halves, or a half with no hours as a whole day away", () => {
    for (const who of ["b", "c", "d"]) { expect(dayBlock(av, who, "2027-03-04")).toEqual({ kind: "away" }); expect(dayPart(av, who, "2027-03-04")).toBeNull(); }
  });
  it("shows a closure day as closed whatever leave sits on it", () => {
    const x = availability(closures, [{ employee_id: "a", day: "2027-03-26", part: "am", hours: 3.75 }], "2027-03-01", "2027-03-31");
    expect(dayBlock(x, "a", "2027-03-26")).toEqual({ kind: "closed", name: "Good Friday" });
    expect(dayPart(x, "a", "2027-03-26")).toBeNull();
  });
  it("plans against the hours left: a gap, a full half day, and an overrun", () => {
    const half = dayPart(av, "a", "2027-03-04");
    expect(planDay(7.5, null, [], half)).toMatchObject({ available: 3.75, free: 3.75, over: 0, clash: false, part: half });
    expect(planDay(7.5, null, [3.75], half)).toMatchObject({ free: 0, over: 0 });
    expect(planDay(7.5, null, [7.5], half)).toMatchObject({ free: 0, over: 3.75, clash: false });
    expect(planDay(7.5, { kind: "away" }, [2], half)).toMatchObject({ available: 0, clash: true, part: null });
    expect(planDay(7.5, null, [7.5])).toMatchObject({ available: 7.5, over: 0, part: null });
  });
  it("takes a half day out of the timesheet week's working hours", () => {
    expect(weekAvailable(full75, av, "a", "2027-03-01")).toMatchObject({ days: [7.5, 7.5, 7.5, 3.75, 0, 0, 0], total: 26.25, blockedHours: 11.25 });
  });
  it("shows which half is taken in the leave calendar, and a morning plus an afternoon as the day", () => {
    const cal = parseAbsenceCalendar({ scope: "all", me: "a", people: [{ id: "a", full_name: "A" }, { id: "b", full_name: "B" }, { id: "c", full_name: "C" }], days: [
      { employee_id: "a", day: "2027-03-04", kind: "leave", part: "pm" }, { employee_id: "a", day: "2027-03-04", kind: "pending", part: "am" },
      { employee_id: "b", day: "2027-03-04", kind: "unavailable", part: "am" }, { employee_id: "b", day: "2027-03-04", kind: "unavailable", part: "pm" },
      { employee_id: "c", day: "2027-03-04", kind: "leave" }] });
    expect(cellLabel(absenceCell(cal, "a", "2027-03-04", new Map()))).toBe("Holiday (Afternoon)");
    expect(cellLabel(absenceCell(cal, "b", "2027-03-04", new Map()))).toBe("Unavailable");
    expect(cellLabel(absenceCell(cal, "c", "2027-03-04", new Map()))).toBe("Holiday");
  });
});
