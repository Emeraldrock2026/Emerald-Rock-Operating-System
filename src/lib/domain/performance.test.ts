import { describe, expect, it } from "vitest";
import {
  AGENDAS, MEETING_TYPES, activeGoals, carriedForward, commitments, focusMeeting, goalOverdue, goalProblems, hasUpcoming, isOverdue, linkedTrainingText, meetingProblem,
  overviewRows, ownerLabel, parseOverview, parsePerson, recordSharingText, reviewEditing, sharingText, suggestNextCheckIn, type GoalForm, type MeetingAction,
} from "./performance";

const today = "2026-12-21";
const act = (id: string, meeting: string, owner: "employee" | "manager", due: string | null, done = false): MeetingAction => ({ id, check_in_id: meeting, description: id, owner, due_on: due, done, done_on: null, version: 1 });

describe("agendas", () => {
  it("offers the four conversations with the timings Dan asked for", () => {
    expect(MEETING_TYPES.map((t) => [AGENDAS[t].label, AGENDAS[t].minutes])).toEqual([["Regular check-in", 15], ["Development and career conversation", 30], ["Quick support conversation", 10], ["Quarterly review", 45]]);
  });
  it("suggested step timings add up to the length of each conversation", () => {
    for (const t of MEETING_TYPES) expect(AGENDAS[t].steps.reduce((n, s) => n + s.minutes, 0)).toBe(AGENDAS[t].minutes);
  });
  it("follows the agreed order for each conversation", () => {
    expect(AGENDAS.check_in.steps.map((s) => s.title)).toEqual(["How's your week?", "Wins", "Workload and blockers", "What can I take off your plate?", "Agree next steps"]);
    expect(AGENDAS.development.steps.map((s) => s.title)).toEqual(["Aspirations", "Strengths", "Next experience or mentoring", "Support"]);
    expect(AGENDAS.support.steps.map((s) => s.title)).toEqual(["What would help today?", "Options", "Agreement"]);
    expect(AGENDAS.quarterly_review.steps.map((s) => s.title)).toEqual(["Your reflection first", "Recognise impact, with examples", "Two-way feedback", "Growth and commitments"]);
    expect(AGENDAS.quarterly_review.steps[2]!.prompts.join(" ")).toContain("do differently");
  });
  it("never asks for a score, a rating or anything medical", () => {
    const all = JSON.stringify(AGENDAS).toLowerCase();
    for (const word of ["score", "rating", "rate ", "out of 10", "health", "medical", "sick"]) expect(all).not.toContain(word);
  });
});

describe("who can see it", () => {
  const employee = { id: "e", full_name: "Ann Lee", job_title: "", active: true };
  it("names the line manager before anything is typed", () => {
    expect(sharingText({ viewer: "self", employee, manager: { id: "m", full_name: "Sam Roy" } })).toBe("New conversations and reviews are seen by you, Sam Roy (line manager) and Owner/Admins. Nobody else can see them, and a later line manager is not given them.");
    expect(sharingText({ viewer: "manager", employee, manager: { id: "m", full_name: "Sam Roy" } })).toContain("seen by Ann Lee, you as line manager and Owner/Admins");
  });
  it("says plainly when there is no line manager", () => {
    expect(sharingText({ viewer: "self", employee, manager: null })).toBe("New conversations and reviews are seen by you and Owner/Admins only. You have no line manager set, so no manager is included.");
  });
  it("earlier records are never described as shared with a manager", () => {
    expect(recordSharingText({ shared: false, shared_name: null }, "Ann Lee", "self")).toBe("Seen by you and Owner/Admins only. No line manager can open it.");
    expect(recordSharingText({ shared: true, shared_name: "Sam Roy" }, "Ann Lee", "admin")).toBe("Seen by Ann Lee, Sam Roy (line manager) and Owner/Admins.");
    expect(recordSharingText({ shared: false, shared_name: "Sam Roy" }, "Ann Lee", "self")).toContain("Sam Roy, who is no longer the line manager and can no longer open it");
  });
});

