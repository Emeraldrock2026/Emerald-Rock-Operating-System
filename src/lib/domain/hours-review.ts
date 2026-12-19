import { addDays, type DateOnly } from "./dates";
import { capacityOn, type WorkingPattern } from "./capacity";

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
