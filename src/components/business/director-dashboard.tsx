import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo, type ReactNode } from "react";
import { StatusBadge } from "@/components/app/status-badge";
import { HEAD } from "@/components/finance/cash-parts";
import { approvalSummaryQuery } from "@/lib/approvals-data";
import { cashPositionQuery } from "@/lib/cash-data";
import { friendlyError } from "@/lib/db-errors";
import { keyDatesDueQuery } from "@/lib/director-data";
import { buildCashForecast, WEEKS } from "@/lib/domain/cash-flow";
import { addDays, formatDateGB, todayIn, isDateOnly } from "@/lib/domain/dates";
import { capacityAhead, cashHeadline, DEADLINE_DAYS, DEADLINE_LABEL, openPipeline, outstandingApprovals, periodText, rankProjects, SECURED_DEFINITION, SECURED_GROUP_LABEL, securedSplit, securedWork, upcomingDeadlines, type RiskState } from "@/lib/domain/director";
import { monthKey, monthLabel, teamUtilisation } from "@/lib/domain/finance-forecast";
import { gbp } from "@/lib/domain/invoice-money";
import { unallocatedHours } from "@/lib/domain/labour-control";
import { canSeeApprovals, canSeeOpportunities } from "@/lib/domain/navigation";
import { can } from "@/lib/domain/permissions";
import { forecastKnown, percent, portfolio, projectFinancials, shownTotal } from "@/lib/domain/project-financials";
import { forecastPeriods, formatHours, monthViews, pipelineDemand } from "@/lib/domain/workload-forecast";
import { expenseInboxQuery } from "@/lib/expenses-data";
import { utilisationQuery } from "@/lib/finance-data";
import { opportunitiesQuery, workloadForecastQuery } from "@/lib/opportunities-data";
import { projectFinancialsQuery } from "@/lib/project-financials-data";
import { clientsQuery, projectsQuery } from "@/lib/projects-data";
import { useTenant } from "@/lib/use-tenant";

const money = (n: number | null, missing = "Withheld") => (n === null ? missing : gbp(n));
const hours = (n: number | null, missing = "Not available") => (n === null ? missing : formatHours(n));
const pct = (n: number | null) => (n === null ? "Not available" : `${n.toLocaleString("en-GB", { maximumFractionDigits: 1 })}%`);
const LINK = "font-semibold text-primary underline-offset-2 hover:underline";
const BADGE: Record<RiskState, { tone: "ok" | "pending" | "paused" | "off"; text: string }> = { risk: { tone: "off", text: "At risk" }, watch: { tone: "paused", text: "Watch" }, incomplete: { tone: "pending", text: "Incomplete" }, clear: { tone: "ok", text: "On track" } };

function Fig({ label, value, note, strong, tone }: { label: string; value: string; note?: string | undefined; strong?: boolean; tone?: "bad" | undefined }) {
  return (
    <div className="min-w-0">
      <dt className={HEAD}>{label}</dt>
      <dd className={`mt-1 tabular-nums ${strong ? "font-display text-2xl font-bold" : "text-sm font-medium"} ${tone === "bad" ? "text-destructive" : "text-foreground"}`}>{value}</dd>
      {note ? <dd className="mt-0.5 text-xs text-muted-foreground">{note}</dd> : null}
    </div>
  );
}

