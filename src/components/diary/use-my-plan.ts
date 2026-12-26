import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { makeLook } from "@/components/planner/planner-board";
import { useAvailability } from "@/lib/calendar-data";
import { whereaboutsQuery } from "@/lib/diary-data";
import { dayBlock, dayPart } from "@/lib/domain/calendar";
import { capacityOn } from "@/lib/domain/capacity";
import type { DateOnly } from "@/lib/domain/dates";
import { planDay, type PlanDay, type PlanEntry } from "@/lib/domain/planner-view";
import type { Whereabouts } from "@/lib/domain/whereabouts";
import { patternsQuery } from "@/lib/people";
import { planEntriesQuery } from "@/lib/planner-data";
import { projectsQuery } from "@/lib/projects-data";

const NONE: PlanEntry[] = [];

/**
 * One person's own plan for a date range, built from the same sources and rules as the Planner: project and internal
 * bookings, their working pattern, closure days and the days they are on approved leave (availability only). Read-only. `planOn` is false when planning
 * is switched off or not part of their role; then no hours, gaps or bookings are shown rather than guessed.
 */
export function useMyPlan(tenantId: string, employeeId: string, from: DateOnly, to: DateOnly, can: { plan: boolean; projects: boolean }) {
  const plan = useQuery({ ...planEntriesQuery(tenantId, from, to), enabled: can.plan });
  const patterns = useQuery({ ...patternsQuery(tenantId), enabled: can.plan });
  const projects = useQuery({ ...projectsQuery(tenantId), enabled: can.plan && can.projects });
  // The same availability the Planner uses: closure days plus the days this person is on approved leave, never the leave records.
  const avq = useAvailability(tenantId, from, to);
  const where = useQuery(whereaboutsQuery(tenantId, from, to));

  const lookOf = useMemo(() => makeLook(new Map((projects.data ?? []).map((p) => [p.id, p]))), [projects.data]);
  const av = avq.av;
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
    error: (can.plan ? plan.error ?? patterns.error : null) ?? avq.error,
    whereError: where.error, whereReady: where.data !== undefined,
    /** No working pattern covers these dates, so available hours are unknown and no gaps are shown. */
    noPattern: can.plan && patterns.data !== undefined && !own.some((p) => p.effectiveFrom <= to),
    lookOf, entriesOf,
    blockOf: (d: DateOnly) => (av ? dayBlock(av, employeeId, d) : null),
    dayOf: (d: DateOnly): PlanDay => planDay(capacityOn(own, d), av ? dayBlock(av, employeeId, d) : null, entriesOf(d).map((e) => e.hours), av ? dayPart(av, employeeId, d) : null),
    placeOf: (d: DateOnly): Whereabouts | undefined => places.get(d),
    refetch: () => { for (const q of [plan, patterns, where]) if (q.error) void q.refetch(); if (avq.error) avq.refetch(); },
  };
}
