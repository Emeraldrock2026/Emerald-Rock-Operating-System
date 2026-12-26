import { availableHours, dayBlock, NO_AVAILABILITY, type Availability } from "./calendar";
import { capacityOn, dayFigures, roundHours, type WorkingPattern } from "./capacity";
import type { DateOnly } from "./dates";

/**
 * My Team: one week of planned hours per active person against the hours they are actually available:
 * their own working pattern, less closure days and days they are unavailable (booked leave).
 * A person with no working pattern has UNKNOWN working hours: no figure is assumed for them
 * and they are never reported as over or under. Work planned on a blocked day is a clash, kept and flagged.
 */
export type TeamState = "clash" | "over" | "none" | "unknown" | "ok" | "away" | "not_working";

export interface TeamRow {
  id: string;
  name: string;
  planned: number;
  /** null = working hours not set for this week. */
  capacity: number | null;
  overDays: number;
  overHours: number;
  /** Days with planned work on a closure day or a day the person is unavailable. */
  clashDays: number;
  clashHours: number;
  /** Working days lost this week to closure days or being unavailable. */
  awayDays: number;
  state: TeamState;
}

export interface TeamWeek {
  rows: TeamRow[];
  planned: number;
  /** Available hours of the people whose hours are known. */
  capacity: number;
  unknown: number;
  attention: TeamRow[];
  others: TeamRow[];
}

const ATTENTION: readonly TeamState[] = ["clash", "over", "none", "unknown"];

export function teamWeek(
  people: readonly { id: string; full_name: string; active: boolean }[],
  patterns: ReadonlyMap<string, readonly WorkingPattern[]>,
  allocations: readonly { employee_id: string; allocation_date: DateOnly; hours: number }[],
  days: readonly DateOnly[],
  av: Availability = NO_AVAILABILITY,
): TeamWeek {
  const last = days[days.length - 1] ?? "";
  const rows = people.filter((p) => p.active).map((p): TeamRow => {
    const own = patterns.get(p.id) ?? [];
    const known = own.some((x) => x.effectiveFrom <= last);
    let clashDays = 0, clashHours = 0, awayDays = 0;
    const figs = days.map((d) => {
      const hours = allocations.filter((a) => a.employee_id === p.id && a.allocation_date === d && a.hours > 0).map((a) => a.hours);
      if (!dayBlock(av, p.id, d)) return dayFigures(hours, availableHours(own, av, p.id, d));
      const f = dayFigures(hours, 0);
      if (f.allocated > 0) { clashDays += 1; clashHours += f.allocated; }
      if (capacityOn(own, d) > 0) awayDays += 1;
      return { ...f, overAllocation: 0 };
    });
    const planned = roundHours(figs.reduce((s, f) => s + f.allocated, 0));
    const clash = { clashDays, clashHours: roundHours(clashHours), awayDays };
    if (!known) return { id: p.id, name: p.full_name, planned, capacity: null, overDays: 0, overHours: 0, ...clash, state: clashDays > 0 ? "clash" : "unknown" };
    const capacity = roundHours(figs.reduce((s, f) => s + f.capacity, 0));
    const overDays = figs.filter((f) => f.overAllocation > 0).length;
    const overHours = roundHours(figs.reduce((s, f) => s + f.overAllocation, 0));
    const state: TeamState = clashDays > 0 ? "clash" : overDays > 0 ? "over" : planned > 0 ? "ok" : capacity > 0 ? "none" : awayDays > 0 ? "away" : "not_working";
    return { id: p.id, name: p.full_name, planned, capacity, overDays, overHours, ...clash, state };
  });
  const rank = (r: TeamRow) => ATTENTION.indexOf(r.state);
  const attention = rows.filter((r) => rank(r) >= 0).sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  const others = rows.filter((r) => rank(r) < 0).sort((a, b) => a.name.localeCompare(b.name));
  return {
    rows,
    planned: roundHours(rows.reduce((s, r) => s + r.planned, 0)),
    capacity: roundHours(rows.reduce((s, r) => s + (r.capacity ?? 0), 0)),
    unknown: rows.filter((r) => r.capacity === null).length,
    attention,
    others,
  };
}
