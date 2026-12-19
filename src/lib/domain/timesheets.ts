import { addDays, formatDateGB, isDateOnly, weekdayIndex, type DateOnly } from "./dates";

/**
 * Weekly timesheet rules. The database enforces the same rules (migration 0039);
 * these mirror them for the screen and are tested beside this file.
 * Planned = hours copied from the resource plan. Actual = hours the person records.
 * Approved = actual hours an Owner/Admin has accepted; only approved time reaches the client worklog.
 */
export type TimesheetStatus = "draft" | "submitted" | "approved" | "returned";
export type LineKind = "project_chargeable" | "project_non_chargeable" | "internal";
export type TimesheetAction = "save" | "submit" | "recall" | "approve" | "return";

export const STATUS_LABEL: Record<TimesheetStatus, string> = {
  draft: "Draft",
  submitted: "Awaiting approval",
  approved: "Approved",
  returned: "Returned for changes",
};

export const KIND_LABEL: Record<LineKind, string> = {
  project_chargeable: "Project – chargeable",
  project_non_chargeable: "Project – non-chargeable",
  internal: "Internal",
};

export const INTERNAL_CATEGORIES = {
  admin: "Administration",
  business_development: "Business development",
  training: "Training and development",
  management: "Management",
  leave: "Leave and absence",
  other: "Other internal",
} as const;
export type InternalCategory = keyof typeof INTERNAL_CATEGORIES;
export const isInternalCategory = (v: string): v is InternalCategory => v in INTERNAL_CATEGORIES;

export interface TimesheetLine {
  /** Stored id, or null for a line not saved yet. */
  id: string | null;
  work_date: DateOnly;
  kind: LineKind;
  project_id: string | null;
  internal_category: string | null;
  /** Hours from the resource plan when the draft was generated; null for lines added by hand. */
  planned_hours: number | null;
  actual_hours: number;
  /** True when the line came from the plan: its project and date are fixed and it cannot be removed. */
  from_plan: boolean;
  private_note: string;
  client_narrative: string;
  /** Optional short label for the kind of work, such as "Programme review". */
  activity: string;
}

export function isWeekStart(date: string): boolean {
  return isDateOnly(date) && weekdayIndex(date) === 0;
}

/** The person can change lines only while the sheet is a draft or has been returned. */
export function isEditable(status: TimesheetStatus): boolean {
  return status === "draft" || status === "returned";
}

const TRANSITIONS: Record<Exclude<TimesheetAction, "save">, { from: readonly TimesheetStatus[]; to: TimesheetStatus }> = {
  submit: { from: ["draft", "returned"], to: "submitted" },
  recall: { from: ["submitted"], to: "draft" },
  approve: { from: ["submitted"], to: "approved" },
  return: { from: ["submitted"], to: "returned" },
};

/** Status after an action, or null when the action isn't allowed. Approved sheets never change. */
export function nextStatus(status: TimesheetStatus, action: TimesheetAction): TimesheetStatus | null {
  if (action === "save") return isEditable(status) ? status : null;
  const t = TRANSITIONS[action];
  return t.from.includes(status) ? t.to : null;
}

/** Hours typed by a person: 0 to 24, at most two decimal places. Blank counts as 0. */
export function parseTimesheetHours(text: string): { ok: true; hours: number } | { ok: false; error: string } {
  const s = text.trim().replace(",", ".");
  if (s === "") return { ok: true, hours: 0 };
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(s)) return { ok: false, error: "Enter hours as a number, for example 7.5." };
  const hours = Number(s);
  if (hours > 24) return { ok: false, error: "A day can't have more than 24 hours." };
  return { ok: true, hours };
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Problems that stop a save. Empty when the lines can be stored. */
export function lineProblems(lines: readonly TimesheetLine[], weekStart: DateOnly): string[] {
  const out = new Set<string>();
  const last = addDays(weekStart, 6);
  const perDay = new Map<string, number>();
  for (const l of lines) {
    if (!isDateOnly(l.work_date) || l.work_date < weekStart || l.work_date > last) out.add("Every line needs a date in this week.");
    if (!(l.actual_hours >= 0 && l.actual_hours <= 24) || round2(l.actual_hours) !== l.actual_hours) out.add("Hours must be between 0 and 24, with at most two decimal places.");
    if (l.kind === "internal") {
      if (l.project_id || !l.internal_category || !isInternalCategory(l.internal_category)) out.add("Choose a category for each internal line.");
    } else if (!l.project_id || l.internal_category) {
      out.add("Choose a project for each project line.");
    }
    perDay.set(l.work_date, (perDay.get(l.work_date) ?? 0) + (Number.isFinite(l.actual_hours) ? l.actual_hours : 0));
  }
  for (const [date, total] of perDay) {
    if (round2(total) > 24 && isDateOnly(date)) out.add(`${formatDateGB(date)} has more than 24 hours.`);
  }
  return [...out];
}

