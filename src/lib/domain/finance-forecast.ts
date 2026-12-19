import { isDateOnly, type DateOnly } from "./dates";

/**
 * Finance, second slice: utilisation and the six-month forecast.
 * The database (`finance_utilisation()`, `finance_forecast()`, `set_finance_month_costs()`) does the adding up from real
 * planner allocations, approved time, dated rates and the working calendar. These functions only combine those figures
 * and decide when a total must be withheld. A missing input is never treated as zero, and planned work is never called
 * revenue, an invoice or cash.
 */
const round2 = (n: number) => Math.round(n * 100) / 100;
const round1 = (n: number) => Math.round(n * 10) / 10;

/* ---------- Months ---------- */

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;
export const isMonthKey = (v: unknown): v is string => typeof v === "string" && MONTH.test(v);
/** "2026-12" from any date in that month. */
export const monthKey = (date: DateOnly): string => date.slice(0, 7);
export const monthStart = (key: string): DateOnly => `${key}-01`;
export function addMonths(key: string, n: number): string {
  const m = MONTH.exec(key);
  if (!m) throw new Error(`Invalid month: ${key}`);
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}
/** "December 2026". */
export function monthLabel(key: string): string {
  return new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${key}-01T00:00:00Z`));
}

/** Part as a percentage of whole, to one decimal place. null when the whole is zero or unknown: never a made-up 0%. */
export function pctOf(part: number | null, whole: number | null): number | null {
  if (part === null || whole === null || whole <= 0) return null;
  return round1((part / whole) * 100);
}

/* ---------- Utilisation ---------- */

export interface UtilisationPerson {
  employee_id: string;
  full_name: string;
  job_title: string;
  active: boolean;
  /** Days in the month with no working pattern in force: capacity for those days is unknown, not zero. */
  unknown_days: number;
  pattern_hours: number;
  closure_hours: number;
  /** Approved leave on days that are not already closure days, so nothing is deducted twice. */
  leave_hours: number;
  available: number;
  /** Available hours from the start of the month up to yesterday. */
  available_elapsed: number;
  /** null = the planner is switched off. */
  planned: number | null;
  planned_blocked: number | null;
  overload: number | null;
  free: number | null;
  /** null = Timesheets is switched off. */
  chargeable: number | null;
  non_chargeable: number | null;
  internal: number | null;
  submitted: number | null;
  unsubmitted: number | null;
  weeks_due: number | null;
  weeks_approved: number | null;
  weeks_submitted: number | null;
  weeks_missing: number | null;
}

export interface UtilisationData {
  month_start: DateOnly;
  month_end: DateOnly;
  today: DateOnly;
  /** null when the month has not started yet. */
  elapsed_to: DateOnly | null;
  time_enabled: boolean;
  planner_enabled: boolean;
  people: UtilisationPerson[];
}

export interface PersonUtilisation {
  /** Planned project hours ÷ available hours for the month. */
  plannedPct: number | null;
  /** Approved chargeable hours ÷ available hours up to yesterday. */
  chargeablePct: number | null;
  overloaded: boolean;
  conflicts: boolean;
  awaitingApproval: boolean;
  missingTime: boolean;
  capacityUnknown: boolean;
  noCapacity: boolean;
}

export function personUtilisation(p: UtilisationPerson): PersonUtilisation {
  return {
    plannedPct: pctOf(p.planned, p.available),
    chargeablePct: pctOf(p.chargeable, p.available_elapsed),
    overloaded: (p.overload ?? 0) > 0,
    conflicts: (p.planned_blocked ?? 0) > 0,
    awaitingApproval: (p.weeks_submitted ?? 0) > 0,
    missingTime: (p.weeks_missing ?? 0) > 0,
    capacityUnknown: p.unknown_days > 0,
    noCapacity: p.unknown_days === 0 && p.available === 0,
  };
}

export interface TeamUtilisation {
  people: number;
  available: number;
  availableElapsed: number;
  closureHours: number;
  leaveHours: number;
  planned: number | null;
  free: number | null;
  overload: number | null;
  conflictHours: number | null;
  chargeable: number | null;
  nonChargeable: number | null;
  internal: number | null;
  submitted: number | null;
  unsubmitted: number | null;
  /** Weighted: total planned ÷ total available, so a part-timer does not count the same as a full-timer. */
  plannedPct: number | null;
  /** Weighted: total approved chargeable ÷ total available up to yesterday. */
  chargeablePct: number | null;
  weeksAwaiting: number | null;
  weeksMissing: number | null;
  overloadedPeople: number;
  unknownCapacityPeople: number;
}

const sum = <T,>(rows: readonly T[], pick: (r: T) => number) => round2(rows.reduce((a, r) => a + pick(r), 0));
const sumOrNull = <T,>(rows: readonly T[], pick: (r: T) => number | null) => (rows.some((r) => pick(r) === null) ? null : sum(rows, (r) => pick(r) ?? 0));

export function teamUtilisation(rows: readonly UtilisationPerson[]): TeamUtilisation {
  const available = sum(rows, (r) => r.available);
  const availableElapsed = sum(rows, (r) => r.available_elapsed);
  const planned = sumOrNull(rows, (r) => r.planned);
  const chargeable = sumOrNull(rows, (r) => r.chargeable);
  return {
    people: rows.length, available, availableElapsed,
    closureHours: sum(rows, (r) => r.closure_hours), leaveHours: sum(rows, (r) => r.leave_hours),
    planned, free: sumOrNull(rows, (r) => r.free), overload: sumOrNull(rows, (r) => r.overload), conflictHours: sumOrNull(rows, (r) => r.planned_blocked),
    chargeable, nonChargeable: sumOrNull(rows, (r) => r.non_chargeable), internal: sumOrNull(rows, (r) => r.internal),
    submitted: sumOrNull(rows, (r) => r.submitted), unsubmitted: sumOrNull(rows, (r) => r.unsubmitted),
    plannedPct: pctOf(planned, available), chargeablePct: pctOf(chargeable, availableElapsed),
    weeksAwaiting: sumOrNull(rows, (r) => r.weeks_submitted), weeksMissing: sumOrNull(rows, (r) => r.weeks_missing),
    overloadedPeople: rows.filter((r) => (r.overload ?? 0) > 0).length,
    unknownCapacityPeople: rows.filter((r) => r.unknown_days > 0).length,
  };
}

/* ---------- Forecast ---------- */

export interface ForecastMonthRow {
  month: DateOnly;
  active_people: number;
  /** Active people with no rate in force on any day of the month. */
  uncosted_people: number;
  /** Active people whose first rate starts part-way through the month: costed from that date. */
  part_costed_people: number;
  staff_cost: number;
  /** null = not entered. 0 is a real answer. */
  overheads: number | null;
  other_expenses: number | null;
  costs_note: string;
  costs_version: number | null;
  submitted_hours: number | null;
  unsubmitted_hours: number | null;
  /** Planned hours on past days whose week has no approved timesheet. */
  unconfirmed_planned_hours: number | null;
}

export interface ForecastWorkRow {
  month: DateOnly;
  project_id: string;
  approved_chargeable_hours: number;
  approved_non_chargeable_hours: number;
  approved_value: number;
  approved_unrated_hours: number;
  planned_hours: number;
  planned_value: number;
  planned_unrated_hours: number;
  /** Planned on a closure or approved-leave day: reported, never valued. */
  conflict_hours: number;
}

export interface ForecastProject {
  project_id: string;
  reference: string;
  name: string;
  status: string;
  agreed_fee: number | null;
  /** Approved chargeable value to yesterday, all time. null = Timesheets off. */
  lifetime_value: number | null;
  lifetime_unrated_hours: number | null;
}

export interface ForecastData {
  today: DateOnly;
  from: DateOnly;
  to: DateOnly;
  time_enabled: boolean;
  planner_enabled: boolean;
  months: ForecastMonthRow[];
  work: ForecastWorkRow[];
  projects: ForecastProject[];
}

/** How planned work on a project is treated: an agreed fee above 0 counts; no fee entered is uncertain; a £0 fee is non-billable. */
export type Billing = "fee" | "no_fee" | "zero_fee";
export const billingOf = (fee: number | null): Billing => (fee === null ? "no_fee" : fee > 0 ? "fee" : "zero_fee");

export interface ForecastLine {
  project: ForecastProject;
  billing: Billing;
  approvedHours: number;
  approvedNonChargeableHours: number;
  approvedValue: number;
  plannedHours: number;
  plannedValue: number;
  unratedHours: number;
  conflictHours: number;
  /** Part of this month's planned value that goes beyond the fee left after approved work to date. null = cannot be told. */
  aboveFee: number | null;
}

export type Missing = "rates" | "staff_cost" | "overheads" | "other_expenses";

export interface ForecastMonth {
  month: DateOnly;
  row: ForecastMonthRow;
  lines: ForecastLine[];
  approvedHours: number;
  approvedValue: number;
  plannedHours: number;
  plannedValue: number;
  /** Planned on projects with no agreed fee entered: shown, not counted. */
  uncertainHours: number;
  uncertainValue: number;
  nonBillableHours: number;
  conflictHours: number;
  unratedHours: number;
  /** Approved chargeable value + planned value on fee projects. null while any of those hours has no rate. */
  workValue: number | null;
  aboveFee: number | null;
  /** null while an active person has no rate at all in the month. */
  staffCost: number | null;
  /** Staff cost + overheads + other expenses. null while any is missing. */
  totalCost: number | null;
  /** Work value − total cost. null while any input is missing. */
  surplus: number | null;
  marginPct: number | null;
  missing: Missing[];
  /**
   * Downside view: the work value with planned value above each project's remaining agreed fee left out.
   * null when the work value is withheld or the fee left can't be told for some planned work ("uncapped").
   */
  downsideValue: number | null;
  downsideSurplus: number | null;
  /** Planned fee work whose remaining fee can't be told, so the downside view can't be worked out for this month. */
  uncapped: boolean;
}

/**
 * Builds the month-by-month forecast. Approved work (to yesterday) and planned work (from today) arrive already
 * separated by the database, so nothing is counted twice. Fee risk is worked out project by project, in date order:
 * once planned value passes the fee left after approved work to date, the rest is reported as above the fee.
 */
export function buildForecast(data: ForecastData): ForecastMonth[] {
  const projects = new Map(data.projects.map((p) => [p.project_id, p]));
  const months = [...data.months].sort((a, b) => a.month.localeCompare(b.month));
  const plannedSoFar = new Map<string, number>();
  return months.map((row) => {
    const lines: ForecastLine[] = [];
    for (const w of data.work) {
      if (w.month !== row.month) continue;
      const project = projects.get(w.project_id);
      if (!project) continue;
      const billing = billingOf(project.agreed_fee);
      let aboveFee: number | null = null;
      if (billing === "fee" && project.lifetime_value !== null && (project.lifetime_unrated_hours ?? 0) === 0) {
        const left = Math.max((project.agreed_fee ?? 0) - project.lifetime_value, 0);
        const before = plannedSoFar.get(w.project_id) ?? 0;
        const after = before + w.planned_value;
        plannedSoFar.set(w.project_id, after);
        aboveFee = round2(Math.min(Math.max(after - left, 0), w.planned_value));
      }
      lines.push({
        project, billing, approvedHours: w.approved_chargeable_hours, approvedNonChargeableHours: w.approved_non_chargeable_hours, approvedValue: w.approved_value,
        plannedHours: w.planned_hours, plannedValue: w.planned_value,
        unratedHours: round2(w.approved_unrated_hours + (billing === "fee" ? w.planned_unrated_hours : 0)), conflictHours: w.conflict_hours, aboveFee,
      });
    }
    lines.sort((a, b) => a.project.reference.localeCompare(b.project.reference) || a.project.project_id.localeCompare(b.project.project_id));
    const fee = lines.filter((l) => l.billing === "fee");
    const unratedHours = sum(lines, (l) => l.unratedHours);
    const approvedValue = sum(lines, (l) => l.approvedValue);
    const plannedValue = sum(fee, (l) => l.plannedValue);
    const workValue = unratedHours > 0 ? null : round2(approvedValue + plannedValue);
    const staffCost = row.uncosted_people > 0 ? null : row.staff_cost;
    const missing: Missing[] = [];
    if (unratedHours > 0) missing.push("rates");
    if (staffCost === null) missing.push("staff_cost");
    if (row.overheads === null) missing.push("overheads");
    if (row.other_expenses === null) missing.push("other_expenses");
    const totalCost = staffCost === null || row.overheads === null || row.other_expenses === null ? null : round2(staffCost + row.overheads + row.other_expenses);
    const surplus = workValue === null || totalCost === null ? null : round2(workValue - totalCost);
    const uncapped = fee.some((l) => l.aboveFee === null && l.plannedValue > 0);
    const aboveFee = uncapped ? null : sum(fee, (l) => l.aboveFee ?? 0);
    const downsideValue = workValue === null || aboveFee === null ? null : round2(workValue - aboveFee);
    return {
      month: row.month, row, lines,
      approvedHours: sum(lines, (l) => l.approvedHours), approvedValue,
      plannedHours: sum(fee, (l) => l.plannedHours), plannedValue,
      uncertainHours: sum(lines.filter((l) => l.billing === "no_fee"), (l) => l.plannedHours),
      uncertainValue: sum(lines.filter((l) => l.billing === "no_fee"), (l) => l.plannedValue),
      nonBillableHours: sum(lines.filter((l) => l.billing === "zero_fee"), (l) => l.plannedHours),
      conflictHours: sum(lines, (l) => l.conflictHours), unratedHours, workValue,
      aboveFee, staffCost, totalCost, surplus, marginPct: surplus === null ? null : pctOf(surplus, workValue), missing,
      downsideValue, downsideSurplus: downsideValue === null || totalCost === null ? null : round2(downsideValue - totalCost), uncapped,
    };
  });
}

export interface ForecastTotals {
  workValue: number | null;
  staffCost: number | null;
  /** Overheads + other expenses. */
  businessCosts: number | null;
  surplus: number | null;
  marginPct: number | null;
  aboveFee: number | null;
  uncertainHours: number;
  conflictHours: number;
  /** Months whose surplus is withheld. */
  incompleteMonths: number;
  downsideValue: number | null;
  downsideSurplus: number | null;
  /** Months where the fee left can't be told, so planned work could not be capped. */
  uncappedMonths: number;
  missing: Missing[];
}

/** Totals over the months shown. Any total with a withheld month behind it is withheld too, never shown short. */
export function forecastTotals(months: readonly ForecastMonth[]): ForecastTotals {
  const workValue = sumOrNull(months, (m) => m.workValue);
  const surplus = sumOrNull(months, (m) => m.surplus);
  return {
    workValue, staffCost: sumOrNull(months, (m) => m.staffCost),
    businessCosts: sumOrNull(months, (m) => (m.row.overheads === null || m.row.other_expenses === null ? null : m.row.overheads + m.row.other_expenses)),
    surplus, marginPct: surplus === null ? null : pctOf(surplus, workValue), aboveFee: sumOrNull(months, (m) => m.aboveFee),
    uncertainHours: sum(months, (m) => m.uncertainHours), conflictHours: sum(months, (m) => m.conflictHours),
    incompleteMonths: months.filter((m) => m.surplus === null).length,
    downsideValue: sumOrNull(months, (m) => m.downsideValue), downsideSurplus: sumOrNull(months, (m) => m.downsideSurplus),
    uncappedMonths: months.filter((m) => m.uncapped).length,
    missing: (["rates", "staff_cost", "overheads", "other_expenses"] as const).filter((k) => months.some((m) => m.missing.includes(k))),
  };
}

/* ---------- Monthly business costs form ---------- */

export interface CostsForm { overheads: string; other_expenses: string; note: string }
export interface CostsInput { overheads: number | null; other_expenses: number | null; note: string }
const MAX_COST = 999_999_999.99;

function costAmount(raw: string, label: string): { value: number | null; error?: string } {
  const s = raw.replace(/[£,\s]/g, "");
  if (s === "") return { value: null };
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return { value: null, error: `${label} must be 0 or more, with up to 2 decimal places.` };
  if (Number(s) > MAX_COST) return { value: null, error: `${label} is too large.` };
  return { value: Number(s) };
}

/** A blank box means "not entered" and keeps the month's surplus withheld; 0 must be typed to say there is none. */
export function parseCostsForm(form: CostsForm): { value: CostsInput | null; errors: Partial<Record<keyof CostsForm, string>> } {
  const errors: Partial<Record<keyof CostsForm, string>> = {};
  const overheads = costAmount(form.overheads, "Overheads");
  const other = costAmount(form.other_expenses, "Other expenses");
  if (overheads.error) errors.overheads = overheads.error;
  if (other.error) errors.other_expenses = other.error;
  const note = form.note.trim();
  if (note.length > 500) errors.note = "Keep the note to 500 characters.";
  if (Object.keys(errors).length) return { value: null, errors };
  return { value: { overheads: overheads.value, other_expenses: other.value, note }, errors };
}

export const costsFormFrom = (row: Pick<ForecastMonthRow, "overheads" | "other_expenses" | "costs_note">): CostsForm => ({
  overheads: row.overheads === null ? "" : String(row.overheads), other_expenses: row.other_expenses === null ? "" : String(row.other_expenses), note: row.costs_note,
});

/** The month a link asks for, or the current month when it names none or something unusable. */
export function monthFromSearch(raw: unknown, today: DateOnly): string {
  return isMonthKey(raw) && isDateOnly(monthStart(raw)) ? raw : monthKey(today);
}
