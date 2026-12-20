import { queryOptions, type QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import type { FeeAgreement, FeeBasis, FeeCharge, FeePosition, Variation, VariationStatus } from "@/lib/domain/fees";

/**
 * Fee management reads and actions. The database decides who may do what: commercial access to the project for
 * agreements, variations and agreed charges; an Owner/Admin with Commercial on for billing figures and invoice drafts.
 * Every write goes through a database function. Nothing is kept once the screen closes.
 */
const PRIVATE = { staleTime: 0, gcTime: 0 } as const;
export const feeKey = (tenantId: string) => ["tenant", tenantId, "fees"] as const;
type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const sn = (v: unknown): string | null => (typeof v === "string" ? v : null);
const nn = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const n0 = (v: unknown): number => Number(v ?? 0) || 0;

function toAgreement(v: unknown): FeeAgreement | null {
  if (!v || typeof v !== "object") return null;
  const a = obj(v);
  return { basis: str(a["basis"]) as FeeBasis, original_fee: nn(a["original_fee"]), original_hours: nn(a["original_hours"]), hours_per_day: nn(a["hours_per_day"]), unit_rate: nn(a["unit_rate"]),
    monthly_amount: nn(a["monthly_amount"]), appointment_id: sn(a["appointment_id"]), agreement_reference: str(a["agreement_reference"]), agreed_on: sn(a["agreed_on"]), note: str(a["note"]), version: n0(a["version"]) };
}
function toPosition(v: unknown): FeePosition {
  const p = obj(v), ap = obj(p["approved"]), pe = obj(p["pending"]);
  const b = p["billing"] && typeof p["billing"] === "object" ? obj(p["billing"]) : null, w = p["work"] && typeof p["work"] === "object" ? obj(p["work"]) : null;
  return {
    project_id: str(p["project_id"]), reference: str(p["reference"]), name: str(p["name"]), status: str(p["status"]), client_name: sn(p["client_name"]),
    agreement: toAgreement(p["agreement"]), agreed_fee: nn(p["agreed_fee"]), budget_hours: nn(p["budget_hours"]),
    approved: { count: n0(ap["count"]), fee: n0(ap["fee"]), hours: n0(ap["hours"]) },
    pending: { count: n0(pe["count"]), fee: n0(pe["fee"]), hours: n0(pe["hours"]), unpriced: n0(pe["unpriced"]), submitted: n0(pe["submitted"]) },
    billing: b ? { time: n0(b["time"]), charges: n0(b["charges"]), expenses: n0(b["expenses"]), invoiced: n0(b["invoiced"]) } : null,
    work: w ? { time_enabled: w["time_enabled"] === true, approved_hours: nn(w["approved_hours"]), chargeable_value: nn(w["chargeable_value"]), unrated_hours: nn(w["unrated_hours"]) } : null,
  };
}

/** Every project under fee management that this person may see. */
export const feePositionsQuery = (tenantId: string) =>
  queryOptions({
    queryKey: [...feeKey(tenantId), "positions"], ...PRIVATE,
    queryFn: async (): Promise<FeePosition[]> => {
      const { data, error } = await supabase.rpc("fee_position", { _tenant: tenantId });
      if (error) throw error;
      return (Array.isArray(data) ? data : []).map(toPosition);
    },
  });
/** One project, whether or not it is under fee management yet. null = not visible to this person. */
export const feePositionQuery = (tenantId: string, projectId: string) =>
  queryOptions({
    queryKey: [...feeKey(tenantId), "position", projectId], ...PRIVATE,
    queryFn: async (): Promise<FeePosition | null> => {
      const { data, error } = await supabase.rpc("fee_position", { _tenant: tenantId, _project: projectId });
      if (error) throw error;
      const first = Array.isArray(data) ? data[0] : null;
      return first ? toPosition(first) : null;
    },
  });

const VAR_COLS = "id, reference, title, request_details, requested_by, requested_on, change_record_id, price, extra_hours, programme_impact, programme_days, valid_until, status, submitted_on, submitted_to, decided_on, authoriser, evidence_reference, decision_note, approved_price, approved_hours, version, created_at";
export const variationsQuery = (tenantId: string, projectId: string) =>
  queryOptions({
    queryKey: [...feeKey(tenantId), "variations", projectId], ...PRIVATE,
    queryFn: async (): Promise<Variation[]> => {
      const { data, error } = await supabase.from("fee_variations").select(VAR_COLS).eq("tenant_id", tenantId).eq("project_id", projectId).order("created_at", { ascending: false }).order("id").limit(500);
      if (error) throw error;
      return (data ?? []).map((v) => ({ ...v, status: v.status as VariationStatus, price: nn(v.price), extra_hours: nn(v.extra_hours), approved_price: nn(v.approved_price), approved_hours: nn(v.approved_hours) }));
    },
  });
export interface VariationEvent { id: string; action: string; detail: Obj; occurred_at: string }
export const variationEventsQuery = (tenantId: string, variationId: string) =>
  queryOptions({
    queryKey: [...feeKey(tenantId), "variation-events", variationId], ...PRIVATE,
    queryFn: async (): Promise<VariationEvent[]> => {
      const { data, error } = await supabase.from("fee_variation_events").select("id, action, detail, occurred_at").eq("tenant_id", tenantId).eq("variation_id", variationId).order("occurred_at").order("id").limit(200);
      if (error) throw error;
      return (data ?? []).map((e) => ({ ...e, detail: obj(e.detail) }));
    },
  });

/** Agreed charges, with the live invoice draft each is on where Finance may see it. */
export const feeChargesQuery = (tenantId: string, projectId: string, finance: boolean) =>
  queryOptions({
    queryKey: [...feeKey(tenantId), "charges", projectId, finance], ...PRIVATE,
    queryFn: async (): Promise<FeeCharge[]> => {
      const { data, error } = await supabase.from("fee_charges").select("id, kind, label, amount, period_month, due_on, achieved_on, variation_id, status, cancel_reason, version")
        .eq("tenant_id", tenantId).eq("project_id", projectId).order("created_at").order("id").limit(500);
      if (error) throw error;
      const live = new Map<string, { id: string; reference: string; status: string }>();
      if (finance && data?.length) {
        const on = await supabase.from("invoice_draft_charges").select("charge_id, invoice_drafts!inner(id, reference, status)").eq("tenant_id", tenantId).eq("active", true).in("charge_id", data.map((c) => c.id));
        if (on.error) throw on.error;
        for (const r of on.data ?? []) { const d = obj(r.invoice_drafts); live.set(r.charge_id, { id: str(d["id"]), reference: str(d["reference"]), status: str(d["status"]) }); }
      }
      return (data ?? []).map((c) => ({ ...c, kind: c.kind as FeeCharge["kind"], status: c.status as FeeCharge["status"], amount: Number(c.amount), draft: live.get(c.id) ?? null }));
    },
  });

export interface FeeLinks { appointments: { id: string; title: string }[]; changes: { id: string; reference: string; title: string }[] }
/** Appointments and change-register entries on the project that an agreement or request can point to. Empty when not visible. */
export const feeLinksQuery = (tenantId: string, projectId: string) =>
  queryOptions({
    queryKey: [...feeKey(tenantId), "links", projectId], ...PRIVATE,
    queryFn: async (): Promise<FeeLinks> => {
      const [a, c] = await Promise.all([
        supabase.from("project_appointments").select("id, title").eq("tenant_id", tenantId).eq("project_id", projectId).order("created_at").limit(100),
        supabase.from("project_records").select("id, reference, title").eq("tenant_id", tenantId).eq("project_id", projectId).eq("module_id", "change_control").order("reference").limit(500),
      ]);
      return { appointments: a.error ? [] : (a.data ?? []), changes: c.error ? [] : (c.data ?? []) };
    },
  });

export async function setFeeAgreement(tenantId: string, projectId: string, version: number | null, data: Record<string, string | number | null>): Promise<void> {
  const { error } = await supabase.rpc("set_fee_agreement", { _tenant: tenantId, _project: projectId, _expected_version: version as number, _data: data as Json });
  if (error) throw error;
}
export async function saveVariation(tenantId: string, projectId: string, v: Pick<Variation, "id" | "version"> | null, data: Record<string, string | number | null>, requestId: string): Promise<string> {
  const { data: out, error } = await supabase.rpc("save_fee_variation", { _tenant: tenantId, _project: projectId, _variation: (v?.id ?? null) as string, _expected_version: (v?.version ?? null) as number, _data: data as Json, _request_id: requestId });
  if (error) throw error;
  return str(obj(out)["reference"]);
}
/** The same request id is sent if the confirm is repeated, so an approval changes the fee once. */
export async function moveVariation(tenantId: string, v: Pick<Variation, "id" | "version">, action: string, data: Record<string, string>, requestId: string): Promise<void> {
  const { error } = await supabase.rpc("move_fee_variation", { _tenant: tenantId, _variation: v.id, _expected_version: v.version, _action: action, _data: data as Json, _request_id: requestId });
  if (error) throw error;
}
export async function saveFeeCharge(tenantId: string, projectId: string, data: Record<string, string | number | null>, requestId: string): Promise<void> {
  const { error } = await supabase.rpc("save_fee_charge", { _tenant: tenantId, _project: projectId, _data: data as Json, _request_id: requestId });
  if (error) throw error;
}
export async function updateFeeCharge(tenantId: string, c: Pick<FeeCharge, "id" | "version">, action: "cancel" | "achieved", data: Record<string, string>): Promise<void> {
  const { error } = await supabase.rpc("update_fee_charge", { _tenant: tenantId, _charge: c.id, _expected_version: c.version, _action: action, _data: data as Json });
  if (error) throw error;
}
/** Makes one internal invoice draft from agreed charges. No timesheet entries are created, and nothing is sent or issued. */
export async function createChargeDraft(tenantId: string, projectId: string, input: { chargeIds: string[]; invoiceDate: string; dueDate: string; po: string; note: string; vatRate: number | null; total: number; requestId: string }): Promise<string> {
  const { data, error } = await supabase.rpc("create_fee_charge_draft", { _tenant: tenantId, _project: projectId, _charge_ids: input.chargeIds, _invoice_date: input.invoiceDate, _due_date: input.dueDate,
    _po_reference: input.po, _note: input.note, _vat_rate: input.vatRate as number, _expected_value: input.total, _request_id: input.requestId });
  if (error) throw error;
  return str(obj(data)["id"]);
}
/** After any fee change, re-read fees, the project's fee panel, and Finance (drafts, billing, profitability). */
export function refreshFees(qc: QueryClient, tenantId: string, projectId: string) {
  return Promise.all([
    qc.invalidateQueries({ queryKey: feeKey(tenantId) }),
    qc.invalidateQueries({ queryKey: ["tenant", tenantId, "finance"] }),
    qc.invalidateQueries({ queryKey: ["tenant", tenantId, "commercial", projectId] }),
  ]);
}
