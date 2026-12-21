import { addDays, formatDateGB, isDateOnly, weekdayIndex, type DateOnly } from "./dates";
import { CELL_LABEL, cellFor } from "./training-matrix";

/**
 * Performance & development: conversation agendas, shared commitments, quarterly reviews and the personal development plan.
 * The database decides who may read and write (migration 0099); this file reads what came back, words it and holds the
 * agendas. Agendas are suggestions for a friendly, efficient conversation. Prompts are optional, nothing personal has to be
 * shared, and nothing here scores or rates anyone.
 */
export type MeetingType = "check_in" | "development" | "support" | "quarterly_review";
export interface AgendaStep { title: string; minutes: number; prompts: string[] }
export interface Agenda { type: MeetingType; label: string; minutes: number; summary: string; steps: AgendaStep[] }

export const AGENDAS: Record<MeetingType, Agenda> = {
  check_in: {
    type: "check_in", label: "Regular check-in", minutes: 15, summary: "A short catch-up on the week, the workload and what would help.",
    steps: [
      { title: "How's your week?", minutes: 2, prompts: ["How are things going this week?"] },
      { title: "Wins", minutes: 3, prompts: ["What has gone well since we last spoke?", "Anything you are pleased with?"] },
      { title: "Workload and blockers", minutes: 4, prompts: ["Is the workload about right?", "Is anything in your way or unclear?"] },
      { title: "What can I take off your plate?", minutes: 3, prompts: ["What could I pick up, move or unblock for you?"] },
      { title: "Agree next steps", minutes: 3, prompts: ["What will each of us do before next time?", "When shall we catch up next?"] },
    ],
  },
  development: {
    type: "development", label: "Development and career conversation", minutes: 30, summary: "Time to talk about where you would like to go and how to get there.",
    steps: [
      { title: "Aspirations", minutes: 8, prompts: ["What kind of work would you like more of?", "Where would you like to be in a year or two?"] },
      { title: "Strengths", minutes: 7, prompts: ["What do you do well and enjoy?", "What do others come to you for?"] },
      { title: "Next experience or mentoring", minutes: 8, prompts: ["Which project, task or person would stretch you next?", "Would a mentor or some shadowing help?"] },
      { title: "Support", minutes: 7, prompts: ["What support, time or training would make this possible?", "What shall we add to your development plan?"] },
    ],
  },
  support: {
    type: "support", label: "Quick support conversation", minutes: 10, summary: "An ad hoc chat when something would help today.",
    steps: [
      { title: "What would help today?", minutes: 4, prompts: ["What is on your mind?", "What would make today easier?"] },
      { title: "Options", minutes: 3, prompts: ["What could we try?", "Who else could help?"] },
      { title: "Agreement", minutes: 3, prompts: ["What have we agreed, and who does what?"] },
    ],
  },
  quarterly_review: {
    type: "quarterly_review", label: "Quarterly review", minutes: 45, summary: "A look back over the quarter and ahead to the next, starting with your own view.",
    steps: [
      { title: "Your reflection first", minutes: 10, prompts: ["How do you feel the quarter went?", "What are you most proud of?"] },
      { title: "Recognise impact, with examples", minutes: 10, prompts: ["Which pieces of work made a difference, and to whom?"] },
      { title: "Two-way feedback", minutes: 10, prompts: ["What should we keep doing?", "What could I, as your manager, do differently?"] },
      { title: "Growth and commitments", minutes: 15, prompts: ["What would you like to develop next quarter?", "What will each of us commit to?"] },
    ],
  },
};
export const MEETING_TYPES: readonly MeetingType[] = ["check_in", "development", "support", "quarterly_review"];
export const isMeetingType = (v: unknown): v is MeetingType => typeof v === "string" && (MEETING_TYPES as readonly string[]).includes(v);
export const MEETING_STATUS: Record<string, string> = { scheduled: "Scheduled", held: "Held", cancelled: "Cancelled" };
export const NOTES_MAX = 2000;

