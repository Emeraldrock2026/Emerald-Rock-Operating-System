import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Camera, FileText, Paperclip, Plus } from "lucide-react";
import { StatusBadge } from "@/components/app/status-badge";
import { FormDialog, TextField, gbp } from "@/components/finance/cash-parts";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { friendlyError } from "@/lib/db-errors";
import { formatDateGB, todayIn } from "@/lib/domain/dates";
import {
  categoryLabel, checkExpenseForm, emptyExpenseForm, EXPENSE_CATEGORIES, EXPENSE_STATUS_LABEL, expenseEditable, expenseTotals, formFromExpense, journey, mileageAmount,
  paidOnText, parseMiles, parseMoney, reimbursement, REIMBURSEMENT_LABEL, type Expense, type ExpenseForm, type MileageRates,
} from "@/lib/domain/expenses";
import { can } from "@/lib/domain/permissions";
import { attachReceipt, expensesKey, expensesQuery, mileageRatesQuery, moveExpense, receiptUrl, saveExpense, setMileageRates, setReimbursed } from "@/lib/expenses-data";
import { projectsQuery } from "@/lib/projects-data";
import { myEmployeeQuery } from "@/lib/time-data";
import { useTenant } from "@/lib/use-tenant";

const SELECT = "h-9 w-full rounded-md border border-input bg-background px-2 text-sm text-foreground";
const TONE = { draft: "pending", submitted: "paused", approved: "ok", returned: "paused" } as const;
const rate = (n: number | null) => (n === null ? "not set" : `${Math.round(n * 1000) / 10}p a mile`);

export async function openReceipt(path: string) {
  try { window.open(await receiptUrl(path), "_blank", "noopener"); } catch (e) { toast.error(friendlyError(e)); }
}

/** A person's own expenses, and for Owner/Admins everyone's with reimbursement tracking. */
export function Expenses() {
  const { ctx, tenantId, user } = useTenant();
  const admin = ctx.access ? can(ctx.access, "time.approve") : false;
  const today = todayIn(ctx.tenant?.timezone ?? "Europe/London");
  const me = useQuery(myEmployeeQuery(tenantId, user.id));
  const rates = useQuery(mileageRatesQuery(tenantId));
  const [all, setAll] = useState(false);
  const [edit, setEdit] = useState<Expense | "new" | null>(null);
  const [ratesOpen, setRatesOpen] = useState(false);
  const [pay, setPay] = useState<Expense | null>(null);
  const list = useQuery({ ...expensesQuery(tenantId, all ? null : me.data?.id ?? ""), enabled: all || !!me.data });
  const projects = useQuery(projectsQuery(tenantId));
  const projectLabel = (id: string | null) => { const p = (projects.data ?? []).find((x) => x.id === id); return id ? (p ? `${p.reference} ${p.name}` : "Project you can no longer see") : "Internal (no project)"; };
  const r: MileageRates = rates.data ?? { reimburse: null, recharge: null, version: null };
  const totals = expenseTotals(list.data ?? []);
  const linked = !!me.data?.active;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button disabled={!linked} onClick={() => setEdit("new")}><Plus className="size-4" aria-hidden />New expense</Button>
        {admin ? (
          <div className="inline-flex rounded-md border border-input p-0.5" role="group" aria-label="Whose expenses">
            <Button size="sm" variant={all ? "ghost" : "secondary"} aria-pressed={!all} onClick={() => setAll(false)}>Mine</Button>
            <Button size="sm" variant={all ? "secondary" : "ghost"} aria-pressed={all} onClick={() => setAll(true)}>Everyone's</Button>
          </div>
        ) : null}
        <p className="text-xs text-muted-foreground">Mileage: reimbursed at {rate(r.reimburse)}, recharged to clients at {rate(r.recharge)}.</p>
        {admin ? <Button variant="outline" size="sm" onClick={() => setRatesOpen(true)}>Set mileage rates</Button> : null}
      </div>
      {!me.isLoading && !linked && !all ? <p className="max-w-xl rounded-lg border bg-card p-4 text-sm text-muted-foreground">Expenses are recorded against a person in People. Your login isn't linked to an active person record in this business, so you can't add any.</p> : null}
      <dl className="grid grid-cols-3 gap-3 rounded-lg border bg-card p-4 text-sm" aria-label="Reimbursement totals">
        <div><dt className="text-muted-foreground">To be reimbursed</dt><dd className="mt-0.5 font-medium tabular-nums">{gbp(totals.due)}</dd></div>
        <div><dt className="text-muted-foreground">Not yet approved</dt><dd className="mt-0.5 font-medium tabular-nums">{gbp(totals.pending)}</dd></div>
        <div><dt className="text-muted-foreground">Reimbursed</dt><dd className="mt-0.5 font-medium tabular-nums">{gbp(totals.paid)}</dd></div>
      </dl>
      {list.isLoading ? <p className="text-sm text-muted-foreground">Loading…</p>
        : list.error ? <p role="alert" className="text-sm text-destructive">{friendlyError(list.error)}</p>
        : !(list.data ?? []).length ? <p className="rounded-lg border border-dashed bg-card p-6 text-sm text-muted-foreground">No expenses yet.</p>
        : <ul className="space-y-3">{(list.data ?? []).map((e) => <ExpenseCard key={e.id} e={e} own={e.employee_id === me.data?.id} admin={admin} projectLabel={projectLabel} onEdit={() => setEdit(e)} onPay={() => setPay(e)} />)}</ul>}
      {edit ? <ExpenseDialog key={edit === "new" ? "new" : edit.id} existing={edit === "new" ? null : edit} today={today} rates={r} onClose={() => setEdit(null)} /> : null}
      {ratesOpen ? <RatesDialog rates={r} onClose={() => setRatesOpen(false)} /> : null}
      {pay ? <ReimburseDialog e={pay} today={today} onClose={() => setPay(null)} /> : null}
    </div>
  );
}