/** Problems that stop a submission (on top of lineProblems). */
export function submitProblems(lines: readonly TimesheetLine[]): string[] {
  const out: string[] = [];
  if (!lines.some((l) => l.actual_hours > 0)) out.push("Record some hours before submitting.");
  if (lines.some((l) => l.kind === "project_chargeable" && l.actual_hours > 0 && l.client_narrative.trim() === "")) {
    out.push("Add a client narrative to every chargeable line with hours.");
  }
  return out;
}

export interface WeekTotals {
  days: { date: DateOnly; planned: number; actual: number }[];
  planned: number;
  actual: number;
  chargeable: number;
  nonChargeable: number;
  /** Internal time other than leave. */
  internal: number;
  /** Leave and absence: recorded so the week adds up, but not work and never project time. */
  leave: number;
  /** Actual hours less leave. */
  worked: number;
}

export function weekTotals(lines: readonly TimesheetLine[], weekStart: DateOnly): WeekTotals {
  const days = Array.from({ length: 7 }, (_, i) => ({ date: addDays(weekStart, i), planned: 0, actual: 0 }));
  const t: WeekTotals = { days, planned: 0, actual: 0, chargeable: 0, nonChargeable: 0, internal: 0, leave: 0, worked: 0 };
  for (const l of lines) {
    const day = days.find((d) => d.date === l.work_date);
    if (!day) continue;
    day.planned += l.planned_hours ?? 0;
    day.actual += l.actual_hours;
    t.planned += l.planned_hours ?? 0;
    t.actual += l.actual_hours;
    if (l.kind === "project_chargeable") t.chargeable += l.actual_hours;
    else if (l.kind === "project_non_chargeable") t.nonChargeable += l.actual_hours;
    else if (l.internal_category === "leave") t.leave += l.actual_hours;
    else t.internal += l.actual_hours;
  }
  for (const d of days) { d.planned = round2(d.planned); d.actual = round2(d.actual); }
  t.planned = round2(t.planned); t.actual = round2(t.actual);
  t.chargeable = round2(t.chargeable); t.nonChargeable = round2(t.nonChargeable); t.internal = round2(t.internal);
  t.leave = round2(t.leave); t.worked = round2(t.actual - t.leave);
  return t;
}

/** A second line for the same day and work, so hours can be divided. Planned hours stay on the original. */
export function splitLine(line: TimesheetLine): TimesheetLine {
  return { ...line, id: null, planned_hours: null, from_plan: false, actual_hours: 0, private_note: "", client_narrative: "" };
}

/** One row of the weekly grid: the same type, project or category, and activity. */
export const rowKey = (l: Pick<TimesheetLine, "kind" | "project_id" | "internal_category" | "activity">): string =>
  `${l.kind}|${l.project_id ?? l.internal_category ?? ""}|${l.activity.trim().toLowerCase()}`;

const sameWork = (a: TimesheetLine, b: TimesheetLine) =>
  a.work_date === b.work_date && (a.kind === "internal" ? b.kind === "internal" && a.internal_category === b.internal_category : b.kind !== "internal" && a.project_id === b.project_id);

/**
 * Lines to add when copying last week: each line with hours moves on seven days, keeping its work, activity and hours.
 * A day that already has that project or category (planned work brought in, or typed already) is left alone, so nothing is doubled.
 * Notes are not copied: they describe a particular day.
 */
export function copyLastWeek(current: readonly TimesheetLine[], last: readonly TimesheetLine[]): TimesheetLine[] {
  const out: TimesheetLine[] = [];
  for (const l of last) {
    if (!(l.actual_hours > 0)) continue;
    const next: TimesheetLine = { ...l, id: null, work_date: addDays(l.work_date, 7), planned_hours: null, from_plan: false, private_note: "", client_narrative: "" };
    if (current.some((c) => sameWork(c, next)) || out.some((c) => sameWork(c, next) && c.activity === next.activity)) continue;
    out.push(next);
  }
  return out;
}

