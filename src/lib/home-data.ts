import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { readAllPages } from "@/lib/read-all-pages";
import type { OpenSheet, ScheduleRow } from "@/lib/domain/home";

/** One person's own planned work for a short date range. Always filtered to that person, whatever the viewer's role. */
export const myScheduleQuery = (tenantId: string, employeeId: string, from: string, to: string) =>
  queryOptions({
    queryKey: ["tenant", tenantId, "allocations", "mine", employeeId, from, to],
    queryFn: async (): Promise<ScheduleRow[]> => {
      const { data, error } = await supabase.from("allocations").select("id, allocation_date, project_id, hours")
        .eq("tenant_id", tenantId).eq("employee_id", employeeId).gte("allocation_date", from).lte("allocation_date", to)
        .order("allocation_date").order("id").limit(200);
      if (error) throw error;
      return (data ?? []).map((a) => ({ allocation_date: a.allocation_date, project_id: a.project_id, hours: Number(a.hours) }));
    },
  });

/** The person's own timesheets still needing them: drafts and returned weeks. Read-only; nothing is created. */
export const myOpenSheetsQuery = (tenantId: string, employeeId: string) =>
  queryOptions({
    queryKey: ["tenant", tenantId, "time", "home-open", employeeId],
    queryFn: async (): Promise<OpenSheet[]> => {
      const { data, error } = await supabase.from("timesheets").select("id, week_start, status, return_reason")
        .eq("tenant_id", tenantId).eq("employee_id", employeeId).in("status", ["draft", "returned"])
        .order("week_start").order("id").limit(20);
      if (error) throw error;
      return (data ?? []).map((s) => ({ week_start: s.week_start, status: s.status, return_reason: s.return_reason }));
    },
  });

/** Everyone's planned hours for one week, project work and internal time together. Row-level rules return the whole team only to people allowed to see it. */
export const teamWeekAllocationsQuery = (tenantId: string, from: string, to: string) =>
  queryOptions({
    queryKey: ["tenant", tenantId, "allocations", "team-week", from, to],
    queryFn: async () => {
      const rows = await readAllPages<{ employee_id: string; allocation_date: string; hours: number | string }>((a, b) =>
        supabase.from("allocations").select("id, employee_id, allocation_date, hours")
          .eq("tenant_id", tenantId).gte("allocation_date", from).lte("allocation_date", to)
          .order("allocation_date").order("id").range(a, b));
      // Internal time planned in the Resource Planner uses up the same hours, so it counts as planned time here too.
      const internal = await readAllPages<{ employee_id: string; allocation_date: string; hours: number | string }>((a, b) =>
        supabase.from("internal_allocations").select("id, employee_id, allocation_date, hours")
          .eq("tenant_id", tenantId).gte("allocation_date", from).lte("allocation_date", to)
          .order("allocation_date").order("id").range(a, b));
      return [...rows, ...internal].map((r) => ({ employee_id: r.employee_id, allocation_date: r.allocation_date, hours: Number(r.hours) }));
    },
  });
