/**
 * Xero's Profit & Loss report, read as Xero laid it out. Pure rules only: no network, no database, no AI.
 *
 * - Xero's own Net Profit line is the authoritative figure. This file never replaces it; it only checks that the
 *   account lines add up to it and says so when they do not.
 * - Amounts are whole pence. A blank or unreadable amount is "missing" (null), never nought.
 * - Each account line is counted once. Section totals and profit lines Xero prints are kept as Xero's totals and are
 *   never added to the lines again.
 * - Signs follow Xero's layout: income sections add, "Less ..." sections deduct, and a negative amount inside a
 *   section stays negative. A section this file cannot place is flagged and left out of the check, never guessed.
 * - Tax appears only where Xero's report has a tax line. Nothing is worked out from rates or bank entries.
 * - Nothing from the OS (payroll, rates, timesheets, WIP, expenses, invoices) is added to or taken from these figures.
 */
export type PnlKind = "income" | "costOfSales" | "otherIncome" | "expenses" | "otherAdd" | "otherDeduct" | "unknown";
export interface PnlLine { key: string; name: string; pence: number | null }
export interface PnlSection { title: string; kind: PnlKind; lines: PnlLine[]; totalLabel: string | null; reportedTotal: number | null }
export type PnlFlagCode = "EMPTY" | "MISSING_AMOUNT" | "UNKNOWN_SECTION" | "SECTION_TOTAL" | "NO_NET" | "MULTIPLE_NET" | "UNRECONCILED" | "ROUNDING" | "DUPLICATE_ACCOUNT";
export interface PnlFlag { code: PnlFlagCode; detail: string }
export interface PnlReport {
  from: string; to: string; sections: PnlSection[];
  /** Profit lines exactly as Xero printed them, in order (Gross Profit, Net Profit and any other). */
  markers: { label: string; pence: number | null }[];
  flags: PnlFlag[];
}

const ADD: readonly PnlKind[] = ["income", "otherIncome", "otherAdd"];
const SIGN = (k: PnlKind): 1 | -1 | 0 => (ADD.includes(k) ? 1 : k === "unknown" ? 0 : -1);
/** Whether a rise in this kind of line helps profit (+1), hurts it (-1) or cannot be said (0). */
export const pnlEffectSign = SIGN;

/** "1234.50", "-12.00", "(12.00)" and "1,234.5" are amounts. Anything else, blank included, is missing. */
export function pnlAmount(v: unknown): number | null {
  if (typeof v !== "string" && typeof v !== "number") return null;
  let s = String(v).trim().replace(/,/g, "");
  let negative = false;
  const bracket = /^\((.+)\)$/.exec(s);
  if (bracket) { negative = true; s = bracket[1] ?? ""; }
  if (!/^-?\d{1,13}(\.\d{1,6})?$/.test(s)) return null;
  const pence = Math.round(Number(s) * 100);
  return Number.isFinite(pence) ? (negative ? -pence : pence) + 0 : null;
}

export function pnlKind(title: string): PnlKind {
  const t = title.trim().toLowerCase();
  const bare = t.replace(/^(less|plus|add)\s+/, "");
  if (/^(other|non[- ]operating) (income|revenue)$/.test(bare)) return "otherIncome";
  if (/^(trading )?(income|revenue|turnover|sales)$/.test(bare)) return "income";
  if (/^(cost of sales|cost of goods sold|direct costs)$/.test(bare)) return "costOfSales";
  if (/^((operating|administrative) )?(expenses|costs|overheads)$/.test(bare) || bare === "overheads") return "expenses";
  if (/^less\s/.test(t)) return "otherDeduct";
  if (/^(plus|add)\s/.test(t)) return "otherAdd";
  return "unknown";
}

const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
function cells(row: Record<string, unknown>): { label: string; value: unknown; account: string | null } {
  const c = arr(row["Cells"]).map(obj);
  const first = c[0] ?? null, second = c[1] ?? null;
  const attr = arr(first?.["Attributes"]).map(obj).find((a) => a?.["Id"] === "account");
  return { label: typeof first?.["Value"] === "string" ? first["Value"].trim().slice(0, 200) : "", value: second?.["Value"], account: typeof attr?.["Value"] === "string" ? attr["Value"] : null };
}
const NET = /^(net (profit|loss|income)|profit for the (year|period)|(profit|loss) after tax(ation)?)\b/i;
const GROSS = /^gross (profit|loss)\b/i;

