import { describe, expect, it } from "vitest";
import { absenceCell, absenceScopeText, absenceSpans, calendarMonday, checkSickness, leaveSummary, parseAbsenceCalendar, parseSickness, peopleAway, sicknessClash, sicknessEventText, sicknessProblemText, type SicknessRecord } from "./absence";

const today = "2026-12-21"; // a Monday
const rec = (id: string, starts_on: string, ends_on: string, status: "recorded" | "cancelled" = "recorded"): SicknessRecord => ({ id, starts_on, ends_on, status, version: 1, recorded_for_self: true, created_at: "" });

describe("leaveSummary", () => {
  const periods = [{ id: "p1", starts_on: "2026-01-01", ends_on: "2026-12-31", entitlement_hours: 200 }, { id: "p2", starts_on: "2027-01-01", ends_on: "2027-12-31", entitlement_hours: 210 }];
  const requests = [
    { id: "a", period_id: "p1", starts_on: "2026-08-03", ends_on: "2026-08-07", hours: 37.5, status: "approved" },
    { id: "b", period_id: "p1", starts_on: "2026-12-29", ends_on: "2026-12-30", hours: 15, status: "pending" },
    { id: "c", period_id: "p1", starts_on: "2026-09-01", ends_on: "2026-09-01", hours: 7.5, status: "declined" },
  ];
  it("gives entitlement, booked, pending and remaining for the period covering today", () => {
    const s = leaveSummary(periods, requests, today);
    expect(s.current?.balance).toEqual({ entitlement: 200, booked: 37.5, pending: 15, remaining: 147.5 });
    expect(s.next?.period.id).toBe("p2");
    expect(s.next?.balance.remaining).toBe(210);
  });
  it("assumes nothing when no period covers today", () => {
    expect(leaveSummary([], requests, today)).toEqual({ current: null, next: null });
    expect(leaveSummary(periods, requests, "2028-02-01").current).toBeNull();
  });
});

describe("checkSickness", () => {
  const base = { today, records: [rec("s1", "2026-12-14", "2026-12-16"), rec("s0", "2026-12-07", "2026-12-08", "cancelled")], requests: [{ starts_on: "2026-12-18", ends_on: "2026-12-18", status: "approved" }, { starts_on: "2026-12-10", ends_on: "2026-12-11", status: "pending" }, { starts_on: "2026-12-09", ends_on: "2026-12-09", status: "withdrawn" }] };
  const run = (from: string, to: string, except?: string) => checkSickness({ ...base, from, to, ...(except ? { except } : {}) });
  it("accepts a clear range, today, tomorrow and a cancelled record's dates", () => {
    expect(run("2026-12-21", "2026-12-21").problem).toBeNull();
    expect(run("2026-12-22", "2026-12-23").problem).toBeNull();
    expect(run("2026-12-07", "2026-12-09").problem).toBeNull();
  });
  it("refuses bad, future, far and old dates", () => {
    expect(run("2026-12-21", "2026-12-20").problem).toBe("bad_dates");
    expect(run("", "2026-12-20").problem).toBe("bad_dates");
    expect(run("2026-12-23", "2026-12-23").problem).toBe("future");
    expect(run("2026-12-21", "2027-01-22").problem).toBe("too_far");
    expect(run("2026-12-21", "2027-01-21").problem).toBeNull();
    expect(run("2025-12-19", "2025-12-19").problem).toBe("too_old");
  });
  it("refuses duplicates and overlaps, naming the record, but not the record being changed", () => {
    expect(run("2026-12-16", "2026-12-17")).toEqual({ problem: "overlap", clash: { starts_on: "2026-12-14", ends_on: "2026-12-16" } });
    expect(run("2026-12-14", "2026-12-17", "s1").problem).toBeNull();
  });
  it("refuses booked and pending holiday, and extending into it", () => {
    expect(run("2026-12-18", "2026-12-18").problem).toBe("leave_booked");
    expect(run("2026-12-14", "2026-12-18", "s1").problem).toBe("leave_booked");
    expect(run("2026-12-11", "2026-12-11")).toEqual({ problem: "leave_pending", clash: { starts_on: "2026-12-10", ends_on: "2026-12-11" } });
  });
  it("says what to do, differently for the person and an Owner/Admin", () => {
    expect(sicknessProblemText(run("2026-12-11", "2026-12-11"), true)).toBe("A holiday request for 10/12/2026 to 11/12/2026 is waiting for a decision. Withdraw it first, then record the sickness.");
    expect(sicknessProblemText(run("2026-12-11", "2026-12-11"), false)).toContain("Decline it, or ask the person to withdraw it");
    expect(sicknessProblemText(run("2026-12-18", "2026-12-18"), true)).toContain("Holiday is booked for 18/12/2026. An Owner/Admin must cancel that holiday first");
    expect(sicknessProblemText(run("2026-12-15", "2026-12-15"), true)).toContain("already recorded for 14/12/2026 to 16/12/2026");
    expect(sicknessProblemText({ problem: null, clash: null }, true)).toBe("");
  });
  it("finds recorded sickness that blocks a holiday request", () => {
    expect(sicknessClash(base.records, "2026-12-16", "2026-12-20")?.id).toBe("s1");
    expect(sicknessClash(base.records, "2026-12-07", "2026-12-08")).toBeNull();
    expect(sicknessClash(base.records, "", "")).toBeNull();
  });
});

