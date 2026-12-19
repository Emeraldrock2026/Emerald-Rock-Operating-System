import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ArrowRight, CalendarDays, CheckCircle2, CircleDashed, CircleHelp, ClipboardCheck, RotateCcw } from "lucide-react";
import { NotPermitted } from "@/components/app/not-permitted";
import { PageHeader } from "@/components/app/page-header";
import { RequireModule } from "@/components/app/require-module";
import { Button } from "@/components/ui/button";
import { formatDateGB, todayIn, weekDates } from "@/lib/domain/dates";
import { canSeeTeam } from "@/lib/domain/navigation";
import { can } from "@/lib/domain/permissions";
import { teamWeek, type TeamRow } from "@/lib/domain/team";
import { pendingApprovalsCountQuery, teamWeekAllocationsQuery } from "@/lib/home-data";
import { employeesQuery, patternsQuery } from "@/lib/people";
import { useTenant } from "@/lib/use-tenant";

export const Route = createFileRoute("/_authenticated/t/$tenantId/team")({
  head: () => ({
    meta: [
      { title: "My Team — Emerald Rock OS" },
      { name: "description", content: "Your team's planned hours this week and who needs attention." },
      { property: "og:title", content: "My Team — Emerald Rock OS" },
      { property: "og:description", content: "Your team's planned hours this week and who needs attention." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: () => <RequireModule module="resource_planning"><TeamGate /></RequireModule>,
});

function TeamGate() {
  const { ctx } = useTenant();
  if (!canSeeTeam(ctx.access)) {
    return <NotPermitted title="My Team isn't part of your role">This page shows everyone's planned hours, so it is only for Owner/Admins and Resource Managers. Your own plan is on My Day and in My work.</NotPermitted>;
  }
  return <TeamPage />;
}

function TeamPage() {
  const { ctx, tenantId } = useTenant();
  const days = weekDates(todayIn(ctx.tenant?.timezone ?? "Europe/London"));
  const from = days[0]!;
  const to = days[6]!;
  const canApprove = ctx.access ? can(ctx.access, "time.approve") : false;
  const people = useQuery(employeesQuery(tenantId));
  const patterns = useQuery(patternsQuery(tenantId));
  const allocs = useQuery(teamWeekAllocationsQuery(tenantId, from, to));
  const pending = useQuery({ ...pendingApprovalsCountQuery(tenantId), enabled: canApprove });
  const failed = people.error || patterns.error || allocs.error;
  const week = people.data && patterns.data && allocs.data ? teamWeek(people.data, patterns.data, allocs.data, days) : null;
  const link = "inline-flex items-center gap-1 font-medium text-primary underline-offset-4 hover:underline";

  return (
    <div className="max-w-3xl">
      <PageHeader title="My Team" description={<>Week of <span className="font-mono">{formatDateGB(from)}</span> – <span className="font-mono">{formatDateGB(to)}</span></>}
        actions={<Button asChild variant="outline" size="sm"><Link to="/t/$tenantId/planner" params={{ tenantId }}><CalendarDays className="size-4" aria-hidden /> Open planner</Link></Button>} />

      {failed ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-5 text-sm text-destructive">
          <span>Your team's plan didn't load. Nothing has been changed.</span>
          <Button type="button" variant="outline" size="sm" onClick={() => { void people.refetch(); void patterns.refetch(); void allocs.refetch(); }}><RotateCcw className="size-4" aria-hidden /> Try again</Button>
        </div>
      ) : !week ? <p className="text-sm text-muted-foreground">Loading your team's week…</p>
        : week.rows.length === 0 ? (
          <div className="rounded-lg border border-border bg-card p-5 text-sm text-muted-foreground">
            <p>There are no active people in this business yet, so there's no team plan to show.</p>
            <p className="mt-2"><Link to="/t/$tenantId/people" params={{ tenantId }} className={link}>Open People <ArrowRight className="size-4" aria-hidden /></Link></p>
          </div>
        ) : (
          <div className="space-y-4">
            <section aria-labelledby="team-planned" className="rounded-lg border border-border bg-card p-5 shadow-card">
              <h2 id="team-planned" className="font-display text-sm font-semibold uppercase tracking-[0.08em] text-foreground">Planned this week</h2>
              <p className="mt-2 font-mono text-2xl font-semibold text-foreground">{week.planned} h</p>
              <p className="text-xs text-muted-foreground">
                planned across {week.rows.length} {week.rows.length === 1 ? "person" : "people"}
                {week.rows.length > week.unknown ? <> · {week.capacity} h working hours for the {week.rows.length - week.unknown} with hours set</> : null}
              </p>
              {week.unknown ? <p className="mt-1 text-xs text-muted-foreground">{week.unknown} {week.unknown === 1 ? "person has" : "people have"} no working hours set; no figure is assumed for them.</p> : null}
            </section>

            <section aria-labelledby="team-attention" className="rounded-lg border border-border bg-card p-5 shadow-card">
              <h2 id="team-attention" className="font-display text-sm font-semibold uppercase tracking-[0.08em] text-foreground">Needs attention</h2>
              {week.attention.length === 0 ? (
                <p className="mt-3 flex items-center gap-2 text-sm text-muted-foreground"><CheckCircle2 className="size-4 shrink-0" aria-hidden /> Nobody is planned above their working hours or left without planned work this week.</p>
              ) : <ul className="mt-2 divide-y divide-border">{week.attention.map((r) => <PersonRow key={r.id} row={r} />)}</ul>}
            </section>

            {week.others.length ? (
              <section aria-labelledby="team-others" className="rounded-lg border border-border bg-card p-5 shadow-card">
                <h2 id="team-others" className="font-display text-sm font-semibold uppercase tracking-[0.08em] text-foreground">Everyone else</h2>
                <ul className="mt-2 divide-y divide-border">{week.others.map((r) => <PersonRow key={r.id} row={r} />)}</ul>
              </section>
            ) : null}

            <p className="text-xs text-muted-foreground">Working hours come from each person's own working pattern. Leave and public holidays aren't held in the plan, so they aren't taken off.</p>
          </div>
        )}

      {canApprove ? (
        <p className="mt-4 text-sm text-muted-foreground">
          {pending.error ? "The number of timesheets awaiting a decision didn't load. " : pending.data === undefined ? "Checking timesheets awaiting a decision… "
            : pending.data === 0 ? "No timesheets are waiting for a decision. " : `${pending.data} ${pending.data === 1 ? "timesheet is" : "timesheets are"} waiting for a decision. `}
          <Link to="/t/$tenantId/time" params={{ tenantId }} search={{ view: "approvals" }} className={link}><ClipboardCheck className="size-4" aria-hidden /> Open approvals</Link>
        </p>
      ) : null}
    </div>
  );
}

function PersonRow({ row }: { row: TeamRow }) {
  const { tenantId } = useTenant();
  const note = row.state === "over" ? { icon: AlertTriangle, tone: "text-destructive font-medium", text: `${row.overHours} h above working hours on ${row.overDays} ${row.overDays === 1 ? "day" : "days"}` }
    : row.state === "none" ? { icon: CircleDashed, tone: "text-warning-foreground", text: "No planned work this week" }
    : row.state === "unknown" ? { icon: CircleHelp, tone: "text-muted-foreground", text: "Working hours not set, so this can't be checked" }
    : row.state === "not_working" ? { icon: CircleDashed, tone: "text-muted-foreground", text: "Not working this week" }
    : { icon: CheckCircle2, tone: "text-muted-foreground", text: "Within working hours" };
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 py-2.5 text-sm">
      <Link to="/t/$tenantId/people/$employeeId" params={{ tenantId, employeeId: row.id }} className="min-w-0 truncate font-medium text-foreground underline-offset-4 hover:underline">{row.name}</Link>
      <span className="shrink-0 text-right font-mono text-foreground">{row.planned} h <span className="text-muted-foreground">/ {row.capacity === null ? "not set" : `${row.capacity} h`}</span></span>
      <span className={`col-span-2 flex items-center gap-1.5 text-xs ${note.tone}`}><note.icon className="size-3.5 shrink-0" aria-hidden /> {note.text}</span>
    </li>
  );
}
