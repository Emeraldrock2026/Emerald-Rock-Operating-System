import { sumMoney, toPence } from "./invoice-money";

/**
 * Fee management and variation control. Opt-in per project: a project with no fee agreement keeps the old behaviour.
 * The database (migration 0083) decides and stores; these functions shape the screens. Rules mirrored here:
 * the original agreement is kept; only an approved variation moves the fee and hours, once; pending requests are
 * exposure, never fee; fixed, milestone and capped fees are a ceiling on what may be drafted for invoice, hourly and
 * day-rate fees are only warned about. Anything not recorded is "not set", never zero.
 */
export type FeeBasis = "fixed" | "hourly" | "day" | "retainer" | "milestone" | "capped";
export const FEE_BASES: readonly { id: FeeBasis; label: string; hint: string }[] = [
  { id: "fixed", label: "Fixed fee", hint: "One agreed sum, invoiced in agreed instalments, not as time. Invoice drafts can't exceed it." },
  { id: "hourly", label: "Hourly rate", hint: "Approved hours at the agreed hourly rate, or each person's charge rate if none is agreed. Going over the fee is warned, not blocked." },
  { id: "day", label: "Day rate", hint: "Approved hours at the agreed day rate, pro rata to the hours you say make a day. Going over the fee is warned, not blocked." },
  { id: "retainer", label: "Monthly retainer", hint: "The same agreed amount each month, one charge per month, not invoiced as time." },
  { id: "milestone", label: "Milestone payments", hint: "Agreed sums due when named milestones are reached, not invoiced as time. Invoice drafts can't exceed the fee." },
  { id: "capped", label: "Capped fee", hint: "Time charged up to an agreed ceiling. Invoice drafts can't exceed it." },
];
export const basisLabel = (b: string): string => FEE_BASES.find((x) => x.id === b)?.label ?? b;
/** Bases where the agreed fee is a hard ceiling on invoice drafts. */
export const isCeiling = (b: FeeBasis): boolean => b === "fixed" || b === "milestone" || b === "capped";
export const needsFee = isCeiling;

export interface FeeAgreement {
  basis: FeeBasis; original_fee: number | null; original_hours: number | null; hours_per_day: number | null; unit_rate: number | null;
  monthly_amount: number | null; appointment_id: string | null; agreement_reference: string; agreed_on: string | null; note: string; version: number;
}
export interface FeePosition {
  project_id: string; reference: string; name: string; status: string; client_name: string | null;
  agreement: FeeAgreement | null; agreed_fee: number | null; budget_hours: number | null;
  approved: { count: number; fee: number; hours: number };
  pending: { count: number; fee: number; hours: number; unpriced: number; submitted: number };
  /** Finance figures: null for anyone who is not an Owner/Admin with Commercial on. */
  billing: { time: number; charges: number; expenses: number; invoiced: number } | null;
  work: { time_enabled: boolean; approved_hours: number | null; chargeable_value: number | null; unrated_hours: number | null } | null;
}

export type FeeWarning = { level: "block" | "warn" | "info"; text: string };
export interface FeeSummary {
  originalFee: number | null; approvedFee: number; revisedFee: number | null;
  originalHours: number | null; approvedHours: number; revisedHours: number | null;
  pendingFee: number; pendingHours: number; pendingCount: number; pendingUnpriced: number;
  /** Time and agreed charges on live invoice drafts, ex VAT; expenses are recharges and not fee. Null when not shown to this person. */
  drafted: number | null; invoiced: number | null; remainingFee: number | null;
  hoursUsed: number | null; remainingHours: number | null;
  ceiling: boolean; capStatus: "none" | "within" | "near" | "reached" | "unknown";
  warnings: FeeWarning[];
}

