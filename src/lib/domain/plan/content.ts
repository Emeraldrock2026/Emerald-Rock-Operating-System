import { DEFAULT_CALENDAR, fromDay, isDateOnly, toDay, workCalendar, type PlanCalendar } from "./calendar";
import { DEFAULT_COLOUR, isColour } from "./ops";
import { MAX_ACTIVITIES, MAX_DURATION, MAX_LEVEL, normalise, schedule, type ActivityKind, type PlanActivity, type Schedule } from "./schedule";

/**
 * The saved programme document. Everything a programme is lives here, so it can be saved, copied, turned into a template
 * and printed from one value. `readContent` accepts anything that was stored and returns a safe, bounded document.
 */
export type PlanScale = "day" | "week" | "month";
export type PlanPage = "A4" | "A3";
export const PLAN_COLUMNS = ["duration", "start", "finish", "responsibility", "colour", "follows"] as const;
export type PlanColumn = (typeof PLAN_COLUMNS)[number];
export const COLUMN_LABEL: Record<PlanColumn, string> = { duration: "Duration", start: "Start", finish: "Finish", responsibility: "Responsibility", colour: "Bar Colour", follows: "Follows" };

export interface PlanContent {
  v: 1;
  client: string;
  projectName: string;
  projectRef: string;
  title: string;
  revision: string;
  issueDate: string;
  /** Used for the first activity and for new ones; the programme's real start and finish come from its activities. */
  start: string;
  notes: string;
  calendar: PlanCalendar;
  hidden: PlanColumn[];
  scale: PlanScale;
  page: PlanPage;
  /** What each bar colour means in the legend, keyed by #RRGGBB. Colours without a label use their responsibility. */
  legend: Record<string, string>;
  activities: PlanActivity[];
}

const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").slice(0, max) : "");
const KINDS: readonly ActivityKind[] = ["task", "milestone", "summary"];
export const isRevision = (s: string) => /^[A-Za-z0-9.\-]{1,12}$/.test(s);

export function emptyContent(today: string): PlanContent {
  return { v: 1, client: "", projectName: "", projectRef: "", title: "Programme", revision: "A", issueDate: today, start: today, notes: "", calendar: { ...DEFAULT_CALENDAR, workingDays: [...DEFAULT_CALENDAR.workingDays] },
    hidden: [], scale: "week", page: "A4", legend: {}, activities: [] };
}

export function readCalendar(v: unknown): PlanCalendar {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const days = Array.isArray(o["workingDays"]) && o["workingDays"].length === 7 ? o["workingDays"].map((x) => x === true) : [...DEFAULT_CALENDAR.workingDays];
  const dates = (x: unknown) => (Array.isArray(x) ? [...new Set(x.filter(isDateOnly))].sort().slice(0, 400) : []);
  return { workingDays: days.some(Boolean) ? days : [...DEFAULT_CALENDAR.workingDays], bankHolidays: o["bankHolidays"] !== false, holidays: dates(o["holidays"]), workingExceptions: dates(o["workingExceptions"]) };
}

/** Reads a stored document. Unknown or damaged parts fall back to safe values; nothing is ever thrown away silently beyond the limits. */
export function readContent(v: unknown, today: string): PlanContent {
  const o = (v && typeof v === "object" && !Array.isArray(v) ? v : {}) as Record<string, unknown>;
  const base = emptyContent(today);
  const start = isDateOnly(o["start"]) ? o["start"] : today;
  const seen = new Set<string>();
  const activities: PlanActivity[] = [];
  for (const raw of Array.isArray(o["activities"]) ? o["activities"].slice(0, MAX_ACTIVITIES) : []) {
    const a = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const id = text(a["id"], 40);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const kind = KINDS.includes(a["kind"] as ActivityKind) ? (a["kind"] as ActivityKind) : "task";
    activities.push({ id, name: text(a["name"], 200), kind, level: Number.isInteger(a["level"]) ? Math.max(0, Math.min(MAX_LEVEL, a["level"] as number)) : 0,
      start: isDateOnly(a["start"]) ? a["start"] : start, duration: typeof a["duration"] === "number" && Number.isFinite(a["duration"]) ? Math.max(0, Math.min(MAX_DURATION, Math.round(a["duration"]))) : 1,
      responsibility: text(a["responsibility"], 60), colour: isColour(a["colour"]) ? a["colour"].toUpperCase() : DEFAULT_COLOUR,
      preds: Array.isArray(a["preds"]) ? a["preds"].filter((p): p is string => typeof p === "string").slice(0, 50) : [] });
  }
  const legend: Record<string, string> = {};
  if (o["legend"] && typeof o["legend"] === "object") for (const [k, val] of Object.entries(o["legend"] as Record<string, unknown>).slice(0, 40)) if (isColour(k) && typeof val === "string" && val.trim()) legend[k.toUpperCase()] = text(val, 40);
  const revision = text(o["revision"], 12);
  return {
    v: 1, client: text(o["client"], 120), projectName: text(o["projectName"], 160), projectRef: text(o["projectRef"], 60), title: text(o["title"], 200) || base.title,
    revision: isRevision(revision) ? revision : "A", issueDate: isDateOnly(o["issueDate"]) ? o["issueDate"] : today, start, notes: text(o["notes"], 2000), calendar: readCalendar(o["calendar"]),
    hidden: Array.isArray(o["hidden"]) ? PLAN_COLUMNS.filter((c) => (o["hidden"] as unknown[]).includes(c)) : [],
    scale: o["scale"] === "day" || o["scale"] === "month" ? o["scale"] : "week", page: o["page"] === "A3" ? "A3" : "A4", legend, activities: normalise(activities),
  };
}

