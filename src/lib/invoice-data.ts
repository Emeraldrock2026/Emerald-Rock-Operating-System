import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { readAllPages } from "@/lib/read-all-pages";
import { financeKey } from "@/lib/finance-data";
import { readRateBasis, readTimeRule } from "@/lib/billing-data";
import type { DraftStatus, EligibleProject, OverridePayload } from "@/lib/domain/invoicing";
import type { ExportDraft, ExportForm, ExportLine } from "@/lib/domain/xero-export";

/**
 * Invoice drafts. Every read and action is refused by the database unless the signed-in person is an active
 * Owner/Admin with Commercial on. Keys sit under the Finance key, so switching business drops them, and nothing
 * is kept once the screen closes. Only the client narrative of a time entry is ever read, never the private note.
 */
const PRIVATE = { staleTime: 0, gcTime: 0 } as const;
type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(obj) : []);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const nn = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

export interface Eligible { time_enabled: boolean; projects: EligibleProject[] }

export const invoiceEligibleQuery = (tenantId: string, from: string, to: string) =>
  queryOptions({
    queryKey: [...financeKey(tenantId), "invoice-eligible", from, to],
    ...PRIVATE,
    queryFn: async (): Promise<Eligible> => {
      const { data, error } = await supabase.rpc("invoice_eligible", { _tenant: tenantId, _from: from, _to: to });
      if (error) throw error;
      const d = obj(data);
      return {
        time_enabled: d["time_enabled"] === true,
        projects: list(d["projects"]).map((p) => ({
          project_id: str(p["project_id"]), reference: str(p["reference"]), name: str(p["name"]),
          client_id: typeof p["client_id"] === "string" ? p["client_id"] : null, client_name: typeof p["client_name"] === "string" ? p["client_name"] : null,
          agreed_fee: nn(p["agreed_fee"]), drafted_value: Number(p["drafted_value"] ?? 0), time_rule: readTimeRule(p["time_rule"]),
          lines: list(p["lines"]).map((l) => ({
            line_id: str(l["line_id"]), employee_id: str(l["employee_id"]), employee_name: str(l["employee_name"]), work_date: str(l["work_date"]),
            hours: Number(l["hours"] ?? 0), rate: nn(l["rate"]), narrative: str(l["narrative"]), exported_before: l["exported_before"] === true, rate_basis: readRateBasis(l["rate_basis"]), value: nn(l["value"]),
          })),
        })),
      };
    },
  });

const DRAFT_COLS = "id, reference, project_id, client_id, project_reference, project_name, client_name, period_from, period_to, invoice_date, due_date, po_reference, note, status, line_count, total_hours, total_value, void_reason, voided_at, reviewed_at, created_at, version, expense_total, vat_rate, fee_total";
export interface InvoiceDraft {
  id: string; reference: string; project_id: string; client_id: string; project_reference: string; project_name: string; client_name: string;
  period_from: string; period_to: string; invoice_date: string; due_date: string; po_reference: string; note: string; status: DraftStatus;
  line_count: number; total_hours: number; total_value: number; void_reason: string | null; voided_at: string | null; reviewed_at: string | null; created_at: string; version: number;
  /** Recharged expenses, kept apart from labour (`total_value`). 0 on older drafts. */
  expense_total: number;
  /** The VAT rate chosen for the draft. 0 is a stated rate; null means none was chosen. */
  vat_rate: number | null;
  /** Agreed fee charges on the draft (instalments, retainers, milestones), apart from time and expenses. 0 on drafts made from time. */
  fee_total: number;
}
type DraftRow = Omit<InvoiceDraft, "status" | "total_hours" | "total_value" | "expense_total" | "vat_rate" | "fee_total"> & { fee_total?: number | string | null; status: string; total_hours: number | string; total_value: number | string; expense_total: number | string | null; vat_rate: number | string | null };
const toDraft = (r: DraftRow): InvoiceDraft => ({ ...r, status: r.status as DraftStatus, total_hours: Number(r.total_hours), total_value: Number(r.total_value), expense_total: Number(r.expense_total ?? 0), vat_rate: nn(r.vat_rate), fee_total: Number(r.fee_total ?? 0) });