const gbp = (n: number) => `£${Math.abs(n).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const hrs = (n: number) => `${n.toLocaleString("en-GB", { maximumFractionDigits: 2 })} h`;
const minus = (a: number, b: number) => (toPence(a) - toPence(b)) / 100;

export function feeSummary(p: FeePosition): FeeSummary | null {
  const a = p.agreement;
  if (!a) return null;
  const revisedFee = p.agreed_fee, revisedHours = p.budget_hours;
  const drafted = p.billing ? sumMoney([p.billing.time, p.billing.charges]) : null;
  const remainingFee = revisedFee != null && drafted != null ? minus(revisedFee, drafted) : null;
  const hoursUsed = p.work?.time_enabled ? p.work.approved_hours : null;
  const remainingHours = revisedHours != null && hoursUsed != null ? Math.round((revisedHours - hoursUsed) * 100) / 100 : null;
  const ceiling = isCeiling(a.basis);
  const warnings: FeeWarning[] = [];
  let capStatus: FeeSummary["capStatus"] = "none";
  if (revisedFee != null && drafted != null) {
    capStatus = remainingFee! <= 0 ? "reached" : toPence(drafted) >= toPence(revisedFee) * 0.9 ? "near" : "within";
    if (ceiling && capStatus === "reached") warnings.push({ level: "block", text: `Invoice drafts have reached the agreed fee of ${gbp(revisedFee)}. Nothing more can be drafted until a variation is approved.` });
    else if (ceiling && capStatus === "near") warnings.push({ level: "warn", text: `${gbp(remainingFee!)} of the agreed fee is left to invoice.` });
    else if (!ceiling && remainingFee! < 0) warnings.push({ level: "warn", text: `Invoice drafts are ${gbp(remainingFee!)} above the agreed fee. This fee basis is warned about, not blocked.` });
  } else if (ceiling && revisedFee != null) capStatus = "unknown";
  if (remainingHours != null && remainingHours < 0) {
    warnings.push({ level: "warn", text: `${hrs(-remainingHours)} of approved time is beyond the authorised ${hrs(revisedHours!)}.${p.pending.count ? " There are requests not yet approved: this work is not authorised until they are." : " Record a variation if the client has asked for more."}` });
  }
  if (ceiling && revisedFee != null && p.work?.chargeable_value != null && toPence(p.work.chargeable_value) > toPence(revisedFee))
    warnings.push({ level: "warn", text: `Approved chargeable time is worth ${gbp(p.work.chargeable_value)}, more than the agreed fee of ${gbp(revisedFee)}. The difference can't be invoiced without an approved variation.` });
  if (p.pending.count) warnings.push({ level: "info", text: `${p.pending.count} ${p.pending.count === 1 ? "request is" : "requests are"} not yet approved${p.pending.unpriced ? ` (${p.pending.unpriced} without a price)` : ""}. Pending requests are not part of the fee.` });
  return {
    originalFee: a.original_fee, approvedFee: p.approved.fee, revisedFee, originalHours: a.original_hours, approvedHours: p.approved.hours, revisedHours,
    pendingFee: p.pending.fee, pendingHours: p.pending.hours, pendingCount: p.pending.count, pendingUnpriced: p.pending.unpriced,
    drafted, invoiced: p.billing ? p.billing.invoiced : null, remainingFee, hoursUsed, remainingHours, ceiling, capStatus, warnings,
  };
}
export const CAP_LABEL: Record<FeeSummary["capStatus"], string> = { none: "No ceiling", within: "Within the fee", near: "Close to the fee", reached: "Fee reached", unknown: "Ceiling applies" };

/** Budget hours expressed as days, for a day-rate agreement with a stated day length. */
export const hoursAsDays = (hours: number | null, hoursPerDay: number | null): number | null =>
  hours == null || !hoursPerDay ? null : Math.round((hours / hoursPerDay) * 100) / 100;

