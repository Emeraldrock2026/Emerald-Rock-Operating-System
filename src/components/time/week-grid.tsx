import { Input } from "@/components/ui/input";
import { DAY_LABELS } from "@/lib/people";
import { addDays, formatDateGB, type DateOnly } from "@/lib/domain/dates";
import { KIND_LABEL, parseTimesheetHours, rowKey, type TimesheetLine } from "@/lib/domain/timesheets";

type GridLine = TimesheetLine & { key: string; hoursText: string };
const num = (t: string) => { const r = parseTimesheetHours(t); return r.ok ? r.hours : 0; };
const show = (n: number) => (n ? n.toLocaleString("en-GB", { maximumFractionDigits: 2 }) : "");

/**
 * The compact week for larger screens: one row per piece of work, one hours box per day. It edits the same lines as the
 * day panel below it, where each day's notes are written. Hidden on phones, where the day panel is the whole editor.
 */
export function WeekGrid<T extends GridLine>({ lines, weekStart, selected, onSelect, onCell, label, disabled, blocked }: {
  lines: readonly T[]; weekStart: DateOnly; selected: DateOnly; onSelect: (d: DateOnly) => void; onCell: (sample: T, date: DateOnly, text: string) => void;
  label: (l: T) => string; disabled: boolean; blocked?: readonly (string | null | undefined)[] | undefined;
}) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const rows = new Map<string, T[]>();
  for (const l of lines) rows.set(rowKey(l), [...(rows.get(rowKey(l)) ?? []), l]);
  const dayTotal = (d: DateOnly) => lines.filter((l) => l.work_date === d).reduce((s, l) => s + num(l.hoursText), 0);
  if (!rows.size) return <p className="hidden rounded-lg border border-dashed bg-card p-4 text-sm text-muted-foreground lg:block">No work on this week yet. Add a line to a day below, or copy last week.</p>;
  return (
    <div className="hidden overflow-x-auto rounded-lg border bg-card lg:block">
      <table className="w-full min-w-[46rem] text-sm" aria-label="Week grid">
        <thead>
          <tr className="border-b text-left text-xs text-muted-foreground">
            <th scope="col" className="px-3 py-2 font-medium">Work</th>
            {days.map((d, i) => (
              <th key={d} scope="col" className={`w-[4.5rem] px-1 py-2 text-center font-medium ${d === selected ? "text-primary" : ""}`}>
                <button type="button" onClick={() => onSelect(d)} title={`Edit ${formatDateGB(d)} below`} className="w-full rounded px-1 hover:bg-accent">
                  {DAY_LABELS[i]} {d.slice(8)}{blocked?.[i] ? <span className="block text-[10px] font-normal">{blocked[i]}</span> : null}
                </button>
              </th>
            ))}
            <th scope="col" className="w-16 px-3 py-2 text-right font-medium">Total</th>
          </tr>
        </thead>
        <tbody>
          {[...rows.entries()].map(([key, rowLines]) => {
            const sample = rowLines[0]!;
            const total = rowLines.reduce((s, l) => s + num(l.hoursText), 0);
            return (
              <tr key={key} className="border-b last:border-0">
                <th scope="row" className="max-w-[18rem] px-3 py-1.5 text-left font-normal">
                  <span className="block truncate font-medium text-foreground">{label(sample)}</span>
                  <span className="block truncate text-xs text-muted-foreground">{KIND_LABEL[sample.kind]}{sample.activity.trim() ? ` · ${sample.activity.trim()}` : ""}</span>
                </th>
                {days.map((d, i) => {
                  const cell = rowLines.filter((l) => l.work_date === d);
                  const one = cell.length <= 1 ? cell[0] : undefined;
                  return (
                    <td key={d} className="px-1 py-1.5">
                      {cell.length > 1 ? (
                        <button type="button" onClick={() => onSelect(d)} title="This day has more than one line for this work. Edit them below."
                          className="h-9 w-full rounded-md border border-dashed border-input text-center tabular-nums text-muted-foreground">{show(cell.reduce((s, l) => s + num(l.hoursText), 0))}</button>
                      ) : (
                        <Input inputMode="decimal" disabled={disabled} className="h-9 px-1 text-center tabular-nums" value={one?.hoursText ?? ""} placeholder="–"
                          aria-label={`${label(sample)}, ${DAY_LABELS[i]} ${formatDateGB(d)}, hours`} aria-invalid={one ? !parseTimesheetHours(one.hoursText).ok : false}
                          onFocus={() => onSelect(d)} onChange={(e) => onCell(sample, d, e.target.value)} />
                      )}
                    </td>
                  );
                })}
                <td className="px-3 py-1.5 text-right font-medium tabular-nums">{show(total) || "0"}</td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr className="border-t bg-muted/40 text-xs font-medium">
            <th scope="row" className="px-3 py-2 text-left">Day total</th>
            {days.map((d) => <td key={d} className="px-1 py-2 text-center tabular-nums">{show(dayTotal(d)) || "0"}</td>)}
            <td className="px-3 py-2 text-right tabular-nums">{show(days.reduce((s, d) => s + dayTotal(d), 0)) || "0"}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
