import { capacityOn, roundHours, type WorkingPattern } from "./capacity";
import { addDays, weekdayIndex, type DateOnly } from "./dates";

/**
 * Annual leave in days (Dan, 26/12/2026). The database keeps leave in hours from each person's working pattern; these rules
 * say how days and half days map onto those hours. The policy only ever suggests a NEW leave period for an Owner/Admin to
 * confirm: it never changes a period, entitlement or balance that already exists, and nothing is carried over or assumed.
 * Bank holidays are separate: they are closure days in the working calendar and never use any of these days.
 */
export interface LeavePolicy { fullTimeDays: number; yearStartMonth: number; halfDays: boolean; version: number; saved: boolean }
/** The agreed standard: 25 days for a full-time full year, 1 January to 31 December, half days allowed. */
export const STANDARD_LEAVE_POLICY: LeavePolicy = { fullTimeDays: 25, yearStartMonth: 1, halfDays: true, version: 0, saved: false };
export const LEAVE_DEFAULT = { days: STANDARD_LEAVE_POLICY.fullTimeDays, startsMonthDay: "01-01", endsMonthDay: "12-31" } as const;
export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] as const;
const halfStep = (n: number) => Number.isFinite(n) && n >= 0 && n <= 60 && Number.isInteger(n * 2);

/** Reads the policy the database returns. Anything unexpected gives null, so nothing is guessed. */
export function parseLeavePolicy(raw: unknown): LeavePolicy | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const days = Number(o["full_time_days"]), month = Number(o["year_start_month"]), version = Number(o["version"]);
  if (!halfStep(days) || !Number.isInteger(month) || month < 1 || month > 12 || typeof o["half_days"] !== "boolean" || !Number.isInteger(version) || version < 0) return null;
  return { fullTimeDays: days, yearStartMonth: month, halfDays: o["half_days"], version, saved: o["saved"] === true };
}
/** Why a policy can't be saved, or null. The same limits as the database. */
export function leavePolicyProblem(days: number, month: number): string | null {
  if (!halfStep(days)) return "Give the allowance as 0 to 60 days, in whole or half days.";
  if (!Number.isInteger(month) || month < 1 || month > 12) return "Choose the month the leave year starts.";
  return null;
}
/** An explicit allowance for one person: the same day limits, and it must say where the figure comes from. */
export function leaveAllowanceProblem(days: number, note: string): string | null {
  if (!halfStep(days)) return "Give the allowance as 0 to 60 days, in whole or half days.";
  if (!note.trim() || note.trim().length > 1000) return "Say where the figure comes from, for example the contract and its date.";
  return null;
}
/** The leave year that starts in a calendar year: the first of the policy's month to the day before it comes round again. */
export function leaveYear(policy: Pick<LeavePolicy, "yearStartMonth">, year: number): { starts_on: DateOnly; ends_on: DateOnly } {
  const mm = String(policy.yearStartMonth).padStart(2, "0");
  return { starts_on: `${year}-${mm}-01`, ends_on: addDays(`${year + 1}-${mm}-01`, -1) };
}

