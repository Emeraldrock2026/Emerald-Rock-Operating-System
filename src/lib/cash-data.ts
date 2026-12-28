import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { readAllPages } from "@/lib/read-all-pages";
import { financeKey } from "@/lib/finance-data";
import type { CashPosition, IssuedInvoiceInput, OpenInvoice, XeroCash, XeroCashItem } from "@/lib/domain/cash-flow";

/**
 * Cash flow and payment tracking. Every read and action is refused by the database unless the signed-in person is an
 * active Owner/Admin with Commercial on. Keys sit under the Finance key, so switching business drops them, and
 * nothing is kept once the screen closes. Nothing here sends, posts or connects to a bank or to Xero.
 */
const PRIVATE = { staleTime: 0, gcTime: 0 } as const;
type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(obj) : []);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const date = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const nn = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const days = (v: unknown) => list(v).map((d) => ({ day: str(d["day"]), amount: Number(d["amount"] ?? 0) }));

function xeroCash(v: unknown): XeroCash | null {
  if (!v) return null;
  const x = obj(v);
  const status = str(x["status"]);
  return {
    status: status === "pending" || status === "connected" || status === "reauthorise" ? status : null, organisation: date(x["organisation"]),
    last_success_at: date(x["last_success_at"]), last_error: date(x["last_error"]), paid_after_balance: nn(x["paid_after_balance"]),
    restricted: x["restricted"] === true,
    items: list(x["items"]).map((i): XeroCashItem => ({
      id: str(i["id"]), xero_invoice_id: str(i["xero_invoice_id"]), invoice_number: str(i["invoice_number"]), contact_name: str(i["contact_name"]),
      due_date: date(i["due_date"]), expected_date: date(i["expected_date"]), total: Number(i["total"] ?? 0), amount_paid: nn(i["amount_paid"]),
      amount_credited: nn(i["amount_credited"]), amount_due: Number(i["amount_due"] ?? 0), state: str(i["state"]) as XeroCashItem["state"], version: Number(i["version"] ?? 0),
    })),
  };
}

/** Opening balance, movements since it, open invoices and planned outflows, added up in the database in one read. */
export const cashPositionQuery = (tenantId: string) =>
  queryOptions({
    queryKey: [...financeKey(tenantId), "cash", "position"],
    ...PRIVATE,
    queryFn: async (): Promise<CashPosition> => {
      const { data, error } = await supabase.rpc("cash_position", { _tenant: tenantId });
      if (error) throw error;
      const d = obj(data);
      const o = d["opening"] ? obj(d["opening"]) : null;
      return {
        today: str(d["today"]),
        opening: o ? { balance_date: str(o["balance_date"]), amount: Number(o["amount"] ?? 0), note: str(o["note"]), recorded_at: str(o["recorded_at"]) } : null,
        reserve: nn(d["reserve"]), reserve_version: nn(d["reserve_version"]),
        actual_in: days(d["actual_in"]), actual_out: days(d["actual_out"]),
        open_invoices: list(d["open_invoices"]).map((i): OpenInvoice => ({
          id: str(i["id"]), invoice_number: str(i["invoice_number"]), client_id: str(i["client_id"]), client_name: str(i["client_name"]),
          issue_date: str(i["issue_date"]), due_date: str(i["due_date"]), gross_total: Number(i["gross_total"] ?? 0), received: Number(i["received"] ?? 0),
          outstanding: Number(i["outstanding"] ?? 0), expected_date: date(i["expected_date"]), follow_up_note: str(i["follow_up_note"]),
          last_received_on: date(i["last_received_on"]), version: Number(i["version"] ?? 0),
        })),
        xero: xeroCash(d["xero"]),
        planned_out: list(d["planned_out"]).map((x) => ({ id: str(x["id"]), planned_date: str(x["planned_date"]), description: str(x["description"]), amount: Number(x["amount"] ?? 0), version: Number(x["version"] ?? 0) })),
      };
    },
  });

export interface IssuedInvoice extends OpenInvoice { draft_id: string | null; note: string; cancelled_at: string | null; cancel_reason: string | null }
const INVOICE_COLS = "id, invoice_number, client_id, client_name, issue_date, due_date, gross_total, received, outstanding, expected_date, follow_up_note, last_received_on, version, draft_id, note, cancelled_at, cancel_reason";

/** Every recorded invoice, settled and cancelled ones included, newest issue date first. */
export const issuedInvoicesQuery = (tenantId: string) =>
  queryOptions({
    queryKey: [...financeKey(tenantId), "cash", "invoices"],
    ...PRIVATE,
    queryFn: async (): Promise<IssuedInvoice[]> => {
      const rows = await readAllPages((a, b) => supabase.from("issued_invoice_balances").select(INVOICE_COLS).eq("tenant_id", tenantId)
        .order("issue_date", { ascending: false }).order("id").range(a, b));
      return rows.map((r) => ({
        id: r.id ?? "", invoice_number: r.invoice_number ?? "", client_id: r.client_id ?? "", client_name: r.client_name ?? "", issue_date: r.issue_date ?? "",
        due_date: r.due_date ?? "", gross_total: Number(r.gross_total ?? 0), received: Number(r.received ?? 0), outstanding: Number(r.outstanding ?? 0),
        expected_date: r.expected_date, follow_up_note: r.follow_up_note ?? "", last_received_on: r.last_received_on, version: r.version ?? 0,
        draft_id: r.draft_id, note: r.note ?? "", cancelled_at: r.cancelled_at, cancel_reason: r.cancel_reason,
      }));
    },
  });

