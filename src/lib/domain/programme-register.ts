import { isDateOnly, type DateOnly } from "./dates";

/**
 * Programme register figures (PW08): signed movement of planned completion against the previous comparable revision, the first accepted
 * programme (baseline), the latest accepted programme and the current contractual date, with float, trend and a health flag.
 * Everything comes from dates people typed into the register; the app does not read programme files or analyse logic.
 * Working, submitted and accepted programmes, and target, impact and compensation event programmes, are separate series that never replace each other.
 */
export const PROGRAMME_KINDS = ["working", "submission", "accepted", "target", "impact", "compensation_event"] as const;
export type ProgrammeKind = (typeof PROGRAMME_KINDS)[number];
export const KIND_LABEL: Record<ProgrammeKind, string> = { working: "Working", submission: "Submitted", accepted: "Accepted", target: "Target", impact: "Impact", compensation_event: "Compensation event" };
export interface ProgrammeRow {
  id: string; reference: string; title: string; status: string; created_at: string; kind: ProgrammeKind | null; programme_id: string; revision: string;
  data_date: DateOnly | null; planned_completion: DateOnly | null; contract_completion: DateOnly | null; original_completion: DateOnly | null; float_days: number | null; buffer_days: number | null;
}
const date = (v: unknown): DateOnly | null => (typeof v === "string" && isDateOnly(v) ? v : null);
const whole = (v: unknown): number | null => (typeof v === "string" && /^-?\d{1,5}$/.test(v.trim()) ? Number(v) : typeof v === "number" && Number.isInteger(v) ? v : null);
export function toProgrammeRow(r: { id: string; reference: string; title: string; status: string; created_at: string; fields: Record<string, unknown> }): ProgrammeRow {
  const f = r.fields, k = f["kind"];
  return { id: r.id, reference: r.reference, title: r.title, status: r.status, created_at: r.created_at, kind: (PROGRAMME_KINDS as readonly unknown[]).includes(k) ? (k as ProgrammeKind) : null,
    programme_id: typeof f["programme_id"] === "string" ? f["programme_id"].trim() : "", revision: typeof f["revision"] === "string" ? f["revision"] : "", data_date: date(f["data_date"]), planned_completion: date(f["planned_completion"]),
    contract_completion: date(f["contract_completion"]), original_completion: date(f["original_completion"]), float_days: whole(f["float_days"]), buffer_days: whole(f["buffer_days"]) };
}
/** Calendar days from a to b; positive when b is later. */
export const dayDiff = (a: DateOnly, b: DateOnly) => Math.round((Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10)) - Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10))) / 86_400_000);
const order = (a: ProgrammeRow, b: ProgrammeRow) => (a.data_date ?? "").localeCompare(b.data_date ?? "") || a.created_at.localeCompare(b.created_at);

export interface Movement { previous: number | null; previousRef: string | null; baseline: number | null; accepted: number | null; contract: number | null }
/** Days later (+) or earlier (-) than each comparison. Null where there is nothing to compare with, never zero. */
export function movements(rows: readonly ProgrammeRow[]): Map<string, Movement> {
  const out = new Map<string, Movement>();
  const sorted = [...rows].sort(order);
  for (const r of sorted) {
    const same = sorted.filter((x) => x.programme_id === r.programme_id && order(x, r) < 0 && x.id !== r.id);
    const prev = same.filter((x) => x.kind === r.kind && x.planned_completion).at(-1) ?? null;
    const acceptedAll = sorted.filter((x) => x.programme_id === r.programme_id && x.kind === "accepted" && x.planned_completion && x.id !== r.id);
    const base = acceptedAll[0] ?? null, acc = acceptedAll.filter((x) => order(x, r) < 0).at(-1) ?? null;
    const diff = (to: DateOnly | null | undefined) => (r.planned_completion && to ? dayDiff(to, r.planned_completion) : null);
    out.set(r.id, { previous: diff(prev?.planned_completion), previousRef: prev?.reference ?? null, baseline: base && order(base, r) < 0 ? diff(base.planned_completion) : null, accepted: diff(acc?.planned_completion), contract: diff(r.contract_completion) });
  }
  return out;
}
export const signedDays = (n: number | null) => (n === null ? "Nothing to compare" : n === 0 ? "No movement" : `${n > 0 ? "+" : "−"}${Math.abs(n)} day${Math.abs(n) === 1 ? "" : "s"} ${n > 0 ? "later" : "earlier"}`);

export type Trend = "slipping" | "recovering" | "steady";
/** Direction over the last revisions of one series, from at least two comparable movements. */
export function trend(rows: readonly ProgrammeRow[], programmeId: string, kind: ProgrammeKind): Trend | null {
  const mv = movements(rows);
  const series = [...rows].filter((r) => r.programme_id === programmeId && r.kind === kind).sort(order).map((r) => mv.get(r.id)?.previous ?? null).filter((n): n is number => n !== null).slice(-3);
  if (series.length < 2) return null;
  const total = series.reduce((a, b) => a + b, 0);
  return total > 0 ? "slipping" : total < 0 ? "recovering" : "steady";
}
export type Health = { tone: "green" | "amber" | "red"; reason: string };
/** A flag from the entered dates only: late against the contract or negative float is red; float inside the buffer or slipping is amber. Null when the dates needed are missing. */
export function programmeHealth(r: ProgrammeRow, m: Movement | undefined): Health | null {
  if (m?.contract !== null && m?.contract !== undefined && m.contract > 0) return { tone: "red", reason: `Planned completion is ${m.contract} day${m.contract === 1 ? "" : "s"} after the contractual date.` };
  if (r.float_days !== null && r.float_days < 0) return { tone: "red", reason: `Terminal float is ${r.float_days} days.` };
  if (r.float_days !== null && r.buffer_days !== null && r.float_days < r.buffer_days) return { tone: "amber", reason: `Terminal float (${r.float_days} days) is inside the ${r.buffer_days}-day buffer.` };
  if (m?.previous !== null && m?.previous !== undefined && m.previous > 0) return { tone: "amber", reason: `Completion moved ${m.previous} day${m.previous === 1 ? "" : "s"} later than the previous revision.` };
  if ((m?.contract ?? null) !== null || r.float_days !== null) return { tone: "green", reason: "On or ahead of the contractual date with float in hand." };
  return null;
}