/** Reads Xero's reply for one period. Returns null when it is not a Profit & Loss report at all. */
export function parsePnl(body: unknown, from: string, to: string): PnlReport | null {
  const report = obj(arr(obj(body)?.["Reports"])[0]);
  if (!report || !Array.isArray(report["Rows"])) return null;
  const sections: PnlSection[] = [], markers: PnlReport["markers"] = [], flags: PnlFlag[] = [];
  const seen = new Set<string>(), used = new Set<string>();
  for (const raw of report["Rows"]) {
    const s = obj(raw);
    if (!s || s["RowType"] !== "Section") continue;
    const title = typeof s["Title"] === "string" ? s["Title"].trim().slice(0, 200) : "";
    const rows = arr(s["Rows"]).map(obj).filter((r): r is Record<string, unknown> => !!r);
    if (!title) {
      // An untitled section carries Xero's own profit lines. They are totals, never lines to add again.
      for (const r of rows) { const c = cells(r); if (c.label) markers.push({ label: c.label, pence: pnlAmount(c.value) }); }
      continue;
    }
    const kind = pnlKind(title);
    const section: PnlSection = { title, kind, lines: [], totalLabel: null, reportedTotal: null };
    for (const r of rows) {
      const c = cells(r);
      if (r["RowType"] === "SummaryRow") { section.totalLabel = c.label || null; section.reportedTotal = pnlAmount(c.value); continue; }
      if (r["RowType"] !== "Row" || !c.label) continue;
      const key = `${kind}:${c.account ?? `name:${c.label.toLowerCase()}`}`;
      if (seen.has(key)) flags.push({ code: "DUPLICATE_ACCOUNT", detail: `“${c.label}” appears more than once under ${title}. Each appearance is counted as Xero printed it.` });
      seen.add(key);
      const pence = pnlAmount(c.value);
      if (pence === null) flags.push({ code: "MISSING_AMOUNT", detail: `“${c.label}” under ${title} has no readable amount. It is shown as missing, not as nought.` });
      let unique = key, n = 1;
      while (used.has(unique)) unique = `${key}#${++n}`;
      used.add(unique);
      section.lines.push({ key: unique, name: c.label, pence });
    }
    if (kind === "unknown") flags.push({ code: "UNKNOWN_SECTION", detail: `The section “${title}” is not one this screen can place as income or cost, so it is listed but left out of the check against net profit.` });
    sections.push(section);
  }
  if (!sections.length && !markers.length) flags.push({ code: "EMPTY", detail: "Xero returned a report with no lines for this period. That is shown as no data, not as nought." });
  const out: PnlReport = { from, to, sections, markers, flags };
  const s = pnlSummary(out);
  for (const sec of sections) {
    const sum = lineSum(sec);
    if (sum !== null && sec.reportedTotal !== null && sum !== sec.reportedTotal) flags.push({ code: "SECTION_TOTAL", detail: `The lines under ${sec.title} add up to ${gbpPence(sum)} but Xero's ${sec.totalLabel ?? "total"} is ${gbpPence(sec.reportedTotal)}.` });
  }
  const nets = markers.filter((m) => NET.test(m.label));
  if (!nets.length && (sections.length || markers.length)) flags.push({ code: "NO_NET", detail: "Xero's report has no net profit line, so no profit figure is shown as authoritative." });
  if (nets.length > 1) flags.push({ code: "MULTIPLE_NET", detail: `Xero printed ${nets.length} profit lines (${nets.map((n) => n.label).join(", ")}). The last one is used as the bottom line.` });
  if (s.difference !== null && s.difference !== 0) {
    flags.push(Math.abs(s.difference) <= 2
      ? { code: "ROUNDING", detail: `The account lines differ from Xero's net profit by ${gbpPence(Math.abs(s.difference))}, which is within rounding.` }
      : { code: "UNRECONCILED", detail: `The account lines add up to ${gbpPence(s.computedNet ?? 0)} but Xero reports ${gbpPence(s.netProfit ?? 0)}: a difference of ${gbpPence(Math.abs(s.difference))} that this screen cannot explain. Check the report in Xero before relying on the breakdown.` });
  }
  return out;
}
/** The lines of a section added up, or null when any is missing: an incomplete sum is withheld. */
export function lineSum(s: PnlSection): number | null {
  let t = 0;
  for (const l of s.lines) { if (l.pence === null) return null; t += l.pence; }
  return t;
}
/** Xero's own section total where it printed one; otherwise the lines added up; null when neither is complete. */
export const sectionValue = (s: PnlSection): number | null => s.reportedTotal ?? lineSum(s);

