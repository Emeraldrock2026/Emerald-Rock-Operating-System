import { isDateOnly, type DateOnly } from "./dates";

/**
 * Hiring scenario: what one extra hire would add to the six-month forecast. Nothing is saved and nothing is assumed:
 * every figure is typed by the Owner/Admin. It uses the forecast's own bases, so the two can be compared:
 *  - cost: annual employment cost spread evenly over the calendar days of the year, from the start date;
 *  - dates: date-only strings in the business's calendar, never earlier than the forecast's "today";
 *  - work: only hours ADDITIONAL to the existing plan, so the forecast's planned work is never counted twice.
 */
export interface HireBaseline {
  /** First day of the month. */
  month: DateOnly;
  /** The forecast's indicative operating surplus. null = withheld. */
  surplus: number | null;
  /** The downside surplus (planned value above fees left excluded). null = withheld or can't be capped. */
  downsideSurplus: number | null;
}

export interface HireInput {
  start: DateOnly;
  /** Salary plus employer costs for a year. */
  annualCost: number;
  /** One-off costs such as recruitment or equipment, charged to the start month. */
  upfront: number;
  /** Hours the person is available in a full month, after leave. */
  monthlyHours: number;
  /** Hourly, excluding VAT. */
  rate: number;
  /** Share of available hours spent on new chargeable work, 0 to 100. */
  utilisationPct: number;
}

export interface HireRow extends HireBaseline {
  /** Additional chargeable hours in the month. */
  hours: number;
  capacity: number;
  value: number;
  cost: number;
  delta: number;
  after: number | null;
  downsideAfter: number | null;
}

