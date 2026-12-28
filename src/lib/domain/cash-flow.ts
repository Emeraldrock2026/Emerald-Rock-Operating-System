import { addDays, isDateOnly, startOfWeek, type DateOnly } from "./dates";

/**
 * Cash flow and payment tracking rules. Everything here is worked out from what the owner typed: invoices recorded
 * as issued, receipts, a dated opening balance and dated outflows. Nothing is assumed issued, received or paid.
 * GBP, gross amounts. Dates are date-only strings.
 */
export interface DayAmount { day: DateOnly; amount: number }
export interface OpeningBalance { balance_date: DateOnly; amount: number; note: string; recorded_at: string }
export interface OpenInvoice {
  id: string; invoice_number: string; client_id: string; client_name: string; issue_date: DateOnly; due_date: DateOnly;
  gross_total: number; received: number; outstanding: number; expected_date: DateOnly | null; follow_up_note: string;
  last_received_on: DateOnly | null; version: number;
}
/** Why a Xero balance the owner chose is, or is not, counted. Decided by the database from the latest complete copy. */
export type XeroCashState = "counted" | "paid" | "nothing_due" | "missing" | "recorded_by_hand" | "disconnected" | "other_organisation" | "no_copy" | "too_old";
export interface XeroCashItem {
  id: string; xero_invoice_id: string; invoice_number: string; contact_name: string; due_date: DateOnly | null; expected_date: DateOnly | null;
  /** Xero's own figures as at the last successful refresh. Paid and credited are null when the invoice is not in the copy. */
  total: number; amount_paid: number | null; amount_credited: number | null; amount_due: number; state: XeroCashState; version: number;
}
export interface XeroCash {
  /** null = this business has no Xero connection. */
  status: "pending" | "connected" | "reauthorise" | null; organisation: string | null; last_success_at: string | null; last_error: string | null;
  /** Xero payments on chosen invoices dated after the opening balance: reported, never added to the balance. null = none or no balance. */
  paid_after_balance: number | null; items: XeroCashItem[];
  /** true = the database withheld everything from Xero because this person is not the business's verified owner. */
  restricted?: boolean;
}
export const XERO_CASH_STATE_LABEL: Record<XeroCashState, string> = {
  counted: "In the forecast", paid: "Paid in Xero: not counted", nothing_due: "Nothing outstanding in Xero: not counted",
  missing: "No longer in Xero's copy (voided, deleted or changed): not counted", recorded_by_hand: "Also recorded by hand under this number: not counted twice",
  disconnected: "Xero disconnected: not counted", other_organisation: "Chosen from another Xero organisation: not counted",
  no_copy: "Xero has no copy yet, or its organisation isn't chosen: not counted", too_old: "Xero copy older than 7 days: not counted",
};
export interface PlannedOutflow { id: string; planned_date: DateOnly; description: string; amount: number; version: number }
export interface CashPosition {
  today: DateOnly; opening: OpeningBalance | null; reserve: number | null; reserve_version: number | null;
  /** Receipts (net of reversals) and paid outflows dated AFTER the balance date, up to today. Empty with no balance. */
  actual_in: DayAmount[]; actual_out: DayAmount[];
  open_invoices: OpenInvoice[]; planned_out: PlannedOutflow[];
  /** Xero balances the owner chose to follow. Absent or null = none. */
  xero?: XeroCash | null;
}

export const WEEKS = 13;
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const sum = (xs: readonly number[]) => r2(xs.reduce((a, b) => a + b, 0));

export type InvoiceState = "cancelled" | "settled" | "overdue" | "part_paid" | "outstanding";
export const INVOICE_STATE_LABEL: Record<InvoiceState, string> = {
  cancelled: "Cancelled", settled: "Settled", overdue: "Overdue", part_paid: "Partially paid", outstanding: "Outstanding",
};

export function daysBetween(from: DateOnly, to: DateOnly): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** Overdue wins over partially paid, because it is what needs chasing; `partPaid` still says money has come in. */
export function invoiceState(i: { outstanding: number; received: number; due_date: DateOnly; cancelled?: boolean }, today: DateOnly): { state: InvoiceState; partPaid: boolean; daysOverdue: number } {
  const partPaid = i.received > 0 && i.outstanding > 0;
  if (i.cancelled) return { state: "cancelled", partPaid: false, daysOverdue: 0 };
  if (i.outstanding <= 0) return { state: "settled", partPaid: false, daysOverdue: 0 };
  const late = daysBetween(i.due_date, today);
  if (late > 0) return { state: "overdue", partPaid, daysOverdue: late };
  return { state: partPaid ? "part_paid" : "outstanding", partPaid, daysOverdue: 0 };
}

/**
 * When the outstanding amount is expected: the expected collection date if one is set, otherwise the due date.
 * A date that has already passed is not a forecast, so it returns null: the amount is shown separately, never as collected.
 */