export interface PnlSummary {
  /** Operating revenue: Xero's income section(s), excluding other income. */
  revenue: number | null; costOfSales: number | null; grossProfit: number | null; otherIncome: number | null; expenses: number | null;
  /** Xero's own bottom line. Authoritative. Null when the report has none. */
  netProfit: number | null; netLabel: string | null;
  /** The account lines added and deducted by section, for checking only. Null when a line or section cannot be used. */
  computedNet: number | null;
  /** computedNet less netProfit; null when either is unavailable. */
  difference: number | null;
  reconciled: "yes" | "rounding" | "no" | "unknown";
  /** Net profit over operating revenue, as a fraction. Null when revenue is nought, negative or unknown. */
  margin: number | null;
}
function kindTotal(r: PnlReport, kinds: readonly PnlKind[]): number | null {
  const hit = r.sections.filter((s) => kinds.includes(s.kind));
  if (!hit.length) return null;
  let t = 0;
  for (const s of hit) { const v = sectionValue(s); if (v === null) return null; t += v; }
  return t;
}
export function pnlSummary(r: PnlReport): PnlSummary {
  const nets = r.markers.filter((m) => NET.test(m.label));
  const net = nets[nets.length - 1] ?? null;
  const gross = r.markers.find((m) => GROSS.test(m.label)) ?? null;
  let computed: number | null = r.sections.length ? 0 : null;
  for (const s of r.sections) {
    const v = lineSum(s), sign = SIGN(s.kind);
    if (computed === null || v === null || sign === 0) { computed = null; break; }
    computed += sign * v;
  }
  const netProfit = net?.pence ?? null;
  const difference = computed !== null && netProfit !== null ? computed - netProfit : null;
  const revenue = kindTotal(r, ["income"]);
  return {
    revenue, costOfSales: kindTotal(r, ["costOfSales"]), grossProfit: gross?.pence ?? null, otherIncome: kindTotal(r, ["otherIncome", "otherAdd"]), expenses: kindTotal(r, ["expenses", "otherDeduct"]),
    netProfit, netLabel: net?.label ?? null, computedNet: computed, difference,
    reconciled: difference === null ? "unknown" : difference === 0 ? "yes" : Math.abs(difference) <= 2 ? "rounding" : "no",
    margin: netProfit !== null && revenue !== null && revenue > 0 ? netProfit / revenue : null,
  };
}
export const MARGIN_BASIS = "Net profit ÷ operating revenue (Xero's income section, excluding other income)";

/** What one manual refresh hands to the screen. Held in the open page only; never stored. */
export interface PnlRead {
  /** When the server asked Xero. The figures are Xero's as at this moment. */
  asOf: string; current: PnlReport; prior: PnlReport | null;
  /** Why the comparison period is missing, when it is. The chosen period is still shown. */
  priorProblem: string | null;
}

/* ---------- Comparison with the prior period ---------- */

