import type { DateOnly } from "./dates";
import { formatDateGB } from "./dates";
import { rateOn, type EmployeeRate } from "./finance";
import type { TimeMode } from "./fees";
import { gbp, toPence } from "./invoice-money";
import type { Notification } from "./notifications";
import type { ProjectFacts, ProjectFinancials } from "./project-financials";

/**
 * Employee > booking > timesheet > commission > profit, in one place. The database hands over facts (project_financials() and
 * project_labour_signals(), both refused to everyone but an Owner/Admin with Commercial on); every judgement is made here.
 * Rules: burn is approved project time only, chargeable or not. Submitted time, draft time, bookings from today and pending
 * variations are each shown apart and never added to burn. Past bookings count for nothing: only time counts for the past.
 * Cost (the person's loaded rate on the day) and selling value (agreed rate first, else the person's charge-out rate) are kept
 * apart. A figure resting on a missing rate is null and named, never nought. Extra hours never earn on a fixed fee.
 */
export interface WarningLevels { watch: number; warn: number; limit: number; version: number }
export const DEFAULT_LEVELS: WarningLevels = { watch: 70, warn: 85, limit: 100, version: 0 };
export interface LabourSignals {
  project_id: string;
  /** Submitted, waiting for a manager. */
  pending: { hours: number; cost: number | null; unrated_hours: number };
  /** Entered on a draft or returned timesheet. */
  draft_hours: number;
  /** Approved non-chargeable project time: inside burn and cost, earns nothing. */
  unrecovered: { hours: number; cost: number | null };
  future: { hours: number; blocked_hours: number; mode: TimeMode; value: number | null; value_unrated_hours: number };
  unrated_people: { id: string; name: string }[];
  /** From the proposal signing record, when there is one. */
  po_state: "unknown" | "not_required" | "pending" | "received" | null;
}
export interface PeriodSignals {
  from: DateOnly; to: DateOnly; approved_hours: number; chargeable_hours: number; labour_cost: number | null; unrated_hours: number; pending_hours: number;
  projects: { project_id: string; hours: number; chargeable_hours: number; cost: number | null }[];
}
export interface LabourFacts { today: DateOnly; time_enabled: boolean; planner_enabled: boolean; levels: WarningLevels; people_without_rate: number; projects: LabourSignals[]; period: PeriodSignals | null }

const P = toPence;
const r2 = (n: number) => Math.round(n * 100) / 100;
const hrs = (n: number) => `${n.toLocaleString("en-GB", { maximumFractionDigits: 2 })} h`;
const pc = (n: number) => `${n.toLocaleString("en-GB", { maximumFractionDigits: 1 })}%`;
const s = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/* ---------- Warning levels ---------- */
export type BurnLevel = "none" | "watch" | "warn" | "limit" | "over";
export const BURN_LABEL: Record<BurnLevel, string> = { none: "Within budget", watch: "Watch", warn: "Warning", limit: "Budget reached", over: "Over budget" };
export function burnLevel(percent: number | null, l: WarningLevels): BurnLevel {
  if (percent === null) return "none";
  return percent > l.limit ? "over" : percent >= l.limit ? "limit" : percent >= l.warn ? "warn" : percent >= l.watch ? "watch" : "none";
}
export interface LevelsForm { watch: string; warn: string; limit: string }
export function checkLevels(f: LevelsForm): { errors: Partial<Record<keyof LevelsForm, string>>; data: Omit<WarningLevels, "version"> | null } {
  const errors: Partial<Record<keyof LevelsForm, string>> = {};
  const num = (k: keyof LevelsForm) => { const t = f[k].trim().replace(/%$/, ""); const n = /^\d{1,3}(\.\d{1,2})?$/.test(t) ? Number(t) : NaN; if (!(n > 0 && n <= 200)) errors[k] = "Enter a percentage above 0 and no more than 200."; return n; };
  const watch = num("watch"), warn = num("warn"), limit = num("limit");
  if (!errors.watch && !errors.warn && watch >= warn) errors.warn = "This must be higher than the first level.";
  if (!errors.warn && !errors.limit && warn >= limit) errors.limit = "This must be higher than the second level.";
  return Object.keys(errors).length ? { errors, data: null } : { errors, data: { watch, warn, limit } };
}

