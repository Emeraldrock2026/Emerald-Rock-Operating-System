import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { readAllPages } from "@/lib/read-all-pages";
import type { EmployeeRate, FeePerformanceRow, RateInput } from "@/lib/domain/finance";
import { monthStart, type CostsInput, type ForecastData, type UtilisationData, type UtilisationPerson } from "@/lib/domain/finance-forecast";

/**
 * Finance reads and writes. The database refuses all of these unless the signed-in person is an active Owner/Admin
 * of this business with Commercial switched on (`finance_admin()`), so nothing here widens access. Keys start with
 * ["tenant", tenantId] so switching business drops them, and nothing is kept once the Finance screens close.
 */
const RATE_COLS = "id, employee_id, effective_from, annual_salary, employer_ni, employer_pension, other_costs, annual_productive_hours, charge_out_rate, annual_cost, loaded_hourly_rate, note, version";
const PRIVATE = { staleTime: 0, gcTime: 0 } as const;
export const financeKey = (tenantId: string) => ["tenant", tenantId, "finance"] as const;

export const employeeRatesQuery = (tenantId: string) =>
  queryOptions({
    queryKey: [...financeKey(tenantId), "rates"],
    ...PRIVATE,
    queryFn: async (): Promise<EmployeeRate[]> => {
      const rows = await readAllPages((a, b) => supabase.from("employee_rates").select(RATE_COLS).eq("tenant_id", tenantId)
        .order("employee_id").order("effective_from", { ascending: false }).order("id").range(a, b));
      return rows.map((r) => ({
        id: r.id, employee_id: r.employee_id, effective_from: r.effective_from, annual_salary: Number(r.annual_salary), employer_ni: Number(r.employer_ni),
        employer_pension: Number(r.employer_pension), other_costs: Number(r.other_costs), annual_productive_hours: Number(r.annual_productive_hours),
        charge_out_rate: Number(r.charge_out_rate), annual_cost: Number(r.annual_cost ?? 0), loaded_hourly_rate: Number(r.loaded_hourly_rate ?? 0), note: r.note, version: r.version,
      }));
    },
  });

export interface RateChange { id: string; action: "added" | "corrected" | "removed"; changed_at: string; old_values: Record<string, unknown> | null; new_values: Record<string, unknown> | null }

/** The kept record of every rate added, corrected or removed for one person, newest first. */
export const rateHistoryQuery = (tenantId: string, employeeId: string) =>
  queryOptions({
    queryKey: [...financeKey(tenantId), "rate-history", employeeId],
    ...PRIVATE,
    queryFn: async (): Promise<RateChange[]> => {
      const { data, error } = await supabase.from("employee_rate_changes").select("id, action, changed_at, old_values, new_values")
        .eq("tenant_id", tenantId).eq("employee_id", employeeId).order("changed_at", { ascending: false }).order("id").limit(100);
      if (error) throw error;
      return (data ?? []).map((c) => ({
        id: c.id, action: c.action as RateChange["action"], changed_at: c.changed_at,
        old_values: (c.old_values as Record<string, unknown> | null) ?? null, new_values: (c.new_values as Record<string, unknown> | null) ?? null,
      }));
    },
  });

const num = (v: number | null): number | null => ((v as number | null) === null ? null : Number(v));

/** Worked out in the database from approved time only; money is null wherever hours have no rate for the day worked. */
export const feePerformanceQuery = (tenantId: string) =>
  queryOptions({
    queryKey: [...financeKey(tenantId), "fee-performance"],
    ...PRIVATE,
    queryFn: async (): Promise<FeePerformanceRow[]> => {
      const rows = await readAllPages((a, b) => supabase.rpc("project_fee_performance", { _tenant: tenantId }).range(a, b));
      return rows.map((r) => ({
        project_id: r.project_id, project_reference: r.project_reference, project_name: r.project_name, project_status: r.project_status,
        agreed_fee: num(r.agreed_fee), budget_hours: num(r.budget_hours), time_enabled: r.time_enabled === true,
        approved_chargeable: num(r.approved_chargeable), approved_non_chargeable: num(r.approved_non_chargeable), approved_hours: num(r.approved_hours),
        chargeable_value: num(r.chargeable_value), labour_cost: num(r.labour_cost), contribution: num(r.contribution),
        unrated_chargeable_hours: num(r.unrated_chargeable_hours), unrated_hours: num(r.unrated_hours), unrated_people: num(r.unrated_people),
        first_approved_date: (r.first_approved_date as string | null) ?? null, last_approved_date: (r.last_approved_date as string | null) ?? null,
      }));
    },
  });

/** Adds a dated rate, or corrects `existing` (refused if someone else changed it first). */
export async function saveRate(tenantId: string, employeeId: string, input: RateInput, existing: Pick<EmployeeRate, "id" | "version"> | null): Promise<void> {
  const { error } = await supabase.rpc("set_employee_rate", {
    _tenant: tenantId, _employee: employeeId, _effective_from: input.effective_from, _annual_salary: input.annual_salary, _employer_ni: input.employer_ni,
    _employer_pension: input.employer_pension, _other_costs: input.other_costs, _annual_productive_hours: input.annual_productive_hours,
    _charge_out_rate: input.charge_out_rate, _note: input.note, ...(existing ? { _rate: existing.id, _expected_version: existing.version } : {}),
  });
  if (error) throw error;
}

