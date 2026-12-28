import { fromDay, isDateOnly, toDay, workCalendar, type PlanCalendar } from "./calendar";
import { blockEnd, linkProblem, MAX_ACTIVITIES, MAX_DURATION, MAX_LEVEL, normalise, schedule, type ActivityKind, type PlanActivity } from "./schedule";

/** Every change the editor can make to the activity list, as pure functions that return a new list. */
export const DEFAULT_COLOUR = "#08765E";
export const PALETTE = ["#08765E", "#102925", "#507B80", "#2F8C6C", "#B7791F", "#9B2C2C", "#2B6CB0", "#6B46C1"] as const;
export const isColour = (s: unknown): s is string => typeof s === "string" && /^#[0-9a-fA-F]{6}$/.test(s);

export function newActivity(id: string, start: string, over: Partial<PlanActivity> = {}): PlanActivity {
  return { id, name: "", kind: "task", level: 0, start, duration: 5, responsibility: "", colour: DEFAULT_COLOUR, preds: [], ...over };
}

/** Adds a row straight after row `after` (or at the end), at the same indent. Refused once the programme is full. */
export function addAfter(list: readonly PlanActivity[], after: number | null, a: PlanActivity): PlanActivity[] {
  if (list.length >= MAX_ACTIVITIES) return [...list];
  const base = after === null ? undefined : list[after];
  const at = after === null || !base ? list.length : base.kind === "summary" && a.kind !== "summary" ? after + 1 : blockEnd(list, after);
  const level = !base ? 0 : base.kind === "summary" && a.kind !== "summary" ? base.level + 1 : base.level;
  const next = [...list];
  next.splice(at, 0, { ...a, level });
  return normalise(next);
}

/** Removes one row. Rows beneath a removed heading step out; links to the removed row go with it. */
export function remove(list: readonly PlanActivity[], id: string): PlanActivity[] {
  const i = list.findIndex((a) => a.id === id);
  if (i < 0) return [...list];
  const gone = list[i]!, end = blockEnd(list, i);
  return normalise(list.filter((a) => a.id !== id).map((a, j) => (gone.kind === "summary" && j >= i && j < end - 1 ? { ...a, level: Math.max(0, a.level - 1) } : a)));
}

/** Copies one row (a heading takes its rows with it) straight below the original. Links inside the copy point at the copies. */
export function duplicate(list: readonly PlanActivity[], id: string, newId: () => string): PlanActivity[] {
  const i = list.findIndex((a) => a.id === id);
  if (i < 0) return [...list];
  const end = blockEnd(list, i), block = list.slice(i, end);
  if (list.length + block.length > MAX_ACTIVITIES) return [...list];
  const map = new Map(block.map((a) => [a.id, newId()]));
  const copy = block.map((a, j) => ({ ...a, id: map.get(a.id)!, name: j === 0 && a.name ? `${a.name} (copy)` : a.name, preds: a.preds.map((p) => map.get(p) ?? p) }));
  const next = [...list];
  next.splice(end, 0, ...copy);
  return normalise(next);
}

/** Moves a row (a heading with its rows) so that it sits before the row currently at `to`; `to` may be the list length. */
export function move(list: readonly PlanActivity[], id: string, to: number): PlanActivity[] {
  const i = list.findIndex((a) => a.id === id);
  if (i < 0) return [...list];
  const end = blockEnd(list, i);
  if (to >= i && to <= end) return [...list];
  const block = list.slice(i, end), rest = [...list.slice(0, i), ...list.slice(end)];
  const at = Math.max(0, Math.min(rest.length, to > i ? to - block.length : to));
  // The block lands at the indent of the row it now follows, keeping its own shape.
  const before = rest[at - 1], target = !before ? 0 : before.kind === "summary" && (rest[at]?.level ?? 0) > before.level ? before.level + 1 : before.level;
  const shift = target - block[0]!.level;
  rest.splice(at, 0, ...block.map((a) => ({ ...a, level: Math.max(0, a.level + shift) })));
  return normalise(rest);
}