/* ---------- One commission ---------- */
export type ControlGo = "rates" | "fees" | "planner" | "approvals" | "estimate" | "project";
export interface ControlFlag { level: "high" | "watch" | "info"; code: string; text: string; go: ControlGo }
export interface CommissionControl {
  burn: { used: number | null; revised: number | null; percent: number | null; level: BurnLevel };
  /** Progress a person stated on the estimate, and how many points burn is ahead of it. */
  progress: number | null; ahead: number | null;
  hours: { left: number | null; booked: number; usableBooked: number; blocked: number; unallocated: number | null; overbooked: number; pending: number; draft: number; unrecovered: number; pendingVariation: number };
  cost: { toDate: number | null; pending: number | null; toComplete: number | null; source: "estimate" | "bookings" | null; final: number | null };
  bookedValue: number | null; valueMode: TimeMode;
  etc: "none" | "current" | "stale";
  flags: ControlFlag[];
}
/** Burn this far ahead of stated progress is flagged; 25 points or more is treated as high. */
export const AHEAD_POINTS = 10;
/** A forecast margin under this share of income is flagged as thin. */
export const THIN_MARGIN = 0.1;
const NO_SIGNALS = (id: string): LabourSignals => ({ project_id: id, pending: { hours: 0, cost: 0, unrated_hours: 0 }, draft_hours: 0, unrecovered: { hours: 0, cost: 0 },
  future: { hours: 0, blocked_hours: 0, mode: "employee", value: 0, value_unrated_hours: 0 }, unrated_people: [], po_state: null });

