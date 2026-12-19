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
import { dayLabelGB } from "@/lib/domain/home";
import { teamWeek, type TeamRow } from "@/lib/domain/team";
import { availableHours, dayBlock, type Availability } from "@/lib/domain/calendar";
import type { WorkingPattern } from "@/lib/domain/capacity";
import { roundHours } from "@/lib/domain/capacity";
import { DAY_LABELS } from "@/lib/people";
import { useAvailability } from "@/lib/calendar-data";
import { teamWeekAllocationsQuery } from "@/lib/home-data";
import { approvalSummaryQuery } from "@/lib/approvals-data";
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
  // The same count as the menu and My Day: what this person may decide, as the database reports it.
  const people = useQuery(employeesQuery(tenantId));
  const patterns = useQuery(patternsQuery(tenantId));
  const allocs = useQuery(teamWeekAllocationsQuery(tenantId, from, to));
  const pending = useQuery({ ...approvalSummaryQuery(tenantId), retry: false });
  const canApprove = pending.data?.approver === true || !!pending.error;
  const waiting = pending.data ? pending.data.timesheets + pending.data.leave : undefined;
  const avq = useAvailability(tenantId, from, to);
  const failed = people.error || patterns.error || allocs.error || avq.error;
  const week = people.data && patterns.data && allocs.data && avq.av ? teamWeek(people.data, patterns.data, allocs.data, days, avq.av) : null;
  const closed = avq.av ? [...avq.av.closed.entries()] : [];
  const link = "inline-flex items-center gap-1 font-medium text-primary underline-offset-4 hover:underline";

  return (
    <div className="max-w-5xl">
      <PageHeader title="Team this week" description={<>Week of <span className="font-mono">{formatDateGB(from)}</span> – <span className="font-mono">{formatDateGB(to)}</span></>}
        actions={<Button asChild><Link to="/t/$tenantId/planner" params={{ tenantId }}><CalendarDays className="size-4" aria-hidden /> Open planner</Link></Button>} />

      {failed ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-5 text-sm text-destructive">
          <span>Your team's plan didn't load. Nothing has been changed.</span>
          <Button type="button" variant="outline" size="sm" onClick={() => { void people.refetch(); void patterns.refetch(); void allocs.refetch(); avq.refetch(); }}><RotateCcw className="size-4" aria-hidden /> Try again</Button>
        </div>
      ) : !week ? <p className="text-sm text-muted-foreground">Loading your team's week…</p>
        : week.rows.length === 0 ? (
          <div className="rounded-lg border border-border bg-card p-5 text-sm text-muted-foreground">
            <p>There are no active people in this business yet, so there's no team plan to show.</p>
            <p className="mt-2"><Link to="/t/$tenantId/people" params={{ tenantId }} className={link}>Open People <ArrowRight className="size-4" aria-hidden /></Link></p>
          </div>
        ) : (
          <div className="space-y-4">
            <WeekGrid rows={week.rows} days={days} allocations={allocs.data ?? []} patterns={patterns.data ?? new Map()} av={avq.av!} />
            <section aria-labelledby="team-planned" className="rounded-lg border border-border bg-card p-5 shadow-card">
              <h2 id="team-planned" className="font-display text-lg font-bold text-foreground">Planned this week</h2>
              <p className="mt-2 font-mono text-2xl font-semibold text-foreground">{week.planned} h</p>
              <p className="text-xs text-muted-foreground">
                planned across {week.rows.length} {week.rows.length === 1 ? "person" : "people"}
                {week.rows.length > week.unknown ? <> · {week.capacity} h available for the {week.rows.length - week.unknown} with hours set</> : null}
              </p>
              {closed.length ? <p className="mt-1 text-xs text-muted-foreground">Business closed: {closed.map(([d, n]) => `${dayLabelGB(d)} (${n})`).join(", ")}.</p> : null}
              {week.unknown ? <p className="mt-1 text-xs text-muted-foreground">{week.unknown} {week.unknown === 1 ? "person has" : "people have"} no working hours set; no figure is assumed for them.</p> : null}
            </section>

            <section aria-labelledby="team-attention" className="rounded-lg border border-border bg-card p-5 shadow-card">
              <h2 id="team-attention" className="font-display text-lg font-bold text-foreground">Needs attention</h2>
              {week.attention.length === 0 ? (
                <p className="mt-3 flex items-center gap-2 text-sm text-muted-foreground"><CheckCircle2 className="size-4 shrink-0" aria-hidden /> Nobody is planned above their available hours, on a day they are unavailable, or left without planned work this week.</p>
              ) : <ul className="mt-2 divide-y divide-border">{week.attention.map((r) => <PersonRow key={r.id} row={r} />)}</ul>}
            </section>

            {week.others.length ? (
              <section aria-labelledby="team-others" className="rounded-lg border border-border bg-card p-5 shadow-card">
                <h2 id="team-others" className="font-display text-lg font-bold text-foreground">Everyone else</h2>
                <ul className="mt-2 divide-y divide-border">{week.others.map((r) => <PersonRow key={r.id} row={r} />)}</ul>
              </section>
            ) : null}

            <p className="text-xs text-muted-foreground">Available hours come from each person's own working pattern, with closure days from the working calendar and days they are unavailable taken off. Only availability is shown here, never the reason.</p>
          </div>
        )}

      {canApprove ? (
        <p className="mt-4 text-sm text-muted-foreground">
          {pending.error ? "The number of approvals waiting didn't load. "
            : waiting === 0 ? "Nothing is waiting for your decision. "
            : `${pending.data!.timesheets} ${pending.data!.timesheets === 1 ? "timesheet" : "timesheets"} and ${pending.data!.leave} ${pending.data!.leave === 1 ? "leave request" : "leave requests"} are waiting for your decision. `}
          <Link to="/t/$tenantId/approvals" params={{ tenantId }} className={link}><ClipboardCheck className="size-4" aria-hidden /> Open approvals</Link>
        </p>
      ) : null}
    </div>
  );
}

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
const CHIP = "block truncate rounded-md px-2 py-1.5 text-center text-[13px] font-medium";

