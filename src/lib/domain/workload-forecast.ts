import { roundHours } from "./capacity";
import { addDays, formatDateGB, weekdayIndex, type DateOnly } from "./dates";
import { addMonths, monthKey, monthLabel, monthStart } from "./finance-forecast";
import { isOpenStage, type Opportunity } from "./opportunities";

/**
 * Six-month workload forecast: working capacity and booked hours (from the database, as totals) set against the delivery hours
 * and fees of open opportunities. Opportunity figures are the ones on the opportunity; nothing is taken from proposal revisions.
 * An opportunity's hours and fee are spread evenly over the weekdays (Monday to Friday) of its whole delivery interval, and only
 * the part inside each period is counted. Won, lost and no-bid opportunities are left out: won work is already a project.
 * Unknown inputs are never treated as zero; they are counted and named. This is workload, not invoicing or revenue.
 */
export interface Period { month: string; from: DateOnly; to: DateOnly; label: string; partial: boolean }

const lastOfMonth = (key: string): DateOnly => addDays(monthStart(addMonths(key, 1)), -1);
/** Six periods from today: the rest of this month, then five whole months. */
export function forecastPeriods(today: DateOnly): Period[] {
  return Array.from({ length: 6 }, (_, i) => {
    const month = addMonths(monthKey(today), i), first = monthStart(month), from = i === 0 ? today : first, to = lastOfMonth(month), partial = from !== first;
    return { month, from, to, partial, label: partial ? `${monthLabel(month)} (from ${formatDateGB(from)})` : monthLabel(month) };
  });
}

const dayNumber = (d: DateOnly) => Math.round(Date.parse(`${d}T00:00:00Z`) / 86_400_000);
/** Mondays to Fridays from `from` to `to`, both included. 0 when the range is empty. */
export function weekdaysBetween(from: DateOnly, to: DateOnly): number {
  const n = dayNumber(to) - dayNumber(from) + 1;
  if (!(n > 0)) return 0;
  const start = weekdayIndex(from); // 0 = Monday
  let count = Math.floor(n / 7) * 5;
  for (let i = 0; i < n % 7; i++) if ((start + i) % 7 < 5) count += 1;
  return count;
}

export type MissingInput = "dates" | "hours" | "fee" | "probability";
export const MISSING_LABEL: Record<MissingInput, string> = { dates: "Delivery dates", hours: "Estimated hours", fee: "Fee", probability: "Win probability" };

export interface Spread {
  id: string;
  /** Null when the delivery dates are missing, the wrong way round or cover no weekday: the work can't be placed in any month. */
  shares: number[] | null;
  /** Share of the work that falls before today, and after the last period. */
  before: number; after: number;
  missing: MissingInput[];
}

/** Where an open opportunity's work falls: the share of its weekdays in each period. */
export function spreadOpportunity(o: Pick<Opportunity, "id" | "delivery_start" | "delivery_end" | "fee" | "estimated_hours" | "win_probability">, periods: readonly Period[]): Spread {
  const missing: MissingInput[] = [];
  const s = o.delivery_start, e = o.delivery_end;
  const total = s && e && e >= s ? weekdaysBetween(s, e) : 0;
  if (!s || !e || total === 0) missing.push("dates");
  if (o.estimated_hours === null) missing.push("hours");
  if (o.fee === null) missing.push("fee");
  if (o.win_probability === null) missing.push("probability");
  const first = periods[0], last = periods[periods.length - 1];
  if (!s || !e || total === 0 || !first || !last) return { id: o.id, shares: null, before: 0, after: 0, missing };
  const overlap = (from: DateOnly, to: DateOnly) => { const a = s > from ? s : from, b = e < to ? e : to; return b >= a ? weekdaysBetween(a, b) / total : 0; };
  return { id: o.id, shares: periods.map((p) => overlap(p.from, p.to)), before: s < first.from ? overlap(s, addDays(first.from, -1)) : 0, after: e > last.to ? overlap(addDays(last.to, 1), e) : 0, missing };
}

export interface Demand {
  /** Probability-weighted hours and fee excluding VAT, and the same if every open opportunity were won. */
  weightedHours: number; allWonHours: number; weightedFee: number; allWonFee: number;
  /** Opportunities with work in this period, and how many of those are left out of each figure because an input is missing. */
  count: number; hoursUnknown: number; feeUnknown: number; probabilityUnknown: number;
}
const noDemand = (): Demand => ({ weightedHours: 0, allWonHours: 0, weightedFee: 0, allWonFee: 0, count: 0, hoursUnknown: 0, feeUnknown: 0, probabilityUnknown: 0 });

export interface OpportunityRow { opportunity: Opportunity; spread: Spread; /** Share of the work inside the six periods. */ inWindow: number | null; weightedHours: number | null; weightedFee: number | null }
export interface PipelineDemand { periods: Demand[]; total: Demand; rows: OpportunityRow[]; open: number; undated: number; outside: number; excluded: { won: number; lost: number; no_bid: number } }

