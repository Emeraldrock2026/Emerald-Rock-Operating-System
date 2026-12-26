import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { parseLeavePolicy, STANDARD_LEAVE_POLICY, type DayPart, type LeavePolicy } from "@/lib/domain/leave-days";

/**
 * Leave policy, per-person allowances and half-day requests. These rely on a database change that is applied separately
 * (docs/leave/proposed). Until it is there the database says the function or table doesn't exist; that one answer, and only
 * that one, is read as "not available yet": the standard policy is shown read-only and requests stay full days. Any other
 * failure is an error, never a quiet fallback. Keys start ["tenant", tenantId, …] so switching business drops them.
 */
const notThere = (e: { code?: string } | null) => e?.code === "PGRST202" || e?.code === "PGRST205";
// The generated types describe the database as it is today, so the new function and table are named here once.
const db = supabase as unknown as {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { code?: string; message: string } | null }>;
  from(table: string): { select(c: string): { eq(c: string, v: string): { eq(c: string, v: string): { maybeSingle(): PromiseLike<{ data: unknown; error: { code?: string; message: string } | null }> } } } };
};

export interface LeaveSetup { ready: boolean; policy: LeavePolicy }
export const leaveSetupQuery = (tenantId: string) => queryOptions({
  queryKey: ["tenant", tenantId, "leave", "policy"],
  queryFn: async (): Promise<LeaveSetup> => {
    const { data, error } = await db.rpc("leave_policy", { _tenant: tenantId });
    if (error) { if (notThere(error)) return { ready: false, policy: STANDARD_LEAVE_POLICY }; throw error; }
    const policy = parseLeavePolicy(data);
    if (!policy) throw new Error("The leave policy couldn't be read.");
    return { ready: true, policy };
  },
  staleTime: 60_000,
});

export interface LeaveAllowance { annual_days: number; note: string; version: number }
/** One person's explicit allowance, or null. The database returns it only to that person and Owner/Admins. */
export const leaveAllowanceQuery = (tenantId: string, employeeId: string, ready: boolean) => queryOptions({
  queryKey: ["tenant", tenantId, "space", employeeId, "leave-allowance"],
  enabled: ready,
  queryFn: async (): Promise<LeaveAllowance | null> => {
    const { data, error } = await db.from("employee_leave_allowances").select("annual_days, note, version").eq("tenant_id", tenantId).eq("employee_id", employeeId).maybeSingle();
    if (error) throw error;
    const r = data && typeof data === "object" ? (data as Record<string, unknown>) : null;
    const days = Number(r?.["annual_days"]);
    return r && Number.isFinite(days) ? { annual_days: days, note: typeof r["note"] === "string" ? r["note"] : "", version: Number(r["version"]) || 1 } : null;
  },
});

const sent = (r: { error: unknown }) => { if (r.error) throw r.error; };
export const saveLeavePolicy = async (tenantId: string, p: { days: number; month: number; halfDays: boolean; version: number }) =>
  sent(await db.rpc("set_leave_policy", { _tenant: tenantId, _days: p.days, _year_start_month: p.month, _half_days: p.halfDays, _version: p.version }));
/** days null removes the explicit allowance. */
export const saveLeaveAllowance = async (tenantId: string, employeeId: string, a: { days: number | null; note: string; version: number }) =>
  sent(await db.rpc("set_leave_allowance", { _tenant: tenantId, _employee: employeeId, _days: a.days, _note: a.note, _version: a.version }));
/** With half days available both parts are sent and the database checks them; without, the request is whole days, as before. */
export const requestLeave = async (tenantId: string, r: { from: string; to: string; note: string; first: DayPart; last: DayPart }, halfDays: boolean) => {
  if (!halfDays && (r.first !== "full" || r.last !== "full")) throw new Error("LEAVE_HALF_DAYS_OFF: half days are not available");
  sent(await db.rpc("request_leave", { _tenant: tenantId, _from: r.from, _to: r.to, _note: r.note, ...(halfDays ? { _first_part: r.first, _last_part: r.to === r.from ? r.first : r.last } : {}) }));
};
