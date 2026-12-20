import { addDays, isDateOnly, type DateOnly } from "./dates";
import type { TimeRule } from "./fees";

/**
 * Invoice preparation for hourly billing. The database (`invoice_eligible()`, `create_invoice_draft()`,
 * `set_invoice_draft_status()`) decides what can be drafted and guards against billing the same hours twice.
 * These functions shape the preview: approved chargeable hours grouped by person and charge rate, valued at the
 * rate in force on the day worked. A missing rate is never filled in; a draft is an internal record, never an
 * invoice that has been sent, posted or paid.
 */
export interface EligibleLine {
  line_id: string;
  employee_id: string;
  employee_name: string;
  work_date: DateOnly;
  hours: number;
  /** Charge-out rate in force on the day worked, excluding VAT. null = no rate for that day. */
  rate: number | null;
  narrative: string;
  /** This entry was on a draft that was exported for Xero (since voided). Check Xero before billing it again. */
  exported_before?: boolean;
  /** Where `rate` comes from. An agreed rate belongs to the project's fee agreement and can't be changed for a draft. */
  rate_basis?: "employee" | "agreed_hourly" | "agreed_day";
  /** The value the database will put on the draft for this entry. Used as given for agreed rates (a day rate is pro-rated from the day rate). */
  value?: number | null;
}

export interface EligibleProject {
  project_id: string;
  reference: string;
  name: string;
  client_id: string | null;
  client_name: string | null;
  agreed_fee: number | null;
  /** Value already on this project's live drafts, all dates. */
  drafted_value: number;
  lines: EligibleLine[];
  /** How this project's time is invoiced under its fee agreement. null/absent = no agreement. */
  time_rule?: TimeRule | null;
}

export interface RateGroup {
  key: string;
  employee_id: string;
  employee_name: string;
  standardRate: number | null;
  /** The rate that will be used: the typed one if given, else the standard one. null = still missing. */
  rate: number | null;
  overridden: boolean;
  lines: number;
  hours: number;
  value: number | null;
  from: DateOnly;
  to: DateOnly;
  error?: string;
  /** The rate is the project's agreed rate: no other rate can be typed. */
  agreed?: boolean;
}

export interface OverridePayload { employee_id: string; standard_rate: number | null; rate: number }

export interface DraftPreview {
  groups: RateGroup[];
  lineCount: number;
  hours: number;
  /** Excluding VAT. null while any hours have no rate or a typed rate is unusable. */
  value: number | null;
  missingHours: number;
  overrides: OverridePayload[];
}

const round2 = (n: number) => Math.round(n * 100) / 100;
/** hours × rate to the penny, halves rounded up, in whole numbers so the preview always matches the database. */
const lineValue = (hours: number, rate: number) => Math.floor((Math.round(hours * 100) * Math.round(rate * 100) + 50) / 100) / 100;
export const groupKey = (employeeId: string, rate: number | null) => `${employeeId}|${rate ?? "none"}`;
const MAX_RATE = 99_999.99;

function typedRate(raw: string): number | null | "bad" {
  const s = raw.replace(/[£,\s]/g, "");
  if (s === "") return null;
  if (!/^\d+(\.\d{1,2})?$/.test(s) || Number(s) > MAX_RATE) return "bad";
  return Number(s);
}

/**
 * Groups a project's eligible hours by person and standard rate, applies any rate typed for this draft, and totals
 * them the way the database will: each time entry's value is rounded to the penny, then added up.
 */
