import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { readAllPages } from "@/lib/read-all-pages";
import type { HistoricPayload, NumberingSettings, RegisterEntry } from "@/lib/domain/project-numbering";

/**
 * Project numbering reads and actions. The register and its settings are read-only to the app: every number is issued,
 * registered or confirmed by a checked database action, so two people can never be given the same number.
 * Reading any of this never reserves a number.
 */
export const numberingKey = (tenantId: string) => ["tenant", tenantId, "numbering"] as const;

export interface Numbering { settings: NumberingSettings | null; company: string }

/** Null settings means this business keeps its simple sequential references. Employees get null too: the database shows them nothing. */
export const numberingQuery = (tenantId: string) =>
  queryOptions({
    queryKey: [...numberingKey(tenantId), "settings"],
    staleTime: 0,
    queryFn: async (): Promise<Numbering> => {
      const [s, t] = await Promise.all([
        supabase.from("project_numbering_settings").select("reserved_through, next_number, confirmed_at, version").eq("tenant_id", tenantId).maybeSingle(),
        supabase.from("tenants").select("project_prefix").eq("id", tenantId).maybeSingle(),
      ]);
      if (s.error) throw s.error;
      if (t.error) throw t.error;
      return { settings: s.data, company: t.data?.project_prefix ?? "" };
    },
  });

export const registerQuery = (tenantId: string) =>
  queryOptions({
    queryKey: [...numberingKey(tenantId), "register"],
    staleTime: 0,
    queryFn: async (): Promise<RegisterEntry[]> => {
      const rows = await readAllPages((a, b) => supabase.from("project_numbers")
        .select("id, number, year2, sector, service, reference, source, title, note, project_id, opportunity_id, created_at").eq("tenant_id", tenantId).order("number", { ascending: false }).range(a, b));
      return rows.map((r) => ({ ...r, source: r.source === "issued" ? "issued" : "historic" }));
    },
  });

export async function registerHistoric(tenantId: string, v: HistoricPayload, requestId: string, projectVersion: number | null): Promise<void> {
  const { error } = await supabase.rpc("register_historic_number", { _tenant: tenantId, _year2: v.year2, _number: v.number, _sector: v.sector, _service: v.service, _title: v.title, _note: v.note,
    _request_id: requestId, ...(v.project_id && projectVersion !== null ? { _project: v.project_id, _project_version: projectVersion } : {}) });
  if (error) throw error;
}

/** Gives a project a historic reference that is already in the register and not linked to anything. */
export async function assignProjectNumber(tenantId: string, projectId: string, numberId: string, projectVersion: number): Promise<void> {
  const { error } = await supabase.rpc("assign_project_number", { _tenant: tenantId, _project: projectId, _number: numberId, _expected_version: projectVersion });
  if (error) throw error;
}

export async function removeHistoric(tenantId: string, numberId: string, reason: string): Promise<void> {
  const { error } = await supabase.rpc("remove_historic_number", { _tenant: tenantId, _number: numberId, _reason: reason });
  if (error) throw error;
}

export async function confirmNextNumber(tenantId: string, next: number, version: number): Promise<void> {
  const { error } = await supabase.rpc("confirm_next_project_number", { _tenant: tenantId, _next: next, _confirmed: true, _expected_version: version });
  if (error) throw error;
}

/** Reserves the next number for an opportunity, or (Owner/Admin only) gives it a registered historic one. Returns the full reference. */
export async function reserveOpportunityNumber(tenantId: string, opportunityId: string, version: number, v: { sector: string; service: string } | { numberId: string } | "project"): Promise<string> {
  const { data, error } = await supabase.rpc("reserve_opportunity_number", { _tenant: tenantId, _opportunity: opportunityId, _expected_version: version,
    // A won enquiry takes exactly the reference its project holds; the database ignores any codes for it.
    ...(v === "project" ? { _sector: "", _service: "" } : "numberId" in v ? { _sector: "", _service: "", _number: v.numberId } : { _sector: v.sector, _service: v.service }) });
  if (error) throw error;
  return data;
}