/* ---------- forms ---------- */
const money = (raw: string, signed = false): number | null | "bad" => {
  const s = raw.replace(/[£,\s]/g, "").replace("−", "-");
  if (s === "") return null;
  if (!(signed ? /^-?\d{1,9}(\.\d{1,2})?$/ : /^\d{1,9}(\.\d{1,2})?$/).test(s)) return "bad";
  return Number(s);
};
export interface AgreementForm { basis: FeeBasis | ""; fee: string; hours: string; hoursPerDay: string; unitRate: string; monthly: string; appointmentId: string; reference: string; agreedOn: string; note: string }
export const agreementForm = (a: FeeAgreement | null, current: { fee: number | null; hours: number | null }): AgreementForm => ({
  basis: a?.basis ?? "", fee: String(a ? a.original_fee ?? "" : current.fee ?? ""), hours: String(a ? a.original_hours ?? "" : current.hours ?? ""),
  hoursPerDay: String(a?.hours_per_day ?? ""), unitRate: String(a?.unit_rate ?? ""), monthly: String(a?.monthly_amount ?? ""),
  appointmentId: a?.appointment_id ?? "", reference: a?.agreement_reference ?? "", agreedOn: a?.agreed_on ?? "", note: a?.note ?? "",
});
export type FormErrors<T> = Partial<Record<keyof T, string>>;
export function checkAgreement(f: AgreementForm): { errors: FormErrors<AgreementForm>; data: Record<string, string | number | null> | null } {
  const e: FormErrors<AgreementForm> = {};
  const fee = money(f.fee), hours = money(f.hours), hpd = money(f.hoursPerDay), rate = money(f.unitRate), monthly = money(f.monthly);
  if (!f.basis) e.basis = "Choose how the fee is charged.";
  if (fee === "bad") e.fee = "Enter an amount with up to 2 decimal places.";
  else if (fee === null && f.basis && needsFee(f.basis)) e.fee = "This fee basis needs the agreed fee.";
  if (hours === "bad") e.hours = "Enter hours with up to 2 decimal places.";
  if (f.basis === "day" && (hpd === "bad" || hpd === null || hpd <= 0 || hpd > 24)) e.hoursPerDay = "Say how many hours make a day (for example 8).";
  if (rate === "bad") e.unitRate = "Enter an amount with up to 2 decimal places.";
  if (f.basis === "retainer" && (monthly === "bad" || monthly === null || monthly <= 0)) e.monthly = "Enter the agreed monthly amount.";
  if (f.reference.length > 120) e.reference = "Keep this to 120 characters.";
  if (f.note.length > 1000) e.note = "Keep this to 1,000 characters.";
  if (Object.keys(e).length) return { errors: e, data: null };
  const b = f.basis as FeeBasis;
  return { errors: e, data: {
    basis: b, original_fee: fee as number | null, original_hours: hours as number | null, hours_per_day: b === "day" ? (hpd as number) : null,
    unit_rate: b === "hourly" || b === "day" ? (rate as number | null) : null, monthly_amount: b === "retainer" ? (monthly as number) : null,
    appointment_id: f.appointmentId || null, agreement_reference: f.reference.trim(), agreed_on: f.agreedOn || null, note: f.note.trim(),
  } };
}

export type VariationStatus = "draft" | "submitted" | "approved" | "rejected" | "withdrawn";
export interface Variation {
  id: string; reference: string; title: string; request_details: string; requested_by: string; requested_on: string | null; change_record_id: string | null;
  price: number | null; extra_hours: number | null; programme_impact: string; programme_days: number | null; valid_until: string | null; status: VariationStatus;
  submitted_on: string | null; submitted_to: string; decided_on: string | null; authoriser: string; evidence_reference: string; decision_note: string;
  approved_price: number | null; approved_hours: number | null; version: number; created_at: string;
}
export const VARIATION_STATUS: Record<VariationStatus, string> = { draft: "Being prepared", submitted: "Sent, awaiting decision", approved: "Approved", rejected: "Rejected", withdrawn: "Withdrawn" };
export type VariationAction = "edit" | "submit" | "reopen" | "approve" | "reject" | "withdraw";
export const variationActions = (s: VariationStatus): VariationAction[] =>
  s === "draft" ? ["edit", "submit", "withdraw"] : s === "submitted" ? ["approve", "reject", "reopen", "withdraw"] : [];
export const hasQuote = (v: Pick<Variation, "price" | "extra_hours">): boolean => v.price != null || v.extra_hours != null;

