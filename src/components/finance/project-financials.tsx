import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState, type ReactNode } from "react";
import { StatusBadge } from "@/components/app/status-badge";
import { Button } from "@/components/ui/button";
import { friendlyError } from "@/lib/db-errors";
import { formatDateGB, todayIn } from "@/lib/domain/dates";
import { checkEstimate, estimateCostInput, percent, forecastKnown, portfolio, projectFinancials, shownTotal, type EstimateForm, type FinancialFacts, type ProjectFacts, type ProjectFinancials as Fin } from "@/lib/domain/project-financials";
import { projectFinancialsQuery, setProjectEstimate } from "@/lib/project-financials-data";
import { useTenant } from "@/lib/use-tenant";
import { CommissionControlBlock, CommissionControlOverview } from "./commission-control";
import { CHECK_FORM, FormDialog, gbp, HEAD, TextField, useCashAction } from "./cash-parts";

const money = (n: number | null, missing = "Withheld") => (n === null ? missing : gbp(n));
const hrs = (n: number | null, missing = "Not set") => (n === null ? missing : `${n.toLocaleString("en-GB", { maximumFractionDigits: 2 })} h`);
const signed = (n: number) => (n > 0 ? `+${gbp(n)}` : gbp(n));

function Fig({ label, value, note, strong, tone }: { label: string; value: string; note?: string | undefined; strong?: boolean; tone?: "bad" | undefined }) {
  return (
    <div className="min-w-0">
      <dt className={HEAD}>{label}</dt>
      <dd className={`mt-1 tabular-nums ${strong ? "text-lg font-semibold" : "text-sm font-medium"} ${tone === "bad" ? "text-destructive" : "text-foreground"}`}>{value}</dd>
      {note ? <dd className="mt-0.5 text-xs text-muted-foreground">{note}</dd> : null}
    </div>
  );
}
function Block({ title, about, children }: { title: string; about?: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="space-y-3 rounded-lg border bg-card p-4 sm:p-5">
      <div><h3 className="text-sm font-semibold text-foreground">{title}</h3>{about ? <p className="mt-1 text-xs text-muted-foreground">{about}</p> : null}</div>
      {children}
    </section>
  );
}
const GRID = "grid grid-cols-2 gap-x-4 gap-y-4 lg:grid-cols-4";

/**
 * One project's financial position. Figures come from the database for an Owner/Admin with Commercial on only; everything shown
 * is worked out in domain/project-financials.ts. Earned value and WIP are management figures, not invoices, revenue or cash.
 */
export function ProjectFinancials({ tenantId, projectId, bare }: { tenantId: string; projectId: string; bare?: boolean }) {
  const q = useQuery(projectFinancialsQuery(tenantId, projectId));
  const [edit, setEdit] = useState(false);
  const p = q.data?.projects[0];
  const body = q.isLoading ? <p className="text-sm text-muted-foreground">Loading…</p> : q.error ? <p role="alert" className="text-sm text-destructive">{friendlyError(q.error)}</p>
    : !p || !q.data ? <p className="text-sm text-muted-foreground">That project isn't in this business.</p> : <Detail tenantId={tenantId} facts={q.data} p={p} onEstimate={() => setEdit(true)} />;
  return (
    <section aria-labelledby={`pf-${projectId}`} className={bare ? "space-y-4" : "space-y-4"}>
      <div>
        <h2 id={`pf-${projectId}`} className="text-sm font-semibold text-foreground">Project Financials And Work In Progress</h2>
        <p className="mt-1 text-xs text-muted-foreground">Visible only to Owner/Admins. Management figures from approved time, approved expenses, the planner and recorded invoices and receipts. Earned value and WIP are not invoices, revenue or cash.</p>
      </div>
      {body}
      {edit && p && q.data ? <EstimateDialog tenantId={tenantId} p={p} today={q.data.today} onClose={() => setEdit(false)} /> : null}
    </section>
  );
}

