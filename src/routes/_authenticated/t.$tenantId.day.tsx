import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, BellRing, CalendarDays, CheckCircle2, ClipboardCheck, FileClock, GraduationCap, RotateCcw } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { can } from "@/lib/domain/permissions";
import { canSeeBusiness, canSeeOpportunities, canSeeTeam } from "@/lib/domain/navigation";
import { MyBdCard, MyWorkflowCard } from "@/components/opportunities/my-day-card";
import { formatDateGB, todayIn } from "@/lib/domain/dates";
import { roundHours } from "@/lib/domain/capacity";
import { dayLabelGB, firstName, myDay, offDays, outstandingItems, scheduleRange, type DayPlan } from "@/lib/domain/home";
import { useAvailability } from "@/lib/calendar-data";
import { myScheduleQuery } from "@/lib/home-data";
import { useMyNotifications } from "@/lib/notifications-data";
import { reminderRows } from "@/lib/domain/notifications";
import { projectsQuery } from "@/lib/projects-data";
import { myEmployeeQuery } from "@/lib/time-data";
import { useTenant } from "@/lib/use-tenant";
import { TodoShortcut } from "@/components/my-space/todo";

export const Route = createFileRoute("/_authenticated/t/$tenantId/day")({
  head: () => ({
    meta: [
      { title: "My Day — Emerald Rock OS" },
      { name: "description", content: "Your day and anything waiting for you in Emerald Rock OS." },
      { property: "og:title", content: "My Day — Emerald Rock OS" },
      { property: "og:description", content: "Your day and anything waiting for you in Emerald Rock OS." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: MyDayPage,
});

function MyDayPage() {
  const { ctx, user, tenantId } = useTenant();
  const access = ctx.access;
  const today = todayIn(ctx.tenant?.timezone ?? "Europe/London");
  const me = useQuery(myEmployeeQuery(tenantId, user.id));
  const name = firstName(me.data?.full_name);
  const navigate = Route.useNavigate();

  return (
    <div className="max-w-4xl">
      <header className="mb-6">
        <h1 className="font-display text-[1.75rem] font-bold leading-tight tracking-tight text-foreground sm:text-4xl">My Day</h1>
        {name ? <p className="mt-1.5 text-[15px] text-muted-foreground">Hello, {name}. Here's your own work and anything waiting for you.</p> : null}
      </header>
      <div className="space-y-4">
        <MyDayCard today={today} me={me} />
        <OutstandingCard me={me} />
        {me.data?.active ? <TodoShortcut tenantId={tenantId} userId={user.id} today={today} onOpen={() => void navigate({ to: "/t/$tenantId/people/me", params: { tenantId }, search: { section: "todo" } })} /> : null}
        {me.data ? canSeeOpportunities(access) ? <MyBdCard today={today} employeeId={me.data.id} /> : <MyWorkflowCard today={today} employeeId={me.data.id} /> : null}
      </div>
      {me.data || canSeeTeam(access) || canSeeBusiness(access) ? (
        <p className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-sm">
          {me.data ? <Link to="/t/$tenantId/people/me" params={{ tenantId }} className="font-medium text-foreground underline underline-offset-4 hover:text-primary">Open My Space</Link> : null}
          {canSeeTeam(access) ? <Link to="/t/$tenantId/team" params={{ tenantId }} className="font-medium text-foreground underline underline-offset-4 hover:text-primary">Open My Team</Link> : null}
          {canSeeBusiness(access) ? <Link to="/t/$tenantId/overview" params={{ tenantId }} className="font-medium text-foreground underline underline-offset-4 hover:text-primary">Open My Business</Link> : null}
        </p>
      ) : null}
    </div>
  );
}

type Me = ReturnType<typeof useQuery<{ id: string; full_name: string; active: boolean } | null>>;

function Card({ id, title, aside, children }: { id: string; title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="rounded-lg border border-border bg-card p-5 shadow-card">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 id={id} className="font-display text-lg font-bold text-foreground">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

const Quiet = ({ children }: { children: ReactNode }) => <p className="text-sm text-muted-foreground">{children}</p>;

function Failed({ what, retry }: { what: string; retry: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 text-sm text-destructive">
      <span>{what} didn't load. Nothing has been changed.</span>
      <Button type="button" variant="outline" size="sm" onClick={retry}><RotateCcw className="size-4" aria-hidden /> Try Again</Button>
    </div>
  );
}

/** Shown once, in My day, when the login has no person record; identity is never assumed. */
function Unlinked() {
  const { ctx, tenantId } = useTenant();
  const admin = ctx.access ? can(ctx.access, "employees.manage") : false;
  return (
    <div className="text-sm text-muted-foreground">
      <p>Your login isn't linked to a person record, so there's no schedule to show for you.</p>
      {admin ? (
        <Button asChild variant="outline" size="sm" className="mt-3">
          <Link to="/t/$tenantId/people" params={{ tenantId }}>Link Your Login In People <ArrowRight className="size-4" aria-hidden /></Link>
        </Button>
      ) : <p className="mt-1">Ask an Owner/Admin to link it in People.</p>}
    </div>
  );
}

function MyDayCard({ today, me }: { today: string; me: Me }) {
  const { ctx, tenantId } = useTenant();
  const canPlan = ctx.access ? can(ctx.access, "allocations.view_own") : false;
  const canProjects = ctx.access ? can(ctx.access, "projects.view_allocated") : false;
  const range = scheduleRange(today);
  const employeeId = me.data?.id;
  const schedule = useQuery({ ...myScheduleQuery(tenantId, employeeId ?? "", range.from, range.to), enabled: canPlan && !!employeeId });
  // Project names are only read when there is planned work to name.
  const projects = useQuery({ ...projectsQuery(tenantId), enabled: canProjects && (schedule.data?.length ?? 0) > 0 });
  const label = (projectId: string) => {
    const p = projects.data?.find((x) => x.id === projectId);
    return p ? { reference: p.reference, name: p.name } : null;
  };
  const day = schedule.data ? myDay(schedule.data, today) : null;
  // The person's own closure days and booked leave; read-only, and only their own days come back.
  const avq = useAvailability(tenantId, range.from, range.to, canPlan && !!employeeId);
  const off = avq.av && employeeId && schedule.data ? offDays(avq.av, employeeId, schedule.data, range.from, range.to) : [];
  const offToday = off.find((o) => o.date === today);
  const offLater = off.filter((o) => o.date > today);

  const project = (projectId: string) => {
    const p = label(projectId);
    if (!p) return <span className="text-muted-foreground">{projects.isPending && canProjects ? "Loading project…" : "Project not shared with you"}</span>;
    return (
      <Link to="/t/$tenantId/projects/$projectId" params={{ tenantId, projectId }} className="min-w-0 truncate underline-offset-4 hover:underline">
        <span className="font-mono text-xs text-muted-foreground">{p.reference}</span> <span className="text-foreground">{p.name}</span>
      </Link>
    );
  };
  const summary = (d: DayPlan) => d.items.map((i) => label(i.project_id)?.reference).filter(Boolean).join(", ");

  return (
    <Card id="my-day" title="Planned Work" aside={canPlan && employeeId ? (
      <Link to="/t/$tenantId/planner" params={{ tenantId }} className="text-sm font-medium text-primary underline-offset-4 hover:underline">Open My Plan</Link>
    ) : undefined}>
      {!canPlan ? <Quiet>Resource planning isn't switched on for this business, so there's no schedule to show.</Quiet>
        : me.isPending ? <Quiet>Loading your schedule…</Quiet>
        : me.error ? <Failed what="Your person record" retry={() => void me.refetch()} />
        : !me.data ? <Unlinked />
        : schedule.isPending ? <Quiet>Loading your schedule…</Quiet>
        : schedule.error || !day ? <Failed what="Your schedule" retry={() => void schedule.refetch()} />
        : (
          <>
            {offToday ? (
              <p role="status" className={offToday.planned > 0 ? "mb-3 rounded-md border border-destructive bg-destructive/10 p-3 text-sm text-destructive" : "mb-3 rounded-md border border-border bg-muted/50 p-3 text-sm text-foreground"}>
                {offToday.reason === "Booked leave" ? "You're on booked leave today." : `The business is closed today (${offToday.reason}).`}
                {offToday.planned > 0 ? " The work below was planned before that and is still in the plan; ask whoever plans your work to move it." : ""}
              </p>
            ) : null}
            {avq.error ? <p role="alert" className="mb-3 text-sm text-destructive">Closure days and booked leave didn't load, so they aren't shown here.</p> : null}
            {day.today ? (
              <>
                <ul className="divide-y divide-border">
                  {day.today.items.map((i) => (
                    <li key={i.project_id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-2 text-sm">
                      {project(i.project_id)}
                      <span className="shrink-0 font-mono text-foreground">{roundHours(i.hours)} h</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 flex justify-between border-t border-border pt-2 text-sm font-medium text-foreground">
                  <span>Planned today</span><span className="font-mono">{roundHours(day.today.total)} h</span>
                </p>
              </>
            ) : (
              <p className="flex items-center gap-2 text-sm text-muted-foreground"><CalendarDays className="size-4 shrink-0" aria-hidden /> Nothing is planned for you today.</p>
            )}
            {day.next ? (
              <div className="mt-4">
                <h3 className="mb-1 text-xs font-medium uppercase tracking-[0.08em] text-muted-foreground">{day.next.label}</h3>
                <ul className="divide-y divide-border">
                  {day.next.days.map((d) => (
                    <li key={d.date} className="grid grid-cols-[5.5rem_minmax(0,1fr)_auto] items-center gap-3 py-1.5 text-sm">
                      <span className="font-mono text-xs text-muted-foreground" title={formatDateGB(d.date)}>{dayLabelGB(d.date)}</span>
                      <span className="min-w-0 truncate text-foreground">{summary(d) || `${d.items.length} ${d.items.length === 1 ? "project" : "projects"}`}</span>
                      <span className="shrink-0 font-mono text-foreground">{roundHours(d.total)} h</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : <p className="mt-3 text-xs text-muted-foreground">No further work is planned for you this week or next.</p>}
            {offLater.length ? (
              <div className="mt-4">
                <h3 className="mb-1 text-xs font-medium uppercase tracking-[0.08em] text-muted-foreground">Not Working</h3>
                <ul className="divide-y divide-border">
                  {offLater.slice(0, 8).map((o) => (
                    <li key={o.date} className="grid grid-cols-[5.5rem_minmax(0,1fr)_auto] items-center gap-3 py-1.5 text-sm">
                      <span className="font-mono text-xs text-muted-foreground" title={formatDateGB(o.date)}>{dayLabelGB(o.date)}</span>
                      <span className="min-w-0 truncate text-foreground">{o.reason}</span>
                      {o.planned > 0 ? <span className="shrink-0 text-xs font-medium text-destructive">{roundHours(o.planned)} h still planned</span> : <span />}
                    </li>
                  ))}
                </ul>
                {offLater.length > 8 ? <p className="mt-1 text-xs text-muted-foreground">and {offLater.length - 8} more {offLater.length - 8 === 1 ? "day" : "days"}</p> : null}
              </div>
            ) : null}
          </>
        )}
    </Card>
  );
}

function OutstandingCard({ me }: { me: Me }) {
  const { ctx, tenantId, user } = useTenant();
  // The same read as the menu and the Notifications page, so the three never disagree. Nothing is created by looking.
  const mine = useMyNotifications(ctx, tenantId, user.id);
  const approver = mine.summary?.approver === true;
  const loading = mine.loading;
  const failed = mine.failed.length > 0;
  const items = outstandingItems(mine.sheets, approver ? (mine.summary?.timesheets ?? null) : null, approver ? (mine.summary?.leave ?? null) : null);
  const reminders = me.data ? reminderRows(mine.list) : [];
  const row = "grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-md px-2 py-2.5 text-sm hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring";

  return (
    <Card id="outstanding" title="Outstanding">
      {failed ? <Failed what={`Some outstanding items (${mine.failed.join(", ")})`} retry={mine.retry} /> : null}
      {loading && !failed ? <Quiet>Checking what needs you…</Quiet> : null}
      {!loading && !failed && items.length === 0 && reminders.length === 0 ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground"><CheckCircle2 className="size-4 shrink-0" aria-hidden /> Nothing needs your attention.</p>
      ) : null}
      {items.length ? (
        <ul className="-mx-2 divide-y divide-border">
          {items.map((item) => item.kind === "approvals" || item.kind === "leave" ? (
            <li key={item.kind}>
              <Link to="/t/$tenantId/approvals" params={{ tenantId }} className={row}>
                <ClipboardCheck className="size-4 text-muted-foreground" aria-hidden />
                <span className="min-w-0 text-foreground">{item.count} {item.kind === "leave" ? (item.count === 1 ? "leave request is" : "leave requests are") : (item.count === 1 ? "timesheet is" : "timesheets are")} waiting for your decision</span>
                <span className="flex shrink-0 items-center gap-1 font-medium text-primary">Review <ArrowRight className="size-4" aria-hidden /></span>
              </Link>
            </li>
          ) : (
            <li key={`${item.kind}:${item.week}`}>
              <Link to="/t/$tenantId/time" params={{ tenantId }} search={{ week: item.week }} className={row}>
                <FileClock className="size-4 text-muted-foreground" aria-hidden />
                <span className="min-w-0">
                  <span className="block text-foreground">
                    {item.kind === "returned" ? "Timesheet returned to you" : "Draft timesheet not yet submitted"} · week of <span className="font-mono">{formatDateGB(item.week)}</span>
                  </span>
                  {item.reason ? <span className="block truncate text-xs text-muted-foreground">Reason: {item.reason}</span> : null}
                </span>
                <span className="flex shrink-0 items-center gap-1 font-medium text-primary">{item.kind === "returned" ? "Fix" : "Open"} <ArrowRight className="size-4" aria-hidden /></span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      {reminders.length ? (
        <ul className={`-mx-2 divide-y divide-border ${items.length ? "border-t border-border" : ""}`} aria-label="Reminders">
          {reminders.map((r) => (
            <li key={r.kind}>
              <Link to="/t/$tenantId/people/me" params={{ tenantId }} search={{ section: r.section }} className={row}>
                {r.kind === "training" ? <GraduationCap className="size-4 text-muted-foreground" aria-hidden /> : <BellRing className="size-4 text-muted-foreground" aria-hidden />}
                <span className="min-w-0">
                  <span className="block text-foreground">{r.text}</span>
                  <span className="block truncate text-xs text-muted-foreground">{r.detail}</span>
                </span>
                <span className="flex shrink-0 items-center gap-1 font-medium text-primary">Open <ArrowRight className="size-4" aria-hidden /></span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      {!loading && (items.length || reminders.length) ? (
        <p className="mt-3 text-xs text-muted-foreground">
          <Link to="/t/$tenantId/approvals" params={{ tenantId }} className="font-medium text-foreground underline underline-offset-4 hover:text-primary">See All Notifications</Link>
        </p>
      ) : null}
    </Card>
  );
}
