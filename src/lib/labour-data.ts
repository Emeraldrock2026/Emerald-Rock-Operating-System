import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { financeKey } from "@/lib/finance-data";
import { budgetAlerts, DEFAULT_LEVELS, type BudgetAlert, type LabourFacts, type LabourSignals, type PeriodSignals, type WarningLevels } from "@/lib/domain/labour-control";
import type { TimeMode } from "@/lib/domain/fees";
import { projectFinancials } from "@/lib/domain/project-financials";
import { fetchProjectFinancials } from "@/lib/project-financials-data";

/**
 * Labour control reads. project_labour_signals() refuses everyone but an active Owner/Admin with Commercial on, so nothing here
 * widens access. Keys sit under the Finance key, so switching business drops them and any rate, booking or estimate change re-reads them.
 */
type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(obj) : []);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const nn = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const n0 = (v: unknown): number => Number(v ?? 0) || 0;
const MODES: readonly TimeMode[] = ["employee", "agreed_hourly", "agreed_day", "blocked"];
const PO = ["unknown", "not_required", "pending", "received"] as const;

function readLevels(v: unknown): WarningLevels {
  const l = obj(v), watch = n0(l["watch"]), warn = n0(l["warn"]), limit = n0(l["limit"]);
  return watch > 0 && watch < warn && warn < limit ? { watch, warn, limit, version: n0(l["version"]) } : DEFAULT_LEVELS;
}
function readSignals(x: Obj): LabourSignals {
  const pe = obj(x["pending"]), u = obj(x["unrecovered"]), f = obj(x["future"]), mode = str(f["mode"]) as TimeMode, po = str(x["po_state"]) as (typeof PO)[number];
  return { project_id: str(x["project_id"]), pending: { hours: n0(pe["hours"]), cost: nn(pe["cost"]), unrated_hours: n0(pe["unrated_hours"]) }, draft_hours: n0(x["draft_hours"]),
    unrecovered: { hours: n0(u["hours"]), cost: nn(u["cost"]) },
    future: { hours: n0(f["hours"]), blocked_hours: n0(f["blocked_hours"]), mode: MODES.includes(mode) ? mode : "employee", value: nn(f["value"]), value_unrated_hours: n0(f["value_unrated_hours"]) },
    unrated_people: list(x["unrated_people"]).map((p) => ({ id: str(p["id"]), name: str(p["name"]) })), po_state: PO.includes(po) ? po : null };
}
function readPeriod(v: unknown): PeriodSignals | null {
  if (!v || typeof v !== "object") return null;
  const p = obj(v);
  return { from: str(p["from"]), to: str(p["to"]), approved_hours: n0(p["approved_hours"]), chargeable_hours: n0(p["chargeable_hours"]), labour_cost: nn(p["labour_cost"]), unrated_hours: n0(p["unrated_hours"]), pending_hours: n0(p["pending_hours"]),
    projects: list(p["projects"]).map((x) => ({ project_id: str(x["project_id"]), hours: n0(x["hours"]), chargeable_hours: n0(x["chargeable_hours"]), cost: nn(x["cost"]) })) };
}
export async function fetchLabour(tenantId: string, period?: { from: string; to: string }): Promise<LabourFacts> {
  const { data, error } = await supabase.rpc("project_labour_signals", period ? { _tenant: tenantId, _from: period.from, _to: period.to } : { _tenant: tenantId });
  if (error) throw error;
  const d = obj(data);
  return { today: str(d["today"]), time_enabled: d["time_enabled"] === true, planner_enabled: d["planner_enabled"] === true, levels: readLevels(d["levels"]), people_without_rate: n0(d["people_without_rate"]),
    projects: list(d["projects"]).map(readSignals), period: readPeriod(d["period"]) };
}
export const labourSignalsQuery = (tenantId: string, period?: { from: string; to: string }) =>
  queryOptions({ queryKey: [...financeKey(tenantId), "labour", period?.from ?? "all", period?.to ?? ""], staleTime: 0, gcTime: 0, queryFn: () => fetchLabour(tenantId, period) });

/** Saves the three warning levels; refused if someone else changed them first. */
export async function saveWarningLevels(tenantId: string, l: Omit<WarningLevels, "version">, version: number): Promise<void> {
  const { error } = await supabase.rpc("set_finance_warning_levels", { _tenant: tenantId, _watch: l.watch, _warn: l.warn, _limit: l.limit, _expected_version: version });
  if (error) throw error;
}

/** Budget warnings for the Action Centre. Only the alert wording (hours and percentages, never money) is kept, for five minutes. */
export const budgetAlertsQuery = (tenantId: string) =>
  queryOptions({ queryKey: [...financeKey(tenantId), "budget-alerts"], staleTime: 5 * 60_000, retry: false,
    queryFn: async (): Promise<BudgetAlert[]> => {
      const [fin, labour] = await Promise.all([fetchProjectFinancials(tenantId), fetchLabour(tenantId)]);
      return budgetAlerts(fin.projects.map((p) => ({ facts: p, fin: projectFinancials(p) })), labour.projects, labour.levels);
    } });
