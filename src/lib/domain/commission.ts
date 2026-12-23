import { formatDateGB, isDateOnly, type DateOnly } from "./dates";

/**
 * The one connected commission workflow: eight stages from the original enquiry to the archive. These are lifecycle stages and are
 * separate from the proposal's fee Stage 0. The database decides every move (commission_advance and its gates); this file explains
 * what it will say so later stages can be shown locked with the reason.
 */
export const STAGES = ["enquiry", "onboarding", "proposal", "appointment", "mobilisation", "delivery", "closeout", "archive"] as const;
export type Stage = (typeof STAGES)[number];
export const STAGE_LABEL: Record<Stage, string> = { enquiry: "Enquiry", onboarding: "Onboarding", proposal: "Proposal", appointment: "Appointment & PO", mobilisation: "Mobilisation", delivery: "Delivery", closeout: "Close-out", archive: "Archive & benchmark" };
export const stageNo = (s: Stage) => STAGES.indexOf(s);
export const isStage = (v: unknown): v is Stage => typeof v === "string" && (STAGES as readonly string[]).includes(v);

export interface ChecklistItem { key: string; text: string; mandatory: boolean }
export interface GuidanceContent { guidance: string; example: string; pitfalls: string[]; checklist: ChecklistItem[] }
export interface Guidance { version: number; content: GuidanceContent }
export type GuidanceSet = Record<Stage, Guidance>;
export interface CommissionEvent { action: string; from: string | null; to: string | null; reason: string; detail: { waived?: string[] }; at: string; by: string | null }
export interface CommissionFacts {
  has_enquiry?: boolean; opp_stage?: string | null; opp_open?: boolean; close_reason?: string | null; registration?: boolean; revision?: string | null; signing_status?: string | null; approved?: boolean;
  signed?: boolean; signed_demo?: boolean; po_state?: string | null; po_number?: string; project?: boolean; project_status?: string | null; team?: number; pack_version?: number | null; acks_missing?: number; debrief?: boolean; commercial_closed?: boolean;
}
export interface CommissionState {
  id: string | null; version: number; stage: Stage; opportunity_id: string | null; project_id: string | null; onboarding_id: string | null; on_hold: boolean; hold_reason: string;
  action: string; action_owner_id: string | null; action_due: DateOnly | null; evidence: string; facts: CommissionFacts; missing: string[]; checks_missing: string[];
  ticked: { stage: Stage; key: string; at: string }[]; events: CommissionEvent[]; can_act: boolean; director: boolean; pipeline: boolean;
}
export function readState(raw: unknown): CommissionState | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (!isStage(r["stage"])) return null;
  const list = <T,>(v: unknown) => (Array.isArray(v) ? (v as T[]) : []);
  const due = r["action_due"];
  return { id: typeof r["id"] === "string" ? r["id"] : null, version: Number(r["version"] ?? 0), stage: r["stage"], opportunity_id: (r["opportunity_id"] as string | null) ?? null, project_id: (r["project_id"] as string | null) ?? null,
    onboarding_id: (r["onboarding_id"] as string | null) ?? null, on_hold: r["on_hold"] === true, hold_reason: String(r["hold_reason"] ?? ""), action: String(r["action"] ?? ""), action_owner_id: (r["action_owner_id"] as string | null) ?? null,
    action_due: typeof due === "string" && isDateOnly(due) ? due : null, evidence: String(r["evidence"] ?? ""), facts: (r["facts"] as CommissionFacts) ?? {}, missing: list<string>(r["missing"]), checks_missing: list<string>(r["checks_missing"]),
    ticked: list<CommissionState["ticked"][number]>(r["ticked"]), events: list<CommissionEvent>(r["events"]), can_act: r["can_act"] === true, director: r["director"] === true, pipeline: r["pipeline"] === true };
}

