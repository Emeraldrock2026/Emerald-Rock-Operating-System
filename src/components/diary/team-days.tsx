import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { LogIn, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { TEAM_REFRESH_MS, teamDaysQuery } from "@/lib/diary-plan-data";
import { formatDateGB, weekdayIndex, type DateOnly } from "@/lib/domain/dates";
import { hoursLabel, lunchLabel, SIGN_IN_NOTE, signInTime, teamKey, timeLabel, type TeamDay } from "@/lib/domain/diary-plan";
import { placeLabel } from "@/lib/domain/whereabouts";
import { DAY_LABELS } from "@/lib/people";
import { cn } from "@/lib/utils";
import { PlaceKey, PlaceTag } from "./place-tag";

const dayName = (d: DateOnly) => `${DAY_LABELS[weekdayIndex(d)]} ${formatDateGB(d)}`;
function spoken(name: string, d: DateOnly, x: TeamDay | undefined, timeZone: string): string {
  const parts = [`${name}, ${dayName(d)}`];
  if (!x || (!x.place && !x.hours && !x.signIn)) return `${parts[0]}: nothing set`;
  parts.push(x.place ? `working: ${placeLabel(x.place, x.detail)}` : "whereabouts not set");
  if (x.hours) parts.push(x.hours.working ? `planned ${hoursLabel(x.hours)}, ${lunchLabel(x.hours).toLowerCase()}` : "not working");
  if (x.signIn) parts.push(`first OS sign-in ${signInTime(x.signIn, timeZone)}`);
  return parts.join(", ");
}

/**
 * Read-only: where each person says they are working, the hours and lunch they have planned, and the first time they
 * signed in to the OS that day. The database decides who is listed (everyone for people who manage the plan, direct
 * reports for a line manager) and never sends private blocks, notes or meetings. Looks again by itself while open.
 */
export function TeamDays(props: { tenantId: string; weeks: readonly (readonly DateOnly[])[]; today: DateOnly; timeZone: string; filter?: string }) {
  const days = props.weeks.flat();
  const first = days[0]!, last = days[days.length - 1]!;
  const q = useQuery(teamDaysQuery(props.tenantId, first, last));
  const [open, setOpen] = useState<{ id: string; name: string; day: DateOnly } | null>(null);
  const compact = props.weeks.length > 1;
  const needle = (props.filter ?? "").trim().toLowerCase();
  const people = (q.data?.people ?? []).filter((p) => p.name.toLowerCase().includes(needle));
  const at = (id: string, d: DateOnly) => q.data?.days.get(teamKey(id, d));
  const detail = open ? at(open.id, open.day) : undefined;

  return (
    <section aria-labelledby="team-days" className="min-w-0 max-w-full overflow-hidden rounded-lg border border-border bg-card p-4 shadow-card sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="team-days" className="font-display text-lg font-bold text-foreground">Where And When</h2>
        {q.data?.available ? <p role="status" className="text-xs text-muted-foreground">Read-only · refreshes by itself every {TEAM_REFRESH_MS / 1000} seconds{q.dataUpdatedAt ? ` · last checked ${signInTime(new Date(q.dataUpdatedAt).toISOString(), props.timeZone)}` : ""}</p> : null}
      </div>
      {q.error ? (
        <p role="alert" className="mt-2 flex flex-wrap items-center gap-3 text-sm text-destructive">Where and when people are working didn't load. Nothing has been changed.
          <Button type="button" variant="outline" size="sm" onClick={() => void q.refetch()}><RotateCcw className="size-4" aria-hidden /> Try Again</Button></p>
      ) : !q.data ? <p className="mt-2 text-sm text-muted-foreground">Loading where and when people are working…</p>
        : !q.data.available ? <p role="status" className="mt-2 text-sm text-muted-foreground">Planned hours, lunch and first sign-in times aren't switched on yet, so there is nothing to show here.</p>
        : q.data.people.length === 0 || (q.data.scope === "self" && q.data.people.length <= 1) ? <p className="mt-2 text-sm text-muted-foreground">Nobody reports to you, so there is nobody to show here.</p>
        : (
          <>
            <p className="mt-1 text-xs text-muted-foreground">{q.data.scope === "reports" ? "Your direct reports and you. " : ""}What each person has set in their own Diary: location, planned start to finish and lunch. Private tasks, notes and meetings are never shown.</p>
            <PlaceKey compact={compact} className="mt-3" />
            {people.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">No people match.</p> : (
              <div className="relative mt-3 overflow-x-auto rounded-md border border-border">
                <table className="w-full border-collapse text-xs" aria-label="Where and when people are working">
                  <thead>
                    <tr>
                      <th scope="col" className="sticky left-0 z-10 min-w-32 border-b border-r border-border bg-card px-2 py-1.5 text-left font-semibold">Person</th>
                      {days.map((d) => (
                        <th key={d} scope="col" title={dayName(d)} {...(d === props.today ? { "aria-current": "date" as const } : {})}
                          className={cn("border-b border-border px-1 py-1.5 text-center font-semibold", compact ? "min-w-11" : "min-w-32", weekdayIndex(d) === 0 && "border-l-2", weekdayIndex(d) >= 5 && "bg-muted/50", d === props.today && "bg-success-surface")}>
                          {compact ? <><span className="block">{DAY_LABELS[weekdayIndex(d)]?.[0]}</span><span className="block font-mono text-[10px] font-medium text-muted-foreground">{formatDateGB(d).slice(0, 5)}</span><span className="sr-only">{dayName(d)}</span></>
                            : <>{DAY_LABELS[weekdayIndex(d)]} <span className="font-mono font-medium text-muted-foreground">{formatDateGB(d).slice(0, 5)}</span></>}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {people.map((person) => (
                      <tr key={person.id} className="border-b border-border last:border-b-0">
                        <th scope="row" className="sticky left-0 z-10 max-w-44 truncate border-r border-border bg-card px-2 py-1.5 text-left font-medium">{person.name}</th>
                        {days.map((d) => {
                          const x = at(person.id, d);
                          const set = !!x && (!!x.place || !!x.hours || !!x.signIn);
                          return (
                            <td key={d} className={cn("p-0 align-top", weekdayIndex(d) === 0 && "border-l-2 border-border", weekdayIndex(d) >= 5 && "bg-muted/50")}>
                              <button type="button" onClick={() => setOpen({ id: person.id, name: person.name, day: d })} aria-label={spoken(person.name, d, x, props.timeZone)}
                                className={cn("flex w-full flex-col gap-0.5 px-1 py-1 text-left outline-hidden hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring", compact ? "min-h-10 items-center" : "min-h-16")}>
                                {x?.place ? <PlaceTag place={x.place} detail={x.detail} compact={compact} /> : null}
                                {x?.hours ? (x.hours.working
                                  ? compact ? <span className="font-mono text-[10px] leading-3 text-foreground">{timeLabel(x.hours.start)}</span>
                                    : <><span className="font-mono font-semibold text-foreground">{hoursLabel(x.hours)}</span><span className="text-[11px] text-muted-foreground">{lunchLabel(x.hours)}</span></>
                                  : <span className="text-[11px] text-muted-foreground">{compact ? "Off" : "Not working"}</span>) : null}
                                {x?.signIn && !compact ? <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground" title={SIGN_IN_NOTE}><LogIn className="size-3 shrink-0" aria-hidden /> Signed in {signInTime(x.signIn, props.timeZone)}</span> : null}
                                {!set ? <span aria-hidden className="text-muted-foreground">–</span> : null}
                              </button>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="mt-2 text-xs text-muted-foreground">{compact ? "Longer views show the location code and planned start; choose a day for its detail. " : ""}{SIGN_IN_NOTE}</p>
          </>
        )}

      {open ? (
        <Dialog open onOpenChange={(o) => { if (!o) setOpen(null); }}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>{open.name} · {dayName(open.day)}</DialogTitle>
              <DialogDescription>What this person has set in their own Diary. Read-only.</DialogDescription>
            </DialogHeader>
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
              <dt className="text-muted-foreground">Working From</dt>
              <dd>{detail?.place ? <PlaceTag place={detail.place} detail={detail.detail} /> : <span className="text-muted-foreground">Not set by this person</span>}</dd>
              <dt className="text-muted-foreground">Planned Hours</dt>
              <dd>{detail?.hours ? <span className="font-mono font-semibold">{hoursLabel(detail.hours)}</span> : <span className="text-muted-foreground">Not set by this person</span>}</dd>
              {detail?.hours?.working ? <><dt className="text-muted-foreground">Lunch</dt><dd className="font-mono">{lunchLabel(detail.hours).replace("Lunch ", "")}</dd></> : null}
              <dt className="text-muted-foreground">First OS Sign-In</dt>
              <dd>{detail?.signIn ? <span className="font-mono font-semibold">{signInTime(detail.signIn, props.timeZone)}</span> : <span className="text-muted-foreground">None recorded</span>}</dd>
            </dl>
            <p className="text-xs text-muted-foreground">{SIGN_IN_NOTE}</p>
          </DialogContent>
        </Dialog>
      ) : null}
    </section>
  );
}
