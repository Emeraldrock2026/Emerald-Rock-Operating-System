import { describe, expect, it } from "vitest";
import { isSpaceSection, spaceSections } from "./my-space";
import { ERC_PATHWAY_TEMPLATE, missingTemplateLevels } from "./career";
import { OFFBOARDING_ITEMS, checkTask, filterTasks, parseOffboarding, parseTasks, taskCounts, taskState } from "./tasks";

const TODAY = "2026-12-28";
const tasks = parseTasks([
  { id: "a", title: "Overdue low", due_on: "2026-12-20", priority: "low", done_at: null, created_at: "2026-12-01T09:00:00Z" },
  { id: "b", title: "Today high", due_on: TODAY, priority: "high", done_at: null, created_at: "2026-12-02T09:00:00Z" },
  { id: "c", title: "Today normal", due_on: TODAY, priority: "normal", done_at: null, created_at: "2026-12-03T09:00:00Z" },
  { id: "d", title: "Next week", due_on: "2027-01-04", priority: "odd", done_at: null, created_at: "2026-12-04T09:00:00Z" },
  { id: "e", title: "No date", due_on: null, done_at: null, created_at: "2026-12-05T09:00:00Z" },
  { id: "f", title: "Done but was overdue", due_on: "2026-12-01", done_at: "2026-12-27T10:00:00Z", created_at: "2026-12-06T09:00:00Z" },
  { title: "no id" }, null,
]);

describe("personal to-do list", () => {
  it("reads tasks defensively", () => {
    expect(tasks.map((t) => t.id)).toEqual(["a", "b", "c", "d", "e", "f"]);
    expect(tasks[3]!.priority).toBe("normal");
  });
  it("puts each task in one state by its date-only due day", () => {
    expect(tasks.map((t) => taskState(t, TODAY))).toEqual(["overdue", "today", "today", "upcoming", "undated", "done"]);
  });
  it("filters Today, Upcoming, Overdue, All and Completed", () => {
    const ids = (f: Parameters<typeof filterTasks>[1]) => filterTasks(tasks, f, TODAY).map((t) => t.id);
    expect(ids("today")).toEqual(["b", "c"]);
    expect(ids("upcoming")).toEqual(["d"]);
    expect(ids("overdue")).toEqual(["a"]);
    expect(ids("completed")).toEqual(["f"]);
    expect(ids("all")).toEqual(["a", "b", "c", "d", "e", "f"]);
  });
  it("never counts a completed task as overdue", () => {
    expect(taskCounts(tasks, TODAY)).toEqual({ today: 2, upcoming: 1, overdue: 1, all: 6, completed: 1 });
  });
  it("checks a task before it is sent", () => {
    expect(checkTask("Ring the client", "")).toBeNull();
    expect(checkTask("  ", "")).toMatch(/needs doing/);
    expect(checkTask("x".repeat(201), "")).toMatch(/200/);
    expect(checkTask("ok", "x".repeat(2001))).toMatch(/2000/);
  });
  it("offers the list only in the person's own space", () => {
    expect(isSpaceSection("todo", true)).toBe(true);
    expect(isSpaceSection("todo", false)).toBe(false);
    expect(spaceSections(false).some((s) => s.value === "todo")).toBe(false);
  });
});

describe("offboarding checklist and pathway template", () => {
  it("has the four fixed items and says ticking access removes nothing", () => {
    expect(OFFBOARDING_ITEMS.map((i) => i.key)).toEqual(["handover", "assets", "access", "knowledge"]);
    expect(OFFBOARDING_ITEMS.find((i) => i.key === "access")!.about).toMatch(/does not remove anything/);
  });
  it("reads a checklist and refuses an unknown status", () => {
    expect(parseOffboarding({ id: "o", leaving_on: "2027-01-31", status: "open", items: [{ key: "assets", done_at: null, note: "" }], version: 2 })?.items).toHaveLength(1);
    expect(parseOffboarding({ id: "o", status: "deleted" })).toBeNull();
    expect(parseOffboarding(null)).toBeNull();
  });
  it("offers ERC's eight levels in order and only those not already defined", () => {
    expect(ERC_PATHWAY_TEMPLATE).toHaveLength(8);
    expect(missingTemplateLevels([])).toEqual([...ERC_PATHWAY_TEMPLATE]);
    expect(missingTemplateLevels([{ name: " director " }, { name: "Partner" }])).toEqual(ERC_PATHWAY_TEMPLATE.slice(0, 6));
  });
});
