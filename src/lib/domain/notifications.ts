import { addDays, formatDateGB, type DateOnly } from "./dates";
import type { ApprovalSummary } from "./approvals";
import type { OpenSheet } from "./home";

/**
 * In-app notifications. Nothing is stored: each one is worked out from the person's own live records, so it
 * disappears as soon as the thing behind it is done. No emails or push messages are sent.
 * Inputs are always the signed-in person's own rows (the database returns nothing else) plus the approval counts
 * the database says they may decide.
 */
export const TRAINING_WARNING_DAYS = 30;

export interface ActionRow { id: string; description: string; owner: string; due_on: DateOnly | null; done: boolean }
export interface TrainingRow { id: string; title: string; status: string; expires_on: DateOnly | null }

export type NotificationKind = "timesheet_returned" | "timesheet_draft" | "action" | "training" | "approve_leave" | "approve_time" | "flag" | "library_approval" | "library_ack" | "library_review" | "budget";
export type Urgency = "overdue" | "soon" | "open";
export type NotificationLink =
  | { to: "time"; week: DateOnly }
  | { to: "space"; section: "check-ins" | "training" }
  | { to: "approvals" }
  | { to: "library" }
  /** Finance, project financials: only ever produced for an Owner/Admin with Commercial on. */
  | { to: "finance"; project: string };

export interface Notification {
  /** Unique per underlying record, so the same thing is never listed twice. */
  key: string;
  kind: NotificationKind;
  title: string;
  detail: string;
  urgency: Urgency;
  /** The date that drives the reminder, when there is one. */
  date: DateOnly | null;
  link: NotificationLink;
}

const dayNumber = (d: DateOnly) => Date.parse(`${d}T00:00:00Z`) / 86_400_000;
export const daysBetween = (from: DateOnly, to: DateOnly) => Math.round(dayNumber(to) - dayNumber(from));
const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

/** The person's own open check-in actions: overdue first, then by due date, then those with no date. */
export function actionNotifications(rows: readonly ActionRow[], today: DateOnly): Notification[] {
  return rows.filter((a) => !a.done && a.owner === "employee").map((a): Notification => {
    const late = a.due_on ? daysBetween(a.due_on, today) : 0;
    const detail = !a.due_on ? "No due date set"
      : late > 0 ? `Overdue by ${days(late)} · was due ${formatDateGB(a.due_on)}`
      : late === 0 ? `Due today · ${formatDateGB(a.due_on)}`
      : `Due in ${days(-late)} · ${formatDateGB(a.due_on)}`;
    return { key: `action:${a.id}`, kind: "action", title: a.description.trim(), detail, urgency: a.due_on && late > 0 ? "overdue" : a.due_on && late >= -7 ? "soon" : "open", date: a.due_on, link: { to: "space", section: "check-ins" } };
  }).sort(byDate);
}

const sameTitle = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Training that has expired or expires within 30 days. Cancelled records and records with no expiry are left out,
 * and so is a record that has been renewed: a completed record of the same title with a later known expiry date.
 * A same-title record with no expiry date is not a renewal, because nothing shows it is still valid.
 */
export function trainingNotifications(rows: readonly TrainingRow[], today: DateOnly): Notification[] {
  const limit = addDays(today, TRAINING_WARNING_DAYS);
  const renewed = (t: TrainingRow) => rows.some((o) => o.id !== t.id && o.status === "completed" && sameTitle(o.title, t.title) && o.expires_on !== null && o.expires_on > t.expires_on!);
  return rows.filter((t) => t.expires_on && t.status !== "cancelled" && t.expires_on <= limit && !renewed(t)).map((t): Notification => {
    const left = daysBetween(today, t.expires_on!);
    const detail = left < 0 ? `Expired ${days(-left)} ago · ${formatDateGB(t.expires_on!)}`
      : left === 0 ? `Expires today · ${formatDateGB(t.expires_on!)}`
      : `Expires in ${days(left)} · ${formatDateGB(t.expires_on!)}`;
    return { key: `training:${t.id}`, kind: "training", title: t.title.trim(), detail, urgency: left < 0 ? "overdue" : "soon", date: t.expires_on, link: { to: "space", section: "training" } };
  }).sort(byDate);
}

