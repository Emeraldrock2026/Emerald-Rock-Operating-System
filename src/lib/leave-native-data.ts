import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { readAllPages } from "@/lib/read-all-pages";
import type { NativeRequest } from "@/lib/domain/leave-native";
// Dynamic RPC adapter: SQL permissions are authoritative; DTOs contain only the fields each UI needs.
const db = supabase as unknown as { rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }> };
export async function leaveRpc<T = unknown>(fn: string, args: Record<string, unknown>): Promise<T> { const r = await db.rpc(fn, args); if (r.error) throw r.error; return r.data as T; }
export interface LeaveOverview {
  today: string; entitlement: { period_id: string | null; period_version: number | null; starts_on: string; ends_on: string; base: number | null; days: number | null; days_year_end: number | null; service: number; service_year_end: number; service_from: string | null; source: string; flags: string[] };
  approved: number; pending: number; legacy_requests: number; birthday: { enabled: boolean; recorded: boolean; windows: { from: string; to: string; taken: number }[] };
  manager: { name: string; can_decide: boolean } | null; other_admins: number; half_days: boolean; policy_saved: boolean;
}
export const leaveOverviewQuery = (tenant: string, employee: string, on: string) => queryOptions({
  queryKey: ["tenant", tenant, "leave-native", employee, on], queryFn: () => leaveRpc<LeaveOverview>("leave_overview", { _tenant: tenant, _employee: employee, _on: on }),
});
export const nativeRequestsQuery = (tenant: string, employee: string) => queryOptions({
  queryKey: ["tenant", tenant, "space", employee, "leave-native-requests"], queryFn: async () => {
    const rows = await readAllPages((from, to) => supabase.from("leave_requests").select("id, version, leave_type, starts_on, ends_on, first_part, last_part, days, day_hours, on_behalf, status, note, decision_note").eq("tenant_id", tenant).eq("employee_id", employee).order("starts_on", { ascending: false }).order("id").range(from, to));
    return rows as unknown as NativeRequest[];
  },
});
export interface PolicyDoc { id: string; version: number; version_no: number; title: string; body: string; status: "draft" | "released" | "superseded"; pdf_path: string | null; pdf_name: string | null; released_at: string | null; updated_at: string }
export const leaveDocsQuery = (tenant: string) => queryOptions({ queryKey: ["tenant", tenant, "leave-policy-docs"], queryFn: async () => {
  const rows = await readAllPages((from, to) => supabase.from("leave_policy_documents").select("id, version, version_no, title, body, status, pdf_path, pdf_name, released_at, updated_at").eq("tenant_id", tenant).order("version_no", { ascending: false }).order("id").range(from, to));
  return rows as unknown as PolicyDoc[];
} });
export interface CompanyCalendar { me: string | null; people: { id: string; full_name: string }[]; days: { employee_id: string; day: string; state: "away" | "off"; part: "full" | "am" | "pm" }[]; closures: { day: string; name: string; bank: boolean }[]; cover: { day: string; due: number; away: number }[] }
export const companyCalendarQuery = (tenant: string, from: string, to: string) => queryOptions({ queryKey: ["tenant", tenant, "calendar", "company", from, to], queryFn: () => leaveRpc<CompanyCalendar>("company_availability", { _tenant: tenant, _from: from, _to: to }) });
export interface LeaveReports { admin: boolean; people: { id: string; full_name: string }[]; records: { id: string; version: number; kind: "leave" | "sickness"; employee_id: string; type: string; starts_on: string; ends_on: string; days: number | null; status: string }[] }
export const leaveReportsQuery = (tenant: string) => queryOptions({ queryKey: ["tenant", tenant, "leave-reports"], queryFn: () => leaveRpc<LeaveReports>("leave_reports", { _tenant: tenant }) });