type Load = { isLoading: boolean; error: unknown };
/** One topic: what it covers and in which units, its figures, what is missing, and where to go next. A failed read says so; it never shows a nought. */
function Card({ title, basis, loads, links, notes, children, wide }: { title: string; basis: string; loads: Load[]; links: ReactNode; notes?: string[]; children: ReactNode; wide?: boolean }) {
  const error = loads.find((l) => l.error)?.error;
  return (
    <section aria-label={title} className={`flex min-w-0 flex-col gap-3 rounded-lg border border-border bg-card p-4 shadow-card sm:p-5 ${wide ? "md:col-span-2" : ""}`}>
      <div>
        <h3 className="font-display text-base font-bold text-foreground">{title}</h3>
        <p className="mt-0.5 text-xs text-muted-foreground">{basis}</p>
      </div>
      {error ? <p role="alert" className="text-sm text-destructive">This didn't load, so no figure is shown. {friendlyError(error)}</p> : loads.some((l) => l.isLoading) ? <p className="text-sm text-muted-foreground">Loading…</p> : children}
      {!error && notes?.length ? <ul aria-label={`${title}: missing or left out`} className="list-disc space-y-1 pl-5 text-xs text-muted-foreground">{notes.map((n) => <li key={n}>{n}</li>)}</ul> : null}
      <p className="mt-auto flex flex-wrap gap-x-4 gap-y-1 pt-1 text-sm">{links}</p>
    </section>
  );
}
const GRID = "grid grid-cols-2 gap-x-4 gap-y-4";

/**
 * Director's business dashboard. Shown only to an Owner/Admin with Commercial on (the caller checks canSeeFinance; the database
 * refuses every finance read for anyone else). Every figure comes from the same rules as the screen it links to.
 */
export function DirectorDashboard() {
  const { ctx, tenantId } = useTenant();
  const access = ctx.access;
  const bd = canSeeOpportunities(access);
  const today = todayIn(ctx.tenant?.timezone ?? "Europe/London");
  const month = monthKey(today);

  const fin = useQuery(projectFinancialsQuery(tenantId));
  const cash = useQuery(cashPositionQuery(tenantId));
  const opps = useQuery({ ...opportunitiesQuery(tenantId), enabled: bd });
  const work = useQuery({ ...workloadForecastQuery(tenantId), enabled: bd });
  const util = useQuery(utilisationQuery(tenantId, month));
  const appr = useQuery(approvalSummaryQuery(tenantId));
  const expensesOn = !!access && can(access, "time.approve");
  const exp = useQuery({ ...expenseInboxQuery(tenantId), enabled: expensesOn });
  const dates = useQuery(keyDatesDueQuery(tenantId, addDays(today, DEADLINE_DAYS)));
  const projects = useQuery(projectsQuery(tenantId));
  const clients = useQuery({ ...clientsQuery(tenantId), enabled: bd });

  const rows = useMemo(() => fin.data?.projects.map((p) => ({ facts: p, fin: projectFinancials(p) })) ?? null, [fin.data]);
  const asAt = fin.data?.today || today;
  const total = rows && fin.data ? portfolio(rows, fin.data.unlinked) : null;
  const secured = rows ? securedWork(rows) : null;
  const securedShown = shownTotal({ total: secured?.remaining ?? 0, known: secured?.counted ?? 0, unknown: (secured?.live ?? 0) - (secured?.counted ?? 0) }, "live projects");
  const split = rows ? securedSplit(rows) : null;
  const unbooked = rows ? unallocatedHours(rows) : null;
  const ranked = rows ? rankProjects(rows) : [];
  // A cash reply without its date cannot be laid out in weeks; show cash as unavailable rather than failing the whole page.
  const forecast = cash.data && isDateOnly(cash.data.today) ? buildCashForecast(cash.data) : null;
  const ch = forecast ? cashHeadline(forecast) : null;
  const pipe = opps.data ? openPipeline(opps.data, asAt) : null;
  const ahead = useMemo(() => {
    if (!work.data || !opps.data) return null;
    const periods = forecastPeriods(work.data.today);
    const demand = pipelineDemand(opps.data.filter((o) => o.project_id === null), periods);
    return capacityAhead(monthViews(work.data, demand, periods), demand.total.weightedHours);
  }, [work.data, opps.data]);
  const team = util.data ? teamUtilisation(util.data.people) : null;
  const out = outstandingApprovals(appr.data ?? null, expensesOn && exp.data ? exp.data.length : null, rows);
  const names = new Map((projects.data ?? []).map((p) => [p.id, { label: `${p.reference} ${p.name}`, status: p.status as string }]));
  const clientName = (id: string) => clients.data?.find((c) => c.id === id)?.name ?? "";
  const due = upcomingDeadlines(asAt, opps.data ?? null, cash.data?.open_invoices ?? null, dates.data ? dates.data.map((d) => ({ ...d, project: names.get(d.project_id)?.label ?? "", status: names.get(d.project_id)?.status ?? null })) : null, clientName);

  const attention: { text: string; link: ReactNode }[] = [];
  const fl = (view: "dashboard" | "cash" | "utilisation" | "forecast" | "pnl", text: string) => <Link to="/t/$tenantId/finance" params={{ tenantId }} search={{ view }} className={LINK}>{text}</Link>;
  if (total?.highRisk) attention.push({ text: `${total.highRisk} ${total.highRisk === 1 ? "project is" : "projects are"} at risk on cost, hours or forecast profit.`, link: fl("dashboard", "Project financials") });
  if (total && total.overbilled.total > 0) attention.push({ text: `${gbp(total.overbilled.total)}${total.overbilled.unknown ? " or more" : ""} has been invoiced ahead of what is earned.`, link: fl("dashboard", "Project financials") });
  if (forecast && forecast.overdue > 0) attention.push({ text: `${gbp(forecast.overdue)} incl. VAT is overdue on ${forecast.overdueCount} ${forecast.overdueCount === 1 ? "invoice" : "invoices"}.`, link: fl("cash", "Cash flow") });
  if (ch?.state === "negative" && ch.lowest) attention.push({ text: `The forecast bank balance falls to ${gbp(ch.lowest.amount)} in the week of ${formatDateGB(ch.lowest.week)}.`, link: fl("cash", "Cash flow") });
  else if (ch?.state === "below_reserve" && ch.lowest) attention.push({ text: `The forecast bank balance falls ${gbp(-(ch.headroom ?? 0))} below the reserve${ch.firstBelow ? `, first in the week of ${formatDateGB(ch.firstBelow)}` : ""}.`, link: fl("cash", "Cash flow") });
  if (ahead?.short.length) attention.push({ text: `More hours are booked than there is capacity in ${ahead.short.join(", ")}.`, link: <Link to="/t/$tenantId/opportunities/forecast" params={{ tenantId }} className={LINK}>Workload Forecast</Link> });
  if (total && total.blocked.hours > 0) attention.push({ text: `${formatHours(total.blocked.hours)} of planner bookings on ${total.blocked.projects} ${total.blocked.projects === 1 ? "project" : "projects"} fall on closure days or approved leave.`, link: <Link to="/t/$tenantId/planner" params={{ tenantId }} className={LINK}>Planner</Link> });
  if (total && total.uncountedExtra.count > 0) attention.push({ text: `${gbp(total.uncountedExtra.amount)} of agreed charges for approved extra work is in no earned or WIP figure.`, link: fl("dashboard", "Project financials") });
  if (due.overdue) attention.push({ text: `${due.overdue} ${due.overdue === 1 ? "deadline has" : "deadlines have"} passed without being closed.`, link: <a href="#director-deadlines" className={LINK}>Deadlines</a> });

  return (
    <section aria-labelledby="director-heading" className="mb-8 space-y-4">
      <div>
        <h2 id="director-heading" className="font-display text-xl font-bold text-foreground">Director Overview</h2>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">As at {formatDateGB(asAt)}, in pounds sterling. Fees, earned value, costs and pipeline exclude VAT; invoices and cash include it. Management figures for Owner/Admins only: earned value and WIP are not invoices, and invoiced amounts are not income received. A figure that can't be worked out is withheld, never shown as nought.</p>
      </div>

      {attention.length ? (
        <section aria-label="Needs attention" className="rounded-lg border border-warning/40 bg-warning-surface p-4 text-sm text-warning-foreground">
          <h3 className="font-semibold">Needs Attention</h3>
          <ul className="mt-1 list-disc space-y-1 pl-5">{attention.map((a) => <li key={a.text}>{a.text} {a.link}</li>)}</ul>
        </section>
      ) : null}

      <div className="grid gap-4 md:grid-cols-2">
        <Card title="Projects, WIP and margin" basis={`All projects with financial records, to date. Excl. VAT.`} loads={[fin]} notes={total?.warnings ?? []}
          links={<>{fl("dashboard", "Project financials and WIP")}{fl("pnl", "Profit & Loss (Xero)")}<Link to="/t/$tenantId/finance" params={{ tenantId }} search={{ view: "fees" }} className={LINK}>Fees And Variations</Link></>}>
          {total ? (
            <dl className={GRID}>
              <Fig label="Work In Progress" value={shownTotal(total.wip).value} strong note={shownTotal(total.wip).note ?? "Earned, not yet invoiced"} />
              <Fig label="Overbilling" value={shownTotal(total.overbilled).value} strong tone={total.overbilled.total > 0 ? "bad" : undefined} note={shownTotal(total.overbilled).note ?? "Invoiced ahead of earned; not netted off WIP"} />
              <Fig label="Forecast Profit" value={shownTotal(forecastKnown(total.forecast, "profit")).value} tone={total.forecast.excluded === 0 && total.forecast.profit !== null && total.forecast.profit < 0 ? "bad" : undefined} note={shownTotal(forecastKnown(total.forecast, "profit")).note ?? "Every project has complete inputs"} />
              <Fig label={total.forecast.excluded ? "Margin, complete projects only" : "Weighted Margin"} value={percent(total.forecast.margin)} note={total.forecast.excluded ? `${total.forecast.projects} of ${total.projects} projects; total profit over total income` : "Total profit over total income, not an average"} />
              <Fig label="Earned To Date" value={shownTotal(total.earned).value} note={shownTotal(total.earned).note ?? undefined} />
              <Fig label="Projects At Risk" value={`${total.highRisk} of ${total.projects}`} tone={total.highRisk ? "bad" : undefined} />
            </dl>
          ) : null}
        </Card>

        <Card title="Secured Work And Open Opportunities" basis="Remaining secured fee to date, beside open opportunities. Excl. VAT. The two are never added together." loads={bd ? [fin, opps] : [fin]}
          notes={[...(secured && secured.noFee ? [`${secured.noFee} live ${secured.noFee === 1 ? "project has" : "projects have"} no agreed fee and ${secured.noFee === 1 ? "is" : "are"} left out of secured work.`] : []),
            ...(secured && secured.earnedUnknown ? [`${secured.earnedUnknown} live ${secured.earnedUnknown === 1 ? "project has" : "projects have"} no earned value yet and ${secured.earnedUnknown === 1 ? "is" : "are"} left out of secured work.`] : []),
            ...(pipe?.notes ?? []), ...(bd ? [] : ["Opportunities are not switched on for this business, so no pipeline figure is shown."])]}
          links={<>{bd ? <Link to="/t/$tenantId/opportunities" params={{ tenantId }} className={LINK}>Pipeline</Link> : null}{fl("dashboard", "Project financials and WIP")}</>}>
          {secured ? (
            <>
              <dl className={GRID}>
                <Fig label="Remaining Secured Work" value={securedShown.value} strong note={securedShown.note ?? `${secured.live} live ${secured.live === 1 ? "project" : "projects"}`} />
                <Fig label="Weighted Open Opportunities" value={pipe ? gbp(pipe.summary.weighted) : "Not available"} strong note={pipe ? `${pipe.summary.open} open, fee × win probability` : undefined} />
                <Fig label={securedShown.complete ? "Revised fees, live projects" : "Revised fees, known projects"} value={secured.counted ? gbp(secured.fee) : "Withheld"} note={secured.counted ? `${gbp(secured.earned)} earned to date on ${secured.counted === 1 ? "it" : `those ${secured.counted}`}` : undefined} />
                <Fig label="Open Opportunities At Full Fee" value={pipe ? gbp(pipe.summary.gross) : "Not available"} note={pipe ? "If every one were won; not a forecast" : undefined} />
              </dl>
              {split ? (
                <div aria-label="Secured work by how firm it is" className="border-t pt-3">
                  <p className="text-xs font-semibold text-foreground">The Same Secured Work, By How Firm It Is</p>
                  <dl className={`${GRID} mt-2`}>
                    {(["supported", "at_risk", "awaiting", "on_hold"] as const).map((g) => { const w = split[g]; return (
                      <Fig key={g} label={SECURED_GROUP_LABEL[g]} value={w.live === 0 ? "None" : w.counted === w.live ? gbp(w.remaining) : "Withheld"}
                        note={w.live === 0 ? undefined : w.counted === w.live ? `${w.live} ${w.live === 1 ? "project" : "projects"}` : `${w.counted ? `${gbp(w.remaining)} known for ${w.counted} of ${w.live}` : `Unknown for ${w.live}`}`} />); })}
                  </dl>
                  <p className="mt-2 text-xs text-muted-foreground">Each live project is in one group only, so the four make up the total above and nothing is counted twice. Draft projects are set up but not yet started; open opportunities are in none of them.</p>
                </div>
              ) : null}
              {unbooked ? (
                <div aria-label="Secured hours not yet booked" className="border-t pt-3">
                  <dl className={GRID}>
                    <Fig label="Secured Hours Not Yet Booked" value={unbooked.counted === 0 && unbooked.live > 0 ? "Not available" : hours(unbooked.hours)} strong
                      note={`Revised hours less approved time and usable bookings from today, on ${unbooked.counted} of ${unbooked.live} live ${unbooked.live === 1 ? "project" : "projects"}`} />
                    <Fig label="Missing Or Unusable" value={`${unbooked.noBudget} with no revised hours`} tone={unbooked.noBudget ? "bad" : undefined}
                      note={`${hours(unbooked.clash)} of bookings on closure or leave days${unbooked.overbooked ? ` · ${hours(unbooked.overbooked)} booked beyond hours left` : ""}${unbooked.timeOff ? ` · ${unbooked.timeOff} unknown with Timesheets off` : ""}`} />
                  </dl>
                  <p className="mt-2 text-xs text-muted-foreground">These hours have no dates until they are booked, so they are not spread across months here.</p>
                </div>
              ) : null}
              <p className="text-xs text-muted-foreground"><span className="font-semibold text-foreground">Remaining secured work:</span> {SECURED_DEFINITION} Won opportunities are counted once, as projects in secured work.</p>
            </>
          ) : null}
        </Card>

        <Card title="Invoices Outstanding" basis={`Invoices recorded as issued, as at ${formatDateGB(asAt)}. Gross, incl. VAT. Drafts are not included.`} loads={[cash, fin]}
          notes={[...(fin.data && fin.data.unlinked.count ? [`${fin.data.unlinked.count} ${fin.data.unlinked.count === 1 ? "invoice recorded by hand has" : "invoices recorded by hand have"} no draft behind ${fin.data.unlinked.count === 1 ? "it" : "them"} (${gbp(fin.data.unlinked.outstanding)} outstanding), so ${fin.data.unlinked.count === 1 ? "it belongs" : "they belong"} to no project.`] : []),
            ...(forecast && forecast.xeroOwed > 0 ? [`${gbp(forecast.xeroOwed)} of chosen Xero balances is followed in the cash forecast and is not part of these figures.`] : [])]}
          links={fl("cash", "Cash flow and payments")}>
          {forecast ? (
            <dl className={GRID}>
              <Fig label="Outstanding" value={gbp(forecast.owed)} strong note={forecast.partPaidCount ? `${forecast.partPaidCount} part paid` : undefined} />
              <Fig label="Overdue" value={gbp(forecast.overdue)} strong tone={forecast.overdue > 0 ? "bad" : undefined} note={`${forecast.overdueCount} ${forecast.overdueCount === 1 ? "invoice" : "invoices"} past the due date`} />
              <Fig label="On drafts, not issued" value={total ? gbp(total.draftsNet) : "Withheld"} note="Excl. VAT; internal only" />
              <Fig label="Received On Project Invoices" value={total ? gbp(total.received) : "Withheld"} note={total ? `Of ${gbp(total.grossIssued)} invoiced, incl. VAT` : undefined} />
            </dl>
          ) : null}
        </Card>

        <Card title="Cash Forecast" basis={forecast ? `${WEEKS} weeks, ${periodText(forecast.today, forecast.horizonEnd)}. Bank balance in pounds; only the balance, payments and invoices you entered.` : `${WEEKS} weeks from today.`} loads={[cash]} notes={ch?.missing ?? []}
          links={fl("cash", "Cash flow and payments")}>
          {ch ? (
            <dl className={GRID}>
              <Fig label="Lowest Forecast Balance" value={money(ch.lowest?.amount ?? null)} strong tone={ch.state === "negative" || ch.state === "below_reserve" ? "bad" : undefined}
                note={ch.lowest ? (ch.lowest.today ? "Today's balance is the lowest point" : `Week of ${formatDateGB(ch.lowest.week)}`) : "No opening balance entered"} />
              <Fig label="Against The Reserve" value={ch.headroom === null ? (ch.reserve === null ? "No reserve set" : "Withheld") : ch.headroom < 0 ? `${gbp(-ch.headroom)} below` : `${gbp(ch.headroom)} above`} strong tone={ch.headroom !== null && ch.headroom < 0 ? "bad" : undefined}
                note={ch.reserve === null ? undefined : `Reserve ${gbp(ch.reserve)}${ch.firstBelow ? `; first below in the week of ${formatDateGB(ch.firstBelow)}` : ""}`} />
              <Fig label="Balance Today" value={money(ch.balanceToday)} note={cash.data?.opening ? `From the balance entered for ${formatDateGB(cash.data.opening.balance_date)}` : undefined} />
              <Fig label="Expected After These Weeks" value={forecast ? gbp(forecast.laterIn) : "Withheld"} note={forecast ? `In; ${gbp(forecast.laterOut)} out` : undefined} />
            </dl>
          ) : null}
        </Card>

        <Card title="Utilisation And Forward Capacity" basis={`${monthLabel(month)} utilisation; capacity ${ahead ? periodText(ahead.from, ahead.to) : "over the next six months"}. Hours.`} loads={bd ? [util, work, opps] : [util]}
          notes={[...(team && team.unknownCapacityPeople ? [`${team.unknownCapacityPeople} ${team.unknownCapacityPeople === 1 ? "person has" : "people have"} days with no working hours set, so capacity is understated.`] : []),
            ...(util.data && !util.data.time_enabled ? ["Timesheets is switched off, so chargeable utilisation is not available."] : []),
            ...(util.data && !util.data.planner_enabled ? ["Resource Planning is switched off, so planned hours are not available."] : []),
            ...(ahead && ahead.clash ? [`${formatHours(ahead.clash)} of bookings fall on closure days or approved leave and are not counted as booked.`] : []),
            ...(ahead && ahead.hoursUnknown ? [`Some open opportunities have no estimated hours and add nothing to the weighted hours.`] : []),
            ...(bd ? [] : ["Opportunities are not switched on, so forward capacity is not shown."])]}
          links={<>{fl("utilisation", "Utilisation")}{bd ? <Link to="/t/$tenantId/opportunities/forecast" params={{ tenantId }} className={LINK}>Workload Forecast</Link> : null}{fl("forecast", "Forecast and hiring scenario")}</>}>
          {team ? (
            <dl className={GRID}>
              <Fig label="Chargeable Utilisation" value={pct(team.chargeablePct)} strong note={team.chargeable === null ? undefined : `${formatHours(team.chargeable)} approved of ${formatHours(team.availableElapsed)} available to yesterday`} />
              <Fig label="Planned This Month" value={pct(team.plannedPct)} strong note={team.planned === null ? undefined : `${formatHours(team.planned)} of ${formatHours(team.available)} available`} />
              <Fig label="Capacity Not Yet Booked" value={hours(ahead?.remaining ?? null)} tone={ahead && ahead.remaining !== null && ahead.remaining < 0 ? "bad" : undefined} note={ahead && ahead.capacity !== null && ahead.booked !== null ? `${formatHours(ahead.booked)} booked of ${formatHours(ahead.capacity)}` : undefined} />
              <Fig label="After Weighted Opportunities" value={hours(ahead?.afterWeighted ?? null)} tone={ahead && ahead.afterWeighted !== null && ahead.afterWeighted < 0 ? "bad" : undefined} note={ahead ? `${formatHours(ahead.weightedHours)} weighted opportunity hours` : undefined} />
            </dl>
          ) : null}
        </Card>

        <Card title="Approvals Waiting" basis="Waiting now. Counts." loads={[appr]} notes={[...(out.timesheets === null && appr.data ? ["Timesheets is switched off, so no timesheet count is shown."] : [])]}
          links={<>{canSeeApprovals(access, appr.data?.approver ?? false) ? <Link to="/t/$tenantId/approvals" params={{ tenantId }} className={LINK}>Approvals</Link> : null}{expensesOn ? <Link to="/t/$tenantId/time" params={{ tenantId }} search={{ view: "expenses" }} className={LINK}>Expenses</Link> : null}<Link to="/t/$tenantId/finance" params={{ tenantId }} search={{ view: "fees" }} className={LINK}>Fees And Variations</Link></>}>
          <dl className={GRID}>
            <Fig label="Timesheets" value={out.timesheets === null ? "Not available" : String(out.timesheets)} strong />
            <Fig label="Leave Requests" value={out.leave === null ? "Not available" : String(out.leave)} strong />
            <Fig label="Expenses" value={out.expenses === null ? (exp.error ? "Didn't load" : exp.isLoading && expensesOn ? "Loading…" : "Not available") : String(out.expenses)} />
            <Fig label="Additional Scope Requests" value={out.variations === null ? "Not available" : String(out.variations)} note="Not yet approved by the client; not in any fee" />
          </dl>
        </Card>

        <Card wide title="Upcoming Deadlines" basis={`Due ${periodText(asAt, due.to)}, and earlier dates still open. Overdue invoices are in Invoices outstanding.`} loads={[dates, projects]}
          notes={[...(bd && opps.error ? ["Opportunity dates didn't load and are not listed."] : []), ...(cash.error ? ["Invoice due dates didn't load and are not listed."] : [])]}
          links={<>{bd ? <Link to="/t/$tenantId/opportunities" params={{ tenantId }} search={{ due: "week" }} className={LINK}>Opportunities Due This Week</Link> : null}<Link to="/t/$tenantId/projects" params={{ tenantId }} className={LINK}>Projects</Link></>}>
          <div id="director-deadlines">
            {!due.items.length ? <p className="text-sm text-muted-foreground">Nothing is due in the next {DEADLINE_DAYS} days in the sources listed.</p> : (
              <ul aria-label="Deadlines" className="divide-y divide-border">
                {due.items.slice(0, 12).map((d) => (
                  <li key={d.key} className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3 py-2 text-sm sm:grid-cols-[5.5rem_9rem_minmax(0,1fr)]">
                    <span className={`tabular-nums ${d.overdue ? "font-semibold text-destructive" : "text-foreground"}`}>{formatDateGB(d.date)}</span>
                    <span className="text-xs text-muted-foreground sm:text-sm">{DEADLINE_LABEL[d.kind]}{d.overdue ? " · overdue" : ""}</span>
                    <span className="col-span-2 min-w-0 text-foreground sm:col-span-1">{d.projectId ? <Link to="/t/$tenantId/projects/$projectId" params={{ tenantId, projectId: d.projectId }} className="underline-offset-2 hover:underline">{d.text}</Link> : d.text}</span>
                  </li>
                ))}
              </ul>
            )}
            {due.items.length > 12 ? <p className="mt-2 text-xs text-muted-foreground">{due.items.length - 12} more not shown.</p> : null}
          </div>
        </Card>
      </div>

      <section aria-label="Projects ranked by risk" className="space-y-3">
        <div>
          <h3 className="font-display text-base font-bold text-foreground">Projects Ranked By Risk</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">Most at risk first: cost, hours or forecast-profit risks, then items to watch, then missing information. Excl. VAT except outstanding.</p>
        </div>
        {fin.isLoading ? <p className="text-sm text-muted-foreground">Loading…</p> : fin.error ? <p role="alert" className="text-sm text-destructive">{friendlyError(fin.error)}</p> : !ranked.length ? (
          <p className="rounded-lg border border-dashed border-border bg-card p-5 text-sm text-muted-foreground">No project has a fee, approved time, expenses or invoices yet.</p>
        ) : (
          <ol className="space-y-2">
            {ranked.slice(0, 10).map((r, i) => (
              <li key={r.facts.project_id} className="rounded-lg border border-border bg-card p-4">
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                  <div className="min-w-0">
                    <p className={HEAD}>{i + 1} · {r.facts.client_name ?? "No client"} · {r.fin.basisText}</p>
                    <h4 className="truncate font-semibold text-foreground">
                      <Link to="/t/$tenantId/finance" params={{ tenantId }} search={{ view: "dashboard", project: r.facts.project_id }} className="underline-offset-2 hover:underline" aria-label={`Open financials for ${r.facts.reference} ${r.facts.name}`}>{r.facts.reference} {r.facts.name}</Link>
                    </h4>
                  </div>
                  <StatusBadge tone={BADGE[r.state].tone}>{BADGE[r.state].text}</StatusBadge>
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
                  <Fig label="Forecast Margin" value={percent(r.fin.forecast.margin)} tone={r.fin.forecast.profit !== null && r.fin.forecast.profit < 0 ? "bad" : undefined} note={r.fin.forecast.profit === null ? undefined : `${gbp(r.fin.forecast.profit)} profit`} />
                  <Fig label="WIP" value={money(r.fin.wip)} note={r.fin.overbilled ? `${gbp(r.fin.overbilled)} overbilled` : undefined} />
                  <Fig label="Remaining Fee" value={r.fin.fee.revised === null ? "No fee set" : r.fin.earned.value === null ? "Withheld" : gbp(Math.max(0, Math.round((r.fin.fee.revised - r.fin.earned.value) * 100) / 100))} note={r.fin.fee.revised === null ? undefined : `Of ${gbp(r.fin.fee.revised)} revised`} />
                  <Fig label="Outstanding" value={gbp(r.fin.billing.outstanding)} tone={r.fin.billing.overdue > 0 ? "bad" : undefined} note={r.fin.billing.overdue > 0 ? `${gbp(r.fin.billing.overdue)} overdue, incl. VAT` : "Incl. VAT"} />
                </dl>
                {r.headline ? <p className="mt-3 text-xs text-muted-foreground">{r.headline}{r.fin.risks.length + r.fin.missing.length > 1 ? ` (+${r.fin.risks.length + r.fin.missing.length - 1} more)` : ""}</p> : null}
              </li>
            ))}
          </ol>
        )}
        {ranked.length > 10 ? <p className="text-sm">{fl("dashboard", `All ${ranked.length} projects`)}</p> : null}
      </section>
    </section>
  );
}
