import { describe, expect, it } from "vitest";
import { fillHours, groupDay, indexEntries, INTERNAL_ACTIVITIES, keyMatches, lookaheadEnd, lookaheadWeeks, parsePick, pickKey, planDay, planTotals, projectColour, PROJECT_HUES, rangeLabel, shortCode, stepDays, type PlanEntry } from "./planner-view";

const entry = (o: Partial<PlanEntry>): PlanEntry => ({ id: "a", kind: "project", ref: "p1", employee_id: "e1", date: "2026-12-21", hours: 4, note: null, needs_review: false, version: 1, ...o });

describe("project colours", () => {
  it("gives the same colour for the same project every time, from the id alone", () => {
    const id = "40000000-0000-0000-0000-00000000b001";
    expect(projectColour(id)).toEqual(projectColour(id));
    expect(projectColour(id).index).toBeGreaterThanOrEqual(1);
    expect(projectColour(id).index).toBeLessThanOrEqual(PROJECT_HUES);
  });
  it("spreads projects over the hues and both styles", () => {
    const looks = new Set(Array.from({ length: 200 }, (_, i) => { const c = projectColour(`40000000-0000-0000-0000-${String(i).padStart(12, "0")}`); return `${c.index}${c.outlined}`; }));
    expect(looks.size).toBe(PROJECT_HUES * 2);
  });
  it("keeps a readable code beside the colour", () => {
    expect(shortCode("ERC-26-0559-RES-PLN")).toBe("26-0559");
    expect(shortCode("ERC-0001")).toBe("ERC-0001");
    expect(shortCode("HPD-0012")).toBe("HPD-0012");
  });
  it("gives each internal activity its own fixed colour and code", () => {
    expect(INTERNAL_ACTIVITIES.map((a) => a.code)).toEqual(["business_development", "admin", "training", "management", "other"]);
    expect(new Set(INTERNAL_ACTIVITIES.map((a) => a.colour)).size).toBe(INTERNAL_ACTIVITIES.length);
    expect(new Set(INTERNAL_ACTIVITIES.map((a) => a.short)).size).toBe(INTERNAL_ACTIVITIES.length);
  });
  it("reads a dragged or selected chip back, refusing anything else", () => {
    expect(parsePick(pickKey({ kind: "project", ref: "p1" }))).toEqual({ kind: "project", ref: "p1" });
    expect(parsePick("internal:training")).toEqual({ kind: "internal", ref: "training" });
    expect(parsePick("internal:leave")).toBeNull();
    expect(parsePick("nonsense")).toBeNull();
  });
});

describe("daily gaps", () => {
  it("shows the unallocated hours of a partly filled day", () => {
    expect(planDay(8, null, [3, 1.5])).toMatchObject({ available: 8, booked: 4.5, free: 3.5, over: 0, clash: false });
  });
  it("shows a whole free working day and a full day with no gap", () => {
    expect(planDay(7.5, null, []).free).toBe(7.5);
    expect(planDay(7.5, null, [7.5])).toMatchObject({ free: 0, over: 0 });
  });
  it("reports over-booking apart from gaps", () => {
    expect(planDay(8, null, [6, 4])).toMatchObject({ free: 0, over: 2, clash: false });
  });
  it("has no gap on a non-working day, a closure day or approved leave", () => {
    expect(planDay(0, null, []).free).toBe(0);
    expect(planDay(8, { kind: "closed", name: "Christmas Day" }, [])).toMatchObject({ available: 0, free: 0, over: 0, clash: false });
    expect(planDay(8, { kind: "away" }, [])).toMatchObject({ available: 0, free: 0, clash: false });
  });
  it("flags work on a closure or leave day as a clash, not as over-booking", () => {
    expect(planDay(8, { kind: "away" }, [4])).toMatchObject({ booked: 4, free: 0, over: 0, clash: true });
  });
  it("counts internal time against the day like project time", () => {
    const day = [entry({ hours: 4 }), entry({ id: "b", kind: "internal", ref: "training", hours: 2 })];
    expect(planDay(8, null, day.map((e) => e.hours)).free).toBe(2);
  });
  it("adds each day's gap and never offsets it with another day's overrun", () => {
    const t = planTotals([planDay(8, null, [10]), planDay(8, null, [5]), planDay(8, null, []), planDay(0, null, []), planDay(8, { kind: "away" }, [3])]);
    expect(t).toEqual({ available: 24, booked: 18, free: 11, over: 2, gapDays: 2, overDays: 1, clashDays: 1 });
  });
  it("offers the remaining hours in quarter hours, or nothing", () => {
    expect(fillHours(3.5)).toBe(3.5);
    expect(fillHours(7.4)).toBe(7.25);
    expect(fillHours(0.2)).toBeNull();
    expect(fillHours(0)).toBeNull();
  });
});

describe("lookahead", () => {
  it("starts on the Monday of the chosen date and runs whole weeks", () => {
    const w = lookaheadWeeks("2026-12-23", 4);
    expect(w).toHaveLength(4);
    expect(w[0]?.[0]).toBe("2026-12-21");
    expect(w[3]?.[6]).toBe("2027-01-17");
    expect(lookaheadWeeks("2026-12-21", 1)[0]).toHaveLength(7);
  });
  it("crosses the year end and the clock change without losing a day", () => {
    expect(lookaheadEnd("2026-12-21", 8)).toBe("2027-02-14");
    expect(lookaheadWeeks("2027-03-22", 1)[0]).toEqual(["2027-03-22", "2027-03-23", "2027-03-24", "2027-03-25", "2027-03-26", "2027-03-27", "2027-03-28"]);
    expect(rangeLabel("2026-12-21", 4)).toBe("21/12/2026 to 17/01/2027");
  });
  it("moves a week at a time in the week view and four weeks otherwise", () => {
    expect([stepDays(1), stepDays(4), stepDays(8)]).toEqual([7, 28, 28]);
  });
});

describe("key and day grouping", () => {
  it("matches every word typed against code and name", () => {
    expect(keyMatches("0559 tower", "ERC-26-0559-RES-PLN", "Tower Wharf")).toBe(true);
    expect(keyMatches("tower bridge", "ERC-26-0559-RES-PLN", "Tower Wharf")).toBe(false);
    expect(keyMatches("", "x")).toBe(true);
  });
  it("adds split hours of the same work together and keeps different work apart", () => {
    const g = groupDay([entry({ hours: 2 }), entry({ id: "b", hours: 1.5, needs_review: true }), entry({ id: "c", kind: "internal", ref: "admin", hours: 1 })]);
    expect(g).toEqual([{ key: "project:p1", kind: "project", ref: "p1", hours: 3.5, review: true }, { key: "internal:admin", kind: "internal", ref: "admin", hours: 1, review: false }]);
  });
  it("indexes bookings by person and day", () => {
    const m = indexEntries([entry({}), entry({ id: "b", employee_id: "e2" }), entry({ id: "c" })]);
    expect(m.get("e1|2026-12-21")).toHaveLength(2);
    expect(m.get("e2|2026-12-21")).toHaveLength(1);
  });
});
