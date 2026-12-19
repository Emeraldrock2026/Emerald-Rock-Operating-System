import { queryOptions, useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { approvalSummaryQuery } from "@/lib/approvals-data";
import { myOpenSheetsQuery } from "@/lib/home-data";
import { myEmployeeQuery } from "@/lib/time-data";
import { addDays, todayIn } from "@/lib/domain/dates";
import { can } from "@/lib/domain/permissions";
import { buildNotifications, notificationCount, parseMyManager, TRAINING_WARNING_DAYS, type ActionRow, type MyManager, type Notification, type TrainingRow } from "@/lib/domain/notifications";
import type { ApprovalSummary } from "@/lib/domain/approvals";
import type { OpenSheet } from "@/lib/domain/home";
import type { TenantContext } from "@/lib/session";

/**
 * Notification reads: only the signed-in person's own rows, only the columns a reminder needs.
 * Keys sit under ["tenant", tenantId, "space", employeeId, …] so any change in My space re-reads them and a
 * resolved item disappears; switching business drops them.
 */
export const myOpenActionsQuery = (tenantId: string, employeeId: string) => queryOptions({
  queryKey: ["tenant", tenantId, "space", employeeId, "reminders", "actions"],
  queryFn: async (): Promise<ActionRow[]> => {
    const { data, error } = await supabase.from("check_in_actions").select("id, description, owner, due_on, done")
      .eq("tenant_id", tenantId).eq("employee_id", employeeId).eq("done", false).eq("owner", "employee").order("due_on").order("id").limit(100);
    if (error) throw error;
    return data ?? [];
  },
});

export const myExpiringTrainingQuery = (tenantId: string, employeeId: string, upTo: string) => queryOptions({
  queryKey: ["tenant", tenantId, "space", employeeId, "reminders", "training", upTo],
  queryFn: async (): Promise<TrainingRow[]> => {
    const { data, error } = await supabase.from("training_records").select("id, title, status, expires_on")
      .eq("tenant_id", tenantId).eq("employee_id", employeeId).neq("status", "cancelled").lte("expires_on", upTo).order("expires_on").order("id").limit(100);
    if (error) throw error;
    return data ?? [];
  },
});

export const myLineManagerQuery = (tenantId: string, employeeId: string) => queryOptions({
  queryKey: ["tenant", tenantId, "approvals", "my-manager", employeeId],
  queryFn: async (): Promise<MyManager | null> => {
    const { data, error } = await supabase.rpc("my_line_manager", { _tenant: tenantId });
    if (error) throw error;
    return parseMyManager(data);
  },
});

export interface MyNotifications {
  list: Notification[];
  /** Number for the menu badge. */
  count: number;
  summary: ApprovalSummary | undefined;
  /** The person's own returned and draft timesheets, as read. */
  sheets: OpenSheet[];
  /** undefined while unknown, null when the login is not linked to a person. */
  employeeId: string | null | undefined;
  loading: boolean;
  /** Which parts failed, in plain words; the rest is still shown. */
  failed: string[];
  retry: () => void;
}

/** One shared read for the menu, My Day and the Notifications page, so their counts always agree. */
export function useMyNotifications(ctx: TenantContext, tenantId: string, userId: string): MyNotifications {
  const usable = !!ctx.access && ctx.access.status === "active" && ctx.access.tenantActive;
  const today = todayIn(ctx.tenant?.timezone ?? "Europe/London");
  const canTime = ctx.access ? can(ctx.access, "time.own") : false;
  const me = useQuery({ ...myEmployeeQuery(tenantId, userId), enabled: usable });
  const id = me.data?.active ? me.data.id : undefined;
  const summary = useQuery({ ...approvalSummaryQuery(tenantId), enabled: usable, retry: false });
  const sheets = useQuery({ ...myOpenSheetsQuery(tenantId, id ?? ""), enabled: canTime && !!id });
  const actions = useQuery({ ...myOpenActionsQuery(tenantId, id ?? ""), enabled: !!id });
  const training = useQuery({ ...myExpiringTrainingQuery(tenantId, id ?? "", addDays(today, TRAINING_WARNING_DAYS)), enabled: !!id });
  const list = buildNotifications({ today, sheets: sheets.data, actions: actions.data, training: training.data, summary: summary.data });
  const failed = [me.error ? "your person record" : "", sheets.error ? "your timesheets" : "", actions.error ? "your check-in actions" : "", training.error ? "your training reminders" : "", summary.error ? "approvals" : ""].filter(Boolean);
  return {
    list, count: notificationCount(list, summary.data), summary: summary.data, sheets: sheets.data ?? [],
    employeeId: me.isPending && usable ? undefined : (me.data?.id ?? null),
    loading: usable && (me.isPending || summary.isPending || (!!id && (actions.isPending || training.isPending || (canTime && sheets.isPending)))),
    failed,
    retry: () => { for (const q of [me, sheets, actions, training, summary]) if (q.error) void q.refetch(); },
  };
}
