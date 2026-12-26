import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { StatusBadge } from "@/components/app/status-badge";
import { Button } from "@/components/ui/button";
import { balanceHistoryQuery, cashPositionQuery, issuedInvoicesQuery, outflowsQuery, setOpeningBalance, setReserve } from "@/lib/cash-data";
import { friendlyError } from "@/lib/db-errors";
import { buildCashForecast, parseAmount, WEEKS, type CashForecast, type CashPosition } from "@/lib/domain/cash-flow";
import { formatDateGB, formatTimestamp, isDateOnly } from "@/lib/domain/dates";
import { useTenant } from "@/lib/use-tenant";
import { FollowUpDialog, FollowUpList, InvoiceDialog, IssuedList, ReceiptDialog, RecordInvoiceDialog } from "./cash-invoices";
import { Outflows } from "./cash-outflows";
import { XeroCashSection } from "./cash-xero";
import { CHECK_FORM, FormDialog, gbp, HEAD, TextField, useCashAction } from "./cash-parts";

type Open = { kind: "record" | "balance" | "reserve" } | { kind: "receipt" | "follow" | "invoice"; id: string };
const short = (d: string) => formatDateGB(d).slice(0, 5);
const axis = { fontSize: 11, fill: "var(--muted-foreground)" };
const tip = { background: "var(--popover)", border: "1px solid var(--border)", color: "var(--popover-foreground)", fontSize: 12 };

function Kpi({ label, value, note, muted }: { label: string; value: string; note: string; muted?: boolean }) {
  return (
    <div className="min-w-0 rounded-lg border border-border bg-card p-4">
      <dt className={HEAD}>{label}</dt>
      <dd className={`mt-2 break-words font-display text-2xl font-bold tabular-nums ${muted ? "text-muted-foreground" : "text-foreground"}`}>{value}</dd>
      <p className="mt-1 text-xs text-muted-foreground">{note}</p>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="mt-8">
      <h2 className="font-display text-lg font-bold text-foreground">{title}</h2>
      <div className="mt-3">{children}</div>
    </section>
  );
}

