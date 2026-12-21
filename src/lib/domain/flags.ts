import { addDays, formatDateGB, isDateOnly, type DateOnly } from "./dates";
import type { MyManager } from "./notifications";

/**
 * Flags to a line manager: a short dated message from a person to their current line manager, delivered in the app
 * only. Separate from private diary notes, which nobody else can read. The database decides who the recipient is,
 * who may read a flag and who may resolve it (migration 0092); these rules only shape the screen.
 */
export const FLAG_MAX = 500;
export const FLAG_BACK_DAYS = 31;
export const FLAG_AHEAD_DAYS = 366;

export interface MyFlag {
  id: string; flagDate: DateOnly; message: string; status: "open" | "resolved"; raisedAt: string; resolvedAt: string | null;
  resolvedByMe: boolean; resolutionNote: string; recipient: string; recipientCurrent: boolean; version: number;
}
export interface InboxFlag {
  id: string; from: string; flagDate: DateOnly; message: string; status: "open" | "resolved"; raisedAt: string; resolvedAt: string | null;
  resolvedByMe: boolean; resolutionNote: string; version: number;
}

const str = (v: unknown) => (typeof v === "string" ? v : "");
function base(o: Record<string, unknown>) {
  const id = str(o["id"]), flagDate = str(o["flag_date"]), message = str(o["message"]), status = o["status"];
  if (!id || !isDateOnly(flagDate) || !message || (status !== "open" && status !== "resolved")) return null;
  return {
    id, flagDate, message, status, raisedAt: str(o["raised_at"]), resolvedAt: str(o["resolved_at"]) || null,
    resolvedByMe: o["resolved_by_me"] === true, resolutionNote: str(o["resolution_note"]), version: typeof o["version"] === "number" ? o["version"] : 0,
  } as const;
}
const rows = (json: unknown): Record<string, unknown>[] => (Array.isArray(json) ? json.filter((r): r is Record<string, unknown> => !!r && typeof r === "object" && !Array.isArray(r)) : []);

/** Anything malformed is dropped rather than shown half-filled. */
export function parseMyFlags(json: unknown): MyFlag[] {
  return rows(json).flatMap((o) => { const b = base(o); return b && str(o["recipient"]) ? [{ ...b, recipient: str(o["recipient"]), recipientCurrent: o["recipient_current"] === true }] : []; });
}
export function parseFlagInbox(json: unknown): InboxFlag[] {
  return rows(json).flatMap((o) => { const b = base(o); return b && str(o["from"]) ? [{ ...b, from: str(o["from"]) }] : []; });
}

/** Why a flag can't be sent as typed, or null. The database applies the same limits. */
export function flagProblem(message: string, date: string, today: DateOnly): string | null {
  const m = message.trim();
  if (!m) return "Write a short message.";
  if (m.length > FLAG_MAX) return `Keep the message to ${FLAG_MAX} characters.`;
  if (!isDateOnly(date)) return "Choose the date it is about.";
  if (date < addDays(today, -FLAG_BACK_DAYS) || date > addDays(today, FLAG_AHEAD_DAYS)) return "Choose a date within the last month or the next year.";
  return null;
}

/** Who a new flag would go to. Nobody is guessed: without an active line manager there is no recipient. */
export type Recipient = { ok: true; name: string } | { ok: false; reason: string };
export function flagRecipient(m: MyManager | null): Recipient {
  if (!m) return { ok: false, reason: "No line manager is assigned to you, so there is nobody to send a flag to. Ask an Owner/Admin to assign one in People." };
  if (!m.active) return { ok: false, reason: `Your line manager is ${m.name}, who is currently inactive, so a flag can't be sent. Ask an Owner/Admin to assign an active line manager.` };
  return { ok: true, name: m.name };
}

export const openFlags = <T extends { status: string }>(list: readonly T[]) => list.filter((f) => f.status === "open").length;

/** One plain line under a flag the person raised. */
export function myFlagLine(f: MyFlag): string {
  if (f.status === "resolved") return `Resolved by ${f.resolvedByMe ? "you" : f.recipient}${f.resolutionNote ? `: ${f.resolutionNote}` : ""}`;
  return f.recipientCurrent ? `Sent to ${f.recipient}, your line manager` : `${f.recipient} is no longer your line manager and can no longer see this. Flag it again if it still needs attention.`;
}
export const flagAbout = (d: DateOnly) => `About ${formatDateGB(d)}`;
