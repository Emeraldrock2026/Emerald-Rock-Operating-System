// How PlanSure writes dates for people. Display only: the values held in a result, its fingerprints, comparisons, scoring and
// machine exports (JSON, the CSV evidence column, River payload) stay exactly as read from the file.
//
// Two different things are kept apart:
//  - a programme (source) date is the file's own local wall-clock value. It is re-arranged as text, never turned into a Date
//    object, so no time zone or daylight-saving rule can move an activity to another day or hour;
//  - a report timestamp is a real instant (when the check ran), shown in UK time.

/** Report timestamps are always shown in UK time, whatever the device or business setting. */
export const REPORT_TIMEZONE = "Europe/London";
const SOURCE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(\.\d+)?)?)?$/;
const daysIn = (y: number, m: number) => (m === 2 ? (y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0) ? 29 : 28) : [4, 6, 9, 11].includes(m) ? 30 : 31);

/**
 * A programme date as DD/MM/YYYY, or DD/MM/YYYY HH:mm when the file gives a time (midnight included, because the file said so).
 * Seconds are kept only when they are not zero. Returns null for anything that is not an unambiguous year-first date: a value such
 * as 03/04/2026 is never guessed at.
 */
export function formatSourceDate(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const m = SOURCE.exec(v.trim());
  if (!m) return null;
  const [, y, mo, d, h, mi, s, frac] = m, year = Number(y), month = Number(mo), day = Number(d);
  if (month < 1 || month > 12 || day < 1 || day > daysIn(year, month)) return null;
  const date = `${d}/${mo}/${y}`;
  if (h === undefined || mi === undefined) return date;
  if (Number(h) > 23 || Number(mi) > 59 || (s !== undefined && Number(s) > 59)) return null;
  const tail = s !== undefined && (Number(s) !== 0 || (frac !== undefined && Number(frac) !== 0)) ? `:${s}${frac !== undefined && Number(frac) !== 0 ? frac : ""}` : "";
  return `${date} ${h}:${mi}${tail}`;
}

/** A programme date in a sentence, table cell or finding. Missing and unreadable values say so rather than showing a guess. */
export function sourceDate(v: unknown, missing = "None"): string {
  if (v === null || v === undefined || (typeof v === "string" && !v.trim())) return missing;
  return formatSourceDate(v) ?? `Unreadable date (written in the file as "${String(v).slice(0, 60)}")`;
}

function londonParts(iso: unknown): Record<string, string> | null {
  if (typeof iso !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/.test(iso)) return null;
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  const out: Record<string, string> = {};
  for (const p of new Intl.DateTimeFormat("en-GB", { timeZone: REPORT_TIMEZONE, hourCycle: "h23", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(t))) out[p.type] = p.value;
  return out["day"] && out["month"] && out["year"] && out["hour"] && out["minute"] ? out : null;
}
/** When a report was produced: an instant with an explicit offset, shown as DD/MM/YYYY HH:mm in UK time. */
export function reportTimestamp(iso: unknown, missing = "Not recorded"): string {
  const p = londonParts(iso);
  return p ? `${p["day"]}/${p["month"]}/${p["year"]} ${p["hour"]}:${p["minute"]}` : missing;
}
/** The UK calendar day of a report, year first, for file names only (so they sort and match the run date shown). */
export function reportFileStamp(iso: string): string {
  const p = londonParts(iso);
  return p ? `${p["year"]}-${p["month"]}-${p["day"]}` : iso.slice(0, 10);
}
/** Fields of a finding or a revision difference that hold a programme date. */
export const SOURCE_DATE_FIELDS: ReadonlySet<string> = new Set(["start", "finish", "actualStart", "actualFinish", "baselineStart", "baselineFinish", "requiredFinish"]);