export interface PnlDriver {
  key: string; name: string; section: string; kind: PnlKind; current: number | null; prior: number | null;
  /** Effect on profit in pence: positive is favourable. Null when an amount is missing or the section cannot be placed. */
  effect: number | null; note: "new" | "gone" | null;
}
export interface PnlComparison {
  netChange: number | null; revenueChange: number | null; expensesChange: number | null;
  /** Change in net margin in percentage points. */
  marginPoints: number | null;
  favourable: PnlDriver[]; adverse: PnlDriver[]; unranked: PnlDriver[];
  /** Net change the ranked drivers do not account for; null when it cannot be worked out. */
  unexplained: number | null;
}
const diff = (a: number | null, b: number | null): number | null => (a === null || b === null ? null : a - b);
export function comparePnl(current: PnlReport, prior: PnlReport): PnlComparison {
  const c = pnlSummary(current), p = pnlSummary(prior);
  const rows = new Map<string, PnlDriver>();
  for (const s of current.sections) for (const l of s.lines) rows.set(l.key, { key: l.key, name: l.name, section: s.title, kind: s.kind, current: l.pence, prior: null, effect: null, note: "new" });
  for (const s of prior.sections) for (const l of s.lines) {
    const hit = rows.get(l.key);
    if (hit) { hit.prior = l.pence; hit.note = null; } else rows.set(l.key, { key: l.key, name: l.name, section: s.title, kind: s.kind, current: null, prior: l.pence, effect: null, note: "gone" });
  }
  const favourable: PnlDriver[] = [], adverse: PnlDriver[] = [], unranked: PnlDriver[] = [];
  let explained: number | null = 0;
  for (const d of rows.values()) {
    const sign = SIGN(d.kind);
    // A line in only one period moved by its whole amount; a line whose amount is missing in a period it appears in is not ranked.
    const change = d.note === "new" ? d.current : d.note === "gone" ? (d.prior === null ? null : -d.prior) : diff(d.current, d.prior);
    if (change === null || sign === 0) { unranked.push(d); explained = null; continue; }
    d.effect = sign * change + 0;
    if (explained !== null) explained += d.effect;
    if (d.effect > 0) favourable.push(d); else if (d.effect < 0) adverse.push(d);
  }
  favourable.sort((a, b) => (b.effect ?? 0) - (a.effect ?? 0) || a.name.localeCompare(b.name));
  adverse.sort((a, b) => (a.effect ?? 0) - (b.effect ?? 0) || a.name.localeCompare(b.name));
  const netChange = diff(c.netProfit, p.netProfit);
  return {
    netChange, revenueChange: diff(c.revenue, p.revenue), expensesChange: diff(c.expenses, p.expenses),
    marginPoints: c.margin === null || p.margin === null ? null : Math.round((c.margin - p.margin) * 1000) / 10,
    favourable, adverse, unranked, unexplained: netChange === null || explained === null ? null : netChange - explained,
  };
}

/* ---------- Periods: date-only strings, ERC's year ends 31 January ---------- */

