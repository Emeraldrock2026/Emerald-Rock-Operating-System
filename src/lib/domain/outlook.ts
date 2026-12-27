import { addDays, isDateOnly, type DateOnly } from "./dates";

/**
 * Outlook overlay: turns Microsoft Graph calendarView events into what the diary may draw. Read-only and one-way. Private and
 * confidential meetings keep no title ("Busy"); cancelled ones are dropped; recurring meetings arrive already expanded.
 * Times are UK wall-clock time: Graph is asked for Europe/London, and UTC answers are converted here, so clock changes are right.
 */
export const OUTLOOK_SCOPES = ["Calendars.ReadBasic"] as const;
export const GRAPH = "https://graph.microsoft.com/v1.0";
const SELECT = "id,subject,start,end,isAllDay,isCancelled,sensitivity,showAs";
/** One request covers the week with a day either side, so no meeting is lost to a time-zone edge; days are filtered afterwards. */
export function calendarViewUrl(monday: DateOnly): string {
  const q = new URLSearchParams({ startDateTime: `${addDays(monday, -1)}T00:00:00Z`, endDateTime: `${addDays(monday, 8)}T00:00:00Z`, $select: SELECT, $orderby: "start/dateTime", $top: "100" });
  return `${GRAPH}/me/calendarView?${q.toString()}`;
}
/** Only Microsoft Graph's own next-page links are followed. */
export function isGraphUrl(u: unknown): u is string {
  if (typeof u !== "string") return false;
  try { const x = new URL(u); return x.protocol === "https:" && x.hostname === "graph.microsoft.com" && x.port === "" && x.username === "" && x.pathname === "/v1.0/me/calendarView"; } catch { return false; }
}

export interface Meeting { id: string; day: DateOnly; start: number; end: number; title: string; busy: boolean; tentative: boolean }
export interface AllDay { id: string; day: DateOnly; title: string; busy: boolean }
export interface Overlay { timed: Meeting[]; allDay: AllDay[]; skipped: number }

const LONDON = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
const LONDON_NAMES = new Set(["europe/london", "gmt standard time", "gb"]);
interface Wall { day: DateOnly; min: number }
/** A Graph dateTime as a UK date and minutes after midnight, or null when it can't be read safely. */
export function ukWall(v: unknown): Wall | null {
  const x = (v ?? {}) as Record<string, unknown>;
  const text = x["dateTime"], zone = typeof x["timeZone"] === "string" ? x["timeZone"].toLowerCase() : "";
  if (typeof text !== "string") return null;
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(text);
  if (!m || !isDateOnly(m[1]!) || Number(m[2]) > 23 || Number(m[3]) > 59) return null;
  if (LONDON_NAMES.has(zone)) return { day: m[1]!, min: Number(m[2]) * 60 + Number(m[3]) };
  if (zone !== "utc") return null;
  const at = Date.parse(`${m[1]}T${m[2]}:${m[3]}:00Z`);
  if (Number.isNaN(at)) return null;
  const p = Object.fromEntries(LONDON.formatToParts(new Date(at)).map((q) => [q.type, q.value]));
  const hour = Number(p["hour"]) % 24;
  return { day: `${p["year"]}-${p["month"]}-${p["day"]}`, min: hour * 60 + Number(p["minute"]) };
}
const clean = (s: unknown) => (typeof s === "string" ? s.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 120) : "");

export function parseMeetings(raw: readonly unknown[], days: readonly DateOnly[]): Overlay {
  const wanted = new Set(days);
  const out: Overlay = { timed: [], allDay: [], skipped: 0 };
  const seen = new Set<string>();
  for (const r of raw) {
    const x = (r ?? {}) as Record<string, unknown>;
    if (x["isCancelled"] === true) continue;
    const id = typeof x["id"] === "string" ? x["id"] : "";
    const s = ukWall(x["start"]), e = ukWall(x["end"]);
    if (!id || !s || !e || e.day < s.day || (e.day === s.day && e.min < s.min)) { out.skipped += 1; continue; }
    if (seen.has(id)) continue;
    seen.add(id);
    // A private meeting's subject is dropped here, so it never reaches the screen or the cache.
    const busy = x["sensitivity"] === "private" || x["sensitivity"] === "confidential";
    const title = busy ? "Busy" : clean(x["subject"]) || "(No title)";
    const tentative = x["showAs"] === "tentative";
    let guard = 0;
    for (let d = s.day; d <= e.day && guard < 40; d = addDays(d, 1), guard += 1) {
      if (!wanted.has(d)) continue;
      const from = d === s.day ? s.min : 0, to = d === e.day ? e.min : 1440;
      if (to <= from && !(x["isAllDay"] === true && d === s.day && s.day === e.day)) continue; // an end at midnight belongs to the day before
      if (x["isAllDay"] === true || (from === 0 && to === 1440)) out.allDay.push({ id, day: d, title, busy });
      else out.timed.push({ id, day: d, start: from, end: to, title, busy, tentative });
    }
  }
  out.timed.sort((a, b) => a.day.localeCompare(b.day) || a.start - b.start || b.end - a.end || a.id.localeCompare(b.id));
  return out;
}

/** Side-by-side lanes for one day's meetings so overlapping ones stay readable. */
export function laneMeetings(day: readonly Meeting[]): { m: Meeting; lane: number; lanes: number }[] {
  const placed: { m: Meeting; lane: number; group: number }[] = [];
  const widths: number[] = [];
  let ends: number[] = [], group = -1, groupEnd = -1;
  for (const m of day) {
    if (m.start >= groupEnd) { group += 1; ends = []; widths.push(0); groupEnd = m.end; } else groupEnd = Math.max(groupEnd, m.end);
    let lane = ends.findIndex((e) => e <= m.start);
    if (lane < 0) { lane = ends.length; ends.push(m.end); } else ends[lane] = m.end;
    widths[group] = Math.max(widths[group] ?? 0, lane + 1);
    placed.push({ m, lane, group });
  }
  return placed.map((p) => ({ m: p.m, lane: p.lane, lanes: widths[p.group] ?? 1 }));
}