/** The person's own returned and draft timesheets, returned first, oldest week first. */
export function timesheetNotifications(sheets: readonly OpenSheet[]): Notification[] {
  const of = (status: "returned" | "draft") => sheets.filter((s) => s.status === status).sort((a, b) => a.week_start.localeCompare(b.week_start)).map((s): Notification => ({
    key: `timesheet:${s.week_start}`, kind: status === "returned" ? "timesheet_returned" : "timesheet_draft",
    title: status === "returned" ? "Timesheet returned to you" : "Draft timesheet not yet submitted",
    detail: `Week of ${formatDateGB(s.week_start)}${status === "returned" && s.return_reason?.trim() ? ` · ${s.return_reason.trim()}` : ""}`,
    urgency: status === "returned" ? "overdue" : "open", date: s.week_start, link: { to: "time", week: s.week_start },
  }));
  return [...of("returned"), ...of("draft")];
}

/** One alert per kind for things waiting on this person's decision; none for people who cannot approve. */
export function approvalNotifications(summary: ApprovalSummary | null | undefined): Notification[] {
  if (!summary?.approver) return [];
  const one = (kind: "approve_time" | "approve_leave", n: number, single: string, plural: string): Notification[] => n > 0 ? [{
    key: kind, kind, title: `${n} ${n === 1 ? single : plural} waiting for your decision`, detail: "Open Approvals to decide", urgency: "open", date: null, link: { to: "approvals" },
  }] : [];
  return [...one("approve_time", summary.timesheets, "timesheet is", "timesheets are"), ...one("approve_leave", summary.leave, "leave request is", "leave requests are")];
}

function byDate(a: Notification, b: Notification): number {
  if (a.date && b.date) return a.date.localeCompare(b.date) || a.key.localeCompare(b.key);
  if (a.date) return -1;
  if (b.date) return 1;
  return a.key.localeCompare(b.key);
}

export interface NotificationInput {
  today: DateOnly;
  sheets?: readonly OpenSheet[] | undefined;
  actions?: readonly ActionRow[] | undefined;
  training?: readonly TrainingRow[] | undefined;
  summary?: ApprovalSummary | null | undefined;
  /** Open flags raised to this person by the people they currently line manage. */
  flagsOpen?: number | undefined;
  /** Library items waiting on this person, as counted by the database. */
  library?: { approvals: number; acknowledgements: number; reviews: number } | null | undefined;
  /** Budget warnings, already worked out from finance figures the database only gives an Owner/Admin with Commercial on. */
  budget?: readonly Notification[] | undefined;
}

/** One alert for flags raised to this person as a line manager; the flags themselves are listed on Notifications. */
export function flagNotifications(open: number | undefined): Notification[] {
  return open && open > 0 ? [{ key: "flags", kind: "flag", title: `${open} ${open === 1 ? "issue" : "issues"} flagged to you by your team`, detail: "Open Notifications to read and resolve", urgency: "open", date: null, link: { to: "approvals" } }] : [];
}

/** One alert per kind for Library documents waiting on this person; the Library's Approvals tab lists them. */
export function libraryNotifications(l: NotificationInput["library"]): Notification[] {
  if (!l) return [];
  const one = (kind: "library_approval" | "library_ack" | "library_review", n: number, single: string, plural: string, urgency: Urgency): Notification[] => n > 0 ? [{
    key: kind, kind, title: `${n} ${n === 1 ? single : plural}`, detail: "Open the Library to deal with it", urgency, date: null, link: { to: "library" },
  }] : [];
  return [...one("library_approval", l.approvals, "Library document is waiting for your decision", "Library documents are waiting for your decision", "open"),
    ...one("library_ack", l.acknowledgements, "Library document to read and acknowledge", "Library documents to read and acknowledge", "open"),
    ...one("library_review", l.reviews, "Library document is due for review", "Library documents are due for review", "soon")];
}

/** Everything for one person, most pressing group first, with no record listed twice. */
export function buildNotifications(i: NotificationInput): Notification[] {
  const all = [...timesheetNotifications(i.sheets ?? []), ...approvalNotifications(i.summary), ...flagNotifications(i.flagsOpen), ...libraryNotifications(i.library), ...(i.budget ?? []), ...actionNotifications(i.actions ?? [], i.today), ...trainingNotifications(i.training ?? [], i.today)];
  const seen = new Set<string>();
  return all.filter((n) => (seen.has(n.key) ? false : (seen.add(n.key), true)));
}

