import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowRight, CalendarDays, ChevronLeft, ChevronRight, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { absenceCalendarQuery } from "@/lib/absence-data";
import { approvalSummaryQuery } from "@/lib/approvals-data";
import { closuresQuery } from "@/lib/calendar-data";
import { ABSENCE_LABEL, absenceCell, absenceScopeText, absenceSpans, cellLabel, peopleAway, type AbsenceCell } from "@/lib/domain/absence";
import { closedDays } from "@/lib/domain/calendar";
import { addDays, formatDateGB, startOfWeek, type DateOnly } from "@/lib/domain/dates";
import { dayLabelGB } from "@/lib/domain/home";
import { cn } from "@/lib/utils";

const LINK = "inline-flex items-center gap-1 rounded font-display text-sm font-semibold text-primary underline-offset-4 outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-ring";
const TONE: Record<NonNullable<AbsenceCell>["kind"], string> = {
  sickness: "bg-destructive/10 text-destructive",
  leave: "bg-plan-leave text-plan-leave-fg",
  unavailable: "bg-plan-leave text-plan-leave-fg",
  pending: "border border-dashed border-border text-muted-foreground",
  closed: "bg-plan-closed/50 text-foreground",
};

export function AbsenceCalendarLink({ tenantId, className }: { tenantId: string; className?: string }) {
  return <Link to="/t/$tenantId/people/absence" params={{ tenantId }} className={className ?? LINK}><CalendarDays className="size-4" aria-hidden /> Leave &amp; absence calendar</Link>;
}

