import { capacityOn, roundHours, type WorkingPattern } from "./capacity";
import { addDays, isDateOnly, type DateOnly } from "./dates";
import { leaveParts, PART_PROBLEM_TEXT, partsClash, requestEnds, requestParts, type DayPart, type LeavePartDay } from "./leave-days";

/**
 * My space: the eight personal sections. These rules mirror the database, which is the source of truth
 * (row rules, guards and the leave functions in migration 0041). Nothing here assumes an allowance or working hours.
 */
export type SpaceSection = "summary" | "diary" | "check-ins" | "reviews" | "training" | "development" | "leave" | "profile" | "payslips" | "contracts" | "documents" | "cv" | "career" | "todo";

/** `group` clusters the tabs: everyday things first, then development, then records. */
const SECTIONS: { value: SpaceSection; label: string; group: string }[] = [
  { value: "summary", label: "Summary", group: "Day To Day" },
  { value: "diary", label: "My Diary", group: "Day To Day" },
  { value: "todo", label: "To Do List", group: "Day To Day" },
  { value: "check-ins", label: "Check-ins", group: "Development" },
  { value: "reviews", label: "Quarterly Reviews", group: "Development" },
  { value: "training", label: "Training & Development", group: "Development" },
  { value: "development", label: "Development Plan", group: "Development" },
  { value: "career", label: "Professional Profile", group: "Development" },
  { value: "leave", label: "Leave", group: "Day To Day" },
  { value: "profile", label: "Personal Profile", group: "Records" },
  { value: "payslips", label: "Payslips", group: "Records" },
  { value: "contracts", label: "Employment Contracts", group: "Records" },
  { value: "documents", label: "Documents & Policies", group: "Records" },
  { value: "cv", label: "CV", group: "Records" },
];

/** The diary and the to-do list belong to their author only, so they are never offered when looking at someone else. */
export function spaceSections(isSelf: boolean): { value: SpaceSection; label: string; group: string }[] {
  return SECTIONS.filter((s) => isSelf || (s.value !== "diary" && s.value !== "todo"));
}

export function isSpaceSection(value: unknown, isSelf: boolean): value is SpaceSection {
  return spaceSections(isSelf).some((s) => s.value === value);
}

export function quarterOf(date: DateOnly): { year: number; quarter: number } {
  const [y, m] = date.split("-");
  return { year: Number(y), quarter: Math.floor((Number(m) - 1) / 3) + 1 };
}

// ---- Annual leave ----
export interface LeavePeriod { id: string; starts_on: DateOnly; ends_on: DateOnly; entitlement_hours: number }
export interface LeaveRequest { id: string; period_id: string; starts_on: DateOnly; ends_on: DateOnly; hours: number; status: string; day_hours?: unknown }

const COUNTED = ["pending", "approved"];

/**
 * Hours for each date from the working pattern in force that day. A date with no pattern is "missing", never 0 or a default.
 * Closure days (bank holidays and company shutdowns) cost nothing and are listed in `closed` when they would otherwise have counted.
 */
export function leaveDays(patterns: readonly WorkingPattern[], from: DateOnly, to: DateOnly, closed: ReadonlyMap<DateOnly, string> = new Map()):
  { days: { date: DateOnly; hours: number }[]; total: number; missing: DateOnly[]; closed: { date: DateOnly; name: string }[] } {
  const days: { date: DateOnly; hours: number }[] = [];
  const missing: DateOnly[] = [];
  const skipped: { date: DateOnly; name: string }[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    if (!patterns.some((p) => p.effectiveFrom <= d)) { missing.push(d); continue; }
    const hours = capacityOn(patterns, d);
    const name = closed.get(d);
    if (hours > 0 && name !== undefined) skipped.push({ date: d, name });
    else if (hours > 0) days.push({ date: d, hours });
  }
  return { days, total: roundHours(days.reduce((s, x) => s + x.hours, 0)), missing, closed: skipped };
}

export interface LeaveBalance { entitlement: number; booked: number; pending: number; remaining: number }

/** Remaining = entitlement − booked (approved) − pending. Declined, withdrawn and cancelled requests use nothing. */
export function leaveBalance(period: LeavePeriod, requests: readonly LeaveRequest[]): LeaveBalance {
  const sum = (status: string) => roundHours(requests.filter((r) => r.period_id === period.id && r.status === status).reduce((s, r) => s + r.hours, 0));
  const booked = sum("approved");
  const pending = sum("pending");
  return { entitlement: period.entitlement_hours, booked, pending, remaining: roundHours(period.entitlement_hours - booked - pending) };
}

export type LeaveProblem = "bad_dates" | "outside_period" | "no_pattern" | "no_hours" | "overlap" | "overbooked" | "first_part" | "last_part" | "part_not_working";