/** What each gate key means, in plain words. */
export const MISSING_TEXT: Record<string, string> = {
  reference: "The enquiry has no official reference yet.",
  closed: "The enquiry was closed as lost or no bid, so it does not move on.",
  registration: "No approved onboarding form is linked to this enquiry.",
  final_copy: "No final proposal copy has been made.",
  internal_approval: "The latest final copy has not been approved internally.",
  signed: "The client's signed copy of the issued proposal is not on file (a demo signature does not count).",
  purchase_order: "The purchase order has not been recorded as received with its number.",
  project: "The appointment has not been confirmed, so there is no project yet.",
  team: "No one is allocated to the project team.",
  launch_pack: "The launch pack has not been issued.",
  acknowledgements: "Not everyone on the team has acknowledged the launch pack.",
  project_active: "The project is not live yet.",
  debrief: "The Hot Debrief has not been recorded.",
  commercial_close: "The commercial position has not been closed.",
};
/** The few things a director's written exception may stand in for. */
export const WAIVABLE = new Set(["registration", "signed", "purchase_order", "acknowledgements"]);
export const isCheck = (k: string) => k.startsWith("check:");
export function explain(key: string, g?: GuidanceContent): string {
  if (!isCheck(key)) return MISSING_TEXT[key] ?? key;
  const item = g?.checklist.find((c) => c.key === key.slice(6));
  return `Mandatory check not ticked: ${item?.text ?? key.slice(6)}`;
}
/** Turns the database's refusal (a list of keys) into sentences. */
export function explainRefusal(message: string, g?: GuidanceContent): string | null {
  const m = /^COMMISSION_LOCKED:\s*(.*)$/s.exec(message);
  if (!m) return null;
  if (/^stages are completed/.test(m[1]!)) return "Stages are completed in order.";
  return m[1]!.split(",").map((k) => explain(k.trim(), g)).join(" ");
}

export type StageStatus = "done" | "current" | "next" | "locked";
export function stageStatus(s: Pick<CommissionState, "stage">, stage: Stage): StageStatus {
  const d = stageNo(stage) - stageNo(s.stage);
  return d < 0 ? "done" : d === 0 ? "current" : d === 1 ? "next" : "locked";
}
/** What stands between now and the next stage. An exception is offered only when everything a director cannot waive is already met. */
export function nextStep(s: CommissionState, g?: GuidanceContent): { next: Stage | null; blockers: string[]; ready: boolean; exception: boolean } {
  const next = STAGES[stageNo(s.stage) + 1] ?? null;
  if (!next) return { next: null, blockers: [], ready: false, exception: false };
  const hard = s.missing.filter((k) => !WAIVABLE.has(k)), soft = s.missing.filter((k) => WAIVABLE.has(k));
  const blockers = [...(s.on_hold ? [`On hold: ${s.hold_reason}`] : []), ...s.missing.map((k) => explain(k)), ...s.checks_missing.map((k) => explain(k, g))];
  return { next, blockers, ready: !s.on_hold && !s.missing.length && !s.checks_missing.length, exception: !s.on_hold && s.director && !hard.length && soft.length > 0 };
}
/** Why a later stage cannot be opened yet. */
export function lockReason(s: CommissionState, stage: Stage): string | null {
  const st = stageStatus(s, stage);
  if (st === "done" || st === "current") return null;
  if (s.stage === "archive") return null;
  const before = STAGES[stageNo(stage) - 1]!;
  return st === "next" ? `Opens when ${STAGE_LABEL[s.stage]} is complete.` : `Locked until ${STAGE_LABEL[before]} is complete. Stages are completed in order.`;
}
/** The enquiry's own outcome, kept with its reason whatever stage it reached. */
export function outcomeNote(f: CommissionFacts): string | null {
  if (f.opp_stage === "lost") return `Lost${f.close_reason ? `: ${f.close_reason}` : ""}`;
  if (f.opp_stage === "no_bid") return `No bid${f.close_reason ? `: ${f.close_reason}` : ""}`;
  return null;
}
const EVENT_LABEL: Record<string, string> = { opened: "Workflow started", advance: "Moved on", back: "Sent back", exception: "Moved on by director's exception", hold: "Put on hold", resume: "Taken off hold", action: "Action updated", check: "Check ticked", uncheck: "Check unticked", registration: "Onboarding form linked" };
export function eventText(e: CommissionEvent): string {
  const label = EVENT_LABEL[e.action] ?? e.action;
  const move = e.from && e.to && e.from !== e.to && isStage(e.from) && isStage(e.to) ? ` (${STAGE_LABEL[e.from]} → ${STAGE_LABEL[e.to]})` : "";
  const waived = e.detail?.waived?.length ? ` In place of: ${e.detail.waived.map((k) => (isCheck(k) ? `check “${k.slice(6)}”` : (MISSING_TEXT[k] ?? k).replace(/\.$/, ""))).join("; ")}.` : "";
  return `${label}${move}${e.reason ? `: ${e.reason}` : ""}${waived}`;
}
export const actionOverdue = (s: Pick<CommissionState, "action_due" | "stage">, today: DateOnly) => s.stage !== "archive" && s.action_due !== null && s.action_due < today;
export const actionLine = (s: Pick<CommissionState, "action" | "action_due">, owner: string | null) =>
  s.action ? `${s.action}${owner ? ` · ${owner}` : ""}${s.action_due ? ` · due ${formatDateGB(s.action_due)}` : ""}` : "No current action";

