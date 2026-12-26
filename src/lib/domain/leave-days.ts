import { capacityOn, roundHours, type WorkingPattern } from "./capacity";
import { addDays, weekdayIndex, type DateOnly } from "./dates";

/**
 * Annual leave in days (Dan, 26/12/2026). The database keeps leave in hours from each person's working pattern; these rules
 * say how days and half days map onto those hours. The default is a suggestion an Owner/Admin confirms when adding a leave
 * period: it never changes a period, entitlement or balance that already exists.
 */
export const LEAVE_DEFAULT = { days: 25, startsMonthDay: "01-01", endsMonthDay: "12-31" } as const;

/** What is still a policy decision, said on screen rather than assumed. */
export const LEAVE_POLICY_NOTES = [
  "Bank holidays are separate from the 25 days: bank holidays and company shutdowns held in the working calendar cost no leave.",
  "Whether a contract's entitlement includes bank holidays, how part-time or part-year entitlement is worked out, and carry-over have not been confirmed, so enter the agreed figure where it differs.",
] as const;

const week = (patterns: readonly WorkingPattern[], on: DateOnly): number[] | null => {
  if (!patterns.some((p) => p.effectiveFrom <= on)) return null;
  const monday = addDays(on, -weekdayIndex(on));
  return [0, 1, 2, 3, 4, 5, 6].map((i) => capacityOn(patterns, addDays(monday, i)));
};

/** The length of a full working day in the pattern in force on that date: the longest day worked. Null with no pattern or no hours. */
export function fullDayHours(patterns: readonly WorkingPattern[], on: DateOnly): number | null {
  const w = week(patterns, on);
  const longest = w ? Math.max(...w) : 0;
  return longest > 0 ? longest : null;
}

/** Full time means working at least five days a week; anything less needs the agreed figure entering. */
export function isFullTime(patterns: readonly WorkingPattern[], on: DateOnly): boolean {
  return (week(patterns, on) ?? []).filter((h) => h > 0).length >= 5;
}

export interface LeaveDefault { starts_on: DateOnly; ends_on: DateOnly; days: number; dayHours: number | null; entitlement_hours: number | null; reason: "ok" | "no_pattern" | "not_full_time" }

/**
 * The suggested leave period for a calendar year: 1 January to 31 December and, for a full-time pattern, 25 days at that
 * person's full working day. No hours are suggested without a pattern or for a part-time pattern.
 */
export function defaultLeavePeriod(year: number, patterns: readonly WorkingPattern[]): LeaveDefault {
  const starts_on = `${year}-${LEAVE_DEFAULT.startsMonthDay}` as DateOnly, ends_on = `${year}-${LEAVE_DEFAULT.endsMonthDay}` as DateOnly;
  const dayHours = fullDayHours(patterns, starts_on) ?? fullDayHours(patterns, ends_on);
  const base = { starts_on, ends_on, days: LEAVE_DEFAULT.days, dayHours };
  if (dayHours === null) return { ...base, entitlement_hours: null, reason: "no_pattern" };
  const from = fullDayHours(patterns, starts_on) === null ? ends_on : starts_on;
  if (!isFullTime(patterns, from)) return { ...base, entitlement_hours: null, reason: "not_full_time" };
  return { ...base, entitlement_hours: roundHours(LEAVE_DEFAULT.days * dayHours), reason: "ok" };
}

/** The first calendar year from `year` on that no existing leave period touches. */
export function nextOpenLeaveYear(year: number, periods: readonly { starts_on: DateOnly; ends_on: DateOnly }[]): number {
  let y = year;
  while (y < year + 10 && periods.some((p) => p.starts_on <= `${y}-12-31` && p.ends_on >= `${y}-01-01`)) y++;
  return y;
}

/** Hours shown as days at a full working day, to two places. Null when the day length isn't known. */
export function hoursAsDays(hours: number, dayHours: number | null): number | null {
  return dayHours && dayHours > 0 ? Math.round((hours / dayHours) * 100) / 100 : null;
}
export const daysText = (days: number): string => `${days} ${days === 1 ? "day" : "days"}`;

// ---- Half days ----
export type DayPart = "full" | "am" | "pm";
export const DAY_PART_LABEL: Record<DayPart, string> = { full: "Full Day", am: "Morning (AM)", pm: "Afternoon (PM)" };
export type PartProblem = "first_part" | "last_part" | "part_not_working" | "no_hours";
export const PART_PROBLEM_TEXT: Record<PartProblem, string> = {
  first_part: "A request over several days can start with a full day or an afternoon, not a morning only.",
  last_part: "A request over several days can end with a full day or a morning, not an afternoon only.",
  part_not_working: "A half day has to fall on a working day that isn't a closure day.",
  no_hours: "There are no working hours on those dates.",
};
export interface LeavePartDay { date: DateOnly; part: DayPart; hours: number; days: 0.5 | 1 }

/**
 * Splits a request into what each day uses. `days` are the working days already worked out (closure and non-working days
 * left out). A half day uses half that day's hours and 0.5 of a day; a full day uses all of them and 1 day.
 * One date: any of full, AM or PM. Several dates: the first may be full or PM, the last full or AM, and days between are full.
 */
export function leaveParts(days: readonly { date: DateOnly; hours: number }[], from: DateOnly, to: DateOnly, first: DayPart, last: DayPart):
  { problem: PartProblem | null; days: LeavePartDay[]; hours: number; dayCount: number } {
  const none = { days: [], hours: 0, dayCount: 0 };
  const single = from === to;
  if (!single && first === "am") return { problem: "first_part", ...none };
  if (!single && last === "pm") return { problem: "last_part", ...none };
  const working = new Set(days.map((d) => d.date));
  if ((first !== "full" && !working.has(from)) || (!single && last !== "full" && !working.has(to))) return { problem: "part_not_working", ...none };
  const out: LeavePartDay[] = days.filter((d) => d.hours > 0).map((d) => {
    const part: DayPart = d.date === from ? first : d.date === to ? last : "full";
    return { date: d.date, part, hours: part === "full" ? d.hours : roundHours(d.hours / 2), days: part === "full" ? 1 : 0.5 };
  });
  if (!out.length) return { problem: "no_hours", ...none };
  return { problem: null, days: out, hours: roundHours(out.reduce((s, d) => s + d.hours, 0)), dayCount: out.reduce((s, d) => s + d.days, 0) };
}

/** Two requests clash when they share a date, unless one is that morning only and the other that afternoon only. */
export function partsClash(a: readonly { date: DateOnly; part: DayPart }[], b: readonly { date: DateOnly; part: DayPart }[]): boolean {
  return a.some((x) => b.some((y) => x.date === y.date && (x.part === "full" || y.part === "full" || x.part === y.part)));
}
