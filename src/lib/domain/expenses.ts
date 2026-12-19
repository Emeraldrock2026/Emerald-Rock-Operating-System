import { formatDateGB, isDateOnly, type DateOnly } from "./dates";

/**
 * Expense rules mirrored for the screen; the database (migration 0074) decides every amount and every step.
 * Three amounts are kept apart: what the business paid (cost, including any VAT), what the person is owed
 * (reimbursement; nothing when the company paid) and what the client is charged (recharge, excluding VAT).
 * No VAT or mileage policy is assumed: VAT is only what the person typed, and mileage uses the rates the business set.
 */
export const EXPENSE_CATEGORIES = { travel: "Travel", accommodation: "Accommodation", subsistence: "Subsistence", materials: "Materials", training: "Training", other: "Other" } as const;
export type ExpenseCategory = keyof typeof EXPENSE_CATEGORIES;
export const isExpenseCategory = (v: string): v is ExpenseCategory => v in EXPENSE_CATEGORIES;
export const categoryLabel = (v: string) => (isExpenseCategory(v) ? EXPENSE_CATEGORIES[v] : v);

export type ExpenseStatus = "draft" | "submitted" | "approved" | "returned";
export const EXPENSE_STATUS_LABEL: Record<ExpenseStatus, string> = { draft: "Draft", submitted: "Awaiting approval", approved: "Approved", returned: "Returned for changes" };
export const expenseEditable = (s: ExpenseStatus) => s === "draft" || s === "returned";

export interface Expense {
  id: string; employee_id: string; expense_date: DateOnly; project_id: string | null; category: string; details: string; private_note: string;
  from_place: string; to_place: string; miles: number | null; mileage_rate: number | null; paid_by: "employee" | "company";
  cost_amount: number; vat_amount: number | null; reimburse_amount: number; rechargeable: boolean; recharge_amount: number | null;
  receipt_path: string | null; receipt_name: string | null; status: ExpenseStatus; return_reason: string | null; submitted_at: string | null;
  decided_at: string | null; self_approved: boolean; reimbursed_on: DateOnly | null; reimbursed_ref: string; version: number;
}
export interface MileageRates { reimburse: number | null; recharge: number | null; version: number | null }

/** Pounds typed by a person: digits with up to two decimal places, commas allowed. null = not a valid amount. */
export function parseMoney(text: string): number | null {
  const s = text.trim().replace(/[£,\s]/g, "");
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(s)) return null;
  return Number(s);
}
export function parseMiles(text: string): number | null {
  const s = text.trim().replace(/,/g, "");
  if (!/^\d{1,4}(\.\d)?$/.test(s)) return null;
  const n = Number(s);
  return n > 0 && n <= 2000 ? n : null;
}
/** Miles × a rate in pounds a mile, worked in whole numbers so the pence match the database exactly. */
export function mileageAmount(miles: number, rate: number | null): number | null {
  if (rate === null) return null;
  return Math.round((Math.round(miles * 10) * Math.round(rate * 10000)) / 1000) / 100;
}

export interface ExpenseForm {
  expense_date: string; project_id: string; category: string; details: string; private_note: string; mileage: boolean; from_place: string; to_place: string; miles: string;
  paid_by: "employee" | "company"; cost: string; vat: string; reimburse: string; rechargeable: boolean; recharge: string;
}
export const emptyExpenseForm = (today: DateOnly): ExpenseForm => ({
  expense_date: today, project_id: "", category: "travel", details: "", private_note: "", mileage: false, from_place: "", to_place: "", miles: "",
  paid_by: "employee", cost: "", vat: "", reimburse: "", rechargeable: false, recharge: "",
});
const money = (n: number | null) => (n === null ? "" : n.toFixed(2));
export const formFromExpense = (e: Expense): ExpenseForm => ({
  expense_date: e.expense_date, project_id: e.project_id ?? "", category: e.category, details: e.details, private_note: e.private_note, mileage: e.miles !== null,
  from_place: e.from_place, to_place: e.to_place, miles: e.miles === null ? "" : String(e.miles), paid_by: e.paid_by, cost: e.miles === null ? money(e.cost_amount) : "",
  vat: money(e.vat_amount), reimburse: e.paid_by === "employee" && e.reimburse_amount !== e.cost_amount ? money(e.reimburse_amount) : "", rechargeable: e.rechargeable,
  recharge: e.miles === null ? money(e.recharge_amount) : "",
});

