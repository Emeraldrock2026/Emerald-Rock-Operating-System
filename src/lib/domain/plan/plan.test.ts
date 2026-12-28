import { describe, expect, it } from "vitest";
import { DEFAULT_CALENDAR, englandWalesBankHolidays, fromDay, toDay, weekdayOf, workCalendar, type PlanCalendar } from "./calendar";
import { addLegendItem, colourChoices, editLegendItem, legendProblem, MAX_LEGEND_ITEMS, removeLegendItem, resetLegendLabel, setLegendLabel } from "./legend";
import { calendarNote, emptyContent, legendOf, nextRevision, readContent, rebase, scheduleOf, shortDate, toTemplate } from "./content";
import { push, redo, startHistory, undo } from "./history";
import { addAfter, canIndent, duplicate, edit, indent, link, move, newActivity, remove, unlink } from "./ops";
import { linkProblem, normalise, schedule, wouldCycle, type PlanActivity } from "./schedule";

const cal = (o: Partial<PlanCalendar> = {}): PlanCalendar => ({ ...DEFAULT_CALENDAR, ...o });
const t = (id: string, start: string, duration: number, o: Partial<PlanActivity> = {}) => newActivity(id, start, { name: id, duration, ...o });
const iso = (d: number | null) => (d === null ? null : fromDay(d));
const dates = (list: PlanActivity[], c = cal()) => Object.fromEntries(schedule(list, c).rows.map((r) => [r.id, [iso(r.startDay), iso(r.finishDay)]]));

describe("Plan working calendar", () => {
  it("knows the weekday of a date without a time zone", () => {
    expect([weekdayOf(toDay("2026-12-14")), weekdayOf(toDay("2026-12-19")), weekdayOf(toDay("2027-01-03"))]).toEqual([0, 5, 6]);
  });
  it("lists England and Wales bank holidays with substitute days", () => {
    const d = (y: number) => englandWalesBankHolidays(y).map((h) => h.date);
    expect(d(2026)).toEqual(["2026-01-01", "2026-04-03", "2026-04-06", "2026-05-04", "2026-05-25", "2026-08-31", "2026-12-25", "2026-12-26", "2026-12-28"]);
    expect(d(2027)).toEqual(["2027-01-01", "2027-03-26", "2027-03-29", "2027-05-03", "2027-05-31", "2027-08-30", "2027-12-25", "2027-12-26", "2027-12-27", "2027-12-28"]);
    expect(d(2022)).toEqual(["2022-01-01", "2022-01-03", "2022-04-15", "2022-04-18", "2022-05-02", "2022-06-02", "2022-06-03", "2022-08-29", "2022-09-19", "2022-12-25", "2022-12-26", "2022-12-27"]);
    expect(d(2023)).toContain("2023-05-08");
    expect(d(2020)).toContain("2020-05-08");
    expect(d(2020)).not.toContain("2020-05-04");
  });
  it("skips weekends and bank holidays, and honours exceptions both ways", () => {
    const w = workCalendar(cal());
    // Thursday 24 Dec 2026, 4 working days: 24, [25 hol, 26-27 weekend, 28 substitute], 29, 30, 31.
    expect(fromDay(w.finish(toDay("2026-12-24"), 4))).toBe("2026-12-31");
    expect(w.count(toDay("2026-12-21"), toDay("2027-01-01"))).toBe(7);
    expect(w.reason(toDay("2026-12-28"))).toBe("Boxing Day (substitute day)");
    expect(w.reason(toDay("2026-12-19"))).toBe("Saturdays are not worked");
    const none = workCalendar(cal({ bankHolidays: false }));
    expect(fromDay(none.finish(toDay("2026-12-24"), 4))).toBe("2026-12-29");
    const own = workCalendar(cal({ holidays: ["2026-12-29"], workingExceptions: ["2026-12-28"] }));
    expect([own.isWorking(toDay("2026-12-29")), own.isWorking(toDay("2026-12-28"))]).toEqual([false, true]);
    expect(fromDay(own.finish(toDay("2026-12-24"), 4))).toBe("2026-12-31");
  });
  it("supports a six or seven day week and never hangs on a calendar with no working day", () => {
    const six = workCalendar(cal({ workingDays: [true, true, true, true, true, true, false], bankHolidays: false }));
    expect(fromDay(six.finish(toDay("2026-12-18"), 3))).toBe("2026-12-21");
    const broken = workCalendar(cal({ workingDays: [false, false, false, false, false, false, false] }));
    expect(fromDay(broken.finish(toDay("2026-12-14"), 5))).toBe("2026-12-18");
    expect(fromDay(six.shift(toDay("2026-12-21"), -2))).toBe("2026-12-18");
  });
});

