import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { StatusBadge } from "@/components/app/status-badge";
import { Button } from "@/components/ui/button";
import { removeXeroFromCash, setXeroCashExpectedDate } from "@/lib/cash-data";
import { collectionDate, XERO_CASH_STATE_LABEL, type CashForecast, type CashPosition, type XeroCashItem } from "@/lib/domain/cash-flow";
import { formatDateGB, formatTimestamp, isDateOnly } from "@/lib/domain/dates";
import { xeroFreshness, XERO_STALE_HOURS } from "@/lib/domain/xero-sync";
import { xeroProblem } from "@/lib/xero-data";
import { CHECK_FORM, FormDialog, gbp, TextField, useCashAction } from "./cash-parts";

const name = (x: XeroCashItem) => x.invoice_number || "Xero invoice with no number";

/**
 * Xero balances the owner chose to follow, kept apart from invoices recorded by hand. Figures are Xero's own as at
 * the last successful refresh. Only "In the forecast" rows are counted; every other row says why it is left out.
 */
export function XeroCashSection({ tenantId, timeZone, position: p, forecast: f }: { tenantId: string; timeZone: string; position: CashPosition; forecast: CashForecast }) {
  const [doing, setDoing] = useState<{ kind: "date" | "remove"; item: XeroCashItem } | null>(null);
  const x = p.xero ?? null;
  const items = x?.items ?? [];
  const reconciliation = <Link to="/t/$tenantId/finance" params={{ tenantId }} search={{ view: "xero" }} className="font-semibold text-primary underline underline-offset-2">Xero Reconciliation</Link>;
  if (x?.restricted) {
    return <p role="note" className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">Balances from Xero are shown only to the business's verified owner, so none are included in the forecast you see here. The rest of the forecast is unaffected.</p>;
  }
  if (!items.length) {
    return <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">No Xero balances are in the forecast. Nothing from Xero is counted unless you choose it, invoice by invoice, in {reconciliation}.</p>;
  }
  const fresh = xeroFreshness(x?.last_success_at ?? null, new Date());
  const when = (i: XeroCashItem) => {
    if (i.state !== "counted") return "Not counted";
    const c = collectionDate({ expected_date: i.expected_date, due_date: i.due_date ?? "" }, p.today);
    return c.date ? `${formatDateGB(c.date)} (${c.basis === "expected" ? "expected" : "due"})` : "Date passed: set an expected date";
  };
  return (
    <div>
      <p className="text-sm text-muted-foreground">
        {x?.status ? <>From {x.organisation || "your Xero organisation"}, as at <span className="text-foreground">{x.last_success_at ? formatTimestamp(x.last_success_at, timeZone) : "no successful refresh"}</span>. Not live: </> : "Xero is disconnected. "}
        figures change only when you refresh in {reconciliation}.
      </p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {x?.status === "reauthorise" ? <StatusBadge tone="paused">Xero needs connecting again: balances may be out of date</StatusBadge> : null}
        {x?.status === "connected" && fresh === "stale" ? <StatusBadge tone="paused">{`Xero copy older than ${XERO_STALE_HOURS} hours: refresh before relying on it`}</StatusBadge> : null}
        {x?.last_error ? <StatusBadge tone="paused">Last Xero refresh failed</StatusBadge> : null}
        {f.xeroUndated.length ? <StatusBadge tone="paused">{`${gbp(f.xeroUndatedTotal)} from Xero past its date with no new date: not in the forecast`}</StatusBadge> : null}
        {f.xeroExcluded.length ? <StatusBadge tone="paused">{`${f.xeroExcluded.length} chosen ${f.xeroExcluded.length === 1 ? "balance is" : "balances are"} no longer counted`}</StatusBadge> : null}
      </div>
      {x?.last_error ? <p role="alert" className="mt-2 text-sm text-warning-foreground">{xeroProblem(x.last_error)} The figures shown are from the earlier copy.</p> : null}
      {x?.paid_after_balance ? (
        <p role="alert" className="mt-2 rounded-lg border border-border bg-card p-3 text-sm text-foreground">
          Xero shows {gbp(x.paid_after_balance)} paid on these invoices after your bank balance date{p.opening ? ` (${formatDateGB(p.opening.balance_date)})` : ""}. Xero payments are never added to your balance here, so enter a newer bank balance to keep the forecast right.
        </p>
      ) : null}
      {f.xeroExcluded.some((i) => i.state === "paid") && !x?.paid_after_balance ? <p className="mt-2 text-sm text-muted-foreground">An invoice paid in Xero has left the forecast. Check your bank balance here includes that money.</p> : null}
      <div className="mt-3 overflow-x-auto rounded-lg border border-border bg-card">
        <table className="w-full min-w-[52rem] text-left text-sm">
          <caption className="sr-only">Xero balances chosen for the cash forecast</caption>
          <thead>
            <tr className="border-b border-border text-xs text-muted-foreground">
              <th scope="col" className="px-3 py-2 font-medium">Invoice</th><th scope="col" className="px-3 py-2 font-medium">Forecast Date</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Gross</th><th scope="col" className="px-3 py-2 text-right font-medium">Paid Or Credited</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Remaining</th><th scope="col" className="px-3 py-2 font-medium">Status</th><th scope="col" aria-label="Actions" className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {items.map((i) => (
              <tr key={i.id} className="border-b border-border align-top last:border-0">
                <th scope="row" className="px-3 py-2 font-medium"><span className="break-words">{name(i)}</span><span className="block text-xs font-normal text-muted-foreground">{i.contact_name}{i.due_date ? ` · due ${formatDateGB(i.due_date)}` : " · no due date"}</span></th>
                <td className="px-3 py-2 tabular-nums">{when(i)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{gbp(i.total)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{i.amount_paid === null ? "Not known" : gbp(i.amount_paid + (i.amount_credited ?? 0))}{i.amount_credited ? <span className="block text-xs text-muted-foreground">{gbp(i.amount_credited)} credited</span> : null}</td>
                <td className="px-3 py-2 text-right font-semibold tabular-nums">{i.state === "counted" ? gbp(i.amount_due) : <span className="font-normal text-muted-foreground">{i.state === "paid" || i.state === "nothing_due" ? gbp(0) : `${gbp(i.amount_due)} when last seen`}</span>}</td>
                <td className="px-3 py-2"><StatusBadge tone={i.state === "counted" ? "ok" : "paused"}>{XERO_CASH_STATE_LABEL[i.state]}</StatusBadge></td>
                <td className="px-3 py-2">
                  <div className="flex flex-wrap gap-1.5">
                    {i.state === "counted" ? <Button size="sm" variant="outline" onClick={() => setDoing({ kind: "date", item: i })} aria-label={`Set expected date for ${name(i)}`}>Expected Date</Button> : null}
                    <Button size="sm" variant="ghost" onClick={() => setDoing({ kind: "remove", item: i })} aria-label={`Remove ${name(i)} from the forecast`}>Remove</Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">Remaining is what Xero says is still outstanding after payments and credits. Credit notes are never turned into cash, and an invoice also recorded by hand is counted once, from your record.</p>
      {doing?.kind === "date" ? <DateDialog key={doing.item.id} tenantId={tenantId} today={p.today} item={doing.item} onClose={() => setDoing(null)} /> : null}
      {doing?.kind === "remove" ? <RemoveDialog key={doing.item.id} tenantId={tenantId} item={doing.item} onClose={() => setDoing(null)} /> : null}
    </div>
  );
}

function DateDialog({ tenantId, today, item, onClose }: { tenantId: string; today: string; item: XeroCashItem; onClose: () => void }) {
  const [date, setDate] = useState(item.expected_date ?? "");
  const [error, setError] = useState<string>();
  const save = useCashAction(tenantId, async () => {
    const bad = date !== "" && (!isDateOnly(date) || (date < today && date !== item.expected_date));
    setError(bad ? "Choose today or a later date, or leave it empty." : undefined);
    if (bad) throw new Error(CHECK_FORM);
    await setXeroCashExpectedDate(tenantId, item, date || null);
  }, "Expected date saved.", onClose);
  return (
    <FormDialog title={`Expected Date For ${name(item)}`} submit="Save Date" pending={save.isPending} onClose={onClose} onSubmit={() => save.mutate()}
      description={`${item.contact_name || "Xero invoice"}, ${item.due_date ? `due ${formatDateGB(item.due_date)}` : "no due date in Xero"}. The expected date decides which week the forecast shows this money in. It is kept in this app only; nothing is sent to Xero.`}>
      <TextField id="xc-date" label="Expected Collection Date (Optional)" type="date" value={date} onChange={setDate} error={error} hint="Leave empty to use Xero's due date." />
    </FormDialog>
  );
}

function RemoveDialog({ tenantId, item, onClose }: { tenantId: string; item: XeroCashItem; onClose: () => void }) {
  const save = useCashAction(tenantId, () => removeXeroFromCash(tenantId, item), "Removed from the forecast. Nothing was changed in Xero.", onClose);
  return (
    <FormDialog title={`Remove ${name(item)} From The Forecast`} submit="Remove From Forecast" destructive pending={save.isPending} onClose={onClose} onSubmit={() => save.mutate()}
      description="This only stops the forecast counting this Xero balance. Nothing changes in Xero, and you can add it again from Xero reconciliation.">
      <p className="text-sm text-muted-foreground">{item.state === "counted" ? `${gbp(item.amount_due)} will leave the forecast.` : "It is not being counted at the moment."}</p>
    </FormDialog>
  );
}
