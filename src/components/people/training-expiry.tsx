import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ArrowRight, CalendarClock, CircleHelp, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { teamTrainingQuery } from "@/lib/diary-data";
import { expiryHeadline, EXPIRY_LABEL, trainingExpiry, type ExpiryItem, type ExpiryRow, type ExpiryState } from "@/lib/domain/training-expiry";
import type { DateOnly } from "@/lib/domain/dates";

const TONE: Record<ExpiryState, string> = { expired: "bg-destructive/10 text-destructive", due_soon: "bg-warning-surface text-warning-foreground", no_date: "bg-muted text-muted-foreground" };
const ICON: Record<ExpiryState, typeof AlertTriangle> = { expired: AlertTriangle, due_soon: CalendarClock, no_date: CircleHelp };

/** One reminder: what it is, its state as a labelled pill (never colour alone) and the date behind it. */
export function ExpiryLine({ item, who }: { item: ExpiryItem; who?: string }) {
  const Icon = ICON[item.state];
  return (
    <span className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 py-2 text-sm">
      <span className="min-w-0 truncate font-medium text-foreground">{who ? `${who} · ` : ""}{item.title}</span>
      <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${TONE[item.state]}`}><Icon className="size-3" aria-hidden /> {EXPIRY_LABEL[item.state]}</span>
      <span className="col-span-2 text-xs text-muted-foreground">{item.detail}</span>
    </span>
  );
}

/** A person's own reminders, from records already loaded. */
export function OwnTrainingExpiry({ rows, today }: { rows: readonly ExpiryRow[]; today: DateOnly }) {
  const s = trainingExpiry(rows, today);
  return (
    <div>
      <p className="text-sm text-muted-foreground">{expiryHeadline(s)}</p>
      {s.all.length ? <ul className="mt-1 divide-y divide-border" aria-label="Training and qualification reminders">{s.all.map((i) => <li key={i.id}><ExpiryLine item={i} /></li>)}</ul> : null}
    </div>
  );
}

/**
 * Training and qualification expiry across the business, for Owner/Admins only: the database returns other people's
 * training records to nobody else, so this panel is not offered to Resource Managers or line managers.
 */
export function TeamTrainingExpiry({ tenantId, today, people }: { tenantId: string; today: DateOnly; people: readonly { id: string; full_name: string; active: boolean }[] }) {
  const q = useQuery(teamTrainingQuery(tenantId));
  const active = new Map(people.filter((p) => p.active).map((p) => [p.id, p.full_name]));
  const s = q.data ? trainingExpiry(q.data.filter((r) => active.has(r.employee_id)), today) : null;
  return (
    <section aria-labelledby="team-training" className="rounded-lg border border-border bg-card p-5 shadow-card">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="team-training" className="font-display text-lg font-bold text-foreground">Training and qualifications</h2>
        <Link to="/t/$tenantId/people/training" params={{ tenantId }} className="inline-flex items-center gap-1 rounded font-display text-sm font-semibold text-primary underline-offset-4 outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-ring">Open training matrix <ArrowRight className="size-4" aria-hidden /></Link>
      </div>
      {q.error ? (
        <div role="alert" className="mt-2 flex flex-wrap items-center justify-between gap-3 text-sm text-destructive">
          <span>Training reminders didn't load. Nothing has been changed.</span>
          <Button type="button" variant="outline" size="sm" onClick={() => void q.refetch()}><RotateCcw className="size-4" aria-hidden /> Try again</Button>
        </div>
      ) : !s ? <p className="mt-2 text-sm text-muted-foreground">Loading training reminders…</p> : (
        <>
          <p className="mt-1 text-sm text-muted-foreground">{expiryHeadline(s)}, across active people.</p>
          {s.all.length ? (
            <ul className="mt-2 divide-y divide-border">
              {s.all.map((i) => (
                <li key={i.id}>
                  <Link to="/t/$tenantId/people/$employeeId" params={{ tenantId, employeeId: i.employeeId }} search={{ section: "training" }} className="block rounded outline-hidden hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
                    <ExpiryLine item={i} who={active.get(i.employeeId) ?? "Person"} />
                  </Link>
                </li>
              ))}
            </ul>
          ) : null}
          <p className="mt-2 text-xs text-muted-foreground">From each person's own training records. A completed certification with no expiry date is listed separately because it can't be checked; nothing is assumed to be valid. Shown to Owner/Admins only.</p>
        </>
      )}
    </section>
  );
}
