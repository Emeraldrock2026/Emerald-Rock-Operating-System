import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { StatusBadge } from "@/components/app/status-badge";
import { hrs } from "@/components/time/sheet-view";
import { Button } from "@/components/ui/button";
import { friendlyError } from "@/lib/db-errors";
import { formatDateGB, todayIn } from "@/lib/domain/dates";
import { addMonths, monthFromSearch, monthKey, monthLabel, personUtilisation, teamUtilisation, type UtilisationPerson } from "@/lib/domain/finance-forecast";
import { utilisationQuery } from "@/lib/finance-data";
import { useTenant } from "@/lib/use-tenant";

const pct = (n: number | null, none: string) => (n === null ? none : `${n.toLocaleString("en-GB", { maximumFractionDigits: 1 })}%`);
const h = (n: number | null, none = "Unavailable") => (n === null ? none : hrs(n));

function Meter({ value, label }: { value: number | null; label: string }) {
  if (value === null) return null;
  const over = value > 100;
  return (
    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-muted" role="img" aria-label={`${label}: ${pct(value, "")}`}>
      <div className={`h-full rounded-full ${over ? "bg-warning" : "bg-primary"}`} style={{ width: `${Math.min(value, 100)}%` }} />
    </div>
  );
}

function Figure({ label, value, strong, muted }: { label: string; value: string; strong?: boolean; muted?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={`tabular-nums ${muted ? "text-muted-foreground" : "text-foreground"} ${strong ? "font-semibold" : ""}`}>{value}</dd>
    </div>
  );
}

const HEAD = "font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground";

function PersonCard({ p, elapsed, timeOn, plannerOn }: { p: UtilisationPerson; elapsed: string | null; timeOn: boolean; plannerOn: boolean }) {
  const u = personUtilisation(p);
  const noneYet = elapsed === null;
  return (
    <li className="rounded-lg border border-border bg-card p-4 sm:p-5">
      <div className="min-w-0">
        <h3 className="break-words font-display text-base font-bold text-foreground">{p.full_name}</h3>
        {p.job_title ? <p className="text-sm text-muted-foreground">{p.job_title}</p> : null}
        <div className="mt-2 flex flex-wrap gap-1.5">
          {!p.active ? <StatusBadge tone="off">Inactive</StatusBadge> : null}
          {u.capacityUnknown ? <StatusBadge tone="paused">{`Working pattern unknown for ${p.unknown_days} ${p.unknown_days === 1 ? "day" : "days"}`}</StatusBadge> : null}
          {u.noCapacity ? <StatusBadge tone="pending">No available hours this month</StatusBadge> : null}
          {u.overloaded ? <StatusBadge tone="paused">{`Overloaded by ${hrs(p.overload ?? 0)}`}</StatusBadge> : null}
          {u.conflicts ? <StatusBadge tone="paused">{`${hrs(p.planned_blocked ?? 0)} planned on unavailable days`}</StatusBadge> : null}
          {u.awaitingApproval ? <StatusBadge tone="pending">{`${p.weeks_submitted} ${p.weeks_submitted === 1 ? "week" : "weeks"} awaiting approval`}</StatusBadge> : null}
          {u.missingTime ? <StatusBadge tone="paused">{`${p.weeks_missing} ${p.weeks_missing === 1 ? "week" : "weeks"} not submitted`}</StatusBadge> : null}
        </div>
      </div>
      <div className="mt-4 grid gap-5 md:grid-cols-3">
        <section aria-label="Available hours">
          <h4 className={HEAD}>Available hours</h4>
          <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
            <Figure label="Working pattern" value={hrs(p.pattern_hours)} />
            <Figure label="Closure days" value={p.closure_hours > 0 ? `−${hrs(p.closure_hours)}` : hrs(0)} />
            <Figure label="Leave and sickness" value={p.leave_hours > 0 ? `−${hrs(p.leave_hours)}` : hrs(0)} />
            <Figure label="Available" value={u.capacityUnknown ? `${hrs(p.available)} known` : hrs(p.available)} strong />
          </dl>
        </section>
        <section aria-label="Planned work">
          <h4 className={HEAD}>Planned for the month</h4>
          <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
            <Figure label="Planned project hours" value={h(p.planned)} strong={plannerOn} muted={!plannerOn} />
            <div className="min-w-0">
              <dt className="text-xs text-muted-foreground">Of available hours</dt>
              <dd className="tabular-nums text-foreground">{!plannerOn ? "Unavailable" : pct(u.plannedPct, "No available hours")}</dd>
              <Meter value={plannerOn ? u.plannedPct : null} label="Planned share of available hours" />
            </div>
            <Figure label="Free hours" value={h(p.free)} muted={!plannerOn} />
            <Figure label="Overloaded hours" value={h(p.overload)} muted={!plannerOn || !u.overloaded} />
          </dl>
        </section>
        <section aria-label="Approved time">
          <h4 className={HEAD}>{noneYet ? "Approved time" : `Approved to ${formatDateGB(elapsed)}`}</h4>
          {!timeOn ? <p className="mt-2 text-sm text-muted-foreground">Unavailable: Timesheets is switched off.</p> : noneYet ? <p className="mt-2 text-sm text-muted-foreground">This month hasn't started, so there is no time to compare yet.</p> : (
            <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
              <Figure label="Chargeable" value={h(p.chargeable)} strong />
              <div className="min-w-0">
                <dt className="text-xs text-muted-foreground">{`Of ${hrs(p.available_elapsed)} available so far`}</dt>
                <dd className="tabular-nums text-foreground">{pct(u.chargeablePct, "No available hours yet")}</dd>
                <Meter value={u.chargeablePct} label="Approved chargeable share of available hours so far" />
              </div>
              <Figure label="Non-chargeable project" value={h(p.non_chargeable)} />
              <Figure label="Internal" value={h(p.internal)} />
              <Figure label="Awaiting approval" value={h(p.submitted)} muted={(p.submitted ?? 0) === 0} />
              <Figure label="Not yet submitted" value={h(p.unsubmitted)} muted={(p.unsubmitted ?? 0) === 0} />
            </dl>
          )}
        </section>
      </div>
    </li>
  );
}