export interface Receipt { id: string; received_on: string; amount: number; reverses_id: string | null; note: string; recorded_at: string }
export interface InvoiceEvent { id: string; action: "recorded" | "receipt" | "reversal" | "follow_up" | "cancelled"; detail: string; amount: number | null; occurred_at: string }

/** One invoice's receipts (reversals included) and its kept history. */
export const invoiceLedgerQuery = (tenantId: string, invoiceId: string) =>
  queryOptions({
    queryKey: [...financeKey(tenantId), "cash", "ledger", invoiceId],
    ...PRIVATE,
    queryFn: async (): Promise<{ receipts: Receipt[]; events: InvoiceEvent[] }> => {
      const receipts = await readAllPages((a, b) => supabase.from("invoice_receipts").select("id, received_on, amount, reverses_id, note, recorded_at")
        .eq("tenant_id", tenantId).eq("invoice_id", invoiceId).order("received_on").order("recorded_at").order("id").range(a, b));
      const events = await supabase.from("issued_invoice_events").select("id, action, detail, amount, occurred_at")
        .eq("tenant_id", tenantId).eq("invoice_id", invoiceId).order("occurred_at").order("id").limit(300);
      if (events.error) throw events.error;
      return {
        receipts: receipts.map((r) => ({ ...r, amount: Number(r.amount) })),
        events: (events.data ?? []).map((e) => ({ ...e, action: e.action as InvoiceEvent["action"], amount: nn(e.amount) })),
      };
    },
  });

export interface Outflow { id: string; planned_date: string; description: string; amount: number; status: "planned" | "paid" | "cancelled"; paid_on: string | null; paid_amount: number | null; cancel_reason: string | null; version: number }

export const outflowsQuery = (tenantId: string) =>
  queryOptions({
    queryKey: [...financeKey(tenantId), "cash", "outflows"],
    ...PRIVATE,
    queryFn: async (): Promise<Outflow[]> => {
      const rows = await readAllPages((a, b) => supabase.from("cash_outflows").select("id, planned_date, description, amount, status, paid_on, paid_amount, cancel_reason, version")
        .eq("tenant_id", tenantId).order("planned_date", { ascending: false }).order("id").range(a, b));
      return rows.map((r) => ({ ...r, amount: Number(r.amount), paid_amount: nn(r.paid_amount), status: r.status as Outflow["status"] }));
    },
  });

export interface OutflowChange { id: string; action: "added" | "changed" | "paid" | "payment_withdrawn" | "cancelled"; old_values: Record<string, unknown> | null; new_values: Record<string, unknown> | null; reason: string; changed_at: string }

/** The kept history of one outflow: what it was before each change, payments, withdrawals and reasons. */
export const outflowHistoryQuery = (tenantId: string, outflowId: string) =>
  queryOptions({
    queryKey: [...financeKey(tenantId), "cash", "outflow-history", outflowId],
    ...PRIVATE,
    queryFn: async (): Promise<OutflowChange[]> => {
      const { data, error } = await supabase.from("cash_outflow_changes").select("id, action, old_values, new_values, reason, changed_at")
        .eq("tenant_id", tenantId).eq("outflow_id", outflowId).order("changed_at").order("id").limit(200);
      if (error) throw error;
      return (data ?? []).map((r) => ({ id: r.id, action: r.action as OutflowChange["action"], old_values: r.old_values ? obj(r.old_values) : null, new_values: r.new_values ? obj(r.new_values) : null, reason: r.reason, changed_at: r.changed_at }));
    },
  });

export interface BalanceEntry { id: string; balance_date: string; amount: number; note: string; recorded_at: string }

/** The latest 50 opening balance entries, newest first; the first one is the one in use. */
export const balanceHistoryQuery = (tenantId: string) =>
  queryOptions({
    queryKey: [...financeKey(tenantId), "cash", "balances"],
    ...PRIVATE,
    queryFn: async (): Promise<BalanceEntry[]> => {
      const { data, error } = await supabase.from("cash_balances").select("id, balance_date, amount, note, recorded_at")
        .eq("tenant_id", tenantId).order("recorded_at", { ascending: false }).order("id", { ascending: false }).limit(50);
      if (error) throw error;
      return (data ?? []).map((r) => ({ ...r, amount: Number(r.amount) }));
    },
  });