export type PerfViewer = "self" | "admin" | "manager";
export interface Meeting { id: string; meeting_type: MeetingType; scheduled_for: DateOnly; status: "scheduled" | "held" | "cancelled"; held_on: DateOnly | null; notes: string; version: number; shared: boolean; shared_name: string | null }
export interface MeetingAction { id: string; check_in_id: string; description: string; owner: "employee" | "manager"; due_on: DateOnly | null; done: boolean; done_on: DateOnly | null; version: number }
export interface Review { id: string; review_year: number; review_quarter: number; status: "open" | "completed"; employee_reflection: string; upward_feedback: string; manager_feedback: string; agreed_goals: string; version: number; shared: boolean; shared_name: string | null }
export interface LinkedTraining { id: string; title: string; kind: string; status: string; completed_on: DateOnly | null; expires_on: DateOnly | null }
export type GoalStatus = "not_started" | "in_progress" | "achieved" | "paused" | "dropped";
export interface Goal { id: string; objective: string; success_measure: string; target_on: DateOnly | null; support_needed: string; progress_note: string; status: GoalStatus; version: number; training: LinkedTraining | null }
export interface PersonPerformance {
  viewer: PerfViewer; today: DateOnly | null; employee: { id: string; full_name: string; job_title: string; active: boolean };
  manager: { id: string; full_name: string } | null; meetings: Meeting[]; actions: MeetingAction[]; reviews: Review[];
  plan: { direction: string; next_steps: string; version: number } | null; goals: Goal[]; training: { id: string; title: string; kind: string; status: string }[];
}
export const GOAL_STATUS: Record<GoalStatus, string> = { not_started: "Not started", in_progress: "In progress", achieved: "Achieved", paused: "Paused", dropped: "No longer pursuing" };
const GOAL_STATUSES = Object.keys(GOAL_STATUS) as GoalStatus[];

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const day = (v: unknown): DateOnly | null => (typeof v === "string" && isDateOnly(v) ? v : null);
const num = (v: unknown, d = 1): number => (typeof v === "number" && Number.isFinite(v) ? v : d);

export function parsePerson(raw: unknown): PersonPerformance | null {
  const o = obj(raw); const e = obj(o["employee"]); const viewer = o["viewer"];
  if (!str(e["id"]) || (viewer !== "self" && viewer !== "admin" && viewer !== "manager")) return null;
  const m = obj(o["manager"]); const p = o["plan"] ? obj(o["plan"]) : null;
  return {
    viewer, today: day(o["today"]),
    employee: { id: str(e["id"]), full_name: str(e["full_name"]), job_title: str(e["job_title"]), active: e["active"] === true },
    manager: str(m["id"]) ? { id: str(m["id"]), full_name: str(m["full_name"]) } : null,
    meetings: arr(o["meetings"]).flatMap((x): Meeting[] => {
      const r = obj(x); const id = str(r["id"]); const d = day(r["scheduled_for"]); const s = r["status"];
      if (!id || !d || (s !== "scheduled" && s !== "held" && s !== "cancelled")) return [];
      return [{ id, meeting_type: isMeetingType(r["meeting_type"]) ? r["meeting_type"] : "check_in", scheduled_for: d, status: s, held_on: day(r["held_on"]), notes: str(r["notes"]), version: num(r["version"]), shared: r["shared"] === true, shared_name: str(r["shared_name"]) || null }];
    }),
    actions: arr(o["actions"]).flatMap((x): MeetingAction[] => {
      const r = obj(x); const id = str(r["id"]); const c = str(r["check_in_id"]);
      if (!id || !c) return [];
      return [{ id, check_in_id: c, description: str(r["description"]), owner: r["owner"] === "manager" ? "manager" : "employee", due_on: day(r["due_on"]), done: r["done"] === true, done_on: day(r["done_on"]), version: num(r["version"]) }];
    }),
    reviews: arr(o["reviews"]).flatMap((x): Review[] => {
      const r = obj(x); const id = str(r["id"]);
      if (!id) return [];
      return [{ id, review_year: num(r["review_year"], 0), review_quarter: num(r["review_quarter"], 0), status: r["status"] === "completed" ? "completed" : "open", employee_reflection: str(r["employee_reflection"]), upward_feedback: str(r["upward_feedback"]),
        manager_feedback: str(r["manager_feedback"]), agreed_goals: str(r["agreed_goals"]), version: num(r["version"]), shared: r["shared"] === true, shared_name: str(r["shared_name"]) || null }];
    }),
    plan: p ? { direction: str(p["direction"]), next_steps: str(p["next_steps"]), version: num(p["version"]) } : null,
    goals: arr(o["goals"]).flatMap((x): Goal[] => {
      const r = obj(x); const id = str(r["id"]); const t = r["training"] ? obj(r["training"]) : null; const s = r["status"];
      if (!id) return [];
      return [{ id, objective: str(r["objective"]), success_measure: str(r["success_measure"]), target_on: day(r["target_on"]), support_needed: str(r["support_needed"]), progress_note: str(r["progress_note"]),
        status: GOAL_STATUSES.includes(s as GoalStatus) ? (s as GoalStatus) : "not_started", version: num(r["version"]),
        training: t && str(t["id"]) ? { id: str(t["id"]), title: str(t["title"]), kind: str(t["kind"]), status: str(t["status"]), completed_on: day(t["completed_on"]), expires_on: day(t["expires_on"]) } : null }];
    }),
    training: arr(o["training"]).flatMap((x) => { const r = obj(x); return str(r["id"]) ? [{ id: str(r["id"]), title: str(r["title"]), kind: str(r["kind"]), status: str(r["status"]) }] : []; }),
  };
}

