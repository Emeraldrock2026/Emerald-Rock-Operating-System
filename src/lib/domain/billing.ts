import type { DateOnly } from "./dates";
import type { FeePerformanceRow } from "./finance";
import { moneyFrom } from "./invoice-money";
import type { TimeRule } from "./fees";

/**
 * Billing rules for the finance dashboard, bulk invoice drafts and project profitability. The database (migration 0075)
 * decides what can be drafted; these mirror it so the screen offers only that. Money is added in pence. An item that is
 * held for client approval, has no charge rate or has no recharge amount is never counted as billable and never as zero:
 * it is listed as a blocker.
 */
export interface BillTime { id: string; employee_id: string; person: string; date: DateOnly; hours: number; rate: number | null; narrative: string; activity: string; held: boolean;
  /** Where the rate comes from, and the value the database will draft (an agreed day rate is pro-rated from the day rate). */
  rate_basis?: "employee" | "agreed_hourly" | "agreed_day"; value?: number | null }
export interface BillExpense { id: string; person: string; date: DateOnly; category: string; details: string; amount: number | null; has_receipt: boolean; held: boolean }
export interface BillProject { project_id: string; reference: string; name: string; client_id: string | null; client_name: string | null; po_reference: string; time: BillTime[]; expenses: BillExpense[];
  /** How this project's time is invoiced under its fee agreement. null/absent = no agreement. */
  time_rule?: TimeRule | null }

const p = (n: number) => Math.round(n * 100);
export type Block = "held" | "no_rate" | "no_amount" | "no_client" | "fee_covered" | null;
export const BLOCK_LABEL: Record<Exclude<Block, null>, string> = { held: "Waiting for the client's approval", no_rate: "No charge rate on that day", no_amount: "Recharge amount not set", no_client: "The project has no client", fee_covered: "Covered by the agreed fee: invoiced through agreed charges, not as time" };
/** Time on a project whose fee is recovered through agreed charges is never billable, whatever else is true of it. */
export const feeCovered = (project?: Pick<BillProject, "time_rule">): boolean => project?.time_rule?.mode === "blocked";
export const timeBlock = (t: Pick<BillTime, "held" | "rate">, project?: Pick<BillProject, "client_id" | "time_rule">): Block =>
  (feeCovered(project) ? "fee_covered" : project && !project.client_id ? "no_client" : t.held ? "held" : t.rate === null ? "no_rate" : null);
export const expenseBlock = (e: Pick<BillExpense, "held" | "amount">, project?: Pick<BillProject, "client_id">): Block => (project && !project.client_id ? "no_client" : e.held ? "held" : e.amount === null ? "no_amount" : null);
/** Hours × rate to the penny, as the database rounds it. */
export const timeValue = (t: Pick<BillTime, "hours" | "rate" | "value" | "rate_basis">): number =>
  (t.rate === null ? 0 : t.rate_basis && t.rate_basis !== "employee" && t.value != null ? t.value : Math.round((p(t.hours) * p(t.rate)) / 100) / 100);

export interface ProjectBilling { hours: number; timeValue: number; expenses: number; lines: number; expenseCount: number; heldHours: number; unratedHours: number; heldExpenses: number; unpricedExpenses: number; noClient: boolean;
  /** Approved hours not offered as time because the project's fee is invoiced through agreed charges. */
  coveredHours: number }
/** What is billable now, and what is blocked and why. `picked` narrows the billable part to the ticked items. */
export function projectBilling(project: BillProject, picked?: ReadonlySet<string>): ProjectBilling {
  const t: ProjectBilling = { hours: 0, timeValue: 0, expenses: 0, lines: 0, expenseCount: 0, heldHours: 0, unratedHours: 0, heldExpenses: 0, unpricedExpenses: 0, noClient: !project.client_id, coveredHours: 0 };
  let hours = 0, value = 0, exp = 0, held = 0, unrated = 0, covered = 0;
  for (const l of project.time) {
    const b = timeBlock(l, { client_id: "any", time_rule: project.time_rule ?? null });
    if (b === "fee_covered") covered += p(l.hours);
    else if (b === "held") held += p(l.hours);
    else if (b === "no_rate") unrated += p(l.hours);
    else if (!project.client_id || (picked && !picked.has(l.id))) continue;
    else { hours += p(l.hours); value += p(timeValue(l)); t.lines++; }
  }
  for (const e of project.expenses) {
    const b = expenseBlock(e);
    if (b === "held") t.heldExpenses++;
    else if (b === "no_amount") t.unpricedExpenses++;
    else if (!project.client_id || (picked && !picked.has(e.id))) continue;
    else { exp += p(e.amount ?? 0); t.expenseCount++; }
  }
  return { ...t, hours: hours / 100, timeValue: value / 100, expenses: exp / 100, heldHours: held / 100, unratedHours: unrated / 100, coveredHours: covered / 100 };
}
export function billingTotals(projects: readonly BillProject[], picked?: ReadonlySet<string>): ProjectBilling & { projects: number } {
  const all = projects.map((x) => projectBilling(x, picked));
  const sum = (k: keyof Omit<ProjectBilling, "noClient">) => Math.round(all.reduce((s, x) => s + p(x[k]), 0)) / 100;
  return { hours: sum("hours"), timeValue: sum("timeValue"), expenses: sum("expenses"), lines: sum("lines"), expenseCount: sum("expenseCount"), heldHours: sum("heldHours"), unratedHours: sum("unratedHours"), coveredHours: sum("coveredHours"),
    heldExpenses: sum("heldExpenses"), unpricedExpenses: sum("unpricedExpenses"), noClient: all.some((x) => x.noClient), projects: all.filter((x) => x.lines + x.expenseCount > 0).length };
}
export const filterBilling = (projects: readonly BillProject[], clientId: string, projectId: string) => projects.filter((x) => (!clientId || x.client_id === clientId) && (!projectId || x.project_id === projectId));
export function billingClients(projects: readonly BillProject[]): { id: string; name: string }[] {
  const m = new Map<string, string>();
  for (const x of projects) if (x.client_id) m.set(x.client_id, x.client_name ?? "Unnamed client");
  return [...m].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
}

