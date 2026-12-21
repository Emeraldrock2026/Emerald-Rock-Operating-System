import { startText } from "./starters";
import { describe, expect, it } from "vitest";
import {
  byStage, canTick, checkDecision, checkHeld, checkReview, checkStart, checkTask, daysBetween, dueText, eventText, nextReview, parseReviewWeeks, parseStarters,
  planProgress, planStatus, probationSummary, reviewState, sortPlans, suggestReviewDates, taskState, type StarterPlan, type StarterReview, type StarterTask,
} from "./starters";

const TODAY = "2026-12-21";
const task = (id: string, o: Partial<StarterTask> = {}): StarterTask => ({ id, stage: "day_one", category: "induction", title: `Task ${id}`, owner: "manager", due_on: TODAY, completed_at: null, completed_by_name: null, version: 1, ...o });
const review = (id: string, due: string, held: string | null = null): StarterReview => ({ id, label: `Review ${id}`, due_on: due, held_on: held, version: 1 });
const plan = (id: string, o: Partial<StarterPlan> = {}): StarterPlan => ({ id, employee_id: `e-${id}`, full_name: `Person ${id}`, job_title: "", active: true, start_date: "2026-12-14", probation: true, version: 1, tasks: [], reviews: [], ...o });

describe("review dates", () => {
  it("suggests weeks 4, 8 and 12 from the start date, across a year end", () => {
    expect(suggestReviewDates("2026-12-14", [4, 8, 12])).toEqual([{ week: 4, date: "2027-01-11" }, { week: 8, date: "2027-02-08" }, { week: 12, date: "2027-03-08" }]);
  });
  it("reads the typed weeks and sorts them", () => {
    expect(parseReviewWeeks("12, 4 8")).toEqual({ weeks: [4, 8, 12] });
    expect(parseReviewWeeks("6")).toEqual({ weeks: [6] });
  });
  it.each(["", "4, 4", "0", "105", "4.5", "four", "1,2,3,4,5,6,7", "-4"])("refuses %j", (text) => {
    expect(parseReviewWeeks(text)).toHaveProperty("problem");
  });
  it("no probation sends no weeks, whatever was typed", () => {
    expect(checkStart({ start: "2026-12-14", probation: false, weeksText: "nonsense" }, TODAY)).toEqual({ start: "2026-12-14", probation: false, weeks: [] });
  });
  it("needs a real start date within two years", () => {
    expect(checkStart({ start: "", probation: true, weeksText: "4" }, TODAY)).toHaveProperty("problem");
    expect(checkStart({ start: "2026-02-30", probation: true, weeksText: "4" }, TODAY)).toHaveProperty("problem");
    expect(checkStart({ start: "2029-01-01", probation: true, weeksText: "4" }, TODAY)).toHaveProperty("problem");
    expect(checkStart({ start: "2026-01-05", probation: true, weeksText: "4, 8, 12" }, TODAY)).toEqual({ start: "2026-01-05", probation: true, weeks: [4, 8, 12] });
  });
});

describe("due dates", () => {
  it("counts whole days and words them", () => {
    expect(daysBetween("2026-12-21", "2027-01-01")).toBe(11);
    expect(dueText("2026-12-21", TODAY)).toBe("Due today");
    expect(dueText("2026-12-22", TODAY)).toBe("Due in 1 day");
    expect(dueText("2027-01-04", TODAY)).toBe("Due in 14 days");
    expect(dueText("2026-12-20", TODAY)).toBe("1 day overdue");
    expect(dueText("2026-12-01", TODAY)).toBe("20 days overdue");
  });
  it("a task due today is not overdue; a done task never is", () => {
    expect(taskState(task("a"), TODAY)).toBe("open");
    expect(taskState(task("a", { due_on: "2026-12-20" }), TODAY)).toBe("overdue");
    expect(taskState(task("a", { due_on: "2026-12-01", completed_at: "2026-12-10T10:00:00Z", completed_by_name: "A" }), TODAY)).toBe("done");
  });
  it("a review is held, overdue or upcoming", () => {
    expect(reviewState(review("a", "2026-12-01", "2026-12-02"), TODAY)).toBe("held");
    expect(reviewState(review("a", "2026-12-20"), TODAY)).toBe("overdue");
    expect(reviewState(review("a", TODAY), TODAY)).toBe("upcoming");
  });
});

