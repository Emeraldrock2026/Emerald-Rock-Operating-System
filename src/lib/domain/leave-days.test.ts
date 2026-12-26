import { describe, expect, it } from "vitest";
import type { WorkingPattern } from "./capacity";
import { defaultLeavePeriod, fullDayHours, hoursAsDays, isFullTime, LEAVE_DEFAULT, leaveParts, nextOpenLeaveYear, partsClash } from "./leave-days";
import { leaveDays } from "./my-space";

const full8: WorkingPattern[] = [{ effectiveFrom: "2020-01-01", hours: [8, 8, 8, 8, 8, 0, 0] }];
const full75: WorkingPattern[] = [{ effectiveFrom: "2020-01-01", hours: [7.5, 7.5, 7.5, 7.5, 7.5, 0, 0] }];
const threeDay: WorkingPattern[] = [{ effectiveFrom: "2020-01-01", hours: [8, 8, 8, 0, 0, 0, 0] }];

describe("default annual leave", () => {
  it("is 25 days for a full-time full year, 1 January to 31 December", () => {
    expect(LEAVE_DEFAULT).toEqual({ days: 25, startsMonthDay: "01-01", endsMonthDay: "12-31" });
    expect(defaultLeavePeriod(2027, full8)).toEqual({ starts_on: "2027-01-01", ends_on: "2027-12-31", days: 25, dayHours: 8, entitlement_hours: 200, reason: "ok" });
    expect(defaultLeavePeriod(2027, full75).entitlement_hours).toBe(187.5);
  });
  it("suggests no hours for a part-time pattern or with no working hours set, rather than assuming them", () => {
    expect(isFullTime(threeDay, "2027-01-01")).toBe(false);
    expect(defaultLeavePeriod(2027, threeDay)).toMatchObject({ entitlement_hours: null, reason: "not_full_time", dayHours: 8 });
    expect(defaultLeavePeriod(2027, [])).toMatchObject({ entitlement_hours: null, reason: "no_pattern", dayHours: null });
    expect(fullDayHours([], "2027-01-01")).toBeNull();
  });
  it("never suggests a year that an existing leave period already touches", () => {
    expect(nextOpenLeaveYear(2027, [])).toBe(2027);
    expect(nextOpenLeaveYear(2027, [{ starts_on: "2026-04-01", ends_on: "2027-03-31" }])).toBe(2028);
    expect(nextOpenLeaveYear(2027, [{ starts_on: "2027-01-01", ends_on: "2027-12-31" }, { starts_on: "2028-01-01", ends_on: "2028-12-31" }])).toBe(2029);
  });
  it("shows hours as days at the person's full working day", () => {
    expect(hoursAsDays(200, 8)).toBe(25);
    expect(hoursAsDays(4, 8)).toBe(0.5);
    expect(hoursAsDays(11.25, 7.5)).toBe(1.5);
    expect(hoursAsDays(8, null)).toBeNull();
  });
});

describe("full days and half days", () => {
  // Monday 4 January 2027 to Friday 8 January 2027.
  const days = (from: string, to: string, closed = new Map<string, string>()) => leaveDays(full8, from, to, closed).days;
  it("takes 1 day for a full day and 0.5 for a morning or an afternoon", () => {
    expect(leaveParts(days("2027-01-04", "2027-01-04"), "2027-01-04", "2027-01-04", "full", "full")).toMatchObject({ problem: null, hours: 8, dayCount: 1 });
    expect(leaveParts(days("2027-01-04", "2027-01-04"), "2027-01-04", "2027-01-04", "am", "am")).toMatchObject({ problem: null, hours: 4, dayCount: 0.5, days: [{ date: "2027-01-04", part: "am", hours: 4, days: 0.5 }] });
    expect(leaveParts(days("2027-01-04", "2027-01-04"), "2027-01-04", "2027-01-04", "pm", "pm")).toMatchObject({ hours: 4, dayCount: 0.5 });
    expect(leaveParts(leaveDays(full75, "2027-01-04", "2027-01-04").days, "2027-01-04", "2027-01-04", "pm", "pm").hours).toBe(3.75);
  });
  it("lets a range start with an afternoon and end with a morning, with full days between", () => {
    const r = leaveParts(days("2027-01-04", "2027-01-08"), "2027-01-04", "2027-01-08", "pm", "am");
    expect(r).toMatchObject({ problem: null, hours: 32, dayCount: 4 });
    expect(r.days.map((d) => d.days)).toEqual([0.5, 1, 1, 1, 0.5]);
    expect(leaveParts(days("2027-01-04", "2027-01-05"), "2027-01-04", "2027-01-05", "full", "am")).toMatchObject({ hours: 12, dayCount: 1.5 });
  });
  it("refuses a range that starts with a morning only or ends with an afternoon only", () => {
    expect(leaveParts(days("2027-01-04", "2027-01-05"), "2027-01-04", "2027-01-05", "am", "full").problem).toBe("first_part");
    expect(leaveParts(days("2027-01-04", "2027-01-05"), "2027-01-04", "2027-01-05", "full", "pm").problem).toBe("last_part");
  });
  it("leaves weekends and closure days out, and refuses a half day on one", () => {
    // Friday 8 to Monday 11 January: the weekend costs nothing.
    expect(leaveParts(days("2027-01-08", "2027-01-11"), "2027-01-08", "2027-01-11", "pm", "am")).toMatchObject({ hours: 8, dayCount: 1 });
    const closed = new Map([["2027-01-04", "Company shutdown"]]);
    expect(leaveParts(days("2027-01-04", "2027-01-05", closed), "2027-01-04", "2027-01-05", "full", "full")).toMatchObject({ hours: 8, dayCount: 1 });
    expect(leaveParts(days("2027-01-04", "2027-01-05", closed), "2027-01-04", "2027-01-05", "pm", "full").problem).toBe("part_not_working");
    expect(leaveParts(days("2027-01-09", "2027-01-09"), "2027-01-09", "2027-01-09", "am", "am").problem).toBe("part_not_working");
    expect(leaveParts(days("2027-01-09", "2027-01-10"), "2027-01-09", "2027-01-10", "full", "full").problem).toBe("no_hours");
  });
  it("lets a morning and an afternoon share a day, and nothing else", () => {
    const am = [{ date: "2027-01-04", part: "am" as const }], pm = [{ date: "2027-01-04", part: "pm" as const }], full = [{ date: "2027-01-04", part: "full" as const }];
    expect(partsClash(am, pm)).toBe(false);
    expect(partsClash(am, am)).toBe(true);
    expect(partsClash(am, full)).toBe(true);
    expect(partsClash(full, pm)).toBe(true);
    expect(partsClash(am, [{ date: "2027-01-05", part: "am" }])).toBe(false);
  });
});
