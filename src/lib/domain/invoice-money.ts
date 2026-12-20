/**
 * The one money calculation for an invoice draft. A draft stores labour (`total_value`), recharged expenses
 * (`expense_total`) and the VAT rate chosen for it as three separate facts; every screen, the evidence pack, the
 * manual export and the final invoice read them through here, so they can never disagree. All sums are in pence.
 * A VAT rate of 0 is a stated rate (VAT £0.00). No rate (null) is "not stated": no VAT and no gross are shown.
 * The database mirrors this in invoice_draft_money().
 */
export interface DraftMoneyInput { total_value: number; expense_total?: number | null; vat_rate?: number | null; /** Agreed fee charges (instalments, retainers, milestones) on the draft. 0 on drafts made from time. */ fee_total?: number | null }
export interface DraftMoney { labour: number; expenses: number; fees: number; net: number; vatRate: number | null; vat: number | null; gross: number | null }

export const toPence = (n: number): number => Math.round(n * 100);
const pounds = (p: number): number => p / 100;
export const sumMoney = (ns: readonly number[]): number => pounds(ns.reduce((s, n) => s + toPence(n), 0));

/** VAT on a net amount in pence at a percentage rate (two decimals), halves rounded up. */
const vatPence = (netPence: number, rate: number): number => Math.floor((netPence * Math.round(rate * 100) + 5000) / 10000);

export function moneyFrom(labour: number, expenses: number, vatRate: number | null, fees = 0): DraftMoney {
  const l = toPence(labour), e = toPence(expenses), f = toPence(fees), net = l + e + f;
  if (vatRate === null) return { labour: pounds(l), expenses: pounds(e), fees: pounds(f), net: pounds(net), vatRate: null, vat: null, gross: null };
  const v = vatPence(net, vatRate);
  return { labour: pounds(l), expenses: pounds(e), fees: pounds(f), net: pounds(net), vatRate, vat: pounds(v), gross: pounds(net + v) };
}

/** Labour + expenses = net; VAT and gross only at a stated rate. Older drafts have no expenses and no rate. */
export const draftMoney = (d: DraftMoneyInput): DraftMoney => moneyFrom(d.total_value, d.expense_total ?? 0, d.vat_rate ?? null, d.fee_total ?? 0);

/** The same figures with a VAT rate chosen now, for a draft that has none. A rate already on the draft always wins. */
export const draftMoneyAt = (d: DraftMoneyInput, rate: number | null): DraftMoney => moneyFrom(d.total_value, d.expense_total ?? 0, d.vat_rate ?? rate, d.fee_total ?? 0);

export interface MoneyParts { lines: readonly { value: number }[]; expenses: readonly { amount: number }[]; charges?: readonly { amount: number }[] }
/**
 * Whether the draft's stored totals equal its frozen lines, to the penny. A mismatch is never corrected or hidden:
 * the reasons are shown and the draft can't be exported or turned into an invoice.
 */
export function moneyProblems(d: DraftMoneyInput, parts: MoneyParts): string[] {
  const out: string[] = [];
  const labour = parts.lines.reduce((s, l) => s + toPence(l.value), 0), exp = parts.expenses.reduce((s, e) => s + toPence(e.amount), 0);
  if (labour !== toPence(d.total_value)) out.push(`The time entries add up to ${gbp(pounds(labour))} but the draft records ${gbp(d.total_value)} for time.`);
  if (exp !== toPence(d.expense_total ?? 0)) out.push(`The expenses add up to ${gbp(pounds(exp))} but the draft records ${gbp(d.expense_total ?? 0)} for expenses.`);
  const fees = (parts.charges ?? []).reduce((s, c) => s + toPence(c.amount), 0);
  if (fees !== toPence(d.fee_total ?? 0)) out.push(`The agreed charges add up to ${gbp(pounds(fees))} but the draft records ${gbp(d.fee_total ?? 0)} for them.`);
  return out;
}

/** Why the manual Xero CSV can't be prepared: it carries time lines only, so a file for a draft with expenses would be short. */
export function csvExportBlock(d: DraftMoneyInput, parts: MoneyParts): string | null {
  const bad = moneyProblems(d, parts);
  if (bad.length) return `This draft's amounts don't add up, so no file can be prepared. ${bad.join(" ")}`;
  if (toPence(d.expense_total ?? 0) > 0 || parts.expenses.length > 0)
    return `This draft includes ${gbp(d.expense_total ?? 0)} of recharged expenses. The manual Xero CSV carries time only, so the file would be short by that amount and can't be prepared.`;
  if (toPence(d.fee_total ?? 0) > 0 || (parts.charges ?? []).length > 0)
    return `This draft includes ${gbp(d.fee_total ?? 0)} of agreed fee charges. The manual Xero CSV carries time only, so the file would be short by that amount and can't be prepared.`;
  return null;
}

export const gbp = (n: number): string => `${n < 0 ? "−" : ""}£${Math.abs(n).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const vatLabel = (m: Pick<DraftMoney, "vatRate">): string => (m.vatRate === null ? "VAT" : `VAT at ${m.vatRate}%`);
/** One line for lists: "£795.00 ex VAT · £954.00 incl. 20% VAT", or "VAT not stated". */
export const moneyLine = (m: DraftMoney): string => (m.gross === null ? `${gbp(m.net)} ex VAT · VAT not stated` : `${gbp(m.net)} ex VAT · ${gbp(m.gross)} incl. ${m.vatRate}% VAT`);
