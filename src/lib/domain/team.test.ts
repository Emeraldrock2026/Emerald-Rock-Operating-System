import { describe, expect, it } from "vitest";
import { teamWeek } from "./team";
import type { WorkingPattern } from "./capacity";

const DAYS = ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20"];
const full: WorkingPattern = { effectiveFrom: "2026-01-01", hours: [8, 8, 8, 8, 8, 0, 0] };
const partTime: WorkingPattern = { effectiveFrom: "2026-01-01", hours: [8, 8, 8, 0, 0, 0, 0] };
const p = (id: string, active = true) => ({ id, full_name: id, active });
const a = (employee_id: string, allocation_date: string, hours: number) => ({ employee_id, allocation_date, hours });

describe("My Team week", () => {
  it("flags a person planned above their own working hours on a day", () => {
    const w = teamWeek([p("Ann")], new Map([["Ann", [partTime]]]), [a("Ann", "2026-12-14", 6), a("Ann", "2026-12-14", 3), a("Ann", "2026-12-17", 2)], DAYS);
    expect(w.rows[0]).toMatchObject({ planned: 11, capacity: 24, overDays: 2, overHours: 3, state: "over" });
    expect(w.attention.map((r) => r.name)).toEqual(["Ann"]);
  });
  it("flags a person with working hours and nothing planned", () => {
    const w = teamWeek([p("Bob")], new Map([["Bob", [full]]]), [], DAYS);
    expect(w.rows[0]).toMatchObject({ planned: 0, capacity: 40, state: "none" });
  });
  it("treats a missing working pattern as unknown, never as 40 hours or as over", () => {
    const w = teamWeek([p("Cat"), p("Dee")], new Map([["Dee", [{ effectiveFrom: "2027-01-04", hours: full.hours }]]]), [a("Cat", "2026-12-14", 12)], DAYS);
    expect(w.rows.map((r) => [r.capacity, r.state, r.overDays])).toEqual([[null, "unknown", 0], [null, "unknown", 0]]);
    expect(w).toMatchObject({ planned: 12, capacity: 0, unknown: 2 });
  });
  it("does not flag people within their hours or not working this week", () => {
    const off: WorkingPattern = { effectiveFrom: "2026-01-01", hours: [0, 0, 0, 0, 0, 0, 0] };
    const w = teamWeek([p("Eve"), p("Fay")], new Map([["Eve", [full]], ["Fay", [off]]]), [a("Eve", "2026-12-14", 8)], DAYS);
    expect(w.rows.map((r) => r.state)).toEqual(["ok", "not_working"]);
    expect(w.attention).toEqual([]);
    expect(w).toMatchObject({ planned: 8, capacity: 40, unknown: 0 });
  });
  it("leaves out inactive people and orders attention: over, nothing planned, unknown", () => {
    const w = teamWeek([p("Zed"), p("Kim"), p("Lou"), p("Old", false)], new Map([["Kim", [full]], ["Lou", [full]]]),
      [a("Lou", "2026-12-15", 9), a("Old", "2026-12-15", 8)], DAYS);
    expect(w.rows).toHaveLength(3);
    expect(w.attention.map((r) => r.name)).toEqual(["Lou", "Kim", "Zed"]);
    expect(w.planned).toBe(9);
  });
});