export const invoiceDraftsQuery = (tenantId: string) =>
  queryOptions({
    queryKey: [...financeKey(tenantId), "invoice-drafts"],
    ...PRIVATE,
    queryFn: async (): Promise<InvoiceDraft[]> => {
      const rows = await readAllPages((a, b) => supabase.from("invoice_drafts").select(DRAFT_COLS).eq("tenant_id", tenantId)
        .order("created_at", { ascending: false }).order("id").range(a, b));
      return rows.map(toDraft);
    },
  });

export interface DraftLine { id: string; employee_id: string; employee_name: string; work_date: string; hours: number; standard_rate: number | null; rate: number; rate_overridden: boolean; value: number; narrative: string;
  /** Where the rate came from. For an agreed day rate, `day_rate` and `hours_per_day` are frozen with the line and `rate` is the hourly figure for display. */
  rate_basis: "employee" | "agreed_hourly" | "agreed_day"; day_rate: number | null; hours_per_day: number | null }
export interface DraftEvent { id: string; action: "created" | "reviewed" | "review_withdrawn" | "voided"; reason: string; occurred_at: string }
/** One recorded Xero CSV export. The file itself is never stored. */
export interface DraftExport { id: string; xero_invoice_number: string; xero_contact_name: string; account_code: string; tax_type: string; reference: string; row_count: number; total_value: number; repeat: boolean; exported_at: string }
/** One frozen expense line. `receipt_path` is a private reference, never a copy of the receipt. `active` is false once the draft is voided. */
export interface DraftExpense { id: string; expense_date: string; category: string; details: string; person: string; amount: number; receipt_path: string | null; active: boolean }
/** One agreed fee charge frozen onto the draft. `active` is false once the draft is voided. */
export interface DraftCharge { id: string; kind: string; label: string; amount: number; active: boolean }
export interface DraftDetail { draft: InvoiceDraft; lines: DraftLine[]; expenses: DraftExpense[]; charges: DraftCharge[]; events: DraftEvent[]; exports: DraftExport[] }

/** One draft with its frozen lines and its history. null = no such draft in this business. */
export const invoiceDraftQuery = (tenantId: string, draftId: string) =>
  queryOptions({
    queryKey: [...financeKey(tenantId), "invoice-draft", draftId],
    ...PRIVATE,
    queryFn: async (): Promise<DraftDetail | null> => {
      const { data, error } = await supabase.from("invoice_drafts").select(DRAFT_COLS).eq("tenant_id", tenantId).eq("id", draftId).maybeSingle();
      if (error) throw error;
      if (!data) return null;
      const lines = await readAllPages((a, b) => supabase.from("invoice_draft_lines")
        .select("id, employee_id, employee_name, work_date, hours, standard_rate, rate, rate_overridden, value, narrative, rate_basis, day_rate, hours_per_day")
        .eq("tenant_id", tenantId).eq("draft_id", draftId).order("work_date").order("employee_name").order("id").range(a, b));
      const expenses = await readAllPages((a, b) => supabase.from("invoice_draft_expenses").select("id, expense_date, category, details, person, amount, receipt_path, active")
        .eq("tenant_id", tenantId).eq("draft_id", draftId).order("expense_date").order("id").range(a, b));
      const charges = await supabase.from("invoice_draft_charges").select("id, kind, label, amount, active")
        .eq("tenant_id", tenantId).eq("draft_id", draftId).order("created_at").order("id").limit(200);
      if (charges.error) throw charges.error;
      const events = await supabase.from("invoice_draft_events").select("id, action, reason, occurred_at")
        .eq("tenant_id", tenantId).eq("draft_id", draftId).order("occurred_at").order("id").limit(200);
      if (events.error) throw events.error;
      const exports = await supabase.from("invoice_draft_exports")
        .select("id, xero_invoice_number, xero_contact_name, account_code, tax_type, reference, row_count, total_value, repeat, exported_at")
        .eq("tenant_id", tenantId).eq("draft_id", draftId).order("exported_at").order("id").limit(200);
      if (exports.error) throw exports.error;
      return {
        draft: toDraft(data),
        lines: lines.map((l) => ({ ...l, hours: Number(l.hours), standard_rate: nn(l.standard_rate), rate: Number(l.rate), value: Number(l.value), rate_basis: readRateBasis(l.rate_basis), day_rate: nn(l.day_rate), hours_per_day: nn(l.hours_per_day) })),
        expenses: expenses.map((x) => ({ ...x, amount: Number(x.amount) })),
        charges: (charges.data ?? []).map((x) => ({ ...x, amount: Number(x.amount) })),
        events: (events.data ?? []).map((e) => ({ ...e, action: e.action as DraftEvent["action"] })),
        exports: (exports.data ?? []).map((x) => ({ ...x, total_value: Number(x.total_value) })),
      };
    },
  });

