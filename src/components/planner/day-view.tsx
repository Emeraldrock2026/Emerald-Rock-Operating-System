import { Link } from "@tanstack/react-router";
import { AlertTriangle, ArrowRight, MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DAY_LABELS } from "@/lib/people";
import { formatDateGB, startOfWeek, weekdayIndex, type DateOnly } from "@/lib/domain/dates";
import { partLabel } from "@/lib/domain/calendar";
import { formatPlanHours, type PlanDay, type PlanEntry } from "@/lib/domain/planner-view";
import { FLAG_CHIP, GAP_CHIP, type LookOf } from "./planner-board";

/**
 * One person's day, read-only: the same bookings, gap, clash, leave and closure the Planner shows, plus where they
 * say they are working. Nothing can be changed here; people who manage the plan are sent to the Planner to edit.
 */
export function DayView(props: {
  tenantId: string; name: string; date: DateOnly; day: PlanDay; entries: readonly PlanEntry[]; lookOf: LookOf;
  place: string | null | undefined; canEdit: boolean; onClose: () => void;
}) {
  const { day, entries, date } = props;
  return (
    <Dialog open onOpenChange={(o) => { if (!o) props.onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{props.name} · {DAY_LABELS[weekdayIndex(date)]} {formatDateGB(date)}</DialogTitle>
          <DialogDescription>Planned time for this day. This view is read-only; planned time is not worked, approved or billable time.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-sm">
          <p className="flex flex-wrap items-center gap-2" aria-label="Day summary">
            {day.block?.kind === "closed" ? <span className="plan-closed rounded border px-1.5 py-0.5 text-xs font-semibold">Closed: {day.block.name}</span> : null}
            {day.block?.kind === "away" ? <span className="rounded bg-plan-leave px-1.5 py-0.5 text-xs font-semibold text-plan-leave-fg">Unavailable</span> : null}
            {day.part ? <span className="rounded bg-plan-leave px-1.5 py-0.5 text-xs font-semibold text-plan-leave-fg">{partLabel(day.part)} ({formatPlanHours(day.part.hours)})</span> : null}
            <span className="font-medium">{day.block || day.available > 0 || day.booked > 0 ? `${day.booked} of ${day.available} h booked` : "Not a working day"}</span>
            {day.free > 0 ? <span className={GAP_CHIP}>{formatPlanHours(day.free)} free</span> : null}
            {day.over > 0 ? <span className={FLAG_CHIP}><AlertTriangle className="size-3" aria-hidden /> Over {formatPlanHours(day.over)}</span> : null}
            {day.clash ? <span className={FLAG_CHIP}><AlertTriangle className="size-3" aria-hidden /> Clash</span> : null}
          </p>
          {props.place !== undefined ? (
            <p className="flex items-center gap-1.5 text-muted-foreground"><MapPin className="size-4 shrink-0" aria-hidden /> {props.place ? <span className="text-foreground">Working: {props.place}</span> : "Whereabouts not set by this person"}</p>
          ) : null}
          {entries.length === 0 ? <p className="rounded-md border border-dashed p-3 text-muted-foreground">Nothing is booked on this day.</p> : (
            <ul className="divide-y rounded-md border" aria-label="Bookings">
              {entries.map((e) => { const l = props.lookOf(e.kind, e.ref); return (
                <li key={e.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-2 p-2">
                  <span style={l.style} className="rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold leading-4">{l.code}</span>
                  <span className="min-w-0"><span className="block truncate">{l.name}</span>{e.note ? <span className="block break-words text-xs text-muted-foreground">{e.note}</span> : null}{e.needs_review ? <span className="block text-xs font-medium text-destructive">Needs review</span> : null}</span>
                  <span className="shrink-0 font-mono">{formatPlanHours(e.hours)}</span>
                </li>); })}
            </ul>
          )}
          <div className="flex flex-wrap justify-end gap-2 pt-1">
            {props.canEdit ? (
              <Button asChild variant="outline" size="sm">
                <Link to="/t/$tenantId/planner" params={{ tenantId: props.tenantId }} search={{ from: startOfWeek(date) }}>Edit In The Planner <ArrowRight className="size-4" aria-hidden /></Link>
              </Button>
            ) : null}
            <Button type="button" size="sm" onClick={props.onClose}>Close</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