export type ExpensePayload = Record<string, string | number | boolean | null>;
/** Checks the form and builds what the database stores. Mileage amounts are left to the database, from the business's rates. */
export function checkExpenseForm(f: ExpenseForm, today: DateOnly, rates: MileageRates): { value: ExpensePayload | null; errors: Partial<Record<keyof ExpenseForm, string>> } {
  const errors: Partial<Record<keyof ExpenseForm, string>> = {};
  if (!isDateOnly(f.expense_date) || f.expense_date > today) errors.expense_date = "Enter a date, today or earlier.";
  if (!isExpenseCategory(f.category)) errors.category = "Choose a category.";
  const details = f.details.trim();
  if (details.length < 3) errors.details = "Say what the expense was for.";
  if (f.rechargeable && !f.project_id) errors.project_id = "An expense recharged to a client needs a project.";
  const base = { expense_date: f.expense_date, project_id: f.project_id || null, category: f.category, details, private_note: f.private_note.trim(), rechargeable: f.rechargeable };
  if (f.mileage) {
    const miles = parseMiles(f.miles);
    if (f.category !== "travel") errors.category = "Mileage is a travel expense.";
    if (miles === null) errors.miles = "Enter the miles, up to 2,000, with at most one decimal place.";
    if (!f.from_place.trim()) errors.from_place = "Say where the journey started.";
    if (!f.to_place.trim()) errors.to_place = "Say where the journey ended.";
    if (rates.reimburse === null) errors.miles = "No mileage rate has been set for this business yet. Ask an Owner/Admin to set one.";
    return { value: Object.keys(errors).length ? null : { ...base, miles, from_place: f.from_place.trim(), to_place: f.to_place.trim() }, errors };
  }
  const cost = parseMoney(f.cost);
  if (cost === null || cost <= 0) errors.cost = "Enter the amount paid, in pounds and pence.";
  const vat = f.vat.trim() === "" ? null : parseMoney(f.vat);
  if (f.vat.trim() !== "" && (vat === null || (cost !== null && vat > cost))) errors.vat = "The VAT can't be more than the amount paid.";
  const reimburse = f.paid_by === "company" || f.reimburse.trim() === "" ? null : parseMoney(f.reimburse);
  if (f.paid_by === "employee" && f.reimburse.trim() !== "" && (reimburse === null || (cost !== null && reimburse > cost))) errors.reimburse = "The amount to reimburse can't be more than the amount paid.";
  const recharge = !f.rechargeable || f.recharge.trim() === "" ? null : parseMoney(f.recharge);
  if (f.rechargeable && f.recharge.trim() !== "" && recharge === null) errors.recharge = "Enter the recharge in pounds and pence.";
  return { value: Object.keys(errors).length ? null : { ...base, paid_by: f.paid_by, cost_amount: cost, vat_amount: vat, reimburse_amount: reimburse, recharge_amount: recharge }, errors };
}

export type Reimbursement = "none" | "pending" | "due" | "paid";
/** Where the money owed to the person stands. Company-paid costs are never owed to anyone. */
export function reimbursement(e: Pick<Expense, "paid_by" | "reimburse_amount" | "status" | "reimbursed_on">): Reimbursement {
  if (e.paid_by !== "employee" || e.reimburse_amount <= 0) return "none";
  if (e.status !== "approved") return "pending";
  return e.reimbursed_on ? "paid" : "due";
}
export const REIMBURSEMENT_LABEL: Record<Reimbursement, string> = { none: "Nothing to reimburse", pending: "Not yet approved", due: "To be reimbursed", paid: "Reimbursed" };
const pence = (n: number) => Math.round(n * 100);
export function expenseTotals(list: readonly Pick<Expense, "paid_by" | "reimburse_amount" | "status" | "reimbursed_on">[]): { due: number; paid: number; pending: number } {
  const t = { due: 0, paid: 0, pending: 0 };
  for (const e of list) { const r = reimbursement(e); if (r !== "none") t[r] += pence(e.reimburse_amount); }
  return { due: t.due / 100, paid: t.paid / 100, pending: t.pending / 100 };
}
export const journey = (e: Pick<Expense, "miles" | "from_place" | "to_place">) => (e.miles === null ? "" : `${e.from_place} to ${e.to_place}, ${e.miles.toLocaleString("en-GB")} miles`);
export const receiptExtension = (mime: string): "jpg" | "png" | "pdf" | null => (mime === "image/jpeg" ? "jpg" : mime === "image/png" ? "png" : mime === "application/pdf" ? "pdf" : null);
export const paidOnText = (e: Pick<Expense, "reimbursed_on" | "reimbursed_ref">) => (e.reimbursed_on ? `Reimbursed on ${formatDateGB(e.reimbursed_on)}${e.reimbursed_ref ? ` (${e.reimbursed_ref})` : ""}` : "");