export async function removeRate(tenantId: string, rate: Pick<EmployeeRate, "id" | "version">): Promise<void> {
  const { error } = await supabase.rpc("remove_employee_rate", { _tenant: tenantId, _rate: rate.id, _expected_version: rate.version });
  if (error) throw error;
}

/* ---------- Utilisation and forecast ---------- */

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(obj) : []);
const n0 = (v: unknown): number => (typeof v === "number" || typeof v === "string" ? Number(v) || 0 : 0);
const nn = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** One month's hours per person, added up in the database. No pay or rate figure is part of it. */
export const utilisationQuery = (tenantId: string, month: string) =>
  queryOptions({
    queryKey: [...financeKey(tenantId), "utilisation", month],
    ...PRIVATE,
    queryFn: async (): Promise<UtilisationData> => {
      const { data, error } = await supabase.rpc("finance_utilisation", { _tenant: tenantId, _month: monthStart(month) });
      if (error) throw error;
      const d = obj(data);
      return {
        month_start: str(d["month_start"]), month_end: str(d["month_end"]), today: str(d["today"]), elapsed_to: typeof d["elapsed_to"] === "string" ? d["elapsed_to"] : null,
        time_enabled: d["time_enabled"] === true, planner_enabled: d["planner_enabled"] === true,
        people: list(d["people"]).map((p): UtilisationPerson => ({
          employee_id: str(p["employee_id"]), full_name: str(p["full_name"]), job_title: str(p["job_title"]), active: p["active"] === true,
          unknown_days: n0(p["unknown_days"]), pattern_hours: n0(p["pattern_hours"]), closure_hours: n0(p["closure_hours"]), leave_hours: n0(p["leave_hours"]),
          available: n0(p["available"]), available_elapsed: n0(p["available_elapsed"]),
          planned: nn(p["planned"]), planned_blocked: nn(p["planned_blocked"]), overload: nn(p["overload"]), free: nn(p["free"]),
          chargeable: nn(p["chargeable"]), non_chargeable: nn(p["non_chargeable"]), internal: nn(p["internal"]), submitted: nn(p["submitted"]), unsubmitted: nn(p["unsubmitted"]),
          weeks_due: nn(p["weeks_due"]), weeks_approved: nn(p["weeks_approved"]), weeks_submitted: nn(p["weeks_submitted"]), weeks_missing: nn(p["weeks_missing"]),
        })),
      };
    },
  });

/** Six months from the current month: approved work to yesterday, planned work from today, staff cost and business costs. */
export const forecastQuery = (tenantId: string) =>
  queryOptions({
    queryKey: [...financeKey(tenantId), "forecast"],
    ...PRIVATE,
    queryFn: async (): Promise<ForecastData> => {
      const { data, error } = await supabase.rpc("finance_forecast", { _tenant: tenantId, _months: 6 });
      if (error) throw error;
      const d = obj(data);
      return {
        today: str(d["today"]), from: str(d["from"]), to: str(d["to"]), time_enabled: d["time_enabled"] === true, planner_enabled: d["planner_enabled"] === true,
        months: list(d["months"]).map((m) => ({
          month: str(m["month"]), active_people: n0(m["active_people"]), uncosted_people: n0(m["uncosted_people"]), part_costed_people: n0(m["part_costed_people"]),
          staff_cost: n0(m["staff_cost"]), overheads: nn(m["overheads"]), other_expenses: nn(m["other_expenses"]), costs_note: str(m["costs_note"]), costs_version: nn(m["costs_version"]),
          submitted_hours: nn(m["submitted_hours"]), unsubmitted_hours: nn(m["unsubmitted_hours"]), unconfirmed_planned_hours: nn(m["unconfirmed_planned_hours"]),
        })),
        work: list(d["work"]).map((w) => ({
          month: str(w["month"]), project_id: str(w["project_id"]), approved_chargeable_hours: n0(w["approved_chargeable_hours"]),
          approved_non_chargeable_hours: n0(w["approved_non_chargeable_hours"]), approved_value: n0(w["approved_value"]), approved_unrated_hours: n0(w["approved_unrated_hours"]),
          planned_hours: n0(w["planned_hours"]), planned_value: n0(w["planned_value"]), planned_unrated_hours: n0(w["planned_unrated_hours"]), conflict_hours: n0(w["conflict_hours"]),
        })),
        projects: list(d["projects"]).map((p) => ({
          project_id: str(p["project_id"]), reference: str(p["reference"]), name: str(p["name"]), status: str(p["status"]), agreed_fee: nn(p["agreed_fee"]),
          lifetime_value: nn(p["lifetime_value"]), lifetime_unrated_hours: nn(p["lifetime_unrated_hours"]),
        })),
      };
    },
  });

/** Records one month's overheads and other expenses. `version` is null when nothing is recorded for the month yet. */
export async function saveMonthCosts(tenantId: string, month: string, input: CostsInput, version: number | null): Promise<void> {
  const { error } = await supabase.rpc("set_finance_month_costs", {
    _tenant: tenantId, _month: month, _overheads: input.overheads as number, _other_expenses: input.other_expenses as number, _note: input.note,
    ...(version === null ? {} : { _expected_version: version }),
  });
  if (error) throw error;
}
