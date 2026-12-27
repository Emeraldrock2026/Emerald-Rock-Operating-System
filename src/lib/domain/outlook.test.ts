import { describe, expect, it } from "vitest";
import { calendarViewUrl, isGraphUrl, laneMeetings, parseMeetings, ukWall } from "./outlook";

const WEEK = ["2027-03-22", "2027-03-23", "2027-03-24", "2027-03-25", "2027-03-26", "2027-03-27", "2027-03-28"];
const uk = (dateTime: string) => ({ dateTime, timeZone: "Europe/London" });
const ev = (id: string, start: string, end: string, more: Record<string, unknown> = {}) => ({ id, subject: `ZZ ${id}`, start: uk(start), end: uk(end), isAllDay: false, isCancelled: false, sensitivity: "normal", showAs: "busy", ...more });

describe("asking Microsoft Graph", () => {
  it("asks only for the basic fields of the person's own calendar, a day either side of the week", () => {
    const u = new URL(calendarViewUrl("2027-03-22"));
    expect(u.origin + u.pathname).toBe("https://graph.microsoft.com/v1.0/me/calendarView");
    expect(u.searchParams.get("startDateTime")).toBe("2027-03-21T00:00:00Z");
    expect(u.searchParams.get("endDateTime")).toBe("2027-03-30T00:00:00Z");
    expect(u.searchParams.get("$select")).toBe("id,subject,start,end,isAllDay,isCancelled,sensitivity,showAs");
    expect(u.searchParams.get("$select")).not.toMatch(/body|attendees|location|organizer/);
  });
  it("follows only Graph's own next-page links", () => {
    expect(isGraphUrl("https://graph.microsoft.com/v1.0/me/calendarView?$skip=100")).toBe(true);
    for (const bad of ["https://graph.microsoft.com.evil.test/v1.0/me/calendarView", "http://graph.microsoft.com/v1.0/me/calendarView", "https://user@graph.microsoft.com/v1.0/me/calendarView", "https://graph.microsoft.com/v1.0/users/x/calendarView", "nonsense", null])
      expect(isGraphUrl(bad)).toBe(false);
  });
});

describe("UK time", () => {
  it("reads London wall-clock answers as they are", () => { expect(ukWall(uk("2027-03-22T09:30:00.0000000"))).toEqual({ day: "2027-03-22", min: 570 }); });
  it("converts UTC answers either side of the spring clock change (28/03/2027)", () => {
    expect(ukWall({ dateTime: "2027-03-27T09:00:00.0000000", timeZone: "UTC" })).toEqual({ day: "2027-03-27", min: 540 });
    expect(ukWall({ dateTime: "2027-03-29T09:00:00.0000000", timeZone: "UTC" })).toEqual({ day: "2027-03-29", min: 600 });
  });
  it("converts UTC answers either side of the autumn clock change (31/10/2027)", () => {
    expect(ukWall({ dateTime: "2027-10-29T09:00:00.0000000", timeZone: "UTC" })).toEqual({ day: "2027-10-29", min: 600 });
    expect(ukWall({ dateTime: "2027-11-01T09:00:00.0000000", timeZone: "UTC" })).toEqual({ day: "2027-11-01", min: 540 });
  });
  it("moves a late UTC time onto the next UK day in summer", () => { expect(ukWall({ dateTime: "2027-07-01T23:30:00", timeZone: "UTC" })).toEqual({ day: "2027-07-02", min: 30 }); });
  it("refuses a zone it can't place rather than guessing", () => {
    expect(ukWall({ dateTime: "2027-03-22T09:30:00", timeZone: "Pacific Standard Time" })).toBeNull();
    expect(ukWall({ dateTime: "soon", timeZone: "UTC" })).toBeNull();
  });
});

