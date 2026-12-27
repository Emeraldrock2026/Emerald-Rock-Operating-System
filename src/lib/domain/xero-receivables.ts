import { addDays, type DateOnly } from "./dates";
import type { ManualInvoice, Reconciliation, ReconRow, XeroInvoice, XeroPayment } from "./xero-sync";

/**
 * What the read-only Xero copy says is owed, worked out from that copy alone. Pure rules: no network, no database.
 *
 * Every figure is Xero's own outstanding amount (after its payments and credits) on GBP sales invoices that Xero calls
 * authorised, as at the last successful refresh. Nothing is estimated, converted or carried from another source, and
 * nothing here is a bank balance, revenue or a forecast. Voided, deleted and draft invoices, credit notes on their
 * own and other currencies never reach the copy, so they are never in these figures.
 *
 * Dates are date-only strings compared as text. "Overdue" means the due date is before today; an invoice due today
 * is not overdue. "Due in the next 7 (or 30) days" means due today or on any of the following 7 (or 30) days, so the
 * 30-day figure includes the 7-day one. An invoice with no due date is never called overdue or due; it has its own line.
 */
const p = (n: number) => Math.round((n + Number.EPSILON) * 100);
const add = (xs: readonly number[]) => xs.reduce((a, b) => a + p(b), 0) / 100;
const daysBetween = (from: DateOnly, to: DateOnly) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** Money is still owed on it: authorised in Xero with an outstanding amount above nothing. */
export const isOpen = (x: XeroInvoice): boolean => x.status === "AUTHORISED" && x.amount_due > 0;
export const isOverdue = (x: XeroInvoice, today: DateOnly): boolean => isOpen(x) && x.due_date !== null && x.due_date < today;
/** Still owed, with some of it already paid or credited in Xero. */
export const isPartPaid = (x: XeroInvoice): boolean => isOpen(x) && x.amount_paid > 0;
export const isCredited = (x: XeroInvoice): boolean => x.amount_credited > 0;
const dueWithin = (x: XeroInvoice, today: DateOnly, days: number): boolean => isOpen(x) && x.due_date !== null && x.due_date >= today && x.due_date <= addDays(today, days);

export type AgeingKey = "not_due" | "d1_30" | "d31_60" | "d61_90" | "d91_plus" | "no_due_date";
export const AGEING: { key: AgeingKey; label: string }[] = [
  { key: "not_due", label: "Not Yet Due" }, { key: "d1_30", label: "1 To 30 Days Overdue" }, { key: "d31_60", label: "31 To 60 Days Overdue" },
  { key: "d61_90", label: "61 To 90 Days Overdue" }, { key: "d91_plus", label: "Over 90 Days Overdue" }, { key: "no_due_date", label: "No Due Date In Xero" },
];
/** Which ageing line an open invoice belongs to, by whole days past its due date. null for an invoice with nothing owed. */
export function ageingKey(x: XeroInvoice, today: DateOnly): AgeingKey | null {
  if (!isOpen(x)) return null;
  if (x.due_date === null) return "no_due_date";
  const late = daysBetween(x.due_date, today);
  return late <= 0 ? "not_due" : late <= 30 ? "d1_30" : late <= 60 ? "d31_60" : late <= 90 ? "d61_90" : "d91_plus";
}

export interface AgeingBucket { key: AgeingKey; label: string; amount: number; count: number; share: number | null }
export interface CustomerBalance {
  /** The contact name exactly as Xero gave it for the first invoice seen; "" when Xero gave none. */
  name: string; key: string; outstanding: number; overdue: number; invoices: number; overdueInvoices: number; oldestDue: DateOnly | null; share: number | null;
}
export interface Receivables {
  outstanding: number; openCount: number; overdue: number; overdueCount: number; dueIn7: number; dueIn7Count: number; dueIn30: number; dueIn30Count: number;
  noDueDate: number; noDueDateCount: number; partPaidCount: number; partPaidReceived: number; credited: number; creditedCount: number;
  ageing: AgeingBucket[]; customers: CustomerBalance[];
  /** Share of the outstanding total owed by the largest customer and by the largest three. null when nothing is outstanding. */
  largestShare: number | null; topThreeShare: number | null;
}
/** Customers are grouped by contact name, ignoring case and outer spaces: the copy holds no contact identifier. */
export const customerKey = (name: string): string => name.trim().toLowerCase();

