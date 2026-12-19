import { dayBlock, type Availability } from "./calendar";
import { addDays, startOfWeek, type DateOnly } from "./dates";

/** First name from a person record; null when there is none, so the greeting never guesses from an email. */
export function firstName(fullName: string | null | undefined): string | null {
  const first = fullName?.trim().split(/\s+/)[0];
  return first ? first : null;
}

const utc = (date: DateOnly) => new Date(`${date}T00:00:00Z`);

/** "Saturday 19 December 2026" — the date itself, never shifted by a timezone. */
export function longDateGB(date: DateOnly): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(utc(date)).replace(",", "");
}

/** "Mon 21/12". */
export function dayLabelGB(date: DateOnly): string {
  const [, m, d] = date.split("-");
  return `${new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short" }).format(utc(date))} ${d}/${m}`;
}

/** Today to the Sunday of next week: all the Home page ever reads of the plan. */
export function scheduleRange(today: DateOnly): { from: DateOnly; to: DateOnly } {
  return { from: today, to: addDays(startOfWeek(today), 13) };
}

export interface ScheduleRow { allocation_date: DateOnly; project_id: string; hours: number }
export interface DayPlan { date: DateOnly; total: number; items: { project_id: string; hours: number }[] }

const round = (n: number) => Math.round(n * 100) / 100;

/** One entry per planned day, with the same project's hours on a day added together. */
export function planByDay(rows: readonly ScheduleRow[]): DayPlan[] {
  const days = new Map<DateOnly, Map<string, number>>();
  for (const r of rows) {
    if (!(r.hours > 0)) continue;
    const day = days.get(r.allocation_date) ?? new Map<string, number>();
    day.set(r.project_id, (day.get(r.project_id) ?? 0) + r.hours);
    days.set(r.allocation_date, day);
  }
  return [...days.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, byProject]) => {
    const items = [...byProject.entries()].map(([project_id, hours]) => ({ project_id, hours: round(hours) }));
    return { date, total: round(items.reduce((s, i) => s + i.hours, 0)), items };
  });
}

export interface MyDay {
  today: DayPlan | null;
  /** Remaining planned days this week; next week's only when this week has none left. */
  next: { label: "Later this week" | "Next week"; days: DayPlan[] } | null;
}

export function myDay(rows: readonly ScheduleRow[], today: DateOnly): MyDay {
  const plan = planByDay(rows);
  const sunday = addDays(startOfWeek(today), 6);
  const later = plan.filter((d) => d.date > today && d.date <= sunday);
  const nextWeek = plan.filter((d) => d.date > sunday && d.date <= addDays(sunday, 7));
  return {
    today: plan.find((d) => d.date === today) ?? null,
    next: later.length ? { label: "Later this week", days: later } : nextWeek.length ? { label: "Next week", days: nextWeek } : null,
  };
}

export interface OpenSheet { week_start: DateOnly; status: string; return_reason: string | null }
export type OutstandingItem =
  | { kind: "returned" | "draft"; week: DateOnly; reason: string | null }
  | { kind: "approvals"; count: number }
  | { kind: "leave"; count: number };

/**
 * Things the signed-in person can act on now: their own returned then draft timesheets (oldest first),
 * then timesheets and leave requests waiting for their decision. Both counts are null for people who cannot approve.
 */
export function outstandingItems(sheets: readonly OpenSheet[], pendingApprovals: number | null, pendingLeave: number | null = null): OutstandingItem[] {
  const own = (status: "returned" | "draft") => sheets.filter((s) => s.status === status)
    .sort((a, b) => a.week_start.localeCompare(b.week_start))
    .map((s) => ({ kind: status, week: s.week_start, reason: status === "returned" ? (s.return_reason?.trim() || null) : null }));
  return [...own("returned"), ...own("draft"), ...(pendingApprovals && pendingApprovals > 0 ? [{ kind: "approvals" as const, count: pendingApprovals }] : []),
    ...(pendingLeave && pendingLeave > 0 ? [{ kind: "leave" as const, count: pendingLeave }] : [])];
}

export interface OffDay { date: DateOnly; reason: string; /** Planned hours still sitting on this day. */ planned: number }

/**
 * The person's own non-working days in a range: closure days by name, then their own booked leave.
 * Planned work found on such a day is reported with it, so the clash is visible rather than hidden.
 */
export function offDays(av: Availability, employeeId: string, rows: readonly ScheduleRow[], from: DateOnly, to: DateOnly): OffDay[] {
  const plan = new Map(planByDay(rows).map((d) => [d.date, d.total]));
  const out: OffDay[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const b = dayBlock(av, employeeId, d);
    if (b) out.push({ date: d, reason: b.kind === "closed" ? b.name : "Booked leave", planned: plan.get(d) ?? 0 });
  }
  return out;
}
