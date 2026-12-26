import { useState, type CSSProperties, type DragEvent } from "react";
import { AlertTriangle, MapPin, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DAY_LABELS } from "@/lib/people";
import { formatDateGB, type DateOnly } from "@/lib/domain/dates";
import { partLabel } from "@/lib/domain/calendar";
import { activityOf, formatPlanHours, groupDay, keyMatches, parsePick, pickKey, planTotals, projectColour, shortCode, type Pick, type PlanDay, type PlanEntry, type PlanTotals } from "@/lib/domain/planner-view";
import { cn } from "@/lib/utils";

/** How one project or internal activity looks everywhere in the planner: its code, name and fixed colour. */
export interface Look { code: string; name: string; full: string; colour: string; style: CSSProperties }
export type LookOf = (kind: PlanEntry["kind"], ref: string) => Look;

/** Shown instead of a project the viewer has not been given access to: hours only, never its name. */
export const NOT_SHARED = "Project not shared with you";

export function makeLook(projectById: ReadonlyMap<string, { reference: string; name: string }>): LookOf {
  return (kind, ref) => {
    if (kind === "internal") {
      const a = activityOf(ref);
      const colour = a?.colour ?? "var(--plan-other)";
      return { code: a?.short ?? "INT", name: a?.label ?? "Internal", full: `Internal: ${a?.label ?? "Internal"}`, colour, style: { backgroundColor: colour, color: "var(--plan-internal-fg)" } };
    }
    const p = projectById.get(ref);
    const c = projectColour(ref);
    const colour = `var(--plan-${c.index})`;
    return {
      code: p ? shortCode(p.reference) : "Other", name: p?.name ?? NOT_SHARED, full: p ? `${p.reference} · ${p.name}` : NOT_SHARED, colour,
      style: c.outlined
        ? { backgroundColor: `color-mix(in oklch, ${colour} 22%, transparent)`, boxShadow: `inset 4px 0 0 ${colour}, inset 0 0 0 1px ${colour}`, paddingLeft: "0.45rem" }
        : { backgroundColor: colour, color: "var(--plan-fg)" },
    };
  };
}

const DRAG_TYPE = "text/plain";

export interface KeyItem { pick: Pick; look: Look; bookable: boolean }

