import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { billingBlockersQuery, billingCandidatesQuery, createInvoiceBatch } from "@/lib/billing-data";
import { cashPositionQuery } from "@/lib/cash-data";
import { friendlyError } from "@/lib/db-errors";
import { draftMoney, sumMoney } from "@/lib/domain/invoice-money";
import { batchItems, billingClients, billingTotals, BLOCK_LABEL, expenseBlock, filterBilling, projectBilling, timeBlock, timeValue, VAT_CHOICES, vatOn, type BillProject } from "@/lib/domain/billing";
import { formatDateGB, isDateOnly, todayIn } from "@/lib/domain/dates";
import { categoryLabel } from "@/lib/domain/expenses";
import { timeRuleText } from "@/lib/domain/fees";
import { defaultDueDate, lastMonthRange } from "@/lib/domain/invoicing";
import { financeKey } from "@/lib/finance-data";
import { invoiceDraftsQuery } from "@/lib/invoice-data";
import { useTenant } from "@/lib/use-tenant";
import { FormDialog, gbp, HEAD } from "./cash-parts";

const SELECT = "h-9 w-full rounded-md border border-input bg-background px-2 text-sm text-foreground";
const hrs = (n: number) => `${n.toLocaleString("en-GB", { maximumFractionDigits: 2 })} h`;
const sum = (ns: number[]) => Math.round(ns.reduce((s, n) => s + Math.round(n * 100), 0)) / 100;

function Stat({ label, value, note }: { label: string; value: string; note?: string | undefined }) {
  return <div className="rounded-lg border bg-card p-4"><p className={HEAD}>{label}</p><p className="mt-1 text-xl font-semibold tabular-nums text-foreground">{value}</p>{note ? <p className="mt-0.5 text-xs text-muted-foreground">{note}</p> : null}</div>;
}