// ---------- Who can see it, said before anything is typed ----------
/** For something about to be created: named people only, and never a guess when there is no line manager. */
export function sharingText(p: Pick<PersonPerformance, "viewer" | "employee" | "manager">): string {
  const who = p.viewer === "self" ? "you" : p.employee.full_name;
  if (!p.manager) return `New conversations and reviews are seen by ${who} and Owner/Admins only. ${p.viewer === "self" ? "You have" : `${p.employee.full_name} has`} no line manager set, so no manager is included.`;
  const mgr = p.viewer === "manager" ? "you as line manager" : `${p.manager.full_name} (line manager)`;
  return `New conversations and reviews are seen by ${who}, ${mgr} and Owner/Admins. Nobody else can see them, and a later line manager is not given them.`;
}
/** For one existing conversation or review. */
export function recordSharingText(r: { shared: boolean; shared_name: string | null }, employeeName: string, viewer: PerfViewer): string {
  const who = viewer === "self" ? "you" : employeeName;
  if (r.shared) return `Seen by ${who}, ${viewer === "manager" ? "you as line manager" : `${r.shared_name ?? "the line manager"} (line manager)`} and Owner/Admins.`;
  if (r.shared_name) return `Seen by ${who} and Owner/Admins. It was shared with ${r.shared_name}, who is no longer the line manager and can no longer open it.`;
  return `Seen by ${who} and Owner/Admins only. No line manager can open it.`;
}
export const NOTES_HINT = "Keep notes short and about work. Please don't record medical or other sensitive personal details here.";

// ---------- Commitments ----------
const byDue = (a: MeetingAction, b: MeetingAction) => (a.due_on ?? "9999").localeCompare(b.due_on ?? "9999") || a.id.localeCompare(b.id);
/** Open actions agreed in other conversations, shown when preparing this one. The same actions, never copies. */
export function carriedForward(actions: readonly MeetingAction[], meetingId: string): MeetingAction[] {
  return actions.filter((a) => !a.done && a.check_in_id !== meetingId).sort(byDue);
}
/** Both sides' open commitments, so each can see what the other has promised. */
export function commitments(actions: readonly MeetingAction[]): { employee: MeetingAction[]; manager: MeetingAction[] } {
  const open = actions.filter((a) => !a.done).sort(byDue);
  return { employee: open.filter((a) => a.owner === "employee"), manager: open.filter((a) => a.owner === "manager") };
}
export const isOverdue = (a: Pick<MeetingAction, "done" | "due_on">, today: DateOnly): boolean => !a.done && !!a.due_on && a.due_on < today;
export function ownerLabel(owner: "employee" | "manager", employeeName: string, viewer: PerfViewer): string {
  if (owner === "employee") return viewer === "self" ? "Me" : employeeName;
  return viewer === "self" ? "My manager (support)" : "Manager (support)";
}