export const PNL_YEAR_END = { month: 1, day: 31 } as const;
export const PNL_MAX_DAYS = 365;
export type PnlChoice = { mode: "month"; month: string } | { mode: "fytd" } | { mode: "range"; from: string; to: string };
export interface PnlSpan { from: string; to: string; label: string }
export interface PnlPeriod extends PnlSpan { partial: string | null; prior: PnlSpan }
const D = /^(\d{4})-(\d{2})-(\d{2})$/;
const ymd = (y: number, m: number, d: number) => `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const parts = (s: string): [number, number, number] | null => { const m = D.exec(s); if (!m) return null; const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]); return mo >= 1 && mo <= 12 && d >= 1 && d <= monthDays(y, mo) ? [y, mo, d] : null; };
const monthDays = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const dayNumber = (s: string) => { const p = parts(s); return p ? Math.round(Date.UTC(p[0], p[1] - 1, p[2]) / 86_400_000) : NaN; };
const fromDayNumber = (n: number) => { const d = new Date(n * 86_400_000); return ymd(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()); };
const uk = (s: string) => { const p = parts(s); return p ? `${String(p[2]).padStart(2, "0")}/${String(p[1]).padStart(2, "0")}/${p[0]}` : s; };
const span = (from: string, to: string, what: string): PnlSpan => ({ from, to, label: `${what}: ${uk(from)} to ${uk(to)}` });
const yearBack = (s: string): string => { const p = parts(s); if (!p) return s; return ymd(p[0] - 1, p[1], Math.min(p[2], monthDays(p[0] - 1, p[1]))); };

/** The period to ask Xero for and the period to compare it with, or a plain reason it cannot be read. */
export function pnlPeriod(choice: PnlChoice, today: string): PnlPeriod | { error: string } {
  const t = parts(today);
  if (!t) return { error: "Today's date could not be read." };
  if (choice.mode === "month") {
    const m = /^(\d{4})-(\d{2})$/.exec(choice.month);
    const y = Number(m?.[1]), mo = Number(m?.[2]);
    if (!m || mo < 1 || mo > 12) return { error: "Choose a month." };
    const from = ymd(y, mo, 1);
    if (from > today) return { error: "That month has not started yet." };
    const current = y === t[0] && mo === t[1];
    const to = current ? today : ymd(y, mo, monthDays(y, mo));
    const py = mo === 1 ? y - 1 : y, pm = mo === 1 ? 12 : mo - 1;
    const pTo = current ? ymd(py, pm, Math.min(t[2], monthDays(py, pm))) : ymd(py, pm, monthDays(py, pm));
    return { ...span(from, to, current ? "Month to date" : "Month"), partial: current ? `Part month: ${uk(from)} to ${uk(to)} only, and only what has been entered in Xero so far.` : null,
      prior: span(ymd(py, pm, 1), pTo, current ? "Previous month to the same day" : "Previous month") };
  }
  if (choice.mode === "fytd") {
    const afterEnd = t[1] > PNL_YEAR_END.month || (t[1] === PNL_YEAR_END.month && t[2] > PNL_YEAR_END.day);
    const startYear = afterEnd ? t[0] : t[0] - 1;
    const from = ymd(startYear, PNL_YEAR_END.month + 1, 1);
    const yearEnd = ymd(startYear + 1, PNL_YEAR_END.month, PNL_YEAR_END.day);
    return { ...span(from, today, "Financial year to date"), partial: today === yearEnd ? null : `Part year: the financial year runs to ${uk(yearEnd)}. This covers ${uk(from)} to ${uk(today)} only, and only what has been entered in Xero so far.`,
      prior: span(yearBack(from), yearBack(today), "Same dates last year") };
  }
  const a = dayNumber(choice.from), b = dayNumber(choice.to);
  if (Number.isNaN(a) || Number.isNaN(b)) return { error: "Enter both dates." };
  if (a > b) return { error: "The start date is after the end date." };
  if (choice.to > today) return { error: "The end date is in the future." };
  if (b - a + 1 > PNL_MAX_DAYS) return { error: `Xero's report covers at most ${PNL_MAX_DAYS} days. Choose a shorter range.` };
  return { ...span(choice.from, choice.to, "Chosen dates"), partial: choice.to === today ? "Runs to today: only what has been entered in Xero so far." : null,
    prior: span(fromDayNumber(a - (b - a + 1)), fromDayNumber(a - 1), "The same number of days immediately before") };
}

/* ---------- Words ---------- */

const GBP = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" });
export const gbpPence = (pence: number): string => GBP.format(pence / 100);
export const pct = (fraction: number): string => `${(Math.round(fraction * 1000) / 10).toFixed(1)}%`;

export interface PnlReading { headline: string; points: { text: string; evidence: string[] }[]; actions: string[]; cautions: string[] }
/**
 * River's reading of the figures on this screen: fixed sentences chosen by rules from the numbers above. No model is
 * called and nothing leaves the page. `evidence` names the line keys or section titles each sentence rests on.
 */