describe("commitments", () => {
  const actions = [act("a1", "m1", "employee", "2026-12-30"), act("a2", "m1", "manager", "2026-12-10"), act("a3", "m2", "employee", null), act("a4", "m1", "employee", "2026-12-01", true)];
  it("brings forward open actions from other conversations without copying them", () => {
    expect(carriedForward(actions, "m2").map((a) => a.id)).toEqual(["a2", "a1"]);
    expect(carriedForward(actions, "m1").map((a) => a.id)).toEqual(["a3"]);
  });
  it("shows both sides' open commitments, including the manager's support", () => {
    const c = commitments(actions);
    expect(c.employee.map((a) => a.id)).toEqual(["a1", "a3"]);
    expect(c.manager.map((a) => a.id)).toEqual(["a2"]);
  });
  it("only open actions past their date are overdue", () => {
    expect(isOverdue(actions[1]!, today)).toBe(true);
    expect(isOverdue(actions[0]!, today)).toBe(false);
    expect(isOverdue(actions[3]!, today)).toBe(false);
    expect(isOverdue(actions[2]!, today)).toBe(false);
  });
  it("names the owner from the viewer's side", () => {
    expect(ownerLabel("employee", "Ann Lee", "self")).toBe("Me");
    expect(ownerLabel("manager", "Ann Lee", "self")).toBe("My manager (support)");
    expect(ownerLabel("employee", "Ann Lee", "manager")).toBe("Ann Lee");
    expect(ownerLabel("manager", "Ann Lee", "admin")).toBe("Manager (support)");
  });
});

describe("dates", () => {
  const m = (id: string, date: string, status: "scheduled" | "held" | "cancelled") => ({ id, meeting_type: "check_in" as const, scheduled_for: date, status, held_on: null, notes: "", version: 1, shared: false, shared_name: null });
  it("opens the next scheduled conversation, else the most recent", () => {
    expect(focusMeeting([m("a", "2026-12-01", "held"), m("b", "2027-01-05", "scheduled"), m("c", "2026-12-28", "scheduled")], today)?.id).toBe("c");
    expect(focusMeeting([m("a", "2026-12-01", "held"), m("b", "2026-12-10", "cancelled"), m("c", "2026-11-01", "held")], today)?.id).toBe("a");
    expect(focusMeeting([], today)).toBeNull();
  });
  it("suggests the next check-in two weeks on, never at a weekend", () => {
    expect(suggestNextCheckIn("2026-12-21")).toBe("2027-01-04");
    expect(suggestNextCheckIn("2026-12-19")).toBe("2027-01-04");
    expect(suggestNextCheckIn("2026-12-20")).toBe("2027-01-04");
    expect(suggestNextCheckIn("2026-12-23")).toBe("2027-01-06");
  });
  it("knows whether another conversation is already booked", () => {
    expect(hasUpcoming([m("a", "2026-12-28", "scheduled")], today)).toBe(true);
    expect(hasUpcoming([m("a", "2026-12-28", "scheduled")], today, "a")).toBe(false);
    expect(hasUpcoming([m("a", "2026-12-20", "scheduled"), m("b", "2026-12-28", "cancelled")], today)).toBe(false);
  });
  it("checks a new conversation before it is sent", () => {
    expect(meetingProblem("check_in", "2026-12-28", today)).toBeNull();
    expect(meetingProblem("appraisal", "2026-12-28", today)).toBe("Choose the kind of conversation.");
    expect(meetingProblem("check_in", "", today)).toBe("Choose a date.");
    expect(meetingProblem("check_in", "2024-01-01", today)).toBe("That date is more than a year ago.");
  });
});

describe("reviews", () => {
  it("the person owns their reflection; the manager or Owner/Admin owns feedback", () => {
    expect(reviewEditing("open", "self")).toEqual({ reflection: true, feedback: false });
    expect(reviewEditing("completed", "self")).toEqual({ reflection: false, feedback: false });
    expect(reviewEditing("open", "manager")).toEqual({ reflection: false, feedback: true });
    expect(reviewEditing("completed", "admin")).toEqual({ reflection: false, feedback: true });
  });
});

describe("development objectives", () => {
  const base: GoalForm = { objective: "Lead a programme review", success_measure: "Two reviews led and signed off", target_on: "2027-03-31", support_needed: "", progress_note: "", status: "in_progress" };
  it("a live objective needs what, a measure and a date", () => {
    expect(goalProblems(base)).toEqual([]);
    expect(goalProblems({ ...base, objective: " ", success_measure: "", target_on: "" })).toEqual(["Say what the objective is.", "Say how you will know it has been achieved.", "Give a target date."]);
    expect(goalProblems({ ...base, target_on: "soon" })).toEqual(["The target date isn't a valid date."]);
  });
  it("a paused or dropped objective can be saved without a measure or date", () => {
    expect(goalProblems({ ...base, success_measure: "", target_on: "", status: "paused" })).toEqual([]);
    expect(goalProblems({ ...base, success_measure: "", target_on: "", status: "dropped" })).toEqual([]);
  });
  it("only live objectives past their date are overdue", () => {
    expect(goalOverdue({ status: "in_progress", target_on: "2026-12-20" }, today)).toBe(true);
    expect(goalOverdue({ status: "in_progress", target_on: today }, today)).toBe(false);
    expect(goalOverdue({ status: "achieved", target_on: "2026-01-01" }, today)).toBe(false);
    expect(goalOverdue({ status: "not_started", target_on: null }, today)).toBe(false);
  });
  it("linked training follows the training matrix rules and is never treated as awarded", () => {
    const t = { id: "t", title: "NEC4", kind: "certification", status: "planned", completed_on: null, expires_on: null };
    expect(linkedTrainingText(t, today)).toBe("Certificate: NEC4 · In progress");
    expect(linkedTrainingText({ ...t, status: "in_progress" }, today)).toBe("Certificate: NEC4 · In progress");
    expect(linkedTrainingText({ ...t, status: "completed", completed_on: "2025-01-01", expires_on: "2026-12-01" }, today)).toBe("Certificate: NEC4 · Expired (expires 01/12/2026)");
    expect(linkedTrainingText({ ...t, status: "completed", completed_on: "2025-01-01" }, today)).toBe("Certificate: NEC4 · No expiry date");
    expect(linkedTrainingText({ ...t, kind: "course", status: "completed", completed_on: "2025-01-01", expires_on: "2028-01-01" }, today)).toBe("Course: NEC4 · In date (expires 01/01/2028)");
  });
});

