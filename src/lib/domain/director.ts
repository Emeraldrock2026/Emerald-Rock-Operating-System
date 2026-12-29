import { NO_APPROVALS, type ApprovalSummary } from "./approvals";
import type { CashForecast, OpenInvoice } from "./cash-flow";
import { addDays, formatDateGB, type DateOnly } from "./dates";
import { gbp } from "./invoice-money";
import { isOpenStage, keyDates, pipelineSummary, type Opportunity, type PipelineSummary } from "./opportunities";
import type { ProjectFacts, ProjectFinancials } from "./project-financials";
import type { MonthView } from "./workload-forecast";

/**
 * The director's business dashboard on My Business. Nothing is worked out twice: project figures come from projectFinancials() and
 * portfolio(), cash from buildCashForecast(), the pipeline from pipelineSummary(), capacity from monthViews() and utilisation from
 * teamUtilisation(). This file only arranges those results for one screen and states what each headline leaves out.
 * Rules: an unknown figure is null and named, never zero; invoiced amounts are "invoiced" (incl. VAT), never turnover or revenue;
 * secured work and open opportunities are shown side by side and never added, and work that became a project is counted once, as secured.
 */
export interface Row { facts: ProjectFacts; fin: ProjectFinancials }
const P = (n: number) => Math.round(n * 100);
const s = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/* ---------- Remaining secured work ---------- */
export const SECURED_DEFINITION =
  "Revised agreed fee on draft, active and on-hold projects, less what has been earned to date (never less than nothing on a project). Approved variations are in the revised fee once. Pending requests, recharged expenses, VAT and open opportunities are left out.";
const LIVE: ReadonlySet<string> = new Set(["draft", "active", "on_hold"]);
export interface SecuredWork {
  /** Excl. VAT, over the projects where both the fee and the earned value are known. */
  remaining: number; fee: number; earned: number; counted: number;
  live: number; noFee: number; earnedUnknown: number;
}
export function securedWork(rows: readonly Row[]): SecuredWork {
  let remaining = 0, fee = 0, earned = 0, counted = 0, noFee = 0, earnedUnknown = 0, live = 0;
  for (const r of rows) {
    if (!LIVE.has(r.facts.status)) continue;
    live += 1;
    const f = r.fin.fee.revised, e = r.fin.earned.value;
    if (f === null) { noFee += 1; continue; }
    if (e === null) { earnedUnknown += 1; continue; }
    counted += 1; fee += P(f); earned += P(e); remaining += Math.max(0, P(f) - P(e));
  }
  return { remaining: remaining / 100, fee: fee / 100, earned: earned / 100, counted, live, noFee, earnedUnknown };
}

/**
 * The same secured work, split so the headline is not read as all equally firm. Every live project is in exactly one group, so the
 * four add up to securedWork() and nothing is counted twice: on hold; draft (set up, awaiting appointment or start); active with a
 * high risk flagged; active and supported.
 */
export type SecuredGroup = "supported" | "at_risk" | "awaiting" | "on_hold";
export const SECURED_GROUP_LABEL: Record<SecuredGroup, string> = { supported: "Active, Supported", at_risk: "Active, At Risk", awaiting: "Draft, Awaiting Appointment", on_hold: "On Hold" };
export const securedGroup = (r: Row): SecuredGroup | null =>
  !LIVE.has(r.facts.status) ? null : r.facts.status === "on_hold" ? "on_hold" : r.facts.status === "draft" ? "awaiting" : r.fin.risks.some((k) => k.level === "high") ? "at_risk" : "supported";
export function securedSplit(rows: readonly Row[]): Record<SecuredGroup, SecuredWork> {
  const of = (g: SecuredGroup) => securedWork(rows.filter((r) => securedGroup(r) === g));
  return { supported: of("supported"), at_risk: of("at_risk"), awaiting: of("awaiting"), on_hold: of("on_hold") };
}

/* ---------- Projects ranked by risk ---------- */
export type RiskState = "risk" | "watch" | "incomplete" | "clear";
export interface RankedProject extends Row { high: number; watch: number; state: RiskState; headline: string | null }
/** Most at risk first: high risks, then watch items, then missing information, then the thinnest forecast margin. */
export function rankProjects(rows: readonly Row[]): RankedProject[] {
  return rows.map((r): RankedProject => {
    const high = r.fin.risks.filter((k) => k.level === "high").length, watch = r.fin.risks.length - high;
    return { ...r, high, watch, state: high ? "risk" : watch ? "watch" : r.fin.missing.length ? "incomplete" : "clear",
      headline: r.fin.risks.find((k) => k.level === "high")?.text ?? r.fin.risks[0]?.text ?? r.fin.missing[0] ?? null };
  }).sort((a, b) => b.high - a.high || b.watch - a.watch || b.fin.missing.length - a.fin.missing.length
    || (a.fin.forecast.margin ?? Infinity) - (b.fin.forecast.margin ?? Infinity) || a.facts.reference.localeCompare(b.facts.reference));
}

