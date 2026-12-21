import type { FeeBasis } from "./fees";
import { basisLabel } from "./fees";
import { gbp, toPence } from "./invoice-money";

/**
 * Project financial dashboard, work in progress (WIP) and the director roll-up. The database (project_financials(), migration 0086)
 * hands over facts only; every judgement is made here, once, so the project screen and the portfolio can never disagree.
 * Rules: a figure resting on a missing input is null and the reason is listed, never zero. Earned value is a management figure:
 * approved time at the agreed rate where one exists, otherwise evidence (milestones reached, retainer months ended) or the
 * progress a person stated for a fixed fee. Invoicing never counts as earning, and hours never count as earning on a fixed fee.
 * WIP = earned less net issued (fee only: recharges and VAT are kept apart); billing ahead of earning is shown as overbilling, never netted off.
 */
export interface ProjectFacts {
  project_id: string; reference: string; name: string; status: string; client_id: string | null; client_name: string | null;
  fee: { basis: FeeBasis | null; original_fee: number | null; original_hours: number | null; agreed_fee: number | null; budget_hours: number | null; unit_rate: number | null; hours_per_day: number | null;
    monthly_amount: number | null; agreement_reference: string; approved: { count: number; fee: number; hours: number }; pending: { count: number; fee: number; hours: number; unpriced: number } };
  /** null when Timesheets is switched off. */
  time: { approved_hours: number; chargeable_hours: number; labour_cost: number | null; unrated_hours: number; value_standard: number | null; unrated_chargeable_hours: number; value_agreed: number | null; last_approved_date: string | null } | null;
  expenses: { count: number; cost: number; vat_unknown: number; recharge: number; unpriced: number };
  budget: { basis: string | null; current: number | null };
  /** Planner bookings from today. `blocked_*` is the part on a closure day or the person's approved leave: still inside hours and cost, reported so it can be flagged. */
  planned: { hours: number; cost: number | null; unrated_hours: number; blocked_hours: number; blocked_cost: number | null };
  /** The current estimate: the one with the highest revision, i.e. the last one recorded, whatever date it is "as at". */
  estimate: ProjectEstimate | null;
  /** Every estimate, newest revision first. Only sent when one project is asked for. */
  estimate_history?: ProjectEstimate[];
  charges: { milestone_reached: number; milestone_total: number; milestone_open: number; retainer_ended: number; retainer_total: number; instalment_total: number; instalment_count: number };
  drafts: { count: number; time: number; fees: number; expenses: number; vat: number; vat_unstated: number };
  issued: { count: number; gross: number; net_time: number; net_fees: number; net_expenses: number; mismatch: number; vat_unstated: number; received: number; outstanding: number; overdue: number;
    next_due: string | null; reversed_count: number; reversed: number; cancelled_count: number; cancelled_gross: number };
}
export interface ProjectEstimate { as_at: string; progress_percent: number | null; cost_to_complete: number | null; note: string; recorded_at: string; revision?: number }
export interface UnlinkedInvoice { id: string; invoice_number: string; client_id: string | null; client_name: string; issue_date: string; due_date: string; gross: number; outstanding: number }
export interface FinancialFacts { today: string; time_enabled: boolean; projects: ProjectFacts[]; unlinked: { count: number; gross: number; outstanding: number; items: UnlinkedInvoice[] } }

