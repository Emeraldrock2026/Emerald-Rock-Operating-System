import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { readAllPages } from "@/lib/read-all-pages";
import type { HoursReviewRow } from "@/lib/domain/hours-review";
import type { LineKind, TimesheetLine, TimesheetStatus, WorklogRow } from "@/lib/domain/timesheets";

/** The signed-in person's own person record in this business, or null when their login isn't linked. */
export const myEmployeeQuery = (tenantId: string, userId: string) =>
  queryOptions({
    queryKey: ["tenant", tenantId, "time", "me", userId],
    queryFn: async () => {
      const { data, error } = await supabase.from("employees").select("id, full_name, active")
        .eq("tenant_id", tenantId).eq("user_id", userId).maybeSingle();
      if (error) throw error;
      return data;
    },
  });

export interface Sheet {
  id: string;
  employee_id: string;
  week_start: string;
  status: TimesheetStatus;
  generated_at: string | null;
  submitted_at: string | null;
  decided_at: string | null;
  return_reason: string | null;
  self_approved: boolean;
  self_approval_reason: string | null;
  version: number;
}
export interface SheetEvent { id: number; action: string; actor_email: string | null; occurred_at: string; detail: Record<string, unknown> }
export interface SheetDetail { sheet: Sheet; lines: TimesheetLine[]; events: SheetEvent[] }

const SHEET_COLS = "id, employee_id, week_start, status, generated_at, submitted_at, decided_at, return_reason, self_approved, self_approval_reason, version";

async function loadDetail(sheet: Sheet): Promise<SheetDetail> {
  const [lines, events] = await Promise.all([
    supabase.from("timesheet_lines")
      .select("id, work_date, kind, project_id, internal_category, planned_hours, actual_hours, source_allocation_id, private_note, client_narrative, activity")
      .eq("timesheet_id", sheet.id).order("work_date").order("created_at").order("id"),
    supabase.from("timesheet_events").select("id, action, actor_email, occurred_at, detail")
      .eq("timesheet_id", sheet.id).order("id", { ascending: false }).limit(200),
  ]);
  if (lines.error) throw lines.error;
  if (events.error) throw events.error;
  return {
    sheet,
    lines: (lines.data ?? []).map((l) => ({
      id: l.id, work_date: l.work_date, kind: l.kind as LineKind, project_id: l.project_id, internal_category: l.internal_category,
      planned_hours: l.planned_hours === null ? null : Number(l.planned_hours), actual_hours: Number(l.actual_hours),
      from_plan: l.source_allocation_id !== null, private_note: l.private_note, client_narrative: l.client_narrative, activity: l.activity,
    })),
    events: (events.data ?? []).map((e) => ({ ...e, detail: (e.detail ?? {}) as Record<string, unknown> })),
  };
}

/** A person's timesheet for one Monday week, or null when none has been started. */
export const weekSheetQuery = (tenantId: string, employeeId: string, weekStart: string) =>
  queryOptions({
    queryKey: ["tenant", tenantId, "time", "week", employeeId, weekStart],
    queryFn: async (): Promise<SheetDetail | null> => {
      const { data, error } = await supabase.from("timesheets").select(SHEET_COLS)
        .eq("tenant_id", tenantId).eq("employee_id", employeeId).eq("week_start", weekStart).maybeSingle();
      if (error) throw error;
      return data ? loadDetail(data as Sheet) : null;
    },
  });

export const sheetByIdQuery = (tenantId: string, sheetId: string) =>
  queryOptions({
    queryKey: ["tenant", tenantId, "time", "sheet", sheetId],
    queryFn: async (): Promise<SheetDetail | null> => {
      const { data, error } = await supabase.from("timesheets").select(SHEET_COLS).eq("tenant_id", tenantId).eq("id", sheetId).maybeSingle();
      if (error) throw error;
      return data ? loadDetail(data as Sheet) : null;
    },
  });