/** The conversation to open first: the next scheduled one, else the most recent. */
export function focusMeeting(meetings: readonly Meeting[], today: DateOnly): Meeting | null {
  const upcoming = meetings.filter((m) => m.status === "scheduled" && m.scheduled_for >= today).sort((a, b) => a.scheduled_for.localeCompare(b.scheduled_for) || a.id.localeCompare(b.id))[0];
  if (upcoming) return upcoming;
  return [...meetings].filter((m) => m.status !== "cancelled").sort((a, b) => b.scheduled_for.localeCompare(a.scheduled_for) || a.id.localeCompare(b.id))[0] ?? null;
}
/** A suggested date for the next check-in: two weeks on, moved to Monday when that lands on a weekend. Only a suggestion. */
export function suggestNextCheckIn(from: DateOnly): DateOnly {
  const d = addDays(from, 14); const w = weekdayIndex(d);
  return w >= 5 ? addDays(d, 7 - w) : d;
}
export const hasUpcoming = (meetings: readonly Meeting[], today: DateOnly, exceptId?: string): boolean => meetings.some((m) => m.id !== exceptId && m.status === "scheduled" && m.scheduled_for >= today);
export function meetingProblem(type: string, date: string, today: DateOnly): string | null {
  if (!isMeetingType(type)) return "Choose the kind of conversation.";
  if (!isDateOnly(date)) return "Choose a date.";
  if (date < addDays(today, -366)) return "That date is more than a year ago.";
  return null;
}

// ---------- Reviews ----------
export const reviewLabel = (r: Pick<Review, "review_year" | "review_quarter">): string => `Q${r.review_quarter} ${r.review_year}`;
/** The person owns their reflection and their feedback for their manager; the manager or another Owner/Admin owns feedback. */
export function reviewEditing(status: "open" | "completed", viewer: PerfViewer): { reflection: boolean; feedback: boolean } {
  return { reflection: viewer === "self" && status === "open", feedback: viewer !== "self" };
}

// ---------- Development plan ----------
export const activeGoals = (goals: readonly Goal[]): Goal[] => goals.filter((g) => g.status === "not_started" || g.status === "in_progress");
export const goalOverdue = (g: Pick<Goal, "status" | "target_on">, today: DateOnly): boolean => (g.status === "not_started" || g.status === "in_progress") && !!g.target_on && g.target_on < today;
export interface GoalForm { objective: string; success_measure: string; target_on: string; support_needed: string; progress_note: string; status: string }
/** A SMART objective says what, how success is measured and by when. Support and progress are optional. */
export function goalProblems(f: GoalForm): string[] {
  const out: string[] = [];
  if (!f.objective.trim()) out.push("Say what the objective is.");
  else if (f.objective.trim().length > 300) out.push("Keep the objective to 300 characters.");
  if (!GOAL_STATUSES.includes(f.status as GoalStatus)) out.push("Choose a status.");
  const live = f.status !== "dropped" && f.status !== "paused";
  if (live && !f.success_measure.trim()) out.push("Say how you will know it has been achieved.");
  if (f.success_measure.length > 500) out.push("Keep the success measure to 500 characters.");
  if (live && !f.target_on) out.push("Give a target date.");
  else if (f.target_on && !isDateOnly(f.target_on)) out.push("The target date isn't a valid date.");
  if (f.support_needed.length > 500) out.push("Keep the support needed to 500 characters.");
  if (f.progress_note.length > 1000) out.push("Keep the progress note to 1,000 characters.");
  return out;
}
/** A linked course or certificate, described by the same rules as the training matrix. The link never changes the training record. */
export function linkedTrainingText(t: LinkedTraining, today: DateOnly): string {
  const state = cellFor([{ id: t.id, employee_id: "", kind: t.kind, title: t.title, status: t.status, completed_on: t.completed_on, expires_on: t.expires_on }], today).state;
  const kind = t.kind === "certification" ? "Certificate" : "Course";
  if (state === "none") return `${kind}: ${t.title} · Not yet completed`;
  return `${kind}: ${t.title} · ${CELL_LABEL[state]}${t.expires_on && (state === "expired" || state === "due_soon" || state === "current") ? ` (expires ${formatDateGB(t.expires_on)})` : ""}`;
}

