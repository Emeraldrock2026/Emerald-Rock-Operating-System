import { useMemo, useState } from "react";
import { draftMoney, moneyLine } from "@/lib/domain/invoice-money";
import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { StatusBadge } from "@/components/app/status-badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { cancelIssuedInvoice, cashClientsQuery, invoiceLedgerQuery, recordIssuedInvoice, recordReceipt, reverseReceipt, setFollowUp, type IssuedInvoice, type Receipt } from "@/lib/cash-data";
import { friendlyError } from "@/lib/db-errors";
import { checkReceipt, collectionDate, followUpOrder, INVOICE_STATE_LABEL, invoiceState, parseIssuedInvoice, type InvoiceState, type IssuedInvoiceForm, type OpenInvoice } from "@/lib/domain/cash-flow";
import { formatDateGB, formatTimestamp, isDateOnly } from "@/lib/domain/dates";
import { invoiceDraftsQuery } from "@/lib/invoice-data";
import { CHECK_FORM, FormDialog, gbp, HEAD, TextField, useCashAction } from "./cash-parts";

const TONE: Record<InvoiceState, "ok" | "pending" | "paused" | "off"> = { settled: "ok", outstanding: "pending", part_paid: "pending", overdue: "paused", cancelled: "off" };
const stateOf = (i: IssuedInvoice | OpenInvoice, today: string) => invoiceState({ ...i, cancelled: "cancelled_at" in i && !!i.cancelled_at }, today);

function StateBadges({ invoice, today }: { invoice: IssuedInvoice | OpenInvoice; today: string }) {
  const s = stateOf(invoice, today);
  return (
    <span className="flex flex-wrap gap-1.5">
      <StatusBadge tone={TONE[s.state]}>{s.state === "overdue" ? `Overdue by ${s.daysOverdue} ${s.daysOverdue === 1 ? "day" : "days"}` : INVOICE_STATE_LABEL[s.state]}</StatusBadge>
      {s.state === "overdue" && s.partPaid ? <StatusBadge tone="pending">Partially paid</StatusBadge> : null}
    </span>
  );
}

/* ---------- Payment follow-up ---------- */