export const scheduleOf = (c: PlanContent): Schedule => schedule(c.activities, c.calendar);

/** A → B … Z → AA; 1 → 2; anything else gains "-2". Used by Duplicate And Revise. */
export function nextRevision(r: string): string {
  if (/^\d{1,6}$/.test(r)) return String(Number(r) + 1);
  if (/^[A-Z]{1,6}$/.test(r)) {
    const chars = r.split("");
    for (let i = chars.length - 1; i >= 0; i--) { if (chars[i] !== "Z") { chars[i] = String.fromCharCode(chars[i]!.charCodeAt(0) + 1); return chars.join(""); } chars[i] = "A"; }
    return `A${chars.join("")}`.slice(0, 12);
  }
  return isRevision(`${r}-2`) ? `${r}-2` : "A";
}

/** A reusable template keeps the activities, calendar and layout and drops everything about one client or project. */
export function toTemplate(c: PlanContent): PlanContent {
  return { ...c, client: "", projectName: "", projectRef: "", revision: "A", notes: c.notes };
}

/**
 * Moves a whole programme so its first activity starts on `newStart`, keeping every gap in working days. Used when a
 * programme is made from a template or copied to a new date.
 */
export function rebase(c: PlanContent, newStart: string, today: string): PlanContent {
  if (!isDateOnly(newStart)) return c;
  const cal = workCalendar(c.calendar), s = schedule(c.activities, c.calendar, cal);
  const target = cal.forward(toDay(newStart));
  if (s.startDay === null) return { ...c, start: fromDay(target), issueDate: today };
  const from = s.startDay;
  const activities = c.activities.map((a) => {
    if (a.kind === "summary" || !isDateOnly(a.start)) return a;
    const own = cal.forward(toDay(a.start));
    const gap = own >= from ? cal.count(from, own) - 1 : -(cal.count(own, from) - 1);
    return { ...a, start: fromDay(cal.shift(target, gap)) };
  });
  return { ...c, start: fromDay(target), issueDate: today, activities };
}

export interface LegendEntry { colour: string; label: string }
/** One entry per bar colour actually used by a task or milestone, in the order they first appear. */
export function legendOf(c: PlanContent): LegendEntry[] {
  const out = new Map<string, Set<string>>();
  for (const a of c.activities) {
    if (a.kind === "summary") continue;
    const k = a.colour.toUpperCase();
    if (!out.has(k)) out.set(k, new Set());
    if (a.responsibility.trim()) out.get(k)!.add(a.responsibility.trim());
  }
  return [...out.entries()].map(([colour, who]) => {
    const names = [...who];
    return { colour, label: c.legend[colour]?.trim() || (names.length === 0 ? "Activity" : names.length <= 2 ? names.join(" / ") : "Various") };
  });
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** 2027-01-04 → "04 Jan 2027". */
export function shortDate(iso: string | null): string {
  if (!iso || !isDateOnly(iso)) return "—";
  return `${iso.slice(8, 10)} ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
}
export const monthName = (m: number) => MONTHS[m] ?? "";
/** What the calendar leaves out, in a few words for the page corner. */
export function calendarNote(c: PlanCalendar): string {
  const weekend = !c.workingDays[5] && !c.workingDays[6] && c.workingDays.slice(0, 5).every(Boolean);
  const days = weekend ? "Weekends" : c.workingDays.every(Boolean) ? "" : "Non-working days";
  const hol = c.bankHolidays || c.holidays.length ? (c.bankHolidays ? "bank holidays" : "holidays") : "";
  if (!days && !hol) return "Every day shown";
  return `${[days, hol].filter(Boolean).join(" and ")} omitted`.replace(/^b/, "B").replace(/^h/, "H");
}
