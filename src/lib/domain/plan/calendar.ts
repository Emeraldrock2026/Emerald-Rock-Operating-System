/**
 * Working-day arithmetic for Plan. Dates are date-only `YYYY-MM-DD` strings and whole-day numbers, never Date objects in
 * local time, so a time zone can never move work to another day.
 */
export interface PlanCalendar {
  /** Monday first: which weekdays are worked. */
  workingDays: boolean[];
  /** Leave out England and Wales bank holidays. */
  bankHolidays: boolean;
  /** Extra days not worked (a shutdown, a one-off holiday). */
  holidays: string[];
  /** Days worked anyway, even though the rules above would leave them out. */
  workingExceptions: string[];
}
export const DEFAULT_CALENDAR: PlanCalendar = { workingDays: [true, true, true, true, true, false, false], bankHolidays: true, holidays: [], workingExceptions: [] };

const DAY = 86_400_000;
export const isDateOnly = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && fromDay(toDayUnsafe(s)) === s;
const toDayUnsafe = (iso: string) => Math.round(Date.parse(`${iso}T00:00:00Z`) / DAY);
/** Whole days since 1970-01-01. */
export const toDay = (iso: string): number => toDayUnsafe(iso);
export function fromDay(day: number): string { return new Date(day * DAY).toISOString().slice(0, 10); }
/** Monday = 0 … Sunday = 6. 1970-01-01 was a Thursday. */
export const weekdayOf = (day: number): number => (((day + 3) % 7) + 7) % 7;
export const addDays = (iso: string, n: number): string => fromDay(toDay(iso) + n);

const ymd = (y: number, m: number, d: number) => Math.round(Date.UTC(y, m - 1, d) / DAY);
/** Easter Sunday (Gregorian, anonymous algorithm). */
function easter(y: number): number {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return ymd(y, month, day);
}
const firstMonday = (y: number, m: number) => { const d = ymd(y, m, 1); return d + ((7 - weekdayOf(d)) % 7); };
const lastMonday = (y: number, m: number) => { const d = ymd(y, m + 1, 1) - 1; return d - weekdayOf(d); };
/** One-off changes announced by the government. Later ones are added to a programme as its own non-working days. */
const SPECIAL: Record<number, { add: [number, number, string][]; drop: ("early-may" | "spring")[] }> = {
  2020: { add: [[5, 8, "Early May bank holiday (VE day)"]], drop: ["early-may"] },
  2022: { add: [[6, 2, "Spring bank holiday"], [6, 3, "Platinum Jubilee bank holiday"], [9, 19, "Bank Holiday for the State Funeral of Queen Elizabeth II"]], drop: ["spring"] },
  2023: { add: [[5, 8, "Bank holiday for the coronation of King Charles III"]], drop: [] },
};
/**
 * England and Wales bank holidays for a year, worked out from the standing rules (with substitute days) and the one-off
 * changes above. Both the calendar date and its substitute are listed, so a programme that works Saturdays still stops.
 */
export function englandWalesBankHolidays(year: number): { date: string; name: string }[] {
  const out = new Map<number, string>();
  const withSubstitute = (d: number, name: string, taken: Set<number>) => {
    out.set(d, name);
    if (weekdayOf(d) < 5 && !taken.has(d)) { taken.add(d); return; }
    let s = d;
    do s += 1; while (weekdayOf(s) >= 5 || taken.has(s));
    out.set(s, `${name} (substitute day)`); taken.add(s);
  };
  const taken = new Set<number>();
  withSubstitute(ymd(year, 1, 1), "New Year's Day", taken);
  const e = easter(year);
  out.set(e - 2, "Good Friday"); out.set(e + 1, "Easter Monday");
  const special = SPECIAL[year];
  if (!special?.drop.includes("early-may")) out.set(firstMonday(year, 5), "Early May bank holiday");
  if (!special?.drop.includes("spring")) out.set(lastMonday(year, 5), "Spring bank holiday");
  out.set(lastMonday(year, 8), "Summer bank holiday");
  const xmas = new Set<number>();
  withSubstitute(ymd(year, 12, 25), "Christmas Day", xmas);
  withSubstitute(ymd(year, 12, 26), "Boxing Day", xmas);
  for (const [m, d, name] of special?.add ?? []) out.set(ymd(year, m, d), name);
  return [...out.entries()].sort((a, b) => a[0] - b[0]).map(([d, name]) => ({ date: fromDay(d), name }));
}

export interface WorkCalendar {
  isWorking(day: number): boolean;
  /** The first working day on or after this one. */
  forward(day: number): number;
  /** The first working day on or before this one. */
  back(day: number): number;
  /** The last day of a task that starts on `start` (a working day) and takes `duration` working days. */
  finish(start: number, duration: number): number;
  /** Working days from `a` to `b` inclusive; 0 when `b` is before `a`. */
  count(a: number, b: number): number;
  /** The working day `n` working days after `day` (n may be negative). */
  shift(day: number, n: number): number;
  /** Why a day is not worked, for the screen; null on a working day. */
  reason(day: number): string | null;
}
const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
/** A calendar with no working weekday at all would never finish, so it falls back to Monday to Friday. */
export function workCalendar(c: PlanCalendar): WorkCalendar {
  const week = c.workingDays.length === 7 && c.workingDays.some(Boolean) ? c.workingDays : DEFAULT_CALENDAR.workingDays;
  const off = new Set(c.holidays.filter(isDateOnly).map(toDay)), on = new Set(c.workingExceptions.filter(isDateOnly).map(toDay));
  const years = new Map<number, Map<number, string>>();
  const bank = (day: number): string | null => {
    if (!c.bankHolidays) return null;
    const y = Number(fromDay(day).slice(0, 4));
    let m = years.get(y);
    if (!m) { m = new Map(englandWalesBankHolidays(y).map((h) => [toDay(h.date), h.name])); years.set(y, m); }
    return m.get(day) ?? null;
  };
  const reason = (day: number): string | null => {
    if (on.has(day)) return null;
    if (off.has(day)) return "Not worked on this programme";
    if (!week[weekdayOf(day)]) return `${WEEKDAYS[weekdayOf(day)]}s are not worked`;
    return bank(day);
  };
  const isWorking = (day: number) => reason(day) === null;
  // A long run of chosen holidays could otherwise loop for ever; ten years of looking is far beyond any programme.
  const LIMIT = 3660;
  const forward = (day: number) => { let d = day; for (let i = 0; i < LIMIT && !isWorking(d); i++) d += 1; return d; };
  const back = (day: number) => { let d = day; for (let i = 0; i < LIMIT && !isWorking(d); i++) d -= 1; return d; };
  const shift = (day: number, n: number) => {
    let d = n >= 0 ? forward(day) : back(day);
    for (let left = Math.abs(n), i = 0; left > 0 && i < LIMIT * 4; i++) { d += n > 0 ? 1 : -1; if (isWorking(d)) left -= 1; }
    return d;
  };
  const finish = (start: number, duration: number) => (duration <= 1 ? forward(start) : shift(start, Math.floor(duration) - 1));
  const count = (a: number, b: number) => { let n = 0; for (let d = a; d <= b && d - a < LIMIT * 4; d++) if (isWorking(d)) n += 1; return n; };
  return { isWorking, forward, back, finish, count, shift, reason };
}