/** Timesheets awaiting a decision, then the most recent decisions. Owner/Admin only (the database returns nothing otherwise). */
export const approvalsQuery = (tenantId: string) =>
  queryOptions({
    queryKey: ["tenant", tenantId, "time", "approvals"],
    queryFn: async () => {
      const [waiting, decided] = await Promise.all([
        readAllPages<Sheet>((from, to) => supabase.from("timesheets").select(SHEET_COLS).eq("tenant_id", tenantId).eq("status", "submitted")
          .order("week_start").order("id").range(from, to) as unknown as PromiseLike<{ data: Sheet[] | null; error: unknown }>),
        supabase.from("timesheets").select(SHEET_COLS).eq("tenant_id", tenantId).in("status", ["approved", "returned"])
          .order("decided_at", { ascending: false }).order("id").limit(20),
      ]);
      if (decided.error) throw decided.error;
      const ids = waiting.map((s) => s.id);
      const hours = new Map<string, number>();
      if (ids.length) {
        const rows = await readAllPages<{ id: string; timesheet_id: string; actual_hours: number }>((from, to) =>
          supabase.from("timesheet_lines").select("id, timesheet_id, actual_hours").in("timesheet_id", ids).order("id").range(from, to));
        for (const r of rows) hours.set(r.timesheet_id, Math.round(((hours.get(r.timesheet_id) ?? 0) + Number(r.actual_hours)) * 100) / 100);
      }
      return { waiting, decided: (decided.data ?? []) as Sheet[], hours };
    },
  });

export const otherAdminsQuery = (tenantId: string) =>
  queryOptions({
    queryKey: ["tenant", tenantId, "time", "other-admins"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("other_active_admins", { _tenant: tenantId });
      if (error) throw error;
      return data ?? 0;
    },
  });

/** Approved project time only. The database function never returns private notes or rates. */
export const worklogQuery = (tenantId: string, from: string, to: string, projectId: string) =>
  queryOptions({
    queryKey: ["tenant", tenantId, "time", "worklog", from, to, projectId],
    queryFn: async (): Promise<(WorklogRow & { line_id: string })[]> => {
      const rows = await readAllPages((a, b) =>
        supabase.rpc("client_worklog", { _tenant: tenantId, _from: from, _to: to, ...(projectId ? { _project: projectId } : {}) }).range(a, b));
      return rows.map((r) => ({ ...r, hours: Number(r.hours) }));
    },
  });

/**
 * Lifetime approved project hours against budget hours. The database function refuses anyone
 * without commercial access in this business, so nothing here widens access.
 */
export const hoursReviewQuery = (tenantId: string) =>
  queryOptions({
    queryKey: ["tenant", tenantId, "time", "hours-review"],
    queryFn: async (): Promise<HoursReviewRow[]> => {
      const rows = await readAllPages((a, b) => supabase.rpc("project_hours_review", { _tenant: tenantId }).range(a, b));
      const num = (v: number | null) => (v === null ? 0 : Number(v));
      return rows.map((r) => ({
        project_id: r.project_id, project_reference: r.project_reference, project_name: r.project_name, project_status: r.project_status,
        budget_hours: (r.budget_hours as number | null) === null ? null : Number(r.budget_hours),
        approved_chargeable: num(r.approved_chargeable), approved_non_chargeable: num(r.approved_non_chargeable), approved_hours: num(r.approved_hours),
        draft_hours: num(r.draft_hours), submitted_hours: num(r.submitted_hours), returned_hours: num(r.returned_hours),
        first_approved_date: (r.first_approved_date as string | null) ?? null, last_approved_date: (r.last_approved_date as string | null) ?? null,
      }));
    },
  });

/** The person's own timesheet weeks and where each stands, newest first: used to find the next week that needs them. */
export const mySheetWeeksQuery = (tenantId: string, employeeId: string) =>
  queryOptions({
    queryKey: ["tenant", tenantId, "time", "weeks", employeeId],
    queryFn: async (): Promise<{ week_start: string; status: TimesheetStatus }[]> => {
      const { data, error } = await supabase.from("timesheets").select("week_start, status").eq("tenant_id", tenantId).eq("employee_id", employeeId)
        .order("week_start", { ascending: false }).limit(60);
      if (error) throw error;
      return (data ?? []).map((r) => ({ week_start: r.week_start, status: r.status as TimesheetStatus }));
    },
  });

/** Projects the person is planned on in a week, so they can be offered first. Empty when Resource Planning is off or nothing is planned. */
export const weekPlannedProjectsQuery = (tenantId: string, employeeId: string, weekStart: string, weekEnd: string) =>
  queryOptions({
    queryKey: ["tenant", tenantId, "time", "planned-projects", employeeId, weekStart],
    queryFn: async (): Promise<string[]> => {
      const { data, error } = await supabase.from("allocations").select("project_id").eq("tenant_id", tenantId).eq("employee_id", employeeId)
        .gte("allocation_date", weekStart).lte("allocation_date", weekEnd).limit(500);
      if (error) return [];
      return [...new Set((data ?? []).map((r) => r.project_id))];
    },
  });
