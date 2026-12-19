import { formatDateGB, type DateOnly } from "./dates";

/**
 * A reviewed invoice draft as a Xero DRAFT sales invoice. Pure: nothing here talks to Xero. The invoice is always created
 * as a draft, tax exclusive, in GBP, against the contact and codes the owner typed; nothing is emailed, approved or paid.
 * Line amounts add up to the draft exactly: where hours × rate would round differently in Xero, the line is sent as one amount.
 */
export interface XeroMapping { contactId: string; timeAccount: string; expenseAccount: string; taxType: string; trackingCategory: string; trackingOption: string }
export interface XeroDraftSource {
  reference: string; project_reference: string; project_name: string; po_reference: string; invoice_date: DateOnly; due_date: DateOnly; period_from: DateOnly; period_to: DateOnly;
  lines: { employee_name: string; hours: number; rate: number; value: number }[];
  expenses: { expense_date: DateOnly; category: string; details: string; amount: number }[];
}
export interface XeroLine { Description: string; Quantity: number; UnitAmount: number; AccountCode: string; TaxType: string; Tracking?: { Name: string; Option: string }[] }
export interface XeroInvoicePayload { Type: "ACCREC"; Status: "DRAFT"; Contact: { ContactID: string }; Date: string; DueDate: string; LineAmountTypes: "Exclusive"; CurrencyCode: "GBP"; Reference: string; LineItems: XeroLine[] }

const p = (n: number) => Math.round(n * 100);
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
/** The reference Xero shows. It starts with the internal draft number, which is how a push is found again. */
export const xeroReference = (d: Pick<XeroDraftSource, "reference" | "po_reference">) => clip(d.po_reference.trim() ? `${d.reference} ${d.po_reference.trim()}` : d.reference, 255);

export function buildXeroInvoice(d: XeroDraftSource, m: XeroMapping): { payload: XeroInvoicePayload; total: number } {
  const tracking = m.trackingCategory.trim() && m.trackingOption.trim() ? { Tracking: [{ Name: m.trackingCategory.trim(), Option: m.trackingOption.trim() }] } : {};
  const period = `${formatDateGB(d.period_from)} to ${formatDateGB(d.period_to)}`;
  const groups = new Map<string, { name: string; rate: number; hours: number; value: number }>();
  for (const l of d.lines) {
    const k = `${l.employee_name}|${l.rate}`;
    const g = groups.get(k) ?? { name: l.employee_name, rate: l.rate, hours: 0, value: 0 };
    g.hours += p(l.hours); g.value += p(l.value);
    groups.set(k, g);
  }
  const items: XeroLine[] = [];
  let total = 0;
  for (const g of groups.values()) {
    const hours = g.hours / 100, value = g.value / 100;
    const exact = Math.round((g.hours * p(g.rate)) / 100) === g.value;
    const what = `${d.project_reference} ${d.project_name}: ${g.name}, ${period}`;
    items.push({ Description: clip(exact ? what : `${what} (${hours} h at £${g.rate.toFixed(2)})`, 4000), Quantity: exact ? hours : 1, UnitAmount: exact ? g.rate : value, AccountCode: m.timeAccount, TaxType: m.taxType, ...tracking });
    total += g.value;
  }
  for (const e of d.expenses) {
    items.push({ Description: clip(`${d.project_reference} expense, ${formatDateGB(e.expense_date)}: ${e.details}`, 4000), Quantity: 1, UnitAmount: e.amount, AccountCode: m.expenseAccount, TaxType: m.taxType, ...tracking });
    total += p(e.amount);
  }
  return {
    payload: { Type: "ACCREC", Status: "DRAFT", Contact: { ContactID: m.contactId }, Date: d.invoice_date, DueDate: d.due_date, LineAmountTypes: "Exclusive", CurrencyCode: "GBP", Reference: xeroReference(d), LineItems: items },
    total: total / 100,
  };
}

export interface XeroCreated { invoiceId: string; invoiceNumber: string; subTotal: number | null }
/** Reads Xero's reply to a create or a search. Accepts only a DRAFT sales invoice carrying our reference; anything else is not ours. */
export function readXeroInvoices(body: unknown, reference: string): XeroCreated[] {
  const list = body && typeof body === "object" ? (body as Record<string, unknown>)["Invoices"] : null;
  if (!Array.isArray(list)) return [];
  return list.flatMap((v) => {
    const r = v as Record<string, unknown> | null;
    if (!r || r["Type"] !== "ACCREC" || r["Status"] !== "DRAFT" || r["Reference"] !== reference || typeof r["InvoiceID"] !== "string" || !/^[0-9a-f-]{36}$/i.test(r["InvoiceID"])) return [];
    return [{ invoiceId: r["InvoiceID"], invoiceNumber: typeof r["InvoiceNumber"] === "string" ? r["InvoiceNumber"].slice(0, 100) : "", subTotal: typeof r["SubTotal"] === "number" ? r["SubTotal"] : null }];
  });
}
export const hasWriteScope = (scopes: string) => scopes.split(/\s+/).includes("accounting.invoices");