// ---------- Overview ----------
export type OverviewScope = "all" | "reports" | "none";
export interface OverviewPerson {
  id: string; full_name: string; job_title: string; manager_name: string | null;
  scheduled: { id: string; date: DateOnly; type: MeetingType }[]; last_held: DateOnly | null;
  actions: { id: string; description: string; owner: "employee" | "manager"; due_on: DateOnly | null }[];
  goals: { status: GoalStatus; target_on: DateOnly | null }[]; review: "open" | "completed" | null;
}
export interface Overview { scope: OverviewScope; today: DateOnly | null; me: string | null; people: OverviewPerson[] }
export function parseOverview(raw: unknown): Overview {
  const o = obj(raw); const s = o["scope"];
  return {
    scope: s === "all" || s === "reports" ? s : "none", today: day(o["today"]), me: str(o["me"]) || null,
    people: arr(o["people"]).flatMap((x): OverviewPerson[] => {
      const r = obj(x); const id = str(r["id"]);
      if (!id) return [];
      return [{
        id, full_name: str(r["full_name"]), job_title: str(r["job_title"]), manager_name: str(r["manager_name"]) || null, last_held: day(r["last_held"]),
        scheduled: arr(r["scheduled"]).flatMap((y) => { const m = obj(y); const d = day(m["date"]); return d && str(m["id"]) ? [{ id: str(m["id"]), date: d, type: isMeetingType(m["type"]) ? m["type"] : ("check_in" as MeetingType) }] : []; }),
        actions: arr(r["actions"]).flatMap((y) => { const a = obj(y); return str(a["id"]) ? [{ id: str(a["id"]), description: str(a["description"]), owner: a["owner"] === "manager" ? ("manager" as const) : ("employee" as const), due_on: day(a["due_on"]) }] : []; }),
        goals: arr(r["goals"]).flatMap((y) => { const g = obj(y); return GOAL_STATUSES.includes(g["status"] as GoalStatus) ? [{ status: g["status"] as GoalStatus, target_on: day(g["target_on"]) }] : []; }),
        review: r["review"] === "open" || r["review"] === "completed" ? r["review"] : null,
      }];
    }),
  };
}
export interface PersonSummary {
  person: OverviewPerson; next: { date: DateOnly; type: MeetingType } | null; missed: number;
  openEmployee: number; openManager: number; overdue: number; goalsActive: number; goalsOverdue: number; needsAttention: boolean;
}
/** Next meeting and outstanding commitments for one person. A scheduled date that has passed counts as missed, not as next. */
export function summarisePerson(p: OverviewPerson, today: DateOnly): PersonSummary {
  const next = p.scheduled.filter((m) => m.date >= today).sort((a, b) => a.date.localeCompare(b.date))[0] ?? null;
  const missed = p.scheduled.filter((m) => m.date < today).length;
  const overdue = p.actions.filter((a) => a.due_on && a.due_on < today).length;
  const goalsActive = p.goals.filter((g) => g.status === "not_started" || g.status === "in_progress").length;
  const goalsOverdue = p.goals.filter((g) => goalOverdue(g, today)).length;
  return { person: p, next: next ? { date: next.date, type: next.type } : null, missed, openEmployee: p.actions.filter((a) => a.owner === "employee").length, openManager: p.actions.filter((a) => a.owner === "manager").length,
    overdue, goalsActive, goalsOverdue, needsAttention: !next || missed > 0 || overdue > 0 };
}
/** People who need something first (no next meeting, a missed date or an overdue commitment), then by next meeting date, then name. */
export function overviewRows(o: Overview, today: DateOnly): PersonSummary[] {
  return o.people.map((p) => summarisePerson(p, today)).sort((a, b) => Number(b.needsAttention) - Number(a.needsAttention)
    || (a.next?.date ?? "9999").localeCompare(b.next?.date ?? "9999") || a.person.full_name.localeCompare(b.person.full_name) || a.person.id.localeCompare(b.person.id));
}
export function overviewScopeText(scope: OverviewScope): string {
  if (scope === "all") return "Every active person. As an Owner/Admin you see all recorded conversations and commitments.";
  if (scope === "reports") return "Your current direct reports only, with the conversations, commitments and reviews shared with you as their line manager.";
  return "You have no direct reports. Your own conversations, reviews and development plan are in My Space.";
}
