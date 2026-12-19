import { isDateOnly, type DateOnly } from "./dates";

/**
 * Turning what Xero returns into the read-only copy shown in Finance, and comparing that copy with the invoices
 * recorded by hand. Pure rules: no network, no database. Only GBP sales invoices that Xero calls AUTHORISED or PAID
 * are kept; Xero's own paid, credited and due figures are used as given, never recalculated.
 */
export const XERO_PAGE_SIZE = 100;
export const XERO_MAX_PAGES = 50;
export const XERO_PAID_WINDOW_DAYS = 400;
export const XERO_STALE_HOURS = 24;

export interface XeroInvoice {
  xero_invoice_id: string; invoice_number: string; contact_name: string; status: "AUTHORISED" | "PAID";
  issue_date: DateOnly | null; due_date: DateOnly | null; total: number; amount_paid: number; amount_credited: number; amount_due: number;
}
export interface XeroPayment { xero_payment_id: string; xero_invoice_id: string; payment_date: DateOnly | null; amount: number; reference: string }
export interface XeroSnapshot { invoices: XeroInvoice[]; payments: XeroPayment[]; skippedOtherCurrency: number }

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null);
const text = (v: unknown, max: number): string => (typeof v === "string" ? v.slice(0, max) : "");
const money = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.round((n + Number.EPSILON) * 100) / 100 : null;
};

/** Xero sends dates as "/Date(1518685950940+0000)/" or as an ISO date-time. Anything else is no date. */
export function xeroDate(v: unknown): DateOnly | null {
  if (typeof v !== "string") return null;
  const ms = /^\/Date\((-?\d+)(?:[+-]\d{4})?\)\/$/.exec(v);
  const day = ms ? new Date(Number(ms[1])).toISOString().slice(0, 10) : v.slice(0, 10);
  return isDateOnly(day) ? day : null;
}

/**
 * Reads every page until a short one. Stops with an error rather than a partial list when there are more pages
 * than allowed, so an incomplete copy can never replace a complete one.
 */
export async function readAllXeroPages(getPage: (page: number) => Promise<unknown[]>, pageSize: number = XERO_PAGE_SIZE, maxPages: number = XERO_MAX_PAGES): Promise<unknown[]> {
  const all: unknown[] = [];
  for (let page = 1; page <= maxPages; page++) {
    const rows = await getPage(page);
    all.push(...rows);
    if (rows.length < pageSize) return all;
  }
  throw new Error("XERO_TOO_MANY: more records than one refresh can read");
}

export function buildXeroSnapshot(rawInvoices: readonly unknown[], rawPayments: readonly unknown[]): XeroSnapshot {
  const invoices = new Map<string, XeroInvoice>();
  const otherCurrency = new Set<string>();
  for (const raw of rawInvoices) {
    const r = obj(raw);
    if (!r) continue;
    const id = text(r["InvoiceID"], 64);
    const status = r["Status"];
    if (!id || r["Type"] !== "ACCREC" || (status !== "AUTHORISED" && status !== "PAID")) continue;
    if (r["CurrencyCode"] !== "GBP") { otherCurrency.add(id); continue; }
    const total = money(r["Total"]);
    const due = money(r["AmountDue"]);
    const paid = money(r["AmountPaid"]);
    if (total === null || due === null || paid === null) continue;
    invoices.set(id, {
      xero_invoice_id: id, invoice_number: text(r["InvoiceNumber"], 255), contact_name: text(obj(r["Contact"])?.["Name"], 255), status,
      issue_date: xeroDate(r["DateString"] ?? r["Date"]), due_date: xeroDate(r["DueDateString"] ?? r["DueDate"]),
      total, amount_paid: paid, amount_credited: money(r["AmountCredited"]) ?? 0, amount_due: due,
    });
  }
  const payments = new Map<string, XeroPayment>();
  for (const raw of rawPayments) {
    const r = obj(raw);
    if (!r) continue;
    const id = text(r["PaymentID"], 64);
    const invoiceId = text(obj(r["Invoice"])?.["InvoiceID"], 64);
    const amount = money(r["Amount"]);
    if (!id || r["Status"] !== "AUTHORISED" || r["PaymentType"] !== "ACCRECPAYMENT" || !invoices.has(invoiceId) || amount === null) continue;
    payments.set(id, { xero_payment_id: id, xero_invoice_id: invoiceId, payment_date: xeroDate(r["Date"]), amount, reference: text(r["Reference"], 255) });
  }
  return { invoices: [...invoices.values()], payments: [...payments.values()], skippedOtherCurrency: otherCurrency.size };
}