/** Each person's week, a day at a time: planned hours, free, unavailable or closed. Only availability is shown, never the reason. */
function WeekGrid({ rows, days, allocations, patterns, av }: {
  rows: readonly TeamRow[]; days: readonly string[]; allocations: readonly { employee_id: string; allocation_date: string; hours: number }[];
  patterns: ReadonlyMap<string, readonly WorkingPattern[]>; av: Availability;
}) {
  const { tenantId } = useTenant();
  const planned = new Map<string, number>();
  for (const a of allocations) planned.set(`${a.employee_id}|${a.allocation_date}`, (planned.get(`${a.employee_id}|${a.allocation_date}`) ?? 0) + a.hours);
  // Weekend columns appear only when somebody is planned on them.
  const shown = days.map((d, i) => ({ d, i })).filter(({ d, i }) => i < 5 || rows.some((r) => planned.has(`${r.id}|${d}`)));
  return (
    <section aria-label="Team week" className="overflow-x-auto rounded-lg border border-border bg-card shadow-card" tabIndex={0}>
      <table className="w-full min-w-[44rem] table-fixed text-sm">
        <thead>
          <tr className="border-b border-border font-display text-[15px] font-semibold text-foreground">
            <th scope="col" className="w-48 px-4 py-3 text-left">Team member</th>
            {shown.map(({ d, i }) => <th key={d} scope="col" className="px-2 py-3 text-center">{DAY_LABELS[i]} {Number(d.slice(8))}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-b border-border last:border-0">
              <th scope="row" className="px-4 py-2.5 text-left">
                <Link to="/t/$tenantId/people/$employeeId" params={{ tenantId, employeeId: r.id }} className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 font-display font-semibold text-foreground underline-offset-4 hover:underline">
                  <span aria-hidden className="grid size-9 place-items-center rounded-full border-2 border-primary text-xs font-bold">{initials(r.name)}</span>
                  <span className="truncate">{r.name}</span>
                </Link>
              </th>
              {shown.map(({ d }) => {
                const h = roundHours(planned.get(`${r.id}|${d}`) ?? 0);
                const block = dayBlock(av, r.id, d);
                const own = patterns.get(r.id) ?? [];
                return (
                  <td key={d} className="border-l border-border px-1.5 py-2 align-middle">
                    {block && h > 0 ? <span className={`${CHIP} bg-destructive/10 text-destructive`} title={block.kind === "closed" ? `Closed: ${block.name}` : "Unavailable"}><AlertTriangle className="mr-1 inline size-3.5 align-[-2px]" aria-hidden />{h} h · clash</span>
                      : block?.kind === "closed" ? <span className={`${CHIP} bg-chip-violet text-chip-fg`} title={block.name}>{block.name}</span>
                      : block ? <span className={`${CHIP} bg-chip-rose text-chip-fg`}>Unavailable</span>
                      : h > 0 ? <span className={`${CHIP} bg-chip-blue text-chip-fg`}>{h} h planned</span>
                      : !own.length ? <span className={`${CHIP} bg-muted text-muted-foreground`}>Hours not set</span>
                      : availableHours(own, av, r.id, d) > 0 ? <span className={`${CHIP} bg-success-surface text-success`}>Available</span>
                      : <span className="block text-center text-muted-foreground" aria-label="Not a working day">–</span>}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function PersonRow({ row }: { row: TeamRow }) {
  const { tenantId } = useTenant();
  const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;
  const note = row.state === "clash" ? { icon: AlertTriangle, tone: "text-destructive font-medium", text: `${row.clashHours} h planned on ${days(row.clashDays)} when unavailable or the business is closed` }
    : row.state === "away" ? { icon: CircleDashed, tone: "text-muted-foreground", text: "Unavailable or closed all week" }
    : row.state === "over" ? { icon: AlertTriangle, tone: "text-destructive font-medium", text: `${row.overHours} h above working hours on ${row.overDays} ${row.overDays === 1 ? "day" : "days"}` }
    : row.state === "none" ? { icon: CircleDashed, tone: "text-warning-foreground", text: "No planned work this week" }
    : row.state === "unknown" ? { icon: CircleHelp, tone: "text-muted-foreground", text: "Working hours not set, so this can't be checked" }
    : row.state === "not_working" ? { icon: CircleDashed, tone: "text-muted-foreground", text: "Not working this week" }
    : { icon: CheckCircle2, tone: "text-muted-foreground", text: "Within working hours" };
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 py-2.5 text-sm">
      <Link to="/t/$tenantId/people/$employeeId" params={{ tenantId, employeeId: row.id }} className="min-w-0 truncate font-medium text-foreground underline-offset-4 hover:underline">{row.name}</Link>
      <span className="shrink-0 text-right font-mono text-foreground">{row.planned} h <span className="text-muted-foreground">/ {row.capacity === null ? "not set" : `${row.capacity} h`}</span></span>
      <span className={`col-span-2 flex items-center gap-1.5 text-xs ${note.tone}`}><note.icon className="size-3.5 shrink-0" aria-hidden /> {note.text}{row.awayDays > 0 && row.state !== "away" && row.state !== "clash" ? ` · ${days(row.awayDays)} unavailable or closed` : ""}</span>
    </li>
  );
}