function useExpenseAction(run: () => Promise<void>, done: string, onDone?: () => void) {
  const { tenantId } = useTenant();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSuccess: () => { toast.success(done); onDone?.(); },
    onError: (e) => toast.error(friendlyError(e)),
    onSettled: () => qc.invalidateQueries({ queryKey: expensesKey(tenantId) }),
  });
}

function ExpenseCard({ e, own, admin, projectLabel, onEdit, onPay }: { e: Expense; own: boolean; admin: boolean; projectLabel: (id: string | null) => string; onEdit: () => void; onPay: () => void }) {
  const { tenantId } = useTenant();
  const file = useRef<HTMLInputElement>(null);
  const photo = useRef<HTMLInputElement>(null);
  const submit = useExpenseAction(() => moveExpense(tenantId, e, "submit"), "Expense submitted for approval.");
  const recall = useExpenseAction(() => moveExpense(tenantId, e, "recall"), "Expense recalled to draft.");
  const remove = useExpenseAction(() => moveExpense(tenantId, e, "delete"), "Draft expense removed.");
  const [picked, setPicked] = useState<File | null>(null);
  const attach = useExpenseAction(async () => { if (picked) await attachReceipt(tenantId, e, picked); }, "Receipt attached.");
  const choose = (f: File | undefined) => { if (f) { setPicked(f); setTimeout(() => attach.mutate(), 0); } };
  const editable = own && expenseEditable(e.status);
  const state = reimbursement(e);
  return (
    <li className="rounded-lg border bg-card p-4">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <div className="min-w-0">
          <p className="font-medium text-foreground">{categoryLabel(e.category)} · {formatDateGB(e.expense_date)}</p>
          <p className="mt-0.5 break-words text-sm text-foreground">{e.details}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">{projectLabel(e.project_id)}{e.miles !== null ? ` · ${journey(e)}` : ""}</p>
        </div>
        <StatusBadge tone={TONE[e.status]}>{EXPENSE_STATUS_LABEL[e.status]}</StatusBadge>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">
        <div><dt className="text-xs text-muted-foreground">{e.paid_by === "company" ? "Paid by the company" : "Paid by the person"}</dt><dd className="tabular-nums">{gbp(e.cost_amount)}</dd></div>
        <div><dt className="text-xs text-muted-foreground">VAT in that</dt><dd className="tabular-nums">{e.vat_amount === null ? "Not stated" : gbp(e.vat_amount)}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Reimburse to the person</dt><dd className="tabular-nums">{e.paid_by === "company" ? "Nothing" : gbp(e.reimburse_amount)}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Recharge to the client</dt><dd className="tabular-nums">{!e.rechargeable ? "Not recharged" : e.recharge_amount === null ? "Amount not set" : `${gbp(e.recharge_amount)} excl. VAT`}</dd></div>
      </dl>
      {e.status === "returned" && e.return_reason ? <p role="status" className="mt-3 rounded-md border border-warning bg-warning-surface p-3 text-sm text-warning-foreground">Returned: {e.return_reason}</p> : null}
      {own && e.private_note ? <p className="mt-2 text-xs text-muted-foreground">Private note: {e.private_note}</p> : null}
      <p className="mt-2 text-xs text-muted-foreground">{state === "paid" ? paidOnText(e) : REIMBURSEMENT_LABEL[state]}{e.self_approved ? " · Self-approved by the owner" : ""}</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {e.receipt_path ? <Button variant="outline" size="sm" onClick={() => void openReceipt(e.receipt_path!)}><Paperclip className="size-4" aria-hidden />Open receipt</Button> : <span className="text-xs text-muted-foreground">No receipt attached</span>}
        {editable ? (
          <>
            <input ref={photo} type="file" accept="image/jpeg,image/png" capture="environment" className="sr-only" tabIndex={-1} aria-hidden onChange={(ev) => choose(ev.target.files?.[0])} />
            <input ref={file} type="file" accept="image/jpeg,image/png,application/pdf" className="sr-only" tabIndex={-1} aria-hidden onChange={(ev) => choose(ev.target.files?.[0])} />
            <Button variant="outline" size="sm" disabled={attach.isPending} onClick={() => photo.current?.click()}><Camera className="size-4" aria-hidden />Take photo</Button>
            <Button variant="outline" size="sm" disabled={attach.isPending} onClick={() => file.current?.click()}><FileText className="size-4" aria-hidden />{e.receipt_path ? "Replace file" : "Choose file"}</Button>
            <Button variant="outline" size="sm" onClick={onEdit}>Edit</Button>
            <Button size="sm" disabled={submit.isPending} onClick={() => submit.mutate()}>{e.status === "returned" ? "Resubmit" : "Submit for approval"}</Button>
            {e.status === "draft" && !e.submitted_at ? <Button variant="ghost" size="sm" disabled={remove.isPending} onClick={() => remove.mutate()}>Delete draft</Button> : null}
          </>
        ) : null}
        {own && e.status === "submitted" ? <Button variant="outline" size="sm" disabled={recall.isPending} onClick={() => recall.mutate()}>Recall to draft</Button> : null}
        {admin && (state === "due" || state === "paid") ? <Button variant="outline" size="sm" onClick={onPay}>{state === "due" ? "Record reimbursement" : "Withdraw reimbursement"}</Button> : null}
      </div>
    </li>
  );
}