/* ---------- Cash: lowest forecast balance against the reserve ---------- */
export type CashState = "no_balance" | "negative" | "below_reserve" | "no_reserve" | "above_reserve";
export interface CashHeadline {
  state: CashState; balanceToday: number | null; lowest: { amount: number; week: DateOnly; today: boolean } | null;
  reserve: number | null; /** Lowest balance less the reserve; null when either is unknown. */ headroom: number | null;
  firstBelow: DateOnly | null; horizonEnd: DateOnly; missing: string[];
}
export function cashHeadline(f: CashForecast): CashHeadline {
  const missing: string[] = [];
  const lowest = f.lowest ? { amount: f.lowest.closing, week: f.lowest.week, today: f.lowest.today } : null;
  if (f.balanceToday === null) missing.push("No opening bank balance is entered, so the forecast balance and its lowest point are withheld.");
  if (f.reserve === null) missing.push("No cash reserve is set, so the lowest balance is not compared with anything.");
  if (f.undated.length) missing.push(`${s(f.undated.length, "overdue invoice")} (${gbp(f.undatedTotal)}) ${f.undated.length === 1 ? "has" : "have"} no new expected date and ${f.undated.length === 1 ? "is" : "are"} left out of the forecast, not assumed collected.`);
  if (f.lateOutflows.length) missing.push(`${s(f.lateOutflows.length, "planned payment")} (${gbp(f.lateOutflowTotal)}) dated before today ${f.lateOutflows.length === 1 ? "is" : "are"} not marked paid and ${f.lateOutflows.length === 1 ? "is" : "are"} counted in the first week.`);
  if (f.xeroUndated.length) missing.push(`${s(f.xeroUndated.length, "chosen Xero balance")} (${gbp(f.xeroUndatedTotal)}) ${f.xeroUndated.length === 1 ? "is" : "are"} past ${f.xeroUndated.length === 1 ? "its" : "their"} date with no new one and left out.`);
  if (f.xeroExcluded.length) missing.push(`${s(f.xeroExcluded.length, "chosen Xero balance")} ${f.xeroExcluded.length === 1 ? "is" : "are"} not counted; Cash says why.`);
  const headroom = lowest === null || f.reserve === null ? null : (P(lowest.amount) - P(f.reserve)) / 100;
  const state: CashState = f.balanceToday === null || lowest === null ? "no_balance" : lowest.amount < 0 ? "negative" : f.reserve === null ? "no_reserve" : headroom !== null && headroom < 0 ? "below_reserve" : "above_reserve";
  return { state, balanceToday: f.balanceToday, lowest, reserve: f.reserve, headroom, firstBelow: f.firstBelowReserve, horizonEnd: f.horizonEnd, missing };
}

/* ---------- Open opportunities, beside secured work ---------- */
export interface OpenPipeline { summary: PipelineSummary; /** Open opportunities already tied to a project: left out here, because that work is counted as secured. */ alreadyProjects: number; notes: string[] }
export function openPipeline(list: readonly Opportunity[], today: DateOnly): OpenPipeline {
  const dup = list.filter((o) => isOpenStage(o.stage) && o.project_id !== null);
  const summary = pipelineSummary(list.filter((o) => !dup.includes(o)), today);
  const notes: string[] = [];
  if (summary.weightedMissing) notes.push(`${s(summary.weightedMissing, "open opportunity", "open opportunities")} ${summary.weightedMissing === 1 ? "has" : "have"} no fee or no win probability and ${summary.weightedMissing === 1 ? "is" : "are"} left out of the weighted figure.`);
  if (summary.grossMissing) notes.push(`${s(summary.grossMissing, "open opportunity", "open opportunities")} ${summary.grossMissing === 1 ? "has" : "have"} no fee entered.`);
  if (dup.length) notes.push(`${s(dup.length, "open opportunity", "open opportunities")} already ${dup.length === 1 ? "has" : "have"} a project and ${dup.length === 1 ? "is" : "are"} left out, so the work is not counted twice.`);
  return { summary, alreadyProjects: dup.length, notes };
}

