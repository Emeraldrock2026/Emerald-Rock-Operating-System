import { addDays, formatDateGB, isDateOnly, startOfWeek, type DateOnly } from "./dates";
import { leaveBalance, type LeaveBalance, type LeavePeriod, type LeaveRequest } from "./my-space";

/**
 * Leave & absence: the holiday summary, sickness records and the team calendar.
 * The database decides who is listed and whether a kind comes back at all; shared views only ever get "unavailable".
 * Nothing here holds a reason, diagnosis or note, and no allowance is ever assumed.
 */

// ---------- Holiday summary ----------
export interface LeaveSummary<P extends LeavePeriod = LeavePeriod> { current: { period: P; balance: LeaveBalance } | null; next: { period: P; balance: LeaveBalance } | null }

/** The period that covers today, and the next one to start. Neither is invented: with no period there is no figure. */
export function leaveSummary<P extends LeavePeriod>(periods: readonly P[], requests: readonly LeaveRequest[], today: DateOnly): LeaveSummary<P> {
  const withBalance = (p: P | undefined) => (p ? { period: p, balance: leaveBalance(p, requests) } : null);
  const current = periods.find((p) => p.starts_on <= today && p.ends_on >= today);
  const next = [...periods].filter((p) => p.starts_on > today).sort((a, b) => a.starts_on.localeCompare(b.starts_on))[0];
  return { current: withBalance(current), next: withBalance(next) };
}

// ---------- Sickness ----------
export interface SicknessRecord { id: string; starts_on: DateOnly; ends_on: DateOnly; status: "recorded" | "cancelled"; version: number; recorded_for_self: boolean; created_at: string }
export interface SicknessEvent { id: string; absence_id: string; action: "recorded" | "changed" | "cancelled"; starts_on: DateOnly; ends_on: DateOnly; previous_starts_on: DateOnly | null; previous_ends_on: DateOnly | null; actor_name: string; by_self: boolean; created_at: string }
export interface SicknessData { records: SicknessRecord[]; events: SicknessEvent[] }

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const day = (v: unknown): DateOnly | null => (typeof v === "string" && isDateOnly(v) ? v : null);

export function parseSickness(raw: unknown): SicknessData {
  const o = obj(raw);
  const records = arr(o["records"]).flatMap((x): SicknessRecord[] => {
    const r = obj(x); const s = day(r["starts_on"]); const e = day(r["ends_on"]); const id = str(r["id"]);
    if (!id || !s || !e) return [];
    return [{ id, starts_on: s, ends_on: e, status: r["status"] === "cancelled" ? "cancelled" : "recorded", version: Number(r["version"]) || 1, recorded_for_self: r["recorded_for_self"] === true, created_at: str(r["created_at"]) }];
  });
  const events = arr(o["events"]).flatMap((x): SicknessEvent[] => {
    const r = obj(x); const s = day(r["starts_on"]); const e = day(r["ends_on"]); const id = str(r["id"]); const a = r["action"];
    if (!id || !s || !e || (a !== "recorded" && a !== "changed" && a !== "cancelled")) return [];
    return [{ id, absence_id: str(r["absence_id"]), action: a, starts_on: s, ends_on: e, previous_starts_on: day(r["previous_starts_on"]), previous_ends_on: day(r["previous_ends_on"]), actor_name: str(r["actor_name"]), by_self: r["by_self"] === true, created_at: str(r["created_at"]) }];
  });
  return { records, events };
}

export type SicknessProblem = "bad_dates" | "future" | "too_far" | "too_old" | "overlap" | "leave_booked" | "leave_pending";
export interface SicknessCheck { problem: SicknessProblem | null; clash: { starts_on: DateOnly; ends_on: DateOnly } | null }

const overlaps = (a: { starts_on: DateOnly; ends_on: DateOnly }, from: DateOnly, to: DateOnly) => a.starts_on <= to && a.ends_on >= from;

