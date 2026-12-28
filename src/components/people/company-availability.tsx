import { useQuery } from "@tanstack/react-query";
import { CalendarDays, CircleMinus, CircleCheck, Minus, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { addDays, formatDateGB, startOfWeek } from "@/lib/domain/dates";
import { companyCalendarQuery } from "@/lib/leave-native-data";

export function CompanyAvailability({ tenantId, today, monday, onMonday }: { tenantId: string; today: string; monday: string; onMonday: (d: string) => void }) {
  const end = addDays(monday, 55); const q = useQuery(companyCalendarQuery(tenantId, monday, end));
  return <section aria-label="Company availability" className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-display text-lg font-semibold">Eight Weeks · {formatDateGB(monday)} To {formatDateGB(end)}</h2><div className="flex flex-wrap gap-1"><Button variant="outline" size="sm" onClick={() => onMonday(addDays(monday, -7))}><ChevronLeft aria-hidden />Previous Week</Button><Button variant="outline" size="sm" onClick={() => onMonday(startOfWeek(today))}>Today</Button><Button variant="outline" size="sm" onClick={() => onMonday(addDays(monday, 7))}>Next Week<ChevronRight aria-hidden /></Button></div></div>
    <p className="text-sm text-muted-foreground">Everyone active in this business. All absences use the same discreet symbol; no type, reason or private message is shared. Half days reduce cover by half a person.</p>
    <div className="flex flex-wrap gap-4 text-xs"><span className="inline-flex gap-1"><CircleMinus className="size-4" aria-hidden />Away</span><span className="inline-flex gap-1"><CircleCheck className="size-4" aria-hidden />Working</span><span className="inline-flex gap-1"><CalendarDays className="size-4" aria-hidden />Bank Holiday / Closed</span><span className="inline-flex gap-1"><Minus className="size-4" aria-hidden />Non-Working</span></div>
    {q.error ? <div role="alert">The company calendar could not be read. <Button variant="outline" onClick={() => void q.refetch()}>Try Again</Button></div> : !q.data ? <p>Loading the calendar…</p> : <div className="grid gap-5 xl:grid-cols-2">
      {Array.from({ length: 8 }, (_, week) => {
        const ds = Array.from({ length: 7 }, (_, i) => addDays(monday, week * 7 + i));
        return <section key={week} className="min-w-0 rounded-lg border border-border bg-card p-3" aria-label={`Week Of ${formatDateGB(ds[0]!)}`}><h3 className="mb-2 font-semibold">Week Of {formatDateGB(ds[0]!)}</h3><div className="overflow-x-auto"><table className="w-full table-fixed text-xs"><caption className="sr-only">Company availability and cover for this week</caption><thead><tr><th className="w-28 text-left sm:w-36">Person</th>{ds.map((d) => <th key={d} className="py-2">{new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" })}<span className="block font-normal">{d.slice(-2)}</span></th>)}</tr></thead><tbody>
        {q.data!.people.map((p) => <tr key={p.id} className="border-t border-border"><th className="break-words py-2 text-left font-medium">{p.full_name}{p.id === q.data!.me ? " (you)" : ""}</th>{ds.map((d) => {
          const closed = q.data!.closures.find((c) => c.day === d); const cell = q.data!.days.find((c) => c.employee_id === p.id && c.day === d);
          const label = closed ? (closed.bank ? "Bank Holiday" : "Closed") : cell?.state === "off" ? "Non-Working" : cell?.state === "away" ? `Away${cell.part === "full" ? "" : cell.part === "am" ? " AM" : " PM"}` : "Working";
          const Icon = closed ? CalendarDays : cell?.state === "off" ? Minus : cell?.state === "away" ? CircleMinus : CircleCheck;
          return <td key={d} className="text-center" aria-label={`${p.full_name}, ${formatDateGB(d)}, ${label}`}><span title={label} className={`inline-flex flex-col items-center ${cell?.state === "away" ? "text-primary" : "text-muted-foreground"}`}><Icon aria-hidden className="size-4" />{cell?.state === "away" && cell.part !== "full" ? <span className="text-[9px]">{cell.part.toUpperCase()}</span> : null}</span></td>;
        })}</tr>)}
        <tr className="border-t border-border font-medium"><th className="py-2 text-left">Cover Available</th>{ds.map((d) => { const c = q.data!.cover.find((x) => x.day === d); return <td key={d} className="text-center" aria-label={`Cover ${formatDateGB(d)}: ${c ? `${Number(c.due) - Number(c.away)} of ${c.due}` : "closed"}`}>{c ? Number(c.due) - Number(c.away) : "–"}<span className="block text-[9px] font-normal">{c ? `of ${c.due}` : ""}</span></td>; })}</tr>
        </tbody></table></div></section>;
      })}
    </div>}
  </section>;
}