export function commissionControl(p: ProjectFacts, f: ProjectFinancials, sig: LabourSignals | null | undefined, levels: WarningLevels): CommissionControl {
  const g = sig ?? NO_SIGNALS(p.project_id), flags: ControlFlag[] = [];
  const used = f.hours.used, revised = f.hours.revised;
  const percent = used === null || revised === null || revised <= 0 ? null : r2((used / revised) * 100);
  const level = burnLevel(percent, levels);
  const progress = p.estimate?.progress_percent ?? null;
  const ahead = percent === null || progress === null ? null : r2(percent - progress);
  const blocked = p.planned.blocked_hours, usableBooked = r2(p.planned.hours - blocked), left = f.hours.left;
  const room = left === null ? null : Math.max(0, left);
  const unallocated = room === null ? null : r2(Math.max(0, room - usableBooked));
  const overbooked = room === null ? 0 : r2(Math.max(0, usableBooked - room));
  const fixedLike = p.fee.basis === "fixed" || p.fee.basis === "retainer" || p.fee.basis === "milestone";
  const etc: CommissionControl["etc"] = !p.estimate ? "none" : p.time?.last_approved_date && p.time.last_approved_date > p.estimate.as_at ? "stale" : "current";

  if (revised === null) flags.push({ level: "info", code: "NO_HOURS", go: "fees", text: "No revised hours are recorded, so burn can't be measured against a budget." });
  if (level === "over" && used !== null && revised !== null)
    flags.push({ level: "high", code: "OVER", go: "fees", text: `${hrs(r2(used - revised))} over the revised hours (${pc(percent ?? 0)} used). Time can still be recorded and is shown in full${fixedLike ? "; on this fee the extra hours earn nothing" : ""}. Agree a variation or decide to absorb it.` });
  else if (level !== "none") flags.push({ level: level === "watch" ? "watch" : "high", code: level.toUpperCase(), go: "project", text: `${pc(percent ?? 0)} of the revised hours are used (${BURN_LABEL[level].toLowerCase()} at ${pc(level === "watch" ? levels.watch : level === "warn" ? levels.warn : levels.limit)}).` });
  if (ahead !== null && ahead >= AHEAD_POINTS) flags.push({ level: ahead >= 25 ? "high" : "watch", code: "AHEAD", go: "estimate", text: `Hours used (${pc(percent ?? 0)}) are ${pc(ahead).replace("%", "")} points ahead of the progress stated (${pc(progress ?? 0)}).` });
  if (overbooked > 0) flags.push({ level: "watch", code: "OVERBOOKED", go: "planner", text: `Bookings from today are ${hrs(overbooked)} more than the hours left.` });
  if (f.forecast.margin !== null && f.forecast.profit !== null && f.forecast.profit >= 0 && f.forecast.margin < THIN_MARGIN) flags.push({ level: "watch", code: "THIN_MARGIN", go: "project", text: `Forecast margin is ${pc(r2(f.forecast.margin * 100))}, under ${pc(THIN_MARGIN * 100)}.` });
  if (g.unrated_people.length) flags.push({ level: "high", code: "NO_RATE", go: "rates", text: `No rate for ${g.unrated_people.map((x) => x.name).join(", ")} on the days worked or booked, so cost${g.future.mode === "employee" ? " and charge value" : ""} can't be completed.` });
  if (g.po_state === "pending" || g.po_state === "unknown") flags.push({ level: "watch", code: "NO_PO", go: "project", text: g.po_state === "pending" ? "The client's purchase order is still awaited." : "Whether a purchase order is needed has not been recorded." });
  if (g.pending.hours > 0) flags.push({ level: "info", code: "PENDING_TIME", go: "approvals", text: `${hrs(g.pending.hours)} submitted and waiting for approval${g.pending.cost === null ? "" : ` (${gbp(g.pending.cost)} at cost)`}. Not in burn or cost until approved.` });
  if (f.fee.pendingCount > 0) flags.push({ level: "watch", code: "EXTRA_UNAPPROVED", go: "fees", text: `${s(f.fee.pendingCount, "additional scope request")} not approved${f.hours.pending ? ` (${hrs(f.hours.pending)})` : ""}. Any effort on ${f.fee.pendingCount === 1 ? "it" : "them"} is unapproved extra effort and is not in the revised hours or fee.` });
  if (etc === "stale" && p.estimate) flags.push({ level: "watch", code: "STALE_ETC", go: "estimate", text: `Time has been approved since the estimate as at ${formatDateGB(p.estimate.as_at)}. Update the progress and cost to complete.` });
  if (g.unrecovered.hours > 0) flags.push({ level: "info", code: "UNRECOVERED", go: "project", text: `${hrs(g.unrecovered.hours)} of approved non-chargeable project time${g.unrecovered.cost === null ? "" : ` (${gbp(g.unrecovered.cost)} at cost)`} is in burn and cost but earns nothing: rework or unrecovered time.` });
  if (blocked > 0) flags.push({ level: "watch", code: "CLASH", go: "planner", text: `${hrs(blocked)} of bookings fall on a closure day or approved leave and are not usable.` });

  return { burn: { used, revised, percent, level }, progress, ahead,
    hours: { left, booked: p.planned.hours, usableBooked, blocked, unallocated, overbooked, pending: g.pending.hours, draft: g.draft_hours, unrecovered: g.unrecovered.hours, pendingVariation: f.hours.pending },
    cost: { toDate: f.cost.actual, pending: g.pending.cost, toComplete: f.cost.toComplete, source: f.cost.toCompleteSource, final: f.cost.final },
    bookedValue: g.future.value, valueMode: g.future.mode, etc, flags };
}
const RANK = { high: 0, watch: 1, info: 2 } as const;
export const worstFlag = (c: CommissionControl): ControlFlag | null => [...c.flags].sort((a, b) => RANK[a.level] - RANK[b.level])[0] ?? null;