/** What can be billed, what is in the way, and drafts for several projects in one checked step. Internal only: nothing is sent or posted. */
export function Billing() {
  const { ctx, tenantId } = useTenant();
  const qc = useQueryClient();
  const today = todayIn(ctx.tenant?.timezone ?? "Europe/London");
  const [from, setFrom] = useState(() => lastMonthRange(today).from);
  const [to, setTo] = useState(today);
  const [client, setClient] = useState("");
  const [project, setProject] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [po, setPo] = useState<Record<string, string>>({});
  const [confirm, setConfirm] = useState(false);
  const [made, setMade] = useState<string[]>([]);
  const ready = isDateOnly(from) && isDateOnly(to) && from <= to;
  const cand = useQuery({ ...billingCandidatesQuery(tenantId, from, to), enabled: ready });
  const blockers = useQuery({ ...billingBlockersQuery(tenantId, from, to), enabled: ready });
  const drafts = useQuery(invoiceDraftsQuery(tenantId));
  const cash = useQuery(cashPositionQuery(tenantId));
  const all = cand.data?.projects ?? [];
  const shown = useMemo(() => filterBilling(all, client, project), [all, client, project]);
  const totals = billingTotals(shown);
  const chosen = billingTotals(shown, picked);
  const live = (drafts.data ?? []).filter((d) => d.status !== "void");
  const open = cash.data?.open_invoices ?? [];
  const overdue = open.filter((i) => i.due_date < today);
  const billable = (p: BillProject) => [...p.time.filter((l) => timeBlock(l, p) === null).map((l) => l.id), ...p.expenses.filter((e) => expenseBlock(e, p) === null).map((e) => e.id)];
  const toggle = (ids: string[], on: boolean) => setPicked((cur) => { const n = new Set(cur); for (const id of ids) { if (on) n.add(id); else n.delete(id); } return n; });

  return (
    <div className="space-y-5">
      <section className="grid gap-3 rounded-lg border bg-card p-4 sm:grid-cols-4" aria-label="Filters">
        <div className="grid gap-1"><Label htmlFor="bl-from">Work from</Label><Input id="bl-from" type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPicked(new Set()); }} /></div>
        <div className="grid gap-1"><Label htmlFor="bl-to">Work to</Label><Input id="bl-to" type="date" value={to} onChange={(e) => { setTo(e.target.value); setPicked(new Set()); }} /></div>
        <div className="grid gap-1"><Label htmlFor="bl-client">Client</Label>
          <select id="bl-client" className={SELECT} value={client} onChange={(e) => { setClient(e.target.value); setProject(""); }}><option value="">All clients</option>{billingClients(all).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
        <div className="grid gap-1"><Label htmlFor="bl-project">Project</Label>
          <select id="bl-project" className={SELECT} value={project} onChange={(e) => setProject(e.target.value)}><option value="">All projects</option>{filterBilling(all, client, "").map((p) => <option key={p.project_id} value={p.project_id}>{p.reference} {p.name}</option>)}</select></div>
      </section>
      {cand.error ? <p role="alert" className="text-sm text-destructive">{friendlyError(cand.error)}</p> : null}
      {cand.data && !cand.data.timeEnabled ? <p className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">Timesheets is switched off for this business, so there is no approved time or expenses to bill.</p> : null}
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-label="Billing position">
        <Stat label="Approved time not yet drafted" value={cand.data ? gbp(totals.timeValue) : "…"} note={cand.data ? `${hrs(totals.hours)} at the project's agreed rate, or the person's rate on the day worked, excl. VAT` : undefined} />
        <Stat label="Rechargeable expenses not yet drafted" value={cand.data ? gbp(totals.expenses) : "…"} note={cand.data ? `${totals.expenseCount} approved ${totals.expenseCount === 1 ? "expense" : "expenses"}, excl. VAT` : undefined} />
        <Stat label="Drafts in progress" value={drafts.data ? gbp(sumMoney(live.filter((d) => d.status === "draft").map((d) => draftMoney(d).net))) : "…"} note={drafts.data ? `${live.filter((d) => d.status === "draft").length} not yet reviewed, time, agreed fee charges and expenses, excl. VAT` : undefined} />
        <Stat label="Reviewed drafts" value={drafts.data ? gbp(sumMoney(live.filter((d) => d.status === "reviewed").map((d) => draftMoney(d).net))) : "…"} note={drafts.data ? `${live.filter((d) => d.status === "reviewed").length} reviewed, time, agreed fee charges and expenses, excl. VAT` : undefined} />
        <Stat label="Issued and outstanding" value={cash.data ? gbp(sum(open.map((i) => i.outstanding))) : "…"} note={cash.data ? `${open.length} invoices recorded by hand, incl. VAT` : undefined} />
        <Stat label="Overdue" value={cash.data ? gbp(sum(overdue.map((i) => i.outstanding))) : "…"} note={cash.data ? `${overdue.length} past their due date` : undefined} />
      </section>
      <section className="space-y-2 rounded-lg border bg-card p-4" aria-labelledby="bl-blockers">
        <h2 id="bl-blockers" className="text-sm font-semibold text-foreground">What is holding billing up</h2>
        {(() => {
          const b = blockers.data;
          const items = [
            totals.unratedHours ? `${hrs(totals.unratedHours)} of approved chargeable time has no charge rate for the day worked. Set the rate in Rates and costs.` : "",
            totals.heldHours || totals.heldExpenses ? `${hrs(totals.heldHours)} and ${totals.heldExpenses} ${totals.heldExpenses === 1 ? "expense is" : "expenses are"} waiting for the client's approval.` : "",
            totals.coveredHours ? `${hrs(totals.coveredHours)} of approved time is on projects whose fee is invoiced through agreed charges (fixed fee, retainer or milestones). It is not billed as time; draft the agreed charges in Fees and variations.` : "",
            totals.unpricedExpenses ? `${totals.unpricedExpenses} rechargeable ${totals.unpricedExpenses === 1 ? "expense has" : "expenses have"} no recharge amount.` : "",
            totals.noClient ? "A project with billable work has no client." : "",
            b?.submittedTimesheets ? `${b.submittedTimesheets} ${b.submittedTimesheets === 1 ? "timesheet is" : "timesheets are"} awaiting approval in these dates.` : "",
            b?.returnedTimesheets ? `${b.returnedTimesheets} returned ${b.returnedTimesheets === 1 ? "timesheet has" : "timesheets have"} not been resubmitted.` : "",
            b?.submittedExpenses ? `${b.submittedExpenses} ${b.submittedExpenses === 1 ? "expense is" : "expenses are"} awaiting approval.` : "",
            b?.openClientReviews ? `${b.openClientReviews} client ${b.openClientReviews === 1 ? "review is" : "reviews are"} waiting for an answer.` : "",
          ].filter(Boolean);
          return (
            <>
              {blockers.error ? <p role="alert" className="text-sm text-destructive">{friendlyError(blockers.error)}</p> : items.length ? <ul className="list-disc space-y-1 pl-5 text-sm text-foreground">{items.map((i) => <li key={i}>{i}</li>)}</ul>
                : <p className="text-sm text-muted-foreground">{blockers.data && cand.data ? "Nothing is in the way for these dates." : "Checking…"}</p>}
              {b?.unreimbursed.count ? <p className="text-xs text-muted-foreground">Separately, {b.unreimbursed.count} approved {b.unreimbursed.count === 1 ? "expense" : "expenses"} ({gbp(b.unreimbursed.amount)}) still to be reimbursed to people.</p> : null}
            </>
          );
        })()}
      </section>
      <section className="space-y-3" aria-labelledby="bl-bulk">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="bl-bulk" className="text-sm font-semibold text-foreground">Bulk invoice preview</h2>
          {shown.length ? <Button variant="outline" size="sm" onClick={() => { const ids = shown.flatMap(billable); toggle(ids, !ids.every((i) => picked.has(i))); }}>Tick or untick everything billable</Button> : null}
        </div>
        {cand.isLoading ? <p className="text-sm text-muted-foreground">Loading…</p> : !shown.length ? <p className="rounded-lg border border-dashed bg-card p-5 text-sm text-muted-foreground">No approved, undrafted time or rechargeable expenses for these filters.</p>
          : shown.map((p) => <ProjectCard key={p.project_id} p={p} picked={picked} po={po[p.project_id] ?? p.po_reference} onPo={(v) => setPo((c) => ({ ...c, [p.project_id]: v }))} onToggle={toggle} billable={billable(p)} />)}
        {shown.length ? (
          <div className="sticky bottom-2 flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-4 shadow-md">
            <p className="text-sm text-foreground">Selected: <span className="font-semibold tabular-nums">{gbp(sum([chosen.timeValue, chosen.expenses]))}</span> excl. VAT across {chosen.projects} {chosen.projects === 1 ? "draft" : "drafts"} ({hrs(chosen.hours)}, {chosen.expenseCount} {chosen.expenseCount === 1 ? "expense" : "expenses"})</p>
            <Button disabled={!chosen.projects} onClick={() => setConfirm(true)}>Review and create drafts</Button>
          </div>
        ) : null}
        {made.length ? (
          <div role="status" className="rounded-lg border border-primary bg-card p-4 text-sm">
            <p className="font-medium text-foreground">{made.length} {made.length === 1 ? "draft" : "drafts"} created. Open each to review it, download its pack or prepare it for Xero.</p>
            <ul className="mt-2 flex flex-wrap gap-2">{made.map((id) => { const d = (drafts.data ?? []).find((x) => x.id === id); return <li key={id}><Link to="/t/$tenantId/finance" params={{ tenantId }} search={{ view: "invoices", draft: id }} className="font-semibold text-primary underline-offset-2 hover:underline">{d ? `${d.reference} · ${d.project_reference}` : "Open draft"}</Link></li>; })}</ul>
          </div>
        ) : null}
      </section>
      {confirm ? <ConfirmBatch projects={shown} picked={picked} po={po} today={today} onClose={() => setConfirm(false)} onDone={(ids) => { setMade(ids); setPicked(new Set()); setConfirm(false); void qc.invalidateQueries({ queryKey: financeKey(tenantId) }); }} /> : null}
    </div>
  );
}

