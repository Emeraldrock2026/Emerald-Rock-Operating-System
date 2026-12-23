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
/** "Stage 3 of 8 · Proposal": the same wording on the register, the enquiry, the proposal and the project. */
export const stagePosition = (s: Stage) => `Stage ${stageNo(s) + 1} of ${STAGES.length} · ${STAGE_LABEL[s]}`;
export const stageShort = (s: Stage) => `${stageNo(s) + 1}/${STAGES.length} ${STAGE_LABEL[s]}`;
/** The action each stage starts with (the database holds the same wording in commission_default_action). */
export const DEFAULT_ACTION: Record<Stage, string> = {
  enquiry: "Qualify the enquiry and confirm its official reference", onboarding: "Send the client onboarding form and approve it when it is returned",
  proposal: "Prepare the proposal, make the final copy and approve it internally", appointment: "Obtain the signed copy and the purchase order, then confirm the appointment",
  mobilisation: "Allocate the team, issue the launch pack and make the project live", delivery: "Deliver the agreed scope and keep programmes and variations up to date",
  closeout: "Hand over, hold the Hot Debrief and close the commercial position", archive: "",
};
/** What to show as the current action: the recorded one, else the stage's own default. An archived commission has none. */
export const currentAction = (s: { stage: Stage; action: string }) => (s.stage === "archive" ? "Archived: no further action" : s.action.trim() || DEFAULT_ACTION[s.stage]);

/** One workflow as the register and people's own action lists see it. People who are not directors get no enquiry id and nothing from before the project. */
export interface OverviewRow { opportunity_id: string | null; project_id: string | null; stage: Stage; on_hold: boolean; action: string; owner_id: string | null; due: DateOnly | null }
export function readOverview(raw: unknown): OverviewRow[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((x) => { const r = (x ?? {}) as Record<string, unknown>, id = (k: string) => (typeof r[k] === "string" ? (r[k] as string) : null), due = r["due"];
    return isStage(r["stage"]) && (id("opportunity_id") || id("project_id")) ? [{ opportunity_id: id("opportunity_id"), project_id: id("project_id"), stage: r["stage"], on_hold: r["on_hold"] === true, action: typeof r["action"] === "string" ? r["action"] : "",
      owner_id: id("owner_id"), due: typeof due === "string" && isDateOnly(due) ? due : null }] : []; });
}
/** A person's own workflow actions, soonest first. Archived commissions and ones on hold are left out. */
export function myWorkflowActions(rows: readonly OverviewRow[], employeeId: string): OverviewRow[] {
  return rows.filter((r) => r.owner_id === employeeId && r.stage !== "archive" && !r.on_hold).sort((a, b) => (a.due ?? "9999-12-31").localeCompare(b.due ?? "9999-12-31"));
}

/**
 * Why the agreement text in a draft stops a final copy, before anything is made or stored. Null when there is no agreement in the draft or nothing is wrong.
 * The database refuses the same two cases (PROPOSAL_TERMS_REVIEW, PROPOSAL_TERMS_SUPERSEDED).
 */