function ForecastChart({ f }: { f: CashForecast }) {
  const data = f.weeks.map((w) => ({ week: short(w.start), "Expected in": w.inflow, "Planned out": w.outflow, ...(w.closing === null ? {} : { "Closing balance": w.closing }) }));
  const any = f.weeks.some((w) => w.inflow > 0 || w.outflow > 0) || f.balanceToday !== null;
  if (!any) return <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">Nothing to chart yet. Enter an opening balance, record an issued invoice or add an outflow.</p>;
  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <div role="img" aria-label={`Chart of the next ${WEEKS} weeks: money expected in, money planned out${f.balanceToday === null ? "" : " and the closing balance"} for each week. The same figures are in the table below.`} style={{ height: 280 }}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid stroke="var(--border)" vertical={false} />
            <XAxis dataKey="week" tick={axis} tickLine={false} axisLine={false} interval="preserveStartEnd" />
            <YAxis tick={axis} tickLine={false} axisLine={false} width={56} tickFormatter={(v: number) => (Math.abs(v) >= 1000 ? `£${Math.round(v / 100) / 10}k` : `£${v}`)} />
            <Tooltip contentStyle={tip} formatter={(v) => gbp(Number(v))} labelFormatter={(l) => `Week from ${String(l)}`} />
            <Legend wrapperStyle={{ fontSize: 12 }} />
            <Bar dataKey="Expected in" fill="var(--primary)" radius={[2, 2, 0, 0]} isAnimationActive={false} />
            <Bar dataKey="Planned out" fill="var(--muted-foreground)" radius={[2, 2, 0, 0]} isAnimationActive={false} />
            {f.balanceToday === null ? null : <Line type="monotone" dataKey="Closing balance" stroke="var(--foreground)" strokeWidth={2} dot={{ r: 2 }} isAnimationActive={false} />}
            {f.balanceToday !== null && f.reserve !== null ? <ReferenceLine y={f.reserve} stroke="var(--destructive)" strokeDasharray="4 4" label={{ value: "Reserve", position: "insideTopRight", fontSize: 11, fill: "var(--muted-foreground)" }} /> : null}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

function WeekTable({ f }: { f: CashForecast }) {
  const bal = (n: number | null) => (n === null ? "No balance" : gbp(n));
  return (
    <div className="mt-3 overflow-x-auto rounded-lg border border-border bg-card">
      <table className="w-full min-w-[40rem] text-left text-sm">
        <caption className="sr-only">{`Cash forecast for ${WEEKS} weeks from ${formatDateGB(f.today)}`}</caption>
        <thead>
          <tr className="border-b border-border text-xs text-muted-foreground">
            <th scope="col" className="px-3 py-2 font-medium">Week</th><th scope="col" className="px-3 py-2 text-right font-medium">Opening</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">Expected In</th><th scope="col" className="px-3 py-2 text-right font-medium">Planned Out</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">Closing</th><th scope="col" className="px-3 py-2 font-medium">Notes</th>
          </tr>
        </thead>
        <tbody>
          {f.weeks.map((w, k) => (
            <tr key={w.start} className="border-b border-border last:border-0">
              <th scope="row" className="whitespace-nowrap px-3 py-2 font-medium tabular-nums">{k === 0 ? `Today To ${short(w.end)}` : `${short(w.start)} To ${short(w.end)}`}</th>
              <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">{bal(w.opening)}</td>
              <td className="px-3 py-2 text-right tabular-nums">{w.inflow ? gbp(w.inflow) : "—"}</td>
              <td className="px-3 py-2 text-right tabular-nums">{w.outflow ? gbp(w.outflow) : "—"}</td>
              <td className={`px-3 py-2 text-right font-semibold tabular-nums ${w.closing === null ? "text-muted-foreground" : ""}`}>{bal(w.closing)}</td>
              <td className="px-3 py-2 text-xs text-muted-foreground">
                {[w.belowReserve ? "Below reserve" : "", f.lowest && !f.lowest.today && f.lowest.week === w.start ? "Lowest balance" : "", k === 0 && f.lateOutflowTotal > 0 ? `Includes ${gbp(f.lateOutflowTotal)} past its date` : "",
                  w.invoices.length ? w.invoices.map((i) => i.invoice_number).join(", ") : "", w.xero.length ? `Xero: ${w.xero.map((i) => i.invoice_number || "no number").join(", ")}` : ""].filter(Boolean).join(" · ")}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Cash flow and payment tracking for Owner/Admins. Every figure comes from what was typed here: issued invoices,
 * receipts, a dated opening balance and dated outflows. The database adds them up and refuses everyone else;
 * the weekly forecast is worked out by buildCashForecast.
 */
export function Cash() {
  const { tenantId, ctx } = useTenant();
  const timeZone = ctx.tenant?.timezone ?? "Europe/London";
  const position = useQuery(cashPositionQuery(tenantId));
  const invoices = useQuery(issuedInvoicesQuery(tenantId));
  const outflows = useQuery(outflowsQuery(tenantId));
  const [open, setOpen] = useState<Open | null>(null);
  if (position.isLoading || invoices.isLoading || outflows.isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>;
  const error = position.error ?? invoices.error ?? outflows.error;
  if (error || !position.data || !invoices.data || !outflows.data) return <p role="alert" className="text-sm text-destructive">{friendlyError(error)}</p>;
  const p = position.data;
  const f = buildCashForecast(p);
  const today = p.today;
  const close = () => setOpen(null);
  const openInvoice = open && "id" in open ? p.open_invoices.find((i) => i.id === open.id) : undefined;
  const anyInvoice = open && "id" in open ? invoices.data.find((i) => i.id === open.id) : undefined;

  return (
    <div>
      <p className="rounded-lg border border-border bg-card p-4 text-sm text-muted-foreground">
        Everything here is entered by hand, except Xero balances you chose one by one, which are listed separately below. It is not connected to your bank, nothing is sent to clients or to Xero, and no payment is made from this page.
        Drafts, planned work and staff pay are not counted unless you record them here.
      </p>

      <dl className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Balance Today" value={f.balanceToday === null ? "Not entered" : gbp(f.balanceToday)} muted={f.balanceToday === null}
          note={p.opening ? `${gbp(p.opening.amount)} at close of ${formatDateGB(p.opening.balance_date)}, plus ${gbp(f.receivedSince)} received, less ${gbp(f.paidSince)} paid since` : "Enter an opening balance to see balances"} />
        <Kpi label="Owed To You" value={gbp(f.owed + f.xeroOwed)} note={`${p.open_invoices.length} ${p.open_invoices.length === 1 ? "invoice" : "invoices"} recorded here${f.partPaidCount ? `, ${f.partPaidCount} partially paid` : ""}${f.xeroCounted.length ? ` (${gbp(f.owed)}) · ${gbp(f.xeroOwed)} on ${f.xeroCounted.length} followed from Xero` : ""}`} />
        <Kpi label="Overdue" value={gbp(f.overdue)} muted={f.overdue === 0} note={f.overdueCount ? `${f.overdueCount} past the due date` : "Nothing past its due date"} />
        <Kpi label={`Lowest In ${WEEKS} Weeks`} value={f.lowest ? gbp(f.lowest.closing) : "No balance"} muted={!f.lowest}
          note={f.lowest ? `${f.lowest.today ? "Today's balance" : `Week from ${formatDateGB(f.lowest.week)}`}${f.reserve === null ? "" : f.firstBelowReserve ? ` · below the ${gbp(f.reserve)} reserve from ${formatDateGB(f.firstBelowReserve)}` : ` · stays above the ${gbp(f.reserve)} reserve`}` : "Needs an opening balance"} />
      </dl>

      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" variant={p.opening ? "outline" : "default"} onClick={() => setOpen({ kind: "balance" })}>{p.opening ? "Correct Opening Balance" : "Enter Opening Balance"}</Button>
        <Button size="sm" variant="outline" onClick={() => setOpen({ kind: "reserve" })}>{f.reserve === null ? "Set A Cash Reserve" : "Change Cash Reserve"}</Button>
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {f.balanceToday === null ? <StatusBadge tone="paused">Balances withheld: no opening balance</StatusBadge> : null}
        {f.undated.length ? <StatusBadge tone="paused">{`${gbp(f.undatedTotal)} overdue with no new date: not in the forecast`}</StatusBadge> : null}
        {f.xeroUndated.length ? <StatusBadge tone="paused">{`${gbp(f.xeroUndatedTotal)} from Xero past its date: not in the forecast`}</StatusBadge> : null}
        {f.xeroExcluded.length ? <StatusBadge tone="paused">{`${f.xeroExcluded.length} Xero ${f.xeroExcluded.length === 1 ? "balance" : "balances"} no longer counted`}</StatusBadge> : null}
        {f.lateOutflowTotal > 0 ? <StatusBadge tone="paused">{`${gbp(f.lateOutflowTotal)} of outflows past their date, counted this week`}</StatusBadge> : null}
        {f.firstBelowReserve ? <StatusBadge tone="paused">{`Below reserve from ${formatDateGB(f.firstBelowReserve)}`}</StatusBadge> : null}
        {!outflows.data.some((o) => o.status === "planned") ? <StatusBadge tone="pending">No planned outflows entered</StatusBadge> : null}
        {f.laterIn > 0 || f.laterOut > 0 ? <StatusBadge tone="pending">{`After ${formatDateGB(f.horizonEnd)}: ${gbp(f.laterIn)} in, ${gbp(f.laterOut)} out`}</StatusBadge> : null}
      </div>

      <Section title={`Cash forecast, ${WEEKS} weeks from ${formatDateGB(today)}`}>
        <ForecastChart f={f} />
        <WeekTable f={f} />
        <details className="mt-3 text-sm text-muted-foreground">
          <summary className="cursor-pointer font-semibold text-foreground">How This Is Worked Out</summary>
          <ul className="mt-2 list-disc space-y-1.5 pl-5">
            <li>The opening balance is the bank balance you typed for the close of its date. Receipts and payments dated on or before that date are taken to be inside it; those dated after it are added once.</li>
            <li>Money in is what is still outstanding on invoices you recorded as issued, in the week of the expected date you set, otherwise the due date. Amounts are gross, in pounds.</li>
            <li>Xero balances you chose are added the same way, using what Xero said was outstanding at the last successful refresh. One that is paid, missing, disconnected or also recorded by hand stops being counted and is flagged. Payments recorded in Xero are never added to your bank balance.</li>
            <li>An invoice whose date has passed with no new expected date is shown as overdue and left out, rather than assumed collected.</li>
            <li>Money out is the planned outflows you entered. One past its date and not marked paid is counted in the current week.</li>
            <li>Not counted: invoice drafts, planned or unbilled work, staff pay and tax unless entered as outflows, and anything not typed here.</li>
            <li>Weeks run Monday to Sunday; the first starts today. With no opening balance, only the flows are shown.</li>
          </ul>
        </details>
      </Section>

      <Section title="Payment Follow-up">
        <FollowUpList invoices={p.open_invoices} today={today} onReceipt={(id) => setOpen({ kind: "receipt", id })} onFollowUp={(id) => setOpen({ kind: "follow", id })} onOpen={(id) => setOpen({ kind: "invoice", id })} />
      </Section>

      <Section title="Xero Balances In The Forecast">
        <XeroCashSection tenantId={tenantId} timeZone={timeZone} position={p} forecast={f} />
      </Section>

      <Section title="Issued Invoices">
        <IssuedList invoices={invoices.data} today={today} onOpen={(id) => setOpen({ kind: "invoice", id })} onRecord={() => setOpen({ kind: "record" })} />
      </Section>

      <Section title="Cash Outflows">
        <Outflows tenantId={tenantId} today={today} timeZone={timeZone} outflows={outflows.data} />
      </Section>

      {open?.kind === "record" ? <RecordInvoiceDialog tenantId={tenantId} today={today} invoices={invoices.data} onClose={close} /> : null}
      {open?.kind === "receipt" && openInvoice ? <ReceiptDialog key={openInvoice.id} tenantId={tenantId} today={today} invoice={openInvoice} onClose={close} /> : null}
      {open?.kind === "follow" && openInvoice ? <FollowUpDialog key={openInvoice.id} tenantId={tenantId} today={today} invoice={openInvoice} onClose={close} /> : null}
      {open?.kind === "invoice" && anyInvoice ? <InvoiceDialog key={anyInvoice.id} tenantId={tenantId} today={today} timeZone={timeZone} invoice={anyInvoice} onReceipt={() => setOpen({ kind: "receipt", id: anyInvoice.id })} onClose={close} /> : null}
      {open?.kind === "balance" ? <BalanceDialog tenantId={tenantId} timeZone={timeZone} position={p} onClose={close} /> : null}
      {open?.kind === "reserve" ? <ReserveDialog tenantId={tenantId} position={p} onClose={close} /> : null}
    </div>
  );
}

function BalanceDialog({ tenantId, timeZone, position, onClose }: { tenantId: string; timeZone: string; position: CashPosition; onClose: () => void }) {
  const history = useQuery(balanceHistoryQuery(tenantId));
  const [date, setDate] = useState(position.today);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<{ date?: string; amount?: string }>({});
  const requestId = useMemo(() => crypto.randomUUID(), [date, amount, note]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = useCashAction(tenantId, async () => {
    const e: typeof errors = {};
    const value = parseAmount(amount, { negative: true, zero: true });
    if (!isDateOnly(date) || date > position.today) e.date = "Choose today or an earlier date.";
    if (value === null) e.amount = "Enter the balance in pounds and pence. Use a minus sign if overdrawn.";
    setErrors(e);
    if (Object.keys(e).length || value === null) throw new Error(CHECK_FORM);
    await setOpeningBalance(tenantId, date, value, note.trim(), requestId);
  }, "Opening balance saved. Earlier entries are kept.", onClose);
  return (
    <FormDialog title={position.opening ? "Correct The Opening Balance" : "Enter The Opening Balance"} submit="Save Balance" pending={save.isPending} onClose={onClose} onSubmit={() => save.mutate()}
      description="Type the bank balance from your statement as it stood at the close of the date you choose. Receipts and payments recorded here after that date are added to it once; earlier ones are taken to be inside it. The latest entry is the one used.">
      <TextField id="ob-date" label="Balance As At The Close Of" type="date" max={position.today} value={date} onChange={setDate} error={errors.date} />
      <TextField id="ob-amount" label="Bank Balance (£)" inputMode="decimal" value={amount} onChange={setAmount} error={errors.amount} />
      <TextField id="ob-note" label="Note (Optional)" value={note} onChange={setNote} maxLength={500} hint="For example which account or statement." />
      {history.data?.length ? (
        <details className="text-sm">
          <summary className="cursor-pointer font-semibold text-foreground">{`Earlier Entries (${history.data.length})`}</summary>
          <ul className="mt-2 space-y-1.5 text-muted-foreground">
            {history.data.map((b, k) => <li key={b.id} className="break-words">{gbp(b.amount)} at {formatDateGB(b.balance_date)} · entered {formatTimestamp(b.recorded_at, timeZone)}{k === 0 ? " · in use" : ""}{b.note ? ` · ${b.note}` : ""}</li>)}
          </ul>
        </details>
      ) : null}
    </FormDialog>
  );
}

function ReserveDialog({ tenantId, position, onClose }: { tenantId: string; position: CashPosition; onClose: () => void }) {
  const [amount, setAmount] = useState(position.reserve === null ? "" : String(position.reserve));
  const [error, setError] = useState<string>();
  const save = useCashAction(tenantId, async () => {
    const value = amount.trim() === "" ? null : parseAmount(amount, { zero: true });
    const bad = amount.trim() !== "" && value === null;
    setError(bad ? "Enter 0 or more in pounds and pence, or leave it empty for no reserve." : undefined);
    if (bad) throw new Error(CHECK_FORM);
    await setReserve(tenantId, value, position.reserve_version);
  }, "Cash reserve saved.", onClose);
  return (
    <FormDialog title="Cash Reserve" submit="Save Reserve" pending={save.isPending} onClose={onClose} onSubmit={() => save.mutate()}
      description="Optional. The lowest bank balance you want to keep. Weeks where the forecast closes below it are flagged. Leave it empty for no reserve.">
      <TextField id="rs-amount" label="Minimum Balance To Keep (£)" inputMode="decimal" value={amount} onChange={setAmount} error={error} />
    </FormDialog>
  );
}
