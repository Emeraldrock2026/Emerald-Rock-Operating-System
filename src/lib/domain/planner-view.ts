import type { DayBlock, HalfDay } from "./calendar";
import { roundHours } from "./capacity";
import { addDays, formatDateGB, startOfWeek, type DateOnly } from "./dates";

/**
 * Resource Planner view rules: stable colours, internal activities, daily gaps and the multi-week lookahead.
 * Gaps are worked out one day at a time from the person's real available hours and are never offset by
 * overbooking on another day. Everything here is planned time; none of it is billable or approved work.
 */

/** Internal (non-project) time a manager can plan. Mirrors the check constraint on internal_allocations. */
export const INTERNAL_ACTIVITIES = [
  { code: "business_development", label: "Business development", short: "BD", colour: "var(--plan-bd)" },
  { code: "admin", label: "Administration", short: "ADMIN", colour: "var(--plan-admin)" },
  { code: "training", label: "Training", short: "TRAIN", colour: "var(--plan-training)" },
  { code: "management", label: "Management", short: "MGMT", colour: "var(--plan-management)" },
  { code: "other", label: "Other internal", short: "OTHER", colour: "var(--plan-other)" },
] as const;
export type ActivityCode = (typeof INTERNAL_ACTIVITIES)[number]["code"];
export const isActivityCode = (v: unknown): v is ActivityCode => INTERNAL_ACTIVITIES.some((a) => a.code === v);
export const activityOf = (code: string) => INTERNAL_ACTIVITIES.find((a) => a.code === code);

/** What a booking is for: a real project or an internal activity. */
export type Pick = { kind: "project"; ref: string } | { kind: "internal"; ref: ActivityCode };
export const pickKey = (p: { kind: string; ref: string }) => `${p.kind}:${p.ref}`;
export function parsePick(key: string): Pick | null {
  const i = key.indexOf(":");
  const kind = key.slice(0, i), ref = key.slice(i + 1);
  if (kind === "project" && ref) return { kind, ref };
  return kind === "internal" && isActivityCode(ref) ? { kind, ref } : null;
}

export const PROJECT_HUES = 12;
export interface ProjectColour { index: number; outlined: boolean }

/**
 * A project's colour comes only from its permanent id, so it is the same in every week, for every person,
 * under any filter and after a reload. Twelve hues in two styles (filled, outlined) give 24 looks; two projects
 * can still share one, which is why every chip also carries the project code.
 */
