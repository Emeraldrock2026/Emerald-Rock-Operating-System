import { describe, expect, it } from "vitest";
import { availability } from "./calendar";
import { dayLabelGB, firstName, longDateGB, myDay, offDays, outstandingItems, planByDay, scheduleRange } from "./home";

// Saturday 19/12/2026; its week runs Monday 14/12 to Sunday 20/12.
const TODAY = "2026-12-19";

describe("Home greeting and date", () => {
  it("uses the first name from the person record and never guesses without one", () => {
    expect(firstName("Daniel  Thorpe")).toBe("Daniel");
    expect(firstName("  ")).toBeNull();
    expect(firstName(null)).toBeNull();
  });
  it("writes the date the UK way", () => {
    expect(longDateGB(TODAY)).toBe("Saturday 19 December 2026");
    expect(dayLabelGB("2026-12-21")).toBe("Mon 21/12");
  });
  it("reads the plan only from today to the Sunday of next week", () => {
    expect(scheduleRange(TODAY)).toEqual({ from: "2026-12-19", to: "2026-12-27" });
    expect(scheduleRange("2026-12-14")).toEqual({ from: "2026-12-14", to: "2026-12-27" });
  });
});

describe("My day", () => {
  const row = (allocation_date: string, project_id: string, hours: number) => ({ allocation_date, project_id, hours });
  it("shows today's projects and hours, adding the same project together", () => {
    const day = myDay([row(TODAY, "a", 3), row(TODAY, "b", 2.5), row(TODAY, "a", 1)], TODAY);
    expect(day.today).toEqual({ date: TODAY, total: 6.5, items: [{ project_id: "a", hours: 4 }, { project_id: "b", hours: 2.5 }] });
  });
  it("has no today entry when nothing is planned, and ignores zero-hour rows", () => {
    expect(myDay([row(TODAY, "a", 0)], TODAY)).toEqual({ today: null, next: null });
    expect(planByDay([])).toEqual([]);
  });
  it("shows the rest of this week first", () => {
    const day = myDay([row("2026-12-17", "a", 8), row("2026-12-18", "a", 8), row("2026-12-21", "b", 4)], "2026-12-16");
    expect(day.next?.label).toBe("Later this week");
    expect(day.next?.days.map((d) => d.date)).toEqual(["2026-12-17", "2026-12-18"]);
  });
  it("falls back to next week only when this week has nothing left, and never looks further", () => {
    const day = myDay([row("2026-12-22", "b", 4), row("2026-12-21", "a", 8), row("2026-12-28", "a", 8)], TODAY);
    expect(day.next?.label).toBe("Next week");
    expect(day.next?.days.map((d) => [d.date, d.total])).toEqual([["2026-12-21", 8], ["2026-12-22", 4]]);
  });
  it("never lists past days", () => {
    expect(myDay([row("2026-12-18", "a", 8)], TODAY).next).toBeNull();
  });
});

describe("Outstanding", () => {
  const sheet = (week_start: string, status: string, return_reason: string | null = null) => ({ week_start, status, return_reason });
  it("lists returned weeks, then drafts, oldest first, then approvals", () => {
    expect(outstandingItems([sheet("2026-12-14", "draft"), sheet("2026-12-07", "returned", " Add narrative "), sheet("2026-11-30", "draft")], 2)).toEqual([
      { kind: "returned", week: "2026-12-07", reason: "Add narrative" },
      { kind: "draft", week: "2026-11-30", reason: null },
      { kind: "draft", week: "2026-12-14", reason: null },
      { kind: "approvals", count: 2 },
    ]);
  });
  it("is empty when nothing is actionable", () => {
    expect(outstandingItems([], 0)).toEqual([]);
    expect(outstandingItems([sheet("2026-12-14", "submitted"), sheet("2026-12-07", "approved")], null)).toEqual([]);
  });
  it("never shows approvals to someone who cannot approve", () => {
    expect(outstandingItems([sheet("2026-12-14", "draft")], null)).toEqual([{ kind: "draft", week: "2026-12-14", reason: null }]);
  });
});

describe("days off in My Day", () => {
  const av = availability([{ name: "Christmas Day", starts_on: "2026-12-25", ends_on: "2026-12-25" }], [{ employee_id: "me", day: "2026-12-21" }, { employee_id: "someone-else", day: "2026-12-22" }], "2026-12-19", "2026-12-27");
  it("lists the person's own closure days and booked leave, with any work still planned on them", () => {
    const rows = [{ allocation_date: "2026-12-21", project_id: "p", hours: 4 }, { allocation_date: "2026-12-21", project_id: "q", hours: 2 }, { allocation_date: "2026-12-22", project_id: "p", hours: 8 }];
    expect(offDays(av, "me", rows, "2026-12-19", "2026-12-27")).toEqual([
      { date: "2026-12-21", reason: "Booked leave", planned: 6 },
      { date: "2026-12-25", reason: "Christmas Day", planned: 0 },
    ]);
  });
});

describe("approvals on My Day", () => {
  it("lists leave requests waiting after timesheets, and nothing for people who cannot approve", () => {
    expect(outstandingItems([], 1, 2)).toEqual([{ kind: "approvals", count: 1 }, { kind: "leave", count: 2 }]);
    expect(outstandingItems([], null, 0)).toEqual([]);
    expect(outstandingItems([], null, null)).toEqual([]);
  });
});
