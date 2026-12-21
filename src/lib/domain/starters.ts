import { addDays, formatDateGB, isDateOnly, type DateOnly } from "./dates";

/**
 * Employee onboarding and probation rules for the screen. The database decides who may read and change what
 * (employee_onboarding() and its checked actions); this only arranges what came back and checks forms before sending.
 * Nothing here decides a probation outcome, and nothing here is client onboarding.
 */
export const STAGES = ["before_start", "day_one", "first_week", "follow_up"] as const;
export type Stage = (typeof STAGES)[number];
export const STAGE_LABEL: Record<Stage, string> = { before_start: "Before start", day_one: "Day one", first_week: "First week", follow_up: "Follow-up" };

export const OWNERS = ["hr", "manager", "starter"] as const;
export type Owner = (typeof OWNERS)[number];
export const OWNER_LABEL: Record<Owner, string> = { hr: "HR/admin", manager: "Manager", starter: "Starter" };

export const CATEGORIES = ["equipment", "software_access", "induction", "policies", "training_review", "role_expectations", "other"] as const;
export type Category = (typeof CATEGORIES)[number];
export const CATEGORY_LABEL: Record<Category, string> = {
  equipment: "Equipment", software_access: "Software access", induction: "Induction", policies: "Policies",
  training_review: "Training review", role_expectations: "Role expectations", other: "Other",
};

export const OUTCOMES = ["passed", "extended", "unsuccessful"] as const;
export type Outcome = (typeof OUTCOMES)[number];
export const OUTCOME_LABEL: Record<Outcome, string> = { passed: "Passed", extended: "Extended", unsuccessful: "Unsuccessful" };

/** A suggestion only: the weeks can be changed or probation switched off when the plan is started. */
export const DEFAULT_REVIEW_WEEKS = [4, 8, 12] as const;
export const DEFAULT_WEEKS_TEXT = DEFAULT_REVIEW_WEEKS.join(", ");

export interface StarterTask { id: string; stage: Stage; category: Category; title: string; owner: Owner; due_on: DateOnly; completed_at: string | null; completed_by_name: string | null; version: number }
export interface StarterReview { id: string; label: string; due_on: DateOnly; held_on: DateOnly | null; version: number }
export interface StarterDecision { id: string; revision: number; outcome: Outcome; decided_on: DateOnly; next_review_on: DateOnly | null; recorded_by_name: string; created_at: string }
export interface StarterEvent { action: string; detail: string; actor_name: string; created_at: string }
export interface StarterPlan {
  id: string; employee_id: string; full_name: string; job_title: string; active: boolean; start_date: DateOnly; probation: boolean; version: number;
  tasks: StarterTask[]; reviews: StarterReview[];
  /** Present only for Owner/Admins: the database leaves these out for everyone else. */
  decisions?: StarterDecision[]; events?: StarterEvent[];
}
export interface MyStarterPlan { id: string; start_date: DateOnly; tasks: StarterTask[]; reviews: StarterReview[] }
export type StarterRole = "admin" | "manager" | "none";
export interface StartersData { role: StarterRole; me: string | null; plans: StarterPlan[]; mine: MyStarterPlan | null }

const isIn = <T extends string>(list: readonly T[], v: unknown): v is T => typeof v === "string" && (list as readonly string[]).includes(v);
const rec = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const date = (v: unknown): DateOnly | null => (typeof v === "string" && isDateOnly(v) ? v : null);

