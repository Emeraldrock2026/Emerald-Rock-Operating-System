import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { ReviewExpense, ReviewStatus, ReviewTime } from "@/lib/domain/client-review";

/** Client approval, for people who manage the project. The database refuses everyone else and keeps the link's secret to itself. */
export const clientKey = (tenantId: string) => ["tenant", tenantId, "time", "client"] as const;
type Obj = Record<string, unknown>;
const list = (v: unknown): Obj[] => (Array.isArray(v) ? (v as Obj[]) : []);
const time = (t: Obj): ReviewTime => ({ id: String(t["id"]), date: String(t["date"]), person: String(t["person"]), hours: Number(t["hours"] ?? 0), activity: String(t["activity"] ?? ""), narrative: String(t["narrative"] ?? ""), ...(t["state"] ? { state: t["state"] as ReviewTime["state"] } : {}) });
const expense = (e: Obj): ReviewExpense => ({ id: String(e["id"]), date: String(e["date"]), person: String(e["person"]), category: String(e["category"]), details: String(e["details"]), amount: Number(e["amount"] ?? 0), ...(e["state"] ? { state: e["state"] as ReviewExpense["state"] } : {}) });

export interface Candidates { timeRequired: boolean; expensesRequired: boolean; time: ReviewTime[]; expenses: ReviewExpense[] }
export const candidatesQuery = (tenantId: string, projectId: string, from: string, to: string) =>
  queryOptions({
    queryKey: [...clientKey(tenantId), "candidates", projectId, from, to],
    staleTime: 0,
    queryFn: async (): Promise<Candidates> => {
      const { data, error } = await supabase.rpc("client_review_candidates", { _tenant: tenantId, _project: projectId, _from: from, _to: to });
      if (error) throw error;
      const d = (data ?? {}) as Obj;
      return { timeRequired: d["time_required"] === true, expensesRequired: d["expenses_required"] === true, time: list(d["time"]).map(time), expenses: list(d["expenses"]).map(expense) };
    },
  });

export interface Review { id: string; period_from: string; period_to: string; expires_at: string; status: ReviewStatus; manager_note: string; item_count: number; total_hours: number; expense_total: number; decided_at: string | null; decided_name: string | null; decision_note: string | null; revoke_reason: string | null; created_at: string }
export const reviewsQuery = (tenantId: string, projectId: string) =>
  queryOptions({
    queryKey: [...clientKey(tenantId), "reviews", projectId],
    queryFn: async (): Promise<Review[]> => {
      const { data, error } = await supabase.from("client_reviews")
        .select("id, period_from, period_to, expires_at, status, manager_note, item_count, total_hours, expense_total, decided_at, decided_name, decision_note, revoke_reason, created_at")
        .eq("tenant_id", tenantId).eq("project_id", projectId).order("created_at", { ascending: false }).limit(50);
      if (error) throw error;
      return (data ?? []).map((r) => ({ ...r, status: r.status as ReviewStatus, total_hours: Number(r.total_hours), expense_total: Number(r.expense_total) }));
    },
  });

const fail = (error: unknown) => { if (error) throw error; };
export async function setClientApproval(tenantId: string, projectId: string, timeRequired: boolean, expensesRequired: boolean): Promise<void> {
  fail((await supabase.rpc("set_client_approval", { _tenant: tenantId, _project: projectId, _time: timeRequired, _expenses: expensesRequired })).error);
}
/** Returns the link's secret once. It is not stored anywhere readable, so it cannot be shown again. */
export async function createClientReview(tenantId: string, projectId: string, from: string, to: string, lineIds: string[], expenseIds: string[], days: number, note: string): Promise<{ token: string; expiresAt: string }> {
  const { data, error } = await supabase.rpc("create_client_review", { _tenant: tenantId, _project: projectId, _from: from, _to: to, _line_ids: lineIds, _expense_ids: expenseIds, _days: days, _note: note });
  fail(error);
  const d = (data ?? {}) as Obj;
  return { token: String(d["token"]), expiresAt: String(d["expires_at"]) };
}
export async function revokeClientReview(tenantId: string, reviewId: string, reason: string): Promise<void> {
  fail((await supabase.rpc("revoke_client_review", { _tenant: tenantId, _review: reviewId, _reason: reason })).error);
}
