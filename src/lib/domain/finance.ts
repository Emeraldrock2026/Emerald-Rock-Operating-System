import { isDateOnly, type DateOnly } from "./dates";
import { hoursPosition, type HoursPosition } from "./hours-review";

/**
 * Finance, first slice: effective-dated employee cost and charge-out rates, and project fee performance.
 * Every figure comes from what an Owner/Admin has entered and from APPROVED time. Nothing is assumed: no statutory
 * rates, no default salary, no default productive hours. A missing value is "not set", never zero.
 * The database (`finance_admin()`, `set_employee_rate()`, `project_fee_performance()`) is the source of truth.
 */
export interface EmployeeRate {
  id: string;
  employee_id: string;
  effective_from: DateOnly;
  annual_salary: number;
  employer_ni: number;
  employer_pension: number;
  other_costs: number;
  annual_productive_hours: number;
  /** Hourly, excluding VAT. */
  charge_out_rate: number;
  annual_cost: number;
  loaded_hourly_rate: number;
  note: string;
  version: number;
}

export interface RateInput {
  effective_from: DateOnly;
  annual_salary: number;
  employer_ni: number;
  employer_pension: number;
  other_costs: number;
  annual_productive_hours: number;
  charge_out_rate: number;
  note: string;
}

export type RateForm = Record<keyof RateInput, string>;
export const EMPTY_RATE_FORM: RateForm = { effective_from: "", annual_salary: "", employer_ni: "", employer_pension: "", other_costs: "", annual_productive_hours: "", charge_out_rate: "", note: "" };

const round2 = (n: number) => Math.round(n * 100) / 100;
const round1 = (n: number) => Math.round(n * 10) / 10;

const AMOUNTS: readonly { key: "annual_salary" | "employer_ni" | "employer_pension" | "other_costs" | "charge_out_rate"; label: string; max: number }[] = [
  { key: "annual_salary", label: "Annual salary", max: 9_999_999.99 },
  { key: "employer_ni", label: "Employer NI", max: 9_999_999.99 },
  { key: "employer_pension", label: "Employer pension", max: 9_999_999.99 },
  { key: "other_costs", label: "Benefits and other costs", max: 9_999_999.99 },
  { key: "charge_out_rate", label: "Charge-out rate", max: 99_999.99 },
];

/** A typed amount: £ and commas allowed, up to 2 decimal places, never negative. null = not a usable number. */
function amount(raw: string): number | null {
  const s = raw.replace(/[£,\s]/g, "");
  return /^\d+(\.\d{1,2})?$/.test(s) ? Number(s) : null;
}

/**
 * Checks the rate form. Every amount must be typed, including 0 where there is no cost, so nothing is assumed.
 * Mirrors the database checks in set_employee_rate().
 */
export function parseRateForm(form: RateForm): { value: RateInput | null; errors: Partial<Record<keyof RateForm, string>> } {
  const errors: Partial<Record<keyof RateForm, string>> = {};
  if (!isDateOnly(form.effective_from)) errors.effective_from = "Choose the date this rate starts.";
  const nums: Partial<Record<keyof RateInput, number>> = {};
  for (const a of AMOUNTS) {
    const raw = form[a.key];
    if (raw.trim() === "") { errors[a.key] = `Enter ${a.label.toLowerCase()}. Use 0 if there is none.`; continue; }
    const n = amount(raw);
    if (n === null) errors[a.key] = `${a.label} must be 0 or more, with up to 2 decimal places.`;
    else if (n > a.max) errors[a.key] = `${a.label} is too large.`;
    else nums[a.key] = n;
  }
  const hours = form.annual_productive_hours.trim() === "" ? null : amount(form.annual_productive_hours);
  if (form.annual_productive_hours.trim() === "") errors.annual_productive_hours = "Enter the productive hours in a year.";
  else if (hours === null || hours <= 0) errors.annual_productive_hours = "Annual productive hours must be more than 0.";
  else if (hours > 8784) errors.annual_productive_hours = "A year has no more than 8,784 hours.";
  const note = form.note.trim();
  if (note.length > 500) errors.note = "Keep the note to 500 characters.";
  if (Object.keys(errors).length) return { value: null, errors };
  return {
    value: {
      effective_from: form.effective_from as DateOnly, annual_salary: nums.annual_salary!, employer_ni: nums.employer_ni!, employer_pension: nums.employer_pension!,
      other_costs: nums.other_costs!, annual_productive_hours: hours!, charge_out_rate: nums.charge_out_rate!, note,
    },
    errors,
  };
}