export function pnlReading(report: PnlReport, cmp: PnlComparison | null, period: PnlPeriod): PnlReading {
  const s = pnlSummary(report);
  const points: PnlReading["points"] = [], actions: string[] = [], cautions: string[] = [];
  const word = (n: number) => (n < 0 ? "loss" : "profit");
  const headline = s.netProfit === null ? "Xero's report has no net profit line for this period, so there is no profit figure to explain."
    : `Xero reports a net ${word(s.netProfit)} of ${gbpPence(Math.abs(s.netProfit))} for ${uk(period.from)} to ${uk(period.to)}.`;
  if (s.revenue !== null && s.netProfit !== null) {
    points.push({ text: s.margin === null ? "No margin is shown because operating revenue is nought or negative in this period."
      : `That is ${pct(s.margin)} of operating revenue of ${gbpPence(s.revenue)}.`, evidence: report.sections.filter((x) => x.kind === "income").map((x) => x.title) });
  }
  if (s.expenses !== null && s.revenue !== null && s.revenue > 0) points.push({ text: `Expenses and overheads were ${gbpPence(s.expenses)}, ${pct(s.expenses / s.revenue)} of operating revenue.`, evidence: report.sections.filter((x) => x.kind === "expenses" || x.kind === "otherDeduct").map((x) => x.title) });
  if (cmp) {
    if (cmp.netChange !== null) points.push({ text: cmp.netChange === 0 ? "Net profit is unchanged against the comparison period." : `Net profit is ${gbpPence(Math.abs(cmp.netChange))} ${cmp.netChange > 0 ? "better" : "worse"} than the comparison period${cmp.marginPoints === null ? "" : `, and margin moved by ${cmp.marginPoints > 0 ? "+" : ""}${cmp.marginPoints.toFixed(1)} points`}.`, evidence: [] });
    const a = cmp.adverse[0], f = cmp.favourable[0];
    if (a?.effect != null) { points.push({ text: `Largest adverse movement: ${a.name} (${a.section}), ${gbpPence(Math.abs(a.effect))} against profit${a.note === "new" ? "; it did not appear in the comparison period" : ""}.`, evidence: [a.key] }); actions.push(`Open ${a.name} in Xero and check whether the ${gbpPence(Math.abs(a.effect))} movement is a one-off, a timing difference or a lasting change.`); }
    if (f?.effect != null) points.push({ text: `Largest favourable movement: ${f.name} (${f.section}), ${gbpPence(f.effect)} towards profit${f.note === "gone" ? "; it does not appear in this period, which may mean a cost has not been entered yet" : ""}.`, evidence: [f.key] });
    const gone = cmp.favourable.filter((d) => d.note === "gone" && SIGN(d.kind) === -1);
    if (gone.length) actions.push(`${gone.length === 1 ? "One cost line" : `${gone.length} cost lines`} from the comparison period ${gone.length === 1 ? "has" : "have"} no entry in this one (${gone.slice(0, 3).map((d) => d.name).join(", ")}${gone.length > 3 ? "…" : ""}). Confirm in Xero whether ${gone.length === 1 ? "it is" : "they are"} still to be entered before treating the improvement as real.`);
    if (cmp.unexplained !== null && cmp.unexplained !== 0) cautions.push(`${gbpPence(Math.abs(cmp.unexplained))} of the change in net profit is not accounted for by the account lines listed.`);
    if (cmp.unranked.length) cautions.push(`${cmp.unranked.length} ${cmp.unranked.length === 1 ? "line is" : "lines are"} not ranked because an amount is missing or the section could not be placed.`);
  } else cautions.push("There is no comparison period on screen, so movements are not described.");
  if (period.partial) cautions.push(period.partial);
  if (s.reconciled === "no") { cautions.push("The account lines do not add up to Xero's net profit. Treat the breakdown as unconfirmed; the net profit figure itself is Xero's."); actions.push("Compare this screen with the Profit and Loss report in Xero for the same dates before relying on the breakdown."); }
  if (s.reconciled === "unknown" && s.netProfit !== null) cautions.push("The breakdown could not be checked against Xero's net profit because a line or section is missing or unplaced.");
  if (s.netProfit !== null && s.netProfit < 0) actions.push("The period shows a loss. Check that sales invoices for work done in the period have been raised in Xero, then review the largest cost lines.");
  if (!report.sections.some((x) => x.lines.some((l) => /\btax\b/i.test(l.name)))) cautions.push("Xero's report has no tax line for this period, so none is shown. No tax is estimated here.");
  if (!actions.length && s.netProfit !== null) actions.push("No specific follow-up stands out from these figures. Refresh after the month's entries are complete in Xero.");
  return { headline, points, actions, cautions };
}

/**
 * Extension point for the next phase: same-period operating signals from projects (approved hours, earned value,
 * invoiced fee), shown BESIDE Xero's figures. They are never added to, deducted from or blended with the report above.
 */
export interface PnlOperatingSignal { label: string; value: string; basis: string }
export type PnlOperatingSignals = { from: string; to: string; signals: PnlOperatingSignal[] } | null;
