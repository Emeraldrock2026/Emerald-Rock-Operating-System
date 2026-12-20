import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { financeKey } from "@/lib/finance-data";
import type { BatchItem, BillProject, ProfitRow } from "@/lib/domain/billing";
import type { FeeBasis, TimeMode, TimeRule } from "@/lib/domain/fees";

/** Billing reads and actions. The database refuses all of them unless the signed-in person is an Owner/Admin with Commercial on. Nothing is kept once the screen closes. */
const PRIVATE = { staleTime: 0, gcTime: 0 } as const;
type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(obj) : []);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const nn = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const n0 = (v: unknown): number => Number(v ?? 0) || 0;
/** The project's time rule as the database states it; null when the project has no fee agreement. */
export const readTimeRule = (v: unknown): TimeRule | null => {
  const r = obj(v), mode = str(r["mode"]);
  return mode === "employee" || mode === "agreed_hourly" || mode === "agreed_day" || mode === "blocked" ? { mode: mode as TimeMode, basis: str(r["basis"]) as FeeBasis, unit_rate: nn(r["unit_rate"]), hours_per_day: nn(r["hours_per_day"]) } : null;
};
export const readRateBasis = (v: unknown): "employee" | "agreed_hourly" | "agreed_day" => (v === "agreed_hourly" || v === "agreed_day" ? v : "employee");

export const billingCandidatesQuery = (tenantId: string, from: string, to: string) =>
  queryOptions({
    queryKey: [...financeKey(tenantId), "billing", "candidates", from, to],
    ...PRIVATE,
    queryFn: async (): Promise<{ timeEnabled: boolean; projects: BillProject[] }> => {
      const { data, error } = await supabase.rpc("billing_candidates", { _tenant: tenantId, _from: from, _to: to });
      if (error) throw error;
      const d = obj(data);
      return {
        timeEnabled: d["time_enabled"] === true,
        projects: list(d["projects"]).map((x) => ({
          project_id: str(x["project_id"]), reference: str(x["reference"]), name: str(x["name"]), client_id: typeof x["client_id"] === "string" ? x["client_id"] : null,
          client_name: typeof x["client_name"] === "string" ? x["client_name"] : null, po_reference: str(x["po_reference"]), time_rule: readTimeRule(x["time_rule"]),
          time: list(x["time"]).map((l) => ({ id: str(l["id"]), employee_id: str(l["employee_id"]), person: str(l["person"]), date: str(l["date"]), hours: n0(l["hours"]), rate: nn(l["rate"]), narrative: str(l["narrative"]), activity: str(l["activity"]), held: l["held"] === true, rate_basis: readRateBasis(l["rate_basis"]), value: nn(l["value"]) })),
          expenses: list(x["expenses"]).map((e) => ({ id: str(e["id"]), person: str(e["person"]), date: str(e["date"]), category: str(e["category"]), details: str(e["details"]), amount: nn(e["amount"]), has_receipt: e["has_receipt"] === true, held: e["held"] === true })),
        })),
      };
    },
  });

export interface Blockers { submittedTimesheets: number; returnedTimesheets: number; submittedExpenses: number; unpricedExpenses: number; openClientReviews: number; unreimbursed: { count: number; amount: number } }
export const billingBlockersQuery = (tenantId: string, from: string, to: string) =>
  queryOptions({
    queryKey: [...financeKey(tenantId), "billing", "blockers", from, to],
    ...PRIVATE,
    queryFn: async (): Promise<Blockers> => {
      const { data, error } = await supabase.rpc("billing_blockers", { _tenant: tenantId, _from: from, _to: to });
      if (error) throw error;
      const d = obj(data), u = obj(d["unreimbursed"]);
      return { submittedTimesheets: n0(d["submitted_timesheets"]), returnedTimesheets: n0(d["returned_timesheets"]), submittedExpenses: n0(d["submitted_expenses"]), unpricedExpenses: n0(d["unpriced_expenses"]),
        openClientReviews: n0(d["open_client_reviews"]), unreimbursed: { count: n0(u["count"]), amount: n0(u["amount"]) } };
    },
  });

/** The same request id is sent if the confirm is repeated, so the database creates the drafts once. */
export async function createInvoiceBatch(tenantId: string, requestId: string, invoiceDate: string, dueDate: string, vatRate: number | null, items: BatchItem[]): Promise<{ drafts: string[]; repeat: boolean }> {
  const { data, error } = await supabase.rpc("create_invoice_batch", { _tenant: tenantId, _request_id: requestId, _invoice_date: invoiceDate, _due_date: dueDate, _vat_rate: vatRate as number, _items: items as unknown as Json });
  if (error) throw error;
  const d = obj(data);
  return { drafts: Array.isArray(d["drafts"]) ? d["drafts"].map(String) : [], repeat: d["repeat"] === true };
}

export const profitabilityQuery = (tenantId: string) =>
  queryOptions({
    queryKey: [...financeKey(tenantId), "profitability"],
    ...PRIVATE,
    queryFn: async (): Promise<ProfitRow[]> => {
      const { data, error } = await supabase.rpc("project_profitability", { _tenant: tenantId });
      if (error) throw error;
      return list(data).map((r) => ({
        project_id: str(r["project_id"]), project_reference: str(r["project_reference"]), project_name: str(r["project_name"]), project_status: str(r["project_status"]),
        agreed_fee: nn(r["agreed_fee"]), budget_hours: nn(r["budget_hours"]), time_enabled: r["time_enabled"] === true, approved_chargeable: nn(r["approved_chargeable"]),
        approved_non_chargeable: nn(r["approved_non_chargeable"]), approved_hours: nn(r["approved_hours"]), chargeable_value: nn(r["chargeable_value"]), labour_cost: nn(r["labour_cost"]),
        contribution: nn(r["contribution"]), unrated_chargeable_hours: nn(r["unrated_chargeable_hours"]), unrated_hours: nn(r["unrated_hours"]), unrated_people: nn(r["unrated_people"]),
        first_approved_date: typeof r["first_approved_date"] === "string" ? r["first_approved_date"] : null, last_approved_date: typeof r["last_approved_date"] === "string" ? r["last_approved_date"] : null,
        expense_count: n0(r["expense_count"]), expense_cost: n0(r["expense_cost"]), expense_vat_unknown: n0(r["expense_vat_unknown"]), expense_recharge: n0(r["expense_recharge"]),
        expense_unpriced: n0(r["expense_unpriced"]), drafted_time: n0(r["drafted_time"]), drafted_expenses: n0(r["drafted_expenses"]),
      }));
    },
  });