export type Risk = { level: "high" | "watch"; text: string };
export interface ProjectFinancials {
  basisText: string;
  /** `pending` is null while any pending request has no price: the priced part is in `pendingPriced`, never offered as the total. */
  fee: { original: number | null; approved: number; revised: number | null; pending: number | null; pendingPriced: number; pendingCount: number; pendingUnpriced: number };
  hours: { original: number | null; approved: number; revised: number | null; pending: number; used: number | null; left: number | null; booked: number };
  cost: { labour: number | null; expenses: number; actual: number | null; planned: number | null; plannedVariance: number | null; remainingAllocated: number | null;
    toComplete: number | null; toCompleteSource: "estimate" | "bookings" | null; final: number | null };
  earned: { value: number | null; source: string; capped: boolean };
  /** Earned less actual cost so far. */
  profitToDate: number | null;
  forecast: { income: number | null; profit: number | null; margin: number | null };
  billing: { draftsNet: number; draftsVat: number; netIssuedFee: number; netIssuedRecharges: number; vatIssued: number; grossIssued: number; received: number; outstanding: number; overdue: number; notYetDue: number };
  wip: number | null; overbilled: number | null;
  /** Things a director should look at that no total shows: bookings on days nobody works, and agreed extra work that no earned figure includes. */
  flags: { blockedHours: number; blockedCost: number | null; uncountedExtra: { count: number; amount: number } | null };
  risks: Risk[];
  /** Why a figure is withheld or rests on less than full information. */
  missing: string[];
}

const P = toPence;
const add = (...ns: number[]) => ns.reduce((s, n) => s + P(n), 0) / 100;
const sub = (a: number, b: number) => (P(a) - P(b)) / 100;
const hrs = (n: number) => `${n.toLocaleString("en-GB", { maximumFractionDigits: 2 })} h`;
const timeBased = (b: FeeBasis | null) => b === null || b === "hourly" || b === "day" || b === "capped";