function ProjectCard({ p, picked, po, onPo, onToggle, billable }: { p: BillProject; picked: ReadonlySet<string>; po: string; onPo: (v: string) => void; onToggle: (ids: string[], on: boolean) => void; billable: string[] }) {
  const b = projectBilling(p, picked);
  const allOn = billable.length > 0 && billable.every((i) => picked.has(i));
  return (
    <article className="rounded-lg border bg-card">
      <header className="grid gap-3 border-b p-4 sm:grid-cols-[minmax(0,1fr)_14rem] sm:items-end">
        <div className="min-w-0">
          <p className={HEAD}>{p.client_name ?? "No client"}</p>
          <h3 className="truncate font-semibold text-foreground">{p.reference} {p.name}</h3>
          {p.time_rule && p.time_rule.mode !== "employee" ? <p className="mt-1 text-xs text-muted-foreground" data-testid={`time-rule-${p.project_id}`}>{timeRuleText(p.time_rule)}</p> : null}
          <label className="mt-1 flex items-center gap-2 text-sm"><input type="checkbox" className="size-4" disabled={!billable.length} checked={allOn} onChange={(e) => onToggle(billable, e.target.checked)} />All billable items on this project ({billable.length})</label>
        </div>
        <div className="grid gap-1"><Label htmlFor={`po-${p.project_id}`}>PO or client reference</Label><Input id={`po-${p.project_id}`} maxLength={120} value={po} onChange={(e) => onPo(e.target.value)} /></div>
      </header>
      <ul className="divide-y text-sm">
        {p.time.map((l) => { const block = timeBlock(l, p); return (
          <li key={l.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-3 px-4 py-2.5">
            <input type="checkbox" className="mt-1 size-4" aria-label={`Bill ${formatDateGB(l.date)} ${l.person}`} disabled={block !== null} checked={picked.has(l.id)} onChange={(e) => onToggle([l.id], e.target.checked)} />
            <div className="min-w-0"><p className="text-foreground">{formatDateGB(l.date)} · {l.person}{l.activity ? ` · ${l.activity}` : ""}</p><p className="break-words text-muted-foreground">{l.narrative || "No client note"}</p>{block ? <p className="text-xs font-medium text-warning-foreground">{BLOCK_LABEL[block]}</p> : null}</div>
            <div className="text-right tabular-nums"><p>{hrs(l.hours)}{l.rate === null ? "" : l.rate_basis === "agreed_day" ? " at the agreed day rate" : ` × ${gbp(l.rate)}${l.rate_basis === "agreed_hourly" ? " agreed" : ""}`}</p><p className="font-medium">{l.rate === null ? "No rate" : gbp(timeValue(l))}</p></div>
          </li>
        ); })}
        {p.expenses.map((e) => { const block = expenseBlock(e, p); return (
          <li key={e.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-3 px-4 py-2.5">
            <input type="checkbox" className="mt-1 size-4" aria-label={`Bill expense ${formatDateGB(e.date)}`} disabled={block !== null} checked={picked.has(e.id)} onChange={(ev) => onToggle([e.id], ev.target.checked)} />
            <div className="min-w-0"><p className="text-foreground">{formatDateGB(e.date)} · {categoryLabel(e.category)} expense · {e.person}</p><p className="break-words text-muted-foreground">{e.details}</p><p className="text-xs text-muted-foreground">{e.has_receipt ? "Receipt attached" : "No receipt"}</p>{block ? <p className="text-xs font-medium text-warning-foreground">{BLOCK_LABEL[block]}</p> : null}</div>
            <p className="text-right font-medium tabular-nums">{e.amount === null ? "Not set" : gbp(e.amount)}</p>
          </li>
        ); })}
      </ul>
      <footer className="flex flex-wrap justify-between gap-2 border-t px-4 py-3 text-sm"><span className="text-muted-foreground">Selected on this project</span><span className="font-semibold tabular-nums">{gbp(sum([b.timeValue, b.expenses]))} excl. VAT</span></footer>
    </article>
  );
}

function ConfirmBatch({ projects, picked, po, today, onClose, onDone }: { projects: BillProject[]; picked: ReadonlySet<string>; po: Record<string, string>; today: string; onClose: () => void; onDone: (ids: string[]) => void }) {
  const { tenantId } = useTenant();
  const [requestId] = useState(() => crypto.randomUUID());
  const [invoiceDate, setInvoiceDate] = useState(today);
  const [dueDate, setDueDate] = useState(() => defaultDueDate(today));
  const [vat, setVat] = useState("");
  const [sure, setSure] = useState(false);
  const items = batchItems(projects, picked, po);
  const net = sum(items.map((i) => i.expected_value));
  const rate = vat === "" ? null : Number(vat);
  const v = vatOn(net, rate);
  const create = useMutation({
    mutationFn: async () => {
      if (!isDateOnly(invoiceDate) || !isDateOnly(dueDate) || dueDate < invoiceDate) throw new Error("The due date must be on or after the invoice date.");
      if (!sure) throw new Error("Tick the box to confirm you have checked these drafts.");
      return createInvoiceBatch(tenantId, requestId, invoiceDate, dueDate, rate, items);
    },
    onSuccess: (r) => { toast.success(r.repeat ? "Those drafts were already created." : `${r.drafts.length} ${r.drafts.length === 1 ? "draft" : "drafts"} created.`); onDone(r.drafts); },
    onError: (e) => toast.error(friendlyError(e)),
  });
  return (
    <FormDialog title={`Create ${items.length} ${items.length === 1 ? "draft" : "drafts"}`} description="Each project gets its own internal draft from the ticked items. Each hour and expense can be on one live draft only. Nothing is sent, posted or marked as paid." submit="Create drafts" pending={create.isPending} onClose={onClose} onSubmit={() => create.mutate()}>
      <ul className="max-h-48 divide-y overflow-y-auto rounded-md border text-sm">
        {items.map((i) => { const p = projects.find((x) => x.project_id === i.project_id); return <li key={i.project_id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 px-3 py-2"><span className="min-w-0 truncate">{p?.client_name} · {p?.reference}{i.po_reference ? ` · ${i.po_reference}` : " · no PO"}</span><span className="tabular-nums">{gbp(i.expected_value)}</span></li>; })}
      </ul>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1"><Label htmlFor="cb-inv">Invoice date</Label><Input id="cb-inv" type="date" value={invoiceDate} onChange={(e) => { setInvoiceDate(e.target.value); if (isDateOnly(e.target.value)) setDueDate(defaultDueDate(e.target.value)); }} /></div>
        <div className="grid gap-1"><Label htmlFor="cb-due">Due date</Label><Input id="cb-due" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} /></div>
      </div>
      <div className="grid gap-1"><Label htmlFor="cb-vat">VAT on these drafts</Label>
        <select id="cb-vat" className={SELECT} value={vat} onChange={(e) => setVat(e.target.value)}>{VAT_CHOICES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select>
        <p className="text-xs text-muted-foreground">Your choice, shown on the pack. No VAT treatment is assumed.</p></div>
      <dl className="grid grid-cols-3 gap-3 rounded-md bg-muted p-3 text-sm">
        <div><dt className="text-xs text-muted-foreground">Net</dt><dd className="font-medium tabular-nums">{gbp(net)}</dd></div>
        <div><dt className="text-xs text-muted-foreground">VAT</dt><dd className="font-medium tabular-nums">{v.vat === null ? "Not stated" : gbp(v.vat)}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Total</dt><dd className="font-medium tabular-nums">{v.gross === null ? "Not stated" : gbp(v.gross)}</dd></div>
      </dl>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5 size-4" checked={sure} onChange={(e) => setSure(e.target.checked)} />I have checked the items, references and amounts for each project.</label>
    </FormDialog>
  );
}