describe("meetings for the week", () => {
  it("keeps ordinary meetings with their title and UK times", () => {
    const o = parseMeetings([ev("a", "2027-03-22T09:00:00", "2027-03-22T10:30:00")], WEEK);
    expect(o.timed).toEqual([{ id: "a", day: "2027-03-22", start: 540, end: 630, title: "ZZ a", busy: false, tentative: false }]);
  });
  it("shows private and confidential meetings as Busy, with no title kept", () => {
    const o = parseMeetings([ev("p", "2027-03-22T09:00:00", "2027-03-22T10:00:00", { sensitivity: "private", subject: "ZZ secret doctor" }), ev("c", "2027-03-22T11:00:00", "2027-03-22T12:00:00", { sensitivity: "confidential", subject: "ZZ secret deal" })], WEEK);
    expect(o.timed.map((m) => m.title)).toEqual(["Busy", "Busy"]);
    expect(JSON.stringify(o)).not.toMatch(/secret/);
  });
  it("drops cancelled meetings", () => { expect(parseMeetings([ev("x", "2027-03-22T09:00:00", "2027-03-22T10:00:00", { isCancelled: true })], WEEK).timed).toEqual([]); });
  it("keeps each occurrence of a recurring meeting (Graph sends them already expanded) and ignores exact repeats", () => {
    const o = parseMeetings([ev("r1", "2027-03-22T09:00:00", "2027-03-22T09:30:00", { subject: "ZZ stand-up" }), ev("r2", "2027-03-23T09:00:00", "2027-03-23T09:30:00", { subject: "ZZ stand-up" }), ev("r2", "2027-03-23T09:00:00", "2027-03-23T09:30:00")], WEEK);
    expect(o.timed.map((m) => m.day)).toEqual(["2027-03-22", "2027-03-23"]);
  });
  it("lists all-day events apart, on each day they cover, and never on the day after", () => {
    const o = parseMeetings([ev("d", "2027-03-23T00:00:00", "2027-03-25T00:00:00", { isAllDay: true, subject: "ZZ conference" })], WEEK);
    expect(o.allDay.map((a) => a.day)).toEqual(["2027-03-23", "2027-03-24"]);
    expect(o.timed).toEqual([]);
  });
  it("splits a meeting that runs over midnight", () => {
    const o = parseMeetings([ev("n", "2027-03-22T22:00:00", "2027-03-23T02:00:00")], WEEK);
    expect(o.timed.map((m) => [m.day, m.start, m.end])).toEqual([["2027-03-22", 1320, 1440], ["2027-03-23", 0, 120]]);
  });
  it("leaves out days outside the week", () => { expect(parseMeetings([ev("o", "2027-03-29T09:00:00", "2027-03-29T10:00:00")], WEEK).timed).toEqual([]); });
  it("shows the right UK time on the day the clocks go forward when Graph answers in UTC", () => {
    const o = parseMeetings([{ ...ev("s", "", ""), start: { dateTime: "2027-03-28T09:00:00", timeZone: "UTC" }, end: { dateTime: "2027-03-28T10:00:00", timeZone: "UTC" } }], WEEK);
    expect(o.timed[0]).toMatchObject({ day: "2027-03-28", start: 600, end: 660 });
  });
  it("counts what it can't read instead of guessing", () => {
    const o = parseMeetings([{ id: "bad" }, ev("z", "2027-03-22T11:00:00", "2027-03-22T10:00:00"), null], WEEK);
    expect(o).toEqual({ timed: [], allDay: [], skipped: 3 });
  });
  it("gives an untitled meeting a neutral label and marks tentative ones", () => {
    const o = parseMeetings([ev("t", "2027-03-22T09:00:00", "2027-03-22T10:00:00", { subject: "", showAs: "tentative" })], WEEK);
    expect(o.timed[0]).toMatchObject({ title: "(No title)", tentative: true });
  });
});

describe("overlapping meetings", () => {
  it("places overlapping meetings side by side and lets later ones use the full width again", () => {
    const o = parseMeetings([ev("a", "2027-03-22T09:00:00", "2027-03-22T10:00:00"), ev("b", "2027-03-22T09:30:00", "2027-03-22T10:30:00"), ev("c", "2027-03-22T10:00:00", "2027-03-22T11:00:00"), ev("d", "2027-03-22T14:00:00", "2027-03-22T15:00:00")], WEEK);
    const l = laneMeetings(o.timed).map((x) => [x.m.id, x.lane, x.lanes]);
    expect(l).toEqual([["a", 0, 2], ["b", 1, 2], ["c", 0, 2], ["d", 0, 1]]);
  });
});