export function projectFinancials(p: ProjectFacts): ProjectFinancials {
  const missing: string[] = [], risks: Risk[] = [];
  const b = p.fee.basis, revised = p.fee.agreed_fee, t = p.time;
  if (!t) missing.push("Timesheets is switched off, so hours, labour cost and time-based earned value are unknown.");
  if (t && t.unrated_hours > 0) missing.push(`${hrs(t.unrated_hours)} of approved time has no cost rate for the day worked, so labour cost and profit are withheld.`);
  if (revised === null) missing.push("No agreed fee is recorded, so forecast profit and margin are withheld.");
  if (p.expenses.unpriced > 0) missing.push(`${p.expenses.unpriced} rechargeable ${p.expenses.unpriced === 1 ? "expense has" : "expenses have"} no recharge amount, so forecast income is withheld.`);
  if (p.expenses.vat_unknown > 0) missing.push(`VAT is not stated on ${p.expenses.vat_unknown} ${p.expenses.vat_unknown === 1 ? "expense" : "expenses"}, so the full amount is counted as cost.`);

  // ---- Earned value, by how the fee is agreed
  let earned: number | null = null, source = "", capped = false;
  if (b === "fixed") {
    const pc = p.estimate?.progress_percent ?? null;
    if (pc === null) { source = "Fixed fee: needs the progress you state. Hours and invoices are not treated as progress."; missing.push("No progress is recorded for this fixed fee, so earned value and WIP are withheld."); }
    else if (revised === null) source = "Fixed fee with no fee recorded.";
    else { earned = Math.round((P(revised) * Math.round(pc * 100)) / 10000) / 100; source = `Fixed fee: ${pc}% progress stated as at ${ukDate(p.estimate?.as_at ?? "")}, of the revised fee.`; }
  } else if (b === "milestone") {
    earned = p.charges.milestone_reached;
    source = `Milestones recorded as reached${p.charges.milestone_open ? `; ${p.charges.milestone_open} not yet reached` : ""}.`;
  } else if (b === "retainer") {
    earned = p.charges.retainer_ended;
    source = "Retainer months that have ended. A month in progress is not yet earned.";
  } else if (!t) {
    source = "Approved time, which is unavailable while Timesheets is off.";
  } else if ((b === "hourly" || b === "day") && t.value_agreed !== null) {
    earned = t.value_agreed;
    source = b === "day" ? `Approved chargeable time at the agreed day rate of ${gbp(p.fee.unit_rate ?? 0)} for a day of ${p.fee.hours_per_day} hours, pro rata.` : `Approved chargeable time at the agreed rate of ${gbp(p.fee.unit_rate ?? 0)} an hour.`;
  } else if (t.unrated_chargeable_hours > 0 || t.value_standard === null) {
    source = "Approved chargeable time at each person's charge rate."; missing.push(`${hrs(t.unrated_chargeable_hours)} of approved chargeable time has no charge rate, so earned value and WIP are withheld.`);
  } else {
    earned = t.value_standard;
    source = b === null ? "Approved chargeable time at each person's charge rate (no fee agreement recorded)." : `Approved chargeable time at each person's charge rate (${basisLabel(b).toLowerCase()}, no agreed rate recorded).`;
    if (b === "capped" && revised !== null && earned > revised) { earned = revised; capped = true; source += " Held at the capped fee."; }
  }
  const uncountedExtra = b !== null && b !== "fixed" && p.charges.instalment_count > 0 ? { count: p.charges.instalment_count, amount: p.charges.instalment_total } : null;
  if (uncountedExtra)
    missing.push(`${p.charges.instalment_count} agreed ${p.charges.instalment_count === 1 ? "charge" : "charges"} (${gbp(p.charges.instalment_total)}) for approved extra work ${p.charges.instalment_count === 1 ? "is" : "are"} not counted as earned: there is no evidence of progress on ${p.charges.instalment_count === 1 ? "it" : "them"}.`);

  // ---- Cost
  const labour = t ? t.labour_cost : null;
  const actual = labour === null ? null : add(labour, p.expenses.cost);
  const planned = p.budget.basis === "cost" ? p.budget.current : null;
  const remainingAllocated = p.planned.cost;
  if (p.planned.unrated_hours > 0) missing.push(`${hrs(p.planned.unrated_hours)} of planner bookings from today have no cost rate, so the cost of bookings is withheld.`);
  const est = p.estimate?.cost_to_complete ?? null;
  const toComplete = est ?? remainingAllocated;
  const toCompleteSource = est !== null ? "estimate" as const : remainingAllocated !== null ? "bookings" as const : null;
  if (est === null) missing.push(remainingAllocated === null ? "No cost-to-complete estimate is recorded and the planner bookings can't be costed, so final cost is withheld." : "No cost-to-complete estimate is recorded, so final cost uses the cost of planner bookings from today only.");
  const final = actual === null || toComplete === null ? null : add(actual, toComplete);

  // ---- Forecast and WIP
  const income = revised === null || p.expenses.unpriced > 0 ? null : add(revised, p.expenses.recharge);
  const profit = income === null || final === null ? null : sub(income, final);
  const margin = profit === null || income === null || income <= 0 ? null : profit / income;
  const netIssuedFee = add(p.issued.net_time, p.issued.net_fees);
  const diff = earned === null ? null : sub(earned, netIssuedFee);
  const used = t ? t.approved_hours : null;

  // ---- Risks
  if (profit !== null && profit < 0) risks.push({ level: "high", text: `Forecast loss of ${gbp(-profit)}: final cost ${gbp(final ?? 0)} against income ${gbp(income ?? 0)}.` });
  if (earned !== null && actual !== null && actual > earned) risks.push({ level: "high", text: `Cost so far (${gbp(actual)}) is above what has been earned (${gbp(earned)}).` });
  if (planned !== null && final !== null && final > planned) risks.push({ level: "high", text: `Forecast final cost is ${gbp(sub(final, planned))} above the cost budget of ${gbp(planned)}.` });
  if (used !== null && p.fee.budget_hours !== null && used > p.fee.budget_hours) risks.push({ level: "high", text: `${hrs(sub(used, p.fee.budget_hours))} over the revised hours.` });
  else if (used !== null && p.fee.budget_hours !== null && add(used, p.planned.hours) > p.fee.budget_hours) risks.push({ level: "watch", text: `Hours used plus bookings from today come to ${hrs(add(used, p.planned.hours))} against ${hrs(p.fee.budget_hours)} revised.` });
  if (p.planned.blocked_hours > 0) risks.push({ level: "watch", text: `${hrs(p.planned.blocked_hours)} of planner bookings from today fall on a closure day or approved leave${p.planned.blocked_cost !== null && p.planned.blocked_cost > 0 ? ` (${gbp(p.planned.blocked_cost)} of the cost of bookings)` : ""}. They are still counted until they are moved in the Planner.` });
  if (capped) risks.push({ level: "watch", text: "Time worked is worth more than the capped fee; the excess is not earned without an approved variation." });
  if (timeBased(b) && !capped && earned !== null && revised !== null && earned > revised) risks.push({ level: "watch", text: `Earned value is ${gbp(sub(earned, revised))} above the agreed fee.` });
  if (diff !== null && diff < 0) risks.push({ level: "watch", text: `Invoiced ${gbp(-diff)} ahead of what has been earned.` });
  if (p.issued.overdue > 0) risks.push({ level: "watch", text: `${gbp(p.issued.overdue)} is overdue from the client.` });
  if (p.fee.pending.count > 0) risks.push({ level: "watch", text: `${p.fee.pending.count} additional scope ${p.fee.pending.count === 1 ? "request is" : "requests are"} not approved (${[...(p.fee.pending.count > p.fee.pending.unpriced ? [`${gbp(p.fee.pending.fee)} priced`] : []), ...(p.fee.pending.unpriced ? [`${p.fee.pending.unpriced} unpriced`] : [])].join(", ")}); not part of the fee.` });
  if (p.issued.mismatch > 0) risks.push({ level: "watch", text: `${p.issued.mismatch} issued ${p.issued.mismatch === 1 ? "invoice's total differs" : "invoices' totals differ"} from the draft behind ${p.issued.mismatch === 1 ? "it" : "them"}; net issued uses the draft, so check the invoice.` });
  if (p.issued.vat_unstated > 0) missing.push(`${p.issued.vat_unstated} issued ${p.issued.vat_unstated === 1 ? "invoice has" : "invoices have"} no VAT rate on the draft, so the VAT shown is the difference between the invoice total and the draft's net.`);

  return {
    basisText: b === null ? "No fee agreement recorded" : basisLabel(b),
    fee: { original: b === null ? null : p.fee.original_fee, approved: p.fee.approved.fee, revised, pending: p.fee.pending.unpriced > 0 ? null : p.fee.pending.fee, pendingPriced: p.fee.pending.fee, pendingCount: p.fee.pending.count, pendingUnpriced: p.fee.pending.unpriced },
    hours: { original: b === null ? null : p.fee.original_hours, approved: p.fee.approved.hours, revised: p.fee.budget_hours, pending: p.fee.pending.hours, used, left: used === null || p.fee.budget_hours === null ? null : sub(p.fee.budget_hours, used), booked: p.planned.hours },
    cost: { labour, expenses: p.expenses.cost, actual, planned, plannedVariance: planned === null || actual === null ? null : sub(planned, actual), remainingAllocated, toComplete, toCompleteSource, final },
    earned: { value: earned, source, capped },
    profitToDate: earned === null || actual === null ? null : sub(earned, actual),
    forecast: { income, profit, margin },
    billing: { draftsNet: add(p.drafts.time, p.drafts.fees, p.drafts.expenses), draftsVat: p.drafts.vat, netIssuedFee, netIssuedRecharges: p.issued.net_expenses,
      vatIssued: sub(p.issued.gross, add(netIssuedFee, p.issued.net_expenses)), grossIssued: p.issued.gross, received: p.issued.received, outstanding: p.issued.outstanding, overdue: p.issued.overdue, notYetDue: sub(p.issued.outstanding, p.issued.overdue) },
    wip: diff === null ? null : Math.max(0, diff), overbilled: diff === null ? null : Math.max(0, -diff),
    flags: { blockedHours: p.planned.blocked_hours, blockedCost: p.planned.blocked_cost, uncountedExtra },
    risks, missing,
  };
}

