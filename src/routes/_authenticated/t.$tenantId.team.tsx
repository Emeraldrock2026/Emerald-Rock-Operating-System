import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { AlertTriangle, ArrowRight, CalendarDays, CheckCircle2, CircleDashed, CircleHelp, ClipboardCheck, RotateCcw } from "lucide-react";
import { NotPermitted } from "@/components/app/not-permitted";
import { PageHeader } from "@/components/app/page-header";
import { RequireModule } from "@/components/app/require-module";
import { TeamDays } from "@/components/diary/team-days";
import { TeamTrainingExpiry } from "@/components/people/training-expiry";
import { AbsenceCalendarLink } from "@/components/people/absence-calendar";
import { DayView } from "@/components/planner/day-view";
import { ColourKey, makeLook, PlannerGrid, type KeyItem, type PlanRow } from "@/components/planner/planner-board";
import { GAPS_TOGGLE, RangeControls } from "@/components/planner/range-controls";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { isDateOnly, startOfWeek, todayIn, type DateOnly } from "@/lib/domain/dates";
import { canSeeTeam } from "@/lib/domain/navigation";
import { can } from "@/lib/domain/permissions";
import { dayLabelGB } from "@/lib/domain/home";
import { teamDaysQuery } from "@/lib/diary-plan-data";
import { teamWeek, type TeamRow } from "@/lib/domain/team";
import { dayBlock, dayPart } from "@/lib/domain/calendar";
import { capacityOn } from "@/lib/domain/capacity";
import { dayKey, formatPlanHours, indexEntries, INTERNAL_ACTIVITIES, isLookahead, lookaheadEnd, lookaheadWeeks, planDay, planTotals, rangeLabel, type Lookahead, type PlanEntry } from "@/lib/domain/planner-view";
import { indexWhereabouts, placeLabel, whereKey } from "@/lib/domain/whereabouts";
import { useAvailability } from "@/lib/calendar-data";
import { whereaboutsQuery } from "@/lib/diary-data";
import { planEntriesQuery } from "@/lib/planner-data";
import { projectsQuery } from "@/lib/projects-data";
import { approvalSummaryQuery } from "@/lib/approvals-data";
import { employeesQuery, patternsQuery } from "@/lib/people";
import { useTenant } from "@/lib/use-tenant";
import { cn } from "@/lib/utils";

/** My Team opens on four weeks; the address keeps the chosen Monday, lookahead and gaps switch. */
const DEFAULT_SPAN: Lookahead = 4;
type TeamSearch = { from?: DateOnly; weeks?: Lookahead; gaps?: boolean };