function parseTask(v: unknown): StarterTask[] {
  const r = rec(v); const due = date(r?.["due_on"]);
  if (!r || !due || !str(r["id"]) || !isIn(STAGES, r["stage"]) || !isIn(OWNERS, r["owner"])) return [];
  const done = str(r["completed_at"]) || null;
  return [{ id: str(r["id"]), stage: r["stage"], category: isIn(CATEGORIES, r["category"]) ? r["category"] : "other", title: str(r["title"]), owner: r["owner"], due_on: due,
    completed_at: done, completed_by_name: done ? str(r["completed_by_name"]) || "Unknown" : null, version: Number(r["version"]) || 1 }];
}
function parseReview(v: unknown): StarterReview[] {
  const r = rec(v); const due = date(r?.["due_on"]);
  if (!r || !due || !str(r["id"])) return [];
  return [{ id: str(r["id"]), label: str(r["label"]) || "Probation review", due_on: due, held_on: date(r["held_on"]), version: Number(r["version"]) || 1 }];
}
function parseDecision(v: unknown): StarterDecision[] {
  const r = rec(v); const on = date(r?.["decided_on"]);
  if (!r || !on || !isIn(OUTCOMES, r["outcome"])) return [];
  return [{ id: str(r["id"]), revision: Number(r["revision"]) || 0, outcome: r["outcome"], decided_on: on, next_review_on: date(r["next_review_on"]), recorded_by_name: str(r["recorded_by_name"]), created_at: str(r["created_at"]) }];
}

/** Reads what employee_onboarding() returned. Anything malformed is dropped rather than guessed. */
export function parseStarters(raw: unknown): StartersData {
  const j = rec(raw);
  const role: StarterRole = j && isIn(["admin", "manager", "none"] as const, j["role"]) ? j["role"] : "none";
  const plans = arr(j?.["plans"]).flatMap((v): StarterPlan[] => {
    const p = rec(v); const start = date(p?.["start_date"]);
    if (!p || !start || !str(p["id"]) || !str(p["employee_id"])) return [];
    return [{
      id: str(p["id"]), employee_id: str(p["employee_id"]), full_name: str(p["full_name"]), job_title: str(p["job_title"]), active: p["active"] !== false,
      start_date: start, probation: p["probation"] === true, version: Number(p["version"]) || 1,
      tasks: arr(p["tasks"]).flatMap(parseTask), reviews: arr(p["reviews"]).flatMap(parseReview),
      ...(role === "admin" ? { decisions: arr(p["decisions"]).flatMap(parseDecision), events: arr(p["events"]).flatMap((e) => { const x = rec(e); return x ? [{ action: str(x["action"]), detail: str(x["detail"]), actor_name: str(x["actor_name"]), created_at: str(x["created_at"]) }] : []; }) } : {}),
    }];
  });
  const m = rec(j?.["mine"]); const mineStart = date(m?.["start_date"]);
  const mine = m && mineStart ? { id: str(m["id"]), start_date: mineStart, tasks: arr(m["tasks"]).flatMap(parseTask).filter((t) => t.owner === "starter"), reviews: arr(m["reviews"]).flatMap(parseReview) } : null;
  return { role, me: str(j?.["me"]) || null, plans, mine };
}

/** Whole days from `from` to `to`; negative when `to` is earlier. */
export function daysBetween(from: DateOnly, to: DateOnly): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}
const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;
export function dueText(due: DateOnly, today: DateOnly): string {
  const n = daysBetween(today, due);
  return n < 0 ? `${days(-n)} overdue` : n === 0 ? "Due today" : `Due in ${days(n)}`;
}

/** "4, 8, 12" → [4, 8, 12]. One to six different whole weeks from 1 to 104, as the database requires. */
export function parseReviewWeeks(text: string): { weeks: number[] } | { problem: string } {
  const parts = text.split(/[\s,]+/).filter(Boolean);
  if (parts.length === 0) return { problem: "Enter the review weeks, such as 4, 8, 12, or untick probation." };
  if (!parts.every((p) => /^\d{1,3}$/.test(p))) return { problem: "Review weeks are whole numbers separated by commas, such as 4, 8, 12." };
  const weeks = parts.map(Number);
  if (weeks.some((w) => w < 1 || w > 104)) return { problem: "Each review week must be between 1 and 104." };
  if (new Set(weeks).size !== weeks.length) return { problem: "Each review week can only be listed once." };
  if (weeks.length > 6) return { problem: "Use up to six review weeks. More dates can be added to the plan afterwards." };
  return { weeks: [...weeks].sort((a, b) => a - b) };
}
export function suggestReviewDates(start: DateOnly, weeks: readonly number[]): { week: number; date: DateOnly }[] {
  return weeks.map((week) => ({ week, date: addDays(start, week * 7) }));
}

