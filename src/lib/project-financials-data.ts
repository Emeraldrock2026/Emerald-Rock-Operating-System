import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { financeKey } from "@/lib/finance-data";
import type { FeeBasis } from "@/lib/domain/fees";
import type { FinancialFacts, ProjectEstimate, ProjectFacts } from "@/lib/domain/project-financials";

/**
 * Project financial facts. The database refuses them unless the signed-in person is an Owner/Admin with Commercial on, for their
 * own business. Keys sit under the Finance key, so switching business drops them, and nothing is kept once the screen closes.
 */
const PRIVATE = { staleTime: 0, gcTime: 0 } as const;
type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(obj) : []);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const sn = (v: unknown): string | null => (typeof v === "string" ? v : null);
const nn = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const n0 = (v: unknown): number => Number(v ?? 0) || 0;

const readEstimate = (es: Obj): ProjectEstimate => ({ as_at: str(es["as_at"]), progress_percent: nn(es["progress_percent"]), cost_to_complete: nn(es["cost_to_complete"]), note: str(es["note"]), recorded_at: str(es["recorded_at"]), revision: n0(es["revision"]) });
function readProject(x: Obj): ProjectFacts {
  const f = obj(x["fee"]), a = obj(f["approved"]), pe = obj(f["pending"]), e = obj(x["expenses"]), b = obj(x["budget"]), pl = obj(x["planned"]), c = obj(x["charges"]), d = obj(x["drafts"]), i = obj(x["issued"]);
  const t = x["time"] ? obj(x["time"]) : null, es = x["estimate"] ? obj(x["estimate"]) : null;
  return {
    project_id: str(x["project_id"]), reference: str(x["reference"]), name: str(x["name"]), status: str(x["status"]), client_id: sn(x["client_id"]), client_name: sn(x["client_name"]),
    fee: { basis: (sn(f["basis"]) as FeeBasis | null), original_fee: nn(f["original_fee"]), original_hours: nn(f["original_hours"]), agreed_fee: nn(f["agreed_fee"]), budget_hours: nn(f["budget_hours"]), unit_rate: nn(f["unit_rate"]),
      hours_per_day: nn(f["hours_per_day"]), monthly_amount: nn(f["monthly_amount"]), agreement_reference: str(f["agreement_reference"]),
      approved: { count: n0(a["count"]), fee: n0(a["fee"]), hours: n0(a["hours"]) }, pending: { count: n0(pe["count"]), fee: n0(pe["fee"]), hours: n0(pe["hours"]), unpriced: n0(pe["unpriced"]) } },
    time: t ? { approved_hours: n0(t["approved_hours"]), chargeable_hours: n0(t["chargeable_hours"]), labour_cost: nn(t["labour_cost"]), unrated_hours: n0(t["unrated_hours"]), value_standard: nn(t["value_standard"]),
      unrated_chargeable_hours: n0(t["unrated_chargeable_hours"]), value_agreed: nn(t["value_agreed"]), last_approved_date: sn(t["last_approved_date"]) } : null,
    expenses: { count: n0(e["count"]), cost: n0(e["cost"]), vat_unknown: n0(e["vat_unknown"]), recharge: n0(e["recharge"]), unpriced: n0(e["unpriced"]) },
    budget: { basis: sn(b["basis"]), current: nn(b["current"]) },
    planned: { hours: n0(pl["hours"]), cost: nn(pl["cost"]), unrated_hours: n0(pl["unrated_hours"]), blocked_hours: n0(pl["blocked_hours"]), blocked_cost: nn(pl["blocked_cost"]) },
    estimate: es ? readEstimate(es) : null, ...(Array.isArray(x["estimate_history"]) ? { estimate_history: list(x["estimate_history"]).map(readEstimate) } : {}),
    charges: { milestone_reached: n0(c["milestone_reached"]), milestone_total: n0(c["milestone_total"]), milestone_open: n0(c["milestone_open"]), retainer_ended: n0(c["retainer_ended"]), retainer_total: n0(c["retainer_total"]),
      instalment_total: n0(c["instalment_total"]), instalment_count: n0(c["instalment_count"]) },
    drafts: { count: n0(d["count"]), time: n0(d["time"]), fees: n0(d["fees"]), expenses: n0(d["expenses"]), vat: n0(d["vat"]), vat_unstated: n0(d["vat_unstated"]) },
    issued: { count: n0(i["count"]), gross: n0(i["gross"]), net_time: n0(i["net_time"]), net_fees: n0(i["net_fees"]), net_expenses: n0(i["net_expenses"]), mismatch: n0(i["mismatch"]), vat_unstated: n0(i["vat_unstated"]),
      received: n0(i["received"]), outstanding: n0(i["outstanding"]), overdue: n0(i["overdue"]), next_due: sn(i["next_due"]), reversed_count: n0(i["reversed_count"]), reversed: n0(i["reversed"]),
      cancelled_count: n0(i["cancelled_count"]), cancelled_gross: n0(i["cancelled_gross"]) },
  };
}

/** All projects with anything financial on them, or one project (which is always returned, even when empty). */
export async function fetchProjectFinancials(tenantId: string, projectId?: string): Promise<FinancialFacts> {
      const { data, error } = await supabase.rpc("project_financials", projectId ? { _tenant: tenantId, _project: projectId } : { _tenant: tenantId });
      if (error) throw error;
      const d = obj(data), u = obj(d["unlinked"]);
      return {
        today: str(d["today"]), time_enabled: d["time_enabled"] === true, projects: list(d["projects"]).map(readProject),
        unlinked: { count: n0(u["count"]), gross: n0(u["gross"]), outstanding: n0(u["outstanding"]),
          items: list(u["items"]).map((x) => ({ id: str(x["id"]), invoice_number: str(x["invoice_number"]), client_id: sn(x["client_id"]), client_name: str(x["client_name"]), issue_date: str(x["issue_date"]), due_date: str(x["due_date"]), gross: n0(x["gross"]), outstanding: n0(x["outstanding"]) })) },
      };
}
export const projectFinancialsQuery = (tenantId: string, projectId?: string) =>
  queryOptions({ queryKey: [...financeKey(tenantId), "project-financials", projectId ?? "all"], ...PRIVATE, queryFn: () => fetchProjectFinancials(tenantId, projectId) });

export interface EstimateInput { progress_percent: number | null; cost_to_complete: number | null; as_at: string; note: string }
/** Records a new estimate; earlier ones are kept as history. The same request id is sent if the save is repeated, so it is recorded once. */
export async function setProjectEstimate(tenantId: string, projectId: string, input: EstimateInput, requestId: string): Promise<void> {
  const { error } = await supabase.rpc("set_project_estimate", { _tenant: tenantId, _project: projectId, _data: input as unknown as Json, _request_id: requestId });
  if (error) throw error;
}