/** Clients of this business, for choosing who an invoice went to. */
export const cashClientsQuery = (tenantId: string) =>
  queryOptions({
    queryKey: [...financeKey(tenantId), "cash", "clients"],
    ...PRIVATE,
    queryFn: () => readAllPages((a, b) => supabase.from("clients").select("id, name").eq("tenant_id", tenantId).order("name").order("id").range(a, b)),
  });

const fail = (error: { message: string } | null) => { if (error) throw error; };

/** `requestId` stays the same if the confirm is repeated, so the database records one invoice, not two. */
export async function recordIssuedInvoice(tenantId: string, input: IssuedInvoiceInput, requestId: string): Promise<void> {
  const { error } = await supabase.rpc("record_issued_invoice", {
    _tenant: tenantId, _client: input.clientId, _invoice_number: input.invoiceNumber, _issue_date: input.issueDate, _due_date: input.dueDate,
    _gross_total: input.gross, _draft: input.draftId as string, _note: input.note, _request_id: requestId,
  });
  fail(error);
}

type Versioned = { id: string; version: number };

export async function recordReceipt(tenantId: string, invoice: Versioned, receivedOn: string, amount: number, note: string, requestId: string): Promise<void> {
  fail((await supabase.rpc("record_invoice_receipt", { _tenant: tenantId, _invoice: invoice.id, _received_on: receivedOn, _amount: amount, _note: note, _expected_version: invoice.version, _request_id: requestId })).error);
}

export async function reverseReceipt(tenantId: string, receiptId: string, invoiceVersion: number, reversedOn: string, reason: string, requestId: string): Promise<void> {
  fail((await supabase.rpc("reverse_invoice_receipt", { _tenant: tenantId, _receipt: receiptId, _reversed_on: reversedOn, _reason: reason, _expected_version: invoiceVersion, _request_id: requestId })).error);
}

export async function setFollowUp(tenantId: string, invoice: Versioned, expectedDate: string | null, note: string): Promise<void> {
  fail((await supabase.rpc("set_invoice_follow_up", { _tenant: tenantId, _invoice: invoice.id, _expected_date: expectedDate as string, _note: note, _expected_version: invoice.version })).error);
}

export async function cancelIssuedInvoice(tenantId: string, invoice: Versioned, reason: string): Promise<void> {
  fail((await supabase.rpc("cancel_issued_invoice", { _tenant: tenantId, _invoice: invoice.id, _reason: reason, _expected_version: invoice.version })).error);
}

export async function setOpeningBalance(tenantId: string, balanceDate: string, amount: number, note: string, requestId: string): Promise<void> {
  fail((await supabase.rpc("set_cash_opening_balance", { _tenant: tenantId, _date: balanceDate, _amount: amount, _note: note, _request_id: requestId })).error);
}

/** `version` is null while no reserve has ever been saved. `reserve` null clears it. */
export async function setReserve(tenantId: string, reserve: number | null, version: number | null): Promise<void> {
  fail((await supabase.rpc("set_cash_reserve", { _tenant: tenantId, _reserve: reserve as number, _expected_version: version as number })).error);
}

export interface OutflowInput { plannedDate: string; description: string; amount: number; paidOn: string | null }

export async function saveOutflow(tenantId: string, input: OutflowInput, existing: Versioned | null, requestId: string): Promise<void> {
  fail((await supabase.rpc("save_cash_outflow", {
    _tenant: tenantId, _planned_date: input.plannedDate, _description: input.description, _amount: input.amount, _request_id: requestId,
    ...(existing ? { _outflow: existing.id, _expected_version: existing.version } : input.paidOn ? { _paid_on: input.paidOn } : {}),
  })).error);
}

export async function setOutflowStatus(tenantId: string, outflow: Versioned, action: "pay" | "unpay" | "cancel", paidOn: string | null, paidAmount: number | null, reason: string): Promise<void> {
  fail((await supabase.rpc("set_cash_outflow_status", { _tenant: tenantId, _outflow: outflow.id, _action: action, _paid_on: paidOn as string, _paid_amount: paidAmount as number, _reason: reason, _expected_version: outflow.version })).error);
}

/** Adds chosen Xero invoices to the forecast. `runId` is the copy that was on screen; the database refuses if it has changed or is stale. */
export async function selectXeroForCash(tenantId: string, runId: string, xeroInvoiceIds: string[], requestId: string): Promise<void> {
  fail((await supabase.rpc("select_xero_invoices_for_cash", { _tenant: tenantId, _run: runId, _invoice_ids: xeroInvoiceIds, _request_id: requestId })).error);
}

export async function setXeroCashExpectedDate(tenantId: string, item: Versioned, expectedDate: string | null): Promise<void> {
  fail((await supabase.rpc("set_xero_cash_expected_date", { _tenant: tenantId, _selection: item.id, _expected_date: expectedDate as string, _expected_version: item.version })).error);
}

export async function removeXeroFromCash(tenantId: string, item: Versioned): Promise<void> {
  fail((await supabase.rpc("remove_xero_cash_selection", { _tenant: tenantId, _selection: item.id, _expected_version: item.version })).error);
}
