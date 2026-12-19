import { capacityOn, dayFigures, roundHours, type WorkingPattern } from "./capacity";
import type { DateOnly } from "./dates";

/**
 * My Team: one week of planned hours per active person against their own working pattern.
 * A person with no working pattern has UNKNOWN working hours: no figure is assumed for them
 * and they are never reported as over or under. Leave is not held in the plan, so it is not deducted.
 */
export type TeamState = "over" | "none" | "unknown" | "ok" | "not_working";

export interface TeamRow {
  id: string;
  name: string;
  planned: number;
  /** null = working hours not set for this week. */
  capacity: number | null;
  overDays: number;
  overHours: number;
  state: TeamState;
}

export interface TeamWeek {
  rows: TeamRow[];
  planned: number;
  /** Working hours of the people whose hours are known. */
  capacity: number;
  unknown: number;
  attention: TeamRow[];
  others: TeamRow[];
}

const ATTENTION: readonly TeamState[] = ["over", "none", "unknown"];

export function teamWeek(
  people: readonly { id: string; full_name: string; active: boolean }[],
  patterns: ReadonlyMap<string, readonly WorkingPattern[]>,
  allocations: readonly { employee_id: string; allocation_date: DateOnly; hours: number }[],
  days: readonly DateOnly[],
): TeamWeek {
  const last = days[days.length - 1] ?? "";
  const rows = people.filter((p) => p.active).map((p): TeamRow => {
    const own = patterns.get(p.id) ?? [];
    const known = own.some((x) => x.effectiveFrom <= last);
    const figs = days.map((d) => dayFigures(
      allocations.filter((a) => a.employee_id === p.id && a.allocation_date === d && a.hours > 0).map((a) => a.hours),
      capacityOn(own, d)));
    const planned = roundHours(figs.reduce((s, f) => s + f.allocated, 0));
    if (!known) return { id: p.id, name: p.full_name, planned, capacity: null, overDays: 0, overHours: 0, state: "unknown" };
    const capacity = roundHours(figs.reduce((s, f) => s + f.capacity, 0));
    const overDays = figs.filter((f) => f.overAllocation > 0).length;
    const overHours = roundHours(figs.reduce((s, f) => s + f.overAllocation, 0));
    const state: TeamState = overDays > 0 ? "over" : planned > 0 ? "ok" : capacity > 0 ? "none" : "not_working";
    return { id: p.id, name: p.full_name, planned, capacity, overDays, overHours, state };
  });
  const rank = (r: TeamRow) => ATTENTION.indexOf(r.state);
  const attention = rows.filter((r) => rank(r) >= 0).sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  const others = rows.filter((r) => rank(r) < 0).sort((a, b) => a.name.localeCompare(b.name));
  return {
    rows,
    planned: roundHours(rows.reduce((s, r) => s + r.planned, 0)),
    capacity: roundHours(rows.reduce((s, r) => s + (r.capacity ?? 0), 0)),
    unknown: rows.filter((r) => r.state === "unknown").length,
    attention,
    others,
  };
}
