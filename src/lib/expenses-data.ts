import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { readAllPages } from "@/lib/read-all-pages";
import { receiptExtension, type Expense, type ExpensePayload, type ExpenseStatus, type MileageRates } from "@/lib/domain/expenses";

/**
 * Expenses. The database lets a person read only their own claims and an Owner/Admin read all of them; every change
 * goes through a checked action. Keys sit under the Time key so switching business drops them.
 */
export const expensesKey = (tenantId: string) => ["tenant", tenantId, "time", "expenses"] as const;
const COLS = "id, employee_id, expense_date, project_id, category, details, private_note, from_place, to_place, miles, mileage_rate, paid_by, cost_amount, vat_amount, reimburse_amount, rechargeable, recharge_amount, receipt_path, receipt_name, status, return_reason, submitted_at, decided_at, self_approved, reimbursed_on, reimbursed_ref, version";
const nn = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
type Row = Record<string, unknown>;
const toExpense = (r: Row): Expense => ({
  ...(r as unknown as Expense), miles: nn(r["miles"]), mileage_rate: nn(r["mileage_rate"]), cost_amount: Number(r["cost_amount"]), vat_amount: nn(r["vat_amount"]),
  reimburse_amount: Number(r["reimburse_amount"]), recharge_amount: nn(r["recharge_amount"]), status: r["status"] as ExpenseStatus, paid_by: r["paid_by"] === "company" ? "company" : "employee",
});

/** `employeeId` = one person's claims; null = every claim the signed-in person may read (all of them for an Owner/Admin). */
export const expensesQuery = (tenantId: string, employeeId: string | null) =>
  queryOptions({
    queryKey: [...expensesKey(tenantId), "list", employeeId ?? "all"],
    queryFn: async (): Promise<Expense[]> => {
      const rows = await readAllPages<Row>((a, b) => {
        let q = supabase.from("expenses").select(COLS).eq("tenant_id", tenantId);
        if (employeeId) q = q.eq("employee_id", employeeId);
        return q.order("expense_date", { ascending: false }).order("id").range(a, b) as unknown as PromiseLike<{ data: Row[] | null; error: unknown }>;
      });
      return rows.map(toExpense);
    },
  });

export const mileageRatesQuery = (tenantId: string) =>
  queryOptions({
    queryKey: [...expensesKey(tenantId), "rates"],
    queryFn: async (): Promise<MileageRates> => {
      const { data, error } = await supabase.from("expense_settings").select("reimburse_rate, recharge_rate, version").eq("tenant_id", tenantId).maybeSingle();
      if (error) throw error;
      return { reimburse: nn(data?.reimburse_rate), recharge: nn(data?.recharge_rate), version: data?.version ?? null };
    },
  });

export interface InboxExpense {
  id: string; version: number; person: string; own: boolean; expense_date: string; category: string; details: string; from_place: string; to_place: string; miles: number | null;
  paid_by: string; cost_amount: number; vat_amount: number | null; reimburse_amount: number; rechargeable: boolean; recharge_amount: number | null; receipt_path: string | null; project: string | null;
}
/** Claims awaiting the signed-in person's decision. The database leaves out private notes and anyone they don't manage. */
export const expenseInboxQuery = (tenantId: string) =>
  queryOptions({
    queryKey: [...expensesKey(tenantId), "inbox"],
    queryFn: async (): Promise<InboxExpense[]> => {
      const { data, error } = await supabase.rpc("expense_inbox", { _tenant: tenantId });
      if (error) throw error;
      return (Array.isArray(data) ? data : []).map((v) => {
        const r = v as Row;
        return { ...(r as unknown as InboxExpense), miles: nn(r["miles"]), cost_amount: Number(r["cost_amount"]), vat_amount: nn(r["vat_amount"]), reimburse_amount: Number(r["reimburse_amount"]), recharge_amount: nn(r["recharge_amount"]), own: r["own"] === true };
      });
    },
  });

const fail = (error: unknown) => { if (error) throw error; };

export async function saveExpense(tenantId: string, existing: Pick<Expense, "id" | "version"> | null, data: ExpensePayload): Promise<string> {
  const r = await supabase.rpc("save_expense", { _tenant: tenantId, _expense: existing?.id as string, _version: existing?.version as number, _data: data as Json });
  fail(r.error);
  return r.data as string;
}
export async function moveExpense(tenantId: string, e: Pick<Expense, "id" | "version">, action: "submit" | "recall" | "delete"): Promise<void> {
  fail((await supabase.rpc("move_expense", { _tenant: tenantId, _expense: e.id, _version: e.version, _action: action })).error);
}
export async function decideExpense(tenantId: string, e: { id: string; version: number }, approve: boolean, reason: string, recharge: number | null, confirmSelf: boolean): Promise<void> {
  fail((await supabase.rpc("decide_expense", { _tenant: tenantId, _expense: e.id, _version: e.version, _decision: approve ? "approve" : "return", _reason: reason,
    ...(recharge === null ? {} : { _recharge: recharge }), _confirm_self: confirmSelf })).error);
}
export async function setReimbursed(tenantId: string, e: Pick<Expense, "id" | "version">, paidOn: string | null, reference: string): Promise<void> {
  fail((await supabase.rpc("set_expense_reimbursed", { _tenant: tenantId, _expense: e.id, _version: e.version, _paid_on: paidOn as string, _reference: reference })).error);
}
export async function setMileageRates(tenantId: string, reimburse: number | null, recharge: number | null, version: number | null): Promise<void> {
  fail((await supabase.rpc("set_expense_settings", { _tenant: tenantId, _reimburse: reimburse as number, _recharge: recharge as number, _version: version as number })).error);
}

const BUCKET = "expense-receipts";
/** Stores the file privately under the claim, then records it on the claim. A photo from the camera or a chosen file. */
export async function attachReceipt(tenantId: string, e: Pick<Expense, "id" | "employee_id" | "receipt_path">, file: File): Promise<void> {
  const ext = receiptExtension(file.type);
  if (!ext) throw new Error("A receipt must be a JPEG or PNG photo, or a PDF.");
  if (file.size > 10 * 1024 * 1024) throw new Error("That file is over 10 MB. Take a smaller photo or choose another file.");
  const path = `${tenantId}/${e.employee_id}/${e.id}/${crypto.randomUUID()}.${ext}`;
  fail((await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type, upsert: false })).error);
  const cur = await supabase.from("expenses").select("version").eq("tenant_id", tenantId).eq("id", e.id).single();
  fail(cur.error);
  const done = await supabase.rpc("attach_expense_receipt", { _tenant: tenantId, _expense: e.id, _version: cur.data?.version as number, _path: path, _name: file.name.slice(0, 200) });
  if (done.error) { await supabase.storage.from(BUCKET).remove([path]); throw done.error; }
  if (e.receipt_path) await supabase.storage.from(BUCKET).remove([e.receipt_path]);
}
/** A link that works for one minute, given only to people the database lets read that receipt. */
export async function receiptUrl(path: string): Promise<string> {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 60);
  if (error || !data?.signedUrl) throw new Error("That receipt can't be opened. You may not have access to it.");
  return data.signedUrl;
}
export async function receiptBytes(path: string): Promise<{ bytes: ArrayBuffer; mime: string } | null> {
  const { data, error } = await supabase.storage.from(BUCKET).download(path);
  if (error || !data) return null;
  return { bytes: await data.arrayBuffer(), mime: data.type || (path.endsWith(".png") ? "image/png" : path.endsWith(".pdf") ? "application/pdf" : "image/jpeg") };
}
