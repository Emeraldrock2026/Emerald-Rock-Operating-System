import { addDays, isDateOnly, type DateOnly } from "./dates";
import { capacityOn, type WorkingPattern } from "./capacity";
import { leaveParts, type DayPart } from "./leave-days";

export const LEAVE_TYPES = { annual: "Annual", birthday: "Birthday", sick: "Sick", parental: "Parental", bereavement: "Bereavement", emergency: "Emergency", carers: "Carers Leave", civil_public_duties: "Civil And Public Duties", enhanced: "Enhanced", sabbatical: "Sabbatical" } as const;
export type LeaveType = keyof typeof LEAVE_TYPES;
export const SELF_TYPES: LeaveType[] = ["annual", "birthday"];
export const STATUS = { pending: "Pending", approved: "Booked", declined: "Declined", withdrawn: "Withdrawn", cancelled: "Cancelled", recorded: "Recorded" } as const;
export interface NativeRequest { id: string; version: number; leave_type: LeaveType; starts_on: string; ends_on: string; first_part: DayPart; last_part: DayPart; days: number | null; day_hours: unknown; on_behalf: boolean; status: string; note: string; decision_note: string }
/** Saved legacy day entries, not hours divided by today's day length. */
export function requestDays(r: Pick<NativeRequest, "days" | "day_hours">): number {
  if (r.days !== null && Number.isFinite(Number(r.days))) return Number(r.days);
  return (Array.isArray(r.day_hours) ? r.day_hours : []).reduce((sum: number, x: unknown) => {
    const part = x && typeof x === "object" ? (x as Record<string, unknown>)["part"] : null;
    return sum + (part === "am" || part === "pm" ? 0.5 : 1);
  }, 0);
}
export function movable(r: NativeRequest, today: DateOnly): boolean {
  return (r.status === "pending" || r.status === "approved") && SELF_TYPES.includes(r.leave_type) && !r.on_behalf && r.starts_on > today;
}
export function shiftRequest(r: NativeRequest, from: DateOnly): { from: string; to: string; first: DayPart; last: DayPart } {
  let days = 0; for (let d = r.starts_on; d < r.ends_on && days <= 366; d = addDays(d, 1)) days++;
  return { from, to: addDays(from, days), first: r.first_part, last: r.last_part };
}
/** Informative preview only. The database calculates the same days and checks balance, overlap and birthday rules at confirmation. */
export function chargePreview(from: string, to: string, first: DayPart, last: DayPart, patterns: readonly WorkingPattern[], closed: ReadonlyMap<string, string>) {
  if (!isDateOnly(from) || !isDateOnly(to) || from > to || addDays(from, 366) < to) return { days: 0, problem: "Choose valid From and To dates, at most a year apart." };
  if (!patterns.some((p) => p.effectiveFrom <= from)) return { days: 0, problem: "A working pattern is needed before these dates can be counted." };
  const working = []; for (let d = from; d <= to; d = addDays(d, 1)) if (!closed.has(d) && capacityOn(patterns, d) > 0) working.push({ date: d, hours: capacityOn(patterns, d) });
  const x = leaveParts(working, from, to, first, last);
  return { days: x.dayCount, problem: x.problem ? "Choose working dates and valid full or half-day boundaries." : null };
}
export const HR_FLAGS: Record<string, string> = {
  no_service_date: "Service start is missing. No extra service days have been assumed; ask HR to complete the private record.",
  legacy_rounded: "An older entitlement in hours does not convert exactly. The estimate is rounded up, never down; HR must review it.",
  legacy_no_pattern: "This older entitlement cannot be converted without a working pattern. HR must confirm the days.",
  part_time: "Part-time allowance uses the same weeks of your working week. HR should check contractual and bank-holiday fairness.",
  uneven_days: "Unequal working days need HR review to protect your entitlement.",
  pattern_changes: "A changed working pattern needs HR review. No accrued rights have been overwritten.",
  pattern_starts_midyear: "A part-year working pattern needs HR review; no part-year entitlement has been assumed.",
  no_policy: "No leave settings have been saved for this business. Ask an Owner/Admin to confirm the entitlement.",
  no_pattern: "A working pattern is missing. Ask HR to check it.",
  no_working_days: "No working days are set. Ask HR to check the pattern.",
  needs_hr: "HR needs to confirm this leave year's entitlement.",
};
export const CHECKLIST = { client: "Client informed well ahead", out_of_office: "Out of office set using the approved template", handover: "Handover agreed with a named colleague", inbox: "Inbox cleared", todo: "To-do list completed", passport: "Passport expiry checked (optional travel item)", packing: "Sandals and swimsuit packed! (optional travel item)" } as const;