export function previewDraft(lines: readonly EligibleLine[], typed: Readonly<Record<string, string>> = {}): DraftPreview {
  const groups = new Map<string, RateGroup & { items: EligibleLine[] }>();
  for (const l of lines) {
    const key = groupKey(l.employee_id, l.rate);
    let g = groups.get(key);
    if (!g) {
      const agreed = l.rate_basis === "agreed_hourly" || l.rate_basis === "agreed_day";
      const t = agreed ? null : typedRate(typed[key] ?? "");
      const rate = t === "bad" ? null : (t ?? l.rate);
      g = {
        key, employee_id: l.employee_id, employee_name: l.employee_name, standardRate: l.rate, rate, overridden: t !== "bad" && t !== null && t !== l.rate,
        lines: 0, hours: 0, value: rate === null ? null : 0, from: l.work_date, to: l.work_date, items: [],
        ...(t === "bad" ? { error: "Enter a rate of 0 or more, with up to 2 decimal places." } : {}), ...(agreed ? { agreed: true } : {}),
      };
      groups.set(key, g);
    }
    g.items.push(l);
    g.lines += 1;
    g.hours = round2(g.hours + l.hours);
    if (g.rate !== null && g.value !== null) g.value = round2(g.value + (g.agreed && l.value != null ? l.value : lineValue(l.hours, g.rate)));
    if (l.work_date < g.from) g.from = l.work_date;
    if (l.work_date > g.to) g.to = l.work_date;
  }
  const list = [...groups.values()].sort((a, b) => a.employee_name.localeCompare(b.employee_name) || (a.standardRate ?? -1) - (b.standardRate ?? -1))
    .map(({ items: _items, ...g }) => g);
  const incomplete = list.some((g) => g.value === null);
  return {
    groups: list, lineCount: lines.length, hours: round2(lines.reduce((a, l) => a + l.hours, 0)),
    value: incomplete ? null : round2(list.reduce((a, g) => a + (g.value ?? 0), 0)),
    missingHours: round2(list.filter((g) => g.rate === null && !g.error).reduce((a, g) => a + g.hours, 0)),
    overrides: list.filter((g) => g.overridden && g.rate !== null).map((g) => ({ employee_id: g.employee_id, standard_rate: g.standardRate, rate: g.rate as number })),
  };
}

export interface FeeWarning { fee: number; drafted: number; total: number; over: number }

/**
 * Only when the project has an agreed fee: warns when the value already on live drafts plus this draft goes above it.
 * No fee is inferred for a project without one, and nothing is capped.
 */
export function feeWarning(agreedFee: number | null, draftedValue: number, value: number | null): FeeWarning | null {
  if (agreedFee === null || value === null) return null;
  const total = round2(draftedValue + value);
  const over = round2(total - agreedFee);
  return over > 0 ? { fee: agreedFee, drafted: draftedValue, total, over } : null;
}

/** Payment is due 14 days after the invoice date unless the owner changes it. */
export const PAYMENT_DAYS = 14;
export const defaultDueDate = (invoiceDate: DateOnly): DateOnly => addDays(invoiceDate, PAYMENT_DAYS);

/** The last complete calendar month before `today`: a sensible range to start from, never data. */
export function lastMonthRange(today: DateOnly): { from: DateOnly; to: DateOnly } {
  const first = `${today.slice(0, 7)}-01`;
  const to = addDays(first, -1);
  return { from: `${to.slice(0, 7)}-01`, to };
}

export interface DraftDates { from: string; to: string; invoiceDate: string; dueDate: string }
export function checkDraftDates(d: DraftDates): Partial<Record<keyof DraftDates, string>> {
  const errors: Partial<Record<keyof DraftDates, string>> = {};
  if (!isDateOnly(d.from)) errors.from = "Choose the first day to bill.";
  if (!isDateOnly(d.to)) errors.to = "Choose the last day to bill.";
  else if (isDateOnly(d.from) && d.to < d.from) errors.to = "The last day can't be before the first.";
  else if (isDateOnly(d.from) && addDays(d.from, 366) < d.to) errors.to = "Choose no more than a year at a time.";
  if (!isDateOnly(d.invoiceDate)) errors.invoiceDate = "Choose the invoice date.";
  if (!isDateOnly(d.dueDate)) errors.dueDate = "Choose the due date.";
  else if (isDateOnly(d.invoiceDate) && d.dueDate < d.invoiceDate) errors.dueDate = "The due date can't be before the invoice date.";
  return errors;
}

export type DraftStatus = "draft" | "reviewed" | "void";
export const DRAFT_STATUS_LABEL: Record<DraftStatus, string> = { draft: "Draft", reviewed: "Reviewed draft", void: "Void" };

export interface ClientOption { id: string; name: string }
/** Clients that have something to draft in the range, by name. */
export function clientOptions(projects: readonly EligibleProject[]): ClientOption[] {
  const seen = new Map<string, string>();
  for (const p of projects) if (p.client_id && !seen.has(p.client_id)) seen.set(p.client_id, p.client_name ?? "Unnamed client");
  return [...seen].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
}