/* ---------- Forward capacity over the six forecast periods ---------- */
export interface CapacityAhead {
  from: DateOnly; to: DateOnly;
  /** Hours; null when Resource Planning is off or a period's figure is unknown. */
  capacity: number | null; booked: number | null; remaining: number | null; afterWeighted: number | null;
  weightedHours: number; hoursUnknown: number; clash: number | null; withoutPattern: number;
  /** Periods where more is booked than there is capacity. */
  short: string[];
}
/** `weighted` is the pipeline's own total of weighted hours in the window; without it the periods are added up, which can drift by a rounding step. */
export function capacityAhead(views: readonly MonthView[], weighted?: number): CapacityAhead | null {
  const first = views[0], last = views[views.length - 1];
  if (!first || !last) return null;
  const tot = (pick: (v: MonthView) => number | null) => (views.some((v) => pick(v) === null) ? null : Math.round(views.reduce((a, v) => a + (pick(v) ?? 0), 0) * 100) / 100);
  const weightedHours = weighted ?? Math.round(views.reduce((a, v) => a + v.demand.weightedHours, 0) * 100) / 100;
  const remaining = tot((v) => v.remaining);
  return { from: first.period.from, to: last.period.to, capacity: tot((v) => v.capacity), booked: tot((v) => v.booked), remaining,
    afterWeighted: remaining === null ? null : Math.round((remaining - weightedHours) * 100) / 100, weightedHours,
    hoursUnknown: Math.max(0, ...views.map((v) => v.demand.hoursUnknown)), clash: tot((v) => v.clash), withoutPattern: Math.max(0, ...views.map((v) => v.withoutPattern ?? 0)),
    short: views.filter((v) => v.remaining !== null && v.remaining < 0).map((v) => v.period.label) };
}

/* ---------- Outstanding approvals ---------- */
export interface Outstanding {
  /** null = not available (module off or the count didn't load); never shown as 0. */
  timesheets: number | null; leave: number | null; expenses: number | null;
  /** Additional scope requests not yet approved: a client decision, listed here so they aren't forgotten. */
  variations: number | null; total: number; partial: boolean;
}
export function outstandingApprovals(summary: ApprovalSummary | null, expenses: number | null, rows: readonly Row[] | null): Outstanding {
  const a = summary ?? NO_APPROVALS;
  const timesheets = summary && a.timeOn ? a.timesheets : null, leave = summary ? a.leave : null;
  const variations = rows ? rows.reduce((n, r) => n + r.fin.fee.pendingCount, 0) : null;
  const parts = [timesheets, leave, expenses, variations];
  return { timesheets, leave, expenses, variations, total: parts.reduce((n: number, v) => n + (v ?? 0), 0), partial: parts.some((v) => v === null) };
}

/* ---------- Upcoming deadlines ---------- */
export const DEADLINE_DAYS = 14;
/** `status` is the project's status; a date on a project that is not draft, active or on hold (or that can't be identified) is not a live deadline. */
export interface ProjectKeyDate { id: string; project_id: string; label: string; due_on: DateOnly; project: string; status: string | null }
export type DeadlineKind = "tender" | "action" | "invoice" | "project";
export const DEADLINE_LABEL: Record<DeadlineKind, string> = { tender: "Tender deadline", action: "Opportunity action", invoice: "Invoice due", project: "Project key date" };
export interface Deadline { key: string; kind: DeadlineKind; date: DateOnly; overdue: boolean; text: string; projectId?: string }
/**
 * Dates someone has to act on from today to 14 days ahead, plus opportunity and project dates already missed. Overdue invoices are
 * left to the cash figures so they aren't shown twice. A source that isn't available is passed as null and simply contributes nothing.
 */
export function upcomingDeadlines(today: DateOnly, opps: readonly Opportunity[] | null, invoices: readonly OpenInvoice[] | null, dates: readonly ProjectKeyDate[] | null, clientName: (id: string) => string = () => ""): { items: Deadline[]; overdue: number; to: DateOnly } {
  const to = addDays(today, DEADLINE_DAYS), items: Deadline[] = [];
  for (const o of opps ?? []) for (const k of keyDates(o)) {
    if (k.date > to) continue;
    const who = clientName(o.client_id);
    items.push({ key: `${o.id}:${k.kind}`, kind: k.kind === "submission" ? "tender" : "action", date: k.date, overdue: k.date < today,
      text: `${o.title}${who ? ` · ${who}` : ""}${k.kind === "action" && o.next_action ? `: ${o.next_action}` : ""}` });
  }
  for (const i of invoices ?? []) if (i.outstanding > 0 && i.due_date >= today && i.due_date <= to)
    items.push({ key: `inv:${i.id}`, kind: "invoice", date: i.due_date, overdue: false, text: `${i.invoice_number} · ${i.client_name}: ${gbp(i.outstanding)} outstanding incl. VAT` });
  for (const d of dates ?? []) if (d.due_on <= to && d.status !== null && LIVE.has(d.status))
    items.push({ key: `kd:${d.id}`, kind: "project", date: d.due_on, overdue: d.due_on < today, text: `${d.project ? `${d.project}: ` : ""}${d.label}`, projectId: d.project_id });
  items.sort((a, b) => a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind) || a.text.localeCompare(b.text));
  return { items, overdue: items.filter((i) => i.overdue).length, to };
}

export const periodText = (from: DateOnly, to: DateOnly) => `${formatDateGB(from)} to ${formatDateGB(to)}`;