/** What the form would produce, shown while typing. null until every part is a usable number. */
export function previewDerived(form: RateForm): { annualCost: number; loadedHourly: number } | null {
  const parts = [form.annual_salary, form.employer_ni, form.employer_pension, form.other_costs].map(amount);
  const hours = amount(form.annual_productive_hours);
  if (parts.some((p) => p === null) || hours === null || hours <= 0) return null;
  return rateDerived({ annual_salary: parts[0]!, employer_ni: parts[1]!, employer_pension: parts[2]!, other_costs: parts[3]!, annual_productive_hours: hours });
}

/** Annual cost = salary + employer NI + employer pension + benefits/other. Loaded hourly rate = annual cost ÷ productive hours. */
export function rateDerived(r: Pick<RateInput, "annual_salary" | "employer_ni" | "employer_pension" | "other_costs" | "annual_productive_hours">): { annualCost: number; loadedHourly: number } {
  const annualCost = round2(r.annual_salary + r.employer_ni + r.employer_pension + r.other_costs);
  return { annualCost, loadedHourly: Math.round((annualCost / r.annual_productive_hours) * 10_000) / 10_000 };
}

/** One person's rate in force on a date: the latest one starting on or before it. null = no rate for that day. */
export function rateOn<T extends Pick<EmployeeRate, "effective_from">>(rates: readonly T[], date: DateOnly): T | null {
  let best: T | null = null;
  for (const r of rates) if (r.effective_from <= date && (!best || r.effective_from > best.effective_from)) best = r;
  return best;
}

export interface RateSummary<T> { current: T | null; next: T | null; all: T[] }

/** One person's rates, newest first, with today's rate and the next one due to start. */
export function rateSummary<T extends Pick<EmployeeRate, "effective_from">>(rates: readonly T[], today: DateOnly): RateSummary<T> {
  const all = [...rates].sort((a, b) => (a.effective_from < b.effective_from ? 1 : a.effective_from > b.effective_from ? -1 : 0));
  const upcoming = all.filter((r) => r.effective_from > today);
  return { current: rateOn(all, today), next: upcoming.length ? upcoming[upcoming.length - 1]! : null, all };
}

export const formFromRate = (r: EmployeeRate, keepDate: boolean): RateForm => ({
  effective_from: keepDate ? r.effective_from : "", annual_salary: String(r.annual_salary), employer_ni: String(r.employer_ni), employer_pension: String(r.employer_pension),
  other_costs: String(r.other_costs), annual_productive_hours: String(r.annual_productive_hours), charge_out_rate: String(r.charge_out_rate), note: keepDate ? r.note : "",
});

/* ---------- Project fee performance ---------- */

/** One project from project_fee_performance(). null always means "not available", never zero. */
export interface FeePerformanceRow {
  project_id: string;
  project_reference: string;
  project_name: string;
  project_status: string;
  agreed_fee: number | null;
  budget_hours: number | null;
  /** false = Timesheets is switched off: every hours and money figure below is null. */
  time_enabled: boolean;
  approved_chargeable: number | null;
  approved_non_chargeable: number | null;
  approved_hours: number | null;
  /** Approved chargeable hours × the charge-out rate on the day worked. null while any of those hours has no rate. */
  chargeable_value: number | null;
  /** ALL approved project hours × the loaded hourly rate on the day worked. null while any hour has no rate. */
  labour_cost: number | null;
  contribution: number | null;
  unrated_chargeable_hours: number | null;
  unrated_hours: number | null;
  unrated_people: number | null;
  first_approved_date: DateOnly | null;
  last_approved_date: DateOnly | null;
}