/** Open opportunities only, spread over the periods. Closed ones are counted so the page can say they are left out. */
export function pipelineDemand(list: readonly Opportunity[], periods: readonly Period[]): PipelineDemand {
  const out: PipelineDemand = { periods: periods.map(noDemand), total: noDemand(), rows: [], open: 0, undated: 0, outside: 0, excluded: { won: 0, lost: 0, no_bid: 0 } };
  for (const o of list) {
    if (!isOpenStage(o.stage)) { out.excluded[o.stage] += 1; continue; }
    out.open += 1;
    const spread = spreadOpportunity(o, periods);
    const inWindow = spread.shares ? spread.shares.reduce((a, b) => a + b, 0) : null;
    const p = o.win_probability === null ? null : o.win_probability / 100;
    out.rows.push({ opportunity: o, spread, inWindow,
      weightedHours: inWindow !== null && o.estimated_hours !== null && p !== null ? roundHours(o.estimated_hours * inWindow * p) : null,
      weightedFee: inWindow !== null && o.fee !== null && p !== null ? o.fee * inWindow * p : null });
    if (!spread.shares) { out.undated += 1; continue; }
    if (inWindow === 0) { out.outside += 1; continue; }
    const add = (d: Demand, share: number) => {
      d.count += 1;
      if (o.estimated_hours === null) d.hoursUnknown += 1; else { d.allWonHours += o.estimated_hours * share; if (p !== null) d.weightedHours += o.estimated_hours * share * p; }
      if (o.fee === null) d.feeUnknown += 1; else { d.allWonFee += o.fee * share; if (p !== null) d.weightedFee += o.fee * share * p; }
      if (p === null) d.probabilityUnknown += 1;
    };
    spread.shares.forEach((share, i) => { const d = out.periods[i]; if (d && share > 0) add(d, share); });
    add(out.total, inWindow ?? 0);
  }
  for (const d of [...out.periods, out.total]) { d.weightedHours = roundHours(d.weightedHours); d.allWonHours = roundHours(d.allWonHours); d.weightedFee = Math.round(d.weightedFee * 100) / 100; d.allWonFee = Math.round(d.allWonFee * 100) / 100; }
  // Those needing attention first, then by start of delivery.
  out.rows.sort((a, b) => Number(b.spread.shares === null) - Number(a.spread.shares === null) || b.spread.missing.length - a.spread.missing.length || (a.opportunity.delivery_start ?? "9999").localeCompare(b.opportunity.delivery_start ?? "9999") || a.opportunity.title.localeCompare(b.opportunity.title));
  return out;
}

/** One period's capacity and bookings as the database totals them. Null where Resource Planning is switched off. */
export interface CapacityMonth {
  month: string; from: DateOnly; to: DateOnly; pattern_hours: number | null; closure_hours: number | null; leave_hours: number | null; capacity_hours: number | null;
  people_without_pattern: number | null; booked_hours: number | null; clash_hours: number | null; inactive_hours: number | null;
}
export interface SecuredProject { id: string; reference: string; name: string; status: string; budget_hours: number | null; worked_hours: number | null; booked_hours: number | null; unallocated_hours: number | null }
export interface WorkloadData {
  today: DateOnly; to: DateOnly; planning_on: boolean; timesheets_on: boolean; people: number; months: CapacityMonth[];
  secured: { projects: number; without_budget: number; unallocated_hours: number; list: SecuredProject[] };
}

export interface MonthView {
  period: Period; capacity: number | null; booked: number | null;
  /** Capacity less booked hours. Negative when more is booked than there is capacity. */
  remaining: number | null;
  demand: Demand;
  /** Remaining hours after the weighted opportunity hours, and after every open opportunity. Null when capacity is unknown. */
  afterWeighted: number | null; afterAllWon: number | null;
  closure: number | null; leave: number | null; clash: number | null; inactive: number | null; withoutPattern: number | null;
}

/** Capacity, bookings and opportunity demand side by side, period by period. */
export function monthViews(data: WorkloadData, demand: PipelineDemand, periods: readonly Period[]): MonthView[] {
  return periods.map((period, i) => {
    const m = data.months.find((x) => x.month === period.month) ?? null;
    const d = demand.periods[i] ?? noDemand();
    const capacity = m?.capacity_hours ?? null, booked = m?.booked_hours ?? null;
    const remaining = capacity !== null && booked !== null ? roundHours(capacity - booked) : null;
    return { period, capacity, booked, remaining, demand: d, afterWeighted: remaining === null ? null : roundHours(remaining - d.weightedHours), afterAllWon: remaining === null ? null : roundHours(remaining - d.allWonHours),
      closure: m?.closure_hours ?? null, leave: m?.leave_hours ?? null, clash: m?.clash_hours ?? null, inactive: m?.inactive_hours ?? null, withoutPattern: m?.people_without_pattern ?? null };
  });
}

