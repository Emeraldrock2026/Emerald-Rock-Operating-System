import type { DateOnly } from "./dates";

/**
 * Client approval of a project's time and expenses. A review is a frozen, client-safe list: the day, the person, the hours,
 * the activity and the client note for time; the day, category, description and recharge for expenses. Never rates, costs,
 * pay or private notes. The link is long and random, works once, expires, and can be withdrawn.
 */
export type ItemState = "free" | "in_review" | "approved";
export interface ReviewTime { id: string; date: DateOnly; person: string; hours: number; activity: string; narrative: string; state?: ItemState }
export interface ReviewExpense { id: string; date: DateOnly; person: string; category: string; details: string; amount: number; state?: ItemState }
export type ReviewStatus = "open" | "approved" | "returned" | "revoked" | "expired";
export const REVIEW_STATUS_LABEL: Record<ReviewStatus, string> = { open: "Waiting for the client", approved: "Approved by the client", returned: "Returned by the client", revoked: "Withdrawn", expired: "Expired" };
export const REVIEW_DAYS = 14;
export const TOKEN = /^[0-9a-f]{64}$/;

/** What the status really is now: a link past its date is expired even before the database has swept it. */
export function reviewStatus(status: ReviewStatus, expiresAt: string, now: Date = new Date()): ReviewStatus {
  return status === "open" && Date.parse(expiresAt) <= now.getTime() ? "expired" : status;
}
/** Items that can go on a new review: not already with the client and not already approved. */
export const selectable = <T extends { state?: ItemState }>(items: readonly T[]) => items.filter((i) => (i.state ?? "free") === "free");
const round2 = (n: number) => Math.round(n * 100) / 100;
export function reviewTotals(time: readonly Pick<ReviewTime, "hours">[], expenses: readonly Pick<ReviewExpense, "amount">[]): { hours: number; expenses: number } {
  return { hours: round2(time.reduce((s, t) => s + t.hours, 0)), expenses: Math.round(expenses.reduce((s, e) => s + Math.round(e.amount * 100), 0)) / 100 };
}
export const reviewLink = (origin: string, token: string) => `${origin.replace(/\/$/, "")}/review/${token}`;
export function decisionProblem(approve: boolean, name: string, note: string): string | null {
  if (name.trim().length < 2) return "Enter your name.";
  if (!approve && note.trim().length < 3) return "Say what needs correcting.";
  return null;
}