function Detail({ tenantId, facts, p, onEstimate }: { tenantId: string; facts: FinancialFacts; p: ProjectFacts; onEstimate: () => void }) {
  const f = projectFinancials(p), e = p.estimate;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium text-foreground">{f.basisText}</span>
        {p.fee.agreement_reference ? <span className="text-muted-foreground">Ref {p.fee.agreement_reference}</span> : null}
        <span className="text-muted-foreground">As at {formatDateGB(facts.today)}</span>
        {f.risks.some((r) => r.level === "high") ? <StatusBadge tone="off">At risk</StatusBadge> : f.risks.length ? <StatusBadge tone="paused">Watch</StatusBadge> : <StatusBadge tone="ok">No risk flagged</StatusBadge>}
      </div>

      {f.risks.length ? (
        <ul aria-label="Risk indicators" className="space-y-2">
          {f.risks.map((r) => <li key={r.text} className={`rounded-md border px-3 py-2 text-sm ${r.level === "high" ? "border-destructive/40 bg-destructive/10 text-foreground" : "border-warning/40 bg-warning-surface text-warning-foreground"}`}><span className="font-semibold">{r.level === "high" ? "At risk: " : "Watch: "}</span>{r.text}</li>)}
        </ul>
      ) : null}

      <CommissionControlBlock tenantId={tenantId} p={p} f={f} />

      <Block title="Fee And Hours" about="The original agreement is kept. Only approved variations are in the revised figures, once; pending requests are exposure only.">
        <dl className={GRID}>
          <Fig label="Original Fee" value={money(f.fee.original, p.fee.basis === null ? "No agreement" : "Not set")} />
          <Fig label="Approved Variations" value={p.fee.approved.count ? signed(f.fee.approved) : "None"} note={p.fee.approved.count ? `${p.fee.approved.count} approved` : undefined} />
          <Fig label="Revised Fee" value={money(f.fee.revised, "Not set")} strong />
          <Fig label="Pending, not approved" value={!f.fee.pendingCount ? "None" : f.fee.pending === null ? "Withheld" : signed(f.fee.pending)} note={f.fee.pendingCount ? `${f.fee.pendingCount} ${f.fee.pendingCount === 1 ? "request" : "requests"}${f.fee.pendingUnpriced ? `, ${f.fee.pendingUnpriced} unpriced${f.fee.pendingCount > f.fee.pendingUnpriced ? ` (${gbp(f.fee.pendingPriced)} priced so far)` : ""}` : ""}; not in the fee` : undefined} />
          <Fig label="Original Hours" value={hrs(f.hours.original, p.fee.basis === null ? "No agreement" : "Not set")} />
          <Fig label="Approved Extra Hours" value={p.fee.approved.count ? `${f.hours.approved > 0 ? "+" : ""}${hrs(f.hours.approved)}` : "None"} />
          <Fig label="Revised Hours" value={hrs(f.hours.revised)} strong />
          <Fig label="Approved Hours Used" value={hrs(f.hours.used, "Timesheets off")} note={f.hours.left === null ? undefined : f.hours.left >= 0 ? `${hrs(f.hours.left)} left · ${hrs(f.hours.booked)} booked from today` : `${hrs(-f.hours.left)} over · ${hrs(f.hours.booked)} booked from today`} tone={f.hours.left !== null && f.hours.left < 0 ? "bad" : undefined} />
        </dl>
      </Block>

      <Block title="Earned Value And Work In Progress" about="For management only. WIP is what has been earned but not yet invoiced; invoicing ahead of earning is shown apart as overbilling. Recharged expenses and VAT are not part of either.">
        <dl className={GRID}>
          <Fig label="Earned To Date" value={money(f.earned.value)} strong note={f.earned.source} />
          <Fig label="Net Issued (Fee)" value={gbp(f.billing.netIssuedFee)} note="Time and agreed charges on issued invoices, excl. VAT and recharges" />
          <Fig label="Work In Progress" value={money(f.wip)} strong note={f.wip === null ? "Needs earned value" : "Earned less net issued"} />
          <Fig label="Overbilling" value={money(f.overbilled)} tone={f.overbilled ? "bad" : undefined} note={f.overbilled ? "Invoiced ahead of earned" : undefined} />
        </dl>
      </Block>

      <Block title="Cost And Forecast" about="Costs come from approved time at each person's cost rate on the day worked and approved expenses with VAT taken off where stated. Agreed invoice rates never change costs.">
        <dl className={GRID}>
          <Fig label="Labour Cost So Far" value={money(f.cost.labour)} note="All approved project hours" />
          <Fig label="Expense Cost So Far" value={gbp(f.cost.expenses)} note={`${p.expenses.count} approved`} />
          <Fig label="Actual Cost So Far" value={money(f.cost.actual)} strong />
          <Fig label="Planned Cost" value={money(f.cost.planned, "No cost budget set")} note={f.cost.planned === null ? "Set a budget on a cost basis on the project" : f.cost.plannedVariance === null ? undefined : f.cost.plannedVariance >= 0 ? `${gbp(f.cost.plannedVariance)} not yet spent` : `${gbp(-f.cost.plannedVariance)} over plan`} tone={f.cost.plannedVariance !== null && f.cost.plannedVariance < 0 ? "bad" : undefined} />
          <Fig label="Cost Of Bookings From Today" value={money(f.cost.remainingAllocated)} note={`${hrs(f.hours.booked)} in the planner`} />
          <Fig label="Cost To Complete" value={money(f.cost.toComplete)} note={f.cost.toCompleteSource === "estimate" ? `Your estimate as at ${formatDateGB(e?.as_at ?? "")}` : f.cost.toCompleteSource === "bookings" ? "From planner bookings; no estimate entered" : "Not estimated"} />
          <Fig label="Forecast Final Cost" value={money(f.cost.final)} strong note="Actual so far plus cost to complete" />
          <Fig label="Profit On Work To Date" value={money(f.profitToDate)} note="Earned less actual cost" tone={f.profitToDate !== null && f.profitToDate < 0 ? "bad" : undefined} />
          <Fig label="Forecast Income" value={money(f.forecast.income)} note={p.expenses.unpriced ? `Revised fee plus recharges; ${p.expenses.unpriced} not yet priced` : `Revised fee plus ${gbp(p.expenses.recharge)} of recharges`} />
          <Fig label="Forecast Profit" value={money(f.forecast.profit)} strong tone={f.forecast.profit !== null && f.forecast.profit < 0 ? "bad" : undefined} />
          <Fig label="Forecast Margin" value={percent(f.forecast.margin)} strong note="Profit as a share of forecast income" />
        </dl>
        <div className="flex flex-wrap items-center gap-3 border-t pt-3">
          <Button size="sm" variant="outline" onClick={onEstimate}>{e ? "Update Estimate" : "Record An Estimate"}</Button>
          <p className="min-w-0 text-xs text-muted-foreground" data-testid="current-estimate">{e ? `Last recorded as at ${formatDateGB(e.as_at)}: ${e.progress_percent === null ? "no progress stated" : `${e.progress_percent}% progress`}, ${e.cost_to_complete === null ? "no cost to complete" : `${gbp(e.cost_to_complete)} to complete`}${e.note ? `. ${e.note}` : ""}` : "No progress or cost-to-complete estimate has been recorded. Nothing is assumed in its place."}</p>
        </div>
        {(p.estimate_history?.length ?? 0) > 1 ? (
          <details className="text-sm">
            <summary className="cursor-pointer font-medium text-foreground">{`Estimate History (${p.estimate_history?.length})`}</summary>
            <ol aria-label="Estimate history" className="mt-2 space-y-1 text-xs text-muted-foreground">
              {p.estimate_history?.map((h, i) => <li key={h.revision ?? i}>{i === 0 ? "Current: " : ""}No. {h.revision}, as at {formatDateGB(h.as_at)}: {h.progress_percent === null ? "no progress stated" : `${h.progress_percent}% progress`}, {h.cost_to_complete === null ? "no cost to complete" : `${gbp(h.cost_to_complete)} to complete`}{h.note ? `. ${h.note}` : ""}</li>)}
            </ol>
            <p className="mt-1 text-xs text-muted-foreground">The last estimate recorded is the one used, whatever date it is as at.</p>
          </details>
        ) : null}
      </Block>

      <Block title="Invoices And Cash" about="Drafts are internal and not yet issued. Issued figures come from invoices recorded in Cash that have a draft behind them; receipts are gross, as banked.">
        <dl className={GRID}>
          <Fig label="On drafts, not issued" value={gbp(f.billing.draftsNet)} note={`${p.drafts.count} live, excl. VAT${p.drafts.vat_unstated ? ` · ${p.drafts.vat_unstated} with VAT not stated` : ` · VAT ${gbp(f.billing.draftsVat)}`}`} />
          <Fig label="Net Issued (Fee)" value={gbp(f.billing.netIssuedFee)} note={`${p.issued.count} issued`} />
          <Fig label="Recharges Issued" value={gbp(f.billing.netIssuedRecharges)} note="Expenses, excl. VAT" />
          <Fig label="VAT Issued" value={gbp(f.billing.vatIssued)} />
          <Fig label="Gross Issued" value={gbp(f.billing.grossIssued)} strong note="Incl. VAT" />
          <Fig label="Received" value={gbp(f.billing.received)} strong note={p.issued.reversed_count ? `After ${p.issued.reversed_count} reversed ${p.issued.reversed_count === 1 ? "receipt" : "receipts"} (${gbp(p.issued.reversed)})` : "Gross receipts"} />
          <Fig label="Outstanding" value={gbp(f.billing.outstanding)} note={p.issued.next_due && f.billing.outstanding > 0 ? `Earliest due ${formatDateGB(p.issued.next_due)}` : undefined} />
          <Fig label="Overdue" value={gbp(f.billing.overdue)} tone={f.billing.overdue > 0 ? "bad" : undefined} note={`${gbp(f.billing.notYetDue)} not yet due`} />
        </dl>
        {p.issued.cancelled_count ? <p className="text-xs text-muted-foreground">{p.issued.cancelled_count} cancelled {p.issued.cancelled_count === 1 ? "invoice" : "invoices"} ({gbp(p.issued.cancelled_gross)}) {p.issued.cancelled_count === 1 ? "is" : "are"} kept in Cash and not counted here.</p> : null}
        {facts.unlinked.count ? (
          <div role="status" aria-label="Invoices with no project" className="rounded-md border border-warning/40 bg-warning-surface px-3 py-2 text-sm text-warning-foreground">
            <p><span className="font-semibold">{facts.unlinked.count} {facts.unlinked.count === 1 ? "invoice" : "invoices"} for {p.client_name ?? "this client"} recorded by hand {facts.unlinked.count === 1 ? "has" : "have"} no draft behind {facts.unlinked.count === 1 ? "it" : "them"}.</span> {facts.unlinked.count === 1 ? "It" : "They"} can't be tied to a project, so {gbp(facts.unlinked.gross)} incl. VAT ({gbp(facts.unlinked.outstanding)} outstanding) is left out of the figures above.</p>
            <ul className="mt-1 list-disc pl-5 text-xs">{facts.unlinked.items.slice(0, 5).map((i) => <li key={i.id}>{i.invoice_number} · {formatDateGB(i.issue_date)} · {gbp(i.gross)}</li>)}</ul>
          </div>
        ) : null}
      </Block>

      {f.missing.length ? (
        <section aria-label="Missing or incomplete information" className="rounded-lg border bg-muted p-4">
          <h3 className="text-sm font-semibold text-foreground">Missing Or Incomplete Information</h3>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">{f.missing.map((m) => <li key={m}>{m}</li>)}</ul>
        </section>
      ) : null}
    </div>
  );
}

