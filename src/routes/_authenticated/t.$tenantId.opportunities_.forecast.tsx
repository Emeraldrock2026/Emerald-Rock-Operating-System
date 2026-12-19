import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { NotPermitted } from "@/components/app/not-permitted";
import { PageHeader } from "@/components/app/page-header";
import { RequireModule } from "@/components/app/require-module";
import { StageBadge } from "@/components/opportunities/parts";
import { friendlyError } from "@/lib/db-errors";
import { formatGBP } from "@/lib/domain/commercial";
import { formatDateGB } from "@/lib/domain/dates";
import { canSeeOpportunities } from "@/lib/domain/navigation";
import { PROJECT_STATUS_LABEL, type ProjectStatus } from "@/lib/domain/projects";
import { forecastFlags, forecastPeriods, formatHours, formatShare, MISSING_LABEL, monthViews, pipelineDemand, type Demand, type MonthView, type OpportunityRow, type WorkloadData } from "@/lib/domain/workload-forecast";
import { opportunitiesQuery, workloadForecastQuery } from "@/lib/opportunities-data";
import { clientsQuery } from "@/lib/projects-data";
import { useTenant } from "@/lib/use-tenant";

const TITLE = "Workload forecast — Emerald Rock OS";
const DESCRIPTION = "Six months of working capacity and booked hours set against the delivery hours and fees of open opportunities.";

