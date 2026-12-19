import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { RefreshCw } from "lucide-react";
import { StatusBadge } from "@/components/app/status-badge";
import { Button } from "@/components/ui/button";
import { cashPositionQuery, issuedInvoicesQuery, selectXeroForCash } from "@/lib/cash-data";
import { friendlyError } from "@/lib/db-errors";
import { formatDateGB, formatTimestamp, todayIn } from "@/lib/domain/dates";
import { CASH_CHOICE_LABEL, cashChoice, cashChoiceBlocked, reconcileXero, XERO_PAID_WINDOW_DAYS, XERO_STALE_HOURS, xeroFreshness, type Match } from "@/lib/domain/xero-sync";
import { useTenant } from "@/lib/use-tenant";
import { refreshXero } from "@/lib/xero.functions";
import { xeroConnectionQuery, xeroCopyQuery, xeroKey, xeroProblem } from "@/lib/xero-data";
import { FormDialog, gbp, HEAD, useCashAction } from "./cash-parts";

const MATCH: Record<Match, { label: string; tone: "ok" | "paused" | "pending" }> = {
  agrees: { label: "Agrees with your record", tone: "ok" },
  differs: { label: "Differs from your record", tone: "paused" },
  not_recorded: { label: "Not recorded here", tone: "pending" },
};

/**
 * Xero's sales invoices and payments as at the last refresh, beside the invoices recorded by hand. Nothing here
 * changes a record or is sent to Xero. An invoice reaches the cash forecast only when the owner ticks it and confirms.
 */