export interface StartForm { start: string; probation: boolean; weeksText: string }
/** Checks the start form; returns what to send, or what is wrong in plain words. */
export function checkStart(f: StartForm, today: DateOnly): { start: DateOnly; probation: boolean; weeks: number[] } | { problem: string } {
  if (!isDateOnly(f.start)) return { problem: "Choose the start date." };
  if (f.start > addDays(today, 730)) return { problem: "The start date can't be more than two years ahead." };
  if (f.start < "2000-01-01") return { problem: "Check the start date." };
  if (!f.probation) return { start: f.start, probation: false, weeks: [] };
  const w = parseReviewWeeks(f.weeksText);
  return "problem" in w ? w : { start: f.start, probation: true, weeks: w.weeks };
}

/** "started 01/12/2026" once the day has come, "starts 01/12/2026" before it, so a plan made ahead never reads as if the person is already here. */
export const startText = (start: DateOnly, today: DateOnly, capital = false): string => {
  const w = start > today ? "starts" : "started";
  return `${capital ? w[0]!.toUpperCase() + w.slice(1) : w} ${formatDateGB(start)}`;
};

export type TaskState = "done" | "overdue" | "open";
export const taskState = (t: StarterTask, today: DateOnly): TaskState => (t.completed_at ? "done" : t.due_on < today ? "overdue" : "open");
export type ReviewState = "held" | "overdue" | "upcoming";
export const reviewState = (r: StarterReview, today: DateOnly): ReviewState => (r.held_on ? "held" : r.due_on < today ? "overdue" : "upcoming");

export interface Progress { done: number; total: number; percent: number; overdue: number; next: StarterTask | null }
/** Progress over the tasks given. Next due is the earliest task not yet done, overdue ones first by date. */
export function planProgress(tasks: readonly StarterTask[], today: DateOnly): Progress {
  const open = tasks.filter((t) => !t.completed_at).sort((a, b) => a.due_on.localeCompare(b.due_on));
  const done = tasks.length - open.length;
  return { done, total: tasks.length, percent: tasks.length ? Math.round((done / tasks.length) * 100) : 0, overdue: open.filter((t) => t.due_on < today).length, next: open[0] ?? null };
}
export const nextReview = (reviews: readonly StarterReview[]): StarterReview | null =>
  [...reviews].filter((r) => !r.held_on).sort((a, b) => a.due_on.localeCompare(b.due_on))[0] ?? null;

export function byStage(tasks: readonly StarterTask[]): { stage: Stage; label: string; tasks: StarterTask[] }[] {
  return STAGES.map((stage) => ({ stage, label: STAGE_LABEL[stage], tasks: tasks.filter((t) => t.stage === stage) })).filter((g) => g.tasks.length > 0);
}

/** Mirrors the database: HR/admin any task, the line manager manager tasks, the starter their own. The database still checks. */
export function canTick(t: StarterTask, as: "admin" | "manager" | "starter"): boolean {
  return as === "admin" || t.owner === as;
}

export type PlanStatus = "attention" | "open" | "complete";
/** Needs attention when a task or a review date is overdue; complete when every task is done and no review date is outstanding. */
export function planStatus(p: { tasks: readonly StarterTask[]; reviews: readonly StarterReview[] }, today: DateOnly): PlanStatus {
  const prog = planProgress(p.tasks, today);
  if (prog.overdue > 0 || p.reviews.some((r) => reviewState(r, today) === "overdue")) return "attention";
  return prog.done === prog.total && !p.reviews.some((r) => !r.held_on) ? "complete" : "open";
}
export const STATUS_LABEL: Record<PlanStatus, string> = { attention: "Needs attention", open: "In progress", complete: "Complete" };
const RANK: Record<PlanStatus, number> = { attention: 0, open: 1, complete: 2 };
/** Plans needing attention first, then in progress by what is due soonest, then complete; names break ties. */
export function sortPlans<T extends StarterPlan>(plans: readonly T[], today: DateOnly): T[] {
  const key = (p: T) => { const n = planProgress(p.tasks, today).next?.due_on; const r = nextReview(p.reviews)?.due_on; return [n, r].filter(Boolean).sort()[0] ?? "9999-12-31"; };
  return [...plans].sort((a, b) => RANK[planStatus(a, today)] - RANK[planStatus(b, today)] || key(a).localeCompare(key(b)) || a.full_name.localeCompare(b.full_name) || a.id.localeCompare(b.id));
}

