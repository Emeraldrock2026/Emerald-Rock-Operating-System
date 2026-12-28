import { useMemo, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { RefreshCw } from "lucide-react";
import { StatusBadge } from "@/components/app/status-badge";
import { Button } from "@/components/ui/button";
import { cashPositionQuery, issuedInvoicesQuery, selectXeroForCash } from "@/lib/cash-data";
import { friendlyError } from "@/lib/db-errors";
import { formatDateGB, formatTimestamp, todayIn } from "@/lib/domain/dates";
import { duplicateManualNumbers, duplicateNumbers, exceptions, receipts, receivables } from "@/lib/domain/xero-receivables";
import { cashChoice, cashChoiceBlocked, reconcileXero, XERO_PAID_WINDOW_DAYS, XERO_STALE_HOURS, xeroFreshness } from "@/lib/domain/xero-sync";
import { useTenant } from "@/lib/use-tenant";
import { refreshXero } from "@/lib/xero.functions";
import { xeroConnectionQuery, xeroCopyQuery, xeroKey, xeroProblem } from "@/lib/xero-data";
import { FormDialog, gbp, HEAD, useCashAction } from "./cash-parts";
import { XeroCustomers } from "./xero/customers";
import { XeroExceptions } from "./xero/exceptions";
import { XeroInvoices, type InvoiceView } from "./xero/invoices";
import { EMPTY, TabLink, XERO_TABS, type Drill, type XeroTab } from "./xero/parts";
import { XeroReceipts } from "./xero/receipts";
import { XeroSummary } from "./xero/summary";

/**
 * Xero's sales invoices and payments as at the last refresh: what is owed by age and customer, receipts, and where
 * the copy differs from invoices recorded by hand. Every figure comes from domain/xero-receivables.ts and
 * domain/xero-sync.ts. Nothing here changes a record or is sent to Xero, and an invoice reaches the cash forecast only
 * when the owner ticks it and confirms.
 */
export function XeroReconciliation({ tab }: { tab: XeroTab }) {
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
  const [view, setView] = useState<InvoiceView>({ filter: "open", search: "", customer: null });
  const navigate = useNavigate();
  const chosen = useMemo(() => new Set((position.data?.xero?.items ?? []).map((i) => i.xero_invoice_id)), [position.data]);
  const refresh = useMutation({
    mutationFn: () => run({ data: { tenantId } }),
    onSuccess: (r) => { if (r.ok) toast.success(`Refreshed from Xero: ${r.invoices} invoices and ${r.payments} payments read.`); else toast.error(`${xeroProblem(r.code)} The earlier copy is unchanged.`); },
    onError: () => toast.error(`${xeroProblem(null)} The earlier copy is unchanged.`),
    onSettled: () => queryClient.invalidateQueries({ queryKey: xeroKey(tenantId) }),
  });

  if (position.data?.xero?.restricted) {
    return (
      <div className={EMPTY} role="note">
        <p className="font-semibold text-foreground">Xero Is For The Verified Owner Only</p>
        <p className="mt-1">Only the business's verified owner can see, refresh or manage anything from Xero. Nothing from Xero is shown to you here or in the cash forecast.</p>
      </div>
    );
  }
  if (connection.isLoading || position.isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (connection.error) return <p role="alert" className="text-sm text-destructive">{friendlyError(connection.error)}</p>;
  const settings = <Link to="/t/$tenantId/settings/xero" params={{ tenantId }} className="font-semibold text-primary underline underline-offset-2">Settings &gt; Xero</Link>;
  if (!c || c.status === "pending") {
    return (
      <div className={EMPTY}>
        <p className="font-semibold text-foreground">{c ? "A Xero Sign-In Is Waiting" : "Not Connected To Xero"}</p>
        <p className="mt-1">{c ? "Confirm the organisation in " : "Nothing has been read from Xero, so there are no figures to show. The connection is set up, read-only, in "}{settings}.</p>
      </div>
    );
  }
  const fresh = xeroFreshness(c.lastSuccessAt, new Date());
  const r = copy.data && manual.data ? reconcileXero(copy.data.invoices, manual.data.map((m) => ({ invoice_number: m.invoice_number, gross_total: m.gross_total, outstanding: m.outstanding, cancelled: !!m.cancelled_at })), today) : null;
  const blocked = !position.data ? "Loading the forecast…" : cashChoiceBlocked(c.status, c.lastSuccessAt, new Date());
  const eligible = new Set((r?.rows ?? []).filter((row) => cashChoice(row, chosen) === "eligible").map((row) => row.xero.xero_invoice_id));
  const picked = (r?.rows ?? []).filter((row) => ticked.has(row.xero.xero_invoice_id) && eligible.has(row.xero.xero_invoice_id));
  const pickedTotal = Math.round(picked.reduce((a, row) => a + row.xero.amount_due, 0) * 100) / 100;
  const tick = (id: string, on: boolean) => setTicked((old) => { const next = new Set(old); if (on) next.add(id); else next.delete(id); return next; });
  const goTo = (next: XeroTab) => { void navigate({ to: "/t/$tenantId/finance", params: { tenantId }, search: next === "summary" ? { view: "xero" } : { view: "xero", tab: next }, resetScroll: false }); };
  const openInvoices = (d: Drill) => { setView({ filter: d.filter ?? "all", search: d.search ?? "", customer: d.customer ?? null }); goTo("invoices"); };
  const rec = copy.data ? receivables(copy.data.invoices, today) : null;
  const exc = r ? exceptions(r) : null;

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
          <Button size="sm" disabled={refresh.isPending || c.status !== "connected"} onClick={() => refresh.mutate()}><RefreshCw className="size-4" aria-hidden />{refresh.isPending ? "Reading Xero…" : "Refresh From Xero"}</Button>
        </div>
        <p className="mt-3 text-sm text-muted-foreground">Last successful refresh: <span className="text-foreground">{c.lastSuccessAt ? formatTimestamp(c.lastSuccessAt, timeZone) : "never"}</span>. Figures below are as at that time, not live.</p>
        {c.lastError ? <p role="alert" className="mt-2 text-sm text-warning-foreground">Last refresh failed{c.lastErrorAt ? ` (${formatTimestamp(c.lastErrorAt, timeZone)})` : ""}: {xeroProblem(c.lastError)} The copy shown is the earlier one.</p> : null}
        {c.status === "reauthorise" ? <p className="mt-2 text-sm text-muted-foreground">Disconnect and connect again in {settings}.</p> : null}
      </div>

      {!c.currentRunId ? <p className={`${EMPTY} mt-4`}>Nothing has been read from Xero yet. Choose Refresh From Xero.</p>
        : copy.isLoading || manual.isLoading ? <p className="mt-4 text-sm text-muted-foreground">Loading…</p>
        : copy.error || manual.error || !r || !rec || !exc || !copy.data ? <p role="alert" className="mt-4 text-sm text-destructive">{friendlyError(copy.error ?? manual.error)}</p> : (
          <>
            <div role="tablist" aria-label="Xero reconciliation sections" className="mt-4 flex gap-1 overflow-x-auto rounded-lg border border-border bg-card p-1">
              {XERO_TABS.map((t) => <TabLink key={t.key} tenantId={tenantId} tab={t.key} current={tab}>{t.label}{t.key === "exceptions" && exc.total ? <span className="rounded-full bg-background/80 px-1.5 text-xs tabular-nums text-foreground">{exc.total}</span> : null}</TabLink>)}
            </div>
            <div className="mt-4" role="tabpanel" aria-label={XERO_TABS.find((t) => t.key === tab)?.label ?? "Summary"}>
              {tab === "invoices" ? <XeroInvoices rows={r.rows} payments={copy.data.payments} today={today} view={view} onView={setView} chosen={chosen} blocked={blocked} ticked={ticked} onTick={tick} onAdd={() => setConfirming(true)} duplicates={duplicateNumbers(copy.data.invoices)} />
                : tab === "customers" ? <XeroCustomers r={rec} onInvoices={openInvoices} />
                : tab === "receipts" ? <XeroReceipts receipts={receipts(copy.data.invoices, copy.data.payments, today)} r={rec} paidSince={copy.data.paidSince} onInvoices={openInvoices} />
                : tab === "exceptions" ? <XeroExceptions e={exc} manualDuplicates={duplicateManualNumbers((manual.data ?? []).map((m) => ({ invoice_number: m.invoice_number, gross_total: m.gross_total, outstanding: m.outstanding, cancelled: !!m.cancelled_at })))} compared={{ xero: copy.data.invoices.length, here: (manual.data ?? []).filter((m) => !m.cancelled_at).length }} onInvoices={openInvoices} />
                : <XeroSummary r={rec} recon={r} exceptions={exc} onInvoices={openInvoices} onTab={goTo} />}
            </div>
            <p className="mt-4 text-sm text-muted-foreground">Figures are Xero's own, as at the last successful refresh. They are not counted in Cash Flow And Payments unless you tick an invoice and add it; then only its outstanding balance is forecast, and Xero payments are never added to your bank balance.</p>

            <details className="mt-4 text-sm text-muted-foreground">
              <summary className="cursor-pointer font-semibold text-foreground">What this copy includes and leaves out</summary>
              <ul className="mt-2 list-disc space-y-1.5 pl-5">
                <li>Sales invoices only, in GBP, that Xero marks as authorised or paid. Drafts, voided and deleted invoices, bills and credit notes on their own are left out.</li>
                <li>{copy.data.skippedOtherCurrency ? `${copy.data.skippedOtherCurrency} invoice${copy.data.skippedOtherCurrency === 1 ? "" : "s"} in other currencies ${copy.data.skippedOtherCurrency === 1 ? "was" : "were"} left out rather than converted.` : "No invoices in other currencies were found; any would be left out rather than converted."}</li>
                <li>Paid, credited and outstanding amounts are Xero's own figures. Credit notes, prepayments and overpayments applied in Xero show as credited, not as payments.</li>
                <li>All unpaid invoices are read. Paid invoices and payments are read if changed in the last {XERO_PAID_WINDOW_DAYS} days{copy.data.paidSince ? ` (since ${formatDateGB(copy.data.paidSince)})` : ""}.</li>
                <li>Overdue means the due date is before today; an invoice due today is not overdue. The next 7 and 30 days count from today, and the 30-day figure includes the 7-day one. Invoices with no due date are counted as outstanding and listed separately in the ageing.</li>
                <li>Customer balances group invoices by contact name. No contact address, email or phone number is read.</li>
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
    <FormDialog title="Add To The Cash Forecast" submit={`Add ${ids.length} ${ids.length === 1 ? "balance" : "balances"}`} pending={save.isPending} onClose={onClose} onSubmit={() => save.mutate()}
      description="The forecast will count what Xero says is still outstanding on these invoices, in the week of the due date unless you set an expected date. After each successful refresh it follows Xero's figure; a paid, voided or missing invoice stops being counted and is flagged.">
      <p className="text-sm text-foreground">{ids.length} {ids.length === 1 ? "invoice" : "invoices"}, {gbp(total)} outstanding in Xero.</p>
      <p className="text-sm text-muted-foreground">Payments already recorded in Xero are not added to your bank balance. Nothing is recorded as an issued invoice or a receipt here, and nothing changes in Xero.</p>
    </FormDialog>
  );
}