export function FollowUpList({ invoices, today, onReceipt, onFollowUp, onOpen }: {
  invoices: OpenInvoice[]; today: string; onReceipt: (id: string) => void; onFollowUp: (id: string) => void; onOpen: (id: string) => void;
}) {
  const list = followUpOrder(invoices, today);
  if (!list.length) return <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">Nothing is outstanding. Invoices you record as issued appear here until they are settled.</p>;
  return (
    <ul className="space-y-3" aria-label="Invoices awaiting payment">
      {list.map((i) => {
        const when = collectionDate(i, today);
        return (
          <li key={i.id} className="rounded-lg border border-border bg-card p-4">
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
              <div className="min-w-0">
                <h4 className="break-words font-display text-base font-bold text-foreground">{i.invoice_number} · {i.client_name}</h4>
                <div className="mt-1.5"><StateBadges invoice={i} today={today} /></div>
              </div>
              <p className="text-right font-display text-lg font-bold tabular-nums text-foreground">{gbp(i.outstanding)}<span className="block text-xs font-normal text-muted-foreground">of {gbp(i.gross_total)}</span></p>
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">
              <div><dt className="text-xs text-muted-foreground">Due</dt><dd className="tabular-nums">{formatDateGB(i.due_date)}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Expected</dt><dd className="tabular-nums">{when.basis === "passed" ? (i.expected_date ? `${formatDateGB(i.expected_date)} (passed)` : "No date set") : when.basis === "expected" && when.date ? formatDateGB(when.date) : "On the due date"}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Received so far</dt><dd className="tabular-nums">{i.received > 0 ? gbp(i.received) : "Nothing yet"}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Last receipt</dt><dd className="tabular-nums">{i.last_received_on ? formatDateGB(i.last_received_on) : "None"}</dd></div>
            </dl>
            {i.follow_up_note ? <p className="mt-3 break-words text-sm text-muted-foreground">Note: {i.follow_up_note}</p> : null}
            {when.basis === "passed" ? <p className="mt-3 text-sm text-warning-foreground">Left out of the forecast until you set a new expected date.</p> : null}
            <div className="mt-3 flex flex-wrap gap-2">
              <Button size="sm" onClick={() => onReceipt(i.id)} aria-label={`Record a receipt for ${i.invoice_number}`}>Record receipt</Button>
              <Button size="sm" variant="outline" onClick={() => onFollowUp(i.id)} aria-label={`Follow-up for ${i.invoice_number}`}>Expected date and note</Button>
              <Button size="sm" variant="ghost" onClick={() => onOpen(i.id)} aria-label={`Open ${i.invoice_number}`}>Receipts and history</Button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/* ---------- All recorded invoices ---------- */

export function IssuedList({ invoices, today, onOpen, onRecord }: { invoices: IssuedInvoice[]; today: string; onOpen: (id: string) => void; onRecord: () => void }) {
  return (
    <div>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <p className="min-w-0 text-sm text-muted-foreground">Record an invoice here once it has actually been issued to the client. A draft is never treated as issued on its own.</p>
        <Button size="sm" onClick={onRecord}><Plus className="size-4" aria-hidden />Record issued invoice</Button>
      </div>
      {invoices.length ? (
        <div className="mt-3 overflow-x-auto rounded-lg border border-border bg-card">
          <table className="w-full min-w-[44rem] text-left text-sm">
            <thead>
              <tr className="border-b border-border text-xs text-muted-foreground">
                <th scope="col" className="px-3 py-2 font-medium">Invoice</th><th scope="col" className="px-3 py-2 font-medium">Client</th>
                <th scope="col" className="px-3 py-2 font-medium">Issued</th><th scope="col" className="px-3 py-2 font-medium">Due</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Gross</th><th scope="col" className="px-3 py-2 text-right font-medium">Received</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Outstanding</th><th scope="col" className="px-3 py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {invoices.map((i) => (
                <tr key={i.id} className="border-b border-border last:border-0">
                  <th scope="row" className="px-3 py-2 font-medium"><button type="button" onClick={() => onOpen(i.id)} className="rounded text-left text-primary underline underline-offset-2 outline-hidden focus-visible:ring-2 focus-visible:ring-ring">{i.invoice_number}</button></th>
                  <td className="px-3 py-2">{i.client_name}</td>
                  <td className="px-3 py-2 tabular-nums">{formatDateGB(i.issue_date)}</td><td className="px-3 py-2 tabular-nums">{formatDateGB(i.due_date)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{gbp(i.gross_total)}</td><td className="px-3 py-2 text-right tabular-nums">{gbp(i.received)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{i.cancelled_at ? "—" : gbp(i.outstanding)}</td>
                  <td className="px-3 py-2"><StateBadges invoice={i} today={today} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className="mt-3 rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">No issued invoices recorded yet.</p>}
    </div>
  );
}

/* ---------- Dialogs ---------- */

const NO_DRAFT = "none";

export function RecordInvoiceDialog({ tenantId, today, invoices, onClose }: { tenantId: string; today: string; invoices: IssuedInvoice[]; onClose: () => void }) {
  const clients = useQuery(cashClientsQuery(tenantId));
  const drafts = useQuery(invoiceDraftsQuery(tenantId));
  const [form, setForm] = useState<IssuedInvoiceForm>({ clientId: "", invoiceNumber: "", issueDate: today, dueDate: "", gross: "", draftId: "", note: "" });
  const [errors, setErrors] = useState<Partial<Record<keyof IssuedInvoiceForm, string>>>({});
  const requestId = useMemo(() => crypto.randomUUID(), [JSON.stringify(form)]); // eslint-disable-line react-hooks/exhaustive-deps
  const linked = new Set(invoices.filter((i) => !i.cancelled_at && i.draft_id).map((i) => i.draft_id));
  const linkable = (drafts.data ?? []).filter((d) => d.status === "reviewed" && !linked.has(d.id) && d.client_id === form.clientId);
  const draft = linkable.find((d) => d.id === form.draftId);
  const set = (patch: Partial<IssuedInvoiceForm>) => setForm((f) => ({ ...f, ...patch }));
  const save = useCashAction(tenantId, async () => {
    const parsed = parseIssuedInvoice(form, today);
    setErrors(parsed.errors);
    if (!parsed.value) throw new Error(CHECK_FORM);
    await recordIssuedInvoice(tenantId, parsed.value, requestId);
  }, "Invoice recorded as issued. Nothing was sent.", onClose);
  return (
    <FormDialog title="Record an issued invoice" submit="Record as issued" pending={save.isPending} onClose={onClose} onSubmit={() => save.mutate()}
      description="Only for an invoice you have already issued to the client outside this app. Enter it exactly as issued; the amounts can't be edited afterwards, only cancelled with a reason.">
      <div className="space-y-1.5">
        <Label htmlFor="inv-client">Client</Label>
        <Select value={form.clientId} onValueChange={(v) => set({ clientId: v, draftId: "" })}>
          <SelectTrigger id="inv-client" aria-invalid={!!errors.clientId}><SelectValue placeholder={clients.isLoading ? "Loading…" : "Choose a client"} /></SelectTrigger>
          <SelectContent>{(clients.data ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
        </Select>
        {clients.error ? <p role="alert" className="text-xs text-destructive">{friendlyError(clients.error)}</p> : errors.clientId ? <p className="text-xs text-destructive">{errors.clientId}</p> : null}
      </div>
      <TextField id="inv-number" label="Invoice number" value={form.invoiceNumber} onChange={(v) => set({ invoiceNumber: v })} error={errors.invoiceNumber} hint="As it appears on the invoice. Each number can be recorded once." maxLength={50} />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField id="inv-issued" label="Issue date" type="date" max={today} value={form.issueDate} onChange={(v) => set({ issueDate: v })} error={errors.issueDate} />
        <TextField id="inv-due" label="Due date" type="date" value={form.dueDate} onChange={(v) => set({ dueDate: v })} error={errors.dueDate} />
      </div>
      <TextField id="inv-gross" label="Gross total, including VAT (£)" inputMode="decimal" value={form.gross} onChange={(v) => set({ gross: v })} error={errors.gross}
        hint={draft ? `The linked draft is ${moneyLine(draftMoney(draft))} (time ${gbp(draft.total_value)}, agreed fee charges ${gbp(draft.fee_total)}, expenses ${gbp(draft.expense_total)}). Type the gross total exactly as it appears on the issued invoice; nothing is filled in for you.` : "The full amount the client has to pay."} />
      <div className="space-y-1.5">
        <Label htmlFor="inv-draft">Link to a reviewed draft (optional)</Label>
        <Select value={form.draftId || NO_DRAFT} onValueChange={(v) => set({ draftId: v === NO_DRAFT ? "" : v })} disabled={!form.clientId}>
          <SelectTrigger id="inv-draft"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={NO_DRAFT}>No draft</SelectItem>
            {linkable.map((d) => <SelectItem key={d.id} value={d.id}>{`${d.reference} · ${d.project_reference} · ${gbp(draftMoney(d).net)} ex VAT`}</SelectItem>)}
          </SelectContent>
        </Select>
        <p className="text-xs text-muted-foreground">{!form.clientId ? "Choose the client first." : linkable.length ? "A linked draft can no longer be voided, so its hours can't be billed twice." : "This client has no reviewed draft waiting to be linked."}</p>
      </div>
      <TextField id="inv-note" label="Note (optional)" value={form.note} onChange={(v) => set({ note: v })} error={errors.note} maxLength={500} />
    </FormDialog>
  );
}

export function ReceiptDialog({ tenantId, today, invoice, onClose }: { tenantId: string; today: string; invoice: OpenInvoice; onClose: () => void }) {
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(today);
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<{ amount?: string; date?: string }>({});
  const requestId = useMemo(() => crypto.randomUUID(), [amount, date, note]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = useCashAction(tenantId, async () => {
    const checked = checkReceipt(amount, date, invoice.outstanding, today);
    setErrors(checked.errors);
    if (checked.amount === null || checked.errors.date) throw new Error(CHECK_FORM);
    await recordReceipt(tenantId, invoice, date, checked.amount, note.trim(), requestId);
  }, "Receipt recorded.", onClose);
  return (
    <FormDialog title={`Record a receipt for ${invoice.invoice_number}`} submit="Record receipt" pending={save.isPending} onClose={onClose} onSubmit={() => save.mutate()}
      description={`${invoice.client_name}. ${gbp(invoice.outstanding)} is outstanding of ${gbp(invoice.gross_total)}. Record only money that has actually arrived; a part payment is fine.`}>
      <TextField id="rc-amount" label="Amount received (£)" inputMode="decimal" value={amount} onChange={setAmount} error={errors.amount} hint={`Up to ${gbp(invoice.outstanding)}.`} />
      <TextField id="rc-date" label="Date received" type="date" max={today} value={date} onChange={setDate} error={errors.date} />
      <TextField id="rc-note" label="Note (optional)" value={note} onChange={setNote} maxLength={500} hint="For example the payment reference." />
    </FormDialog>
  );
}

export function FollowUpDialog({ tenantId, today, invoice, onClose }: { tenantId: string; today: string; invoice: OpenInvoice; onClose: () => void }) {
  const [date, setDate] = useState(invoice.expected_date ?? "");
  const [note, setNote] = useState(invoice.follow_up_note);
  const [error, setError] = useState<string>();
  const save = useCashAction(tenantId, async () => {
    const bad = date !== "" && (!isDateOnly(date) || (date < today && date !== invoice.expected_date));
    setError(bad ? "Choose today or a later date, or leave it empty." : undefined);
    if (bad) throw new Error(CHECK_FORM);
    await setFollowUp(tenantId, invoice, date || null, note.trim());
  }, "Follow-up saved.", onClose);
  return (
    <FormDialog title={`Follow-up for ${invoice.invoice_number}`} submit="Save follow-up" pending={save.isPending} onClose={onClose} onSubmit={() => save.mutate()}
      description={`${invoice.client_name}, due ${formatDateGB(invoice.due_date)}. The expected date decides which week the forecast shows this money in. These notes stay in this app; nothing is sent to the client.`}>
      <TextField id="fu-date" label="Expected collection date (optional)" type="date" value={date} onChange={setDate} error={error} hint="Leave empty to use the due date." />
      <div className="space-y-1.5">
        <Label htmlFor="fu-note">Follow-up note</Label>
        <Textarea id="fu-note" value={note} maxLength={1000} rows={3} onChange={(e) => setNote(e.target.value)} />
      </div>
    </FormDialog>
  );
}

const EVENT: Record<string, string> = { recorded: "Recorded as issued", receipt: "Receipt", reversal: "Receipt reversed", follow_up: "Follow-up", cancelled: "Record cancelled" };

export function InvoiceDialog({ tenantId, today, timeZone, invoice, onReceipt, onClose }: { tenantId: string; today: string; timeZone: string; invoice: IssuedInvoice; onReceipt: () => void; onClose: () => void }) {
  const ledger = useQuery(invoiceLedgerQuery(tenantId, invoice.id));
  const [reversing, setReversing] = useState<Receipt | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const reversed = new Set((ledger.data?.receipts ?? []).map((r) => r.reverses_id).filter(Boolean));
  const live = !invoice.cancelled_at;
  return (
    <>
      <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{`Invoice ${invoice.invoice_number}`}</DialogTitle>
            <DialogDescription>{`${invoice.client_name}. Issued ${formatDateGB(invoice.issue_date)}, due ${formatDateGB(invoice.due_date)}. Recorded by hand; not connected to accounts.`}</DialogDescription>
          </DialogHeader>
          <StateBadges invoice={invoice} today={today} />
          <dl className="grid grid-cols-3 gap-3 text-sm">
            <div><dt className="text-xs text-muted-foreground">Gross total</dt><dd className="font-semibold tabular-nums">{gbp(invoice.gross_total)}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Received</dt><dd className="font-semibold tabular-nums">{gbp(invoice.received)}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Outstanding</dt><dd className="font-semibold tabular-nums">{live ? gbp(invoice.outstanding) : "—"}</dd></div>
          </dl>
          {invoice.note ? <p className="break-words text-sm text-muted-foreground">Note: {invoice.note}</p> : null}
          {invoice.cancel_reason ? <p className="break-words text-sm text-muted-foreground">Cancelled: {invoice.cancel_reason}</p> : null}
          {invoice.draft_id ? <p className="text-sm text-muted-foreground">Linked to a reviewed draft, which is locked while this record stands.</p> : null}

          <section aria-label="Receipts">
            <h3 className={HEAD}>Receipts</h3>
            {ledger.isLoading ? <p className="mt-2 text-sm text-muted-foreground">Loading…</p> : ledger.error ? <p role="alert" className="mt-2 text-sm text-destructive">{friendlyError(ledger.error)}</p> : ledger.data?.receipts.length ? (
              <ul className="mt-2 divide-y divide-border text-sm">
                {ledger.data.receipts.map((r) => (
                  <li key={r.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-2">
                    <div className="min-w-0">
                      <p className="tabular-nums text-foreground">{formatDateGB(r.received_on)} · {gbp(r.amount)}{r.reverses_id ? " (reversal)" : reversed.has(r.id) ? " (reversed)" : ""}</p>
                      {r.note ? <p className="break-words text-xs text-muted-foreground">{r.note}</p> : null}
                    </div>
                    {live && !r.reverses_id && !reversed.has(r.id) ? <Button size="sm" variant="outline" onClick={() => setReversing(r)} aria-label={`Reverse the receipt of ${gbp(r.amount)} on ${formatDateGB(r.received_on)}`}>Reverse</Button> : null}
                  </li>
                ))}
              </ul>
            ) : <p className="mt-2 text-sm text-muted-foreground">No receipts recorded.</p>}
          </section>

          <section aria-label="History">
            <h3 className={HEAD}>History</h3>
            <ul className="mt-2 space-y-1.5 text-sm">
              {(ledger.data?.events ?? []).map((e) => (
                <li key={e.id} className="break-words text-muted-foreground"><span className="text-foreground">{EVENT[e.action] ?? e.action}</span>{e.amount !== null ? ` ${gbp(e.amount)}` : ""}{e.detail ? ` · ${e.detail}` : ""} · {formatTimestamp(e.occurred_at, timeZone)}</li>
              ))}
            </ul>
          </section>

          {live ? (
            <div className="flex flex-wrap gap-2 border-t border-border pt-4">
              {invoice.outstanding > 0 ? <Button size="sm" onClick={onReceipt}>Record receipt</Button> : null}
              <Button size="sm" variant="outline" onClick={() => setCancelling(true)}>Cancel this record</Button>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
      {reversing ? <ReverseDialog tenantId={tenantId} today={today} invoice={invoice} receipt={reversing} onClose={() => setReversing(null)} /> : null}
      {cancelling ? <CancelDialog tenantId={tenantId} invoice={invoice} onClose={() => setCancelling(false)} onDone={() => { setCancelling(false); onClose(); }} /> : null}
    </>
  );
}

function ReverseDialog({ tenantId, today, invoice, receipt, onClose }: { tenantId: string; today: string; invoice: IssuedInvoice; receipt: Receipt; onClose: () => void }) {
  const [date, setDate] = useState(today);
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<{ date?: string; reason?: string }>({});
  const requestId = useMemo(() => crypto.randomUUID(), [date, reason]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = useCashAction(tenantId, async () => {
    const e: { date?: string; reason?: string } = {};
    if (!isDateOnly(date) || date < receipt.received_on || date > today) e.date = "Choose a date from the receipt date up to today.";
    if (reason.trim().length < 3) e.reason = "Say why this receipt is being reversed.";
    setErrors(e);
    if (e.date || e.reason) throw new Error(CHECK_FORM);
    await reverseReceipt(tenantId, receipt.id, invoice.version, date, reason.trim(), requestId);
  }, "Receipt reversed. The original entry is kept.", onClose);
  return (
    <FormDialog title="Reverse this receipt" submit="Reverse receipt" destructive pending={save.isPending} onClose={onClose} onSubmit={() => save.mutate()}
      description={`${gbp(receipt.amount)} received on ${formatDateGB(receipt.received_on)} against ${invoice.invoice_number}. The amount becomes outstanding again. The original receipt stays in the history with this reversal beside it.`}>
      <TextField id="rv-date" label="Date of the reversal" type="date" max={today} value={date} onChange={setDate} error={errors.date} hint={`For example the day the payment bounced. Earliest ${formatDateGB(receipt.received_on)}.`} />
      <TextField id="rv-reason" label="Reason" value={reason} onChange={setReason} error={errors.reason} maxLength={500} />
    </FormDialog>
  );
}

function CancelDialog({ tenantId, invoice, onClose, onDone }: { tenantId: string; invoice: IssuedInvoice; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string>();
  const save = useCashAction(tenantId, async () => {
    const bad = reason.trim().length < 3;
    setError(bad ? "Say why this record is being cancelled." : undefined);
    if (bad) throw new Error(CHECK_FORM);
    await cancelIssuedInvoice(tenantId, invoice, reason.trim());
  }, "Invoice record cancelled and kept in the list.", onDone);
  return (
    <FormDialog title={`Cancel the record of ${invoice.invoice_number}`} submit="Cancel record" destructive pending={save.isPending} onClose={onClose} onSubmit={() => save.mutate()}
      description="Use this when the invoice was entered by mistake or was never issued. It stays in the list as cancelled with your reason. Any receipts must be reversed first. This does not cancel or credit anything in your accounts.">
      <TextField id="cx-reason" label="Reason" value={reason} onChange={setReason} error={error} maxLength={500} />
    </FormDialog>
  );
}