describe("Plan scheduling", () => {
  it("works the finish out from the start and duration in working days", () => {
    expect(dates([t("a", "2026-12-14", 5), t("b", "2026-12-18", 2), t("m", "2026-12-19", 0, { kind: "milestone" })])).toEqual({
      a: ["2026-12-14", "2026-12-18"], b: ["2026-12-18", "2026-12-21"], m: ["2026-12-21", "2026-12-21"] });
  });
  it("a finish-to-start link pushes the successor to the next working day, never earlier than asked", () => {
    const list = link([t("a", "2026-12-14", 5), t("b", "2026-12-14", 3), t("c", "2027-01-11", 2)], "a", "b").list;
    const linked = link(list, "b", "c").list;
    expect(dates(linked)).toEqual({ a: ["2026-12-14", "2026-12-18"], b: ["2026-12-21", "2026-12-23"], c: ["2027-01-11", "2027-01-12"] });
    expect(schedule(linked, cal()).rows.map((r) => r.driven)).toEqual([false, true, false]);
    // A milestone marks the day its predecessor finishes.
    const withM = link([...linked, t("m", "2026-12-01", 0, { kind: "milestone" })], "b", "m").list;
    expect(dates(withM)["m"]).toEqual(["2026-12-23", "2026-12-23"]);
  });
  it("refuses links that loop, repeat, point at themselves or at a heading", () => {
    const list = link(link([t("a", "2026-12-14", 1), t("b", "2026-12-14", 1), t("c", "2026-12-14", 1), t("s", "2026-12-14", 0, { kind: "summary" })], "a", "b").list, "b", "c").list;
    expect(wouldCycle(list, "c", "a")).toBe(true);
    expect(link(list, "c", "a")).toEqual({ list, problem: "That link would make a loop, so it was not added." });
    expect(linkProblem(list, "a", "a")).toBe("An activity cannot follow itself.");
    expect(linkProblem(list, "a", "b")).toBe("Those two are already linked.");
    expect(linkProblem(list, "s", "a")).toBe("Links join activities and milestones, not summary headings.");
    expect(linkProblem(list, "a", "c")).toBeNull();
    expect(unlink(list, "a", "b").find((x) => x.id === "b")?.preds).toEqual([]);
  });
  it("still draws a stored loop instead of hanging", () => {
    const loop = [t("a", "2026-12-14", 2, { preds: ["b"] }), t("b", "2026-12-14", 2, { preds: ["a"] })];
    const s = schedule(loop, cal());
    expect(s.rows).toHaveLength(2);
    expect(s.rows.every((r) => r.startDay !== null)).toBe(true);
  });
  it("a summary heading spans the rows beneath it, however deep, and has no dates when empty", () => {
    const list = normalise([t("s", "2026-01-01", 0, { kind: "summary" }), t("a", "2026-12-14", 5, { level: 1 }), t("s2", "2026-01-01", 0, { kind: "summary", level: 1 }), t("b", "2027-01-04", 3, { level: 2 }),
      t("e", "2026-01-01", 0, { kind: "summary" })]);
    const s = schedule(list, cal());
    expect(dates(list)).toMatchObject({ s: ["2026-12-14", "2027-01-06"], s2: ["2027-01-04", "2027-01-06"], e: [null, null] });
    expect(s.rows.map((r) => r.parent)).toEqual([null, "s", "s", "s2", null]);
    expect([iso(s.startDay), iso(s.finishDay)]).toEqual(["2026-12-14", "2027-01-06"]);
    // 14-18, 21-24, 29-31 Dec, 4-6 Jan = 5 + 4 + 3 + 3
    expect(s.rows[0]?.span).toBe(15);
  });
  it("keeps the outline legal", () => {
    expect(normalise([t("a", "2026-12-14", 1, { level: 3 }), t("b", "2026-12-14", 1, { level: 2 })]).map((a) => a.level)).toEqual([0, 0]);
  });
});

