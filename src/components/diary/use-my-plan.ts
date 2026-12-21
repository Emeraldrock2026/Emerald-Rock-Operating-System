import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { makeLook } from "@/components/planner/planner-board";
import { closuresQuery } from "@/lib/calendar-data";
import { whereaboutsQuery } from "@/lib/diary-data";
import { availability, dayBlock } from "@/lib/domain/calendar";
import { capacityOn } from "@/lib/domain/capacity";
import { addDays, type DateOnly } from "@/lib/domain/dates";
import { planDay, type PlanDay, type PlanEntry } from "@/lib/domain/planner-view";
import type { Whereabouts } from "@/lib/domain/whereabouts";
import { leaveQuery } from "@/lib/my-space-data";
import { patternsQuery } from "@/lib/people";
import { planEntriesQuery } from "@/lib/planner-data";
import { projectsQuery } from "@/lib/projects-data";

const NONE: PlanEntry[] = [];

/**
 * One person's own plan for a date range, built from the same sources and rules as the Planner: project and internal
 * bookings, their working pattern, closure days and their approved leave. Read-only. `planOn` is false when planning
 * is switched off or not part of their role; then no hours, gaps or bookings are shown rather than guessed.
 */
export function useMyPlan(tenantId: string, employeeId: string, from: DateOnly, to: DateOnly, can: { plan: boolean; projects: boolean }) {
  const plan = useQuery({ ...planEntriesQuery(tenantId, from, to), enabled: can.plan });
  const patterns = useQuery({ ...patternsQuery(tenantId), enabled: can.plan });
  const projects = useQuery({ ...projectsQuery(tenantId), enabled: can.plan && can.projects });
  const closures = useQuery(closuresQuery(tenantId));
  const leave = useQuery(leaveQuery(tenantId, employeeId));
  const where = useQuery(whereaboutsQuery(tenantId, from, to));

  const lookOf = useMemo(() => makeLook(new Map((projects.data ?? []).map((p) => [p.id, p]))), [projects.data]);
  const av = useMemo(() => {
    if (!closures.data || !leave.data) return undefined;
    const blocks: { employee_id: string; day: DateOnly }[] = [];
    for (const r of leave.data.requests) {
      if (r.status !== "approved") continue;
      for (let d = r.starts_on > from ? r.starts_on : from; d <= r.ends_on && d <= to; d = addDays(d, 1)) blocks.push({ employee_id: employeeId, day: d });
    }
    return availability(closures.data, blocks, from, to);
  }, [closures.data, leave.data, employeeId, from, to]);
  const byDay = useMemo(() => {
    const m = new Map<DateOnly, PlanEntry[]>();
    // A manager's read returns the whole team; only this person's own days belong here.
    for (const e of plan.data ?? NONE) if (e.employee_id === employeeId) { const l = m.get(e.date); if (l) l.push(e); else m.set(e.date, [e]); }
    return m;
  }, [plan.data, employeeId]);
  const places = useMemo(() => new Map((where.data ?? []).filter((w) => w.employee_id === employeeId).map((w) => [w.day, w])), [where.data, employeeId]);

  const own = patterns.data?.get(employeeId) ?? [];
  const planReady = !can.plan || (plan.data !== undefined && patterns.data !== undefined);
  const entriesOf = (d: DateOnly) => byDay.get(d) ?? NONE;
  return {
    planOn: can.plan,
    ready: planReady && av !== undefined,
    error: (can.plan ? plan.error ?? patterns.error : null) ?? closures.error ?? leave.error,
    whereError: where.error, whereReady: where.data !== undefined,
    /** No working pattern covers these dates, so available hours are unknown and no gaps are shown. */
    noPattern: can.plan && patterns.data !== undefined && !own.some((p) => p.effectiveFrom <= to),
    lookOf, entriesOf,
    blockOf: (d: DateOnly) => (av ? dayBlock(av, employeeId, d) : null),
    dayOf: (d: DateOnly): PlanDay => planDay(capacityOn(own, d), av ? dayBlock(av, employeeId, d) : null, entriesOf(d).map((e) => e.hours)),
    placeOf: (d: DateOnly): Whereabouts | undefined => places.get(d),
    refetch: () => { for (const q of [plan, patterns, closures, leave, where]) if (q.error) void q.refetch(); },
  };
}
