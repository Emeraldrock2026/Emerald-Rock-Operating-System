import { describe, expect, it } from "vitest";
import type { WorkingPattern } from "./capacity";
import { availability, availableHours, closedDays, dayBlock, holidayDigest, holidayPreview, parseBankHolidays, shutdownProblem } from "./calendar";

const mf8: WorkingPattern[] = [{ effectiveFrom: "2000-01-01", hours: [8, 8, 8, 8, 8, 0, 0] }];
const closures = [
  { name: "Christmas Day", starts_on: "2026-12-25", ends_on: "2026-12-25" },
  { name: "Christmas shutdown", starts_on: "2026-12-24", ends_on: "2027-01-01" },
  { name: "New Year's Day", starts_on: "2027-01-01", ends_on: "2027-01-01" },
];

describe("closure days", () => {
  it("counts each day once however many closures cover it", () => {
    const days = closedDays(closures, "2026-12-21", "2027-01-03");
    expect(days.size).toBe(9);
    expect(days.get("2026-12-25")).toBe("Christmas Day, Christmas shutdown");
    expect(days.has("2026-12-23")).toBe(false);
  });
  it("only returns days inside the range asked for", () => {
    expect([...closedDays(closures, "2026-12-31", "2026-12-31").keys()]).toEqual(["2026-12-31"]);
  });
});

describe("available hours", () => {
  const av = availability(closures, [{ employee_id: "a", day: "2026-12-22" }], "2026-12-21", "2026-12-27");
  it("uses the working pattern on an open day", () => {
    expect(availableHours(mf8, av, "a", "2026-12-21")).toBe(8);
    expect(dayBlock(av, "a", "2026-12-21")).toBeNull();
  });
  it("is zero on a closure day for everyone", () => {
    expect(availableHours(mf8, av, "a", "2026-12-25")).toBe(0);
    expect(availableHours(mf8, av, "b", "2026-12-24")).toBe(0);
    expect(dayBlock(av, "b", "2026-12-25")).toEqual({ kind: "closed", name: "Christmas Day, Christmas shutdown" });
  });
  it("is zero only for the person who is away", () => {
    expect(availableHours(mf8, av, "a", "2026-12-22")).toBe(0);
    expect(dayBlock(av, "a", "2026-12-22")).toEqual({ kind: "away" });
    expect(availableHours(mf8, av, "b", "2026-12-22")).toBe(8);
  });
  it("a closure on a weekend takes nothing off", () => {
    expect(availableHours(mf8, av, "a", "2026-12-26")).toBe(0);
  });
});

describe("official bank holiday list", () => {
  const payload = { "england-and-wales": { division: "england-and-wales", events: [
    { title: "Christmas Day", date: "2026-12-25", notes: "", bunting: true },
    { title: "Old", date: "2019-01-01" }, { title: "Christmas Day", date: "2026-12-25" }, { title: "New Year's Day", date: "2027-01-01" }] } };
  it("reads, sorts and de-duplicates one region", () => {
    const r = parseBankHolidays(payload, "england-and-wales", "2026-12-19");
    expect("events" in r && r.events.map((e) => e.date)).toEqual(["2019-01-01", "2026-12-25", "2027-01-01"]);
  });
  it("refuses a missing region, a bad entry and a list that has run out", () => {
    expect(parseBankHolidays(payload, "scotland", "2026-12-19")).toHaveProperty("problem");
    expect(parseBankHolidays({ scotland: { events: [{ title: "x", date: "2026-02-30" }] } }, "scotland", "2026-12-19")).toHaveProperty("problem");
    expect(parseBankHolidays({ scotland: { events: [{ title: "", date: "2027-01-01" }] } }, "scotland", "2026-12-19")).toHaveProperty("problem");
    expect(parseBankHolidays(payload, "england-and-wales", "2027-06-01")).toHaveProperty("problem");
    expect(parseBankHolidays("<html>", "scotland", "2026-12-19")).toHaveProperty("problem");
  });
  it("previews additions from this year, removals only in the future and renames", () => {
    const events = [{ date: "2019-01-01", title: "Old" }, { date: "2026-12-25", title: "Christmas Day" }, { date: "2027-01-01", title: "New Year's Day" }];
    const existing = [{ starts_on: "2026-12-25", name: "Xmas" }, { starts_on: "2026-08-03", name: "Summer (Scotland)" }, { starts_on: "2027-01-04", name: "2nd January (substitute)" }];
    const p = holidayPreview(existing, events, "2026-12-19");
    expect(p.add).toEqual([{ date: "2027-01-01", title: "New Year's Day" }]);
    expect(p.rename).toEqual([{ date: "2026-12-25", title: "Christmas Day" }]);
    expect(p.remove).toEqual([{ date: "2027-01-04", title: "2nd January (substitute)" }]);
    expect(p.coveredTo).toBe("2027-01-01");
  });
  it("gives the same fingerprint only for the same list", () => {
    const a = [{ date: "2027-01-01", title: "New Year's Day" }];
    expect(holidayDigest("scotland", a)).toBe(holidayDigest("scotland", [...a]));
    expect(holidayDigest("scotland", a)).not.toBe(holidayDigest("england-and-wales", a));
  });
});

describe("shutdowns", () => {
  it("needs a name and a sensible range", () => {
    expect(shutdownProblem("Christmas", "2026-12-24", "2027-01-01")).toBeNull();
    expect(shutdownProblem(" ", "2026-12-24", "2027-01-01")).not.toBeNull();
    expect(shutdownProblem("x", "2027-01-01", "2026-12-24")).not.toBeNull();
    expect(shutdownProblem("x", "2026-01-01", "2026-06-01")).not.toBeNull();
  });
});