export function projectColour(projectId: string): ProjectColour {
  let h = 2166136261;
  for (let i = 0; i < projectId.length; i++) { h ^= projectId.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  const slot = h % (PROJECT_HUES * 2);
  return { index: (slot % PROJECT_HUES) + 1, outlined: slot >= PROJECT_HUES };
}
export const projectColourVar = (projectId: string) => `var(--plan-${projectColour(projectId).index})`;

/** A short code that still identifies the project: ERC-26-0559-RES-PLN reads 26-0559; other references stay whole. */
export function shortCode(reference: string): string {
  const m = /^[A-Za-z]+-(\d{2}-\d{3,})(?:-|$)/.exec(reference.trim());
  return m?.[1] ?? reference.trim();
}

export interface PlanEntry {
  id: string; kind: "project" | "internal"; ref: string; employee_id: string; date: DateOnly;
  hours: number; note: string | null; needs_review: boolean; version: number;
  /** Hours on projects the viewer cannot see, as a total for the day: counted for capacity, never editable. */
  locked?: boolean;
}
export const dayKey = (employeeId: string, date: DateOnly) => `${employeeId}|${date}`;
export function indexEntries(entries: readonly PlanEntry[]): Map<string, PlanEntry[]> {
  const m = new Map<string, PlanEntry[]>();
  for (const e of entries) { const k = dayKey(e.employee_id, e.date); const l = m.get(k); if (l) l.push(e); else m.set(k, [e]); }
  return m;
}

export interface PlanDay {
  /** Hours the person can work that day: their pattern, or nothing on a closure day or approved leave. */
  available: number;
  booked: number;
  /** Unallocated hours on a working day, including a partly filled one. Never negative. */
  free: number;
  /** Hours booked beyond the available hours of a day the person works. */
  over: number;
  /** Work sitting on a closure day or on approved leave. Reported apart from over-booking. */
  clash: boolean;
  block: DayBlock | null;
  /** A booked half day: the rest of the day is still available. Null on a whole day away or a closure day. */
  part: HalfDay | null;
}

/** One person's day. `hours` must be every booking that day, whatever filter the screen is showing. */
export function planDay(patternHours: number, block: DayBlock | null, hours: readonly number[], part: HalfDay | null = null): PlanDay {
  const booked = roundHours(hours.reduce((s, h) => s + h, 0));
  if (block) return { available: 0, booked, free: 0, over: 0, clash: booked > 0, block, part: null };
  const available = Math.max(0, roundHours(patternHours - (part?.hours ?? 0)));
  return { available, booked, free: Math.max(0, roundHours(available - booked)), over: Math.max(0, roundHours(booked - available)), clash: false, block: null, part: part && patternHours > 0 ? part : null };
}

export interface PlanTotals { available: number; booked: number; free: number; over: number; gapDays: number; overDays: number; clashDays: number }

/** Daily figures added up. Free hours are the sum of each day's gap, so a 2 h overrun on Monday never hides a free Tuesday. */
export function planTotals(days: readonly PlanDay[]): PlanTotals {
  const sum = (f: (d: PlanDay) => number) => roundHours(days.reduce((s, d) => s + f(d), 0));
  return {
    available: sum((d) => d.available), booked: sum((d) => d.booked), free: sum((d) => d.free), over: sum((d) => d.over),
    gapDays: days.filter((d) => d.free > 0).length, overDays: days.filter((d) => d.over > 0).length, clashDays: days.filter((d) => d.clash).length,
  };
}

/** Hours offered by "fill remaining": the gap, rounded down to the quarter hour bookings use. Null when there is none. */
export function fillHours(free: number): number | null {
  const h = Math.floor(roundHours(free) * 4 + 1e-9) / 4;
  return h > 0 ? h : null;
}

export type Lookahead = 1 | 4 | 8;
export const LOOKAHEADS: readonly Lookahead[] = [1, 4, 8];
export const isLookahead = (n: unknown): n is Lookahead => n === 1 || n === 4 || n === 8;

/** The Monday-to-Sunday weeks shown, starting from the Monday of the chosen date. */
export function lookaheadWeeks(from: DateOnly, weeks: Lookahead): DateOnly[][] {
  const monday = startOfWeek(from);
  return Array.from({ length: weeks }, (_, w) => Array.from({ length: 7 }, (_, d) => addDays(monday, w * 7 + d)));
}
export const lookaheadEnd = (from: DateOnly, weeks: Lookahead) => addDays(startOfWeek(from), weeks * 7 - 1);
export const rangeLabel = (from: DateOnly, weeks: Lookahead) => `${formatDateGB(startOfWeek(from))} to ${formatDateGB(lookaheadEnd(from, weeks))}`;
/** Previous and next move one week in the week view, four in the longer views. */
export const stepDays = (weeks: Lookahead) => (weeks === 1 ? 7 : 28);

export const formatPlanHours = (h: number) => `${roundHours(h)} h`;

/** Colour key search: every word typed must appear somewhere in the code or name. */
export function keyMatches(query: string, ...texts: string[]): boolean {
  const hay = texts.join(" ").toLowerCase();
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
}

/** Each kind of work on a day with its hours added together, largest first, for chips and colour bars. */
export function groupDay(entries: readonly PlanEntry[]): { key: string; kind: PlanEntry["kind"]; ref: string; hours: number; review: boolean }[] {
  const m = new Map<string, { key: string; kind: PlanEntry["kind"]; ref: string; hours: number; review: boolean }>();
  for (const e of entries) {
    const k = pickKey(e);
    const g = m.get(k) ?? { key: k, kind: e.kind, ref: e.ref, hours: 0, review: false };
    g.hours = roundHours(g.hours + e.hours); g.review = g.review || e.needs_review; m.set(k, g);
  }
  return [...m.values()].sort((a, b) => b.hours - a.hours || a.key.localeCompare(b.key));
}