export interface CreateDraftInput {
  projectId: string; from: string; to: string; invoiceDate: string; dueDate: string; poReference: string; note: string;
  overrides: OverridePayload[]; lines: number; hours: number; value: number;
  /** The exact time entries the preview showed; the draft is refused if different ones would be used. */
  lineIds: string[];
  /** The same id is sent if the confirm is repeated, so the database creates one draft, not two. */
  requestId: string;
}

export async function createInvoiceDraft(tenantId: string, input: CreateDraftInput): Promise<string> {
  const { data, error } = await supabase.rpc("confirm_invoice_draft", {
    _tenant: tenantId, _project: input.projectId, _from: input.from, _to: input.to, _invoice_date: input.invoiceDate, _due_date: input.dueDate,
    _po_reference: input.poReference, _note: input.note, _overrides: input.overrides as unknown as Json, _expected_lines: input.lines,
    _expected_hours: input.hours, _expected_value: input.value, _request_id: input.requestId, _expected_line_ids: input.lineIds,
  });
  if (error) throw error;
  return data as string;
}

export async function setInvoiceDraftStatus(tenantId: string, draft: Pick<InvoiceDraft, "id" | "version">, action: "review" | "unreview" | "void", reason: string): Promise<void> {
  const { error } = await supabase.rpc("set_invoice_draft_status", { _tenant: tenantId, _draft: draft.id, _action: action, _reason: reason, _expected_version: draft.version });
  if (error) throw error;
}

export interface RecordedExport { repeat: boolean; draft: ExportDraft; lines: ExportLine[] }

/**
 * Asks the database to check the draft as it is now (still reviewed, unchanged, adds up, number not used elsewhere),
 * record the export, and hand back the frozen figures the file must be built from. Nothing is sent anywhere.
 */
export async function recordInvoiceExport(tenantId: string, draft: Pick<InvoiceDraft, "id" | "version">, form: ExportForm, rowCount: number, total: number, confirmRepeat: boolean): Promise<RecordedExport> {
  const { data, error } = await supabase.rpc("record_invoice_export", {
    _tenant: tenantId, _draft: draft.id, _expected_version: draft.version, _xero_invoice_number: form.invoiceNumber, _xero_contact_name: form.contactName,
    _account_code: form.accountCode, _tax_type: form.taxType, _reference: form.reference, _row_count: rowCount, _total_value: total, _confirm_repeat: confirmRepeat,
  });
  if (error) throw error;
  const d = obj(obj(data)["draft"]);
  return {
    repeat: obj(data)["repeat"] === true,
    draft: { project_reference: str(d["project_reference"]), project_name: str(d["project_name"]), invoice_date: str(d["invoice_date"]), due_date: str(d["due_date"]), total_hours: Number(d["total_hours"] ?? 0), total_value: Number(d["total_value"] ?? 0) },
    lines: list(obj(data)["lines"]).map((l) => ({ id: str(l["id"]), employee_id: str(l["employee_id"]), employee_name: str(l["employee_name"]), work_date: str(l["work_date"]), hours: Number(l["hours"] ?? 0), rate: Number(l["rate"] ?? 0), value: Number(l["value"] ?? 0), rate_basis: readRateBasis(l["rate_basis"]), day_rate: nn(l["day_rate"]), hours_per_day: nn(l["hours_per_day"]) })),
  };
}