export type AgreementBlock = { kind: "unconfirmed" | "superseded" | "changed" | "missing"; text: string };
export function agreementBlock(draft: { version: number; clauses: unknown } | undefined | null, newest: { version: number; clauses: unknown; reviewed_at: string | null } | null): AgreementBlock | null {
  if (!draft) return null;
  if (!newest) return { kind: "missing", text: "This draft includes an agreement text that this business no longer holds. Untick the agreement in the schedule, or ask a director to restore it in Commission settings." };
  if (draft.version !== newest.version) return { kind: "superseded", text: `This draft holds version ${draft.version} of the agreement text and version ${newest.version} has since been saved. In the schedule, untick the agreement and tick it again to take the newer version, then save.` };
  const clausesKey = (v: unknown) => JSON.stringify(Array.isArray(v) ? v.map((c) => { const r = (c ?? {}) as Record<string, unknown>; return [r["ref"], r["text"], r["level"]]; }) : v);
  if (clausesKey(draft.clauses) !== clausesKey(newest.clauses)) return { kind: "changed", text: "The agreement text in this draft is not the stored version. In the schedule, untick the agreement and tick it again, then save." };
  if (!newest.reviewed_at) return { kind: "unconfirmed", text: `A director has not confirmed the clause numbering of agreement version ${newest.version}. No final copy can be made until that is done in Settings > Commission settings. A draft preview is still available.` };
  return null;
}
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
  proposal_stage: "The proposal opens when the commission reaches the Proposal stage.",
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
/** The next letter for a programme revision: A to B, Z to AA, 3 to 4. Anything else is left for the person to type. */
export function nextRevision(rev: string): string {
  const r = rev.trim();
  if (/^\d{1,4}$/.test(r)) return String(Number(r) + 1);
  if (!/^[A-Za-z]{1,3}$/.test(r)) return "";
  const up = r.toUpperCase().split(""); let i = up.length - 1;
  while (i >= 0) { if (up[i] === "Z") { up[i] = "A"; i -= 1; } else { up[i] = String.fromCharCode(up[i]!.charCodeAt(0) + 1); return up.join(""); } }
  return `A${up.join("")}`;
}
/** A new programme revision started from an earlier one: identity, contract and contractual dates carried, its own dates, status, files and evidence left empty. */
export const REVISION_CARRIED = ["programme_id", "kind", "contract_type", "reporting_period", "original_completion", "contract_completion", "buffer_days"] as const;
export function newRevisionFields(fields: Record<string, unknown>, previousReference: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of REVISION_CARRIED) { const v = fields[k]; if (typeof v === "string" && v.trim()) out[k] = v; }
  out["revision"] = nextRevision(typeof fields["revision"] === "string" ? fields["revision"] : "");
  out["previous_ref"] = previousReference;
  return out;
}

const EVENT_LABEL: Record<string, string> = { opened: "Workflow started", advance: "Moved on", back: "Sent back", exception: "Moved on by director's exception", hold: "Put on hold", resume: "Taken off hold", action: "Action updated", check: "Check ticked", uncheck: "Check unticked", registration: "Onboarding form linked" };
export function eventText(e: CommissionEvent): string {
  const label = EVENT_LABEL[e.action] ?? e.action;
  const move = e.from && e.to && e.from !== e.to && isStage(e.from) && isStage(e.to) ? ` (${STAGE_LABEL[e.from]} → ${STAGE_LABEL[e.to]})` : "";
  const waived = e.detail?.waived?.length ? ` In place of: ${e.detail.waived.map((k) => (isCheck(k) ? `check “${k.slice(6)}”` : (MISSING_TEXT[k] ?? k).replace(/\.$/, ""))).join("; ")}.` : "";
  const replaced = (e.detail as { replaced_action?: string } | undefined)?.replaced_action;
  return `${label}${move}${e.reason ? `: ${e.reason}` : ""}${waived}${replaced ? ` Replaced the earlier action “${replaced}”.` : ""}`;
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

/** One archived commission in the cross-project benchmark, as frozen when it was archived. */
export interface BenchmarkEntry { project_id: string; reference: string; name: string; client: string; sector: string; service: string; archived_at: string; benchmark: Benchmark }
export function readBenchmarkList(raw: unknown): BenchmarkEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((x) => { const r = (x ?? {}) as Record<string, unknown>, b = readBenchmark(r["benchmark"]), t = (k: string) => (typeof r[k] === "string" ? (r[k] as string) : "");
    return b && t("project_id") ? [{ project_id: t("project_id"), reference: t("reference"), name: t("name"), client: t("client"), sector: t("sector"), service: t("service"), archived_at: t("archived_at"), benchmark: b }] : []; });
}
export interface BenchmarkFilter { sector?: string; service?: string; q?: string }
export function filterBenchmarks(rows: readonly BenchmarkEntry[], f: BenchmarkFilter): BenchmarkEntry[] {
  const q = (f.q ?? "").trim().toLowerCase();
  return rows.filter((r) => (!f.sector || r.sector === f.sector) && (!f.service || r.service === f.service) && (!q || `${r.reference} ${r.name} ${r.client}`.toLowerCase().includes(q)));
}
/** Totals over the commissions in view. A commission with a figure missing is left out of that total and counted, never treated as zero. */
export function benchmarkTotals(rows: readonly BenchmarkEntry[]): { hours: { estimated: number; actual: number; counted: number }; fee: { estimated: number; actual: number; counted: number }; of: number } {
  const hours = { estimated: 0, actual: 0, counted: 0 }, fee = { estimated: 0, actual: 0, counted: 0 };
  for (const r of rows) { const [h, f] = benchmarkRows(r.benchmark);
    if (h && h.estimated !== null && h.actual !== null) { hours.estimated += h.estimated; hours.actual += h.actual; hours.counted += 1; }
    if (f && f.estimated !== null && f.actual !== null) { fee.estimated += f.estimated; fee.actual += f.actual; fee.counted += 1; } }
  const r2 = (n: number) => Math.round(n * 100) / 100;
  return { hours: { ...hours, estimated: r2(hours.estimated), actual: r2(hours.actual) }, fee: { ...fee, estimated: r2(fee.estimated), actual: r2(fee.actual) }, of: rows.length };
}