export const LEAVE_PROBLEM_TEXT: Record<LeaveProblem, string> = {
  bad_dates: "Choose a first and last day, with the last day on or after the first (up to a year).",
  outside_period: "Those dates aren't inside one of your leave periods. An Owner/Admin sets leave periods.",
  no_pattern: "Working hours aren't set for some of those dates, so the leave can't be counted.",
  no_hours: "You have no working hours on those dates once closure days are left out.",
  overlap: "You already have leave requested or booked on some of those dates. Two requests can share a day only as a morning and an afternoon.",
  overbooked: "That is more than the hours remaining in this leave period.",
  first_part: PART_PROBLEM_TEXT.first_part, last_part: PART_PROBLEM_TEXT.last_part, part_not_working: PART_PROBLEM_TEXT.part_not_working,
};

/** The same checks the database makes, so the form can explain a refusal before sending. `first` and `last` are the parts of the first and last day. */
export function leaveRequestCheck(input: { from: string; to: string; periods: readonly LeavePeriod[]; requests: readonly LeaveRequest[]; patterns: readonly WorkingPattern[]; closed?: ReadonlyMap<DateOnly, string>; first?: DayPart; last?: DayPart }):
  { problem: LeaveProblem | null; hours: number; days: LeavePartDay[]; dayCount: number; closed: { date: DateOnly; name: string }[]; period: LeavePeriod | null; remainingAfter: number | null } {
  const { from, to, periods, requests, patterns } = input;
  const none = { hours: 0, days: [], dayCount: 0, closed: [], period: null, remainingAfter: null };
  if (!isDateOnly(from) || !isDateOnly(to) || to < from || addDays(from, 365) < to) return { problem: "bad_dates", ...none };
  const first = input.first ?? "full", last = from === to ? first : input.last ?? "full";
  const period = periods.find((p) => p.starts_on <= from && p.ends_on >= to) ?? null;
  if (!period) return { problem: "outside_period", ...none };
  const d = leaveDays(patterns, from, to, input.closed);
  if (d.missing.length) return { problem: "no_pattern", ...none, period };
  const parts = leaveParts(d.days, from, to, first, last);
  if (parts.problem && parts.problem !== "no_hours") return { problem: parts.problem, ...none, closed: d.closed, period };
  const remainingAfter = roundHours(leaveBalance(period, requests).remaining - parts.hours);
  const base = { hours: parts.hours, days: parts.days, dayCount: parts.dayCount, closed: d.closed, period, remainingAfter };
  if (parts.hours <= 0) return { problem: "no_hours", ...base };
  const mine = requestParts({ starts_on: from, ends_on: to, first, last });
  if (requests.some((r) => COUNTED.includes(r.status) && r.starts_on <= to && r.ends_on >= from && partsClash(mine, requestParts({ starts_on: r.starts_on, ends_on: r.ends_on, ...requestEnds(r) })))) return { problem: "overlap", ...base };
  if (remainingAfter < 0) return { problem: "overbooked", ...base };
  return { problem: null, ...base };
}

/** What each person may do with a leave request. Nobody decides their own leave. */
export function leaveActions(status: string, viewer: { isSelf: boolean; isAdmin: boolean }): { withdraw: boolean; decide: boolean; cancel: boolean } {
  return {
    withdraw: viewer.isSelf && status === "pending",
    decide: viewer.isAdmin && !viewer.isSelf && status === "pending",
    cancel: viewer.isAdmin && status === "approved",
  };
}

/** Review authorship: the person writes the reflection while it is open; another Owner/Admin writes the rest. */
export function reviewRights(status: string, viewer: { isSelf: boolean; isAdmin: boolean }): { reflection: boolean; feedback: boolean } {
  return { reflection: viewer.isSelf && status === "open", feedback: viewer.isAdmin && !viewer.isSelf };
}

// ---- Payslips and contracts ----
export type DocumentKind = "payslip" | "contract";
export const DOCUMENT_BUCKET = "employee-documents";
export const MAX_PDF_BYTES = 10 * 1024 * 1024;

/** Storage path the database expects; it is rebuilt and checked on the server, never trusted from here. */
export function documentPath(tenantId: string, employeeId: string, kind: DocumentKind, documentId: string): string {
  return `${tenantId}/${employeeId}/${kind}/${documentId}.pdf`;
}

/** Checks a chosen file before upload: PDF by type, name and its first bytes, and at most 10 MB. */
export function pdfProblem(file: { name: string; type: string; size: number }, head: Uint8Array | null): string | null {
  if (file.size <= 0) return "That file is empty.";
  if (file.size > MAX_PDF_BYTES) return "That file is larger than 10 MB.";
  if (file.type !== "application/pdf" || !/\.pdf$/i.test(file.name)) return "Choose a PDF file.";
  if (head && String.fromCharCode(...head.slice(0, 5)) !== "%PDF-") return "That file isn't a real PDF.";
  return null;
}

export function fileSizeLabel(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
