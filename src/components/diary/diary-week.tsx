import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { AlertTriangle, Flag, Lock, Plus, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { DayDetail, FLAG_CHIP } from "@/components/planner/planner-board";
import { RangeControls } from "@/components/planner/range-controls";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { friendlyError } from "@/lib/db-errors";
import { clearWhereabouts, setWhereabouts } from "@/lib/diary-data";
import { formatDateGB, startOfWeek, weekDates, type DateOnly } from "@/lib/domain/dates";
import { formatPlanHours, groupDay, planTotals, rangeLabel } from "@/lib/domain/planner-view";
import { DETAIL_MAX, PLACES, whereChange } from "@/lib/domain/whereabouts";
import { DAY_LABELS } from "@/lib/people";
import { cn } from "@/lib/utils";
import { useMyPlan } from "./use-my-plan";

export interface DiaryNote { id: string; version: number; entry_date: string; title: string; body: string }

/**
 * The person's own week: what the Planner has booked for them (read-only, same colours, codes, gaps and clashes),
 * approved leave and closure days, where they say they are working, and their private notes. Whereabouts is the only
 * thing set here that anyone else can see, and only people who manage the plan.
 */
export function DiaryWeek(props: {
  tenantId: string; employeeId: string; today: DateOnly; can: { plan: boolean; projects: boolean };
  notes: readonly DiaryNote[]; onNewNote: (date: DateOnly) => void; onEditNote: (n: DiaryNote) => void; onFlag: (date: DateOnly) => void;
}) {
  const { tenantId, employeeId, today } = props;
  const thisMonday = startOfWeek(today);
  const [monday, setMonday] = useState(thisMonday);
  const days = weekDates(monday);
  const p = useMyPlan(tenantId, employeeId, monday, days[6]!, props.can);
  const qc = useQueryClient();
  const where = useMutation({
    mutationFn: async (a: { day: DateOnly; place: string; detail: string }) => {
      const c = whereChange(p.placeOf(a.day), a.place, a.detail);
      if (c.do === "set") await setWhereabouts(tenantId, employeeId, a.day, c.place, c.detail);
      else if (c.do === "clear") await clearWhereabouts(tenantId, employeeId, a.day);
      return c.do;
    },
    onSuccess: (did) => { if (did !== "none") toast.success(did === "clear" ? "Whereabouts cleared." : "Whereabouts saved."); },
    onError: (e) => toast.error(friendlyError(e)),
    onSettled: () => qc.invalidateQueries({ queryKey: ["tenant", tenantId, "whereabouts"] }),
  });
  // Weekends appear only when something is on them.
  const shown = days.map((d, i) => ({ d, i })).filter(({ d, i }) => i < 5 || p.entriesOf(d).length > 0 || !!p.placeOf(d) || props.notes.some((n) => n.entry_date === d));
  const totals = planTotals(days.map((d) => p.dayOf(d)));

  return (
    <section aria-labelledby="diary-week" className="space-y-3">
      <h3 id="diary-week" className="font-display text-2xl font-bold text-foreground">{monday === thisMonday ? "This week" : `Week of ${formatDateGB(monday)}`}</h3>
      <div className="flex flex-wrap items-end gap-x-3 gap-y-2">
        <RangeControls id="dfrom" monday={monday} thisMonday={thisMonday} span={1} lookaheads={[1]} onChange={(n) => { if (n.from) setMonday(n.from); }} />
      </div>
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm" role="status" aria-label="Week summary">
        <span className="font-medium">{rangeLabel(monday, 1)}</span>
        {!p.planOn ? <span className="text-muted-foreground">Planned work isn't shown because planning isn't switched on for you.</span>
          : !p.ready ? null : p.noPattern ? <span className="text-muted-foreground">Your working hours aren't set, so free hours can't be shown.</span> : (
            <>
              <span className="text-muted-foreground">{totals.booked} of {totals.available} h planned</span>
              <span className={cn("font-semibold", totals.free > 0 ? "text-destructive" : "text-muted-foreground")}>{totals.free > 0 ? `${formatPlanHours(totals.free)} unallocated` : "No unallocated hours"}</span>
              {totals.clashDays ? <span className={FLAG_CHIP}><AlertTriangle className="size-3" aria-hidden /> {totals.clashDays} clash {totals.clashDays === 1 ? "day" : "days"}</span> : null}
              {totals.over > 0 ? <span className={FLAG_CHIP}><AlertTriangle className="size-3" aria-hidden /> Over {formatPlanHours(totals.over)}</span> : null}
            </>
          )}
      </p>
      {p.error ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-4 text-sm text-destructive">
          <span>Part of this week didn't load, so planned work, leave or closure days may be missing below. Nothing has been changed.</span>
          <Button type="button" variant="outline" size="sm" onClick={p.refetch}><RotateCcw className="size-4" aria-hidden /> Try again</Button>
        </div>
      ) : null}
      {p.whereError ? <p role="alert" className="text-sm text-destructive">Your whereabouts didn't load, so they can't be changed just now.</p> : null}

      <ol aria-label="Week by day" style={{ "--cols": shown.length } as React.CSSProperties}
        className="grid gap-3 md:grid-cols-[repeat(var(--cols),minmax(0,1fr))] md:gap-0 md:divide-x md:divide-border md:overflow-hidden md:rounded-lg md:border md:border-border md:bg-card md:shadow-card">
        {shown.map(({ d, i }) => {
          const x = p.dayOf(d);
          const block = p.blockOf(d);
          const place = p.placeOf(d);
          const notes = props.notes.filter((n) => n.entry_date === d);
          const label = `${DAY_LABELS[i]} ${formatDateGB(d)}`;
          return (
            <li key={d} aria-label={label} {...(d === today ? { "aria-current": "date" as const } : {})}
              className={cn("min-w-0 rounded-lg border border-border bg-card md:rounded-none md:border-0 md:bg-transparent", block && "bg-muted/50 md:bg-muted/50")}>
              <p className={cn("border-b border-border px-3 py-2 font-display text-base font-bold text-foreground md:text-center", d === today && "bg-success-surface ring-2 ring-inset ring-primary")}>
                {DAY_LABELS[i]} <span className="font-mono text-sm font-medium">{formatDateGB(d).slice(0, 5)}</span>
              </p>
              <div className="space-y-2 p-2">
                {p.planOn && p.ready ? (
                  <div aria-label={`Planned work on ${label}`}>
                    {!block && (x.available > 0 || x.booked > 0) ? <p className="mb-1 text-[11px] text-muted-foreground">{x.booked} of {x.available} h planned</p> : null}
                    <DayDetail x={x} groups={groupDay(p.entriesOf(d))} lookOf={p.lookOf} filter="" />
                    {p.entriesOf(d).length ? (
                      <ul className="mt-1 space-y-0.5 text-[11px] text-muted-foreground">
                        {groupDay(p.entriesOf(d)).map((g) => <li key={g.key} className="truncate" title={p.lookOf(g.kind, g.ref).full}>{p.lookOf(g.kind, g.ref).name}</li>)}
                      </ul>
                    ) : null}
                  </div>
                ) : block ? (
                  <p className="text-xs font-semibold">{block.kind === "closed" ? `Closed: ${block.name}` : "Unavailable (leave or absence)"}</p>
                ) : null}

                <div className="grid gap-1">
                  <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground" id={`w-${d}`}>Working from</span>
                  <Select value={place?.place ?? "none"} disabled={!p.whereReady || !!p.whereError || where.isPending} onValueChange={(v) => where.mutate({ day: d, place: v === "none" ? "" : v, detail: v === place?.place ? place.detail : "" })}>
                    <SelectTrigger aria-label={`Where I'm working on ${label}`} className="h-9 w-full"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Not set</SelectItem>
                      {PLACES.map((pl) => <SelectItem key={pl.code} value={pl.code}>{pl.label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  {place?.place === "other" ? (
                    <Input key={place.detail} aria-label={`Where, on ${label}`} placeholder="Where? (optional)" maxLength={DETAIL_MAX} defaultValue={place.detail} className="h-8 text-xs"
                      onBlur={(e) => where.mutate({ day: d, place: "other", detail: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
                  ) : null}
                </div>

                {notes.map((n) => (
                  <button key={n.id} type="button" onClick={() => props.onEditNote(n)} className="block w-full rounded-md bg-success-surface px-2 py-1.5 text-left text-sm text-foreground outline-hidden hover:ring-2 hover:ring-primary focus-visible:ring-2 focus-visible:ring-ring">
                    <span className="flex items-center gap-1 truncate font-semibold"><Lock className="size-3 shrink-0" aria-hidden /> {n.title || "Private note"}</span>
                    <span className="line-clamp-2 break-words text-xs text-muted-foreground">{n.body}</span>
                  </button>
                ))}
                <div className="flex flex-wrap gap-1">
                  <button type="button" onClick={() => props.onNewNote(d)} aria-label={`New private note on ${label}`} className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground outline-hidden hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"><Plus className="size-3.5" aria-hidden /> Note</button>
                  <button type="button" onClick={() => props.onFlag(d)} aria-label={`Flag an issue about ${label} to my line manager`} className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground outline-hidden hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"><Flag className="size-3.5" aria-hidden /> Flag</button>
                </div>
              </div>
            </li>
          );
        })}
      </ol>
      <p className="text-xs text-muted-foreground">Planned work comes straight from the Planner and can only be changed there. Where you are working is visible to people who manage the plan; your notes are private to you.</p>
    </section>
  );
}
