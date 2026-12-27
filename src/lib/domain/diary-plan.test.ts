import { describe, expect, it } from "vitest";
import {
  adjustHours, blockProblem, carryForward, endOptions, finishOf, hoursFromRow, hoursLabel, hoursProblem, hoursToRow, lunchLabel, lunchLengths, lunchStarts,
  parseBlocks, parseTeamDays, shiftBlock, signInTime, slotRange, slotState, SLOTS, START_OPTIONS, suggestedHours, teamKey, timeLabel, type DayHours, type WorkingHours,
} from "./diary-plan";

const h = (start: number, lunchStart: number, lunchMinutes: number): WorkingHours => ({ working: true, start, lunchStart, lunchMinutes });

describe("the day grid", () => {
  it("has 22 half-hour slots from 07:00 to 17:30", () => {
    expect(SLOTS).toHaveLength(22);
    expect(timeLabel(SLOTS[0]!)).toBe("07:00");
    expect(timeLabel(SLOTS[21]!)).toBe("17:30");
  });
  it("offers starts from 07:00 to 09:00 inclusive in half-hour steps", () => {
    expect(START_OPTIONS.map(timeLabel)).toEqual(["07:00", "07:30", "08:00", "08:30", "09:00"]);
  });
});

describe("flexible working hours", () => {
  it("derives the finish from 8 working hours plus lunch", () => {
    expect(timeLabel(finishOf(h(480, 720, 60)))).toBe("17:00");
    expect(timeLabel(finishOf(h(420, 720, 60)))).toBe("16:00");
    expect(timeLabel(finishOf(h(540, 750, 60)))).toBe("18:00");
    expect(hoursLabel(h(450, 720, 90))).toBe("07:30–17:00");
    expect(lunchLabel(h(450, 720, 90))).toBe("Lunch 12:00–13:30");
  });
  it("accepts every allowed start with an hour's lunch", () => {
    for (const s of START_OPTIONS) expect(hoursProblem(h(s, s + 240, 60))).toBeNull();
  });
  it("refuses starts outside 07:00–09:00 or off the half hour", () => {
    expect(hoursProblem(h(390, 720, 60))).toMatch(/07:00 and 09:00/);
    expect(hoursProblem(h(570, 780, 60))).toMatch(/07:00 and 09:00/);
    expect(hoursProblem(h(495, 720, 60))).toMatch(/07:00 and 09:00/);
  });
  it("refuses a lunch under an hour", () => { expect(hoursProblem(h(480, 720, 30))).toMatch(/at least an hour/); });
  it("refuses a finish after 18:00", () => { expect(hoursProblem(h(540, 750, 90))).toMatch(/18:30.*18:00/); });
  it("keeps lunch inside the day", () => {
    expect(hoursProblem(h(480, 480, 60))).toMatch(/inside/);
    expect(hoursProblem(h(480, 960, 60))).toMatch(/inside/);
    expect(hoursProblem(h(480, 510, 60))).toBeNull();
    expect(hoursProblem(h(480, 930, 60))).toBeNull();
  });
  it("offers only lunch lengths and starts that stay valid", () => {
    expect(lunchLengths(540)).toEqual([60]);
    expect(lunchLengths(420)).toEqual([60, 90, 120, 150, 180]);
    for (const s of START_OPTIONS) for (const l of lunchLengths(s)) for (const ls of lunchStarts(s)) expect(hoursProblem(h(s, ls, l))).toBeNull();
  });
  it("nudges lunch when the start changes so the result is always valid", () => {
    const moved = adjustHours(h(420, 450, 180), { start: 540 });
    expect(moved).toEqual(h(540, 570, 60));
    expect(hoursProblem(moved)).toBeNull();
  });
  it("a non-working day has no times and no problem", () => {
    expect(hoursProblem({ working: false })).toBeNull();
    expect(hoursToRow({ working: false })).toEqual({ working: false, start_min: null, lunch_start_min: null, lunch_minutes: null });
    expect(hoursLabel({ working: false })).toBe("Not working");
  });
  it("the suggestion in the form is itself valid", () => { expect(hoursProblem(suggestedHours())).toBeNull(); });
  it("reads saved rows and drops ones that break the rules", () => {
    expect(hoursFromRow({ day: "2027-03-01", working: true, start_min: 480, lunch_start_min: 720, lunch_minutes: 60 })?.hours).toEqual(h(480, 720, 60));
    expect(hoursFromRow({ day: "2027-03-01", working: false })?.hours).toEqual({ working: false });
    expect(hoursFromRow({ day: "2027-03-01", working: true, start_min: 300, lunch_start_min: 720, lunch_minutes: 60 })).toBeNull();
    expect(hoursFromRow({ day: "2027-03-01", working: true })).toBeNull();
  });
});

describe("slots", () => {
  const hours = h(480, 720, 60);
  it("marks working time, lunch and time outside the day", () => {
    expect(slotState(hours, "2027-03-01", 450)).toBe("off");
    expect(slotState(hours, "2027-03-01", 480)).toBe("work");
    expect(slotState(hours, "2027-03-01", 720)).toBe("lunch");
    expect(slotState(hours, "2027-03-01", 750)).toBe("lunch");
    expect(slotState(hours, "2027-03-01", 780)).toBe("work");
    expect(slotState(hours, "2027-03-01", 990)).toBe("work");
    expect(slotState(hours, "2027-03-01", 1020)).toBe("off");
  });
  it("never invents hours: an unsaved weekday is unset, an unsaved weekend is off", () => {
    expect(slotState(undefined, "2027-03-01", 600)).toBe("unset"); // Monday
    expect(slotState(undefined, "2027-03-06", 600)).toBe("off"); // Saturday
    expect(slotState(undefined, "2027-03-07", 600)).toBe("off"); // Sunday
    expect(slotState({ working: false }, "2027-03-01", 600)).toBe("off");
    expect(slotState(hours, "2027-03-06", 600)).toBe("work");
  });
});

