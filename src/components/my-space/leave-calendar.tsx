import { useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { addDays, formatDateGB, startOfWeek } from "@/lib/domain/dates";
import { movable, type NativeRequest } from "@/lib/domain/leave-native";
import { cn } from "@/lib/utils";

/** Mouse drag range; taps/keyboard pick the same dates. Dragging a request only opens a confirmation, never saves it. */
export function LeaveDateCalendar({ today, from, to, requests, onRange, onMove }: {
  today: string; from: string; to: string; requests: NativeRequest[]; onRange: (from: string, to: string) => void; onMove: (r: NativeRequest, from: string) => void;
}) {
  const [month, setMonth] = useState(today.slice(0, 7) + "-01");
  const clickAnchor = useRef<string | null>(null); const anchor = useRef<string | null>(null); const picking = useRef(false); const end = useRef<string | null>(null); const dragged = useRef<NativeRequest | null>(null);
  const start = startOfWeek(month); const dates = Array.from({ length: 42 }, (_, i) => addDays(start, i));
  const monthMove = (n: number) => { const y = Number(month.slice(0, 4)), m = Number(month.slice(5, 7)) - 1 + n; const d = new Date(Date.UTC(y, m, 1)); setMonth(d.toISOString().slice(0, 10)); };
  const range = (a: string, b: string) => onRange(a < b ? a : b, a < b ? b : a);
  const tap = (d: string) => { if (!clickAnchor.current) { clickAnchor.current = d; onRange(d, d); } else { range(clickAnchor.current, d); clickAnchor.current = null; } };
  return <section aria-label="Choose leave dates" className="rounded-lg border border-border bg-card p-3 sm:p-5">
    <div className="mb-4 flex items-center justify-between gap-2"><h3 className="font-display text-lg font-semibold">{new Date(month + "T12:00:00Z").toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })}</h3><div className="flex gap-1"><Button type="button" variant="outline" size="icon" aria-label="Previous Month" onClick={() => monthMove(-1)}><ChevronLeft aria-hidden /></Button><Button type="button" variant="outline" size="sm" onClick={() => setMonth(today.slice(0, 7) + "-01")}>Today</Button><Button type="button" variant="outline" size="icon" aria-label="Next Month" onClick={() => monthMove(1)}><ChevronRight aria-hidden /></Button></div></div>
    <p className="mb-3 text-xs text-muted-foreground">Drag across dates, or tap/click the first and last day. Keyboard: Tab to a day and press Enter or Space. You can also enter From and To below.</p>
    <div className="grid grid-cols-7 gap-1 text-center text-xs text-muted-foreground" aria-hidden>{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <span key={d} className="py-1">{d}</span>)}</div>
    <div className="grid grid-cols-7 gap-1" onMouseLeave={() => { picking.current = false; }}>
      {dates.map((d) => {
        const rs = requests.filter((r) => ["pending", "approved"].includes(r.status) && r.starts_on <= d && r.ends_on >= d);
        return <div key={d} className={cn("min-h-16 rounded-md border border-border sm:min-h-24", d.slice(0, 7) !== month.slice(0, 7) && "opacity-50", from && from <= d && d <= to && "border-primary bg-primary/10")} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); if (dragged.current) onMove(dragged.current, d); dragged.current = null; }}>
          <button type="button" aria-label={`Choose ${formatDateGB(d)}`} aria-pressed={!!from && from <= d && d <= to} className={cn("w-full rounded-t-md px-1 py-2 text-sm outline-hidden focus-visible:ring-2 focus-visible:ring-ring", d === today && "font-bold text-primary")}
            onMouseDown={(e) => { if (e.button === 0) { anchor.current = d; end.current = d; picking.current = true; onRange(d, d); } }}
            onMouseEnter={() => { if (picking.current && anchor.current) { end.current = d; range(anchor.current, d); } }}
            onMouseUp={() => { if (picking.current && anchor.current) { if (end.current !== anchor.current) { anchor.current = null; clickAnchor.current = null; } else tap(d); } picking.current = false; }}
            onClick={(e) => { if (e.detail === 0) tap(d); }}
            onTouchEnd={(e) => { e.preventDefault(); tap(d); }}>{Number(d.slice(-2))}</button>
          {rs.map((r) => <button key={r.id} type="button" draggable={movable(r, today)} onDragStart={() => { dragged.current = r; }} onDragEnd={() => { dragged.current = null; }} onClick={() => movable(r, today) && onMove(r, r.starts_on)} aria-label={`${r.status === "approved" ? "Booked" : "Pending"} leave on ${formatDateGB(d)}${movable(r, today) ? ", change dates" : ""}`} className={cn("mb-1 block w-full truncate rounded px-1 py-1 text-[10px] sm:text-xs", r.status === "approved" ? "bg-plan-leave text-plan-leave-fg" : "border border-dashed border-primary text-primary")}>{r.status === "approved" ? "Booked" : "Pending"}{r.first_part !== "full" && d === r.starts_on ? ` ${r.first_part.toUpperCase()}` : r.last_part !== "full" && d === r.ends_on ? ` ${r.last_part.toUpperCase()}` : ""}</button>)}
        </div>;
      })}
    </div>
  </section>;
}
