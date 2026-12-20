import { moneyFrom, toPence, type DraftMoney } from "./invoice-money";

/**
 * Final invoices. A final invoice is created once from a reviewed draft by an explicit action, gets its own invoice
 * number (never a project or draft reference) and keeps a frozen copy of everything printed on it. The database
 * (migration 0081) decides and stores; these functions shape the screen and read the frozen copy for the PDF.
 * "Created" is not "issued": it reaches Cash only through a second explicit action, once.
 */
export interface InvoiceSettings {
  legal_name: string; address: string; company_number: string; vat_number: string; payment_details: string; terms: string;
  number_prefix: string; next_number: number; numbering_confirmed_at: string | null; version: number;
}
export interface FinalSnapshot {
  invoice_number: string; draft_reference: string; issue_date: string; due_date: string;
  business: { name: string; legal_name: string; address: string; company_number: string; vat_number: string; payment_details: string; terms: string };
  bill_to: { client_name: string; address: string };
  project: { reference: string; name: string };
  po_reference: string; period_from: string; period_to: string;
  lines: { date: string; person: string; hours: number; rate: number; value: number; narrative: string; rate_basis?: string; day_rate?: number | null; hours_per_day?: number | null }[];
  expenses: { date: string; category: string; details: string; amount: number }[];
  /** Agreed fee charges (instalments, retainers, milestones). Empty on invoices made from time. */
  charges: { label: string; kind: string; amount: number }[];
  money: DraftMoney;
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const num = (v: unknown): number => Number(v ?? 0) || 0;

/** Reads the frozen copy. Only the fields listed here are ever read, so nothing else can reach the PDF. */
export function readFinalSnapshot(json: unknown): FinalSnapshot {
  const s = obj(json), b = obj(s["business"]), t = obj(s["bill_to"]), p = obj(s["project"]), m = obj(s["money"]);
  const rate = m["vat_rate"] === null || m["vat_rate"] === undefined ? null : num(m["vat_rate"]);
  return {
    invoice_number: str(s["invoice_number"]), draft_reference: str(s["draft_reference"]), issue_date: str(s["issue_date"]), due_date: str(s["due_date"]),
    business: { name: str(b["name"]), legal_name: str(b["legal_name"]), address: str(b["address"]), company_number: str(b["company_number"]), vat_number: str(b["vat_number"]), payment_details: str(b["payment_details"]), terms: str(b["terms"]) },
    bill_to: { client_name: str(t["client_name"]), address: str(t["address"]) },
    project: { reference: str(p["reference"]), name: str(p["name"]) },
    po_reference: str(s["po_reference"]), period_from: str(s["period_from"]), period_to: str(s["period_to"]),
    lines: (Array.isArray(s["lines"]) ? s["lines"] : []).map(obj).map((l) => ({ date: str(l["date"]), person: str(l["person"]), hours: num(l["hours"]), rate: num(l["rate"]), value: num(l["value"]), narrative: str(l["narrative"]), rate_basis: str(l["rate_basis"]) || "employee", day_rate: l["day_rate"] == null ? null : num(l["day_rate"]), hours_per_day: l["hours_per_day"] == null ? null : num(l["hours_per_day"]) })),
    expenses: (Array.isArray(s["expenses"]) ? s["expenses"] : []).map(obj).map((e) => ({ date: str(e["date"]), category: str(e["category"]), details: str(e["details"]), amount: num(e["amount"]) })),
    charges: (Array.isArray(s["charges"]) ? s["charges"] : []).map(obj).map((c) => ({ label: str(c["label"]), kind: str(c["kind"]), amount: num(c["amount"]) })),
    money: { labour: num(m["labour"]), expenses: num(m["expenses"]), fees: num(m["fees"]), net: num(m["net"]), vatRate: rate, vat: rate === null ? null : num(m["vat"]), gross: rate === null ? null : num(m["gross"]) },
  };
}

/** The frozen totals must still equal the frozen lines and the one money calculation. A copy that doesn't is never printed. */
export function snapshotProblems(s: FinalSnapshot): string[] {
  const out: string[] = [];
  const labour = s.lines.reduce((a, l) => a + toPence(l.value), 0), exp = s.expenses.reduce((a, e) => a + toPence(e.amount), 0), fees = s.charges.reduce((a, c) => a + toPence(c.amount), 0);
  if (labour !== toPence(s.money.labour) || exp !== toPence(s.money.expenses) || fees !== toPence(s.money.fees)) out.push("The lines on this invoice don't add up to its totals.");
  const again = moneyFrom(s.money.labour, s.money.expenses, s.money.vatRate, s.money.fees);
  if (s.money.vatRate === null) out.push("No VAT rate is recorded on this invoice.");
  else if (again.net !== s.money.net || again.vat !== s.money.vat || again.gross !== s.money.gross) out.push("The VAT or total on this invoice doesn't match its net amount.");
  if (!s.invoice_number || !s.business.legal_name || !s.bill_to.address) out.push("The invoice number, business details or billing address is missing.");
  return out;
}

export const invoiceNumber = (prefix: string, seq: number): string => `${prefix}-${String(seq).padStart(5, "0")}`;

export interface SettingsForm { legalName: string; address: string; companyNumber: string; vatNumber: string; paymentDetails: string; terms: string }
export const settingsForm = (s: InvoiceSettings | null): SettingsForm => ({ legalName: s?.legal_name ?? "", address: s?.address ?? "", companyNumber: s?.company_number ?? "", vatNumber: s?.vat_number ?? "", paymentDetails: s?.payment_details ?? "", terms: s?.terms ?? "" });
export function checkSettingsForm(f: SettingsForm): Partial<Record<keyof SettingsForm, string>> {
  const e: Partial<Record<keyof SettingsForm, string>> = {};
  if (f.legalName.trim().length < 2 || f.legalName.trim().length > 200) e.legalName = "Enter the legal name that appears on your invoices.";
  if (f.address.trim().length < 5 || f.address.trim().length > 600) e.address = "Enter the business address.";
  if (f.companyNumber.length > 40) e.companyNumber = "Keep this to 40 characters.";
  if (f.vatNumber.length > 40) e.vatNumber = "Keep this to 40 characters.";
  if (f.paymentDetails.length > 1000) e.paymentDetails = "Keep this to 1,000 characters.";
  if (f.terms.length > 1000) e.terms = "Keep this to 1,000 characters.";
  return e;
}
export function checkNumbering(prefix: string, next: string): { prefix?: string; next?: string } {
  const e: { prefix?: string; next?: string } = {};
  if (!/^[A-Z0-9]{1,8}$/.test(prefix)) e.prefix = "Use up to 8 capital letters or digits.";
  if (!/^\d{1,7}$/.test(next) || Number(next) < 1) e.next = "Enter a whole number of 1 or more.";
  return e;
}

/** What still stops an invoice being created from this draft, in the order to fix it. Empty = ready for the confirmation. */
export function createGaps(a: { reviewed: boolean; settings: InvoiceSettings | null; money: DraftMoney; consistent: boolean; billTo: string; issuedByHand: boolean }): string[] {
  const out: string[] = [];
  if (!a.reviewed) out.push("Mark the draft as reviewed.");
  if (!a.consistent) out.push("The draft's amounts don't add up; void it and draft the work again.");
  if (a.issuedByHand) out.push("This draft is already recorded in Cash as an invoice issued by hand.");
  if (!a.settings || !a.settings.legal_name || !a.settings.address) out.push("Enter the business invoice details.");
  if (!a.settings?.numbering_confirmed_at) out.push("Confirm the invoice number prefix and next number.");
  if (a.money.vatRate === null) out.push("Choose the VAT rate. No rate is not the same as 0%.");
  else if ((a.money.vat ?? 0) > 0 && a.settings && !a.settings.vat_number) out.push("Add the business VAT number before charging VAT.");
  if (a.money.net <= 0) out.push("There is nothing to invoice on this draft.");
  if (a.billTo.trim().length < 5 || a.billTo.trim().length > 600) out.push("Enter the client's billing name and address.");
  return out;
}

export type FinalState = "created" | "issued" | "issue_cancelled" | "cancelled";
export const FINAL_STATE_LABEL: Record<FinalState, string> = {
  created: "Created, not recorded as issued", issued: "Recorded as issued in Cash", issue_cancelled: "Issued record cancelled in Cash", cancelled: "Cancelled",
};
export function finalState(f: { cancelled_at: string | null; issued_invoice_id: string | null; issued_cancelled: boolean }): FinalState {
  if (f.cancelled_at) return "cancelled";
  if (!f.issued_invoice_id) return "created";
  return f.issued_cancelled ? "issue_cancelled" : "issued";
}