function ExpenseDialog({ existing, today, rates, onClose }: { existing: Expense | null; today: string; rates: MileageRates; onClose: () => void }) {
  const { tenantId } = useTenant();
  const projects = useQuery(projectsQuery(tenantId));
  const [f, setF] = useState<ExpenseForm>(() => (existing ? formFromExpense(existing) : emptyExpenseForm(today)));
  const [errors, setErrors] = useState<Partial<Record<keyof ExpenseForm, string>>>({});
  const set = <K extends keyof ExpenseForm>(k: K, v: ExpenseForm[K]) => setF((c) => ({ ...c, [k]: v }));
  const save = useExpenseAction(async () => {
    const r = checkExpenseForm(f, today, rates);
    setErrors(r.errors);
    if (!r.value) throw new Error(Object.values(r.errors)[0] ?? "Check the form.");
    await saveExpense(tenantId, existing, r.value);
  }, existing ? "Expense saved." : "Draft expense added. Attach the receipt, then submit it.", onClose);
  const bookable = (projects.data ?? []).filter((p) => p.status === "active" || p.status === "on_hold" || p.status === "completed" || p.id === existing?.project_id);
  const miles = parseMiles(f.miles);
  const cost = parseMoney(f.cost);
  return (
    <FormDialog title={existing ? "Edit expense" : "New expense"} description="Saved as a draft. Nothing is paid or charged until it is approved." submit="Save draft" pending={save.isPending} onClose={onClose} onSubmit={() => save.mutate()}>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField id="ex-date" label="Date" type="date" max={today} value={f.expense_date} onChange={(v) => set("expense_date", v)} error={errors.expense_date} />
        <div className="space-y-1.5">
          <Label htmlFor="ex-cat">Category</Label>
          <select id="ex-cat" className={SELECT} value={f.category} onChange={(e) => setF((c) => ({ ...c, category: e.target.value, mileage: e.target.value === "travel" ? c.mileage : false }))}>
            {Object.entries(EXPENSE_CATEGORIES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          {errors.category ? <p className="text-xs text-destructive">{errors.category}</p> : null}
        </div>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="ex-proj">Project</Label>
        <select id="ex-proj" className={SELECT} value={f.project_id} onChange={(e) => setF((c) => ({ ...c, project_id: e.target.value, rechargeable: e.target.value ? c.rechargeable : false }))}>
          <option value="">Internal (no project)</option>
          {bookable.map((p) => <option key={p.id} value={p.id}>{p.reference} {p.name}</option>)}
        </select>
        {errors.project_id ? <p className="text-xs text-destructive">{errors.project_id}</p> : null}
      </div>
      <TextField id="ex-details" label="What was it for? (may be shown to the client)" value={f.details} maxLength={500} onChange={(v) => set("details", v)} error={errors.details} />
      {f.category === "travel" ? (
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4" checked={f.mileage} onChange={(e) => set("mileage", e.target.checked)} />This is mileage in my own vehicle</label>
      ) : null}
      {f.mileage ? (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <TextField id="ex-from" label="From" value={f.from_place} maxLength={120} onChange={(v) => set("from_place", v)} error={errors.from_place} />
            <TextField id="ex-to" label="To" value={f.to_place} maxLength={120} onChange={(v) => set("to_place", v)} error={errors.to_place} />
            <TextField id="ex-miles" label="Miles" inputMode="decimal" value={f.miles} onChange={(v) => set("miles", v)} error={errors.miles} />
          </div>
          <p className="text-xs text-muted-foreground">
            {rates.reimburse === null ? "No mileage rate has been set for this business, so mileage can't be saved yet."
              : `Reimbursed at ${rate(rates.reimburse)}${miles !== null ? `: ${gbp(mileageAmount(miles, rates.reimburse) ?? 0)}` : ""}. ${f.rechargeable ? (rates.recharge === null ? "No client mileage rate is set, so the recharge is left for the approver." : `Recharged at ${rate(rates.recharge)}${miles !== null ? `: ${gbp(mileageAmount(miles, rates.recharge) ?? 0)}` : ""}.`) : ""}`}
          </p>
        </>
      ) : (
        <>
          <div className="space-y-1.5">
            <Label htmlFor="ex-paid">Who paid?</Label>
            <select id="ex-paid" className={SELECT} value={f.paid_by} onChange={(e) => set("paid_by", e.target.value === "company" ? "company" : "employee")}>
              <option value="employee">I paid and need reimbursing</option>
              <option value="company">The company paid (card or account)</option>
            </select>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField id="ex-cost" label="Amount paid (£, including any VAT)" inputMode="decimal" value={f.cost} onChange={(v) => set("cost", v)} error={errors.cost} />
            <TextField id="ex-vat" label="VAT in that (£)" inputMode="decimal" value={f.vat} onChange={(v) => set("vat", v)} error={errors.vat} hint="Leave empty if the receipt doesn't show VAT. Nothing is assumed." />
          </div>
          {f.paid_by === "employee" ? <TextField id="ex-reimb" label="Amount to reimburse (£)" inputMode="decimal" value={f.reimburse} onChange={(v) => set("reimburse", v)} error={errors.reimburse} hint={`Leave empty to claim the full amount${cost !== null ? ` (${gbp(cost)})` : ""}.`} /> : null}
        </>
      )}
      {f.project_id ? <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4" checked={f.rechargeable} onChange={(e) => set("rechargeable", e.target.checked)} />Recharge this to the client</label> : null}
      {f.rechargeable && !f.mileage ? <TextField id="ex-rech" label="Recharge to the client (£, excluding VAT)" inputMode="decimal" value={f.recharge} onChange={(v) => set("recharge", v)} error={errors.recharge} hint="Leave empty for the approver to set." /> : null}
      <div className="space-y-1.5">
        <Label htmlFor="ex-note">Private note (never shown to clients or line managers)</Label>
        <Textarea id="ex-note" rows={2} maxLength={1000} value={f.private_note} onChange={(e) => set("private_note", e.target.value)} />
      </div>
    </FormDialog>
  );
}

function RatesDialog({ rates, onClose }: { rates: MileageRates; onClose: () => void }) {
  const { tenantId } = useTenant();
  const [a, setA] = useState(rates.reimburse === null ? "" : String(rates.reimburse));
  const [b, setB] = useState(rates.recharge === null ? "" : String(rates.recharge));
  const read = (t: string) => (t.trim() === "" ? null : /^\d(\.\d{1,4})?$/.test(t.trim()) ? Number(t) : Number.NaN);
  const save = useExpenseAction(async () => {
    const x = read(a), y = read(b);
    if (Number.isNaN(x) || Number.isNaN(y)) throw new Error("Enter each rate in pounds a mile, for example 0.45. Leave it empty for not set.");
    await setMileageRates(tenantId, x, y, rates.version);
  }, "Mileage rates saved. They apply to mileage saved from now on.", onClose);
  return (
    <FormDialog title="Mileage rates" description="Typed by you. No rate or tax treatment is assumed; existing claims keep the rate they were saved with." submit="Save rates" pending={save.isPending} onClose={onClose} onSubmit={() => save.mutate()}>
      <TextField id="mr-a" label="Reimbursed to the person (£ a mile)" inputMode="decimal" value={a} onChange={setA} hint="Empty = not set; mileage can't be claimed until it is." />
      <TextField id="mr-b" label="Recharged to clients (£ a mile)" inputMode="decimal" value={b} onChange={setB} hint="Empty = not set; the approver types the recharge." />
    </FormDialog>
  );
}

function ReimburseDialog({ e, today, onClose }: { e: Expense; today: string; onClose: () => void }) {
  const { tenantId } = useTenant();
  const undo = !!e.reimbursed_on;
  const [date, setDate] = useState(today);
  const [ref, setRef] = useState("");
  const save = useExpenseAction(() => setReimbursed(tenantId, e, undo ? null : date, ref.trim()), undo ? "Reimbursement withdrawn." : "Reimbursement recorded.", onClose);
  return (
    <FormDialog title={undo ? "Withdraw reimbursement" : "Record reimbursement"} submit={undo ? "Withdraw" : "Record"} destructive={undo} pending={save.isPending} onClose={onClose} onSubmit={() => save.mutate()}
      description={undo ? `This records that ${gbp(e.reimburse_amount)} was not in fact paid. The history is kept.` : `Record that ${gbp(e.reimburse_amount)} has been paid to the person. No payment is made from here.`}>
      {undo ? null : <TextField id="rb-date" label="Paid on" type="date" max={today} value={date} onChange={setDate} />}
      <TextField id="rb-ref" label={undo ? "Reason" : "Payment reference (optional)"} value={ref} maxLength={200} onChange={setRef} />
    </FormDialog>
  );
}
