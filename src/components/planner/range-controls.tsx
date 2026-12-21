import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { addDays, isDateOnly, startOfWeek, type DateOnly } from "@/lib/domain/dates";
import { LOOKAHEADS, stepDays, type Lookahead } from "@/lib/domain/planner-view";
import { cn } from "@/lib/utils";

/**
 * The date controls shared by the Planner, My Team and the Diary: previous, Today, next, a date that snaps to its
 * Monday, and the 1, 4 or 8 week lookahead. Weeks always run Monday to Sunday.
 */
export function RangeControls(props: {
  id: string; monday: DateOnly; thisMonday: DateOnly; span: Lookahead; lookaheads?: readonly Lookahead[];
  onChange: (next: { from?: DateOnly; weeks?: Lookahead }) => void;
}) {
  const { monday, span } = props;
  const step = stepDays(span);
  const stepText = span === 1 ? "week" : "4 weeks";
  const spans = props.lookaheads ?? LOOKAHEADS;
  return (
    <>
      <div className="flex items-center gap-1">
        <Button type="button" variant="outline" size="icon" aria-label={`Previous ${stepText}`} onClick={() => props.onChange({ from: addDays(monday, -step) })}><ChevronLeft className="h-4 w-4" /></Button>
        <Button type="button" variant="outline" size="sm" onClick={() => props.onChange({ from: props.thisMonday })}>Today</Button>
        <Button type="button" variant="outline" size="icon" aria-label={`Next ${stepText}`} onClick={() => props.onChange({ from: addDays(monday, step) })}><ChevronRight className="h-4 w-4" /></Button>
      </div>
      <div className="grid gap-1"><Label htmlFor={props.id} className="text-xs">Start from (Monday of)</Label>
        <Input id={props.id} type="date" className="h-9 w-40" value={monday} onChange={(e) => { if (isDateOnly(e.target.value)) props.onChange({ from: startOfWeek(e.target.value) }); }} />
      </div>
      {spans.length > 1 ? (
        <div role="group" aria-label="Lookahead" className="flex overflow-hidden rounded-md border">
          {spans.map((n) => (
            <button key={n} type="button" aria-pressed={span === n} onClick={() => props.onChange({ weeks: n })}
              className={cn("h-9 px-3 text-sm focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring", span === n ? "bg-primary font-medium text-primary-foreground" : "bg-background hover:bg-muted")}>
              {n} {n === 1 ? "week" : "weeks"}
            </button>
          ))}
        </div>
      ) : null}
    </>
  );
}

export const GAPS_TOGGLE = (on: boolean) => cn("h-9 rounded-md border px-3 text-sm focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring", on ? "border-destructive bg-destructive/10 font-medium text-destructive" : "bg-background hover:bg-muted");