export function receivables(invoices: readonly XeroInvoice[], today: DateOnly): Receivables {
  const open = invoices.filter(isOpen);
  const total = add(open.map((x) => x.amount_due));
  const share = (amount: number) => (total > 0 ? amount / total : null);
  const pick = (test: (x: XeroInvoice) => boolean) => { const xs = open.filter(test); return [add(xs.map((x) => x.amount_due)), xs.length] as const; };
  const [overdue, overdueCount] = pick((x) => isOverdue(x, today));
  const [dueIn7, dueIn7Count] = pick((x) => dueWithin(x, today, 7));
  const [dueIn30, dueIn30Count] = pick((x) => dueWithin(x, today, 30));
  const [noDueDate, noDueDateCount] = pick((x) => x.due_date === null);
  const part = open.filter(isPartPaid);
  const credited = invoices.filter(isCredited);
  const ageing = AGEING.map(({ key, label }): AgeingBucket => {
    const [amount, count] = pick((x) => ageingKey(x, today) === key);
    return { key, label, amount, count, share: share(amount) };
  });
  const by = new Map<string, XeroInvoice[]>();
  for (const x of open) { const k = customerKey(x.contact_name); by.set(k, [...(by.get(k) ?? []), x]); }
  const customers = [...by.entries()].map(([key, xs]): CustomerBalance => {
    const late = xs.filter((x) => isOverdue(x, today));
    const outstanding = add(xs.map((x) => x.amount_due));
    const dated = xs.map((x) => x.due_date).filter((d): d is DateOnly => d !== null).sort();
    return { name: (xs[0]?.contact_name ?? "").trim(), key, outstanding, overdue: add(late.map((x) => x.amount_due)), invoices: xs.length, overdueInvoices: late.length, oldestDue: dated[0] ?? null, share: share(outstanding) };
  }).sort((a, b) => b.outstanding - a.outstanding || a.key.localeCompare(b.key));
  return {
    outstanding: total, openCount: open.length, overdue, overdueCount, dueIn7, dueIn7Count, dueIn30, dueIn30Count, noDueDate, noDueDateCount,
    partPaidCount: part.length, partPaidReceived: add(part.map((x) => x.amount_paid)), credited: add(credited.map((x) => x.amount_credited)), creditedCount: credited.length,
    ageing, customers, largestShare: share(customers[0]?.outstanding ?? 0), topThreeShare: share(add(customers.slice(0, 3).map((c) => c.outstanding))),
  };
}
/** A share as a whole percentage for display; "—" when there is no total to divide by. Never rounds a real amount up to 100%. */
export function sharePercent(share: number | null): string {
  if (share === null) return "—";
  const pct = Math.round(share * 100);
  return `${share < 1 && pct === 100 ? 99 : share > 0 && pct === 0 ? "<1" : pct}%`;
}

/* ---------- Receipts: payments Xero recorded against the invoices in the copy ---------- */

export interface Receipt { payment: XeroPayment; invoice: XeroInvoice | null; partPayment: boolean }
export interface Receipts { rows: Receipt[]; total: number; last30: number; last30Count: number; undatedCount: number }
/**
 * Payments newest first, each beside its invoice. A part-payment is one that is less than the invoice total. The copy
 * holds payments Xero changed in its request window only, so this is not a complete payment history and its total is
 * never compared with an invoice's paid amount. Nothing here is added to a bank balance.
 */