function EstimateDialog({ tenantId, p, today, onClose }: { tenantId: string; p: ProjectFacts; today: string; onClose: () => void }) {
  const [form, setForm] = useState<EstimateForm>({ progress: p.estimate?.progress_percent?.toString() ?? "", cost: estimateCostInput(p.estimate?.cost_to_complete), asAt: today, note: "" });
  // A new id whenever the figures change; a repeated save of the same figures reuses it, so it is recorded once.
  const requestId = useMemo(() => crypto.randomUUID(), [form.progress, form.cost, form.asAt, form.note]); // eslint-disable-line react-hooks/exhaustive-deps
  const [errors, setErrors] = useState<Partial<Record<keyof EstimateForm, string>>>({});
  const set = (o: Partial<EstimateForm>) => setForm((c) => ({ ...c, ...o }));
  const save = useCashAction(tenantId, async () => {
    const c = checkEstimate(form, today);
    setErrors(c.errors);
    if (!c.data) throw new Error(CHECK_FORM);
    await setProjectEstimate(tenantId, p.project_id, c.data, requestId);
  }, "Estimate recorded. Earlier estimates are kept.", onClose);
  return (
    <FormDialog title={`Estimate For ${p.reference}`} description="Your own judgement, kept with its date. It replaces the last estimate in the figures; earlier ones stay as history. Leave a box empty if you have no figure: nothing is assumed." submit="Record Estimate" pending={save.isPending} onClose={onClose} onSubmit={() => save.mutate()}>
      <TextField id="pe-progress" label="Progress On The Fee (%)" inputMode="decimal" value={form.progress} onChange={(v) => set({ progress: v })} error={errors.progress}
        hint={p.fee.basis === "fixed" ? "Used for earned value on this fixed fee. Hours and invoices are not treated as progress." : "Only used for earned value on a fixed fee. This project earns from approved time or agreed charges."} />
      <TextField id="pe-cost" label="Cost Still To Come (£)" inputMode="decimal" value={form.cost} onChange={(v) => set({ cost: v })} error={errors.cost} hint="Labour and expenses still needed to finish, at cost. Used instead of the cost of planner bookings." />
      <TextField id="pe-date" label="As At" type="date" max={today} value={form.asAt} onChange={(v) => set({ asAt: v })} error={errors.asAt} />
      <TextField id="pe-note" label="Note (Optional)" maxLength={500} value={form.note} onChange={(v) => set({ note: v })} error={errors.note} />
    </FormDialog>
  );
}