export interface BatchItem { project_id: string; po_reference: string; note: string; line_ids: string[]; expense_ids: string[]; expected_value: number }
/** One draft per project from the ticked, unblocked items. Projects with nothing ticked are left out. */
export function batchItems(projects: readonly BillProject[], picked: ReadonlySet<string>, po: Readonly<Record<string, string>>): BatchItem[] {
  return projects.flatMap((x) => {
    if (!x.client_id) return [];
    const lines = feeCovered(x) ? [] : x.time.filter((l) => picked.has(l.id) && timeBlock(l) === null);
    const exps = x.expenses.filter((e) => picked.has(e.id) && expenseBlock(e) === null);
    if (!lines.length && !exps.length) return [];
    const b = projectBilling(x, picked);
    return [{ project_id: x.project_id, po_reference: (po[x.project_id] ?? x.po_reference).trim(), note: "", line_ids: lines.map((l) => l.id), expense_ids: exps.map((e) => e.id), expected_value: Math.round(p(b.timeValue) + p(b.expenses)) / 100 }];
  });
}

/** VAT on a net amount at an explicit rate. No rate chosen = not stated: nothing is added and nothing is implied. */
export function vatOn(net: number, rate: number | null): { vat: number | null; gross: number | null } {
  const m = moneyFrom(net, 0, rate);
  return { vat: m.vat, gross: m.gross };
}
export const VAT_CHOICES = [{ value: "", label: "Not stated on these drafts" }, { value: "20", label: "20% (standard rate)" }, { value: "0", label: "0% (no VAT charged)" }] as const;

export interface ProfitRow extends FeePerformanceRow {
  expense_count: number; expense_cost: number; expense_vat_unknown: number; expense_recharge: number; expense_unpriced: number; drafted_time: number; drafted_expenses: number;
}
export interface Profit {
  /** Chargeable value of approved time as a share of the agreed fee. */
  feeUsed: number | null; feeLeft: number | null;
  hoursUsed: number | null;
  /** Share of approved project hours that are chargeable. */
  recovery: number | null;
  /** Chargeable value plus expense recharges. */
  income: number | null;
  /** Labour cost of all approved project hours plus expense cost. */
  cost: number | null;
  margin: number | null; marginPct: number | null;
  /** Expense cost not covered by recharges (negative = recharged for more than it cost). */
  expenseGap: number;
  unknowns: string[];
}
const ratio = (a: number | null, b: number | null) => (a === null || b === null || b <= 0 ? null : a / b);
/** Fee, hours, cost, recovery and margin for one project. Any figure resting on a missing input is null and the reason is listed. */
export function profit(r: ProfitRow): Profit {
  const unknowns: string[] = [];
  if (!r.time_enabled) unknowns.push("Timesheets is switched off, so hours, value and labour cost are unknown.");
  if (r.agreed_fee === null) unknowns.push("Agreed fee not set.");
  if (r.budget_hours === null) unknowns.push("Budget hours not set.");
  if ((r.unrated_hours ?? 0) > 0) unknowns.push(`${r.unrated_hours} approved hours have no rate for the day worked, so value and labour cost are withheld.`);
  if (r.expense_unpriced > 0) unknowns.push(`${r.expense_unpriced} rechargeable ${r.expense_unpriced === 1 ? "expense has" : "expenses have"} no recharge amount.`);
  if (r.expense_vat_unknown > 0) unknowns.push(`VAT is not stated on ${r.expense_vat_unknown} ${r.expense_vat_unknown === 1 ? "expense" : "expenses"}, so the full amount is counted as cost.`);
  const income = r.chargeable_value === null || r.expense_unpriced > 0 ? null : (p(r.chargeable_value) + p(r.expense_recharge)) / 100;
  const cost = r.labour_cost === null ? null : (p(r.labour_cost) + p(r.expense_cost)) / 100;
  const margin = income === null || cost === null ? null : (p(income) - p(cost)) / 100;
  return {
    feeUsed: ratio(r.chargeable_value, r.agreed_fee), feeLeft: r.agreed_fee === null || r.chargeable_value === null ? null : (p(r.agreed_fee) - p(r.chargeable_value)) / 100,
    hoursUsed: ratio(r.approved_hours, r.budget_hours), recovery: ratio(r.approved_chargeable, r.approved_hours), income, cost, margin,
    marginPct: margin === null ? null : ratio(margin, income), expenseGap: (p(r.expense_cost) - p(r.expense_recharge)) / 100, unknowns,
  };
}
export const pct = (v: number | null) => (v === null ? "Unknown" : `${(Math.round(v * 1000) / 10).toLocaleString("en-GB")}%`);