describe("progress", () => {
  const tasks = [task("a", { due_on: "2026-12-11", completed_at: "x", completed_by_name: "A" }), task("b", { due_on: "2026-12-18" }), task("c", { due_on: "2026-12-14" }), task("d", { due_on: "2027-01-11" })];
  it("counts done, overdue and the next due task", () => {
    expect(planProgress(tasks, TODAY)).toMatchObject({ done: 1, total: 4, percent: 25, overdue: 2 });
    expect(planProgress(tasks, TODAY).next?.id).toBe("c");
  });
  it("an empty checklist is 0%, never complete by default arithmetic", () => {
    expect(planProgress([], TODAY)).toEqual({ done: 0, total: 0, percent: 0, overdue: 0, next: null });
  });
  it("next review is the earliest not held", () => {
    expect(nextReview([review("a", "2027-01-11", "2027-01-11"), review("c", "2027-03-08"), review("b", "2027-02-08")])?.id).toBe("b");
    expect(nextReview([review("a", "2027-01-11", "2027-01-11")])).toBeNull();
  });
  it("groups by stage in order and leaves empty stages out", () => {
    expect(byStage([task("a", { stage: "follow_up" }), task("b", { stage: "before_start" })]).map((g) => g.label)).toEqual(["Before start", "Follow-up"]);
  });
  it("status: overdue task or review needs attention; complete only with nothing outstanding", () => {
    const done = task("a", { completed_at: "x", completed_by_name: "A" });
    expect(planStatus({ tasks: [task("b", { due_on: "2026-12-01" })], reviews: [] }, TODAY)).toBe("attention");
    expect(planStatus({ tasks: [done], reviews: [review("r", "2026-12-01")] }, TODAY)).toBe("attention");
    expect(planStatus({ tasks: [done], reviews: [review("r", "2027-01-11")] }, TODAY)).toBe("open");
    expect(planStatus({ tasks: [done], reviews: [review("r", "2026-12-01", "2026-12-01")] }, TODAY)).toBe("complete");
    expect(planStatus({ tasks: [done], reviews: [] }, TODAY)).toBe("complete");
  });
  it("sorts attention first, then soonest due, then complete", () => {
    const done = task("x", { completed_at: "x", completed_by_name: "A" });
    const list = [plan("complete", { tasks: [done] }), plan("later", { tasks: [task("t", { due_on: "2027-02-01" })] }), plan("late", { tasks: [task("t", { due_on: "2026-12-01" })] }), plan("soon", { tasks: [done], reviews: [review("r", "2027-01-11")] })];
    expect(sortPlans(list, TODAY).map((p) => p.id)).toEqual(["late", "soon", "later", "complete"]);
  });
});

describe("who may tick", () => {
  it("HR/admin any task, a manager only manager tasks, a starter only starter tasks", () => {
    for (const owner of ["hr", "manager", "starter"] as const) {
      const t = task("a", { owner });
      expect(canTick(t, "admin")).toBe(true);
      expect(canTick(t, "manager")).toBe(owner === "manager");
      expect(canTick(t, "starter")).toBe(owner === "starter");
    }
  });
});

describe("probation", () => {
  it("is summarised only from recorded outcomes, latest first", () => {
    expect(probationSummary(plan("a", { probation: false }))).toBe("No probation");
    expect(probationSummary(plan("a", { decisions: [] }))).toBe("In probation · no outcome recorded");
    const d = (revision: number, outcome: "passed" | "extended", next: string | null) => ({ id: `d${revision}`, revision, outcome, decided_on: "2026-12-18", next_review_on: next, recorded_by_name: "A", created_at: "" });
    expect(probationSummary(plan("a", { decisions: [d(1, "extended", "2027-01-18")] }))).toBe("Extended on 18/12/2026 · next review 18/01/2027");
    expect(probationSummary(plan("a", { decisions: [d(1, "extended", "2027-01-18"), d(2, "passed", null)] }))).toBe("Passed on 18/12/2026");
  });
  it("overdue reviews and finished tasks never produce an outcome", () => {
    const p = plan("a", { tasks: [task("t", { completed_at: "x", completed_by_name: "A" })], reviews: [review("r", "2026-01-01", "2026-01-01")], decisions: [] });
    expect(probationSummary(p)).toBe("In probation · no outcome recorded");
  });
  it("checks an outcome before sending", () => {
    const ok = { outcome: "passed", decidedOn: "2026-12-18", next: "" };
    expect(checkDecision(ok, "2026-12-14", TODAY)).toBeNull();
    expect(checkDecision({ ...ok, outcome: "" }, "2026-12-14", TODAY)).toMatch(/outcome/);
    expect(checkDecision({ ...ok, decidedOn: "2026-12-22" }, "2026-12-14", TODAY)).toMatch(/future/);
    expect(checkDecision({ ...ok, decidedOn: "2026-12-13" }, "2026-12-14", TODAY)).toMatch(/before the start/);
    expect(checkDecision({ outcome: "extended", decidedOn: "2026-12-18", next: "" }, "2026-12-14", TODAY)).toMatch(/next review date/);
    expect(checkDecision({ outcome: "extended", decidedOn: "2026-12-18", next: "2026-12-18" }, "2026-12-14", TODAY)).toMatch(/after/);
    expect(checkDecision({ outcome: "extended", decidedOn: "2026-12-18", next: "2028-01-01" }, "2026-12-14", TODAY)).toMatch(/within a year/);
    expect(checkDecision({ outcome: "extended", decidedOn: "2026-12-18", next: "2027-01-18" }, "2026-12-14", TODAY)).toBeNull();
  });
  it("checks held dates, review dates and tasks", () => {
    expect(checkHeld("2026-12-21", "2026-12-14", TODAY)).toBeNull();
    expect(checkHeld("2026-12-22", "2026-12-14", TODAY)).toMatch(/future/);
    expect(checkHeld("2026-12-13", "2026-12-14", TODAY)).toMatch(/before/);
    expect(checkReview({ label: "Week 4", due: "2026-12-13" }, "2026-12-14")).toMatch(/before/);
    expect(checkReview({ label: " ", due: "2027-01-11" }, "2026-12-14")).toMatch(/name/);
    expect(checkReview({ label: "Week 4", due: "2027-01-11" }, "2026-12-14")).toBeNull();
    expect(checkTask({ title: " ", due: TODAY }, "2026-12-14")).toMatch(/what needs doing/);
    expect(checkTask({ title: "x".repeat(161), due: TODAY }, "2026-12-14")).toMatch(/160/);
    expect(checkTask({ title: "Laptop", due: "2026-09-01" }, "2026-12-14")).toMatch(/within 90 days/);
    expect(checkTask({ title: "Laptop", due: "2026-12-11" }, "2026-12-14")).toBeNull();
  });
});