export const Route = createFileRoute("/_authenticated/t/$tenantId/team")({
  validateSearch: (search: Record<string, unknown>): TeamSearch => {
    const from = search["from"];
    const weeks = Number(search["weeks"]);
    const gaps = search["gaps"];
    return {
      ...(typeof from === "string" && isDateOnly(from) ? { from: startOfWeek(from) } : {}),
      ...(isLookahead(weeks) && weeks !== DEFAULT_SPAN ? { weeks } : {}),
      ...(gaps === true || gaps === "true" ? { gaps: true } : {}),
    };
  },
  head: () => ({
    meta: [
      { title: "My Team — Emerald Rock OS" },
      { name: "description", content: "Your team's workload for one, four or eight weeks: bookings against available hours, gaps, clashes and who needs attention." },
      { property: "og:title", content: "My Team — Emerald Rock OS" },
      { property: "og:description", content: "Your team's workload for one, four or eight weeks: bookings against available hours, gaps, clashes and who needs attention." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: () => <RequireModule module="resource_planning"><TeamGate /></RequireModule>,
});

function TeamGate() {
  const { ctx, tenantId } = useTenant();
  const everyone = canSeeTeam(ctx.access);
  // Being a line manager is not a role: the database says whether this person currently has anyone reporting to them.
  const day = todayIn("Europe/London");
  const mine = useQuery({ ...teamDaysQuery(tenantId, day, day), enabled: !everyone });
  if (everyone) return <TeamPage />;
  if (mine.data?.scope === "reports") return <ReportsPage />;
  if (mine.isPending) return <p className="text-sm text-muted-foreground">Loading…</p>;
  return <NotPermitted title="My Team isn't part of your role">This page shows everyone's planned hours, so it is only for Owner/Admins and Resource Managers, and for line managers to see their own reports. Your own plan is on My Day and in your Diary.</NotPermitted>;
}

/** A line manager who does not manage the plan: only where and when their direct reports are working, never the workload. */
function ReportsPage() {
  const { ctx, tenantId } = useTenant();
  const navigate = Route.useNavigate();
  const sp = Route.useSearch();
  const today = todayIn(ctx.tenant?.timezone ?? "Europe/London");
  const thisMonday = startOfWeek(today);
  const monday = sp.from ?? thisMonday;
  const span: Lookahead = sp.weeks ?? DEFAULT_SPAN;
  const weeks = useMemo(() => lookaheadWeeks(monday, span), [monday, span]);
  const go = (next: { from?: DateOnly; weeks?: Lookahead }) => {
    const from = next.from ?? monday, w = next.weeks ?? span;
    void navigate({ to: ".", replace: true, search: { ...(from !== thisMonday ? { from } : {}), ...(w !== DEFAULT_SPAN ? { weeks: w } : {}) } });
  };
  return (
    <div>
      <PageHeader title="My Team" description="A read-only view of where your direct reports are working and the hours they have planned. It shows nothing else about their work." />
      <div className="mb-3 flex flex-wrap items-end gap-x-3 gap-y-2"><RangeControls id="tfrom" monday={monday} thisMonday={thisMonday} span={span} onChange={go} /></div>
      <TeamDays tenantId={tenantId} weeks={weeks} today={today} timeZone={ctx.tenant?.timezone ?? "Europe/London"} />
    </div>
  );
}

const NONE: PlanEntry[] = [];

function TeamPage() {
  const { ctx, tenantId } = useTenant();
  const navigate = Route.useNavigate();
  const sp = Route.useSearch();
  const today = todayIn(ctx.tenant?.timezone ?? "Europe/London");
  const thisMonday = startOfWeek(today);
  const monday = sp.from ?? thisMonday;
  const span: Lookahead = sp.weeks ?? DEFAULT_SPAN;
  const gapsOnly = sp.gaps === true;
  const go = (next: { from?: DateOnly; weeks?: Lookahead; gaps?: boolean }) => {
    const from = next.from ?? monday, weeks = next.weeks ?? span, gaps = next.gaps ?? gapsOnly;
    void navigate({ to: ".", replace: true, search: { ...(from !== thisMonday ? { from } : {}), ...(weeks !== DEFAULT_SPAN ? { weeks } : {}), ...(gaps ? { gaps: true } : {}) } });
  };
  const weeks = useMemo(() => lookaheadWeeks(monday, span), [monday, span]);
  const days = useMemo(() => weeks.flat(), [weeks]);
  const last = lookaheadEnd(monday, span);
  const [search, setSearch] = useState("");
  const [cell, setCell] = useState<{ employeeId: string; date: DateOnly } | null>(null);

  // The same reads as the Planner, so both pages always agree: project work and internal time, patterns, closures and leave.
  const people = useQuery(employeesQuery(tenantId));
  const patterns = useQuery(patternsQuery(tenantId));
  const projects = useQuery(projectsQuery(tenantId));
  const plan = useQuery(planEntriesQuery(tenantId, monday, last));
  const where = useQuery(whereaboutsQuery(tenantId, monday, last));
  const avq = useAvailability(tenantId, monday, last);
  // The same count as the menu and My Day: what this person may decide, as the database reports it.
  const pending = useQuery({ ...approvalSummaryQuery(tenantId), retry: false });
  const canApprove = pending.data?.approver === true || !!pending.error;
  const waiting = pending.data ? pending.data.timesheets + pending.data.leave : undefined;
  const hrAdmin = ctx.access ? can(ctx.access, "hr.admin") : false;
  const manage = ctx.access ? can(ctx.access, "allocations.manage") : false;

  const projectById = useMemo(() => new Map((projects.data ?? []).map((p) => [p.id, p])), [projects.data]);
  const lookOf = useMemo(() => makeLook(projectById), [projectById]);
  const all = plan.data ?? NONE;
  const byDay = useMemo(() => indexEntries(all), [all]);
  const places = useMemo(() => indexWhereabouts(where.data ?? []), [where.data]);
  const entriesOf = (employeeId: string, date: DateOnly) => byDay.get(dayKey(employeeId, date)) ?? NONE;
  const av = avq.av;
  const dayOf = (employeeId: string, date: DateOnly) =>
    planDay(capacityOn(patterns.data?.get(employeeId) ?? [], date), av ? dayBlock(av, employeeId, date) : null, entriesOf(employeeId, date).map((e) => e.hours), av ? dayPart(av, employeeId, date) : null);
  // Whereabouts are an extra: if they fail to load the workload is still shown, and the day view says so.
  const placeOf = (employeeId: string, date: DateOnly) => { const w = places.get(whereKey(employeeId, date)); return w ? placeLabel(w.place, w.detail) : null; };

  const failed = people.error || patterns.error || projects.error || plan.error || avq.error;
  const ready = !failed && !!people.data && !!patterns.data && !!projects.data && !!plan.data && !!av;
  const activePeople = (people.data ?? []).filter((p) => p.active);
  const rows: PlanRow[] = !ready ? [] : activePeople.filter((e) =>
    e.full_name.toLowerCase().includes(search.trim().toLowerCase()) && (!gapsOnly || days.some((d) => dayOf(e.id, d).free > 0)),
  ).map((e) => ({ id: e.id, name: e.full_name, sub: e.job_title, noPattern: !(patterns.data?.get(e.id) ?? []).some((p) => p.effectiveFrom <= last) }));
  const totals = planTotals(rows.flatMap((r) => days.map((d) => dayOf(r.id, d))));
  const withGaps = rows.filter((r) => days.some((d) => dayOf(r.id, d).free > 0)).length;
  const week = ready ? teamWeek(people.data!, patterns.data!, all.map((e) => ({ employee_id: e.employee_id, allocation_date: e.date, hours: e.hours })), days, av!) : null;
  const closed = av ? [...av.closed.entries()] : [];
  const keyItems: KeyItem[] = useMemo(() => {
    const used = new Set(all.map((a) => `${a.kind}:${a.ref}`));
    return [
      ...(projects.data ?? []).filter((p) => used.has(`project:${p.id}`)).sort((a, b) => a.reference.localeCompare(b.reference))
        .map((p): KeyItem => ({ pick: { kind: "project", ref: p.id }, look: lookOf("project", p.id), bookable: false })),
      ...INTERNAL_ACTIVITIES.map((a): KeyItem => ({ pick: { kind: "internal", ref: a.code }, look: lookOf("internal", a.code), bookable: false })),
    ];
  }, [all, projects.data, lookOf]);
  const open = cell ? people.data?.find((e) => e.id === cell.employeeId) : undefined;
  const link = "inline-flex items-center gap-1 font-medium text-primary underline-offset-4 hover:underline";

  return (
    <div>
      <PageHeader title="Team Workload" description="A read-only view of planned project and internal time against each person's available hours. Bookings are made and changed in the Planner."
        actions={<Button asChild><Link to="/t/$tenantId/planner" params={{ tenantId }} search={{ ...(monday !== thisMonday ? { from: monday } : {}), ...(span !== 1 ? { weeks: span } : {}) }}><CalendarDays className="size-4" aria-hidden /> Open Planner</Link></Button>} />
      <div className="mb-3 flex flex-wrap items-end gap-x-3 gap-y-2">
        <RangeControls id="tfrom" monday={monday} thisMonday={thisMonday} span={span} onChange={go} />
        <button type="button" aria-pressed={gapsOnly} onClick={() => go({ gaps: !gapsOnly })} className={GAPS_TOGGLE(gapsOnly)}>Gaps Only</button>
        <div className="grid gap-1"><Label htmlFor="ts" className="text-xs">Person</Label><Input id="ts" className="h-9 w-40" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name" /></div>
      </div>
      <p className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm" role="status" aria-label="Workload summary">
        <span className="font-medium">{rangeLabel(monday, span)}</span>
        <span className="text-muted-foreground">{span === 1 ? "1 week" : `${span} weeks`}, Monday to Sunday</span>
        {ready && rows.length ? (
          <>
            <span className="text-muted-foreground">{totals.booked} of {totals.available} h booked</span>
            <span className={cn("font-semibold", totals.free > 0 ? "text-destructive" : "text-muted-foreground")}>{totals.free > 0 ? `${formatPlanHours(totals.free)} unallocated across ${withGaps} ${withGaps === 1 ? "person" : "people"}` : "No unallocated hours"}</span>
            {totals.clashDays ? <span className="inline-flex items-center gap-1 font-medium text-destructive"><AlertTriangle className="size-3.5" aria-hidden /> {totals.clashDays} clash {totals.clashDays === 1 ? "day" : "days"} on leave or closure days</span> : null}
            {totals.over > 0 ? <span className="inline-flex items-center gap-1 font-medium text-destructive"><AlertTriangle className="size-3.5" aria-hidden /> {formatPlanHours(totals.over)} over-booked</span> : null}
          </>
        ) : null}
      </p>

      {failed ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-5 text-sm text-destructive">
          <span>Your team's plan didn't load. Nothing has been changed.</span>
          <Button type="button" variant="outline" size="sm" onClick={() => { void people.refetch(); void patterns.refetch(); void projects.refetch(); void plan.refetch(); avq.refetch(); }}><RotateCcw className="size-4" aria-hidden /> Try Again</Button>
        </div>
      ) : !ready || !week ? <p className="text-sm text-muted-foreground">Loading your team's workload…</p>
        : activePeople.length === 0 ? (
          <div className="rounded-lg border border-border bg-card p-5 text-sm text-muted-foreground">
            <p>There are no active people in this business yet, so there's no team plan to show.</p>
            <p className="mt-2"><Link to="/t/$tenantId/people" params={{ tenantId }} className={link}>Open People <ArrowRight className="size-4" aria-hidden /></Link></p>
          </div>
        ) : (
          <div className="space-y-4">
            <ColourKey items={keyItems} manage={false} armed={null} onArm={() => undefined} />
            {where.error ? <p role="alert" className="text-sm text-destructive">Where people are working didn't load, so it is left out below. The workload figures are complete.</p> : null}
            {rows.length === 0 ? <p className="text-sm text-muted-foreground">{gapsOnly ? "Nobody shown has unallocated hours in these dates." : "No people match."}</p> : (
              <PlannerGrid weeks={weeks} rows={rows} today={today} manage={false} filter="" armed={null} dayOf={dayOf} entriesOf={entriesOf} lookOf={lookOf} summary
                {...(where.error ? {} : { placeOf })}
                onOpen={(employeeId, date) => setCell({ employeeId, date })} onOpenWeek={(m) => go({ from: m, weeks: 1 })} />
            )}
            <TeamDays tenantId={tenantId} weeks={weeks} today={today} timeZone={ctx.tenant?.timezone ?? "Europe/London"} filter={search} />
            <div className="grid gap-4 lg:grid-cols-2">
              <section aria-labelledby="team-attention" className="rounded-lg border border-border bg-card p-5 shadow-card">
                <h2 id="team-attention" className="font-display text-lg font-bold text-foreground">Needs Attention</h2>
                {week.attention.length === 0 ? (
                  <p className="mt-3 flex items-center gap-2 text-sm text-muted-foreground"><CheckCircle2 className="size-4 shrink-0" aria-hidden /> Nobody is planned above their available hours, on a day they are unavailable, or left without planned work in these dates.</p>
                ) : <ul className="mt-2 divide-y divide-border">{week.attention.map((r) => <PersonRow key={r.id} row={r} />)}</ul>}
              </section>
              <div className="space-y-4">
                <section aria-labelledby="team-planned" className="rounded-lg border border-border bg-card p-5 shadow-card">
                  <h2 id="team-planned" className="font-display text-lg font-bold text-foreground">Planned In These Dates</h2>
                  <p className="mt-2 font-mono text-2xl font-semibold text-foreground">{week.planned} h</p>
                  <p className="text-xs text-muted-foreground">
                    planned across {week.rows.length} {week.rows.length === 1 ? "person" : "people"}, project and internal time together
                    {week.rows.length > week.unknown ? <> · {week.capacity} h available for the {week.rows.length - week.unknown} with hours set</> : null}
                  </p>
                  {closed.length ? <p className="mt-1 text-xs text-muted-foreground">Business closed: {closed.map(([d, n]) => `${dayLabelGB(d)} (${n})`).join(", ")}.</p> : null}
                  {week.unknown ? <p className="mt-1 text-xs text-muted-foreground">{week.unknown} {week.unknown === 1 ? "person has" : "people have"} no working hours set; no figure is assumed for them.</p> : null}
                </section>
                <p className="rounded-lg border border-border bg-card p-4 shadow-card"><AbsenceCalendarLink tenantId={tenantId} /><span className="mt-1 block text-xs text-muted-foreground">Who is off and when. Days off already reduce the available hours shown here.</span></p>
                {hrAdmin ? <TeamTrainingExpiry tenantId={tenantId} today={today} people={people.data ?? []} /> : null}
              </div>
            </div>
            {week.others.length ? (
              <section aria-labelledby="team-others" className="rounded-lg border border-border bg-card p-5 shadow-card">
                <h2 id="team-others" className="font-display text-lg font-bold text-foreground">Everyone Else</h2>
                <ul className="mt-2 divide-y divide-border">{week.others.map((r) => <PersonRow key={r.id} row={r} />)}</ul>
              </section>
            ) : null}
            <p className="text-xs text-muted-foreground">Available hours come from each person's own working pattern, with closure days from the working calendar approved leave and recorded sickness taken off. Free hours are added up day by day and are never offset by over-booking. Only availability is shown here, never the reason. Where someone is working is what they have set in their own Diary.</p>
          </div>
        )}

      {canApprove ? (
        <p className="mt-4 text-sm text-muted-foreground">
          {pending.error ? "The number of approvals waiting didn't load. "
            : waiting === 0 ? "Nothing is waiting for your decision. "
            : `${pending.data!.timesheets} ${pending.data!.timesheets === 1 ? "timesheet" : "timesheets"} and ${pending.data!.leave} ${pending.data!.leave === 1 ? "leave request" : "leave requests"} are waiting for your decision. `}
          <Link to="/t/$tenantId/approvals" params={{ tenantId }} className={link}><ClipboardCheck className="size-4" aria-hidden /> Open Approvals</Link>
        </p>
      ) : null}

      {cell && open ? (
        <DayView tenantId={tenantId} name={open.full_name} date={cell.date} day={dayOf(cell.employeeId, cell.date)} entries={entriesOf(cell.employeeId, cell.date)} lookOf={lookOf}
          place={where.error || where.data === undefined ? undefined : placeOf(cell.employeeId, cell.date)} canEdit={manage} onClose={() => setCell(null)} />
      ) : null}
    </div>
  );
}

function PersonRow({ row }: { row: TeamRow }) {
  const { tenantId } = useTenant();
  const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;
  const note = row.state === "clash" ? { icon: AlertTriangle, tone: "text-destructive font-medium", text: `${row.clashHours} h planned on ${days(row.clashDays)} when unavailable or the business is closed` }
    : row.state === "away" ? { icon: CircleDashed, tone: "text-muted-foreground", text: "Unavailable or closed throughout these dates" }
    : row.state === "over" ? { icon: AlertTriangle, tone: "text-destructive font-medium", text: `${row.overHours} h above working hours on ${row.overDays} ${row.overDays === 1 ? "day" : "days"}` }
    : row.state === "none" ? { icon: CircleDashed, tone: "text-warning-foreground", text: "No planned work in these dates" }
    : row.state === "unknown" ? { icon: CircleHelp, tone: "text-muted-foreground", text: "Working hours not set, so this can't be checked" }
    : row.state === "not_working" ? { icon: CircleDashed, tone: "text-muted-foreground", text: "Not working in these dates" }
    : { icon: CheckCircle2, tone: "text-muted-foreground", text: "Within working hours" };
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 py-2.5 text-sm">
      <Link to="/t/$tenantId/people/$employeeId" params={{ tenantId, employeeId: row.id }} className="min-w-0 truncate font-medium text-foreground underline-offset-4 hover:underline">{row.name}</Link>
      <span className="shrink-0 text-right font-mono text-foreground">{row.planned} h <span className="text-muted-foreground">/ {row.capacity === null ? "not set" : `${row.capacity} h`}</span></span>
      <span className={`col-span-2 flex items-center gap-1.5 text-xs ${note.tone}`}><note.icon className="size-3.5 shrink-0" aria-hidden /> {note.text}{row.awayDays > 0 && row.state !== "away" && row.state !== "clash" ? ` · ${days(row.awayDays)} unavailable or closed` : ""}</span>
    </li>
  );
}