const ukDate = (d: string) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : d);

/** A total over the projects where the figure is known. `unknown` counts the rest, which are never treated as zero. */
export interface Known { total: number; known: number; unknown: number }
/**
 * How a total is shown. Complete: the amount (a true nought stays £0.00). Any project unknown: "Withheld", with the known part
 * named beside it as a part, never offered as the total.
 */
export function shownTotal(k: Known, things = "projects"): { value: string; note: string | null; complete: boolean } {
  if (k.unknown === 0) return { value: gbp(k.total), note: null, complete: true };
  const all = k.known + k.unknown;
  return { value: "Withheld", complete: false, note: k.known === 0 ? `Unknown for ${all === 1 ? `the one ${things.replace(/s$/, "")}` : `all ${all} ${things}`}` : `${gbp(k.total)} known for ${k.known} of ${all} ${things}; ${k.unknown} unknown, not included` };
}
/** A forecast figure as a total: complete only when no project was left out for a missing input. */
export const forecastKnown = (f: Portfolio["forecast"], pick: "income" | "finalCost" | "profit"): Known => ({ total: f[pick] ?? 0, known: f.projects, unknown: f.excluded });
export interface Portfolio {
  projects: number;
  earned: Known; wip: Known; overbilled: Known; actualCost: Known;
  grossIssued: number; received: number; outstanding: number; overdue: number; draftsNet: number;
  /** Forecast over projects with complete inputs only. The margin is total profit over total income, never an average of percentages. */
  /** null when there are projects but none has complete inputs: nothing to add up is not the same as nought. */
  forecast: { projects: number; income: number | null; finalCost: number | null; profit: number | null; margin: number | null; excluded: number };
  highRisk: number;
  /** Bookings from today on closure or leave days, and agreed charges for extra work that no earned figure includes. */
  blocked: { projects: number; hours: number }; uncountedExtra: { projects: number; count: number; amount: number };
  warnings: string[];
}
export function portfolio(rows: readonly { facts: ProjectFacts; fin: ProjectFinancials }[], unlinked: FinancialFacts["unlinked"]): Portfolio {
  const known = (pick: (f: ProjectFinancials) => number | null) => { const v = rows.map((r) => pick(r.fin)); const got = v.filter((x): x is number => x !== null); return { total: add(...got), known: got.length, unknown: v.length - got.length }; };
  const tot = (pick: (f: ProjectFinancials) => number) => add(...rows.map((r) => pick(r.fin)));
  const full = rows.filter((r) => r.fin.forecast.profit !== null && r.fin.forecast.income !== null && r.fin.cost.final !== null);
  const income = add(...full.map((r) => r.fin.forecast.income ?? 0)), finalCost = add(...full.map((r) => r.fin.cost.final ?? 0)), profit = sub(income, finalCost);
  const earned = known((f) => f.earned.value), wip = known((f) => f.wip), actualCost = known((f) => f.cost.actual), excluded = rows.length - full.length;
  const warnings: string[] = [];
  if (excluded > 0) warnings.push(`${excluded} of ${rows.length} ${rows.length === 1 ? "project" : "projects"} ${excluded === 1 ? "is" : "are"} left out of forecast profit and margin because an input is missing. Open ${excluded === 1 ? "it" : "each"} to see what.`);
  if (earned.unknown > 0) warnings.push(`Earned value and WIP are unknown for ${earned.unknown} ${earned.unknown === 1 ? "project" : "projects"}, so those totals are incomplete.`);
  if (actualCost.unknown > 0) warnings.push(`Cost so far is unknown for ${actualCost.unknown} ${actualCost.unknown === 1 ? "project" : "projects"}.`);
  const blockedRows = rows.filter((r) => r.fin.flags.blockedHours > 0), extraRows = rows.filter((r) => r.fin.flags.uncountedExtra);
  const blocked = { projects: blockedRows.length, hours: add(...blockedRows.map((r) => r.fin.flags.blockedHours)) };
  const uncountedExtra = { projects: extraRows.length, count: extraRows.reduce((n, r) => n + (r.fin.flags.uncountedExtra?.count ?? 0), 0), amount: add(...extraRows.map((r) => r.fin.flags.uncountedExtra?.amount ?? 0)) };
  if (blocked.projects > 0) warnings.push(`${hrs(blocked.hours)} of planner bookings on ${blocked.projects} ${blocked.projects === 1 ? "project" : "projects"} fall on closure days or approved leave. They are still in the cost of bookings until moved in the Planner.`);
  if (uncountedExtra.count > 0) warnings.push(`${gbp(uncountedExtra.amount)} of agreed charges for approved extra work on ${uncountedExtra.projects} ${uncountedExtra.projects === 1 ? "project" : "projects"} is in no earned or WIP figure, because nothing records progress on it.`);
  if (unlinked.count > 0) warnings.push(`${unlinked.count} ${unlinked.count === 1 ? "invoice" : "invoices"} recorded by hand (${gbp(unlinked.gross)} incl. VAT, ${gbp(unlinked.outstanding)} outstanding) ${unlinked.count === 1 ? "has" : "have"} no draft behind ${unlinked.count === 1 ? "it" : "them"}, so ${unlinked.count === 1 ? "it belongs" : "they belong"} to no project and ${unlinked.count === 1 ? "is" : "are"} left out of every project figure here.`);
  const none = rows.length > 0 && full.length === 0;
  return { projects: rows.length, earned, wip, overbilled: known((f) => f.overbilled), actualCost, grossIssued: tot((f) => f.billing.grossIssued), received: tot((f) => f.billing.received),
    outstanding: tot((f) => f.billing.outstanding), overdue: tot((f) => f.billing.overdue), draftsNet: tot((f) => f.billing.draftsNet),
    forecast: { projects: full.length, income: none ? null : income, finalCost: none ? null : finalCost, profit: none ? null : profit, margin: full.length && income > 0 ? profit / income : null, excluded }, highRisk: rows.filter((r) => r.fin.risks.some((k) => k.level === "high")).length, blocked, uncountedExtra, warnings };
}