/** What is still a policy decision, said on screen rather than assumed. */
export const LEAVE_POLICY_NOTES = [
  "Bank holidays are separate from this allowance: bank holidays and company shutdowns held in the working calendar are paid closure days and never use any leave.",
  "A bank holiday that falls on a day a part-time person doesn't work gives no extra leave here. Where a contract gives a pro-rata bank holiday allowance, enter the agreed total as that person's own allowance.",
  "Part-year entitlement (starters and leavers) and carry-over have not been agreed, so neither is worked out: enter the agreed figure where it differs.",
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

export interface LeaveDefault {
  starts_on: DateOnly; ends_on: DateOnly;
  /** The allowance in days at this person's full working day. */
  days: number | null; dayHours: number | null; entitlement_hours: number | null;
  /** ok: full time at the policy's days. pro_rata: fewer than five working days, the same number of weeks of their own week. allowance: this person's explicit figure. */
  reason: "ok" | "pro_rata" | "allowance" | "no_pattern";
}
const upToQuarter = (h: number) => Math.ceil(roundHours(h) * 4 - 1e-9) / 4;

/**
 * The suggested leave period for the leave year starting in `year`. Full time (five or more working days a week): the policy's
 * days at that person's full working day. Fewer working days: the same number of weeks' leave of their own working week
 * (policy days ÷ 5 × weekly hours), rounded up to the quarter hour. An explicit allowance for the person replaces both and
 * is not pro-rated. No hours are suggested without a working pattern. The pattern in force when the year starts is used.
 */
export function defaultLeavePeriod(year: number, patterns: readonly WorkingPattern[], policy: Pick<LeavePolicy, "fullTimeDays" | "yearStartMonth"> = STANDARD_LEAVE_POLICY, allowanceDays: number | null = null): LeaveDefault {
  const { starts_on, ends_on } = leaveYear(policy, year);
  const from = fullDayHours(patterns, starts_on) === null ? ends_on : starts_on;
  const dayHours = fullDayHours(patterns, from);
  if (dayHours === null) return { starts_on, ends_on, days: allowanceDays ?? policy.fullTimeDays, dayHours, entitlement_hours: null, reason: "no_pattern" };
  if (allowanceDays !== null) return { starts_on, ends_on, days: allowanceDays, dayHours, entitlement_hours: roundHours(allowanceDays * dayHours), reason: "allowance" };
  if (isFullTime(patterns, from)) return { starts_on, ends_on, days: policy.fullTimeDays, dayHours, entitlement_hours: roundHours(policy.fullTimeDays * dayHours), reason: "ok" };
  const weekly = (week(patterns, from) ?? []).reduce((s, h) => s + h, 0);
  const hours = upToQuarter((policy.fullTimeDays / 5) * weekly);
  return { starts_on, ends_on, days: hoursAsDays(hours, dayHours), dayHours, entitlement_hours: hours, reason: "pro_rata" };
}

/** The first leave year from `year` on that no existing leave period touches. */
export function nextOpenLeaveYear(year: number, periods: readonly { starts_on: DateOnly; ends_on: DateOnly }[], policy: Pick<LeavePolicy, "yearStartMonth"> = STANDARD_LEAVE_POLICY): number {
  let y = year;
  const taken = (n: number) => { const ly = leaveYear(policy, n); return periods.some((p) => p.starts_on <= ly.ends_on && p.ends_on >= ly.starts_on); };
  while (y < year + 10 && taken(y)) y++;
  return y;
}
/** The calendar year in which the leave year covering `today` started. */
export function leaveYearOf(policy: Pick<LeavePolicy, "yearStartMonth">, today: DateOnly): number {
  const y = Number(today.slice(0, 4));
  return today >= leaveYear(policy, y).starts_on ? y : y - 1;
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

/** Which part of each calendar date a request takes, weekends included, for comparing two requests. */
export function requestParts(r: { starts_on: DateOnly; ends_on: DateOnly; first: DayPart; last: DayPart }): { date: DateOnly; part: DayPart }[] {
  const out: { date: DateOnly; part: DayPart }[] = [];
  for (let d = r.starts_on; d <= r.ends_on && out.length < 400; d = addDays(d, 1)) out.push({ date: d, part: d === r.starts_on && r.first !== "full" ? r.first : d === r.ends_on && r.last !== "full" ? r.last : "full" });
  return out;
}
const isPart = (v: unknown): v is DayPart => v === "full" || v === "am" || v === "pm";
/**
 * The parts of a stored request's first and last day, read from its saved days. A request saved before half days existed has
 * no part on any day and is a full-day request; so is a day the request doesn't count (a weekend or closure day).
 */
export function requestEnds(r: { starts_on: DateOnly; ends_on: DateOnly; day_hours?: unknown }): { first: DayPart; last: DayPart } {
  const of = (date: DateOnly): DayPart => {
    for (const x of Array.isArray(r.day_hours) ? r.day_hours : []) {
      if (x && typeof x === "object" && (x as Record<string, unknown>)["date"] === date) { const p = (x as Record<string, unknown>)["part"]; return isPart(p) ? p : "full"; }
    }
    return "full";
  };
  return { first: of(r.starts_on), last: of(r.ends_on) };
}
/** "Full Day", or which half, for a stored request: "Afternoon (PM) to Morning (AM)" over several days. */
export function requestPartsText(r: { starts_on: DateOnly; ends_on: DateOnly; day_hours?: unknown }): string {
  const { first, last } = requestEnds(r);
  if (first === "full" && last === "full") return r.starts_on === r.ends_on ? "Full Day" : "Full Days";
  if (r.starts_on === r.ends_on) return DAY_PART_LABEL[first];
  return `${first === "full" ? "Full Day" : DAY_PART_LABEL[first]} First, ${last === "full" ? "Full Day" : DAY_PART_LABEL[last]} Last`;
}