/**
 * The earliest week, looking back up to `lookback` weeks from this week, that still needs the person: no timesheet yet,
 * a draft, or one returned for changes. Weeks before their first timesheet are not counted. null = nothing outstanding.
 */
export function nextOutstandingWeek(sheets: readonly { week_start: DateOnly; status: TimesheetStatus }[], thisWeek: DateOnly, lookback = 12): DateOnly | null {
  const by = new Map(sheets.map((s) => [s.week_start, s.status]));
  const first = sheets.reduce<DateOnly | null>((m, s) => (m === null || s.week_start < m ? s.week_start : m), null);
  for (let i = lookback; i >= 0; i--) {
    const w = addDays(thisWeek, -7 * i);
    if (first !== null && w < first) continue;
    if (first === null && i > 0) continue;
    const st = by.get(w);
    if (st === undefined || st === "draft" || st === "returned") return w;
  }
  return null;
}

/** Only lines added by hand can be removed; planned lines are set to 0 hours so the plan stays visible. */
export function canRemoveLine(line: TimesheetLine): boolean {
  return !line.from_plan;
}

export type ApprovalRoute = "approve" | "self_approve" | "needs_other_admin";

/**
 * Who may approve. Approving your own time is allowed only for a solo founder
 * (no other active Owner/Admin) and must be confirmed with a reason, which is audited.
 */
export function approvalRoute(isOwnSheet: boolean, otherActiveAdmins: number): ApprovalRoute {
  if (!isOwnSheet) return "approve";
  return otherActiveAdmins > 0 ? "needs_other_admin" : "self_approve";
}

export interface WorklogRow {
  work_date: DateOnly;
  project_reference: string;
  project_name: string;
  client_name: string | null;
  person: string;
  chargeable: boolean;
  hours: number;
  client_narrative: string;
}

export const WORKLOG_HEADERS = ["Date", "Project reference", "Project", "Client", "Person", "Chargeable", "Hours", "Narrative"] as const;

/** Client worklog cells: approved time only, never private notes or rates. */
export function worklogCsvRows(rows: readonly WorklogRow[]): (string | number | boolean | null)[][] {
  return rows.map((r) => [formatDateGB(r.work_date), r.project_reference, r.project_name, r.client_name ?? "", r.person, r.chargeable, r.hours, r.client_narrative]);
}

export function worklogTotals(rows: readonly WorklogRow[]): { project_reference: string; project_name: string; hours: number; chargeable: number }[] {
  const by = new Map<string, { project_reference: string; project_name: string; hours: number; chargeable: number }>();
  for (const r of rows) {
    const cur = by.get(r.project_reference) ?? { project_reference: r.project_reference, project_name: r.project_name, hours: 0, chargeable: 0 };
    cur.hours = round2(cur.hours + r.hours);
    if (r.chargeable) cur.chargeable = round2(cur.chargeable + r.hours);
    by.set(r.project_reference, cur);
  }
  return [...by.values()].sort((a, b) => a.project_reference.localeCompare(b.project_reference));
}

/**
 * What to tell someone after "create draft from planned work", from the counts the database recorded.
 * Never claims planned work was brought in when there was none.
 */
export function draftMessage(detail: { planned_lines?: unknown; skipped_unavailable?: unknown } | null | undefined): string {
  const n = (v: unknown) => (typeof v === "number" && v > 0 ? v : 0);
  const planned = n(detail?.planned_lines);
  const skipped = n(detail?.skipped_unavailable);
  const lines = (x: number) => `${x} planned ${x === 1 ? "line" : "lines"}`;
  if (!detail) return "Timesheet started.";
  if (planned && skipped) return `Draft created with ${lines(planned)}. ${skipped} left out because you're on leave or the business is closed on those days.`;
  if (planned) return `Draft created with ${lines(planned)} from your planned work.`;
  if (skipped) return "Timesheet started. Your planned work this week falls on leave or closure days, so nothing was brought in.";
  return "Timesheet started. No work was planned for you this week, so there was nothing to bring in.";
}
