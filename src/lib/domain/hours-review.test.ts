import { describe, expect, it } from "vitest";
import type { WorkingPattern } from "./capacity";
import { hoursPosition, leaveStillToDeduct, unaccountedHours, unapprovedHours, weekAvailable, weekCapacity, worklogRange } from "./hours-review";
import { availability } from "./calendar";
import { weekTotals, type TimesheetLine } from "./timesheets";

describe("project hours against budget", () => {
  it("shows hours remaining while within budget", () => {
    expect(hoursPosition(100, 62.5)).toEqual({ state: "within", remaining: 37.5, overrun: 0 });
    expect(hoursPosition(10, 10)).toEqual({ state: "within", remaining: 0, overrun: 0 });
  });
  it("shows a signed remaining figure and the overrun once approved hours pass the budget", () => {
    expect(hoursPosition(10, 12)).toEqual({ state: "overrun", remaining: -2, overrun: 2 });
  });
  it("keeps a missing budget distinct from a budget of zero", () => {
    expect(hoursPosition(null, 12)).toEqual({ state: "not_set", remaining: null, overrun: 0 });
    expect(hoursPosition(0, 0)).toEqual({ state: "zero", remaining: 0, overrun: 0 });
    expect(hoursPosition(0, 1)).toEqual({ state: "overrun", remaining: -1, overrun: 1 });
  });
  it("totals unapproved hours separately", () => {
    expect(unapprovedHours({ draft_hours: 2, submitted_hours: 3, returned_hours: 1.5 })).toBe(6.5);
  });
  it("links to the approved worklog for the approved dates, capped at a year", () => {
    expect(worklogRange(null, null)).toBeNull();
    expect(worklogRange("2026-12-14", "2026-12-18")).toEqual({ from: "2026-12-14", to: "2026-12-18", truncated: false });
    expect(worklogRange("2024-01-01", "2026-12-18")).toEqual({ from: "2025-12-17", to: "2026-12-18", truncated: true });
  });
});

describe("individual capacity in Time", () => {
  const WEEK = "2026-12-14";
  const eight: WorkingPattern[] = [
    { effectiveFrom: "2000-01-01", hours: [7.5, 7.5, 7.5, 7.5, 7.5, 0, 0] },
    { effectiveFrom: "2026-11-09", hours: [8, 8, 8, 8, 8, 0, 0] },
  ];
  it("uses the person's current pattern: an 8 hour day gives a 40 hour week", () => {
    expect(weekCapacity(eight, WEEK)).toEqual({ days: [8, 8, 8, 8, 8, 0, 0], total: 40 });
  });
  it("keeps an earlier configured pattern for earlier weeks", () => {
    expect(weekCapacity(eight, "2026-11-02").total).toBe(37.5);
  });
  it("respects part-time patterns", () => {
    expect(weekCapacity([{ effectiveFrom: "2026-01-05", hours: [8, 8, 8, 0, 0, 0, 0] }], WEEK)).toEqual({ days: [8, 8, 8, 0, 0, 0, 0], total: 24 });
  });
  it("counts leave once: off capacity, never as worked or project time", () => {
    const line = (o: Partial<TimesheetLine>): TimesheetLine => ({
      id: null, work_date: WEEK, kind: "internal", project_id: null, internal_category: "leave", planned_hours: null,
      actual_hours: 8, from_plan: false, private_note: "", client_narrative: "", activity: "", ...o,
    });
    const t = weekTotals([
      line({}),
      line({ work_date: "2026-12-15", kind: "project_chargeable", project_id: "p1", internal_category: null, actual_hours: 8 }),
      line({ work_date: "2026-12-16", internal_category: "admin", actual_hours: 2 }),
    ], WEEK);
    expect(t).toMatchObject({ actual: 18, leave: 8, worked: 10, chargeable: 8, nonChargeable: 0, internal: 2 });
    expect(unaccountedHours(40, t.worked, t.leave)).toBe(22);
  });
});

describe("week working hours after closures and booked leave", () => {
  const eight = [{ effectiveFrom: "2026-01-05", hours: [8, 8, 8, 8, 8, 0, 0] as [number, number, number, number, number, number, number] }];
  const week = "2026-12-21";
  // Christmas Day and Boxing Day (a Saturday) closed; the person has booked leave on the Monday.
  const av = availability([{ name: "Christmas Day", starts_on: "2026-12-25", ends_on: "2026-12-25" }, { name: "Shutdown", starts_on: "2026-12-25", ends_on: "2026-12-26" }], [{ employee_id: "e1", day: "2026-12-21" }, { employee_id: "e2", day: "2026-12-22" }], week, "2026-12-27");
  const w = weekAvailable(eight, av, "e1", week);

  it("takes closure days and the person's own booked leave off once each", () => {
    expect(w.days).toEqual([0, 8, 8, 8, 0, 0, 0]);
    expect(w.total).toBe(24);
    expect(w.blockedHours).toBe(16);
    expect(w.blocked).toEqual(["Booked leave", null, null, null, "Christmas Day, Shutdown", "Christmas Day, Shutdown".replace("Christmas Day, ", ""), null]);
  });
  it("does not take off leave recorded on a day that is already blocked", () => {
    const lines = [
      { work_date: "2026-12-21", kind: "internal", internal_category: "leave", actual_hours: 8 },
      { work_date: "2026-12-22", kind: "internal", internal_category: "leave", actual_hours: 4 },
      { work_date: "2026-12-23", kind: "internal", internal_category: "admin", actual_hours: 2 },
    ];
    expect(leaveStillToDeduct(lines, week, w.blocked)).toBe(4);
    // 24 available, 2 worked, 4 leave on an open day: 18 left; hours recorded stay as they are.
    expect(unaccountedHours(w.total, 2, leaveStillToDeduct(lines, week, w.blocked))).toBe(18);
  });
  it("matches the plain pattern when nothing is blocked", () => {
    expect(weekAvailable(eight, availability([], [], week, "2026-12-27"), "e1", week).total).toBe(weekCapacity(eight, week).total);
  });
});