/** Delivery changes (PW10): each variation with its reason, and approved hours and fee against the hours actually worked. */
export interface DeliveryChange { id: string; reference: string; title: string; reason: string; requested_by: string; requested_on: string | null; status: string; price: number | null; hours: number | null; approved_price: number | null; approved_hours: number | null; decided_on: string | null; decision_note: string; programme_days: number | null }
export interface Delivery { original_hours: number | null; original_fee: number | null; actual_hours: number; changes: DeliveryChange[] }
export function readDelivery(raw: unknown): Delivery | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>, n = (o: Record<string, unknown>, k: string) => (o[k] == null || Number.isNaN(Number(o[k])) ? null : Number(o[k])), t = (o: Record<string, unknown>, k: string) => (typeof o[k] === "string" ? (o[k] as string) : "");
  const changes = (Array.isArray(r["changes"]) ? r["changes"] : []).map((x): DeliveryChange => { const o = (x ?? {}) as Record<string, unknown>;
    return { id: t(o, "id"), reference: t(o, "reference"), title: t(o, "title"), reason: t(o, "reason"), requested_by: t(o, "requested_by"), requested_on: t(o, "requested_on") || null, status: t(o, "status"), price: n(o, "price"), hours: n(o, "hours"),
      approved_price: n(o, "approved_price"), approved_hours: n(o, "approved_hours"), decided_on: t(o, "decided_on") || null, decision_note: t(o, "decision_note"), programme_days: n(o, "programme_days") }; });
  return { original_hours: n(r, "original_hours"), original_fee: n(r, "original_fee"), actual_hours: n(r, "actual_hours") ?? 0, changes };
}
/**
 * Where delivery stands: the agreed hours and fee, what approved variations added, and hours worked against the approved total.
 * Only approved variations change the budget. An original figure that was never entered stays unknown, so no remaining figure is worked out from it.
 */
export function deliveryPosition(d: Delivery): { approvedHours: number; approvedFee: number; budgetHours: number | null; budgetFee: number | null; remainingHours: number | null; usedPct: number | null; over: boolean; pending: number } {
  const ok = d.changes.filter((c) => c.status === "approved"), r2 = (n: number) => Math.round(n * 100) / 100;
  const approvedHours = r2(ok.reduce((a, c) => a + (c.approved_hours ?? 0), 0)), approvedFee = r2(ok.reduce((a, c) => a + (c.approved_price ?? 0), 0));
  const budgetHours = d.original_hours === null ? null : r2(d.original_hours + approvedHours), budgetFee = d.original_fee === null ? null : r2(d.original_fee + approvedFee);
  const remainingHours = budgetHours === null ? null : r2(budgetHours - d.actual_hours);
  return { approvedHours, approvedFee, budgetHours, budgetFee, remainingHours, usedPct: budgetHours ? Math.round((d.actual_hours / budgetHours) * 1000) / 10 : null, over: remainingHours !== null && remainingHours < 0,
    pending: d.changes.filter((c) => !["approved", "rejected", "withdrawn", "cancelled", "declined"].includes(c.status)).length };
}
