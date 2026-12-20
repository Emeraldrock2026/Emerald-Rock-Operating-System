import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { profileObject } from "@/lib/domain/client-profile";
import { readFinalSnapshot, type FinalSnapshot, type InvoiceSettings, type SettingsForm } from "@/lib/domain/final-invoice";
import { financeKey } from "@/lib/finance-data";

/** Final invoices and the business invoice details. The database refuses every read and action unless the signed-in person is an Owner/Admin with Commercial on. */
const PRIVATE = { staleTime: 0, gcTime: 0 } as const;

export const invoiceSettingsQuery = (tenantId: string) =>
  queryOptions({
    queryKey: [...financeKey(tenantId), "invoice-settings"],
    ...PRIVATE,
    queryFn: async (): Promise<InvoiceSettings | null> => {
      const { data, error } = await supabase.from("invoice_settings")
        .select("legal_name, address, company_number, vat_number, payment_details, terms, number_prefix, next_number, numbering_confirmed_at, version").eq("tenant_id", tenantId).maybeSingle();
      if (error) throw error;
      return data;
    },
  });

export interface FinalInvoice {
  id: string; invoice_number: string; issue_date: string; due_date: string; net: number; vat_rate: number; vat: number; gross: number;
  generated_at: string; issued_invoice_id: string | null; issued_at: string | null; issued_cancelled: boolean; cancelled_at: string | null; cancel_reason: string | null; snapshot: FinalSnapshot;
}
export interface DraftFinals { finals: FinalInvoice[]; issuedByHand: boolean; billTo: string }

/** Every final invoice made from one draft, newest first, whether a hand-entered issued invoice already uses the draft, and a suggested billing address from the client's profile. */
export const draftFinalsQuery = (tenantId: string, draftId: string, clientId: string, clientName: string) =>
  queryOptions({
    queryKey: [...financeKey(tenantId), "final-invoices", draftId],
    ...PRIVATE,
    queryFn: async (): Promise<DraftFinals> => {
      const rows = await supabase.from("final_invoices")
        .select("id, invoice_number, issue_date, due_date, net, vat_rate, vat, gross, generated_at, issued_invoice_id, issued_at, cancelled_at, cancel_reason, snapshot")
        .eq("tenant_id", tenantId).eq("draft_id", draftId).order("generated_at", { ascending: false }).order("id").limit(200);
      if (rows.error) throw rows.error;
      const issued = await supabase.from("issued_invoices").select("id, cancelled_at").eq("tenant_id", tenantId).eq("draft_id", draftId).limit(200);
      if (issued.error) throw issued.error;
      const client = await supabase.from("clients").select("profile").eq("tenant_id", tenantId).eq("id", clientId).maybeSingle();
      if (client.error) throw client.error;
      const profile = profileObject(client.data?.profile);
      const address = (profile["correspondence_address"] ?? "").trim() || (profile["registered_address"] ?? "").trim();
      const cancelled = new Map((issued.data ?? []).map((i) => [i.id, i.cancelled_at !== null]));
      const linked = new Set((rows.data ?? []).map((f) => f.issued_invoice_id));
      return {
        finals: (rows.data ?? []).map((f) => ({ ...f, net: Number(f.net), vat_rate: Number(f.vat_rate), vat: Number(f.vat), gross: Number(f.gross), issued_cancelled: f.issued_invoice_id ? cancelled.get(f.issued_invoice_id) === true : false, snapshot: readFinalSnapshot(f.snapshot) })),
        issuedByHand: (issued.data ?? []).some((i) => i.cancelled_at === null && !linked.has(i.id)),
        billTo: address ? `${(profile["legal_name"] ?? "").trim() || clientName}\n${address}` : "",
      };
    },
  });

export async function saveInvoiceSettings(tenantId: string, version: number | null, f: SettingsForm): Promise<void> {
  const { error } = await supabase.rpc("set_invoice_settings", { _tenant: tenantId, _expected_version: version as number, _legal_name: f.legalName, _address: f.address,
    _company_number: f.companyNumber, _vat_number: f.vatNumber, _payment_details: f.paymentDetails, _terms: f.terms });
  if (error) throw error;
}
export async function confirmInvoiceNumbering(tenantId: string, version: number, prefix: string, next: number): Promise<void> {
  const { error } = await supabase.rpc("confirm_invoice_numbering", { _tenant: tenantId, _expected_version: version, _prefix: prefix, _next_number: next });
  if (error) throw error;
}
/** The same request id is sent if the confirm is repeated, so one invoice and one number are used. */
export async function createFinalInvoice(tenantId: string, a: { draftId: string; version: number; requestId: string; billTo: string; vatRate: number | null; gross: number }): Promise<{ id: string; number: string; repeat: boolean }> {
  const { data, error } = await supabase.rpc("generate_final_invoice", { _tenant: tenantId, _draft: a.draftId, _expected_version: a.version, _request_id: a.requestId, _bill_to: a.billTo,
    _vat_rate: a.vatRate as number, _expected_gross: a.gross, _confirm: true });
  if (error) throw error;
  const d = (data ?? {}) as Record<string, unknown>;
  return { id: String(d["id"] ?? ""), number: String(d["invoice_number"] ?? ""), repeat: d["repeat"] === true };
}
export async function issueFinalInvoice(tenantId: string, finalId: string, requestId: string): Promise<void> {
  const { error } = await supabase.rpc("issue_final_invoice", { _tenant: tenantId, _final: finalId, _request_id: requestId });
  if (error) throw error;
}
export async function cancelFinalInvoice(tenantId: string, finalId: string, reason: string): Promise<void> {
  const { error } = await supabase.rpc("cancel_final_invoice", { _tenant: tenantId, _final: finalId, _reason: reason });
  if (error) throw error;
}