/** Compact, searchable colour key. For people who manage the plan each chip can be dragged onto a day, or selected and then a day chosen. */
export function ColourKey(props: { items: KeyItem[]; manage: boolean; armed: Pick | null; onArm: (p: Pick | null) => void }) {
  const [q, setQ] = useState("");
  const shown = props.items.filter((i) => keyMatches(q, i.look.code, i.look.full));
  const group = (kind: Pick["kind"], label: string) => {
    const list = shown.filter((i) => i.pick.kind === kind);
    if (!list.length) return null;
    return (
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={label}>
        <span className="w-16 shrink-0 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{label}</span>
        {list.map((i) => {
          const k = pickKey(i.pick);
          const on = props.armed ? pickKey(props.armed) === k : false;
          const body = (
            <>
              <span style={i.look.style} className="rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold leading-4">{i.look.code}</span>
              <span className="max-w-40 truncate text-xs">{i.look.name}</span>
            </>
          );
          return props.manage && i.bookable ? (
            <button key={k} type="button" draggable aria-pressed={on} title={`${i.look.full}. Drag onto a day, or select and then choose a day.`}
              onDragStart={(e) => { e.dataTransfer.setData(DRAG_TYPE, k); e.dataTransfer.effectAllowed = "copy"; }}
              onClick={() => props.onArm(on ? null : i.pick)}
              className={cn("flex cursor-grab items-center gap-1.5 rounded-md border bg-card py-0.5 pl-0.5 pr-2 text-left hover:bg-muted focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing",
                on && "border-primary bg-accent ring-2 ring-primary")}>
              {body}
            </button>
          ) : (
            <span key={k} title={props.manage ? `${i.look.full}. Not open for new work.` : i.look.full} className={cn("flex items-center gap-1.5 rounded-md border bg-card py-0.5 pl-0.5 pr-2", props.manage && "opacity-70")}>{body}</span>
          );
        })}
      </div>
    );
  };
  return (
    <section aria-label="Colour key" className="mb-4 rounded-lg border bg-card p-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h2 className="text-sm font-semibold">Colour Key</h2>
        <Input aria-label="Search the colour key" className="h-8 w-48" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search code or name" />
        <ul aria-label="Other colours" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <li className="flex items-center gap-1"><span className="size-3 rounded-sm bg-plan-leave" aria-hidden /> Unavailable (leave or absence)</li>
          <li className="flex items-center gap-1"><span className="plan-closed size-3 rounded-sm border" aria-hidden /> Closed</li>
          <li className="flex items-center gap-1"><span className="size-3 rounded-sm border border-dashed border-destructive bg-destructive/10" aria-hidden /> Free hours</li>
          <li className="flex items-center gap-1"><span className="flex size-3 items-center justify-center rounded-sm bg-destructive" aria-hidden><AlertTriangle className="size-2 text-destructive-foreground" /></span> Clash or over-booked</li>
        </ul>
      </div>
      <div className="mt-2 max-h-28 space-y-1.5 overflow-y-auto pr-1">
        {group("project", "Projects")}
        {group("internal", "Internal")}
        {shown.length === 0 ? <p className="text-xs text-muted-foreground">{props.items.length ? "Nothing in the key matches." : "No projects are open for work yet."}</p> : null}
      </div>
      {props.manage ? (
        props.armed ? (
          <p role="status" className="mt-2 flex flex-wrap items-center gap-2 rounded-md border border-primary bg-accent px-2 py-1 text-xs text-accent-foreground">
            <span><strong>{props.items.find((i) => pickKey(i.pick) === pickKey(props.armed!))?.look.full ?? "Selected"}</strong> selected. Choose a person's day to book it; you confirm the hours before anything is saved.</span>
            <Button type="button" size="sm" variant="ghost" className="h-6 px-2" onClick={() => props.onArm(null)}><X className="size-3" aria-hidden /> Clear Selection</Button>
          </p>
        ) : <p className="mt-2 text-xs text-muted-foreground">Drag a chip onto a person's day, or select a chip and then choose a day. Nothing is saved until you confirm.</p>
      ) : null}
    </section>
  );
}

export interface PlanRow { id: string; name: string; sub: string; noPattern: boolean }

interface GridProps {
  weeks: DateOnly[][]; rows: PlanRow[]; today: DateOnly; manage: boolean; filter: string; armed: Pick | null;
  dayOf: (employeeId: string, date: DateOnly) => PlanDay;
  entriesOf: (employeeId: string, date: DateOnly) => PlanEntry[];
  lookOf: LookOf;
  onOpen: (employeeId: string, date: DateOnly, pick?: Pick) => void;
  onOpenWeek: (monday: DateOnly) => void;
  /** Where the person says they are working that day, when the viewer may see it. */
  placeOf?: (employeeId: string, date: DateOnly) => string | null;
  /** Read-only workload views also show booked against available hours for each week, and each person's mix of work. */
  summary?: boolean;
}

const weekday = (d: DateOnly, i: number) => `${DAY_LABELS[i % 7]} ${formatDateGB(d).slice(0, 5)}`;

function dayAria(name: string, d: DateOnly, i: number, x: PlanDay, armed: Look | null, place: string | null = null): string {
  const parts = [`${name}, ${DAY_LABELS[i % 7]} ${formatDateGB(d)}`];
  if (x.block) parts.push(x.block.kind === "closed" ? `closed: ${x.block.name}` : "unavailable");
  if (x.part) parts.push(`unavailable in the ${x.part.part === "am" ? "morning" : "afternoon"}`);
  parts.push(x.block || x.available > 0 || x.booked > 0 ? `${x.booked} of ${x.available} hours booked` : "not a working day");
  if (x.free > 0) parts.push(`${x.free} hours free`);
  if (x.over > 0) parts.push(`over-booked by ${x.over} hours`);
  if (x.clash) parts.push("clash: work booked here needs moving");
  if (place) parts.push(`working: ${place}`);
  if (armed) parts.push(`book ${armed.full}`);
  return parts.join(", ");
}