/** Plain statements of what the forecast doesn't know, so no figure is read as complete when it isn't. */
export function forecastFlags(data: WorkloadData, demand: PipelineDemand, views: readonly MonthView[]): string[] {
  const out: string[] = [];
  const s = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  if (!data.planning_on) out.push("Resource Planning is switched off, so working capacity and booked hours aren't available. Only the opportunity figures are shown.");
  else {
    if (data.people === 0) out.push("There are no active people, so there is no working capacity to compare against.");
    const noPattern = Math.max(0, ...views.map((v) => v.withoutPattern ?? 0));
    if (noPattern > 0) out.push(`${s(noPattern, "active person has", "active people have")} no working pattern for some or all of this period. Their hours are not in the capacity.`);
    const clash = roundHours(views.reduce((a, v) => a + (v.clash ?? 0), 0));
    if (clash > 0) out.push(`${formatHours(clash)} booked on leave or closure days is not counted as booked, because nobody is available to do it. It needs moving in the planner.`);
    const inactive = roundHours(views.reduce((a, v) => a + (v.inactive ?? 0), 0));
    if (inactive > 0) out.push(`${formatHours(inactive)} is booked to people who are no longer active. It is not counted.`);
  }
  if (demand.undated > 0) out.push(`${s(demand.undated, "open opportunity has", "open opportunities have")} no usable delivery dates, so ${demand.undated === 1 ? "it isn't" : "they aren't"} placed in any month.`);
  if (demand.total.hoursUnknown > 0) out.push(`${s(demand.total.hoursUnknown, "dated opportunity has", "dated opportunities have")} no estimated hours and ${demand.total.hoursUnknown === 1 ? "is" : "are"} left out of the hours.`);
  if (demand.total.feeUnknown > 0) out.push(`${s(demand.total.feeUnknown, "dated opportunity has", "dated opportunities have")} no fee and ${demand.total.feeUnknown === 1 ? "is" : "are"} left out of the fees.`);
  if (demand.total.probabilityUnknown > 0) out.push(`${s(demand.total.probabilityUnknown, "dated opportunity has", "dated opportunities have")} no win probability. ${demand.total.probabilityUnknown === 1 ? "It is" : "They are"} in the "all won" figures but not the weighted ones.`);
  if (data.secured.without_budget > 0) out.push(`${s(data.secured.without_budget, "live project has", "live projects have")} no budget hours, so any work still to book on ${data.secured.without_budget === 1 ? "it" : "them"} is unknown.`);
  if (!data.timesheets_on) out.push("Timesheets are switched off, so hours already worked can't be taken off project budgets.");
  return out;
}

/** "1,234.5 h": hours to at most two decimal places. */
export const formatHours = (h: number) => `${new Intl.NumberFormat("en-GB", { maximumFractionDigits: 2 }).format(roundHours(h))} h`;
export const formatShare = (share: number) => `${Math.round(share * 100)}%`;

const num = (v: unknown): number | null => (v === null || v === undefined || Number.isNaN(Number(v)) ? null : Number(v));
/** Reads the database reply; null when it isn't in the expected shape. */
export function readWorkload(raw: unknown): WorkloadData | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>, sec = r["secured"] as Record<string, unknown> | null;
  if (typeof r["today"] !== "string" || typeof r["to"] !== "string" || !Array.isArray(r["months"]) || !sec || !Array.isArray(sec["list"])) return null;
  return { today: r["today"], to: r["to"], planning_on: r["planning_on"] === true, timesheets_on: r["timesheets_on"] === true, people: num(r["people"]) ?? 0,
    months: (r["months"] as Record<string, unknown>[]).map((m) => ({ month: String(m["month"]), from: String(m["from"]), to: String(m["to"]), pattern_hours: num(m["pattern_hours"]), closure_hours: num(m["closure_hours"]), leave_hours: num(m["leave_hours"]),
      capacity_hours: num(m["capacity_hours"]), people_without_pattern: num(m["people_without_pattern"]), booked_hours: num(m["booked_hours"]), clash_hours: num(m["clash_hours"]), inactive_hours: num(m["inactive_hours"]) })),
    secured: { projects: num(sec["projects"]) ?? 0, without_budget: num(sec["without_budget"]) ?? 0, unallocated_hours: num(sec["unallocated_hours"]) ?? 0,
      list: (sec["list"] as Record<string, unknown>[]).map((p) => ({ id: String(p["id"]), reference: String(p["reference"] ?? ""), name: String(p["name"] ?? ""), status: String(p["status"] ?? ""), budget_hours: num(p["budget_hours"]),
        worked_hours: num(p["worked_hours"]), booked_hours: num(p["booked_hours"]), unallocated_hours: num(p["unallocated_hours"]) })) } };
}