/* ---------- One booking in the planner ---------- */
export interface BookingInput {
  date: DateOnly; hours: number; /** Hours already saved for this person, project and day (an edit), else 0. */ previousHours: number;
  rates: readonly EmployeeRate[]; today: DateOnly; facts: ProjectFacts; fin: ProjectFinancials;
}
export interface BookingImpact {
  hours: number; cost: number | null; value: number | null; valueBasis: string;
  /** False for a date before today: past bookings count for nothing. */
  counts: boolean;
  after: { booked: number; hoursLeftAfterBookings: number | null; finalCost: number | null; profit: number | null; margin: number | null };
  notes: string[];
}
export function bookingImpact(i: BookingInput): BookingImpact {
  const { facts: p, fin: f } = i, notes: string[] = [];
  const rate = rateOn(i.rates, i.date), b = p.fee.basis;
  const cost = rate ? r2(i.hours * rate.loaded_hourly_rate) : null;
  if (!rate) notes.push(`This person has no rate on ${formatDateGB(i.date)}, so the cost is withheld. Set one in Finance, Rates.`);
  let value: number | null = null, valueBasis: string;
  if (b === "fixed" || b === "retainer" || b === "milestone") valueBasis = "This fee does not rise with hours, so booked time adds cost and no income.";
  else if (b === "hourly" && p.fee.unit_rate !== null) { value = r2(i.hours * p.fee.unit_rate); valueBasis = `Agreed rate of ${gbp(p.fee.unit_rate)} an hour, which takes precedence over the person's own rate.`; }
  else if (b === "day" && p.fee.unit_rate !== null && p.fee.hours_per_day) { value = r2((i.hours * p.fee.unit_rate) / p.fee.hours_per_day); valueBasis = `Agreed day rate of ${gbp(p.fee.unit_rate)} for a day of ${p.fee.hours_per_day} hours, pro rata.`; }
  else { value = rate ? r2(i.hours * rate.charge_out_rate) : null; valueBasis = b === "capped" ? "The person's charge-out rate, up to the capped fee: value above the cap is not earned without an approved variation." : "The person's charge-out rate on that day, excluding VAT."; }
  const counts = i.date >= i.today, delta = counts ? r2(i.hours - i.previousHours) : 0;
  if (!counts) notes.push("This date is before today. Past bookings are never counted in burn or forecast; only approved time is.");
  const booked = r2(f.hours.booked + delta);
  const hoursLeftAfterBookings = f.hours.left === null ? null : r2(f.hours.left - (booked - p.planned.blocked_hours));
  if (hoursLeftAfterBookings !== null && hoursLeftAfterBookings < 0) notes.push(`Bookings from today would be ${hrs(-hoursLeftAfterBookings)} more than the hours left. Booking is not stopped.`);
  if (f.hours.revised === null) notes.push("No revised hours are recorded for this project, so the hours left are unknown.");
  let finalCost: number | null = null;
  if (f.cost.toCompleteSource === "estimate") { finalCost = f.cost.final; if (delta !== 0) notes.push(`Forecast cost uses the cost-to-complete estimate recorded as at ${formatDateGB(p.estimate?.as_at ?? "")}, so this booking does not move it. Update the estimate if this is extra work.`); }
  else if (f.cost.final !== null && (delta === 0 || rate)) finalCost = (P(f.cost.final) + Math.round(delta * (rate?.loaded_hourly_rate ?? 0) * 100)) / 100;
  const income = f.forecast.income;
  const profit = income === null || finalCost === null ? null : (P(income) - P(finalCost)) / 100;
  return { hours: i.hours, cost, value, valueBasis, counts, after: { booked, hoursLeftAfterBookings, finalCost, profit, margin: profit === null || income === null || income <= 0 ? null : profit / income }, notes };
}

/* ---------- Secured hours not yet booked ---------- */
const LIVE: ReadonlySet<string> = new Set(["draft", "active", "on_hold"]);
export interface UnallocatedHours { hours: number; counted: number; live: number; noBudget: number; timeOff: number; clash: number; overbooked: number }
/** Remaining authorised hours (revised less approved) less usable bookings from today, per live project, never below nothing. No monthly spread is implied. */
export function unallocatedHours(rows: readonly { facts: ProjectFacts; fin: ProjectFinancials }[], levels: WarningLevels = DEFAULT_LEVELS): UnallocatedHours {
  const out: UnallocatedHours = { hours: 0, counted: 0, live: 0, noBudget: 0, timeOff: 0, clash: 0, overbooked: 0 };
  for (const r of rows) {
    if (!LIVE.has(r.facts.status)) continue;
    out.live += 1;
    const c = commissionControl(r.facts, r.fin, null, levels);
    out.clash = r2(out.clash + c.hours.blocked);
    if (c.burn.revised === null) { out.noBudget += 1; continue; }
    if (c.hours.unallocated === null) { out.timeOff += 1; continue; }
    out.counted += 1; out.hours = r2(out.hours + c.hours.unallocated); out.overbooked = r2(out.overbooked + c.hours.overbooked);
  }
  return out;
}

