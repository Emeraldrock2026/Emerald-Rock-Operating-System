import { addDays, type DateOnly } from "./dates";
import { capacityOn, type WorkingPattern } from "./capacity";
import { dayBlock, dayPart, type Availability } from "./calendar";

/**
 * Project hours review: lifetime APPROVED project hours against the project's budget hours.
 * Draft, submitted and returned hours are reported beside it and never counted as approved.
 * Internal time (including leave) is never project time. No rates, fees or invoice values are involved.
 */
export interface HoursReviewRow {
  project_id: string;
  project_reference: string;
  project_name: string;
  project_status: string;
  /** null = budget hours not set, which is different from a budget of 0. */
  budget_hours: number | null;
  approved_chargeable: number;
  approved_non_chargeable: number;
  approved_hours: number;
  draft_hours: number;
  submitted_hours: number;
  returned_hours: number;
  first_approved_date: DateOnly | null;
  last_approved_date: DateOnly | null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export type BudgetState = "not_set" | "zero" | "within" | "overrun";

export interface HoursPosition {
  state: BudgetState;
  /** Budget minus approved hours; negative when overrun; null when no budget is set. */
  remaining: number | null;
  overrun: number;
}

export function hoursPosition(budget: number | null, approved: number): HoursPosition {
  if (budget === null) return { state: "not_set", remaining: null, overrun: 0 };
  const remaining = round2(budget - approved);
  if (remaining < 0) return { state: "overrun", remaining, overrun: round2(-remaining) };
  return { state: budget === 0 ? "zero" : "within", remaining, overrun: 0 };
}

/** Hours recorded but not approved: never part of the comparison with budget. */
export function unapprovedHours(r: Pick<HoursReviewRow, "draft_hours" | "submitted_hours" | "returned_hours">): number {
  return round2(r.draft_hours + r.submitted_hours + r.returned_hours);
}

const dayNumber = (d: DateOnly) => Date.parse(`${d}T00:00:00Z`) / 86_400_000;

/**
 * Dates for the approved-worklog link. The worklog shows at most a year (366 days) at once,
 * so longer histories open on the most recent year and say so.
 */
export function worklogRange(first: DateOnly | null, last: DateOnly | null): { from: DateOnly; to: DateOnly; truncated: boolean } | null {
  if (!first || !last) return null;
  if (dayNumber(last) - dayNumber(first) > 366) return { from: addDays(last, -366), to: last, truncated: true };
  return { from: first, to: last, truncated: false };
}

/** A person's own working hours for each day of a week, from their effective-dated pattern (part-time included). */
export function weekCapacity(patterns: readonly WorkingPattern[], weekStart: DateOnly): { days: number[]; total: number } {
  const days = Array.from({ length: 7 }, (_, i) => capacityOn(patterns, addDays(weekStart, i)));
  return { days, total: round2(days.reduce((s, h) => s + h, 0)) };
}

/**
 * Working hours not yet accounted for. Leave uses up working hours once and is not work:
 * it is taken off here and never added to worked or project hours.
 */
export function unaccountedHours(capacity: number, worked: number, leave: number): number {
  return round2(capacity - worked - leave);
}

export interface WeekAvailable {
  /** Hours the person can actually work each day: their pattern, or 0 on a closure day or booked leave. */
  days: number[];
  total: number;
  /** Why a day is blocked (closure name or "Booked leave"), or null. */
  blocked: (string | null)[];
  /** Pattern hours lost to closure days and booked leave this week. */
  blockedHours: number;
}

/** A week's working hours after closure days and approved leave, using the same calendar rules as the planner. */
export function weekAvailable(patterns: readonly WorkingPattern[], av: Availability, employeeId: string, weekStart: DateOnly): WeekAvailable {
  const blocked: (string | null)[] = [];
  const days: number[] = [];
  let blockedHours = 0;
  for (let i = 0; i < 7; i += 1) {
    const d = addDays(weekStart, i);
    const b = dayBlock(av, employeeId, d);
    const pattern = capacityOn(patterns, d);
    // A booked half day takes its hours out of the day; the rest is still working time.
    const half = Math.min(pattern, dayPart(av, employeeId, d)?.hours ?? 0);
    blocked.push(b ? (b.kind === "closed" ? b.name : "Booked leave") : null);
    days.push(b ? 0 : round2(pattern - half));
    blockedHours += b ? pattern : half;
  }
  return { days, total: round2(days.reduce((s, h) => s + h, 0)), blocked, blockedHours: round2(blockedHours) };
}

/**
 * Leave recorded on the timesheet that still has to come off the week's working hours. Leave written on a day
 * that is already blocked (a closure day or booked leave) has been taken off once, so it is not taken off again.
 * Hours actually recorded are never changed by this.
 */
export function leaveStillToDeduct(lines: readonly { work_date: DateOnly; kind: string; internal_category: string | null; actual_hours: number }[], weekStart: DateOnly, blocked: readonly (string | null)[]): number {
  let total = 0;
  for (const l of lines) {
    if (l.kind !== "internal" || l.internal_category !== "leave") continue;
    const i = Math.round((Date.parse(`${l.work_date}T00:00:00Z`) - Date.parse(`${weekStart}T00:00:00Z`)) / 86_400_000);
    if (i < 0 || i > 6 || blocked[i]) continue;
    total += l.actual_hours;
  }
  return round2(total);
}
