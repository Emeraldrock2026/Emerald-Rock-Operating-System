import { addDays, formatDateGB, type DateOnly } from "./dates";
import { daysBetween, TRAINING_WARNING_DAYS } from "./notifications";

/**
 * Training and qualification expiry reminders, worked out from the existing training records and nothing else.
 * Three things are kept apart: expired, due soon (within 30 days) and a completed certification with no expiry date
 * recorded, which can't be checked and is never assumed to be valid. Cancelled records and renewed ones are left out.
 */
export interface ExpiryRow { id: string; employee_id: string; kind: string; title: string; status: string; expires_on: DateOnly | null }
export type ExpiryState = "expired" | "due_soon" | "no_date";
export interface ExpiryItem { id: string; employeeId: string; title: string; state: ExpiryState; date: DateOnly | null; detail: string }
export interface ExpirySummary { expired: ExpiryItem[]; dueSoon: ExpiryItem[]; noDate: ExpiryItem[]; all: ExpiryItem[] }

const same = (a: ExpiryRow, b: ExpiryRow) => a.employee_id === b.employee_id && a.title.trim().toLowerCase() === b.title.trim().toLowerCase();
const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

export function trainingExpiry(rows: readonly ExpiryRow[], today: DateOnly): ExpirySummary {
  const live = rows.filter((r) => r.status !== "cancelled");
  const limit = addDays(today, TRAINING_WARNING_DAYS);
  // Renewed: the same person holds a completed record of the same title with a later known expiry. An undated one proves nothing.
  const renewed = (t: ExpiryRow) => live.some((o) => o.id !== t.id && o.status === "completed" && same(o, t) && o.expires_on !== null && o.expires_on > t.expires_on!);
  // A same-title record still valid beyond the warning window makes an undated one a duplicate rather than a gap.
  const dated = (t: ExpiryRow) => live.some((o) => o.id !== t.id && o.status === "completed" && same(o, t) && o.expires_on !== null && o.expires_on > limit);
  const all: ExpiryItem[] = [];
  for (const t of live) {
    if (t.expires_on) {
      if (t.expires_on > limit || renewed(t)) continue;
      const left = daysBetween(today, t.expires_on);
      all.push({ id: t.id, employeeId: t.employee_id, title: t.title.trim(), state: left < 0 ? "expired" : "due_soon", date: t.expires_on,
        detail: left < 0 ? `Expired ${days(-left)} ago · ${formatDateGB(t.expires_on)}` : left === 0 ? `Expires today · ${formatDateGB(t.expires_on)}` : `Expires in ${days(left)} · ${formatDateGB(t.expires_on)}` });
    } else if (t.kind === "certification" && t.status === "completed" && !dated(t)) {
      all.push({ id: t.id, employeeId: t.employee_id, title: t.title.trim(), state: "no_date", date: null, detail: "No expiry date recorded, so it can't be checked" });
    }
  }
  const by = (s: ExpiryState) => all.filter((i) => i.state === s).sort((a, b) => (a.date ?? "").localeCompare(b.date ?? "") || a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
  const expired = by("expired"), dueSoon = by("due_soon"), noDate = by("no_date");
  return { expired, dueSoon, noDate, all: [...expired, ...dueSoon, ...noDate] };
}

export const EXPIRY_LABEL: Record<ExpiryState, string> = { expired: "Expired", due_soon: "Due soon", no_date: "No expiry date" };

/** "2 expired · 1 due within 30 days · 1 with no expiry date", or a plain all-clear. */
export function expiryHeadline(s: ExpirySummary): string {
  const parts = [s.expired.length ? `${s.expired.length} expired` : "", s.dueSoon.length ? `${s.dueSoon.length} due within ${TRAINING_WARNING_DAYS} days` : "", s.noDate.length ? `${s.noDate.length} with no expiry date` : ""].filter(Boolean);
  return parts.length ? parts.join(" · ") : `Nothing expired or due within ${TRAINING_WARNING_DAYS} days`;
}
