import { addDays, weekdayIndex, type DateOnly } from "./dates";
import { isPlaceCode, type PlaceCode } from "./whereabouts";

/**
 * My Diary: the person's own planned hours and private time blocks, in minutes after midnight on a half-hour grid from
 * 07:00 to 18:00 (22 slots). A working day starts 07:00–09:00, holds 8 working hours and one continuous lunch of at least
 * an hour inside the day, and finishes by 18:00. Mirrors the checks on diary_day_plans and diary_blocks. Nothing is ever
 * assumed: a weekday with no saved hours is "not set"; an unsaved weekend is off.
 */
export const DAY_START = 420, DAY_END = 1080, SLOT = 30, WORK_MINUTES = 480, LUNCH_MIN = 60;
export const SLOTS: readonly number[] = Array.from({ length: (DAY_END - DAY_START) / SLOT }, (_, i) => DAY_START + i * SLOT);
export const START_OPTIONS: readonly number[] = [420, 450, 480, 510, 540];
export const timeLabel = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const onGrid = (m: unknown): m is number => typeof m === "number" && Number.isInteger(m) && m % SLOT === 0;

export type WorkingHours = { working: true; start: number; lunchStart: number; lunchMinutes: number };
export type DayHours = { working: false } | WorkingHours;
export const finishOf = (h: WorkingHours) => h.start + WORK_MINUTES + h.lunchMinutes;

/** Why these hours can't be saved, or null when they can. */
export function hoursProblem(h: DayHours): string | null {
  if (!h.working) return null;
  if (!onGrid(h.start) || !START_OPTIONS.includes(h.start)) return "Start between 07:00 and 09:00, on the hour or half hour.";
  if (!onGrid(h.lunchMinutes) || h.lunchMinutes < LUNCH_MIN) return "Lunch is one continuous break of at least an hour.";
  if (finishOf(h) > DAY_END) return `With that start and lunch the day would finish at ${timeLabel(finishOf(h))}. The latest finish is 18:00.`;
  if (!onGrid(h.lunchStart) || h.lunchStart < h.start + SLOT || h.lunchStart + h.lunchMinutes > finishOf(h) - SLOT) return "Lunch has to sit inside the working day, not at its start or end.";
  return null;
}
/** Lunch lengths that still finish by 18:00 for this start. */
export const lunchLengths = (start: number): number[] => { const out: number[] = []; for (let l = LUNCH_MIN; start + WORK_MINUTES + l <= DAY_END; l += SLOT) out.push(l); return out; };
/** Lunch starts that keep the break inside the day. */
export const lunchStarts = (start: number): number[] => { const out: number[] = []; for (let s = start + SLOT; s <= start + WORK_MINUTES - SLOT; s += SLOT) out.push(s); return out; };
const clamp = (v: number, list: readonly number[]) => (list.includes(v) ? v : list.reduce((best, x) => (Math.abs(x - v) < Math.abs(best - v) ? x : best), list[0] ?? v));
/** A change of start or lunch, with the other choices nudged to the nearest ones that are still allowed. */
export function adjustHours(h: WorkingHours, change: Partial<Omit<WorkingHours, "working">>): WorkingHours {
  const start = clamp(change.start ?? h.start, START_OPTIONS);
  const lunchMinutes = clamp(change.lunchMinutes ?? h.lunchMinutes, lunchLengths(start));
  const lunchStart = clamp(change.lunchStart ?? h.lunchStart, lunchStarts(start));
  return { working: true, start, lunchStart, lunchMinutes };
}
/** What the form opens with when a person chooses to set a day's hours. A starting point for them to change, never saved by itself. */
export const suggestedHours = (): WorkingHours => ({ working: true, start: 480, lunchStart: 720, lunchMinutes: 60 });
export const hoursLabel = (h: DayHours) => (h.working ? `${timeLabel(h.start)}–${timeLabel(finishOf(h))}` : "Not working");
export const lunchLabel = (h: DayHours) => (h.working ? `Lunch ${timeLabel(h.lunchStart)}–${timeLabel(h.lunchStart + h.lunchMinutes)}` : "");
export const sameHours = (a: DayHours | undefined, b: DayHours | undefined) =>
  !!a && !!b && (a.working ? b.working && a.start === b.start && a.lunchStart === b.lunchStart && a.lunchMinutes === b.lunchMinutes : !b.working);

export type SlotState = "work" | "lunch" | "off" | "unset";
/** What a half-hour slot is. With nothing saved a weekday is "unset" (no hours are assumed) and a weekend is off. */
export function slotState(h: DayHours | undefined, day: DateOnly, slot: number): SlotState {
  if (!h) return weekdayIndex(day) >= 5 ? "off" : "unset";
  if (!h.working) return "off";
  if (slot >= h.lunchStart && slot < h.lunchStart + h.lunchMinutes) return "lunch";
  return slot >= h.start && slot < finishOf(h) ? "work" : "off";
}
export const SLOT_WORDS: Record<SlotState, string> = { work: "working time", lunch: "lunch", off: "not working", unset: "hours not set" };

export function hoursFromRow(r: unknown): { day: DateOnly; hours: DayHours } | null {
  if (!r || typeof r !== "object") return null;
  const x = r as Record<string, unknown>;
  const day = x["day"];
  if (typeof day !== "string") return null;
  if (x["working"] === false) return { day, hours: { working: false } };
  const h = { working: true as const, start: x["start_min"], lunchStart: x["lunch_start_min"], lunchMinutes: x["lunch_minutes"] };
  if (typeof h.start !== "number" || typeof h.lunchStart !== "number" || typeof h.lunchMinutes !== "number") return null;
  const hours: WorkingHours = { working: true, start: h.start, lunchStart: h.lunchStart, lunchMinutes: h.lunchMinutes };
  return hoursProblem(hours) ? null : { day, hours };
}
export const hoursToRow = (h: DayHours) => (h.working
  ? { working: true, start_min: h.start, lunch_start_min: h.lunchStart, lunch_minutes: h.lunchMinutes }
  : { working: false, start_min: null, lunch_start_min: null, lunch_minutes: null });

