import { StatusBadge } from "@/components/app/status-badge";
import { DAY_LABELS } from "@/lib/people";
import { formatDateGB, formatTimestamp, type DateOnly } from "@/lib/domain/dates";
import { INTERNAL_CATEGORIES, isInternalCategory, KIND_LABEL, STATUS_LABEL, weekTotals, type TimesheetLine, type TimesheetStatus, type WeekTotals } from "@/lib/domain/timesheets";
import { unaccountedHours } from "@/lib/domain/hours-review";
import type { SheetEvent } from "@/lib/time-data";

export const hrs = (n: number) => `${n.toLocaleString("en-GB", { maximumFractionDigits: 2 })} h`;

const TONE = { draft: "pending", submitted: "paused", approved: "ok", returned: "paused" } as const;

export function SheetStatus({ status }: { status: TimesheetStatus }) {
  return <StatusBadge tone={TONE[status]}>{STATUS_LABEL[status]}</StatusBadge>;
}

export function categoryLabel(value: string | null): string {
  return value && isInternalCategory(value) ? INTERNAL_CATEGORIES[value] : "Internal";
}

/** Planned against actual for the week, with the split by type. */
export function TotalsBar({ totals, capacity, leaveOff }: {
  totals: WeekTotals;
  /** Hours the person can work this week, after closure days and booked leave. */
  capacity?: number | undefined;
  /** Recorded leave still to come off those hours; leave on an already blocked day is not taken off twice. */
  leaveOff?: number | undefined;
}) {
  const items: [string, string][] = [
    ["Planned", hrs(totals.planned)],
    ["Worked", hrs(totals.worked)],
    ["Chargeable", hrs(totals.chargeable)],
    ["Non-chargeable", hrs(totals.nonChargeable)],
    ["Internal", hrs(totals.internal)],
    ["Leave", hrs(totals.leave)],
    ...(capacity === undefined ? [] : [
      ["Your available hours", hrs(capacity)] as [string, string],
      ["Not yet accounted for", hrs(unaccountedHours(capacity, totals.worked, leaveOff ?? totals.leave))] as [string, string],
    ]),
  ];
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-lg border bg-card p-4 text-sm sm:grid-cols-4" aria-label="Week totals">
      {items.map(([label, value]) => (
        <div key={label}>
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="mt-0.5 font-medium tabular-nums text-foreground">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The week at a glance: one row per piece of work, one column per day, as recorded. Nothing is rounded up or filled in. */
export function WeekMatrix({ lines, weekStart, projectLabel }: { lines: readonly TimesheetLine[]; weekStart: DateOnly; projectLabel: (id: string | null) => string }) {
  const totals = weekTotals(lines, weekStart);
  const rows = new Map<string, { label: string; kind: string; byDay: Map<DateOnly, number>; total: number }>();
  for (const l of lines) {
    const key = `${l.kind}|${l.project_id ?? l.internal_category ?? ""}`;
    const row = rows.get(key) ?? { label: l.kind === "internal" ? categoryLabel(l.internal_category) : l.project_id ? projectLabel(l.project_id) : KIND_LABEL[l.kind], kind: KIND_LABEL[l.kind], byDay: new Map(), total: 0 };
    row.byDay.set(l.work_date, (row.byDay.get(l.work_date) ?? 0) + l.actual_hours);
    row.total += l.actual_hours;
    rows.set(key, row);
  }
  if (!rows.size) return null;
  const num = (n: number) => n.toLocaleString("en-GB", { maximumFractionDigits: 2 });
  const cell = "px-3 py-3 text-center tabular-nums";
  return (
    <div className="overflow-x-auto rounded-lg border bg-card shadow-card" role="region" aria-label="Week at a glance" tabIndex={0}>
      <table className="w-full min-w-[42rem] text-[15px]">
        <thead>
          <tr className="border-b font-display font-semibold text-foreground">
            <th scope="col" className="px-4 py-3 text-left">Work</th>
            {totals.days.map((d, i) => <th key={d.date} scope="col" className="px-3 py-3 text-center whitespace-nowrap">{DAY_LABELS[i]} {Number(d.date.slice(8))}</th>)}
            <th scope="col" className="px-4 py-3 text-right">Total</th>
          </tr>
        </thead>
        <tbody>
          {[...rows.entries()].map(([key, r]) => (
            <tr key={key} className="border-b">
              <th scope="row" className="max-w-[16rem] px-4 py-3 text-left font-semibold text-foreground"><span className="block truncate">{r.label}</span><span className="block text-xs font-normal text-muted-foreground">{r.kind}</span></th>
              {totals.days.map((d) => { const h = r.byDay.get(d.date) ?? 0; return <td key={d.date} className={cell}>{h ? num(h) : <span className="text-muted-foreground" aria-label="none">–</span>}</td>; })}
              <td className="px-4 py-3 text-right font-semibold tabular-nums">{hrs(r.total)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="bg-success-surface font-display font-bold text-foreground">
            <th scope="row" className="px-4 py-3 text-left">Total</th>
            {totals.days.map((d) => <td key={d.date} className={cell}>{num(d.actual)}</td>)}
            <td className="px-4 py-3 text-right tabular-nums">{hrs(totals.worked + totals.leave)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

export function dayHeading(date: DateOnly, index: number): string {
  return `${DAY_LABELS[index] ?? ""} ${formatDateGB(date)}`;
}

/** Lines as recorded, for submitted and approved weeks and for the approver. */
export function ReadOnlyLines({ lines, weekStart, projectLabel, showPrivate, capacity, leaveOff }: {
  lines: readonly TimesheetLine[]; weekStart: DateOnly; projectLabel: (id: string | null) => string; showPrivate: boolean; capacity?: number | undefined; leaveOff?: number | undefined;
}) {
  const totals = weekTotals(lines, weekStart);
  return (
    <div className="space-y-3">
      <WeekMatrix lines={lines} weekStart={weekStart} projectLabel={projectLabel} />
      {totals.days.map((day, i) => {
        const dayLines = lines.filter((l) => l.work_date === day.date);
        if (!dayLines.length) return null;
        return (
          <section key={day.date} className="rounded-lg border bg-card">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2 text-sm">
              <h3 className="font-medium text-foreground">{dayHeading(day.date, i)}</h3>
              <span className="tabular-nums text-muted-foreground">Planned {hrs(day.planned)} · Actual {hrs(day.actual)}</span>
            </div>
            <ul className="divide-y">
              {dayLines.map((l) => (
                <li key={l.id} className="px-4 py-2.5 text-sm">
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-foreground">{l.kind === "internal" ? categoryLabel(l.internal_category) : projectLabel(l.project_id)}</p>
                      <p className="text-xs text-muted-foreground">{KIND_LABEL[l.kind]}{l.planned_hours != null ? ` · planned ${hrs(l.planned_hours)}` : ""}</p>
                    </div>
                    <span className="shrink-0 font-medium tabular-nums text-foreground">{hrs(l.actual_hours)}</span>
                  </div>
                  {l.client_narrative ? <p className="mt-1.5 whitespace-pre-wrap text-foreground"><span className="text-muted-foreground">Client narrative: </span>{l.client_narrative}</p> : null}
                  {showPrivate && l.private_note ? <p className="mt-1 whitespace-pre-wrap text-foreground"><span className="text-muted-foreground">Private note: </span>{l.private_note}</p> : null}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      {lines.length === 0 ? <p className="text-sm text-muted-foreground">No time recorded.</p> : null}
      <TotalsBar totals={totals} capacity={capacity} leaveOff={leaveOff} />
    </div>
  );
}

function describe(e: SheetEvent): string {
  const reason = typeof e.detail["reason"] === "string" ? e.detail["reason"] : "";
  const by = e.detail["via"] === "line_manager" ? " by line manager" : "";
  switch (e.action) {
    case "created": return "Timesheet started";
    case "generated": return `Planned work brought in (${String(e.detail["planned_lines"] ?? 0)} lines)`;
    case "saved": return `Saved (${String(e.detail["actual_hours"] ?? 0)} h on ${String(e.detail["lines"] ?? 0)} lines)`;
    case "submitted": return e.detail["resubmission"] === true ? "Resubmitted for approval" : "Submitted for approval";
    case "recalled": return "Recalled to draft";
    case "approved": return reason ? `Approved${by}: ${reason}` : `Approved${by}`;
    case "self_approved": return `Self-approved by the owner: ${reason}`;
    case "returned": return `Returned for changes${by}: ${reason}`;
    default: return e.action;
  }
}

export function SheetHistory({ events, timeZone }: { events: readonly SheetEvent[]; timeZone: string }) {
  if (!events.length) return null;
  return (
    <details className="rounded-lg border bg-card p-4 text-sm">
      <summary className="cursor-pointer font-medium text-foreground">History ({events.length})</summary>
      <ul className="mt-3 space-y-2">
        {events.map((e) => (
          <li key={e.id} className="grid gap-0.5 sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-3">
            <span className="tabular-nums text-muted-foreground">{formatTimestamp(e.occurred_at, timeZone)}</span>
            <span className="min-w-0 text-foreground">{describe(e)} <span className="text-muted-foreground">· {e.actor_email ?? "System"}</span></span>
          </li>
        ))}
      </ul>
    </details>
  );
}