export function receipts(invoices: readonly XeroInvoice[], payments: readonly XeroPayment[], today: DateOnly): Receipts {
  const byId = new Map(invoices.map((x) => [x.xero_invoice_id, x]));
  const rows = payments.map((payment): Receipt => {
    const invoice = byId.get(payment.xero_invoice_id) ?? null;
    return { payment, invoice, partPayment: !!invoice && p(payment.amount) < p(invoice.total) };
  }).sort((a, b) => (b.payment.payment_date ?? "").localeCompare(a.payment.payment_date ?? "") || a.payment.xero_payment_id.localeCompare(b.payment.xero_payment_id));
  const from = addDays(today, -30);
  const recent = rows.filter((r) => r.payment.payment_date !== null && r.payment.payment_date > from && r.payment.payment_date <= today);
  return { rows, total: add(rows.map((r) => r.payment.amount)), last30: add(recent.map((r) => r.payment.amount)), last30Count: recent.length, undatedCount: rows.filter((r) => r.payment.payment_date === null).length };
}

/* ---------- Exceptions: where the Xero copy and the invoices recorded in this app do not line up ---------- */

export type ExceptionKind = "missing_here" | "missing_in_xero" | "duplicate_in_xero" | "no_number" | "total_differs" | "outstanding_differs";
export const EXCEPTION_LABEL: Record<ExceptionKind, string> = {
  missing_here: "In Xero, Not Recorded Here", missing_in_xero: "Recorded Here, Not In This Xero Copy", duplicate_in_xero: "Same Invoice Number More Than Once In Xero",
  no_number: "No Invoice Number In Xero", total_differs: "Totals Differ", outstanding_differs: "Outstanding Amounts Differ",
};
export interface XeroException {
  kind: ExceptionKind; id: string; invoiceNumber: string; contact: string;
  /** Xero's figure and this app's figure for the thing that differs, and Xero's less this app's. null where there is no pair to compare. */
  xero: number | null; here: number | null; difference: number | null; xeroInvoiceId: string | null;
}
export interface Exceptions { rows: XeroException[]; counts: Record<ExceptionKind, number>; total: number }
const numberKey = (n: string) => n.trim().toLowerCase();

/**
 * Lists differences; never applies one. Matching is by invoice number, ignoring case and outer spaces. An invoice in
 * Xero with money still owed and no record here is "missing here"; a paid one with no record here is not listed, as
 * recording paid history by hand is optional. A number used more than once in Xero is listed for each invoice that
 * carries it, because a match by number cannot tell them apart.
 */