describe("copying last week's hours", () => {
  const prev = new Map<string, DayHours>([["2027-02-22", h(480, 720, 60)], ["2027-02-23", h(420, 690, 60)], ["2027-02-27", { working: false }]]);
  const days = ["2027-03-01", "2027-03-02", "2027-03-03", "2027-03-04", "2027-03-05", "2027-03-06", "2027-03-07"];
  it("fills only days without hours and counts the ones left alone", () => {
    const r = carryForward(prev, days, (d) => d === "2027-03-02");
    expect(r.fill).toEqual([{ day: "2027-03-01", hours: h(480, 720, 60) }, { day: "2027-03-06", hours: { working: false } }]);
    expect(r.kept).toBe(1);
  });
  it("brings nothing when last week had none", () => { expect(carryForward(new Map(), days, () => false)).toEqual({ fill: [], kept: 0 }); });
});

describe("private time blocks", () => {
  const others = [{ start: 540, end: 630, title: "Report" }];
  it("spans a contiguous range whichever end was picked first", () => {
    expect(slotRange(600, 540)).toEqual({ start: 540, end: 630 });
    expect(slotRange(420, 420)).toEqual({ start: 420, end: 450 });
    expect(endOptions(1020)).toEqual([1050, 1080]);
  });
  it("needs a title and a place on the grid", () => {
    expect(blockProblem({ start: 660, end: 690, title: "  " }, [])).toMatch(/title/);
    expect(blockProblem({ start: 390, end: 450, title: "x" }, [])).toMatch(/07:00 and 18:00/);
    expect(blockProblem({ start: 1050, end: 1110, title: "x" }, [])).toMatch(/07:00 and 18:00/);
    expect(blockProblem({ start: 700, end: 730, title: "x" }, [])).toMatch(/half hour/);
    expect(blockProblem({ start: 660, end: 690, title: "x" }, [])).toBeNull();
  });
  it("refuses an overlap and names what it clashes with, but allows touching blocks", () => {
    expect(blockProblem({ start: 600, end: 660, title: "x" }, others)).toMatch(/Report.*09:00–10:30/);
    expect(blockProblem({ start: 630, end: 660, title: "x" }, others)).toBeNull();
    expect(blockProblem({ start: 510, end: 540, title: "x" }, others)).toBeNull();
  });
  it("moves a block by half-hours and stops at the edges of the day", () => {
    expect(shiftBlock({ start: 450, end: 510 }, -1)).toEqual({ start: 420, end: 480 });
    expect(shiftBlock({ start: 420, end: 480 }, -1)).toBeNull();
    expect(shiftBlock({ start: 1020, end: 1080 }, 1)).toBeNull();
  });
  it("drops stored rows that are off the grid", () => {
    const ok = { id: "a", version: 1, day: "2027-03-01", start_min: 540, end_min: 600, title: "T", note: "n" };
    expect(parseBlocks([ok, { ...ok, id: "b", start_min: 545 }, { ...ok, id: "c", end_min: 2000 }, null])).toEqual([{ id: "a", version: 1, day: "2027-03-01", start: 540, end: 600, title: "T", note: "n" }]);
  });
});

describe("the team view", () => {
  const raw = { scope: "reports", people: [{ id: "e1", name: "ZZ Anna", email: "leak@x" }, { id: 5 }], days: [
    { e: "e1", d: "2027-03-01", place: "client_office", detail: "Leeds", working: true, start: 510, lunch_start: 750, lunch_min: 60, sign_in: "2027-03-01T08:12:00+00:00", title: "secret" },
    { e: "e1", d: "2027-03-02", place: "moon", detail: null, working: false, start: null, lunch_start: null, lunch_min: null, sign_in: "nonsense" },
    { e: "e1", d: "2027-03-03", place: null, detail: "", working: null, start: null, lunch_start: null, lunch_min: null, sign_in: null },
  ] };
  const t = parseTeamDays(raw);
  it("keeps only names, places, hours and sign-in times", () => {
    expect(t.scope).toBe("reports");
    expect(t.people).toEqual([{ id: "e1", name: "ZZ Anna" }]);
    expect(t.days.get(teamKey("e1", "2027-03-01"))).toEqual({ place: "client_office", detail: "Leeds", hours: h(510, 750, 60), signIn: "2027-03-01T08:12:00+00:00" });
  });
  it("shows an unknown place as none and a non-working day as such", () => {
    expect(t.days.get(teamKey("e1", "2027-03-02"))).toEqual({ place: null, detail: "", hours: { working: false }, signIn: null });
  });
  it("never invents hours for a day with none saved", () => { expect(t.days.get(teamKey("e1", "2027-03-03"))?.hours).toBeNull(); });
  it("anything unexpected reads as the narrowest scope with nobody", () => { expect(parseTeamDays(null)).toEqual({ scope: "self", people: [], days: new Map() }); });
  it("shows sign-in times in UK time across the clock change", () => {
    expect(signInTime("2027-01-11T08:12:00Z", "Europe/London")).toBe("08:12");
    expect(signInTime("2027-07-12T07:12:00Z", "Europe/London")).toBe("08:12");
  });
});