export interface HireResult {
  rows: HireRow[];
  hours: number;
  value: number;
  cost: number;
  delta: number;
  /** Chargeable hours needed over the months shown for new work to cover the hire's cost. */
  breakEvenHours: number;
  /** The same as a share of the hire's available hours. Above 100 means it can't be reached at this rate. */
  breakEvenPct: number;
  /** null when any month's baseline surplus is withheld. */
  surplusBefore: number | null;
  surplusAfter: number | null;
  downsideBefore: number | null;
  downsideAfter: number | null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const MAX_MONEY = 100_000_000;
const utc = (d: DateOnly) => Date.parse(`${d}T00:00:00Z`);
const DAY = 86_400_000;

/** Last day of the last month shown, the latest start date the scenario accepts. */
export function lastForecastDay(months: readonly Pick<HireBaseline, "month">[]): DateOnly | null {
  const last = months.reduce<string | null>((a, m) => (a === null || m.month > a ? m.month : a), null);
  if (!last || !isDateOnly(last)) return null;
  const d = new Date(utc(last));
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
}

/**
 * Works the scenario out month by month. Returns null for anything unusable: a start date that isn't a real date,
 * is before `today` or outside the months shown; a zero or negative annual cost, hours or rate; utilisation above 100.
 */
export function hireModel(months: readonly HireBaseline[], x: HireInput, today?: DateOnly): HireResult | null {
  const amounts = [x.annualCost, x.upfront, x.monthlyHours, x.rate, x.utilisationPct];
  if (!isDateOnly(x.start) || (today !== undefined && x.start < today) || !months.some((m) => m.month.slice(0, 7) === x.start.slice(0, 7))) return null;
  if (amounts.some((n) => !Number.isFinite(n) || n < 0 || n > MAX_MONEY)) return null;
  if (x.annualCost <= 0 || x.rate <= 0 || x.monthlyHours <= 0 || x.monthlyHours > 744 || x.utilisationPct > 100) return null;
  const start = utc(x.start);
  const rows = [...months].sort((a, b) => a.month.localeCompare(b.month)).map((m): HireRow => {
    const first = utc(`${m.month.slice(0, 7)}-01`);
    const d = new Date(first);
    const year = d.getUTCFullYear();
    const end = Date.UTC(year, d.getUTCMonth() + 1, 1);
    const days = Math.max(0, end - Math.max(start, first)) / DAY;
    const capacity = (x.monthlyHours * days) / ((end - first) / DAY);
    const daysInYear = (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / DAY;
    const cost = round2((x.annualCost * days) / daysInYear + (start >= first && start < end ? x.upfront : 0));
    const hours = (capacity * x.utilisationPct) / 100;
    const value = round2(hours * x.rate);
    const delta = round2(value - cost);
    return {
      ...m, capacity, hours: round2(hours), value, cost, delta,
      after: m.surplus === null ? null : round2(m.surplus + delta),
      downsideAfter: m.downsideSurplus === null ? null : round2(m.downsideSurplus + delta),
    };
  });
  const total = (pick: (r: HireRow) => number) => rows.reduce((s, r) => s + pick(r), 0);
  const all = (pick: (r: HireRow) => number | null) => (rows.some((r) => pick(r) === null) ? null : round2(total((r) => pick(r) ?? 0)));
  const cost = total((r) => r.cost);
  const breakEvenHours = cost / x.rate;
  return {
    rows, hours: round2(total((r) => r.hours)), value: round2(total((r) => r.value)), cost: round2(cost), delta: round2(total((r) => r.delta)),
    breakEvenHours, breakEvenPct: (100 * breakEvenHours) / total((r) => r.capacity),
    surplusBefore: all((r) => r.surplus), surplusAfter: all((r) => r.after),
    downsideBefore: all((r) => r.downsideSurplus), downsideAfter: all((r) => r.downsideAfter),
  };
}

/* ---------- Form ---------- */

export interface HireForm { start: string; annualCost: string; upfront: string; monthlyHours: string; rate: string; utilisationPct: string }
export const emptyHireForm = (today: DateOnly): HireForm => ({ start: today, annualCost: "", upfront: "", monthlyHours: "", rate: "", utilisationPct: "" });

function typed(raw: string): number | null {
  const s = raw.replace(/[£,%\s]/g, "");
  return /^\d+(\.\d{1,2})?$/.test(s) ? Number(s) : null;
}

/**
 * Checks what has been typed. `complete` is false while any box is empty (no error is shown for an empty box);
 * `value` is set only when every box is filled and usable.
 */
export function parseHireForm(form: HireForm, today: DateOnly, lastDay: DateOnly | null): { value: HireInput | null; complete: boolean; errors: Partial<Record<keyof HireForm, string>> } {
  const errors: Partial<Record<keyof HireForm, string>> = {};
  const complete = Object.values(form).every((v) => v.trim() !== "");
  if (form.start.trim() !== "") {
    if (!isDateOnly(form.start)) errors.start = "Choose a real date.";
    else if (form.start < today) errors.start = "Choose today or a later date.";
    else if (lastDay !== null && form.start > lastDay) errors.start = "Choose a date within the six months shown.";
  }
  const num = (key: Exclude<keyof HireForm, "start">, label: string, rule: (n: number) => string | null): number | null => {
    if (form[key].trim() === "") return null;
    const n = typed(form[key]);
    const problem = n === null ? `${label} must be a number of 0 or more, with up to 2 decimal places.` : n > MAX_MONEY ? `${label} is too large.` : rule(n);
    if (problem) { errors[key] = problem; return null; }
    return n;
  };
  const annualCost = num("annualCost", "Annual employment cost", (n) => (n <= 0 ? "Annual employment cost must be more than 0." : null));
  const upfront = num("upfront", "One-off hiring costs", () => null);
  const monthlyHours = num("monthlyHours", "Available hours", (n) => (n <= 0 ? "Available hours must be more than 0." : n > 744 ? "A month has no more than 744 hours." : null));
  const rate = num("rate", "Charge-out rate", (n) => (n <= 0 ? "Charge-out rate must be more than 0." : null));
  const utilisationPct = num("utilisationPct", "Utilisation", (n) => (n > 100 ? "Utilisation can't be more than 100%." : null));
  if (!complete || Object.keys(errors).length || annualCost === null || upfront === null || monthlyHours === null || rate === null || utilisationPct === null) return { value: null, complete, errors };
  return { value: { start: form.start, annualCost, upfront, monthlyHours, rate, utilisationPct }, complete, errors };
}