/** Every project with a financial footprint, rolled up from the same figures as the project screen, with a way into each one. */
export function FinancialDashboard({ projectId }: { projectId?: string | undefined }) {
  const { ctx, tenantId } = useTenant();
  const q = useQuery({ ...projectFinancialsQuery(tenantId), enabled: !projectId });
  if (projectId) {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <Link to="/t/$tenantId/finance" params={{ tenantId }} search={{ view: "dashboard" }} className="font-semibold text-primary underline-offset-2 hover:underline">← All Projects</Link>
          <Link to="/t/$tenantId/projects/$projectId" params={{ tenantId, projectId }} className="font-semibold text-primary underline-offset-2 hover:underline">Open The Project</Link>
        </div>
        <ProjectHeading tenantId={tenantId} projectId={projectId} />
        <ProjectFinancials tenantId={tenantId} projectId={projectId} />
      </div>
    );
  }
  if (q.isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (q.error) return <p role="alert" className="text-sm text-destructive">{friendlyError(q.error)}</p>;
  const facts = q.data;
  if (!facts) return null;
  const rows = facts.projects.map((p) => ({ facts: p, fin: projectFinancials(p) }));
  const t = portfolio(rows, facts.unlinked);
  const earned = shownTotal(t.earned), wip = shownTotal(t.wip), over = shownTotal(t.overbilled), cost = shownTotal(t.actualCost);
  const fInc = shownTotal(forecastKnown(t.forecast, "income")), fCost = shownTotal(forecastKnown(t.forecast, "finalCost")), fProfit = shownTotal(forecastKnown(t.forecast, "profit"));
  const whole = t.forecast.excluded === 0;
  return (
    <div className="space-y-5">
      <p className="max-w-3xl text-sm text-muted-foreground">As at {formatDateGB(facts.today || todayIn(ctx.tenant?.timezone ?? "Europe/London"))}. Management figures for {t.projects} {t.projects === 1 ? "project" : "projects"}. A total only includes projects where the figure is known; the rest are counted beside it, never added as zero.</p>
      <section aria-label="Director overview" className="rounded-lg border bg-card p-4 sm:p-5">
        <dl className={GRID}>
          <Fig label="Earned To Date" value={earned.value} strong note={earned.note ?? undefined} />
          <Fig label="Work In Progress" value={wip.value} strong note={wip.note ?? "Earned, not yet invoiced"} />
          <Fig label="Overbilling" value={over.value} tone={t.overbilled.total > 0 ? "bad" : undefined} note={over.note ?? "Invoiced ahead of earned; not netted off WIP"} />
          <Fig label="Actual Cost So Far" value={cost.value} note={cost.note ?? undefined} />
          <Fig label="Forecast Income" value={fInc.value} note={fInc.note ?? undefined} />
          <Fig label="Forecast Final Cost" value={fCost.value} note={fCost.note ?? undefined} />
          <Fig label="Forecast Profit" value={fProfit.value} strong note={fProfit.note ?? undefined} tone={whole && t.forecast.profit !== null && t.forecast.profit < 0 ? "bad" : undefined} />
          <Fig label={whole ? "Weighted Margin" : "Margin, complete projects only"} value={percent(t.forecast.margin)} strong={whole} note={whole ? "Total profit over total income, not an average" : `${t.forecast.projects} of ${t.projects} projects; total profit over total income`} />
          <Fig label="On drafts, not issued" value={gbp(t.draftsNet)} note="Excl. VAT" />
          <Fig label="Gross Issued" value={gbp(t.grossIssued)} note="Incl. VAT" />
          <Fig label="Received" value={gbp(t.received)} />
          <Fig label="Outstanding" value={gbp(t.outstanding)} note={`${gbp(t.overdue)} overdue`} tone={t.overdue > 0 ? "bad" : undefined} />
        </dl>
      </section>
      {t.warnings.length ? (
        <section aria-label="Incomplete information" className="rounded-lg border border-warning/40 bg-warning-surface p-4 text-sm text-warning-foreground">
          <h2 className="font-semibold">Incomplete Information</h2>
          <ul className="mt-1 list-disc space-y-1 pl-5">{t.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
        </section>
      ) : null}
      <CommissionControlOverview tenantId={tenantId} rows={rows} />
      <section aria-label="Projects" className="space-y-3">
        <h2 className="text-sm font-semibold text-foreground">Projects{t.highRisk ? ` · ${t.highRisk} At Risk` : ""}</h2>
        {!rows.length ? <p className="rounded-lg border border-dashed bg-card p-5 text-sm text-muted-foreground">No project has a fee, approved time, expenses or invoices yet.</p> : (
          <ul className="space-y-3">{rows.map((r) => <PortfolioRow key={r.facts.project_id} tenantId={tenantId} p={r.facts} f={r.fin} />)}</ul>
        )}
      </section>
    </div>
  );
}

function ProjectHeading({ tenantId, projectId }: { tenantId: string; projectId: string }) {
  const q = useQuery(projectFinancialsQuery(tenantId, projectId));
  const p = q.data?.projects[0];
  return p ? <div><p className={HEAD}>{p.client_name ?? "No client"} · {p.status.replace("_", " ")}</p><h2 className="font-display text-lg font-bold text-foreground">{p.reference} {p.name}</h2></div> : null;
}

function PortfolioRow({ tenantId, p, f }: { tenantId: string; p: ProjectFacts; f: Fin }) {
  const high = f.risks.filter((r) => r.level === "high").length;
  return (
    <li className="rounded-lg border bg-card p-4">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <div className="min-w-0">
          <p className={HEAD}>{p.client_name ?? "No client"} · {f.basisText}</p>
          <h3 className="truncate font-semibold text-foreground">
            <Link to="/t/$tenantId/finance" params={{ tenantId }} search={{ view: "dashboard", project: p.project_id }} className="underline-offset-2 hover:underline" aria-label={`Open financials for ${p.reference} ${p.name}`}>{p.reference} {p.name}</Link>
          </h3>
        </div>
        {high ? <StatusBadge tone="off">At risk</StatusBadge> : f.risks.length ? <StatusBadge tone="paused">Watch</StatusBadge> : f.missing.length ? <StatusBadge tone="pending">Incomplete</StatusBadge> : <StatusBadge tone="ok">On track</StatusBadge>}
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3 lg:grid-cols-6">
        <Fig label="Revised Fee" value={money(f.fee.revised, "Not set")} note={!f.fee.pendingCount ? undefined : f.fee.pending === null ? `${f.fee.pendingCount} pending, not all priced` : `${gbp(f.fee.pending)} pending`} />
        <Fig label="Earned" value={money(f.earned.value)} />
        <Fig label="WIP" value={money(f.wip)} note={f.overbilled ? `${gbp(f.overbilled)} overbilled` : undefined} />
        <Fig label="Final Cost" value={money(f.cost.final)} />
        <Fig label="Forecast Profit" value={money(f.forecast.profit)} note={f.forecast.margin === null ? undefined : percent(f.forecast.margin)} tone={f.forecast.profit !== null && f.forecast.profit < 0 ? "bad" : undefined} />
        <Fig label="Outstanding" value={gbp(f.billing.outstanding)} note={f.billing.overdue > 0 ? `${gbp(f.billing.overdue)} overdue` : undefined} tone={f.billing.overdue > 0 ? "bad" : undefined} />
      </dl>
      {f.risks[0] || f.missing[0] ? <p className="mt-3 text-xs text-muted-foreground">{f.risks[0]?.text ?? f.missing[0]}{f.risks.length + f.missing.length > 1 ? ` (+${f.risks.length + f.missing.length - 1} more)` : ""}</p> : null}
    </li>
  );
}
