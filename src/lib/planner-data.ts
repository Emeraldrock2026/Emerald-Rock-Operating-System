import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { readAllPages } from "@/lib/read-all-pages";
import type { PlanEntry } from "@/lib/domain/planner-view";

/**
 * Every planner booking in a date range: project work and internal time, read page by page so a long lookahead is complete.
 * The database returns the whole team only to people who manage the plan; everyone else gets their own days.
 * The key starts ["tenant", tenantId, "allocations", …] so any booking change refreshes it.
 */
export const planEntriesQuery = (tenantId: string, from: string, to: string) =>
  queryOptions({
    queryKey: ["tenant", tenantId, "allocations", "range", from, to],
    queryFn: async (): Promise<PlanEntry[]> => {
      const [work, internal, hidden] = await Promise.all([
        readAllPages((a, b) => supabase.from("allocations").select("id, employee_id, project_id, allocation_date, hours, note, needs_review, version")
          .eq("tenant_id", tenantId).gte("allocation_date", from).lte("allocation_date", to).order("allocation_date").order("id").range(a, b)),
        readAllPages((a, b) => supabase.from("internal_allocations").select("id, employee_id, activity, allocation_date, hours, note, needs_review, version")
          .eq("tenant_id", tenantId).gte("allocation_date", from).lte("allocation_date", to).order("allocation_date").order("id").range(a, b)),
        // Managers get hours on projects they are not on as totals only, so capacity stays right without naming the project.
        supabase.rpc("planner_hidden_bookings", { _tenant: tenantId, _from: from, _to: to }).then((r) => (r.error ? [] : r.data ?? [])),
      ]);
      return [
        ...hidden.map((r): PlanEntry => ({ id: `hidden:${r.employee_id}:${r.day}`, kind: "project", ref: "not-shared", employee_id: r.employee_id, date: r.day, hours: Number(r.hours), note: null, needs_review: false, version: 0, locked: true })),
        ...work.map((r): PlanEntry => ({ id: r.id, kind: "project", ref: r.project_id, employee_id: r.employee_id, date: r.allocation_date, hours: Number(r.hours), note: r.note, needs_review: r.needs_review, version: r.version })),
        ...internal.map((r): PlanEntry => ({ id: r.id, kind: "internal", ref: r.activity, employee_id: r.employee_id, date: r.allocation_date, hours: Number(r.hours), note: r.note, needs_review: r.needs_review, version: r.version })),
      ];
    },
  });