export function collectionDate(i: Pick<OpenInvoice, "expected_date" | "due_date">, today: DateOnly): { date: DateOnly | null; basis: "expected" | "due" | "passed" } {
  if (i.expected_date && i.expected_date >= today) return { date: i.expected_date, basis: "expected" };
  // An expected date that has passed falls back to the due date while that is still ahead.
  if (i.due_date >= today) return { date: i.due_date, basis: "due" };
  return { date: null, basis: "passed" };
}

export interface CashWeek {
  /** Monday of the week; the first week starts today. */
  start: DateOnly; end: DateOnly; inflow: number; outflow: number; net: number;
  /** null while there is no opening balance. */
  opening: number | null; closing: number | null; belowReserve: boolean;
  invoices: OpenInvoice[]; outflows: PlannedOutflow[]; xero: XeroCashItem[];
}
export interface CashForecast {
  today: DateOnly; horizonEnd: DateOnly;
  /** Opening balance plus every actual movement after its date. null = no opening balance entered. */
  balanceToday: number | null; receivedSince: number; paidSince: number;
  weeks: CashWeek[];
  owed: number; overdue: number; overdueCount: number; partPaidCount: number;
  /** Past their expected or due date with no new date: left out of the forecast. */
  undated: OpenInvoice[]; undatedTotal: number;
  /** Planned outflows dated before today and not marked paid: counted in the first week. */
  lateOutflows: PlannedOutflow[]; lateOutflowTotal: number;
  /** Expected after the last week shown. */
  laterIn: number; laterOut: number;
  /** `today` = the lowest figure is today's balance, not a week's closing. */
  lowest: { closing: number; week: DateOnly; today: boolean } | null;
  /** Chosen Xero balances: counted ones (also inside the weeks), those past their date with no new date, and those not counted. */
  xeroOwed: number; xeroCounted: XeroCashItem[]; xeroUndated: XeroCashItem[]; xeroUndatedTotal: number; xeroExcluded: XeroCashItem[];
  reserve: number | null; firstBelowReserve: DateOnly | null;
}

export function buildCashForecast(p: CashPosition, weeks: number = WEEKS): CashForecast {
  const today = p.today;
  const monday = startOfWeek(today);
  const horizonEnd = addDays(monday, weeks * 7 - 1);
  const receivedSince = sum(p.actual_in.map((x) => x.amount));
  const paidSince = sum(p.actual_out.map((x) => x.amount));
  const balanceToday = p.opening ? r2(p.opening.amount + receivedSince - paidSince) : null;

  const rows: CashWeek[] = Array.from({ length: weeks }, (_, k) => {
    const start = addDays(monday, k * 7);
    return { start: k === 0 ? today : start, end: addDays(start, 6), inflow: 0, outflow: 0, net: 0, opening: null, closing: null, belowReserve: false, invoices: [], outflows: [], xero: [] };
  });
  const weekOf = (date: DateOnly): CashWeek | null => (date > horizonEnd ? null : rows[Math.floor(daysBetween(monday, date) / 7)] ?? null);

  const undated: OpenInvoice[] = [];
  let laterIn = 0;
  let laterOut = 0;
  for (const i of p.open_invoices) {
    if (i.outstanding <= 0) continue;
    const when = collectionDate(i, today).date;
    if (!when) { undated.push(i); continue; }
    const w = weekOf(when);
    if (!w) { laterIn += i.outstanding; continue; }
    w.inflow += i.outstanding;
    w.invoices.push(i);
  }
  // Chosen Xero balances: only what Xero says is still outstanding, once, and only while the database counts them.
  const xeroCounted = (p.xero?.items ?? []).filter((x) => x.state === "counted" && x.amount_due > 0);
  const xeroUndated: XeroCashItem[] = [];
  for (const x of xeroCounted) {
    const when = collectionDate({ expected_date: x.expected_date, due_date: x.due_date ?? "" }, today).date;
    if (!when) { xeroUndated.push(x); continue; }
    const w = weekOf(when);
    if (!w) { laterIn += x.amount_due; continue; }
    w.inflow += x.amount_due;
    w.xero.push(x);
  }
  const lateOutflows: PlannedOutflow[] = [];
  for (const o of p.planned_out) {
    const late = o.planned_date < today;
    if (late) lateOutflows.push(o);
    const w = late ? rows[0] ?? null : weekOf(o.planned_date);
    if (!w) { laterOut += o.amount; continue; }
    w.outflow += o.amount;
    w.outflows.push(o);
  }

  let running = balanceToday;
  // Today's balance counts too: a week that closes higher must not hide that the bank is low now.
  let lowest: CashForecast["lowest"] = balanceToday === null ? null : { closing: balanceToday, week: today, today: true };
  let firstBelowReserve: DateOnly | null = balanceToday !== null && p.reserve !== null && balanceToday < p.reserve ? today : null;
  for (const w of rows) {
    w.inflow = r2(w.inflow);
    w.outflow = r2(w.outflow);
    w.net = r2(w.inflow - w.outflow);
    if (running !== null) {
      w.opening = running;
      running = r2(running + w.net);
      w.closing = running;
      if (!lowest || running < lowest.closing) lowest = { closing: running, week: w.start, today: false };
      if (p.reserve !== null && running < p.reserve) {
        w.belowReserve = true;
        firstBelowReserve ??= w.start;
      }
    }
  }

  const live = p.open_invoices.filter((i) => i.outstanding > 0);
  const late = live.filter((i) => invoiceState(i, today).state === "overdue");
  return {
    today, horizonEnd, balanceToday, receivedSince, paidSince, weeks: rows,
    owed: sum(live.map((i) => i.outstanding)), overdue: sum(late.map((i) => i.outstanding)), overdueCount: late.length,
    partPaidCount: live.filter((i) => i.received > 0).length,
    undated, undatedTotal: sum(undated.map((i) => i.outstanding)),
    lateOutflows, lateOutflowTotal: sum(lateOutflows.map((o) => o.amount)),
    laterIn: r2(laterIn), laterOut: r2(laterOut), lowest, reserve: p.reserve, firstBelowReserve,
    xeroOwed: sum(xeroCounted.map((x) => x.amount_due)), xeroCounted, xeroUndated, xeroUndatedTotal: sum(xeroUndated.map((x) => x.amount_due)),
    xeroExcluded: (p.xero?.items ?? []).filter((x) => x.state !== "counted"),
  };
}