/** Last week's hours brought forward by weekday, only onto days that have none: existing days are counted and left alone. */
export function carryForward(previous: ReadonlyMap<DateOnly, DayHours>, days: readonly DateOnly[], has: (d: DateOnly) => boolean) {
  const fill: { day: DateOnly; hours: DayHours }[] = [];
  let kept = 0;
  for (const d of days) {
    const from = previous.get(addDays(d, -7));
    if (!from) continue;
    if (has(d)) kept += 1; else fill.push({ day: d, hours: from });
  }
  return { fill, kept };
}

// ---- private time blocks
export interface DiaryBlock { id: string; version: number; day: DateOnly; start: number; end: number; title: string; note: string }
export const TITLE_MAX = 120, NOTE_MAX = 1000;
export function parseBlocks(rows: unknown): DiaryBlock[] {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((r): DiaryBlock[] => {
    const x = (r ?? {}) as Record<string, unknown>;
    const { id, version, day, start_min: start, end_min: end, title, note } = x;
    if (typeof id !== "string" || typeof version !== "number" || typeof day !== "string" || !onGrid(start) || !onGrid(end) || typeof title !== "string") return [];
    if (start < DAY_START || end > DAY_END || end <= start) return [];
    return [{ id, version, day, start, end, title, note: typeof note === "string" ? note : "" }];
  });
}
/** The range two slots span, whichever was picked first. */
export const slotRange = (a: number, b: number) => ({ start: Math.min(a, b), end: Math.max(a, b) + SLOT });
export const endOptions = (start: number): number[] => { const out: number[] = []; for (let e = start + SLOT; e <= DAY_END; e += SLOT) out.push(e); return out; };
export const overlaps = (a: { start: number; end: number }, b: { start: number; end: number }) => a.start < b.end && b.start < a.end;
/** Why a block can't be saved, or null. `others` are the person's other blocks on that day (never the one being edited). */
export function blockProblem(b: { start: number; end: number; title: string; note?: string }, others: readonly { start: number; end: number; title: string }[]): string | null {
  const title = b.title.trim();
  if (!title) return "Give the block a short title.";
  if (title.length > TITLE_MAX) return `Keep the title to ${TITLE_MAX} characters.`;
  if ((b.note ?? "").length > NOTE_MAX) return `Keep the note to ${NOTE_MAX} characters.`;
  if (!onGrid(b.start) || !onGrid(b.end) || b.start < DAY_START || b.end > DAY_END || b.end <= b.start) return "Blocks sit on the half hour between 07:00 and 18:00.";
  const clash = others.find((o) => overlaps(b, o));
  return clash ? `That overlaps “${clash.title}” (${timeLabel(clash.start)}–${timeLabel(clash.end)}).` : null;
}
/** The same block a number of half-hours earlier or later, or null when it would leave the day. */
export function shiftBlock(b: { start: number; end: number }, slots: number): { start: number; end: number } | null {
  const start = b.start + slots * SLOT, end = b.end + slots * SLOT;
  return start < DAY_START || end > DAY_END ? null : { start, end };
}

// ---- what a manager may see of someone's day
export interface TeamDay { place: PlaceCode | null; detail: string; hours: DayHours | null; signIn: string | null }
export interface TeamDays { scope: "all" | "reports" | "self"; people: { id: string; name: string }[]; days: Map<string, TeamDay> }
export const teamKey = (employeeId: string, day: DateOnly) => `${employeeId}|${day}`;
export function parseTeamDays(raw: unknown): TeamDays {
  const x = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const scope = x["scope"] === "all" || x["scope"] === "reports" ? x["scope"] : "self";
  const people = (Array.isArray(x["people"]) ? x["people"] : []).flatMap((p: unknown) => {
    const q = (p ?? {}) as Record<string, unknown>;
    return typeof q["id"] === "string" && typeof q["name"] === "string" ? [{ id: q["id"], name: q["name"] }] : [];
  });
  const days = new Map<string, TeamDay>();
  for (const d of Array.isArray(x["days"]) ? x["days"] : []) {
    const q = (d ?? {}) as Record<string, unknown>;
    if (typeof q["e"] !== "string" || typeof q["d"] !== "string") continue;
    const hours = q["working"] === null || q["working"] === undefined ? null
      : hoursFromRow({ day: q["d"], working: q["working"], start_min: q["start"], lunch_start_min: q["lunch_start"], lunch_minutes: q["lunch_min"] })?.hours ?? null;
    const signIn = typeof q["sign_in"] === "string" && !Number.isNaN(Date.parse(q["sign_in"])) ? q["sign_in"] : null;
    days.set(teamKey(q["e"], q["d"]), { place: isPlaceCode(q["place"]) ? q["place"] : null, detail: typeof q["detail"] === "string" ? q["detail"] : "", hours, signIn });
  }
  return { scope, people, days };
}
/** "08:12" in the business's time zone. Always worded as a sign-in to the OS, never as attendance. */
export function signInTime(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));
}
export const SIGN_IN_NOTE = "First OS sign-in is the time a person first signed in to this system on a day. It is not attendance or hours worked, and nothing is recorded on a day someone was already signed in from before.";
