import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ArrowRight, BellRing, CalendarDays, CalendarRange, CheckCircle2, ClipboardCheck, Clock, Flag, MapPin, NotebookPen } from "lucide-react";
import type { ReactNode } from "react";
import { useMyPlan } from "@/components/diary/use-my-plan";
import { MyStarterCard, StartersLink } from "@/components/people/starters";
import { OwnTrainingExpiry } from "@/components/people/training-expiry";
import { TrainingMatrixLink } from "@/components/people/training-matrix";
import { DayDetail, FLAG_CHIP, GAP_CHIP } from "@/components/planner/planner-board";
import { flagInboxQuery, myFlagsQuery } from "@/lib/diary-data";
import { addDays, formatDateGB, weekdayIndex } from "@/lib/domain/dates";
import { openFlags } from "@/lib/domain/flags";
import { longDateGB } from "@/lib/domain/home";
import type { SpaceSection } from "@/lib/domain/my-space";
import { can } from "@/lib/domain/permissions";
import { formatPlanHours, groupDay } from "@/lib/domain/planner-view";
import { placeLabel, weekAhead } from "@/lib/domain/whereabouts";
import { trainingQuery } from "@/lib/my-space-data";
import { useMyNotifications } from "@/lib/notifications-data";
import { DAY_LABELS } from "@/lib/people";
import { useTenant } from "@/lib/use-tenant";
import { cn } from "@/lib/utils";
import { CARD, type Viewer } from "./shared";

const H = "font-display text-xl font-bold text-foreground";
const ROW = "grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-md px-2 py-2 text-sm outline-hidden hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring";
const TONE = { overdue: "text-destructive", soon: "text-warning-foreground", open: "text-muted-foreground" } as const;

/**
 * The employee dashboard at the top of My space: today's work, the week ahead with whereabouts, what needs doing,
 * training and qualification reminders, and quick links. Every figure is read from the person's own records with the
 * same rules as the Planner and Notifications; nothing is assumed and nothing is written by opening it.
 */