export function XeroReconciliation() {
  const { tenantId, ctx } = useTenant();
  const timeZone = ctx.tenant?.timezone ?? "Europe/London";
  const today = todayIn(timeZone);
  const queryClient = useQueryClient();
  const run = useServerFn(refreshXero);
  const connection = useQuery(xeroConnectionQuery(tenantId));
  const c = connection.data;
  const copy = useQuery({ ...xeroCopyQuery(tenantId, c?.currentRunId ?? ""), enabled: !!c?.currentRunId });
  const manual = useQuery(issuedInvoicesQuery(tenantId));
  const position = useQuery(cashPositionQuery(tenantId));
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const chosen = useMemo(() => new Set((position.data?.xero?.items ?? []).map((i) => i.xero_invoice_id)), [position.data]);
  const refresh = useMutation({
    mutationFn: () => run({ data: { tenantId } }),
    onSuccess: (r) => { if (r.ok) toast.success(`Refreshed from Xero: ${r.invoices} invoices and ${r.payments} payments read.`); else toast.error(`${xeroProblem(r.code)} The earlier copy is unchanged.`); },
    onError: () => toast.error(`${xeroProblem(null)} The earlier copy is unchanged.`),
    onSettled: () => queryClient.invalidateQueries({ queryKey: xeroKey(tenantId) }),
  });

  if (connection.isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (connection.error) return <p role="alert" className="text-sm text-destructive">{friendlyError(connection.error)}</p>;
  const settings = <Link to="/t/$tenantId/settings/xero" params={{ tenantId }} className="font-semibold text-primary underline underline-offset-2">Settings &gt; Xero</Link>;
  if (!c || c.status === "pending") {
    return <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">{c ? "A Xero sign-in is waiting for an organisation to be chosen in " : "This business isn't connected to Xero. An Owner/Admin can connect it, read-only, in "}{settings}.</p>;
  }
  const fresh = xeroFreshness(c.lastSuccessAt, new Date());
  const r = copy.data && manual.data ? reconcileXero(copy.data.invoices, manual.data.map((m) => ({ invoice_number: m.invoice_number, gross_total: m.gross_total, outstanding: m.outstanding, cancelled: !!m.cancelled_at })), today) : null;
  const blocked = !position.data ? "Loading the forecast…" : cashChoiceBlocked(c.status, c.lastSuccessAt, new Date());
  const eligible = new Set((r?.rows ?? []).filter((row) => cashChoice(row, chosen) === "eligible").map((row) => row.xero.xero_invoice_id));
  const picked = (r?.rows ?? []).filter((row) => ticked.has(row.xero.xero_invoice_id) && eligible.has(row.xero.xero_invoice_id));
  const pickedTotal = Math.round(picked.reduce((a, row) => a + row.xero.amount_due, 0) * 100) / 100;
  const tick = (id: string, on: boolean) => setTicked((old) => { const next = new Set(old); if (on) next.add(id); else next.delete(id); return next; });
  const paymentsFor = (id: string) => (copy.data?.payments ?? []).filter((p) => p.xero_invoice_id === id);

  return (
    <div>
      <div className="rounded-lg border border-border bg-card p-4">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
          <div className="min-w-0">
            <p className={HEAD}>Xero organisation</p>
            <p className="mt-1 break-words font-display text-lg font-bold text-foreground">{c.organisation || "Unnamed organisation"}</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {c.status === "reauthorise" ? <StatusBadge tone="paused">Needs connecting again</StatusBadge> : null}
              {fresh === "never" ? <StatusBadge tone="pending">Never refreshed</StatusBadge> : fresh === "stale" ? <StatusBadge tone="paused">{`Older than ${XERO_STALE_HOURS} hours`}</StatusBadge> : <StatusBadge tone="ok">Refreshed recently</StatusBadge>}
            </div>
          </div>
          <Button size="sm" disabled={refresh.isPending || c.status !== "connected"} onClick={() => refresh.mutate()}><RefreshCw className="size-4" aria-hidden />{refresh.isPending ? "Reading Xero…" : "Refresh from Xero"}</Button>
        </div>
        <p className="mt-3 text-sm text-muted-foreground">Last successful refresh: <span className="text-foreground">{c.lastSuccessAt ? formatTimestamp(c.lastSuccessAt, timeZone) : "never"}</span>. Figures below are as at that time, not live.</p>
        {c.lastError ? <p role="alert" className="mt-2 text-sm text-warning-foreground">Last refresh failed{c.lastErrorAt ? ` (${formatTimestamp(c.lastErrorAt, timeZone)})` : ""}: {xeroProblem(c.lastError)} The copy shown is the earlier one.</p> : null}
        {c.status === "reauthorise" ? <p className="mt-2 text-sm text-muted-foreground">Disconnect and connect again in {settings}.</p> : null}
      </div>

      {!c.currentRunId ? <p className="mt-4 rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">Nothing has been read from Xero yet. Choose Refresh from Xero.</p>
        : copy.isLoading || manual.isLoading ? <p className="mt-4 text-sm text-muted-foreground">Loading…</p>
        : copy.error || manual.error || !r || !copy.data ? <p role="alert" className="mt-4 text-sm text-destructive">{friendlyError(copy.error ?? manual.error)}</p> : (
          <>
            <dl className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {[["Outstanding in Xero", gbp(r.xeroOutstanding)], ["Overdue in Xero", gbp(r.xeroOverdue)], ["Agree with your records", String(r.agree)], ["Differ or not recorded", String(r.differ + r.notRecorded)]].map(([label, value]) => (
                <div key={label} className="min-w-0 rounded-lg border border-border bg-card p-4"><dt className={HEAD}>{label}</dt><dd className="mt-2 break-words font-display text-2xl font-bold tabular-nums text-foreground">{value}</dd></div>
              ))}
            </dl>
            <p className="mt-3 text-sm text-muted-foreground">These Xero figures are not counted in Cash flow and payments unless you tick an invoice below and add it. Only its outstanding balance is forecast; Xero payments are never added to your bank balance.</p>
            <div className="mt-3 grid grid-cols-1 items-center gap-2 rounded-lg border border-border bg-card p-3 sm:grid-cols-[minmax(0,1fr)_auto]">
              <p className="min-w-0 text-sm text-muted-foreground" role="status">{blocked ?? (picked.length ? `${picked.length} ticked, ${gbp(pickedTotal)} outstanding in Xero.` : eligible.size ? `${eligible.size} ${eligible.size === 1 ? "invoice" : "invoices"} can be added. Tick the ones to follow in the cash forecast.` : "No invoice in this copy can be added to the forecast.")}</p>
              <Button size="sm" disabled={!!blocked || !picked.length} onClick={() => setConfirming(true)}>Add ticked to cash forecast</Button>
            </div>

            <h2 className="mt-6 font-display text-lg font-bold text-foreground">Sales invoices in Xero</h2>
            {r.rows.length ? (
              <div className="mt-3 overflow-x-auto rounded-lg border border-border bg-card">
                <table className="w-full min-w-[52rem] text-left text-sm">
                  <thead>
                    <tr className="border-b border-border text-xs text-muted-foreground">
                      <th scope="col" className="px-3 py-2 font-medium"><span className="sr-only">Add to forecast</span></th><th scope="col" className="px-3 py-2 font-medium">Invoice</th><th scope="col" className="px-3 py-2 font-medium">Contact</th><th scope="col" className="px-3 py-2 font-medium">Due</th>
                      <th scope="col" className="px-3 py-2 text-right font-medium">Total</th><th scope="col" className="px-3 py-2 text-right font-medium">Paid</th><th scope="col" className="px-3 py-2 text-right font-medium">Credited</th>
                      <th scope="col" className="px-3 py-2 text-right font-medium">Outstanding</th><th scope="col" className="px-3 py-2 font-medium">Against your records</th><th scope="col" className="px-3 py-2 font-medium">Cash forecast</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.rows.map((row) => {
                      const { xero: x, match, manual: m, differences } = row;
                      const pays = paymentsFor(x.xero_invoice_id);
                      const choice = cashChoice(row, chosen);
                      return (
                        <tr key={x.xero_invoice_id} className="border-b border-border align-top last:border-0">
                          <td className="px-3 py-2">{choice === "eligible" ? <input type="checkbox" className="size-4 accent-primary" disabled={!!blocked} checked={ticked.has(x.xero_invoice_id)} onChange={(e) => tick(x.xero_invoice_id, e.target.checked)} aria-label={`Add ${x.invoice_number || "invoice with no number"} to the cash forecast`} /> : null}</td>
                          <th scope="row" className="px-3 py-2 font-medium">{x.invoice_number || "No number"}<span className="block text-xs font-normal text-muted-foreground">{x.status === "PAID" ? "Paid in Xero" : x.due_date && x.due_date < today ? "Overdue in Xero" : "Awaiting payment"}</span></th>
                          <td className="px-3 py-2">{x.contact_name}</td>
                          <td className="px-3 py-2 tabular-nums">{x.due_date ? formatDateGB(x.due_date) : "No due date"}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{gbp(x.total)}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{gbp(x.amount_paid)}{pays.length ? <span className="block text-xs text-muted-foreground">{pays.map((p) => `${gbp(p.amount)}${p.payment_date ? ` ${formatDateGB(p.payment_date).slice(0, 5)}` : ""}`).join(", ")}</span> : null}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{x.amount_credited ? gbp(x.amount_credited) : "—"}</td>
                          <td className="px-3 py-2 text-right font-semibold tabular-nums">{gbp(x.amount_due)}</td>
                          <td className="px-3 py-2"><StatusBadge tone={MATCH[match].tone}>{MATCH[match].label}</StatusBadge>
                            {m && differences.length ? <span className="mt-1 block text-xs text-muted-foreground">{[differences.includes("total") ? `total here ${gbp(m.gross_total)}` : "", differences.includes("outstanding") ? `outstanding here ${gbp(m.outstanding)}` : ""].filter(Boolean).join("; ")}</span> : null}</td>
                          <td className="px-3 py-2 text-xs text-muted-foreground">{choice === "in_forecast" ? <StatusBadge tone="ok">{CASH_CHOICE_LABEL[choice]}</StatusBadge> : CASH_CHOICE_LABEL[choice]}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : <p className="mt-3 rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">Xero returned no authorised or paid GBP sales invoices.</p>}

            {r.onlyHere.length ? (
              <>
                <h2 className="mt-6 font-display text-lg font-bold text-foreground">Recorded here but not in this copy</h2>
                <ul className="mt-3 divide-y divide-border rounded-lg border border-border bg-card px-4 text-sm">
                  {r.onlyHere.map((m) => <li key={m.invoice_number} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 py-2"><span className="min-w-0 break-words">{m.invoice_number}</span><span className="tabular-nums">{gbp(m.outstanding)} outstanding of {gbp(m.gross_total)}</span></li>)}
                </ul>
              </>
            ) : null}

            <details className="mt-4 text-sm text-muted-foreground">
              <summary className="cursor-pointer font-semibold text-foreground">What this copy includes and leaves out</summary>
              <ul className="mt-2 list-disc space-y-1.5 pl-5">
                <li>Sales invoices only, in GBP, that Xero marks as authorised or paid. Drafts, voided and deleted invoices, bills and credit notes on their own are left out.</li>
                <li>{copy.data.skippedOtherCurrency ? `${copy.data.skippedOtherCurrency} invoice${copy.data.skippedOtherCurrency === 1 ? "" : "s"} in other currencies ${copy.data.skippedOtherCurrency === 1 ? "was" : "were"} left out rather than converted.` : "No invoices in other currencies were found; any would be left out rather than converted."}</li>
                <li>Paid, credited and outstanding amounts are Xero's own figures. Credit notes, prepayments and overpayments applied in Xero show as credited, not as payments.</li>
                <li>All unpaid invoices are read. Paid invoices and payments are read if changed in the last {XERO_PAID_WINDOW_DAYS} days{copy.data.paidSince ? ` (since ${formatDateGB(copy.data.paidSince)})` : ""}.</li>
                <li>Matching to your own records is by invoice number. A difference is shown, never applied: nothing here changes your recorded invoices or receipts, and nothing is sent to Xero.</li>
                <li>An invoice you add to the cash forecast is followed by Xero's own invoice identity, so it stays the same invoice if it is renumbered. Only an authorised invoice with money outstanding, not already recorded by hand, can be added, and only from a copy less than {XERO_STALE_HOURS} hours old.</li>
                <li>A refresh replaces the whole copy only when every page was read; if it fails, the earlier copy stays.</li>
              </ul>
            </details>
            {confirming && c.currentRunId ? <AddDialog tenantId={tenantId} runId={c.currentRunId} ids={picked.map((p) => p.xero.xero_invoice_id)} total={pickedTotal} onDone={() => { setTicked(new Set()); setConfirming(false); }} onClose={() => setConfirming(false)} /> : null}
          </>
        )}
    </div>
  );
}

function AddDialog({ tenantId, runId, ids, total, onDone, onClose }: { tenantId: string; runId: string; ids: string[]; total: number; onDone: () => void; onClose: () => void }) {
  const requestId = useMemo(() => crypto.randomUUID(), []);
  const save = useCashAction(tenantId, () => selectXeroForCash(tenantId, runId, ids, requestId), "Added to the cash forecast.", onDone);
  return (
    <FormDialog title="Add to the cash forecast" submit={`Add ${ids.length} ${ids.length === 1 ? "balance" : "balances"}`} pending={save.isPending} onClose={onClose} onSubmit={() => save.mutate()}
      description="The forecast will count what Xero says is still outstanding on these invoices, in the week of the due date unless you set an expected date. After each successful refresh it follows Xero's figure; a paid, voided or missing invoice stops being counted and is flagged.">
      <p className="text-sm text-foreground">{ids.length} {ids.length === 1 ? "invoice" : "invoices"}, {gbp(total)} outstanding in Xero.</p>
      <p className="text-sm text-muted-foreground">Payments already recorded in Xero are not added to your bank balance. Nothing is recorded as an issued invoice or a receipt here, and nothing changes in Xero.</p>
    </FormDialog>
  );
}