/** Who to chase first: overdue (longest first), then by the date money is expected, then by number. */
export function followUpOrder(invoices: readonly OpenInvoice[], today: DateOnly): OpenInvoice[] {
  return invoices.filter((i) => i.outstanding > 0).slice().sort((a, b) => {
    const x = invoiceState(a, today).daysOverdue;
    const y = invoiceState(b, today).daysOverdue;
    if (x !== y) return y - x;
    const da = a.expected_date ?? a.due_date;
    const db = b.expected_date ?? b.due_date;
    return da === db ? a.invoice_number.localeCompare(b.invoice_number) : da < db ? -1 : 1;
  });
}

/** Reads "£1,250.50" style input. null = empty or not a pounds-and-pence amount within the allowed sign. */
export function parseAmount(raw: string, opts: { negative?: boolean; zero?: boolean } = {}): number | null {
  const text = raw.replace(/[£,\s]/g, "").replace("−", "-");
  if (!/^-?\d{1,11}(\.\d{1,2})?$/.test(text)) return null;
  const n = Number(text);
  if (n < 0 && !opts.negative) return null;
  if (n === 0 && !opts.zero) return null;
  return n;
}

const SAFE_TEXT = /^[^=+\-@\s][^\n\r\t]*$/;

export interface IssuedInvoiceForm { clientId: string; invoiceNumber: string; issueDate: string; dueDate: string; gross: string; draftId: string; note: string }
export interface IssuedInvoiceInput { clientId: string; invoiceNumber: string; issueDate: DateOnly; dueDate: DateOnly; gross: number; draftId: string | null; note: string }

export function parseIssuedInvoice(f: IssuedInvoiceForm, today: DateOnly): { value: IssuedInvoiceInput | null; errors: Partial<Record<keyof IssuedInvoiceForm, string>> } {
  const errors: Partial<Record<keyof IssuedInvoiceForm, string>> = {};
  const number = f.invoiceNumber.trim();
  const gross = parseAmount(f.gross);
  if (!f.clientId) errors.clientId = "Choose the client.";
  if (!number) errors.invoiceNumber = "Enter the invoice number exactly as issued.";
  else if (number.length > 50 || !SAFE_TEXT.test(number)) errors.invoiceNumber = "Up to 50 characters, not starting with =, +, - or @.";
  if (!isDateOnly(f.issueDate)) errors.issueDate = "Enter the date it was issued.";
  else if (f.issueDate > today) errors.issueDate = "The issue date can't be in the future.";
  if (!isDateOnly(f.dueDate)) errors.dueDate = "Enter the due date.";
  else if (isDateOnly(f.issueDate) && f.dueDate < f.issueDate) errors.dueDate = "The due date can't be before the issue date.";
  if (gross === null) errors.gross = "Enter the gross total, above 0, in pounds and pence.";
  if (f.note.trim().length > 500) errors.note = "Keep the note to 500 characters.";
  if (Object.keys(errors).length || gross === null) return { value: null, errors };
  return { value: { clientId: f.clientId, invoiceNumber: number, issueDate: f.issueDate, dueDate: f.dueDate, gross, draftId: f.draftId || null, note: f.note.trim() }, errors };
}

/** A receipt can never be more than is outstanding, and never dated in the future. */
export function checkReceipt(amountText: string, date: string, outstanding: number, today: DateOnly): { amount: number | null; errors: { amount?: string; date?: string } } {
  const errors: { amount?: string; date?: string } = {};
  const amount = parseAmount(amountText);
  if (amount === null) errors.amount = "Enter the amount received, above 0, in pounds and pence.";
  else if (amount > r2(outstanding)) errors.amount = "That is more than is outstanding on this invoice.";
  if (!isDateOnly(date)) errors.date = "Enter the date it was received.";
  else if (date > today) errors.date = "A receipt can't be dated in the future.";
  return { amount: errors.amount ? null : amount, errors };
}