describe("Plan editing", () => {
  const base = () => normalise([t("s", "2026-12-14", 0, { kind: "summary" }), t("a", "2026-12-14", 5, { level: 1 }), t("b", "2026-12-21", 3, { level: 1 }), t("c", "2027-01-04", 2)]);
  it("adds after a row at its indent, and under a heading when added to one", () => {
    expect(addAfter(base(), 1, t("n", "2026-12-14", 1)).map((a) => `${a.id}${a.level}`)).toEqual(["s0", "a1", "n1", "b1", "c0"]);
    expect(addAfter(base(), 0, t("n", "2026-12-14", 1)).map((a) => `${a.id}${a.level}`)).toEqual(["s0", "n1", "a1", "b1", "c0"]);
    expect(addAfter(base(), null, t("n", "2026-12-14", 1)).map((a) => a.id)).toEqual(["s", "a", "b", "c", "n"]);
  });
  it("removing a heading steps its rows out, and removing a row drops links to it", () => {
    expect(remove(base(), "s").map((a) => `${a.id}${a.level}`)).toEqual(["a0", "b0", "c0"]);
    const linked = link(base(), "a", "b").list;
    expect(remove(linked, "a").find((x) => x.id === "b")?.preds).toEqual([]);
  });
  it("duplicates a heading with its rows and keeps links inside the copy", () => {
    let n = 0;
    const out = duplicate(link(base(), "a", "b").list, "s", () => `n${++n}`);
    expect(out.map((a) => a.id)).toEqual(["s", "a", "b", "n1", "n2", "n3", "c"]);
    expect(out.find((a) => a.id === "n3")?.preds).toEqual(["n2"]);
    expect(out.find((a) => a.id === "n1")?.name).toBe("s (copy)");
  });
  it("moves a row, or a heading with its rows, and never into itself", () => {
    expect(move(base(), "c", 0).map((a) => a.id)).toEqual(["c", "s", "a", "b"]);
    expect(move(base(), "s", 4).map((a) => `${a.id}${a.level}`)).toEqual(["c0", "s0", "a1", "b1"]);
    expect(move(base(), "s", 2).map((a) => a.id)).toEqual(["s", "a", "b", "c"]);
    expect(move(base(), "b", 1).map((a) => `${a.id}${a.level}`)).toEqual(["s0", "b1", "a1", "c0"]);
    expect(move(base(), "c", 2).map((a) => `${a.id}${a.level}`)).toEqual(["s0", "a1", "c1", "b1"]);
  });
  it("indents under a heading only, and outdents to the edge", () => {
    expect(canIndent(base(), "s", 1)).toBe(false);
    // The row after a heading's last row may step in under that heading.
    expect(canIndent(base(), "c", 1)).toBe(true);
    expect(canIndent(base(), "a", -1)).toBe(true);
    expect(indent(base(), "a", -1).map((a) => `${a.id}${a.level}`)).toEqual(["s0", "a0", "b0", "c0"]);
    const two = normalise([t("s", "2026-12-14", 0, { kind: "summary" }), t("x", "2026-12-14", 1)]);
    expect(indent(two, "x", 1).map((a) => a.level)).toEqual([0, 1]);
  });
  it("typing a finish sets the duration in working days; typing a start on a day off moves it on", () => {
    const list = [t("a", "2026-12-21", 1)];
    expect(edit(list, "a", { field: "finish", value: "2026-12-31" }, cal())[0]?.duration).toBe(7);
    expect(edit(list, "a", { field: "finish", value: "2026-12-01" }, cal())[0]?.duration).toBe(1);
    expect(edit(list, "a", { field: "start", value: "2026-12-26" }, cal())[0]?.start).toBe("2026-12-29");
    expect(edit(list, "a", { field: "duration", value: 0 }, cal())[0]?.duration).toBe(1);
    expect(edit(list, "a", { field: "colour", value: "red" }, cal())[0]?.colour).toBe("#08765E");
    expect(edit(list, "a", { field: "kind", value: "milestone" }, cal())[0]?.duration).toBe(0);
  });
  it("measures a typed finish from where a linked task really starts", () => {
    const list = link([t("a", "2026-12-14", 5), t("b", "2026-12-14", 1)], "a", "b").list;
    expect(edit(list, "b", { field: "finish", value: "2026-12-23" }, cal()).find((x) => x.id === "b")?.duration).toBe(3);
  });
});