describe("reading what the database returns", () => {
  it("drops rows it cannot read and keeps unknown kinds as a regular check-in", () => {
    const p = parsePerson({ viewer: "manager", today, employee: { id: "e", full_name: "Ann", job_title: "Planner", active: true }, manager: { id: "m", full_name: "Sam" },
      meetings: [{ id: "c1", meeting_type: "weird", scheduled_for: "2026-12-28", status: "scheduled", notes: "", version: 2, shared: true, shared_name: "Sam" }, { id: "", scheduled_for: "2026-12-28", status: "scheduled" }, { id: "c2", scheduled_for: "x", status: "held" }],
      actions: [{ id: "a", check_in_id: "c1", description: "d", owner: "manager", done: false, version: 1 }, { id: "b" }],
      reviews: [{ id: "r", review_year: 2026, review_quarter: 4, status: "completed", version: 3 }], plan: null,
      goals: [{ id: "g", objective: "o", status: "nonsense", version: 1, training: { id: "t", title: "T", kind: "course", status: "planned" } }], training: [] })!;
    expect(p.meetings).toHaveLength(1); expect(p.meetings[0]!.meeting_type).toBe("check_in"); expect(p.actions).toHaveLength(1);
    expect(p.reviews[0]!.status).toBe("completed"); expect(p.goals[0]!.status).toBe("not_started"); expect(p.goals[0]!.training?.title).toBe("T"); expect(p.plan).toBeNull();
    expect(activeGoals(p.goals)).toHaveLength(1);
    expect(parsePerson({ viewer: "stranger", employee: { id: "e" } })).toBeNull();
    expect(parsePerson(null)).toBeNull();
  });
});

describe("the overview", () => {
  const o = parseOverview({ scope: "reports", today, me: "m", people: [
    { id: "p1", full_name: "Bea", job_title: "", manager_name: "Sam", scheduled: [{ id: "c", date: "2027-01-04", type: "check_in" }], last_held: "2026-12-07", actions: [], goals: [{ status: "in_progress", target_on: "2027-02-01" }], review: "open" },
    { id: "p2", full_name: "Ann", job_title: "", manager_name: "Sam", scheduled: [{ id: "c", date: "2026-12-14", type: "development" }], last_held: null,
      actions: [{ id: "a", description: "x", owner: "manager", due_on: "2026-12-10" }, { id: "b", description: "y", owner: "employee", due_on: null }], goals: [{ status: "in_progress", target_on: "2026-12-01" }, { status: "achieved", target_on: "2026-01-01" }], review: null },
    { id: "p3", full_name: "Cy", job_title: "", scheduled: [{ id: "c", date: "2026-12-28", type: "check_in" }], actions: [], goals: [] },
    { id: "" },
  ] });
  const rows = overviewRows(o, today);
  it("puts people who need something first, then by next meeting", () => { expect(rows.map((r) => r.person.full_name)).toEqual(["Ann", "Cy", "Bea"]); });
  it("a passed scheduled date is missed, not the next meeting", () => {
    expect(rows[0]).toMatchObject({ next: null, missed: 1, openEmployee: 1, openManager: 1, overdue: 1, goalsActive: 1, goalsOverdue: 1, needsAttention: true });
    expect(rows[2]).toMatchObject({ next: { date: "2027-01-04", type: "check_in" }, missed: 0, overdue: 0, goalsActive: 1, goalsOverdue: 0, needsAttention: false });
  });
  it("treats an unknown scope as nothing to show", () => { expect(parseOverview({ scope: "everyone" }).scope).toBe("none"); expect(parseOverview(null).people).toEqual([]); });
});