function useCell(p: GridProps) {
  const armedLook = p.armed ? p.lookOf(p.armed.kind, p.armed.ref) : null;
  return (row: PlanRow, d: DateOnly, i: number) => {
    const x = p.dayOf(row.id, d);
    const place = p.placeOf?.(row.id, d) ?? null;
    return {
      x, place, groups: groupDay(p.entriesOf(row.id, d)),
      button: {
        type: "button" as const,
        "aria-label": dayAria(row.name, d, i, x, armedLook, place),
        onClick: () => p.onOpen(row.id, d, p.armed ?? undefined),
        ...(p.manage ? {
          onDragOver: (e: DragEvent) => { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; },
          onDrop: (e: DragEvent) => { const pick = parsePick(e.dataTransfer.getData(DRAG_TYPE)); if (pick) { e.preventDefault(); p.onOpen(row.id, d, pick); } },
        } : {}),
      },
    };
  };
}

export const PLACE_CHIP = "inline-flex max-w-full items-center gap-0.5 rounded border border-border bg-background px-1 py-0.5 text-[10px] font-medium leading-4 text-foreground";
export const FLAG_CHIP = "inline-flex items-center gap-0.5 rounded bg-destructive px-1 py-0.5 text-[10px] font-semibold leading-3 text-destructive-foreground";
export const GAP_CHIP = "rounded border border-dashed border-destructive bg-destructive/10 px-1 py-0.5 text-[11px] font-semibold leading-4 text-destructive";

/** One day in full: every kind of work with its code and hours, leave or closure, the red gap and any clash. */
export function DayDetail(props: { x: PlanDay; groups: ReturnType<typeof groupDay>; lookOf: LookOf; filter: string; wide?: boolean; place?: string | null }) {
  const { x, groups } = props;
  const empty = !x.block && !x.part && groups.length === 0 && x.free === 0 && !props.place;
  return (
    <span className={cn("flex gap-1", props.wide ? "flex-row flex-wrap items-center" : "flex-col")}>
      {x.block?.kind === "closed" ? <span className="plan-closed rounded border px-1 py-0.5 text-[10px] font-semibold uppercase leading-4 tracking-wide" title={x.block.name}>Closed</span> : null}
      {x.block?.kind === "away" ? <span className="rounded bg-plan-leave px-1 py-0.5 text-[10px] font-semibold uppercase leading-4 tracking-wide text-plan-leave-fg">Leave</span> : null}
      {x.part ? <span className="rounded bg-plan-leave px-1 py-0.5 text-[10px] font-semibold uppercase leading-4 tracking-wide text-plan-leave-fg" title={`${partLabel(x.part)}: ${formatPlanHours(x.part.hours)} of the day is leave or absence`}>{x.part.part === "am" ? "AM Away" : "PM Away"}</span> : null}
      {groups.map((g) => { const l = props.lookOf(g.kind, g.ref); return (
        <span key={g.key} style={l.style} title={`${l.full}: ${formatPlanHours(g.hours)}`}
          className={cn("flex items-center justify-between gap-1 rounded px-1 py-0.5 font-mono text-[11px] leading-4", props.filter && props.filter !== g.key && "opacity-30")}>
          <span className="truncate font-semibold">{l.code}</span><span className="shrink-0">{g.hours}</span>
        </span>); })}
      {x.free > 0 ? <span className={GAP_CHIP}>{formatPlanHours(x.free)} free</span> : null}
      {x.clash ? <span className={FLAG_CHIP}><AlertTriangle className="size-3" aria-hidden /> Clash</span> : null}
      {x.over > 0 ? <span className={FLAG_CHIP}><AlertTriangle className="size-3" aria-hidden /> Over {formatPlanHours(x.over)}</span> : null}
      {groups.some((g) => g.review) ? <span className="text-[10px] font-medium text-destructive">Needs review</span> : null}
      {props.place ? <span className={PLACE_CHIP} title={`Working: ${props.place}`}><MapPin className="size-3 shrink-0" aria-hidden /><span className="truncate">{props.place}</span></span> : null}
      {empty ? <span className="text-xs text-muted-foreground" aria-hidden>–</span> : null}
    </span>
  );
}