/** The number shown beside the menu item: items, with approvals counted individually rather than as one alert. */
export function notificationCount(list: readonly Notification[], summary: ApprovalSummary | null | undefined, flagsOpen = 0): number {
  const personal = list.filter((n) => n.kind !== "approve_leave" && n.kind !== "approve_time" && n.kind !== "flag").length;
  return personal + (summary?.approver ? summary.timesheets + summary.leave : 0) + Math.max(0, flagsOpen);
}

export interface ReminderRow { kind: "action" | "training"; count: number; text: string; detail: string; urgency: Urgency; section: "check-ins" | "training" }

/** My Day keeps reminders short: one line for open check-in actions and one for training, each naming the most pressing date. */
export function reminderRows(list: readonly Notification[]): ReminderRow[] {
  const rows: ReminderRow[] = [];
  const actions = list.filter((n) => n.kind === "action");
  if (actions.length) {
    const overdue = actions.filter((a) => a.urgency === "overdue").length;
    const first = actions[0]!;
    rows.push({ kind: "action", count: actions.length, section: "check-ins", urgency: overdue ? "overdue" : first.urgency,
      text: `${actions.length} open check-in ${actions.length === 1 ? "action" : "actions"}${overdue ? ` · ${overdue} overdue` : ""}`,
      detail: actions.length === 1 ? `${first.title} · ${first.detail}` : `Next: ${first.title} · ${first.detail}` });
  }
  const training = list.filter((n) => n.kind === "training");
  if (training.length) {
    const expired = training.filter((t) => t.urgency === "overdue").length;
    const soon = training.length - expired;
    const first = training[0]!;
    rows.push({ kind: "training", count: training.length, section: "training", urgency: expired ? "overdue" : "soon",
      text: [expired ? `${expired} training ${expired === 1 ? "record has" : "records have"} expired` : "", soon ? `${soon} ${expired ? "more " : "training "}${soon === 1 ? "expires" : "expire"} within ${TRAINING_WARNING_DAYS} days` : ""].filter(Boolean).join(" · "),
      detail: training.length === 1 ? `${first.title} · ${first.detail}` : `First: ${first.title} · ${first.detail}` });
  }
  return rows;
}

export interface MyManager { name: string; approveLeave: boolean; approveTimesheets: boolean; active: boolean }

export function parseMyManager(json: unknown): MyManager | null {
  if (!json || typeof json !== "object" || Array.isArray(json)) return null;
  const o = json as Record<string, unknown>;
  const name = typeof o["name"] === "string" ? o["name"].trim() : "";
  return name ? { name, approveLeave: o["approve_leave"] === true, approveTimesheets: o["approve_timesheets"] === true, active: o["active"] !== false } : null;
}

/** Plain sentence about who decides the person's leave and time. Timesheets are mentioned only while Time is on. */
export function managerSentence(m: MyManager | null, timeOn: boolean): string {
  if (!m) return "No line manager is assigned to you. An Owner/Admin decides your leave and time.";
  const what = [m.approveLeave ? "leave" : "", m.approveTimesheets && timeOn ? "timesheets" : ""].filter(Boolean);
  if (!m.active) return `Your line manager is ${m.name}, who is currently inactive. An Owner/Admin decides your leave and time.`;
  return what.length ? `Your line manager is ${m.name}. They can decide your ${what.join(" and ")}; an Owner/Admin can too.` : `Your line manager is ${m.name}. An Owner/Admin decides your leave and time.`;
}

const DECISIONS: readonly NotificationKind[] = ["approve_leave", "approve_time", "flag", "library_approval"];
const URGENCY_ORDER: Record<Urgency, number> = { overdue: 0, soon: 1, open: 2 };
/**
 * The Action Centre order: things waiting on this person's decision first, then their own items by urgency.
 * It only reorders the real list; it never adds, counts or invents an item.
 */
export function actionCentreItems(list: readonly Notification[]): Notification[] {
  const rank = (n: Notification) => (DECISIONS.includes(n.kind) ? 0 : 1 + URGENCY_ORDER[n.urgency]);
  return list.map((n, i) => ({ n, i })).sort((a, b) => rank(a.n) - rank(b.n) || a.i - b.i).map((x) => x.n);
}