/** A week of who is off, by name and date. Read-only: the database decides who is listed and whether a reason kind comes back. */
export function AbsenceCalendarView({ tenantId, today, monday, onMonday }: { tenantId: string; today: DateOnly; monday: DateOnly; onMonday: (next: DateOnly) => void }) {
  const dates = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const sunday = addDays(monday, 6);
  const q = useQuery(absenceCalendarQuery(tenantId, monday, sunday));
  const closures = useQuery(closuresQuery(tenantId));
  const approvals = useQuery(approvalSummaryQuery(tenantId));
  const thisWeek = startOfWeek(today);
  const retry = () => { void q.refetch(); void closures.refetch(); };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-3 shadow-card">
        <h2 className="font-display text-base font-bold text-foreground" aria-live="polite">Week Of <span className="font-mono">{formatDateGB(monday)}</span> To <span className="font-mono">{formatDateGB(sunday)}</span></h2>
        <div className="flex flex-wrap gap-1">
          <Button type="button" variant="outline" size="sm" onClick={() => onMonday(addDays(monday, -7))}><ChevronLeft className="size-4" aria-hidden /> Previous Week</Button>
          <Button type="button" variant="outline" size="sm" disabled={monday === thisWeek} onClick={() => onMonday(thisWeek)}>Today</Button>
          <Button type="button" variant="outline" size="sm" onClick={() => onMonday(addDays(monday, 7))}>Next Week <ChevronRight className="size-4" aria-hidden /></Button>
        </div>
      </div>

      {q.error || closures.error ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive bg-destructive/10 p-4 text-sm text-destructive">
          <span>The leave and absence calendar didn't load. Nothing has been changed.</span>
          <Button type="button" variant="outline" size="sm" onClick={retry}><RotateCcw className="size-4" aria-hidden /> Try Again</Button>
        </div>
      ) : !q.data || !closures.data ? <p className="text-sm text-muted-foreground">Loading the calendar…</p> : (() => {
        const cal = q.data; const closed = closedDays(closures.data, monday, sunday);
        if (cal.people.length === 0) return <p className="rounded-md border border-dashed border-border p-4 text-sm text-muted-foreground">{absenceScopeText(cal.scope)}</p>;
        const away = peopleAway(cal, dates, closed);
        const kinds = cal.scope === "all" ? (["leave", "sickness", "pending", "closed"] as const) : (["unavailable", "leave", "sickness", "pending", "closed"] as const);
        const name = (p: { id: string; full_name: string }) => cal.scope === "all" && p.id !== cal.me
          ? <Link to="/t/$tenantId/people/$employeeId" params={{ tenantId, employeeId: p.id }} search={{ section: "leave" }} className="font-medium text-foreground underline-offset-4 hover:underline">{p.full_name}</Link>
          : <span className="font-medium text-foreground">{p.full_name}{p.id === cal.me ? " (you)" : ""}</span>;
        return (
          <>
            <p role="status" className="text-sm text-foreground">{away === 0 ? "Nobody listed is off this week." : `${away} of ${cal.people.length} ${cal.people.length === 1 ? "person" : "people"} listed ${away === 1 ? "is" : "are"} off at some point this week.`} <span className="text-muted-foreground">{absenceScopeText(cal.scope)}</span></p>

            <div className="hidden overflow-x-auto rounded-lg border border-border bg-card shadow-card md:block">
              <table className="w-full min-w-[46rem] border-collapse text-sm">
                <caption className="sr-only">Leave and absence by person, {formatDateGB(monday)} to {formatDateGB(sunday)}</caption>
                <thead>
                  <tr className="border-b border-border bg-muted/50 text-left">
                    <th scope="col" className="sticky left-0 z-10 bg-muted px-3 py-2 font-display font-semibold text-foreground">Person</th>
                    {dates.map((d) => <th key={d} scope="col" className={cn("px-2 py-2 font-mono text-xs font-semibold", d === today ? "text-primary" : "text-foreground")}>{dayLabelGB(d)}{d === today ? " · Today" : ""}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {cal.people.map((p) => (
                    <tr key={p.id} className="border-b border-border last:border-0">
                      <th scope="row" className="sticky left-0 z-10 bg-card px-3 py-2 text-left font-normal">{name(p)}</th>
                      {dates.map((d) => {
                        const c = absenceCell(cal, p.id, d, closed);
                        return <td key={d} className="px-1.5 py-1.5 align-top" aria-label={`${p.full_name}, ${dayLabelGB(d)}: ${c ? cellLabel(c) : "nothing recorded"}`}>{c ? <span className={cn("block truncate rounded px-1.5 py-1 text-xs font-semibold", TONE[c.kind])} title={cellLabel(c)}>{c.kind === "closed" ? "Closed" : `${ABSENCE_LABEL[c.kind]}${c.part === "am" ? " · AM" : c.part === "pm" ? " · PM" : ""}`}</span> : <span className="block px-1.5 py-1 text-xs text-muted-foreground" aria-hidden>–</span>}</td>;
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <ul className="space-y-2 md:hidden" aria-label="Leave and absence by person">
              {cal.people.map((p) => {
                const spans = absenceSpans(cal, p.id, dates, closed);
                return (
                  <li key={p.id} className="rounded-lg border border-border bg-card p-3 shadow-card" aria-label={p.full_name}>
                    <p className="text-sm">{name(p)}</p>
                    {spans.length === 0 ? <p className="mt-1 text-xs text-muted-foreground">Nothing recorded this week.</p> : (
                      <ul className="mt-2 space-y-1">
                        {spans.map((s) => <li key={s.from} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 text-xs"><span className="font-mono text-foreground">{s.from === s.to ? dayLabelGB(s.from) : `${dayLabelGB(s.from)} – ${dayLabelGB(s.to)}`}</span><span className={cn("rounded px-1.5 py-0.5 font-semibold", TONE[s.kind])}>{s.label}</span></li>)}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>

            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-label="Key">
              {kinds.filter((k) => cal.scope !== "own" || k !== "unavailable").map((k) => <li key={k} className="flex items-center gap-1.5"><span className={cn("inline-block size-3 rounded-sm", TONE[k])} aria-hidden /> {k === "closed" ? "Business closed" : ABSENCE_LABEL[k]}{k === "pending" ? " (not yet approved; doesn't block planned work)" : ""}</li>)}
            </ul>
            <p className="text-xs text-muted-foreground">Only approved holiday and recorded sickness make someone unavailable. Days a person doesn't work are left blank. Planned work is never moved by this calendar: clashes are flagged in the Planner.</p>
          </>
        );
      })()}

      <p className="flex flex-wrap gap-x-5 gap-y-2">
        <Link to="/t/$tenantId/people/me" params={{ tenantId }} search={{ section: "leave" }} className={LINK}>Your Holiday And Sickness <ArrowRight className="size-4" aria-hidden /></Link>
        {approvals.data?.approver ? <Link to="/t/$tenantId/approvals" params={{ tenantId }} className={LINK}>Leave Approvals{approvals.data.leave ? ` (${approvals.data.leave} Waiting)` : ""} <ArrowRight className="size-4" aria-hidden /></Link> : null}
      </p>
    </div>
  );
}