export type FeeState = "not_set" | "zero" | "within" | "over";
export interface FeePosition {
  state: FeeState;
  /** Agreed fee minus chargeable value; negative when the value of the time is above the fee. */
  remaining: number | null;
  /** Chargeable value as a percentage of the agreed fee; null when there is no fee to divide by. */
  usedPct: number | null;
}

/** Why a money figure is missing: Timesheets off, or some approved hours have no rate for the day worked. */
export type MoneyState = "ok" | "time_off" | "missing_rates";

export interface FeePerformance {
  time: "off" | "none" | "recorded";
  hours: HoursPosition | null;
  value: MoneyState;
  cost: MoneyState;
  fee: FeePosition | null;
  /** Indicative contribution as a percentage of chargeable value; null when there is no value to divide by. */
  contributionPct: number | null;
}

export function feePosition(fee: number | null, value: number): FeePosition {
  if (fee === null) return { state: "not_set", remaining: null, usedPct: null };
  const remaining = round2(fee - value);
  if (fee === 0) return { state: remaining < 0 ? "over" : "zero", remaining, usedPct: null };
  return { state: remaining < 0 ? "over" : "within", remaining, usedPct: round1((value / fee) * 100) };
}

export function feePerformance(r: FeePerformanceRow): FeePerformance {
  if (!r.time_enabled || r.approved_hours === null) return { time: "off", hours: null, value: "time_off", cost: "time_off", fee: null, contributionPct: null };
  const value: MoneyState = r.chargeable_value === null ? "missing_rates" : "ok";
  const cost: MoneyState = r.labour_cost === null || r.contribution === null ? "missing_rates" : "ok";
  return {
    time: r.approved_hours > 0 ? "recorded" : "none",
    hours: hoursPosition(r.budget_hours, r.approved_hours),
    value, cost,
    fee: r.chargeable_value === null ? null : feePosition(r.agreed_fee, r.chargeable_value),
    contributionPct: r.contribution !== null && r.chargeable_value !== null && r.chargeable_value > 0 ? round1((r.contribution / r.chargeable_value) * 100) : null,
  };
}

export interface PerformanceTotals {
  projects: number;
  /** null when Timesheets is off. */
  approvedHours: number | null;
  /** Money totals are null unless EVERY project listed has a complete figure, so a total is never understated. */
  chargeableValue: number | null;
  labourCost: number | null;
  contribution: number | null;
  contributionPct: number | null;
  /** Projects whose money figures are withheld because some hours have no rate. */
  incompleteProjects: number;
  unratedHours: number;
}

export function performanceTotals(rows: readonly FeePerformanceRow[]): PerformanceTotals {
  const timeOn = rows.length > 0 && rows.every((r) => r.time_enabled && r.approved_hours !== null);
  const sum = (pick: (r: FeePerformanceRow) => number | null): number | null => {
    if (!timeOn) return null;
    let total = 0;
    for (const r of rows) { const v = pick(r); if (v === null) return null; total += v; }
    return round2(total);
  };
  const chargeableValue = sum((r) => r.chargeable_value);
  const contribution = sum((r) => r.contribution);
  return {
    projects: rows.length,
    approvedHours: sum((r) => r.approved_hours),
    chargeableValue,
    labourCost: sum((r) => r.labour_cost),
    contribution,
    contributionPct: contribution !== null && chargeableValue !== null && chargeableValue > 0 ? round1((contribution / chargeableValue) * 100) : null,
    incompleteProjects: rows.filter((r) => r.time_enabled && (r.chargeable_value === null || r.labour_cost === null)).length,
    unratedHours: round2(rows.reduce((s, r) => s + (r.unrated_hours ?? 0), 0)),
  };
}