export interface VariationForm { title: string; details: string; requestedBy: string; requestedOn: string; changeId: string; price: string; hours: string; impact: string; days: string; validUntil: string }
export const variationForm = (v: Variation | null): VariationForm => ({
  title: v?.title ?? "", details: v?.request_details ?? "", requestedBy: v?.requested_by ?? "", requestedOn: v?.requested_on ?? "", changeId: v?.change_record_id ?? "",
  price: v?.price == null ? "" : String(v.price), hours: v?.extra_hours == null ? "" : String(v.extra_hours), impact: v?.programme_impact ?? "", days: v?.programme_days == null ? "" : String(v.programme_days), validUntil: v?.valid_until ?? "",
});
export function checkVariation(f: VariationForm): { errors: FormErrors<VariationForm>; data: Record<string, string | number | null> | null } {
  const e: FormErrors<VariationForm> = {};
  const price = money(f.price, true), hours = money(f.hours, true);
  if (f.title.trim().length < 3 || f.title.trim().length > 200) e.title = "Give the request a short title.";
  if (f.details.length > 4000) e.details = "Keep this to 4,000 characters.";
  if (price === "bad") e.price = "Enter an amount with up to 2 decimal places. Use a minus sign for a reduction.";
  if (hours === "bad") e.hours = "Enter hours with up to 2 decimal places. Use a minus sign for a reduction.";
  if (f.days !== "" && !/^-?\d{1,4}$/.test(f.days)) e.days = "Enter whole days.";
  if (f.impact.length > 1000) e.impact = "Keep this to 1,000 characters.";
  if (Object.keys(e).length) return { errors: e, data: null };
  return { errors: e, data: {
    title: f.title.trim(), request_details: f.details.trim(), requested_by: f.requestedBy.trim(), requested_on: f.requestedOn || null, change_record_id: f.changeId || null,
    price: price as number | null, extra_hours: hours as number | null, programme_impact: f.impact.trim(), programme_days: f.days === "" ? null : Number(f.days), valid_until: f.validUntil || null,
  } };
}

export interface DecisionForm { on: string; who: string; evidence: string; note: string }
/** What each step must record. Approval needs who authorised it, when, and the reference of their instruction. */
export function checkDecision(action: Exclude<VariationAction, "edit">, f: DecisionForm, today: string, sentOn: string | null): FormErrors<DecisionForm> {
  const e: FormErrors<DecisionForm> = {};
  const dated = action === "submit" || action === "approve" || action === "reject";
  if (dated && (!f.on || f.on > today)) e.on = "Enter the date. It can't be in the future.";
  else if (action === "approve" && sentOn && f.on < sentOn) e.on = "The approval can't be dated before the quotation was sent.";
  if (action === "submit" && f.who.trim().length < 2) e.who = "Say who it was sent to.";
  if (action === "approve" && f.who.trim().length < 2) e.who = "Say who authorised it.";
  if (action === "approve" && f.evidence.trim().length < 2) e.evidence = "Give the reference of their instruction: an email, letter, order or PO.";
  if ((action === "reject" || action === "withdraw" || action === "reopen") && f.note.trim().length < 3) e.note = "Say why.";
  return e;
}

/* ---------- agreed charges ---------- */
export type ChargeKind = "instalment" | "retainer" | "milestone";
export interface FeeCharge {
  id: string; kind: ChargeKind; label: string; amount: number; period_month: string | null; due_on: string | null; achieved_on: string | null;
  variation_id: string | null; status: "planned" | "cancelled"; cancel_reason: string; version: number;
  /** Reference of the live invoice draft this charge is on, if any. Only known to Finance. */
  draft: { id: string; reference: string; status: string } | null;
}
export const CHARGE_KIND: Record<ChargeKind, string> = { instalment: "Fixed instalment", retainer: "Monthly retainer", milestone: "Milestone payment" };
/** The kind of charge a fee basis is invoiced by; other bases are invoiced from approved time. */
export const chargeKindFor = (b: FeeBasis): ChargeKind | null => (b === "fixed" ? "instalment" : b === "retainer" ? "retainer" : b === "milestone" ? "milestone" : null);
export type ChargeState = "cancelled" | "on_draft" | "awaiting_milestone" | "ready";
export const chargeState = (c: FeeCharge): ChargeState =>
  c.status === "cancelled" ? "cancelled" : c.draft ? "on_draft" : c.kind === "milestone" && !c.achieved_on ? "awaiting_milestone" : "ready";