/* ---------- Action Centre: hours and percentages only, never money ---------- */
export interface BudgetAlert { project_id: string; label: string; level: "high" | "watch"; text: string }
export function budgetAlerts(rows: readonly { facts: ProjectFacts; fin: ProjectFinancials }[], signals: readonly LabourSignals[], levels: WarningLevels): BudgetAlert[] {
  const by = new Map(signals.map((x) => [x.project_id, x]));
  const CODES = new Set(["OVER", "LIMIT", "WARN", "WATCH", "AHEAD", "NO_RATE", "NO_PO", "STALE_ETC"]);
  return rows.filter((r) => LIVE.has(r.facts.status)).flatMap((r) => {
    const top = commissionControl(r.facts, r.fin, by.get(r.facts.project_id), levels).flags.filter((x) => x.level !== "info" && CODES.has(x.code)).sort((a, b) => RANK[a.level] - RANK[b.level])[0];
    return top ? [{ project_id: r.facts.project_id, label: `${r.facts.reference} ${r.facts.name}`.trim(), level: top.level === "high" ? "high" as const : "watch" as const, text: top.text.replace(/\s*\(£[^)]*\)/g, "") }] : [];
  }).sort((a, b) => RANK[a.level] - RANK[b.level] || a.label.localeCompare(b.label));
}
export const budgetNotifications = (alerts: readonly BudgetAlert[]): Notification[] =>
  alerts.map((a) => ({ key: `budget:${a.project_id}`, kind: "budget", title: a.label, detail: a.text, urgency: a.level === "high" ? "overdue" : "soon", date: null, link: { to: "finance", project: a.project_id } }));

/* ---------- Beside Xero's Profit & Loss: operational figures for the same dates ---------- */
export interface OperatingReading { signals: { label: string; value: string; basis: string }[]; points: string[]; cautions: string[] }
export function operatingReading(period: PeriodSignals | null, timeOn: boolean, rows: readonly { facts: ProjectFacts; fin: ProjectFinancials }[], levels: WarningLevels): OperatingReading {
  const cautions = [
    "These are operational figures from approved timesheets in this system. They sit beside Xero's ledger figures and are not taken from, added to or reconciled with them.",
    "The work cost is each person's employment cost for the hours worked. Those salaries and employment costs are already inside Xero's expenses, so this cost is never taken off Xero's profit again.",
    "A change in hours or cost here may coincide with a change in Xero's figures; no cause is claimed.",
  ];
  if (!timeOn || !period) return { signals: [], points: [timeOn ? "No period is chosen." : "Timesheets is switched off, so there are no approved hours to show beside Xero's figures."], cautions };
  const share = period.approved_hours > 0 ? pc(r2((period.chargeable_hours / period.approved_hours) * 100)) : "Not available";
  const signals = [
    { label: "Approved Project Hours", value: hrs(period.approved_hours), basis: `Worked ${formatDateGB(period.from)} to ${formatDateGB(period.to)}, approved` },
    { label: "Chargeable Share", value: share, basis: `${hrs(period.chargeable_hours)} chargeable of approved project hours` },
    { label: "Work Cost Of Those Hours", value: period.labour_cost === null ? "Withheld" : gbp(period.labour_cost), basis: period.labour_cost === null ? `${hrs(period.unrated_hours)} have no cost rate for the day worked` : "At each person's cost rate on the day worked" },
    { label: "Waiting For Approval", value: hrs(period.pending_hours), basis: "Submitted, not approved; not in the figures above" },
  ];
  const by = new Map(rows.map((r) => [r.facts.project_id, r]));
  const points = period.projects.slice(0, 5).map((x) => {
    const r = by.get(x.project_id), c = r ? commissionControl(r.facts, r.fin, null, levels) : null;
    const budget = !c || c.burn.percent === null ? "no revised hours to compare with" : `${pc(c.burn.percent)} of its revised hours used over the whole commission (${BURN_LABEL[c.burn.level].toLowerCase()})`;
    return `${r ? `${r.facts.reference} ${r.facts.name}`.trim() : "A project"}: ${hrs(x.hours)} approved in the period${x.cost === null ? "" : `, ${gbp(x.cost)} at cost`}; ${budget}.`;
  });
  if (!period.projects.length) points.push("No approved project time was worked in these dates.");
  else points.push("Budgets are for a whole commission, not for these dates, so the comparison above is with each commission's total.");
  return { signals, points, cautions };
}