export function EmployeeDashboard({ v, onSelect }: { v: Viewer; onSelect: (s: SpaceSection) => void }) {
  const { ctx, user, tenantId } = useTenant();
  const a = ctx.access;
  const canPlan = a ? can(a, "allocations.view_own") : false;
  const days = weekAhead(v.today);
  const p = useMyPlan(tenantId, v.employee.id, v.today, addDays(v.today, 6), { plan: canPlan, projects: a ? can(a, "projects.view_allocated") : false });
  const mine = useMyNotifications(ctx, tenantId, user.id);
  const flags = useQuery(myFlagsQuery(tenantId));
  const inbox = useQuery({ ...flagInboxQuery(tenantId), retry: false });
  const training = useQuery(trainingQuery(tenantId, v.employee.id));
  const today = p.dayOf(v.today);
  const todayEntries = p.entriesOf(v.today);
  const todayPlace = p.placeOf(v.today);
  const myOpen = flags.data ? openFlags(flags.data) : 0;
  const toMe = inbox.data ? openFlags(inbox.data) : 0;
  const personal = mine.list.filter((n) => n.kind !== "flag");
  const nothing = !mine.loading && personal.length === 0 && myOpen === 0 && toMe === 0;
  const section = (s: SpaceSection, children: ReactNode) => <button type="button" onClick={() => onSelect(s)} className={cn(ROW, "w-full text-left")}>{children}</button>;
  const quick: { label: string; icon: typeof Clock; node: (c: ReactNode) => ReactNode }[] = [
    { label: "My Diary", icon: NotebookPen, node: (c) => <button type="button" onClick={() => onSelect("diary")} className={QUICK}>{c}</button> },
    ...(a && can(a, "time.own") ? [{ label: "Timesheet", icon: Clock, node: (c: ReactNode) => <Link to="/t/$tenantId/time" params={{ tenantId }} className={QUICK}>{c}</Link> }] : []),
    { label: "Book Leave", icon: CalendarDays, node: (c) => <button type="button" onClick={() => onSelect("leave")} className={QUICK}>{c}</button> },
    { label: "Leave & Absence Calendar", icon: CalendarRange, node: (c) => <Link to="/t/$tenantId/people/absence" params={{ tenantId }} className={QUICK}>{c}</Link> },
    ...(canPlan ? [{ label: a && can(a, "allocations.view_all") ? "Planner" : "My Work", icon: CalendarRange, node: (c: ReactNode) => <Link to="/t/$tenantId/planner" params={{ tenantId }} className={QUICK}>{c}</Link> }] : []),
    { label: "Notifications", icon: BellRing, node: (c) => <Link to="/t/$tenantId/approvals" params={{ tenantId }} className={QUICK}>{c}</Link> },
  ];

  return (
    <div className="space-y-5" aria-label="My dashboard">
      <div className="grid gap-5 lg:grid-cols-2">
        <section aria-labelledby="dash-today" className={CARD}>
          <h3 id="dash-today" className={H}>Today</h3>
          <p className="text-sm text-muted-foreground">{longDateGB(v.today)}</p>
          {p.error ? <p role="alert" className="mt-3 text-sm text-destructive">Today's plan didn't load. Nothing has been changed.</p>
            : !p.ready ? <p className="mt-3 text-sm text-muted-foreground">Loading today…</p> : (
              <div className="mt-3 space-y-2 text-sm">
                <p className="flex flex-wrap items-center gap-2" aria-label="Today's summary">
                  {today.block?.kind === "closed" ? <span className="plan-closed rounded border px-1.5 py-0.5 text-xs font-semibold">Closed: {today.block.name}</span> : null}
                  {today.block?.kind === "away" ? <span className="rounded bg-plan-leave px-1.5 py-0.5 text-xs font-semibold text-plan-leave-fg">Unavailable (leave or absence)</span> : null}
                  {today.part ? <span className="rounded bg-plan-leave px-1.5 py-0.5 text-xs font-semibold text-plan-leave-fg">{today.part.part === "am" ? "Unavailable This Morning" : "Unavailable This Afternoon"} (leave)</span> : null}
                  {!p.planOn ? <span className="text-muted-foreground">Planned work isn't shown because planning isn't switched on for you.</span>
                    : p.noPattern ? <span className="text-muted-foreground">Your working hours aren't set, so free hours can't be shown.</span>
                    : today.block || today.available > 0 || today.booked > 0 ? <span className="font-medium">{today.booked} of {today.available} h planned</span>
                    : <span className="text-muted-foreground">Not a working day</span>}
                  {today.free > 0 ? <span className={GAP_CHIP}>{formatPlanHours(today.free)} free</span> : null}
                  {today.over > 0 ? <span className={FLAG_CHIP}><AlertTriangle className="size-3" aria-hidden /> Over {formatPlanHours(today.over)}</span> : null}
                  {today.clash ? <span className={FLAG_CHIP}><AlertTriangle className="size-3" aria-hidden /> Clash</span> : null}
                </p>
                {p.planOn && todayEntries.length ? (
                  <ul className="divide-y rounded-md border" aria-label="Today's work">
                    {groupDay(todayEntries).map((g) => { const l = p.lookOf(g.kind, g.ref); return (
                      <li key={g.key} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 p-2">
                        <span style={l.style} className="rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold leading-4">{l.code}</span>
                        <span className="min-w-0 truncate">{l.name}</span><span className="shrink-0 font-mono">{formatPlanHours(g.hours)}</span>
                      </li>); })}
                  </ul>
                ) : p.planOn && !today.block ? <p className="text-muted-foreground">Nothing is planned for you today.</p> : null}
                <p className="flex flex-wrap items-center gap-1.5">
                  <MapPin className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  {p.whereError ? <span className="text-destructive">Whereabouts didn't load.</span> : todayPlace ? <span>Working: {placeLabel(todayPlace.place, todayPlace.detail)}</span> : <span className="text-muted-foreground">Where you're working isn't set.</span>}
                  <button type="button" onClick={() => onSelect("diary")} className="rounded font-medium text-primary underline-offset-4 outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-ring">{todayPlace ? "Change In Diary" : "Set In Diary"}</button>
                </p>
              </div>
            )}
        </section>

        <section aria-labelledby="dash-actions" className={CARD}>
          <h3 id="dash-actions" className={H}>Action Items</h3>
          {mine.failed.length ? <p role="alert" className="mt-2 text-sm text-destructive">Some items didn't load ({mine.failed.join(", ")}), so this list may be incomplete.</p> : null}
          {mine.loading && !mine.failed.length ? <p className="mt-3 text-sm text-muted-foreground">Checking what needs you…</p> : null}
          {nothing && !mine.failed.length ? <p className="mt-3 flex items-center gap-2 text-sm text-muted-foreground"><CheckCircle2 className="size-4 shrink-0" aria-hidden /> Nothing needs you right now.</p> : null}
          <ul className="mt-2 space-y-0.5">
            {toMe > 0 ? <li><Link to="/t/$tenantId/approvals" params={{ tenantId }} className={ROW}><Flag className="size-4 text-muted-foreground" aria-hidden /><span className="min-w-0"><span className="block truncate font-medium">{toMe} {toMe === 1 ? "issue" : "issues"} flagged to you by your team</span><span className="block text-xs text-muted-foreground">Read and resolve in Notifications</span></span><ArrowRight className="size-4 text-primary" aria-hidden /></Link></li> : null}
            {personal.slice(0, 6).map((n) => {
              const body = <><ClipboardCheck className="size-4 text-muted-foreground" aria-hidden /><span className="min-w-0"><span className="block truncate font-medium">{n.title}</span><span className={`block text-xs ${TONE[n.urgency]}`}>{n.detail}</span></span><ArrowRight className="size-4 text-primary" aria-hidden /></>;
              return (
                <li key={n.key}>
                  {n.link.to === "time" ? <Link to="/t/$tenantId/time" params={{ tenantId }} search={{ week: n.link.week }} className={ROW}>{body}</Link>
                    : n.link.to === "space" ? section(n.link.section, body)
                    : n.link.to === "finance" ? <Link to="/t/$tenantId/finance" params={{ tenantId }} search={{ view: "dashboard", project: n.link.project }} className={ROW}>{body}</Link>
                    : <Link to="/t/$tenantId/approvals" params={{ tenantId }} className={ROW}>{body}</Link>}
                </li>
              );
            })}
            {myOpen > 0 ? <li>{section("diary", <><Flag className="size-4 text-muted-foreground" aria-hidden /><span className="min-w-0"><span className="block truncate font-medium">{myOpen} open {myOpen === 1 ? "flag" : "flags"} with your line manager</span><span className="block text-xs text-muted-foreground">See them in your Diary</span></span><ArrowRight className="size-4 text-primary" aria-hidden /></>)}</li> : null}
          </ul>
          {personal.length > 6 ? <p className="mt-1 text-xs text-muted-foreground"><Link to="/t/$tenantId/approvals" params={{ tenantId }} className="font-medium text-primary underline-offset-4 hover:underline">See All {personal.length} In Notifications</Link></p> : null}
        </section>
      </div>

      {v.isSelf ? <MyStarterCard tenantId={tenantId} today={v.today} tz={ctx.tenant?.timezone ?? "Europe/London"} /> : null}

      <section aria-labelledby="dash-week" className={CARD}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 id="dash-week" className={H}>Week Ahead</h3>
          <button type="button" onClick={() => onSelect("diary")} className="inline-flex items-center gap-1 rounded font-display text-sm font-semibold text-primary underline-offset-4 outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-ring">Open My Diary <ArrowRight className="size-4" aria-hidden /></button>
        </div>
        <p className="text-sm text-muted-foreground">{formatDateGB(days[0]!)} to {formatDateGB(days[6]!)}: planned work from the Planner, leave, closures and where you'll be working.</p>
        {p.error ? <p role="alert" className="mt-3 text-sm text-destructive">The week ahead didn't load. Nothing has been changed.</p>
          : !p.ready ? <p className="mt-3 text-sm text-muted-foreground">Loading the week ahead…</p> : (
            <ul className="mt-2 divide-y divide-border" aria-label="Week ahead by day">
              {days.map((d) => { const x = p.dayOf(d); const w = p.placeOf(d); const block = p.blockOf(d); return (
                <li key={d} className="grid grid-cols-[5rem_minmax(0,1fr)] items-center gap-2 py-2" aria-label={`${DAY_LABELS[weekdayIndex(d)]} ${formatDateGB(d)}`}>
                  <span className={cn("text-xs font-medium", d === v.today && "font-bold text-primary")}>{DAY_LABELS[weekdayIndex(d)]} {formatDateGB(d).slice(0, 5)}</span>
                  {p.planOn ? <DayDetail x={x} groups={groupDay(p.entriesOf(d))} lookOf={p.lookOf} filter="" wide place={w ? placeLabel(w.place, w.detail) : null} />
                    : <span className="text-xs text-muted-foreground">{block ? (block.kind === "closed" ? `Closed: ${block.name}` : "Unavailable (leave or absence)") : w ? placeLabel(w.place, w.detail) : "–"}</span>}
                </li>); })}
            </ul>
          )}
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <section aria-labelledby="dash-training" className={CARD}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 id="dash-training" className={H}>Training And Qualifications</h3>
            <button type="button" onClick={() => onSelect("training")} className="inline-flex items-center gap-1 rounded font-display text-sm font-semibold text-primary underline-offset-4 outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-ring">Open Training <ArrowRight className="size-4" aria-hidden /></button>
          </div>
          {training.error ? <p role="alert" className="mt-2 text-sm text-destructive">Training didn't load.</p> : training.data === undefined ? <p className="mt-2 text-sm text-muted-foreground">Loading…</p>
            : <div className="mt-1"><OwnTrainingExpiry today={v.today} rows={training.data.map((t) => ({ id: t.id, employee_id: v.employee.id, kind: t.kind, title: t.title, status: t.status, expires_on: t.expires_on }))} /></div>}
          <p className="mt-2 text-xs text-muted-foreground">Expired, due within 30 days, and completed certifications with no expiry date recorded are listed separately. Add or correct dates in Training.</p>
          {v.isSelf ? <p className="mt-2"><TrainingMatrixLink tenantId={tenantId} /></p> : null}
          {v.isSelf ? <p className="mt-2"><StartersLink tenantId={tenantId} /></p> : null}
        </section>
        <section aria-labelledby="dash-links" className={CARD}>
          <h3 id="dash-links" className={H}>Quick Links</h3>
          <ul className="mt-3 grid grid-cols-2 gap-2">
            {quick.map((q) => <li key={q.label}>{q.node(<><q.icon className="size-5 shrink-0 text-primary" strokeWidth={1.6} aria-hidden /> <span className="min-w-0 truncate">{q.label}</span></>)}</li>)}
          </ul>
        </section>
      </div>
    </div>
  );
}

const QUICK = "flex min-h-12 w-full items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-left font-display text-sm font-semibold text-foreground outline-hidden transition-colors hover:border-primary hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring";