describe("sickness records", () => {
  it("parses only well-formed rows and holds no reason", () => {
    const d = parseSickness({ records: [{ id: "a", starts_on: "2026-12-14", ends_on: "2026-12-15", status: "cancelled", version: 3, recorded_for_self: false, created_at: "x", reason: "flu" }, { id: "b", starts_on: "nope", ends_on: "2026-12-15" }], events: [{ id: "e", absence_id: "a", action: "changed", starts_on: "2026-12-14", ends_on: "2026-12-16", previous_starts_on: "2026-12-14", previous_ends_on: "2026-12-15", actor_name: "ZZ Sam", by_self: true }, { id: "f", action: "other", starts_on: "2026-12-14", ends_on: "2026-12-16" }] });
    expect(d.records).toEqual([{ id: "a", starts_on: "2026-12-14", ends_on: "2026-12-15", status: "cancelled", version: 3, recorded_for_self: false, created_at: "x" }]);
    expect(d.events).toHaveLength(1);
    expect(sicknessEventText(d.events[0]!)).toBe("ZZ Sam changed the dates from 14/12/2026 to 15/12/2026 to 14/12/2026 to 16/12/2026.");
    expect(parseSickness(null)).toEqual({ records: [], events: [] });
  });
  it("words recorded and cancelled events", () => {
    const e = { id: "e", absence_id: "a", starts_on: "2026-12-14", ends_on: "2026-12-14", previous_starts_on: null, previous_ends_on: null, actor_name: "ZZ Owner", created_at: "" };
    expect(sicknessEventText({ ...e, action: "recorded", by_self: false })).toBe("ZZ Owner recorded sickness for 14/12/2026 on the person's behalf.");
    expect(sicknessEventText({ ...e, action: "cancelled", by_self: true })).toBe("ZZ Owner cancelled the record for 14/12/2026.");
  });
});

describe("team calendar", () => {
  const week = ["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27"];
  const closed = new Map([["2026-12-25", "Christmas Day"]]);
  const cal = parseAbsenceCalendar({ scope: "reports", me: "m", people: [{ id: "b", full_name: "beth" }, { id: "m", full_name: "Zed Manager" }, { id: "a", full_name: "Alan" }, { full_name: "no id" }],
    days: [{ employee_id: "a", day: "2026-12-21", kind: "unavailable" }, { employee_id: "a", day: "2026-12-22", kind: "unavailable" }, { employee_id: "a", day: "2026-12-24", kind: "unavailable" }, { employee_id: "a", day: "2026-12-25", kind: "unavailable" },
      { employee_id: "m", day: "2026-12-23", kind: "pending" }, { employee_id: "m", day: "2026-12-23", kind: "sickness" }, { employee_id: "m", day: "2026-12-22", kind: "pending" }, { employee_id: "b", day: "2026-12-21", kind: "diagnosis" }, { employee_id: "b", day: "bad", kind: "leave" }] });
  it("puts the viewer first, then names in order, and drops malformed rows", () => {
    expect(cal.people.map((p) => p.id)).toEqual(["m", "a", "b"]);
    expect(cal.scope).toBe("reports");
    expect(cal.days.size).toBe(6);
    expect(parseAbsenceCalendar({ scope: "everything" }).scope).toBe("none");
  });
  it("shows a closure as closed for everyone, never also as leave, and lets an absence win over a waiting request", () => {
    expect(absenceCell(cal, "a", "2026-12-25", closed)).toEqual({ kind: "closed", name: "Christmas Day" });
    expect(absenceCell(cal, "b", "2026-12-25", closed)).toEqual({ kind: "closed", name: "Christmas Day" });
    expect(absenceCell(cal, "m", "2026-12-23", closed)).toEqual({ kind: "sickness", part: "full" });
    expect(absenceCell(cal, "b", "2026-12-21", closed)).toBeNull();
  });
  it("joins consecutive days for the phone list", () => {
    expect(absenceSpans(cal, "a", week, closed)).toEqual([
      { from: "2026-12-21", to: "2026-12-22", label: "Unavailable", kind: "unavailable" },
      { from: "2026-12-24", to: "2026-12-24", label: "Unavailable", kind: "unavailable" },
      { from: "2026-12-25", to: "2026-12-25", label: "Closed: Christmas Day", kind: "closed" },
    ]);
  });
  it("counts people actually off, not waiting requests or closures", () => {
    expect(peopleAway(cal, week, closed)).toBe(2);
    expect(peopleAway(cal, ["2026-12-22"], closed)).toBe(1);
    expect(peopleAway(cal, ["2026-12-25"], closed)).toBe(0);
  });
  it("explains each scope and reads the week from the address", () => {
    expect(absenceScopeText("reports")).toContain("only as unavailable");
    expect(absenceScopeText("none")).toContain("isn't linked");
    expect(calendarMonday("2026-12-30", today)).toBe("2026-12-28");
    expect(calendarMonday("rubbish", today)).toBe("2026-12-21");
    expect(calendarMonday(undefined, "2026-12-24")).toBe("2026-12-21");
  });
});