describe("reading what the database returned", () => {
  const raw = {
    role: "manager", me: "m1",
    plans: [{ id: "p1", employee_id: "e1", full_name: "Sam", job_title: "Planner", active: true, start_date: "2026-12-14", probation: true, version: 2,
      tasks: [{ id: "t1", stage: "day_one", category: "equipment", title: "Laptop", owner: "manager", due_on: "2026-12-14", completed_at: null, completed_by_name: null, version: 1 }, { id: "bad", stage: "nope", owner: "manager", due_on: "2026-12-14" }],
      reviews: [{ id: "r1", label: "Week 4", due_on: "2027-01-11", held_on: null, version: 1 }],
      decisions: [{ id: "d1", revision: 1, outcome: "passed", decided_on: "2026-12-18" }], events: [{ action: "decision_recorded", detail: "passed", actor_name: "A", created_at: "" }] }],
    mine: { id: "p9", start_date: "2026-12-01", tasks: [{ id: "t9", stage: "day_one", category: "policies", title: "Read", owner: "starter", due_on: "2026-12-01", version: 1 }, { id: "t8", stage: "day_one", category: "policies", title: "HR task", owner: "hr", due_on: "2026-12-01", version: 1 }], reviews: [] },
  };
  it("keeps valid rows, drops malformed ones", () => {
    const d = parseStarters(raw);
    expect(d.role).toBe("manager");
    expect(d.plans[0]?.tasks.map((t) => t.id)).toEqual(["t1"]);
    expect(d.plans[0]?.reviews[0]?.due_on).toBe("2027-01-11");
  });
  it("never keeps outcomes or history for anyone but an Owner/Admin, even if they were sent", () => {
    const d = parseStarters(raw);
    expect(d.plans[0]).not.toHaveProperty("decisions");
    expect(d.plans[0]).not.toHaveProperty("events");
    expect(parseStarters({ ...raw, role: "admin" }).plans[0]?.decisions).toHaveLength(1);
  });
  it("a person's own list holds starter tasks only", () => {
    expect(parseStarters(raw).mine?.tasks.map((t) => t.id)).toEqual(["t9"]);
  });
  it("nothing usable reads as no access and no plans", () => {
    expect(parseStarters(null)).toEqual({ role: "none", me: null, plans: [], mine: null });
    expect(parseStarters({ role: "owner", plans: "x" })).toEqual({ role: "none", me: null, plans: [], mine: null });
  });
  it("words history plainly", () => {
    expect(eventText({ action: "task_completed", detail: "Laptop", actor_name: "A", created_at: "" })).toBe("Task completed: Laptop");
    expect(eventText({ action: "decision_recorded", detail: "extended", actor_name: "A", created_at: "" })).toBe("Probation outcome recorded: Extended");
    expect(eventText({ action: "plan_started", detail: "", actor_name: "A", created_at: "" })).toBe("Plan started");
  });
});

describe("start date wording", () => {
  it("says starts before the day and started from the day itself", () => {
    expect(startText("2026-12-28", "2026-12-21")).toBe("starts 28/12/2026");
    expect(startText("2026-12-21", "2026-12-21")).toBe("started 21/12/2026");
    expect(startText("2026-12-01", "2026-12-21", true)).toBe("Started 01/12/2026");
    expect(startText("2027-01-04", "2026-12-21", true)).toBe("Starts 04/01/2027");
  });
});