export const percent = (v: number | null): string => (v === null ? "Withheld" : `${(Math.round(v * 1000) / 10).toLocaleString("en-GB")}%`);

/** 45, 45.5, 45.25 or 45%: digits, up to two decimals, one optional % at the end. */
const PERCENT_INPUT = /^\d{1,3}(\.\d{1,2})?%?$/;
/** 1250, 1,250, 12.50 or £1,250.00: one optional £ at the start, commas only every three digits, pence as exactly two digits. */
const POUNDS_INPUT = /^£?([1-9]\d{0,2}(,\d{3})+|\d+)(\.\d{2})?$/;
export interface EstimateForm { progress: string; cost: string; asAt: string; note: string }
/** Saved money reopens in the same strict two-decimal shape the input accepts; blank stays blank. */
export const estimateCostInput = (value: number | null | undefined): string => value?.toFixed(2) ?? "";
/** Checks the two figures only a person can state. Either may be left empty; an empty box clears that figure. */
export function checkEstimate(f: EstimateForm, today: string): { errors: Partial<Record<keyof EstimateForm, string>>; data: { progress_percent: number | null; cost_to_complete: number | null; as_at: string; note: string } | null } {
  const errors: Partial<Record<keyof EstimateForm, string>> = {};
  // Only spaces around the entry are ignored. Each box takes its own unit: % on progress, £ on cost, each once and in its place.
  const num = (raw: string, shape: RegExp, max: number, key: "progress" | "cost", msg: string): number | null => {
    const s = raw.trim();
    if (s === "") return null;
    const n = shape.test(s) ? Number(s.replace(/[£,%]/g, "")) : NaN;
    if (!Number.isFinite(n) || n > max) { errors[key] = msg; return null; }
    return n;
  };
  const progress = num(f.progress, PERCENT_INPUT, 100, "progress", "Enter a percentage from 0 to 100, with up to 2 decimal places, such as 45 or 45.5. No £ sign or commas.");
  const cost = num(f.cost, POUNDS_INPUT, 999_999_999.99, "cost", "Enter an amount of 0 or more in pounds, such as 1,250 or 12.50. Pence need two digits, and commas go every three digits.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.asAt)) errors.asAt = "Choose the date this estimate is as at."; else if (f.asAt > today) errors.asAt = "The date can't be in the future.";
  if (f.note.length > 500) errors.note = "Keep the note to 500 characters.";
  return Object.keys(errors).length ? { errors, data: null } : { errors, data: { progress_percent: progress, cost_to_complete: cost, as_at: f.asAt, note: f.note.trim() } };
}