export function exceptions(r: Pick<Reconciliation, "rows" | "onlyHere">): Exceptions {
  const rows: XeroException[] = [];
  const seen = new Map<string, number>();
  for (const { xero: x } of r.rows) if (x.invoice_number.trim()) seen.set(numberKey(x.invoice_number), (seen.get(numberKey(x.invoice_number)) ?? 0) + 1);
  const base = (row: ReconRow) => ({ invoiceNumber: row.xero.invoice_number.trim(), contact: row.xero.contact_name.trim(), xeroInvoiceId: row.xero.xero_invoice_id });
  for (const row of r.rows) {
    const x = row.xero;
    if (!x.invoice_number.trim()) rows.push({ kind: "no_number", id: `no_number:${x.xero_invoice_id}`, ...base(row), xero: x.amount_due, here: null, difference: null });
    else if ((seen.get(numberKey(x.invoice_number)) ?? 0) > 1) rows.push({ kind: "duplicate_in_xero", id: `duplicate_in_xero:${x.xero_invoice_id}`, ...base(row), xero: x.total, here: null, difference: null });
    if (row.match === "not_recorded" && isOpen(x) && x.invoice_number.trim()) rows.push({ kind: "missing_here", id: `missing_here:${x.xero_invoice_id}`, ...base(row), xero: x.amount_due, here: null, difference: null });
    if (row.manual && row.differences.includes("total")) rows.push({ kind: "total_differs", id: `total_differs:${x.xero_invoice_id}`, ...base(row), xero: x.total, here: row.manual.gross_total, difference: (p(x.total) - p(row.manual.gross_total)) / 100 });
    if (row.manual && row.differences.includes("outstanding")) rows.push({ kind: "outstanding_differs", id: `outstanding_differs:${x.xero_invoice_id}`, ...base(row), xero: x.amount_due, here: row.manual.outstanding, difference: (p(x.amount_due) - p(row.manual.outstanding)) / 100 });
  }
  for (const m of r.onlyHere) rows.push({ kind: "missing_in_xero", id: `missing_in_xero:${numberKey(m.invoice_number)}`, invoiceNumber: m.invoice_number.trim(), contact: "", xero: null, here: m.outstanding, difference: null, xeroInvoiceId: null });
  const order: ExceptionKind[] = ["duplicate_in_xero", "total_differs", "outstanding_differs", "missing_here", "missing_in_xero", "no_number"];
  rows.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || a.invoiceNumber.localeCompare(b.invoiceNumber) || a.id.localeCompare(b.id));
  const counts = Object.fromEntries(order.map((k) => [k, rows.filter((x) => x.kind === k).length])) as Record<ExceptionKind, number>;
  return { rows, counts, total: rows.length };
}
/** Invoice numbers used more than once in the Xero copy (lower case, trimmed). */
export function duplicateNumbers(invoices: readonly XeroInvoice[]): Set<string> {
  const n = new Map<string, number>();
  for (const x of invoices) if (x.invoice_number.trim()) n.set(numberKey(x.invoice_number), (n.get(numberKey(x.invoice_number)) ?? 0) + 1);
  return new Set([...n.entries()].filter(([, c]) => c > 1).map(([k]) => k));
}
/** Invoices recorded here more than once under one number, which a match by number cannot tell apart either. */
export function duplicateManualNumbers(manual: readonly ManualInvoice[]): string[] {
  const n = new Map<string, number>();
  for (const m of manual) if (!m.cancelled && m.invoice_number.trim()) n.set(numberKey(m.invoice_number), (n.get(numberKey(m.invoice_number)) ?? 0) + 1);
  return [...n.entries()].filter(([, c]) => c > 1).map(([k]) => k).sort();
}

/* ---------- Narrowing the invoice list ---------- */

export type InvoiceFilter = "all" | "open" | "overdue" | "due7" | "due30" | "part_paid" | "credited" | "paid" | "exceptions";
export const INVOICE_FILTERS: { key: InvoiceFilter; label: string }[] = [
  { key: "open", label: "Outstanding" }, { key: "overdue", label: "Overdue" }, { key: "due7", label: "Due In 7 Days" }, { key: "due30", label: "Due In 30 Days" },
  { key: "part_paid", label: "Part Paid" }, { key: "credited", label: "Credited" }, { key: "paid", label: "Paid" }, { key: "exceptions", label: "Differs Or Not Recorded" }, { key: "all", label: "All" },
];
export const isInvoiceFilter = (v: unknown): v is InvoiceFilter => INVOICE_FILTERS.some((f) => f.key === v);
export function matchesFilter(row: ReconRow, filter: InvoiceFilter, today: DateOnly): boolean {
  const x = row.xero;
  switch (filter) {
    case "all": return true;
    case "open": return isOpen(x);
    case "overdue": return isOverdue(x, today);
    case "due7": return dueWithin(x, today, 7);
    case "due30": return dueWithin(x, today, 30);
    case "part_paid": return isPartPaid(x);
    case "credited": return isCredited(x);
    case "paid": return x.status === "PAID";
    case "exceptions": return row.match !== "agrees";
  }
}
/** Search is by invoice number or contact name, ignoring case; every word typed must appear. Empty search keeps everything. */
export function matchesSearch(row: ReconRow, search: string): boolean {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = `${row.xero.invoice_number} ${row.xero.contact_name}`.toLowerCase();
  return words.every((w) => hay.includes(w));
}
export function filterRows(rows: readonly ReconRow[], o: { filter: InvoiceFilter; search: string; customer: string | null }, today: DateOnly): ReconRow[] {
  return rows.filter((row) => matchesFilter(row, o.filter, today) && matchesSearch(row, o.search) && (o.customer === null || customerKey(row.xero.contact_name) === o.customer));
}