/** Steps a row in (under the heading above) or out. A heading takes its rows with it. */
export function indent(list: readonly PlanActivity[], id: string, by: 1 | -1): PlanActivity[] {
  const i = list.findIndex((a) => a.id === id);
  if (i < 0) return [...list];
  const end = blockEnd(list, i), a = list[i]!;
  if (by === 1) {
    const prev = list[i - 1];
    const max = !prev ? 0 : prev.kind === "summary" ? prev.level + 1 : prev.level;
    if (a.level >= max || a.level >= MAX_LEVEL) return [...list];
  } else if (a.level === 0) return [...list];
  return normalise(list.map((x, j) => (j >= i && j < end ? { ...x, level: x.level + by } : x)));
}
export function canIndent(list: readonly PlanActivity[], id: string, by: 1 | -1): boolean {
  const before = list.find((a) => a.id === id)?.level;
  return before !== undefined && indent(list, id, by).find((a) => a.id === id)?.level !== before;
}

export type ActivityEdit =
  | { field: "name" | "responsibility"; value: string }
  | { field: "colour"; value: string }
  | { field: "kind"; value: ActivityKind }
  | { field: "start"; value: string }
  | { field: "finish"; value: string }
  | { field: "duration"; value: number };

/**
 * Changes one box. Typing a finish works the duration back out in working days; typing a start on a day that is not
 * worked moves it to the next working day. Dates on a summary heading are worked out, so they cannot be typed.
 */
export function edit(list: readonly PlanActivity[], id: string, e: ActivityEdit, calendar: PlanCalendar): PlanActivity[] {
  const cal = workCalendar(calendar);
  return normalise(list.map((a) => {
    if (a.id !== id) return a;
    switch (e.field) {
      case "name": return { ...a, name: e.value.slice(0, 200) };
      case "responsibility": return { ...a, responsibility: e.value.slice(0, 60) };
      case "colour": return isColour(e.value) ? { ...a, colour: e.value.toUpperCase() } : a;
      case "kind": return { ...a, kind: e.value, duration: e.value === "task" ? Math.max(1, a.duration || 5) : 0, preds: e.value === "summary" ? [] : a.preds };
      case "duration": return a.kind === "task" && Number.isFinite(e.value) ? { ...a, duration: Math.max(1, Math.min(MAX_DURATION, Math.round(e.value))) } : a;
      case "start": return a.kind !== "summary" && isDateOnly(e.value) ? { ...a, start: fromDay(cal.forward(toDay(e.value))) } : a;
      case "finish": {
        if (a.kind === "summary" || !isDateOnly(e.value)) return a;
        if (a.kind === "milestone") return { ...a, start: fromDay(cal.forward(toDay(e.value))) };
        // The duration is measured from where the task really starts, which a link may have pushed later.
        const real = schedule(list, calendar, cal).rows.find((r) => r.id === id)?.startDay ?? cal.forward(toDay(a.start));
        const end = cal.back(toDay(e.value));
        return { ...a, duration: Math.max(1, Math.min(MAX_DURATION, cal.count(real, end))) };
      }
    }
  }));
}

/** Dragging a bar: moves the start by whole working days, keeping the duration. */
export function shiftStart(list: readonly PlanActivity[], id: string, toDayNumber: number, calendar: PlanCalendar): PlanActivity[] {
  return edit(list, id, { field: "start", value: fromDay(toDayNumber) }, calendar);
}

/** Adds a finish-to-start link, or says why not. */
export function link(list: readonly PlanActivity[], pred: string, succ: string): { list: PlanActivity[]; problem: string | null } {
  const problem = linkProblem(list, pred, succ);
  if (problem) return { list: [...list], problem };
  return { list: normalise(list.map((a) => (a.id === succ ? { ...a, preds: [...a.preds, pred] } : a))), problem: null };
}
export function unlink(list: readonly PlanActivity[], pred: string, succ: string): PlanActivity[] {
  return normalise(list.map((a) => (a.id === succ ? { ...a, preds: a.preds.filter((p) => p !== pred) } : a)));
}