export const CHARGE_STATE: Record<ChargeState, string> = { cancelled: "Cancelled", on_draft: "On an invoice draft", awaiting_milestone: "Milestone not yet reached", ready: "Ready to draft" };
export const plannedTotal = (cs: readonly FeeCharge[]): number => sumMoney(cs.filter((c) => c.status === "planned" && c.kind !== "retainer").map((c) => c.amount));
export const monthLabel = (m: string): string => new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${m.slice(0, 7)}-01T00:00:00Z`));
export function checkCharge(kind: ChargeKind, f: { label: string; amount: string; month: string }): { label?: string; amount?: string; month?: string } {
  const e: { label?: string; amount?: string; month?: string } = {};
  const a = money(f.amount);
  if (f.label.trim().length < 3 || f.label.trim().length > 200) e.label = "Describe the charge as it should appear on the invoice.";
  if (a === "bad" || a === null || a <= 0) e.amount = "Enter an amount above 0.";
  if (kind === "retainer" && !/^\d{4}-\d{2}$/.test(f.month)) e.month = "Choose the month.";
  return e;
}
export const amountOf = (raw: string): number => Number(raw.replace(/[£,\s]/g, ""));

/**
 * How approved chargeable time on a project reaches an invoice draft. The database decides (fee_time_rule, migration 0084);
 * this mirrors it for the screens. No rule = no fee agreement: each person's charge rate, as before.
 * "blocked" = the fee is recovered through agreed charges, so time is never also put on a draft (expenses still recharge).
 */
export type TimeMode = "employee" | "agreed_hourly" | "agreed_day" | "blocked";
export interface TimeRule { mode: TimeMode; basis: FeeBasis; unit_rate: number | null; hours_per_day: number | null }
export function timeRuleFor(a: Pick<FeeAgreement, "basis" | "unit_rate" | "hours_per_day"> | null): TimeRule | null {
  if (!a) return null;
  const mode: TimeMode = a.basis === "fixed" || a.basis === "retainer" || a.basis === "milestone" ? "blocked"
    : a.basis === "hourly" && a.unit_rate != null ? "agreed_hourly"
    : a.basis === "day" && a.unit_rate != null && a.hours_per_day != null ? "agreed_day" : "employee";
  return { mode, basis: a.basis, unit_rate: a.unit_rate, hours_per_day: a.hours_per_day };
}
/** Hours at the agreed rate to the penny, halves rounded up: a day rate is pro-rated from the day rate itself, never from a rounded hourly figure. Null when no rate is agreed. */
export function agreedTimeValue(hours: number, rule: Pick<TimeRule, "mode" | "unit_rate" | "hours_per_day"> | null): number | null {
  if (!rule || rule.unit_rate == null) return null;
  const num = toPence(hours) * toPence(rule.unit_rate);
  if (rule.mode === "agreed_hourly") return Math.floor((2 * num + 100) / 200) / 100;
  if (rule.mode !== "agreed_day" || rule.hours_per_day == null || rule.hours_per_day <= 0) return null;
  const den = toPence(rule.hours_per_day);
  return Math.floor((2 * num + den) / (2 * den)) / 100;
}
/** One plain sentence on how the project's time is invoiced, for every screen that offers time for billing. */
export function timeRuleText(rule: TimeRule | null): string {
  if (!rule) return "Time is invoiced at each person's charge rate on the day worked.";
  if (rule.mode === "blocked") return `${basisLabel(rule.basis)}: the fee is invoiced through its agreed charges, so time on this project is not put on invoice drafts. Hours are still recorded and expenses can still be recharged.`;
  if (rule.mode === "agreed_hourly") return `Time is invoiced at the agreed rate of ${gbp(rule.unit_rate ?? 0)} an hour, whatever each person's own charge rate is.`;
  if (rule.mode === "agreed_day") return `Time is invoiced at the agreed day rate of ${gbp(rule.unit_rate ?? 0)} for a day of ${hrs(rule.hours_per_day ?? 0).replace(" h", "")} hours, pro rata, whatever each person's own charge rate is.`;
  return `${basisLabel(rule.basis)} with no agreed rate recorded: time is invoiced at each person's charge rate on the day worked.`;
}

/** Client-safe sentences saying which agreed rates the time lines were charged at. Empty when every line is at a person's rate. */
export function agreedRateNotes(lines: readonly { rate: number; rate_basis?: string | undefined; day_rate?: number | null | undefined; hours_per_day?: number | null | undefined }[]): string[] {
  const out = new Set<string>();
  for (const l of lines) {
    if (l.rate_basis === "agreed_day" && l.day_rate != null && l.hours_per_day != null) out.add(`Time is charged at the agreed day rate of ${gbp(l.day_rate)} for a day of ${hrs(l.hours_per_day).replace(" h", "")} hours, pro rata.`);
    else if (l.rate_basis === "agreed_hourly") out.add(`Time is charged at the agreed rate of ${gbp(l.rate)} an hour.`);
  }
  return [...out];
}