export const Route = createFileRoute("/_authenticated/t/$tenantId/opportunities_/forecast")({
  head: () => ({
    meta: [
      { title: TITLE }, { name: "description", content: DESCRIPTION }, { property: "og:title", content: TITLE }, { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex" },
    ],
  }),
  component: () => (
    <RequireModule module="commercial">
      <ForecastPage />
    </RequireModule>
  ),
});

const CARD = "rounded-lg border border-border bg-card p-4 sm:p-5";
const H2 = "font-display text-lg font-bold text-foreground";
const NOTE = "text-sm text-muted-foreground";
const LABEL = "text-xs font-semibold uppercase tracking-wide text-muted-foreground";

function ForecastPage() {
  const { ctx } = useTenant();
  // Mirrors the database gate. Nothing is requested for anyone else.
  if (!canSeeOpportunities(ctx.access)) {
    return <NotPermitted title="The workload forecast needs commercial access">It shows fees, so it is only available to an Owner/Admin, or a Resource Manager who has been given commercial access, while Clients &amp; Projects is switched on.</NotPermitted>;
  }
  return <Loaded />;
}

function Loaded() {
  const { tenantId } = useTenant();
  const workload = useQuery(workloadForecastQuery(tenantId));
  const opps = useQuery(opportunitiesQuery(tenantId));
  const clients = useQuery(clientsQuery(tenantId));
  const back = <Link to="/t/$tenantId/opportunities" params={{ tenantId }} className="underline-offset-4 hover:underline">← Back to opportunities</Link>;
  const header = <PageHeader title="Workload forecast" description={back} />;
  const error = workload.error ?? opps.error ?? clients.error;
  if (error) return <div className="max-w-5xl">{header}<p role="alert" className="text-sm text-destructive">{friendlyError(error)}</p></div>;
  if (!workload.data || !opps.data || !clients.data) return <div className="max-w-5xl">{header}<p className={NOTE}>Loading the forecast…</p></div>;
  return <div className="max-w-5xl">{header}<Forecast tenantId={tenantId} data={workload.data} opportunities={opps.data} clientName={(id) => clients.data.find((c) => c.id === id)?.name ?? "Client"} /></div>;
}

const hours = (h: number | null) => (h === null ? "Not available" : formatHours(h));
/** A hours figure for opportunities: says how many are left out rather than showing a short total as complete. */
const leftOut = (n: number, what: string) => (n > 0 ? `${n} left out: no ${what}` : null);

function Forecast({ tenantId, data, opportunities, clientName }: { tenantId: string; data: WorkloadData; opportunities: Parameters<typeof pipelineDemand>[0]; clientName: (id: string) => string }) {
  const periods = useMemo(() => forecastPeriods(data.today), [data.today]);
  const demand = useMemo(() => pipelineDemand(opportunities, periods), [opportunities, periods]);
  const views = useMemo(() => monthViews(data, demand, periods), [data, demand, periods]);
  const flags = forecastFlags(data, demand, views);
  const closed = demand.excluded.won + demand.excluded.lost + demand.excluded.no_bid;
  const sum = (pick: (v: MonthView) => number | null) => (views.some((v) => pick(v) === null) ? null : views.reduce((a, v) => a + (pick(v) ?? 0), 0));
  const fix = (r: OpportunityRow) => (
    <Link to="/t/$tenantId/opportunities" params={{ tenantId }} search={{ open: r.opportunity.id }} className="font-medium underline underline-offset-4" aria-label={`Open ${r.opportunity.title} to ${r.spread.missing.length ? "add what is missing" : "review it"}`}>
      {r.spread.missing.length ? "Open to fix" : "Open"}
    </Link>
  );

  return (
    <div className="space-y-6">
      <section className={CARD} aria-label="About this forecast">
        <h2 className={H2}>{formatDateGB(data.today)} to {formatDateGB(data.to)}</h2>
        <p className={`mt-1 ${NOTE}`}>
          Hours your people can work, hours already booked in the planner, and what open opportunities would add. Read-only: nothing here books, plans or changes anything.
          Fees are the opportunity fees excluding VAT, spread over the delivery dates to show the size of the work. They are not invoices, revenue or cash.
        </p>
        <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Stat label="Working capacity" value={hours(sum((v) => v.capacity))} />
          <Stat label="Booked" value={hours(sum((v) => v.booked))} />
          <Stat label="Remaining" value={hours(sum((v) => v.remaining))} />
          <Stat label="Open opportunities, weighted" value={formatHours(demand.total.weightedHours)} note={`${formatHours(demand.total.allWonHours)} if all are won`} />
        </dl>
      </section>

      {flags.length ? (
        <section className="rounded-lg border p-4 text-sm text-warning-foreground sm:p-5" style={{ borderColor: "var(--warning)", background: "var(--warning-surface)" }} aria-label="What this forecast doesn't know">
          <h2 className="font-display text-base font-bold">What this forecast doesn't know</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5">{flags.map((f) => <li key={f}>{f}</li>)}</ul>
        </section>
      ) : null}

      <section aria-label="Month by month">
        <h2 className={H2}>Month by month</h2>
        <p className={`mt-1 ${NOTE}`}>Each month runs from its first to its last day; the first one starts today. Opportunity work is spread evenly over Mondays to Fridays between its delivery dates, and only the part inside each month is counted.</p>
        <ol className="mt-3 space-y-3">
          {views.map((v) => <MonthCard key={v.period.month} v={v} />)}
        </ol>
      </section>

      <section className={CARD} aria-label="Booked and secured work">
        <h2 className={H2}>Booked work and secured work not yet booked</h2>
        <div className={`mt-1 space-y-2 ${NOTE}`}>
          <p><span className="font-medium text-foreground">Booked</span> is work on won projects that already has people and days against it in the planner. It is in the months above.</p>
          <p><span className="font-medium text-foreground">Secured but not yet booked</span> is work you have won that nobody is booked on yet: each live project's budget hours, less approved hours already worked and hours booked from today. It has no dates until it is booked, so it is not in any month above, but it will use capacity too.</p>
        </div>
        <p className="mt-3 text-sm text-foreground">Secured but not yet booked: <span className="font-mono font-semibold">{formatHours(data.secured.unallocated_hours)}</span> across {data.secured.projects - data.secured.without_budget} live {data.secured.projects - data.secured.without_budget === 1 ? "project" : "projects"} with budget hours{data.secured.without_budget ? `; unknown for ${data.secured.without_budget} without` : ""}.</p>
        {data.secured.list.length ? (
          <ul className="mt-3 divide-y divide-border">
            {data.secured.list.map((p) => (
              <li key={p.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 py-2.5 text-sm">
                <div className="min-w-0">
                  <Link to="/t/$tenantId/projects/$projectId" params={{ tenantId, projectId: p.id }} className="break-words font-medium text-foreground underline underline-offset-4">{p.name}</Link>
                  <p className="break-all font-mono text-xs text-muted-foreground">{p.reference} · {PROJECT_STATUS_LABEL[p.status as ProjectStatus] ?? p.status}</p>
                  <p className="text-xs text-muted-foreground">{p.budget_hours === null ? "No budget hours entered" : `Budget ${formatHours(p.budget_hours)} · worked ${p.worked_hours === null ? "unknown" : formatHours(p.worked_hours)} · booked from today ${p.booked_hours === null ? "unknown" : formatHours(p.booked_hours)}`}</p>
                </div>
                <p className="shrink-0 text-right font-mono font-semibold text-foreground">{p.unallocated_hours === null ? "Unknown" : formatHours(p.unallocated_hours)}</p>
              </li>
            ))}
          </ul>
        ) : <p className={`mt-2 ${NOTE}`}>{data.secured.projects ? "Every live project with budget hours is fully worked or booked." : "There are no live projects."}</p>}
      </section>

      <section className={CARD} aria-label="Open opportunities in this forecast">
        <h2 className={H2}>Open opportunities in this forecast</h2>
        <p className={`mt-1 ${NOTE}`}>
          {demand.open} open. {closed ? `${closed} won, lost or no-bid ${closed === 1 ? "is" : "are"} left out: won work is already a project, so counting it here would count it twice.` : "Won, lost and no-bid opportunities are always left out."}
          {" "}Figures come from each opportunity as it stands, not from proposal revisions.
        </p>
        {demand.rows.length ? (
          <ul className="mt-3 divide-y divide-border">
            {demand.rows.map((r) => {
              const o = r.opportunity;
              return (
                <li key={o.id} className="py-3 text-sm" aria-label={o.title}>
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                    <div className="min-w-0">
                      <p className="break-words font-medium text-foreground">{o.title}</p>
                      <p className="break-words text-xs text-muted-foreground">{clientName(o.client_id)}</p>
                    </div>
                    <StageBadge stage={o.stage} />
                  </div>
                  <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-4">
                    <Small label="Delivery" value={o.delivery_start && o.delivery_end ? `${formatDateGB(o.delivery_start)} to ${formatDateGB(o.delivery_end)}` : "Not entered"} />
                    <Small label="Estimated hours" value={o.estimated_hours === null ? "Not entered" : formatHours(o.estimated_hours)} />
                    <Small label="Fee excluding VAT" value={o.fee === null ? "Not entered" : formatGBP(o.fee)} />
                    <Small label="Win probability" value={o.win_probability === null ? "Not entered" : `${o.win_probability}%`} />
                  </dl>
                  <p className="mt-2 text-xs text-muted-foreground">
                    {r.inWindow === null ? "Not placed in any month: its delivery dates are missing, the wrong way round or cover no weekday."
                      : r.inWindow === 0 ? "None of its delivery falls in these six months."
                      : `${formatShare(r.inWindow)} of its delivery falls in these six months${r.spread.before > 0 ? `, ${formatShare(r.spread.before)} before today` : ""}${r.spread.after > 0 ? `, ${formatShare(r.spread.after)} after` : ""}. Weighted here: ${r.weightedHours === null ? "hours unknown" : formatHours(r.weightedHours)}, ${r.weightedFee === null ? "fee unknown" : formatGBP(r.weightedFee)}.`}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                    {r.spread.missing.length ? <span className="text-xs font-medium text-foreground">Missing: {r.spread.missing.map((m) => MISSING_LABEL[m].toLowerCase()).join(", ")}</span> : null}
                    {fix(r)}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : <p className={`mt-3 ${NOTE}`}>There are no open opportunities, so the forecast shows capacity and bookings only.</p>}
      </section>
    </div>
  );
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="min-w-0">
      <dt className={LABEL}>{label}</dt>
      <dd className="mt-1 break-words font-display text-xl font-bold tabular-nums text-foreground">{value}</dd>
      {note ? <p className="text-xs text-muted-foreground">{note}</p> : null}
    </div>
  );
}
function Small({ label, value }: { label: string; value: string }) {
  return <div className="min-w-0"><dt className="text-muted-foreground">{label}</dt><dd className={`break-words ${value === "Not entered" ? "font-medium text-foreground" : "text-foreground"}`}>{value}</dd></div>;
}

function Figure({ label, value, note, tone }: { label: string; value: string; note?: string | null; tone?: "short" | undefined }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={`font-mono text-sm font-semibold tabular-nums ${tone === "short" ? "text-destructive" : "text-foreground"}`}>{value}</dd>
      {note ? <p className="text-xs text-muted-foreground">{note}</p> : null}
    </div>
  );
}
const after = (h: number | null) => (h === null ? "Not available" : h < 0 ? `${formatHours(-h)} short` : `${formatHours(h)} spare`);
const tone = (h: number | null) => (h !== null && h < 0 ? "short" as const : undefined);
const gaps = (d: Demand, weighted: boolean) => [leftOut(d.hoursUnknown, "estimated hours"), weighted ? leftOut(d.probabilityUnknown, "win probability") : null].filter(Boolean).join("; ") || null;

function MonthCard({ v }: { v: MonthView }) {
  const d = v.demand;
  const lost = v.capacity === null ? null : [v.closure ? `${formatHours(v.closure)} closures` : null, v.leave ? `${formatHours(v.leave)} approved leave` : null].filter(Boolean).join(", ");
  return (
    <li className={CARD} aria-label={v.period.label}>
      <h3 className="font-display text-base font-bold text-foreground">{v.period.label}</h3>
      <p className="text-xs text-muted-foreground">{formatDateGB(v.period.from)} to {formatDateGB(v.period.to)}{v.period.partial ? " · part month" : ""}</p>
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
        <Figure label="Working capacity" value={hours(v.capacity)} note={lost ? `After ${lost}` : null} />
        <Figure label="Booked" value={hours(v.booked)} note={v.clash ? `${formatHours(v.clash)} more is on leave or closure days` : null} />
        <Figure label="Remaining" value={v.remaining === null ? "Not available" : v.remaining < 0 ? `${formatHours(-v.remaining)} over-booked` : formatHours(v.remaining)} tone={tone(v.remaining)} />
      </dl>
      <div className="mt-3 border-t border-border pt-3">
        <p className={LABEL}>Open opportunities{d.count ? ` (${d.count})` : ""}</p>
        {d.count ? (
          <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
            <Figure label="Weighted hours" value={formatHours(d.weightedHours)} note={gaps(d, true)} />
            <Figure label="Weighted fee excl. VAT" value={formatGBP(d.weightedFee)} note={[leftOut(d.feeUnknown, "fee"), leftOut(d.probabilityUnknown, "win probability")].filter(Boolean).join("; ") || null} />
            <Figure label="After weighted hours" value={after(v.afterWeighted)} tone={tone(v.afterWeighted)} />
            <Figure label="Hours if all are won" value={formatHours(d.allWonHours)} note={gaps(d, false)} />
            <Figure label="Fee if all are won, excl. VAT" value={formatGBP(d.allWonFee)} note={leftOut(d.feeUnknown, "fee")} />
            <Figure label="After all are won" value={after(v.afterAllWon)} tone={tone(v.afterAllWon)} />
          </dl>
        ) : <p className="mt-1 text-sm text-muted-foreground">No dated open opportunity has delivery in this month.</p>}
      </div>
    </li>
  );
}
