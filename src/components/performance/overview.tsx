import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, HeartHandshake } from "lucide-react";
import { CARD, Empty, HINT, Load } from "@/components/my-space/shared";
import { formatDateGB } from "@/lib/domain/dates";
import { quarterOf } from "@/lib/domain/my-space";
import { AGENDAS, overviewRows, overviewScopeText, type PersonSummary } from "@/lib/domain/performance";
import { performanceOverviewQuery, performancePersonQuery } from "@/lib/performance-data";
import { ConversationsSection } from "./conversations";
import { DevelopmentPlanSection } from "./development-plan";
import { ReviewsSection } from "./reviews";

const LINK = "inline-flex items-center gap-1.5 rounded font-display text-sm font-semibold text-primary underline-offset-4 outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-ring";
export function PerformanceLink({ tenantId, className }: { tenantId: string; className?: string }) {
  return <Link to="/t/$tenantId/people/performance" params={{ tenantId }} className={className ?? LINK}><HeartHandshake className="size-4" aria-hidden /> Performance &amp; development</Link>;
}

/** Next meetings and outstanding commitments for the people this viewer supports. The database decides who is listed. */
export function PerformanceOverview({ tenantId, today }: { tenantId: string; today: string }) {
  const q = useQuery(performanceOverviewQuery(tenantId));
  return (
    <Load q={q} what="Performance & development">{(o) => {
      const day = o.today ?? today; const rows = overviewRows(o, day); const now = quarterOf(day);
      const noNext = rows.filter((r) => !r.next).length; const overdue = rows.reduce((n, r) => n + r.overdue, 0); const mine = rows.reduce((n, r) => n + r.openManager, 0);
      return (
        <div className="space-y-4">
          <p role="status" className="text-sm text-muted-foreground">{overviewScopeText(o.scope)}</p>
          {o.scope === "none" ? <p><Link to="/t/$tenantId/people/me" params={{ tenantId }} search={{ section: "check-ins" }} className={LINK}>Open My Check-ins In My Space <ArrowRight className="size-4" aria-hidden /></Link></p> : (
            <>
              <section aria-label="Overview totals" className={CARD}>
                <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {([["People", rows.length], ["No next meeting booked", noNext], ["Overdue commitments", overdue], ["Manager commitments open", mine]] as const).map(([l, n]) => <div key={l}><dt className={HINT}>{l}</dt><dd className="font-display text-2xl font-bold text-foreground">{n}</dd></div>)}
                </dl>
              </section>
              {rows.length === 0 ? <Empty>Nobody to show yet.</Empty> : <ul aria-label="People" className="grid gap-3 lg:grid-cols-2">{rows.map((r) => <PersonRow key={r.person.id} r={r} tenantId={tenantId} quarter={`Q${now.quarter} ${now.year}`} today={day} />)}</ul>}
            </>
          )}
        </div>
      );
    }}</Load>
  );
}

function PersonRow({ r, tenantId, quarter, today }: { r: PersonSummary; tenantId: string; quarter: string; today: string }) {
  const p = r.person;
  return (
    <li className={`${CARD} space-y-2 ${r.needsAttention ? "border-warning" : ""}`}>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
        <div className="min-w-0">
          <Link to="/t/$tenantId/people/performance" params={{ tenantId }} search={{ person: p.id }} className="font-display text-lg font-bold text-foreground underline-offset-4 outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-ring">{p.full_name}</Link>
          <p className={`truncate ${HINT}`}>{p.job_title || "No job title set"}{p.manager_name ? ` · line manager ${p.manager_name}` : " · no line manager set"}</p>
        </div>
        <Link to="/t/$tenantId/people/performance" params={{ tenantId }} search={{ person: p.id }} aria-label={`Open ${p.full_name}`} className={LINK}>Open <ArrowRight className="size-4" aria-hidden /></Link>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
        <div><dt className={HINT}>Next Meeting</dt><dd className={r.next ? "text-foreground" : "font-semibold text-warning-foreground"}>{r.next ? <><span className="font-mono">{formatDateGB(r.next.date)}</span> · {AGENDAS[r.next.type].label}</> : "None booked"}{r.missed ? <span className="block text-xs font-semibold text-destructive">{r.missed} past date still marked scheduled</span> : null}</dd></div>
        <div><dt className={HINT}>Last Held</dt><dd className="text-foreground">{p.last_held ? <span className="font-mono">{formatDateGB(p.last_held)}</span> : "None recorded"}</dd></div>
        <div><dt className={HINT}>Open Commitments</dt><dd className="text-foreground">{r.openEmployee} theirs · {r.openManager} manager{r.overdue ? <span className="block text-xs font-semibold text-destructive">{r.overdue} overdue</span> : null}</dd></div>
        <div><dt className={HINT}>Objectives</dt><dd className="text-foreground">{r.goalsActive} live{r.goalsOverdue ? <span className="block text-xs font-semibold text-destructive">{r.goalsOverdue} past target date</span> : null}</dd></div>
        <div className="col-span-2"><dt className={HINT}>{quarter} Review</dt><dd className="text-foreground">{p.review === "completed" ? "Completed" : p.review === "open" ? "Open" : "Not started"}</dd></div>
      </dl>
      {p.actions.length ? (
        <ul aria-label={`${p.full_name} open commitments`} className="space-y-0.5 border-t border-border pt-2 text-sm">
          {p.actions.slice(0, 3).map((a) => <li key={a.id} className={a.due_on && a.due_on < today ? "text-destructive" : "text-foreground"}>{a.description} <span className="text-xs text-muted-foreground">· {a.owner === "manager" ? "manager" : "theirs"}{a.due_on ? ` · due ${formatDateGB(a.due_on)}` : ""}</span></li>)}
          {p.actions.length > 3 ? <li className={HINT}>and {p.actions.length - 3} more</li> : null}
        </ul>
      ) : null}
    </li>
  );
}

/** One person's shared conversations, reviews and development plan, for their line manager or an Owner/Admin. */
export function PersonPerformanceView({ tenantId, employeeId, today }: { tenantId: string; employeeId: string; today: string }) {
  const q = useQuery(performancePersonQuery(tenantId, employeeId));
  const H = "font-display text-2xl font-bold text-foreground";
  return (
    <Load q={q} what="This person's records">{(p) => (
      <div className="space-y-8">
        <div>
          <h2 className="font-display text-3xl font-bold text-foreground">{p.employee.full_name}</h2>
          <p className="text-sm text-muted-foreground">{p.employee.job_title || "No job title set"} · {p.viewer === "manager" ? "You are their line manager: you see what has been shared with you." : p.viewer === "self" ? "These are your own records." : "You see these as an Owner/Admin."}</p>
        </div>
        <section aria-labelledby="pp-conv" className="space-y-3"><h3 id="pp-conv" className={H}>Conversations</h3><ConversationsSection tenantId={tenantId} employeeId={employeeId} today={today} /></section>
        <section aria-labelledby="pp-rev" className="space-y-3"><h3 id="pp-rev" className={H}>Quarterly Reviews</h3><ReviewsSection tenantId={tenantId} employeeId={employeeId} today={today} /></section>
        <section aria-labelledby="pp-dev" className="space-y-3"><h3 id="pp-dev" className={H}>Development Plan</h3><DevelopmentPlanSection tenantId={tenantId} employeeId={employeeId} today={today} /></section>
      </div>
    )}</Load>
  );
}
