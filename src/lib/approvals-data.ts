import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { parseInbox, parseSummary, type ApprovalInbox, type ApprovalSummary } from "@/lib/domain/approvals";

/**
 * Approvals reads. Keys start ["tenant", tenantId, "approvals", …] so switching business drops them.
 * The database returns only what the caller may decide; nothing here is filtered on screen for safety.
 */
export const approvalSummaryQuery = (tenantId: string) => queryOptions({
  queryKey: ["tenant", tenantId, "approvals", "summary"],
  queryFn: async (): Promise<ApprovalSummary> => {
    const { data, error } = await supabase.rpc("approval_summary", { _tenant: tenantId });
    if (error) throw error;
    return parseSummary(data);
  },
  staleTime: 60_000,
});

export const approvalInboxQuery = (tenantId: string) => queryOptions({
  queryKey: ["tenant", tenantId, "approvals", "inbox"],
  queryFn: async (): Promise<ApprovalInbox> => {
    const { data, error } = await supabase.rpc("approval_inbox", { _tenant: tenantId });
    if (error) throw error;
    return parseInbox(data);
  },
});

export interface LineManagerRow { manager_employee_id: string; approve_leave: boolean; approve_timesheets: boolean; version: number }

/** One person's line manager assignment, or null. Row-level rules return it to Owner/Admins, the person and the manager only. */
export const lineManagerQuery = (tenantId: string, employeeId: string) => queryOptions({
  queryKey: ["tenant", tenantId, "approvals", "line-manager", employeeId],
  queryFn: async (): Promise<LineManagerRow | null> => {
    const { data, error } = await supabase.from("line_managers").select("manager_employee_id, approve_leave, approve_timesheets, version")
      .eq("tenant_id", tenantId).eq("employee_id", employeeId).maybeSingle();
    if (error) throw error;
    return data;
  },
});