/** The same checks the database makes, in the same order, so the screen can say what to do before anything is sent. `except` is the record being changed. */
export function checkSickness(input: { from: string; to: string; today: DateOnly; records: readonly SicknessRecord[]; requests: readonly Pick<LeaveRequest, "starts_on" | "ends_on" | "status">[]; except?: string }): SicknessCheck {
  const { from, to, today } = input;
  const fail = (problem: SicknessProblem, clash: SicknessCheck["clash"] = null): SicknessCheck => ({ problem, clash });
  if (!isDateOnly(from) || !isDateOnly(to) || to < from || to > addDays(from, 365)) return fail("bad_dates");
  if (from > addDays(today, 1)) return fail("future");
  if (to > addDays(today, 31)) return fail("too_far");
  if (from < addDays(today, -366)) return fail("too_old");
  const first = <T extends { starts_on: DateOnly; ends_on: DateOnly }>(list: readonly T[]) => [...list].filter((x) => overlaps(x, from, to)).sort((a, b) => a.starts_on.localeCompare(b.starts_on))[0];
  const sick = first(input.records.filter((r) => r.status === "recorded" && r.id !== input.except));
  if (sick) return fail("overlap", { starts_on: sick.starts_on, ends_on: sick.ends_on });
  const booked = first(input.requests.filter((r) => r.status === "approved"));
  if (booked) return fail("leave_booked", { starts_on: booked.starts_on, ends_on: booked.ends_on });
  const pending = first(input.requests.filter((r) => r.status === "pending"));
  if (pending) return fail("leave_pending", { starts_on: pending.starts_on, ends_on: pending.ends_on });
  return { problem: null, clash: null };
}

export function rangeGB(from: DateOnly, to: DateOnly): string {
  return from === to ? formatDateGB(from) : `${formatDateGB(from)} to ${formatDateGB(to)}`;
}

/** What is wrong and what to do about it. `self` picks "you" or an Owner/Admin's wording. */
export function sicknessProblemText(c: SicknessCheck, self: boolean): string {
  const when = c.clash ? rangeGB(c.clash.starts_on, c.clash.ends_on) : "";
  switch (c.problem) {
    case null: return "";
    case "bad_dates": return "Give the first and last day off sick, with the last day on or after the first.";
    case "future": return "Sickness can start tomorrow at the latest. For planned time off, request holiday instead.";
    case "too_far": return "The last day can be up to 31 days ahead. Record what is known now and extend it later if needed.";
    case "too_old": return "Sickness more than a year ago can't be recorded here.";
    case "overlap": return `Sickness is already recorded for ${when}. Change the dates on that record instead of adding another.`;
    case "leave_booked": return `Holiday is booked for ${when}. An Owner/Admin must cancel that holiday first, so the hours go back to the allowance; then record the sickness.`;
    case "leave_pending": return self ? `A holiday request for ${when} is waiting for a decision. Withdraw it first, then record the sickness.` : `A holiday request for ${when} is waiting for a decision. Decline it, or ask the person to withdraw it, then record the sickness.`;
  }
}

/** Holiday can't be requested over recorded sickness: the first clashing record, if any. */
export function sicknessClash(records: readonly SicknessRecord[], from: string, to: string): SicknessRecord | null {
  if (!isDateOnly(from) || !isDateOnly(to) || to < from) return null;
  return records.filter((r) => r.status === "recorded" && overlaps(r, from, to)).sort((a, b) => a.starts_on.localeCompare(b.starts_on))[0] ?? null;
}

export function sicknessEventText(e: SicknessEvent): string {
  const who = e.actor_name || "Someone";
  if (e.action === "recorded") return `${who} recorded sickness for ${rangeGB(e.starts_on, e.ends_on)}${e.by_self ? "" : " on the person's behalf"}.`;
  if (e.action === "cancelled") return `${who} cancelled the record for ${rangeGB(e.starts_on, e.ends_on)}.`;
  const before = e.previous_starts_on && e.previous_ends_on ? rangeGB(e.previous_starts_on, e.previous_ends_on) : "the earlier dates";
  return `${who} changed the dates from ${before} to ${rangeGB(e.starts_on, e.ends_on)}.`;
}

// ---------- Team calendar ----------
export type AbsenceKind = "sickness" | "leave" | "unavailable" | "pending";
export type AbsenceScope = "all" | "reports" | "own" | "none";
export interface AbsencePerson { id: string; full_name: string }
export type AbsencePart = "full" | "am" | "pm";
export interface AbsenceDay { kind: AbsenceKind; part: AbsencePart }
export interface AbsenceCalendar { scope: AbsenceScope; me: string | null; people: AbsencePerson[]; days: ReadonlyMap<string, AbsenceDay> }

const KIND_ORDER: readonly AbsenceKind[] = ["sickness", "leave", "unavailable", "pending"];
const isKind = (v: unknown): v is AbsenceKind => typeof v === "string" && (KIND_ORDER as readonly string[]).includes(v);
const cellKey = (employeeId: string, date: DateOnly) => `${employeeId}|${date}`;