export type Freshness = "never" | "fresh" | "stale";
export function xeroFreshness(lastSuccessAt: string | null, now: Date): Freshness {
  if (!lastSuccessAt) return "never";
  return now.getTime() - Date.parse(lastSuccessAt) > XERO_STALE_HOURS * 3_600_000 ? "stale" : "fresh";
}

/* ---------- Reconciliation list (read-only; nothing is changed by it) ---------- */

export interface ManualInvoice { invoice_number: string; gross_total: number; outstanding: number; cancelled: boolean }
export type Match = "agrees" | "differs" | "not_recorded";
export interface ReconRow { xero: XeroInvoice; match: Match; manual: ManualInvoice | null; differences: string[] }
export interface Reconciliation { rows: ReconRow[]; onlyHere: ManualInvoice[]; xeroOutstanding: number; xeroOverdue: number; agree: number; differ: number; notRecorded: number }

const key = (n: string) => n.trim().toLowerCase();
const add = (xs: readonly number[]) => Math.round((xs.reduce((a, b) => a + b, 0) + Number.EPSILON) * 100) / 100;

/** Lines up Xero's copy with invoices recorded by hand, by invoice number. Reports differences; never applies them. */
export function reconcileXero(xero: readonly XeroInvoice[], manual: readonly ManualInvoice[], today: DateOnly): Reconciliation {
  const live = manual.filter((m) => !m.cancelled);
  const byNumber = new Map(live.map((m) => [key(m.invoice_number), m]));
  const seen = new Set<string>();
  const rows = xero.map((x): ReconRow => {
    const m = x.invoice_number ? byNumber.get(key(x.invoice_number)) ?? null : null;
    if (!m) return { xero: x, match: "not_recorded", manual: null, differences: [] };
    seen.add(key(m.invoice_number));
    const differences = [
      ...(m.gross_total !== x.total ? ["total"] : []),
      ...(m.outstanding !== x.amount_due ? ["outstanding"] : []),
    ];
    return { xero: x, match: differences.length ? "differs" : "agrees", manual: m, differences };
  }).sort((a, b) => (a.xero.due_date ?? "9999") < (b.xero.due_date ?? "9999") ? -1 : (a.xero.due_date ?? "9999") > (b.xero.due_date ?? "9999") ? 1 : a.xero.invoice_number.localeCompare(b.xero.invoice_number));
  const open = xero.filter((x) => x.amount_due > 0);
  return {
    rows, onlyHere: live.filter((m) => !seen.has(key(m.invoice_number))),
    xeroOutstanding: add(open.map((x) => x.amount_due)), xeroOverdue: add(open.filter((x) => x.due_date !== null && x.due_date < today).map((x) => x.amount_due)),
    agree: rows.filter((r) => r.match === "agrees").length, differ: rows.filter((r) => r.match === "differs").length, notRecorded: rows.filter((r) => r.match === "not_recorded").length,
  };
}

/* ---------- Choosing Xero balances for the cash forecast ---------- */

export type CashChoice = "eligible" | "in_forecast" | "paid" | "nothing_due" | "recorded_by_hand";
export const CASH_CHOICE_LABEL: Record<CashChoice, string> = {
  eligible: "Can be added to the forecast", in_forecast: "In the cash forecast", paid: "Paid: nothing to forecast",
  nothing_due: "Nothing outstanding", recorded_by_hand: "Recorded by hand: counted there, not twice",
};

/**
 * Whether one Xero invoice may be added to the cash forecast. Only an authorised invoice with money still outstanding,
 * not already chosen (by Xero's InvoiceID, so a renumbered invoice is still the same one) and not already recorded by
 * hand under the same number. The database applies the same rules again when the choice is saved.
 */
export function cashChoice(row: ReconRow, chosenInvoiceIds: ReadonlySet<string>): CashChoice {
  if (chosenInvoiceIds.has(row.xero.xero_invoice_id)) return "in_forecast";
  if (row.xero.status === "PAID") return "paid";
  if (row.xero.amount_due <= 0) return "nothing_due";
  if (row.manual) return "recorded_by_hand";
  return "eligible";
}

/** Choosing needs a live connection and a copy from the last 24 hours; otherwise the reason it is switched off. */
export function cashChoiceBlocked(status: "pending" | "connected" | "reauthorise" | null, lastSuccessAt: string | null, now: Date): string | null {
  if (status !== "connected") return "Connect to Xero again before adding balances to the forecast.";
  const fresh = xeroFreshness(lastSuccessAt, now);
  if (fresh === "never") return "Refresh from Xero before adding balances to the forecast.";
  if (fresh === "stale") return `This copy is older than ${XERO_STALE_HOURS} hours. Refresh from Xero before adding balances to the forecast.`;
  return null;
}