/** Programme integrity checklist (the database holds the same keys). */
export const INTEGRITY_ITEMS: { key: string; text: string }[] = [
  { key: "logic_complete", text: "Every activity has a predecessor and successor except the start and finish." },
  { key: "constraints_justified", text: "Date constraints are few and each one is explained." },
  { key: "calendars_checked", text: "Calendars, holidays and working time are correct." },
  { key: "critical_path", text: "There is a continuous critical path to completion." },
  { key: "progress_to_data_date", text: "Progress is entered to the data date with nothing left behind it." },
  { key: "key_dates_match", text: "Contract and key dates match the contract documents." },
  { key: "narrative_agrees", text: "The narrative agrees with the programme." },
  { key: "files_match", text: "The native file and the PDF are the same revision." },
];

export interface Benchmark { estimated_hours: number | null; estimated_fee: number | null; actual_hours: number | null; invoiced_net: number | null; approved_variation_hours: number | null; outcome: string | null; frozen_on: string | null }
export function readBenchmark(raw: unknown): Benchmark | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>, n = (k: string) => (r[k] == null || Number.isNaN(Number(r[k])) ? null : Number(r[k]));
  return { estimated_hours: n("estimated_hours"), estimated_fee: n("estimated_fee"), actual_hours: n("actual_hours"), invoiced_net: n("invoiced_net"), approved_variation_hours: n("approved_variation_hours"), outcome: typeof r["outcome"] === "string" ? r["outcome"] : null, frozen_on: typeof r["frozen_on"] === "string" ? r["frozen_on"] : null };
}
/** Estimated against actual. A figure that was never entered stays "not recorded"; no variance is worked out from a gap. */
export function benchmarkRows(b: Benchmark): { label: string; estimated: number | null; actual: number | null; variance: number | null; pct: number | null; money: boolean }[] {
  const row = (label: string, estimated: number | null, actual: number | null, money: boolean) => {
    const variance = estimated !== null && actual !== null ? Math.round((actual - estimated) * 100) / 100 : null;
    return { label, estimated, actual, variance, pct: variance !== null && estimated ? Math.round((variance / estimated) * 1000) / 10 : null, money };
  };
  return [row("Hours", b.estimated_hours === null ? null : b.estimated_hours + (b.approved_variation_hours ?? 0), b.actual_hours, false), row("Fee excluding VAT", b.estimated_fee, b.invoiced_net, true)];
}