/** One day as a colour bar for the multi-week view: work fills it from the bottom, a red dashed edge marks a gap. */
function miniStyle(x: PlanDay, groups: ReturnType<typeof groupDay>, lookOf: LookOf, filter: string): CSSProperties {
  if (x.block?.kind === "away") return { backgroundColor: "var(--plan-leave)" };
  if (x.block) return {};
  const whole = Math.max(x.available, x.booked);
  if (whole <= 0 || groups.length === 0) return {};
  let at = 0;
  const stops = groups.map((g) => {
    const from = at; at += (g.hours / whole) * 100;
    const c = lookOf(g.kind, g.ref).colour;
    return `${filter && filter !== g.key ? `color-mix(in oklch, ${c} 30%, transparent)` : c} ${from.toFixed(1)}% ${at.toFixed(1)}%`;
  });
  return { backgroundImage: `linear-gradient(to top, ${stops.join(", ")}, transparent ${at.toFixed(1)}% 100%)` };
}
const miniClass = (x: PlanDay, today: boolean) => cn(
  "relative h-8 min-w-0 flex-1 rounded-sm border focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring hover:brightness-95",
  x.block?.kind === "closed" && "plan-closed",
  x.clash || x.over > 0 ? "border-2 border-destructive" : x.free > 0 ? "border-dashed border-destructive bg-destructive/10" : !x.block && x.available === 0 && x.booked === 0 ? "border-transparent bg-muted/60" : "border-border",
  today && "ring-1 ring-foreground/40");

function totalsText(t: PlanTotals): string {
  const parts: string[] = [];
  if (t.clashDays) parts.push(`${t.clashDays} clash ${t.clashDays === 1 ? "day" : "days"}`);
  if (t.overDays) parts.push(`over-booked by ${formatPlanHours(t.over)} on ${t.overDays} ${t.overDays === 1 ? "day" : "days"}`);
  return parts.join(", ");
}

/** Free hours and warnings for a run of days: the red figure is the sum of each day's gap. */
/** A person's mix of work across the dates shown, as one colour bar: each project or activity in its own colour, widest first. */
export function MixBar({ entries, lookOf }: { entries: readonly PlanEntry[]; lookOf: LookOf }) {
  const groups = groupDay(entries);
  const whole = groups.reduce((s, g) => s + g.hours, 0);
  if (whole <= 0) return null;
  const text = groups.map((g) => `${lookOf(g.kind, g.ref).code} ${formatPlanHours(g.hours)}`).join(", ");
  return (
    <span role="img" aria-label={`Mix of work: ${text}`} title={text} className="mt-1 flex h-2 w-full min-w-16 overflow-hidden rounded-sm border border-border">
      {groups.map((g) => <span key={g.key} style={{ width: `${(g.hours / whole) * 100}%`, backgroundColor: lookOf(g.kind, g.ref).colour }} />)}
    </span>
  );
}

export function TotalsLine({ t, label }: { t: PlanTotals; label?: string }) {
  const warn = totalsText(t);
  return (
    <span className="flex flex-wrap items-center gap-1 text-[11px] leading-4">
      {t.free > 0 ? <span className="font-semibold text-destructive">{formatPlanHours(t.free)} free</span>
        : <span className="text-muted-foreground">{t.available > 0 ? "No gaps" : "No working hours"}</span>}
      {warn ? <span className={FLAG_CHIP} title={warn}><AlertTriangle className="size-3" aria-hidden /><span className="sr-only">{warn}</span><span aria-hidden>{t.clashDays + t.overDays}</span></span> : null}
      {label ? <span className="text-muted-foreground">{label}</span> : null}
    </span>
  );
}