describe("Plan documents", () => {
  it("reads damaged or hostile content into a safe document", () => {
    const c = readContent({ title: "x".repeat(500), revision: "<b>", issueDate: "31/12/2026", scale: "year", page: "A0", hidden: ["start", "nope"], calendar: { workingDays: [false], holidays: ["2026-02-30", "2026-12-29"] },
      legend: { "#08765e": "ERC", nope: "x" }, activities: [{ id: "a", name: 7, kind: "epic", level: 9, start: "soon", duration: 1e9, colour: "javascript:", preds: ["a", "zz", 4] }, { id: "a" }, null, { name: "no id" }] }, "2027-01-04");
    expect(c.title).toHaveLength(200);
    expect([c.revision, c.issueDate, c.scale, c.page, c.hidden]).toEqual(["A", "2027-01-04", "week", "A4", ["start"]]);
    expect(c.calendar).toEqual({ workingDays: [true, true, true, true, true, false, false], bankHolidays: true, holidays: ["2026-12-29"], workingExceptions: [] });
    expect(c.legend).toEqual({ "#08765E": "ERC" });
    expect(c.activities).toEqual([{ id: "a", name: "", kind: "task", level: 0, start: "2027-01-04", duration: 2000, responsibility: "", colour: "#08765E", preds: [] }]);
    expect(readContent(null, "2027-01-04")).toEqual(emptyContent("2027-01-04"));
  });
  it("round-trips a real document unchanged", () => {
    const c = { ...emptyContent("2026-12-14"), client: "ZZ Client", activities: normalise([t("a", "2026-12-14", 5), t("b", "2026-12-14", 3, { preds: ["a"], colour: "#102925" })]) };
    expect(readContent(JSON.parse(JSON.stringify(c)), "2030-01-01")).toEqual(c);
  });
  it("steps the revision on", () => {
    expect([nextRevision("A"), nextRevision("Z"), nextRevision("AZ"), nextRevision("3"), nextRevision("P01")]).toEqual(["B", "AA", "BA", "4", "P01-2"]);
  });
  it("a template drops the client and project but keeps the work", () => {
    const c = { ...emptyContent("2026-12-14"), client: "ZZ Client", projectName: "ZZ Project", projectRef: "ZZ-1", revision: "C", activities: [t("a", "2026-12-14", 5)] };
    expect(toTemplate(c)).toMatchObject({ client: "", projectName: "", projectRef: "", revision: "A", activities: c.activities });
  });
  it("moves a whole programme to a new start, keeping gaps in working days", () => {
    const c = { ...emptyContent("2026-12-14"), activities: normalise([t("a", "2026-12-14", 5), t("b", "2026-12-21", 3), t("m", "2026-12-24", 0, { kind: "milestone" })]) };
    const moved = rebase(c, "2027-03-22", "2027-03-01");
    // b was 5 working days after a, m 8: from 22 Mar that skips Good Friday (26 Mar) and Easter Monday (29 Mar).
    expect(moved.activities.map((a) => a.start)).toEqual(["2027-03-22", "2027-03-31", "2027-04-05"]);
    expect(moved.issueDate).toBe("2027-03-01");
    expect(scheduleOf(moved).startDay).toBe(toDay("2027-03-22"));
  });
  it("builds the legend from the colours in use and describes what the calendar omits", () => {
    const c = { ...emptyContent("2026-12-14"), legend: { "#102925": "Main Contractor" }, activities: normalise([t("a", "2026-12-14", 5, { responsibility: "ERC" }), t("b", "2026-12-14", 3, { colour: "#102925", responsibility: "MS" }),
      t("s", "2026-12-14", 0, { kind: "summary", colour: "#FF0000" }), t("c", "2026-12-14", 1, { responsibility: "Client" })]) };
    expect(legendOf(c).map(({ colour, label, overridden }) => ({ colour, label, overridden }))).toEqual([{ colour: "#08765E", label: "ERC / Client", overridden: false }, { colour: "#102925", label: "Main Contractor", overridden: true }]);
    expect([calendarNote(cal()), calendarNote(cal({ bankHolidays: false })), calendarNote(cal({ workingDays: Array(7).fill(true), bankHolidays: false })), calendarNote(cal({ workingDays: [true, true, true, true, false, false, false] }))])
      .toEqual(["Weekends and bank holidays omitted", "Weekends omitted", "Every day shown", "Non-working days and bank holidays omitted"]);
    expect(shortDate("2027-01-04")).toBe("04 Jan 2027");
  });
});