/** Owner/Admin only: where probation stands, from recorded outcomes alone. Nothing is inferred from dates or tasks. */
export function probationSummary(p: StarterPlan): string {
  if (!p.probation) return "No probation";
  const last = [...(p.decisions ?? [])].sort((a, b) => b.revision - a.revision)[0];
  if (!last) return "In probation · no outcome recorded";
  return `${OUTCOME_LABEL[last.outcome]} on ${formatDateGB(last.decided_on)}${last.next_review_on ? ` · next review ${formatDateGB(last.next_review_on)}` : ""}`;
}

export function checkTask(f: { title: string; due: string }, start: DateOnly): string | null {
  const t = f.title.trim();
  if (!t) return "Say what needs doing.";
  if (t.length > 160) return "Keep the task to 160 characters.";
  if (!isDateOnly(f.due)) return "Choose the due date.";
  if (f.due < addDays(start, -90) || f.due > addDays(start, 730)) return "The due date must be within 90 days before and two years after the start date.";
  return null;
}
export function checkReview(f: { label: string; due: string }, start: DateOnly): string | null {
  const l = f.label.trim();
  if (!l) return "Give the review a name.";
  if (l.length > 80) return "Keep the name to 80 characters.";
  if (!isDateOnly(f.due)) return "Choose the review date.";
  if (f.due < start) return "A review can't be before the start date.";
  return null;
}
export function checkHeld(heldOn: string, start: DateOnly, today: DateOnly): string | null {
  if (!isDateOnly(heldOn)) return "Choose the date the review was held.";
  if (heldOn > today) return "The date held can't be in the future.";
  if (heldOn < start) return "The date held can't be before the start date.";
  return null;
}
export function checkDecision(f: { outcome: string; decidedOn: string; next: string }, start: DateOnly, today: DateOnly): string | null {
  if (!isIn(OUTCOMES, f.outcome)) return "Choose the outcome.";
  if (!isDateOnly(f.decidedOn)) return "Choose the date of the decision.";
  if (f.decidedOn > today) return "The decision date can't be in the future.";
  if (f.decidedOn < start) return "The decision date can't be before the start date.";
  if (f.outcome === "extended") {
    if (!isDateOnly(f.next)) return "An extension needs the next review date.";
    if (f.next <= f.decidedOn) return "The next review must be after the decision date.";
    if (f.next > addDays(f.decidedOn, 366)) return "The next review must be within a year of the decision.";
  }
  return null;
}

const EVENT: Record<string, string> = {
  plan_started: "Plan started", task_added: "Task added", task_changed: "Task changed", task_removed: "Task removed", task_completed: "Task completed", task_reopened: "Task reopened",
  review_added: "Review date added", review_changed: "Review date changed", review_removed: "Review date removed", review_held: "Review recorded as held", review_held_cleared: "Review held date cleared",
  probation_on: "Probation switched on", probation_off: "Probation switched off", decision_recorded: "Probation outcome recorded",
};
export function eventText(e: StarterEvent): string {
  const what = EVENT[e.action] ?? "Changed";
  const detail = e.action === "decision_recorded" ? (isIn(OUTCOMES, e.detail) ? OUTCOME_LABEL[e.detail] : "") : e.detail;
  return detail ? `${what}: ${detail}` : what;
}