function PersonLabel({ row }: { row: PlanRow }) {
  return (
    <>
      <span className="block truncate font-medium">{row.name}</span>
      <span className="block truncate text-xs font-normal text-muted-foreground">{row.sub}</span>
      {row.noPattern ? <span className="block text-[11px] font-normal text-muted-foreground">No working pattern, so no gaps are shown</span> : null}
    </>
  );
}

const cellButton = (x: PlanDay, armed: boolean) => cn(
  "w-full rounded-md border p-1 text-left hover:bg-muted focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
  x.block ? "border-dashed bg-muted/40" : x.available === 0 && x.booked === 0 ? "border-transparent bg-muted/30" : "bg-card", armed && "cursor-copy");

export function PlannerGrid(p: GridProps) {
  const cell = useCell(p);
  const one = p.weeks.length === 1;
  const days = p.weeks.flat();
  const first = days[0] ?? p.today;
  const rowTotals = (row: PlanRow, ds: readonly DateOnly[]) => planTotals(ds.map((d) => p.dayOf(row.id, d)));
  const sticky = "sticky left-0 z-10 bg-card";

  const weekCell = (row: PlanRow, week: DateOnly[]) => (
    <>
      {p.summary ? <span className="block text-[11px] leading-4 text-muted-foreground">{rowTotals(row, week).booked} of {rowTotals(row, week).available} h</span> : null}
      <TotalsLine t={rowTotals(row, week)} />
      <span className="mt-1 flex gap-0.5">
        {week.map((d, i) => { const c = cell(row, d, i); return (
          <button key={d} {...c.button} title={c.button["aria-label"]} style={miniStyle(c.x, c.groups, p.lookOf, p.filter)} className={miniClass(c.x, d === p.today)}>
            {c.x.clash || c.x.over > 0 ? <span aria-hidden className="absolute inset-0 flex items-center justify-center text-[10px] font-bold text-destructive">!</span> : null}
          </button>); })}
      </span>
    </>
  );

  return (
    <>
      {/* Desktop: names and headings stay in view while the grid scrolls. */}
      <div className="hidden max-h-[78vh] overflow-auto rounded-lg border bg-card md:block" data-testid="planner-grid">
        <table className="w-full border-separate border-spacing-0 text-sm">
          <thead>
            <tr className="text-left">
              <th scope="col" className={cn(sticky, "top-0 z-30 w-44 min-w-44 border-b p-2 font-medium")}>Person</th>
              {one ? days.map((d, i) => (
                <th key={d} scope="col" className={cn("sticky top-0 z-20 min-w-24 border-b bg-card p-2 text-center font-medium", d === p.today && "bg-accent")}>{DAY_LABELS[i]}<span className="block text-xs font-normal text-muted-foreground">{formatDateGB(d).slice(0, 5)}</span></th>
              )) : p.weeks.map((w) => (
                <th key={w[0]} scope="col" className={cn("sticky top-0 z-20 min-w-28 border-b bg-card p-1 text-center font-medium", w.includes(p.today) && "bg-accent")}>
                  <button type="button" className="rounded px-1 text-xs underline-offset-2 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring" aria-label={`Open the week of ${formatDateGB(w[0]!)}`} onClick={() => p.onOpenWeek(w[0]!)}>
                    W/C {formatDateGB(w[0]!).slice(0, 5)}
                  </button>
                </th>
              ))}
              <th scope="col" className="sticky top-0 z-20 min-w-28 border-b bg-card p-2 text-right font-medium">{one ? "Week" : "All Weeks"}</th>
            </tr>
          </thead>
          <tbody>
            {p.rows.map((row) => { const t = rowTotals(row, days); return (
              <tr key={row.id}>
                <th scope="row" className={cn(sticky, "w-44 max-w-44 border-b p-2 text-left align-top")}><PersonLabel row={row} /></th>
                {one ? days.map((d, i) => { const c = cell(row, d, i); return (
                  <td key={d} className={cn("border-b p-1 align-top", d === p.today && "bg-accent/40")}>
                    <button {...c.button} className={cn(cellButton(c.x, !!p.armed), "min-h-12")}><DayDetail x={c.x} groups={c.groups} lookOf={p.lookOf} filter={p.filter} place={c.place} /></button>
                  </td>); }) : p.weeks.map((w) => <td key={w[0]} className="border-b p-1.5 align-top">{weekCell(row, w)}</td>)}
                <td className="border-b p-2 text-right align-top">
                  <span className="block text-xs text-muted-foreground">{t.booked} of {t.available} h booked</span>
                  <span className="flex justify-end"><TotalsLine t={t} /></span>
                  {p.summary ? <MixBar entries={days.flatMap((d) => p.entriesOf(row.id, d))} lookOf={p.lookOf} /> : null}
                </td>
              </tr>); })}
          </tbody>
          {one ? (
            <tfoot>
              <tr className="bg-muted/40">
                <th scope="row" className={cn(sticky, "bg-muted p-2 text-left font-medium")}>Everyone Shown</th>
                {days.map((d) => { const t = planTotals(p.rows.map((r) => p.dayOf(r.id, d))); return <td key={d} className="p-2 text-center text-xs"><span className="block text-muted-foreground">{t.booked} / {t.available}</span>{t.free > 0 ? <span className="font-semibold text-destructive">{formatPlanHours(t.free)} free</span> : null}</td>; })}
                <td className="p-2 text-right text-xs">{(() => { const t = planTotals(p.rows.flatMap((r) => days.map((d) => p.dayOf(r.id, d)))); return `${t.booked} / ${t.available} h`; })()}</td>
              </tr>
            </tfoot>
          ) : null}
        </table>
      </div>

      {/* Phones: one card per person, days or weeks stacked. */}
      <ul className="space-y-3 md:hidden" aria-label={`Plan from ${formatDateGB(first)}`}>
        {p.rows.map((row) => (
          <li key={row.id} className="rounded-lg border bg-card p-3">
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
              <div className="min-w-0 text-sm"><PersonLabel row={row} /></div>
              <span className="min-w-20 text-right">
                {p.summary ? <span className="block text-[11px] leading-4 text-muted-foreground">{rowTotals(row, days).booked} of {rowTotals(row, days).available} h</span> : null}
                <span className="flex justify-end"><TotalsLine t={rowTotals(row, days)} /></span>
                {p.summary ? <MixBar entries={days.flatMap((d) => p.entriesOf(row.id, d))} lookOf={p.lookOf} /> : null}
              </span>
            </div>
            {one ? (
              <ul className="mt-2 divide-y">
                {days.map((d, i) => { const c = cell(row, d, i); return (
                  <li key={d}>
                    <button {...c.button} className={cn("grid w-full grid-cols-[4.75rem_minmax(0,1fr)] items-center gap-2 rounded-md px-1 py-2 text-left focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring", d === p.today && "bg-accent/50")}>
                      <span className="text-xs font-medium">{weekday(d, i)}</span>
                      <DayDetail x={c.x} groups={c.groups} lookOf={p.lookOf} filter={p.filter} place={c.place} wide />
                    </button>
                  </li>); })}
              </ul>
            ) : (
              <ul className="mt-2 space-y-2">
                {p.weeks.map((w) => (
                  <li key={w[0]} className="grid grid-cols-[4.25rem_minmax(0,1fr)] items-start gap-2">
                    <button type="button" className="rounded py-1 text-left text-xs font-medium underline-offset-2 hover:underline" aria-label={`Open the week of ${formatDateGB(w[0]!)}`} onClick={() => p.onOpenWeek(w[0]!)}>W/C {formatDateGB(w[0]!).slice(0, 5)}</button>
                    <div className="min-w-0">{weekCell(row, w)}</div>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
