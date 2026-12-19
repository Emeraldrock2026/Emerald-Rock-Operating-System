import { capacityOn, type WorkingPattern } from "./capacity";
import { addDays, isDateOnly, type DateOnly } from "./dates";

/**
 * Working calendar: bank holidays and company shutdowns (closure days) plus who is unavailable on which day.
 * Mirrors the database (migration 0043), which refuses new bookings on these days and leaves them out of new leave.
 * A closure day is non-working for everyone; a day counted once however many closures cover it.
 */
export type HolidayRegion = "england-and-wales" | "scotland" | "northern-ireland";
export const HOLIDAY_REGIONS: { value: HolidayRegion; label: string }[] = [
  { value: "england-and-wales", label: "England and Wales" },
  { value: "scotland", label: "Scotland" },
  { value: "northern-ireland", label: "Northern Ireland" },
];
export const isHolidayRegion = (v: unknown): v is HolidayRegion => HOLIDAY_REGIONS.some((r) => r.value === v);
export const regionLabel = (v: string | null | undefined) => HOLIDAY_REGIONS.find((r) => r.value === v)?.label ?? "Not chosen";

export interface Closure { id: string; kind: "bank_holiday" | "shutdown"; name: string; starts_on: DateOnly; ends_on: DateOnly }
export interface HolidayEvent { date: DateOnly; title: string }

/** Every closure day between two dates with its name(s); overlapping closures give one day. */
export function closedDays(closures: readonly Pick<Closure, "name" | "starts_on" | "ends_on">[], from: DateOnly, to: DateOnly): Map<DateOnly, string> {
  const names = new Map<DateOnly, string[]>();
  for (const c of closures) {
    const first = c.starts_on > from ? c.starts_on : from;
    const last = c.ends_on < to ? c.ends_on : to;
    for (let d = first; d <= last; d = addDays(d, 1)) {
      const list = names.get(d) ?? [];
      if (!list.includes(c.name)) list.push(c.name);
      names.set(d, list);
    }
  }
  return new Map([...names.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([d, n]) => [d, n.join(", ")]));
}

/** What the planner needs to know about availability and nothing more: closure days and (person, day) pairs. */
export interface Availability { closed: ReadonlyMap<DateOnly, string>; away: ReadonlySet<string> }
export const NO_AVAILABILITY: Availability = { closed: new Map(), away: new Set() };
export const awayKey = (employeeId: string, date: DateOnly) => `${employeeId}|${date}`;

export function availability(closures: readonly Pick<Closure, "name" | "starts_on" | "ends_on">[], blocks: readonly { employee_id: string; day: DateOnly }[], from: DateOnly, to: DateOnly): Availability {
  return { closed: closedDays(closures, from, to), away: new Set(blocks.map((b) => awayKey(b.employee_id, b.day))) };
}

export type DayBlock = { kind: "closed"; name: string } | { kind: "away" };

/** Why a person cannot be given new work on a day, or null. A closure is reported before absence. */
export function dayBlock(av: Availability, employeeId: string, date: DateOnly): DayBlock | null {
  const name = av.closed.get(date);
  if (name !== undefined) return { kind: "closed", name };
  return av.away.has(awayKey(employeeId, date)) ? { kind: "away" } : null;
}

/** Working hours actually available: the person's pattern, or 0 on a closure day or a day they are away. */
export function availableHours(patterns: readonly WorkingPattern[], av: Availability, employeeId: string, date: DateOnly): number {
  return dayBlock(av, employeeId, date) ? 0 : capacityOn(patterns, date);
}

export const blockLabel = (b: DayBlock) => (b.kind === "closed" ? `Closed: ${b.name}` : "Unavailable");

export function shutdownProblem(name: string, from: string, to: string): string | null {
  if (!name.trim() || name.trim().length > 120) return "Give the shutdown a name of up to 120 characters.";
  if (!isDateOnly(from) || !isDateOnly(to) || to < from) return "Choose a first and last day, with the last day on or after the first.";
  if (addDays(from, 60) < to) return "A shutdown can cover up to 61 days. Add a second one for a longer closure.";
  return null;
}

/**
 * Reads the official list (https://www.gov.uk/bank-holidays.json) for one region. Anything unexpected is refused
 * rather than guessed: the region must be present, every entry needs a real date and a name, and the list must
 * reach today or later. Repeated dates are kept once.
 */
export function parseBankHolidays(payload: unknown, region: HolidayRegion, today: DateOnly): { events: HolidayEvent[] } | { problem: string } {
  const division = payload && typeof payload === "object" ? (payload as Record<string, unknown>)[region] : undefined;
  const raw = division && typeof division === "object" ? (division as Record<string, unknown>)["events"] : undefined;
  if (!Array.isArray(raw) || raw.length === 0) return { problem: "The official list didn't include that region." };
  if (raw.length > 500) return { problem: "The official list was longer than expected, so it wasn't used." };
  const byDate = new Map<DateOnly, string>();
  for (const e of raw) {
    const date = e && typeof e === "object" ? (e as Record<string, unknown>)["date"] : undefined;
    const title = e && typeof e === "object" ? (e as Record<string, unknown>)["title"] : undefined;
    if (typeof date !== "string" || !isDateOnly(date) || typeof title !== "string" || !title.trim() || title.trim().length > 120) {
      return { problem: "The official list had an entry without a valid date and name, so it wasn't used." };
    }
    if (!byDate.has(date)) byDate.set(date, title.trim());
  }
  const events = [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, title]) => ({ date, title }));
  if ((events[events.length - 1]?.date ?? "") < today) return { problem: "The official list has no dates from today onwards, so it wasn't used." };
  return { events };
}

export interface HolidayPreview {
  add: HolidayEvent[];
  rename: HolidayEvent[];
  remove: HolidayEvent[];
  unchanged: number;
  coveredFrom: DateOnly;
  coveredTo: DateOnly;
}

/**
 * What confirming would do, the same way the database applies it: dates from 1 January this year are added,
 * future dates no longer in the list are removed, past dates are never touched.
 */
export function holidayPreview(existing: readonly Pick<Closure, "name" | "starts_on">[], events: readonly HolidayEvent[], today: DateOnly): HolidayPreview {
  const yearStart = `${today.slice(0, 4)}-01-01`;
  const wanted = events.filter((e) => e.date >= yearStart);
  const have = new Map(existing.map((c) => [c.starts_on, c.name]));
  const listed = new Set(events.map((e) => e.date));
  return {
    add: wanted.filter((e) => !have.has(e.date)),
    rename: wanted.filter((e) => have.has(e.date) && have.get(e.date) !== e.title),
    remove: existing.filter((c) => c.starts_on >= today && !listed.has(c.starts_on)).map((c) => ({ date: c.starts_on, title: c.name })),
    unchanged: wanted.filter((e) => have.get(e.date) === e.title).length,
    coveredFrom: wanted[0]?.date ?? yearStart,
    coveredTo: events[events.length - 1]?.date ?? today,
  };
}

/** A short fingerprint of the previewed list, so confirming applies exactly what was shown. */
export function holidayDigest(region: HolidayRegion, events: readonly HolidayEvent[]): string {
  let h = 5381;
  for (const ch of `${region}|${events.map((e) => `${e.date}=${e.title}`).join(";")}`) h = ((h * 33) ^ ch.charCodeAt(0)) >>> 0;
  return `${events.length}-${h.toString(16)}`;
}