/**
 * Month-by-month utilisation for Owner/Admins. Hours only, added up in the database from working patterns, the
 * working calendar, approved leave, planner allocations and approved timesheets.
 */
export function Utilisation({ month: asked }: { month: string | undefined }) {
  const { tenantId, ctx } = useTenant();
  const today = todayIn(ctx.tenant?.timezone ?? "Europe/London");
  const month = monthFromSearch(asked, today);
  const q = useQuery(utilisationQuery(tenantId, month));
  const thisMonth = monthKey(today);
  const data = q.data;
  const team = data ? teamUtilisation(data.people) : null;
  const elapsed = data?.elapsed_to ?? null;

  return (
    <div className="space-y-5">
      <div className="max-w-3xl space-y-2 text-sm text-muted-foreground">
        <p>How full each person's month is, and how much of the time already gone was approved as chargeable. Available hours are the working pattern less closure days, approved leave and recorded sickness; a day that is both is taken off once.</p>
      </div>

      <nav aria-label="Month" className="flex flex-wrap items-center gap-2">
        <Button asChild variant="outline" size="sm">
          <Link to="/t/$tenantId/finance" params={{ tenantId }} search={{ view: "utilisation", month: addMonths(month, -1) }} aria-label={`Previous month, ${monthLabel(addMonths(month, -1))}`}><ChevronLeft className="size-4" aria-hidden />Earlier</Link>
        </Button>
        <h2 className="min-w-0 px-1 font-display text-lg font-bold text-foreground" aria-live="polite">{monthLabel(month)}</h2>
        <Button asChild variant="outline" size="sm">
          <Link to="/t/$tenantId/finance" params={{ tenantId }} search={{ view: "utilisation", month: addMonths(month, 1) }} aria-label={`Next month, ${monthLabel(addMonths(month, 1))}`}>Later<ChevronRight className="size-4" aria-hidden /></Link>
        </Button>
        {month !== thisMonth ? (
          <Button asChild variant="ghost" size="sm"><Link to="/t/$tenantId/finance" params={{ tenantId }} search={{ view: "utilisation" }}>This month</Link></Button>
        ) : null}
      </nav>

      {q.isLoading ? <p className="text-sm text-muted-foreground">Loading…</p> : null}
      {q.error ? <p role="alert" className="text-sm text-destructive">{friendlyError(q.error)}</p> : null}

      {data && team ? (
        <>
          {!data.planner_enabled ? (
            <div role="status" className="rounded-lg border border-border bg-card p-4 text-sm">
              <p className="font-semibold text-foreground">The planner isn't switched on for this business</p>
              <p className="mt-1 text-muted-foreground">Planned, free and overloaded hours are unavailable. Available hours are still shown.</p>
            </div>
          ) : null}
          {!data.time_enabled ? (
            <div role="status" className="rounded-lg border border-border bg-card p-4 text-sm">
              <p className="font-semibold text-foreground">Timesheets isn't switched on for this business</p>
              <p className="mt-1 text-muted-foreground">Approved chargeable hours are unavailable, so only the plan is compared with available hours.</p>
            </div>
          ) : null}
          {team.unknownCapacityPeople > 0 ? (
            <p role="status" className="rounded-lg border border-warning/40 bg-warning-surface px-4 py-3 text-sm text-warning-foreground">
              {team.unknownCapacityPeople === 1 ? "1 person has" : `${team.unknownCapacityPeople} people have`} days with no working pattern, so their available hours are understated and the percentages are a guide only. Set a working pattern in People.
            </p>
          ) : null}

          {data.people.length === 0 ? (
            <p className="rounded-lg border border-border bg-card p-5 text-sm text-muted-foreground">There are no active people in this business for {monthLabel(month)}. Add people in People to see their utilisation.</p>
          ) : (
            <>
              <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Team totals for the month">
                {[
                  { label: "Available hours", value: hrs(team.available), note: `${team.people} ${team.people === 1 ? "person" : "people"}; ${hrs(team.closureHours)} closures and ${hrs(team.leaveHours)} leave taken off` },
                  { label: "Planned of available", value: !data.planner_enabled ? "Unavailable" : pct(team.plannedPct, "No available hours"), note: team.planned === null ? undefined : `${hrs(team.planned)} planned, ${hrs(team.free ?? 0)} free` },
                  { label: "Overloaded hours", value: h(team.overload), note: team.overload === null ? undefined : team.overloadedPeople === 0 ? "Nobody is over their available hours" : `${team.overloadedPeople} ${team.overloadedPeople === 1 ? "person" : "people"} over on at least one day` },
                  {
                    label: "Approved chargeable so far", value: !data.time_enabled ? "Unavailable" : elapsed === null ? "Not started" : pct(team.chargeablePct, "No available hours yet"),
                    note: !data.time_enabled || elapsed === null ? undefined : `${hrs(team.chargeable ?? 0)} of ${hrs(team.availableElapsed)} available to ${formatDateGB(elapsed)}`,
                  },
                ].map((c) => (
                  <div key={c.label} className="min-w-0 rounded-lg border border-border bg-card p-4">
                    <dt className="text-sm text-muted-foreground">{c.label}</dt>
                    <dd className="mt-1 break-words font-display text-xl font-bold tabular-nums text-foreground sm:text-2xl">{c.value}</dd>
                    {c.note ? <dd className="mt-0.5 text-xs text-muted-foreground">{c.note}</dd> : null}
                  </div>
                ))}
              </dl>

              {data.time_enabled && elapsed !== null ? (
                <div className="rounded-lg border border-border bg-card p-4 text-sm">
                  <h3 className="font-semibold text-foreground">Time not yet counted</h3>
                  <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
                    <Figure label="Non-chargeable project" value={h(team.nonChargeable)} />
                    <Figure label="Internal" value={h(team.internal)} />
                    <Figure label="Awaiting approval" value={`${h(team.submitted)} in ${team.weeksAwaiting ?? 0} ${team.weeksAwaiting === 1 ? "week" : "weeks"}`} />
                    <Figure label="Not submitted" value={`${team.weeksMissing ?? 0} ${team.weeksMissing === 1 ? "week" : "weeks"}`} />
                  </dl>
                  {(team.weeksAwaiting ?? 0) + (team.weeksMissing ?? 0) > 0 ? (
                    <p className="mt-3 text-muted-foreground">
                      Only approved time counts as chargeable here, so the figure above will rise as these weeks are approved.{" "}
                      {(team.weeksAwaiting ?? 0) > 0 ? <Link to="/t/$tenantId/approvals" params={{ tenantId }} className="font-semibold text-primary underline underline-offset-2">Open approvals</Link> : null}
                    </p>
                  ) : null}
                </div>
              ) : null}
              {(team.conflictHours ?? 0) > 0 ? (
                <p role="status" className="rounded-lg border border-warning/40 bg-warning-surface px-4 py-3 text-sm text-warning-foreground">
                  {hrs(team.conflictHours ?? 0)} are planned on closure or leave days.{" "}
                  <Link to="/t/$tenantId/planner" params={{ tenantId }} className="font-semibold underline underline-offset-2">Open the planner</Link> to move them.
                </p>
              ) : null}

              <ul className="space-y-4" aria-label="Utilisation by person">
                {data.people.map((p) => <PersonCard key={p.employee_id} p={p} elapsed={elapsed} timeOn={data.time_enabled} plannerOn={data.planner_enabled} />)}
              </ul>
            </>
          )}
        </>
      ) : null}

      <details className="max-w-3xl rounded-lg border border-border bg-card p-4 text-sm">
        <summary className="cursor-pointer font-semibold text-foreground">How these figures are worked out</summary>
        <ul className="mt-3 list-disc space-y-1.5 pl-5 text-muted-foreground">
          <li>Available hours = each day's hours from the working pattern in force that day, less company closure days, approved leave and recorded sickness. A day that is both a closure and leave is taken off once. Leave waiting for a decision is not taken off.</li>
          <li>Planned of available = planned project hours in the planner ÷ available hours for the whole month.</li>
          <li>Free hours = available hours not yet planned, day by day. Overloaded hours = planned hours above that day's available hours.</li>
          <li>Approved chargeable so far = approved chargeable hours ÷ available hours from the start of the month up to yesterday. Time that is draft, returned or awaiting approval is listed separately and not counted.</li>
          <li>The team percentages divide total hours by total hours, so part-time people weigh in proportion to their hours.</li>
          <li>Where there are no available hours, no percentage is shown. It is not treated as 0%.</li>
          <li>No pay or rate figure is used on this page.</li>
        </ul>
      </details>
    </div>
  );
}