describe("Plan undo and redo", () => {
  it("steps back and forward, merges quick typing in one box and forgets redo after a new change", () => {
    let h = startHistory("a");
    h = push(h, "b", null, 1000); h = push(h, "c", "name:1", 2000); h = push(h, "cd", "name:1", 2500); h = push(h, "cde", "name:1", 9000);
    expect([h.past, h.present]).toEqual([["a", "b", "cd"], "cde"]);
    h = undo(h); expect(h.present).toBe("cd");
    h = undo(undo(undo(undo(h)))); expect([h.present, h.future]).toEqual(["a", ["b", "cd", "cde"]]);
    h = redo(h); expect(h.present).toBe("b");
    h = push(h, "z"); expect([h.present, h.future, redo(h).present]).toEqual(["z", [], "z"]);
  });
});
describe("Plan legend items", () => {
  const doc = () => ({ ...emptyContent("2026-12-14"), activities: normalise([t("a", "2026-12-14", 5, { responsibility: "ERC" }), t("b", "2026-12-14", 3, { colour: "#102925", responsibility: "MS" })]) });
  const view = (c: ReturnType<typeof doc>) => legendOf(c).map((e) => `${e.colour} ${e.label}${e.manual ? " +" : ""}${e.used ? "" : " unused"}`);
  it("adds an item before any activity exists and keeps it visible while unused", () => {
    const r = addLegendItem(emptyContent("2026-12-14"), "#b7791f", "  Client Review ");
    expect(r.problem).toBeNull();
    expect(r.content.legendItems).toEqual([{ colour: "#B7791F", label: "Client Review" }]);
    expect(view(r.content)).toEqual(["#B7791F Client Review + unused"]);
  });
  it("merges a matching colour whatever its letter case, once, and keeps automatic entries", () => {
    const c = addLegendItem(doc(), "#08765e", "ERC Team").content;
    expect(view(c)).toEqual(["#08765E ERC Team +", "#102925 MS"]);
    expect(addLegendItem(c, "#08765E", "Again").problem).toBe("That colour already has a legend item. Edit that one instead.");
    expect(addLegendItem(c, "#08765e", "Again").content).toBe(c);
  });
  it("refuses a missing label, a bad colour and more than the limit, in words", () => {
    expect(legendProblem(doc(), "#08765E", "  ")).toBe("Give the legend item a label.");
    expect(legendProblem(doc(), "green", "x")).toBe("Choose a colour, written like #08765E.");
    expect(legendProblem(doc(), "#123456", "x".repeat(41))).toBe("Keep the label to 40 characters.");
    let c = doc();
    for (let i = 0; i < MAX_LEGEND_ITEMS; i++) c = addLegendItem(c, `#0000${i.toString(16).padStart(2, "0")}`, `Item ${i}`).content;
    expect(c.legendItems).toHaveLength(MAX_LEGEND_ITEMS);
    expect(addLegendItem(c, "#FF0000", "One too many").problem).toBe("A programme can hold up to 24 added legend items. Remove one first.");
  });
  it("editing or removing a legend item never recolours or removes an activity", () => {
    const start = addLegendItem(doc(), "#08765E", "ERC Team").content, before = JSON.stringify(start.activities);
    const moved = editLegendItem(start, "#08765e", { colour: "#9b2c2c", label: "Risk" });
    expect(moved.problem).toBeNull();
    expect(JSON.stringify(moved.content.activities)).toBe(before);
    expect(view(moved.content)).toEqual(["#08765E ERC", "#102925 MS", "#9B2C2C Risk + unused"]);
    const gone = removeLegendItem(moved.content, "#9b2c2c");
    expect(JSON.stringify(gone.activities)).toBe(before);
    expect(view(gone)).toEqual(["#08765E ERC", "#102925 MS"]);
    const two = addLegendItem(moved.content, "#2B6CB0", "Other").content;
    expect(editLegendItem(two, "#2B6CB0", { colour: "#9B2C2C" }).problem).toBe("That colour already has a legend item. Edit that one instead.");
  });
  it("overrides an automatic label, resets it, and removing an added item returns the automatic wording", () => {
    const over = setLegendLabel(doc(), "#102925", "Main Contractor");
    expect(legendOf(over)[1]).toMatchObject({ label: "Main Contractor", overridden: true, automatic: "MS", manual: false });
    expect(legendOf(resetLegendLabel(over, "#102925"))[1]).toMatchObject({ label: "MS", overridden: false });
    const added = addLegendItem(over, "#102925", "Contractor Works").content;
    expect(added.legend).toEqual({});
    expect(view(removeLegendItem(added, "#102925"))).toEqual(["#08765E ERC", "#102925 MS"]);
    expect(setLegendLabel(added, "#102925", "Renamed").legendItems).toEqual([{ colour: "#102925", label: "Renamed" }]);
  });
  it("saves and reloads added items, drops stale labels for unused colours, and survives templates", () => {
    const c = addLegendItem({ ...doc(), legend: { "#FF00FF": "Old Colour No Longer Used", "#102925": "Main Contractor" } }, "#b7791f", "Client Review").content;
    expect(view(c)).toEqual(["#08765E ERC", "#102925 Main Contractor", "#B7791F Client Review + unused"]);
    const back = readContent(JSON.parse(JSON.stringify(c)), "2030-01-01");
    expect(back.legendItems).toEqual([{ colour: "#B7791F", label: "Client Review" }]);
    expect(back.legend).toEqual({ "#102925": "Main Contractor" });
    expect(readContent(JSON.parse(JSON.stringify(back)), "2030-01-01")).toEqual(back);
    expect(toTemplate(back).legendItems).toEqual(back.legendItems);
    expect(readContent({ legendItems: [{ colour: "#abcdef", label: "A" }, { colour: "#ABCDEF", label: "B" }, { colour: "red", label: "C" }, null, { colour: "#111111", label: 5 }] }, "2030-01-01").legendItems)
      .toEqual([{ colour: "#ABCDEF", label: "A" }, { colour: "#111111", label: "" }]);
    expect(readContent({}, "2030-01-01").legendItems).toEqual([]);
  });
  it("offers legend colours first as bar colours, each once", () => {
    const c = addLegendItem(doc(), "#abcdef", "Custom").content, choices = colourChoices(c);
    expect(choices.slice(0, 3)).toEqual(["#08765E", "#102925", "#ABCDEF"]);
    expect(new Set(choices).size).toBe(choices.length);
  });
});
