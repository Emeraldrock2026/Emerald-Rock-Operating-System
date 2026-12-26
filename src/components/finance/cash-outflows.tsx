import { useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { StatusBadge } from "@/components/app/status-badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { useQuery } from "@tanstack/react-query";
import { outflowHistoryQuery, saveOutflow, setOutflowStatus, type Outflow, type OutflowChange } from "@/lib/cash-data";
import { friendlyError } from "@/lib/db-errors";
import { parseAmount } from "@/lib/domain/cash-flow";
import { formatDateGB, formatTimestamp, isDateOnly } from "@/lib/domain/dates";
import { CHECK_FORM, FormDialog, gbp, TextField, useCashAction } from "./cash-parts";

type Doing = { kind: "add" } | { kind: "change" | "pay" | "unpay" | "cancel"; outflow: Outflow };

/** Planned and paid outgoings, typed by the owner. Staff pay is not added for you; enter it here if it should count. */
export function Outflows({ tenantId, today, timeZone, outflows }: { tenantId: string; today: string; timeZone: string; outflows: Outflow[] }) {
  const [doing, setDoing] = useState<Doing | null>(null);
  const planned = outflows.filter((o) => o.status === "planned").sort((a, b) => (a.planned_date < b.planned_date ? -1 : 1));
  const done = outflows.filter((o) => o.status !== "planned");
  const row = (o: Outflow) => (
    <li key={o.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 py-3">
      <div className="min-w-0">
        <p className="break-words font-medium text-foreground">{o.description}</p>
        <p className="text-sm tabular-nums text-muted-foreground">
          {o.status === "paid" && o.paid_on ? `Paid ${formatDateGB(o.paid_on)}` : `Planned for ${formatDateGB(o.planned_date)}`}
          {o.status === "paid" && o.paid_amount !== null && o.paid_amount !== o.amount ? ` · planned ${gbp(o.amount)}` : ""}
        </p>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {o.status === "paid" ? <StatusBadge tone="ok">Paid</StatusBadge> : o.status === "cancelled" ? <StatusBadge tone="off">Cancelled</StatusBadge>
            : o.planned_date < today ? <StatusBadge tone="paused">Date passed, not marked paid</StatusBadge> : <StatusBadge tone="pending">Planned</StatusBadge>}
        </div>
        {o.cancel_reason ? <p className="mt-1 break-words text-xs text-muted-foreground">Reason: {o.cancel_reason}</p> : null}
        <div className="mt-2 flex flex-wrap gap-2">
          {o.status === "planned" ? (
            <>
              <Button size="sm" onClick={() => setDoing({ kind: "pay", outflow: o })} aria-label={`Mark ${o.description} as paid`}>Mark Paid</Button>
              <Button size="sm" variant="outline" onClick={() => setDoing({ kind: "change", outflow: o })} aria-label={`Change ${o.description}`}>Change</Button>
              <Button size="sm" variant="ghost" onClick={() => setDoing({ kind: "cancel", outflow: o })} aria-label={`Cancel ${o.description}`}>Cancel</Button>
            </>
          ) : o.status === "paid" ? <Button size="sm" variant="outline" onClick={() => setDoing({ kind: "unpay", outflow: o })} aria-label={`Withdraw the payment of ${o.description}`}>Withdraw Payment</Button> : null}
        </div>
      </div>
      <p className="text-right font-semibold tabular-nums text-foreground">{gbp(o.status === "paid" && o.paid_amount !== null ? o.paid_amount : o.amount)}</p>
      <History tenantId={tenantId} timeZone={timeZone} outflow={o} />
    </li>
  );
  return (
    <div>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <p className="min-w-0 text-sm text-muted-foreground">Money going out, by date. Nothing is added for you: enter salaries, tax, rent and other payments you want the forecast to count.</p>
        <Button size="sm" onClick={() => setDoing({ kind: "add" })}><Plus className="size-4" aria-hidden />Add Outflow</Button>
      </div>
      {planned.length ? <ul className="mt-3 divide-y divide-border rounded-lg border border-border bg-card px-4" aria-label="Planned outflows">{planned.map(row)}</ul>
        : <p className="mt-3 rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">No planned outflows entered, so the forecast shows no money going out.</p>}
      {done.length ? (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer font-semibold text-foreground">{`Paid And Cancelled (${done.length})`}</summary>
          <ul className="mt-2 divide-y divide-border rounded-lg border border-border bg-card px-4" aria-label="Paid and cancelled outflows">{done.map(row)}</ul>
        </details>
      ) : null}
      {doing?.kind === "add" || doing?.kind === "change" ? <OutflowDialog key={doing.kind === "change" ? doing.outflow.id : "new"} tenantId={tenantId} today={today} existing={doing.kind === "change" ? doing.outflow : null} onClose={() => setDoing(null)} /> : null}
      {doing?.kind === "pay" ? <PayDialog tenantId={tenantId} today={today} outflow={doing.outflow} onClose={() => setDoing(null)} /> : null}
      {doing?.kind === "unpay" || doing?.kind === "cancel" ? <ReasonDialog tenantId={tenantId} action={doing.kind} outflow={doing.outflow} onClose={() => setDoing(null)} /> : null}
    </div>
  );
}

const WHAT: Record<OutflowChange["action"], string> = { added: "Added", changed: "Changed", paid: "Marked paid", payment_withdrawn: "Payment withdrawn", cancelled: "Cancelled" };
const day = (v: unknown) => (typeof v === "string" && isDateOnly(v) ? formatDateGB(v) : "");
const figures = (v: Record<string, unknown> | null) => (v ? [v["description"], day(v["planned_date"]) && `for ${day(v["planned_date"])}`, v["amount"] != null && gbp(Number(v["amount"])),
  day(v["paid_on"]) && `paid ${day(v["paid_on"])}`, v["paid_amount"] != null && gbp(Number(v["paid_amount"]))].filter(Boolean).join(", ") : "");

/** The kept history of one outflow, read only when opened. */
function History({ tenantId, timeZone, outflow }: { tenantId: string; timeZone: string; outflow: Outflow }) {
  const [open, setOpen] = useState(false);
  const q = useQuery({ ...outflowHistoryQuery(tenantId, outflow.id), enabled: open });
  return (
    <details className="col-span-2 text-sm" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="cursor-pointer text-muted-foreground">History</summary>
      {q.isLoading ? <p className="mt-1 text-muted-foreground">Loading…</p> : q.error ? <p role="alert" className="mt-1 text-destructive">{friendlyError(q.error)}</p> : (
        <ul className="mt-1 space-y-1 text-muted-foreground" aria-label={`History of ${outflow.description}`}>
          {(q.data ?? []).map((c) => (
            <li key={c.id} className="break-words">
              <span className="text-foreground">{WHAT[c.action]}</span>{c.old_values ? ` · was ${figures(c.old_values)}` : ""}{c.new_values ? ` · ${c.old_values ? "now " : ""}${figures(c.new_values)}` : ""}{c.reason ? ` · ${c.reason}` : ""} · {formatTimestamp(c.changed_at, timeZone)}
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}

function OutflowDialog({ tenantId, today, existing, onClose }: { tenantId: string; today: string; existing: Outflow | null; onClose: () => void }) {
  const [description, setDescription] = useState(existing?.description ?? "");
  const [date, setDate] = useState(existing?.planned_date ?? "");
  const [amount, setAmount] = useState(existing ? String(existing.amount) : "");
  const [paid, setPaid] = useState(false);
  const [errors, setErrors] = useState<{ description?: string; date?: string; amount?: string }>({});
  const requestId = useMemo(() => crypto.randomUUID(), [description, date, amount, paid]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = useCashAction(tenantId, async () => {
    const e: typeof errors = {};
    const value = parseAmount(amount);
    if (!description.trim()) e.description = "Say what the payment is for.";
    if (!isDateOnly(date)) e.date = "Enter the date.";
    else if (paid && date > today) e.date = "A payment already made can't be dated in the future.";
    if (value === null) e.amount = "Enter the amount, above 0, in pounds and pence.";
    setErrors(e);
    if (Object.keys(e).length || value === null) throw new Error(CHECK_FORM);
    await saveOutflow(tenantId, { plannedDate: date, description: description.trim(), amount: value, paidOn: paid ? date : null }, existing, requestId);
  }, existing ? "Outflow changed. The earlier figures are kept in its history." : "Outflow added.", onClose);
  return (
    <FormDialog title={existing ? "Change A Planned Outflow" : "Add An Outflow"} submit={existing ? "Save Change" : "Add Outflow"} pending={save.isPending} onClose={onClose} onSubmit={() => save.mutate()}
      description="The full amount leaving the bank, including any VAT. Nothing is paid or sent from here; this only records it for the forecast.">
      <TextField id="of-desc" label="What It Is For" value={description} onChange={setDescription} error={errors.description} maxLength={200} />
      <TextField id="of-date" label={paid ? "Date Paid" : "Date it is due to leave the bank"} type="date" value={date} onChange={setDate} error={errors.date} />
      <TextField id="of-amount" label="Amount (£)" inputMode="decimal" value={amount} onChange={setAmount} error={errors.amount} />
      {existing ? null : (
        <div className="flex items-center gap-2">
          <Checkbox id="of-paid" checked={paid} onCheckedChange={(v) => setPaid(v === true)} />
          <Label htmlFor="of-paid" className="font-normal">This has already been paid on that date</Label>
        </div>
      )}
    </FormDialog>
  );
}

function PayDialog({ tenantId, today, outflow, onClose }: { tenantId: string; today: string; outflow: Outflow; onClose: () => void }) {
  const [date, setDate] = useState(today);
  const [amount, setAmount] = useState(String(outflow.amount));
  const [errors, setErrors] = useState<{ date?: string; amount?: string }>({});
  const save = useCashAction(tenantId, async () => {
    const e: typeof errors = {};
    const value = parseAmount(amount);
    if (!isDateOnly(date) || date > today) e.date = "Choose the date it was paid, today or earlier.";
    if (value === null) e.amount = "Enter the amount paid, above 0, in pounds and pence.";
    setErrors(e);
    if (Object.keys(e).length || value === null) throw new Error(CHECK_FORM);
    await setOutflowStatus(tenantId, outflow, "pay", date, value, "");
  }, "Marked as paid.", onClose);
  return (
    <FormDialog title={`Mark as paid: ${outflow.description}`} submit="Mark Paid" pending={save.isPending} onClose={onClose} onSubmit={() => save.mutate()}
      description={`Planned for ${formatDateGB(outflow.planned_date)} at ${gbp(outflow.amount)}. Record what actually left the bank; the planned amount is kept beside it. No payment is made from here.`}>
      <TextField id="pay-date" label="Date Paid" type="date" max={today} value={date} onChange={setDate} error={errors.date} />
      <TextField id="pay-amount" label="Amount Paid (£)" inputMode="decimal" value={amount} onChange={setAmount} error={errors.amount} />
    </FormDialog>
  );
}

function ReasonDialog({ tenantId, action, outflow, onClose }: { tenantId: string; action: "unpay" | "cancel"; outflow: Outflow; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string>();
  const save = useCashAction(tenantId, async () => {
    const bad = reason.trim().length < 3;
    setError(bad ? "Say why, in a few words." : undefined);
    if (bad) throw new Error(CHECK_FORM);
    await setOutflowStatus(tenantId, outflow, action, null, null, reason.trim());
  }, action === "unpay" ? "Payment withdrawn; it is planned again." : "Outflow cancelled and kept in the list.", onClose);
  return (
    <FormDialog title={action === "unpay" ? `Withdraw the payment: ${outflow.description}` : `Cancel: ${outflow.description}`} submit={action === "unpay" ? "Withdraw Payment" : "Cancel Outflow"} destructive
      pending={save.isPending} onClose={onClose} onSubmit={() => save.mutate()}
      description={action === "unpay" ? "Use this if it was marked paid by mistake. It goes back to planned and the change is kept in its history." : "It stops counting in the forecast and stays in the list as cancelled with your reason."}>
      <TextField id="of-reason" label="Reason" value={reason} onChange={setReason} error={error} maxLength={500} />
    </FormDialog>
  );
}
