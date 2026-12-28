import { fromDay, isDateOnly, toDay, workCalendar, type PlanCalendar, type WorkCalendar } from "./calendar";

/**
 * Plan's scheduling rules. Deliberately simple: tasks have a start and a duration in working days, the finish is worked
 * out; milestones are a single day; summary headings span the rows beneath them; a link is finish-to-start only.
 */
export type ActivityKind = "task" | "milestone" | "summary";
export interface PlanActivity {
  id: string;
  name: string;
  kind: ActivityKind;
  /** Indent: 0 at the left edge. A row sits under the nearest summary heading above it with a smaller indent. */
  level: number;
  /** The earliest start the person asked for. A link can push the real start later. */
  start: string;
  /** Working days (tasks only, at least 1). */
  duration: number;
  responsibility: string;
  /** Bar colour as #RRGGBB. */
  colour: string;
  /** Ids of the activities that must finish first. */
  preds: string[];
}
export interface ScheduledActivity extends PlanActivity {
  /** Worked-out dates. A summary heading with nothing under it has none. */
  startDay: number | null;
  finishDay: number | null;
  /** Working days between the worked-out dates. */
  span: number;
  /** The summary heading this row sits under, if any. */
  parent: string | null;
  /** True when a link, not the person, set the start. */
  driven: boolean;
}
export interface Schedule { rows: ScheduledActivity[]; startDay: number | null; finishDay: number | null }

export const MAX_ACTIVITIES = 600;
export const MAX_LEVEL = 4;
export const MAX_DURATION = 2000;

/** Keeps the outline legal: the first row is at the edge, and a row can only step in beneath a summary heading. */
export function normalise(list: readonly PlanActivity[]): PlanActivity[] {
  const out: PlanActivity[] = [];
  const ids = new Set(list.map((a) => a.id));
  const kinds = new Map(list.map((a) => [a.id, a.kind]));
  for (const a of list) {
    const prev = out[out.length - 1];
    const max = !prev ? 0 : prev.kind === "summary" ? prev.level + 1 : prev.level;
    const level = Math.max(0, Math.min(a.level, max, MAX_LEVEL));
    // Links join tasks and milestones only, never a heading, itself or something that has gone.
    const preds = a.kind === "summary" ? [] : [...new Set(a.preds)].filter((p) => p !== a.id && ids.has(p) && kinds.get(p) !== "summary");
    out.push({ ...a, level, preds, duration: a.kind === "task" ? Math.max(1, Math.min(MAX_DURATION, Math.round(a.duration) || 1)) : 0 });
  }
  return out;
}

/** Index after the last row that sits beneath row `i` (so `i + 1` when it has none). */
export function blockEnd(list: readonly PlanActivity[], i: number): number {
  const base = list[i];
  if (!base) return i;
  let j = i + 1;
  if (base.kind !== "summary") return j;
  while (j < list.length && (list[j]?.level ?? 0) > base.level) j += 1;
  return j;
}

/** True when making `pred` a predecessor of `succ` would close a loop (or is not a link at all). */
export function wouldCycle(list: readonly PlanActivity[], pred: string, succ: string): boolean {
  if (pred === succ) return true;
  const byId = new Map(list.map((a) => [a.id, a]));
  // Walk back from the proposed predecessor: if the successor is already upstream of it, the link would loop.
  const seen = new Set<string>(), stack = [pred];
  while (stack.length) {
    const id = stack.pop()!;
    if (id === succ) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const p of byId.get(id)?.preds ?? []) stack.push(p);
  }
  return false;
}

/** Whether a link may be added, and if not, why. */
export function linkProblem(list: readonly PlanActivity[], pred: string, succ: string): string | null {
  const a = list.find((x) => x.id === pred), b = list.find((x) => x.id === succ);
  if (!a || !b) return "That activity is no longer in the programme.";
  if (a.id === b.id) return "An activity cannot follow itself.";
  if (a.kind === "summary" || b.kind === "summary") return "Links join activities and milestones, not summary headings.";
  if (b.preds.includes(pred)) return "Those two are already linked.";
  if (wouldCycle(list, pred, succ)) return "That link would make a loop, so it was not added.";
  return null;
}

/**
 * Works out every date. Order of rows never matters for links. A stored loop (which the editor never creates) is
 * broken by ignoring the links of the rows caught in it, so the programme still draws.
 */
export function schedule(input: readonly PlanActivity[], calendar: PlanCalendar, cal: WorkCalendar = workCalendar(calendar)): Schedule {
  const list = normalise(input);
  const byId = new Map(list.map((a) => [a.id, a]));
  const done = new Map<string, { start: number; finish: number; driven: boolean }>();
  const visiting = new Set<string>();
  const own = (a: PlanActivity) => cal.forward(isDateOnly(a.start) ? toDay(a.start) : 0);
  const solve = (a: PlanActivity): { start: number; finish: number; driven: boolean } => {
    const hit = done.get(a.id);
    if (hit) return hit;
    let start = own(a), driven = false;
    if (!visiting.has(a.id)) {
      visiting.add(a.id);
      for (const id of a.preds) {
        const p = byId.get(id);
        if (!p || visiting.has(p.id)) continue;
        const f = solve(p).finish;
        // A task follows a task on the next working day; a milestone marks the day its predecessor finishes.
        const earliest = p.kind === "task" && a.kind === "task" ? cal.forward(f + 1) : cal.forward(f);
        if (earliest > start) { start = earliest; driven = true; }
      }
      visiting.delete(a.id);
    }
    const r = { start, finish: a.kind === "task" ? cal.finish(start, a.duration) : start, driven };
    done.set(a.id, r);
    return r;
  };
  const rows: ScheduledActivity[] = [];
  const parents: { id: string; level: number }[] = [];
  for (const a of list) {
    while (parents.length && parents[parents.length - 1]!.level >= a.level) parents.pop();
    const parent = parents[parents.length - 1]?.id ?? null;
    if (a.kind === "summary") { rows.push({ ...a, startDay: null, finishDay: null, span: 0, parent, driven: false }); parents.push({ id: a.id, level: a.level }); continue; }
    const r = solve(a);
    rows.push({ ...a, startDay: r.start, finishDay: r.finish, span: a.kind === "task" ? cal.count(r.start, r.finish) : 0, parent, driven: r.driven });
  }
  // Headings span whatever sits beneath them, however deep.
  for (let i = rows.length - 1; i >= 0; i--) {
    const s = rows[i]!;
    if (s.kind !== "summary") continue;
    let lo: number | null = null, hi: number | null = null;
    for (let j = i + 1; j < rows.length && rows[j]!.level > s.level; j++) {
      const r = rows[j]!;
      if (r.startDay === null || r.finishDay === null) continue;
      lo = lo === null ? r.startDay : Math.min(lo, r.startDay); hi = hi === null ? r.finishDay : Math.max(hi, r.finishDay);
    }
    s.startDay = lo; s.finishDay = hi; s.span = lo !== null && hi !== null ? cal.count(lo, hi) : 0;
  }
  let startDay: number | null = null, finishDay: number | null = null;
  for (const r of rows) {
    if (r.startDay === null || r.finishDay === null) continue;
    startDay = startDay === null ? r.startDay : Math.min(startDay, r.startDay); finishDay = finishDay === null ? r.finishDay : Math.max(finishDay, r.finishDay);
  }
  return { rows, startDay, finishDay };
}

export const dayToIso = (d: number | null): string | null => (d === null ? null : fromDay(d));