export function parseAbsenceCalendar(raw: unknown): AbsenceCalendar {
  const o = obj(raw);
  const scope = o["scope"];
  const people = arr(o["people"]).flatMap((x): AbsencePerson[] => { const p = obj(x); const id = str(p["id"]); return id ? [{ id, full_name: str(p["full_name"]) || "Unnamed" }] : []; });
  const days = new Map<string, AbsenceDay>();
  for (const x of arr(o["days"])) {
    const d = obj(x); const id = str(d["employee_id"]); const date = day(d["day"]); const kind = d["kind"];
    if (!id || !date || !isKind(kind)) continue;
    // No part (a database from before half days) means the whole day.
    const part: AbsencePart = d["part"] === "am" || d["part"] === "pm" ? d["part"] : "full";
    const had = days.get(cellKey(id, date));
    // An actual absence always wins over a request that is still waiting; a morning and an afternoon of the same kind make the day.
    if (!had || KIND_ORDER.indexOf(kind) < KIND_ORDER.indexOf(had.kind)) days.set(cellKey(id, date), { kind, part });
    else if (had.kind === kind && had.part !== part) days.set(cellKey(id, date), { kind, part: "full" });
  }
  const me = str(o["me"]) || null;
  // The viewer first, then everyone else by name.
  people.sort((a, b) => (a.id === me ? -1 : b.id === me ? 1 : a.full_name.localeCompare(b.full_name, "en-GB", { sensitivity: "base" }) || a.id.localeCompare(b.id)));
  return { scope: scope === "all" || scope === "reports" || scope === "own" ? scope : "none", me, people, days };
}

export type AbsenceCell = { kind: "closed"; name: string } | { kind: AbsenceKind; part: AbsencePart } | null;

/** One person's day. A closure day is shown as closed for everyone and is never also counted as leave. */
export function absenceCell(cal: AbsenceCalendar, employeeId: string, date: DateOnly, closed: ReadonlyMap<DateOnly, string>): AbsenceCell {
  const name = closed.get(date);
  if (name !== undefined) return { kind: "closed", name };
  const day = cal.days.get(cellKey(employeeId, date));
  return day ? { kind: day.kind, part: day.part } : null;
}

export const ABSENCE_LABEL: Record<AbsenceKind | "closed", string> = { sickness: "Sickness", leave: "Holiday", unavailable: "Unavailable", pending: "Holiday requested", closed: "Closed" };
const PART_SUFFIX: Record<AbsencePart, string> = { full: "", am: " (Morning)", pm: " (Afternoon)" };
export const cellLabel = (c: AbsenceCell): string => (c === null ? "" : c.kind === "closed" ? `Closed: ${c.name}` : `${ABSENCE_LABEL[c.kind]}${PART_SUFFIX[c.part]}`);

export interface AbsenceSpan { from: DateOnly; to: DateOnly; label: string; kind: AbsenceKind | "closed" }

/** Consecutive days with the same entry, for the phone list. */
export function absenceSpans(cal: AbsenceCalendar, employeeId: string, dates: readonly DateOnly[], closed: ReadonlyMap<DateOnly, string>): AbsenceSpan[] {
  const out: AbsenceSpan[] = [];
  for (const d of dates) {
    const c = absenceCell(cal, employeeId, d, closed);
    if (!c) continue;
    const label = cellLabel(c); const last = out[out.length - 1];
    if (last && last.label === label && addDays(last.to, 1) === d) last.to = d;
    else out.push({ from: d, to: d, label, kind: c.kind });
  }
  return out;
}

/** People with at least one day actually off in these dates. Requests still waiting and closure days don't count. */
export function peopleAway(cal: AbsenceCalendar, dates: readonly DateOnly[], closed: ReadonlyMap<DateOnly, string>): number {
  return cal.people.filter((p) => dates.some((d) => { const c = absenceCell(cal, p.id, d, closed); return c !== null && c.kind !== "closed" && c.kind !== "pending"; })).length;
}

export function absenceScopeText(scope: AbsenceScope): string {
  switch (scope) {
    case "all": return "Everyone active in the business. You can see whether a day is holiday or sickness because you are an Owner/Admin; nobody else can.";
    case "reports": return "You and the people you currently line-manage. Their days show only as unavailable: the reason stays private to them and Owner/Admins.";
    case "own": return "Only your own days. Line managers see their direct reports and Owner/Admins see everyone, without your reasons being shown to managers.";
    case "none": return "Your login isn't linked to a person record, so there is nothing to show.";
  }
}

/** The Monday a calendar address names, or this week's when it is missing or not a date. */
export function calendarMonday(from: string | undefined, today: DateOnly): DateOnly {
  return startOfWeek(from && isDateOnly(from) ? from : today);
}
