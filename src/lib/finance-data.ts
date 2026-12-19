import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { readAllPages } from "@/lib/read-all-pages";
import type { EmployeeRate, FeePerformanceRow, RateInput } from "@/lib/domain/finance";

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
