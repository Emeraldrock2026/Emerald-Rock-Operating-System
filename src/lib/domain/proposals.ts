import { addDays, formatDateGB, isDateOnly, type DateOnly } from "./dates";
import type { Opportunity } from "./opportunities";
import { COMMISSION_PROBLEM, commissionLines, commissionProblems, readCommission, type CommissionContent } from "./commission-schedule";
import { checkTender, readTender, tenderLines, tenderToForm, type TenderContent, type TenderForm } from "./tender-template";

/**
 * Proposal and quotation rules: what a document holds, money in whole pence, VAT wording, revisions and readiness.
 * Only client-facing content lives here. Internal notes, costs, estimated hours and win probability are never part of a document.
 * The database checks everything again (proposal_clean, proposal_totals, proposal_problems, finalise_proposal).
 */
export type ProposalKind = "proposal" | "quotation";
export type VatMode = "add_20" | "excluded" | "none";
/** qty is hours in hundredths; rate and amount are pence. Whole numbers only, so totals never drift. */
export type FeeLine = { description: string; kind: "time"; qty: number; rate: number } | { description: string; kind: "fixed"; amount: number };

export interface ProposalContent {
  kind: ProposalKind; title: string; attention: string; client_address: string; author_name: string; author_role: string;
  scope: string; deliverables: string; assumptions: string; exclusions: string; programme: string;
  issue_date: DateOnly; valid_days: number; lines: FeeLine[]; vat: VatMode; vat_note: string; terms: string;
  /** VAT rate in hundredths of a percent (2000 is 20%), used when VAT is added. Documents written before the rate could be edited have none and use 20%. */
  vat_rate?: number;
  /** Present only when the guided ERC tender planning template is used; its stages are then the only source of the fee lines. */
  tender?: TenderContent;
  /** Present when the fee schedule is used: Stage 0 set-up and the schedule are then the only source of the fee lines. */
  commission?: CommissionContent;
}

export const KIND_LABEL: Record<ProposalKind, string> = { proposal: "Proposal", quotation: "Quotation" };
export const VAT_LABEL: Record<VatMode, string> = {
  add_20: "Add VAT at the rate shown and show the total including VAT",
  excluded: "Fees exclude VAT; say VAT is charged in addition",
  none: "No VAT is charged (give the reason)",
};
/** ERC's issued examples are valid for 14 calendar days. */
export const DEFAULT_VALID_DAYS = 14;
export const MAX_LINES = 40;
export const TEXT_LIMITS = { title: 200, attention: 120, client_address: 500, author_name: 120, author_role: 120, scope: 6000, deliverables: 4000, assumptions: 4000, exclusions: 4000, programme: 1000, vat_note: 300, terms: 8000 } as const;
type TextKey = keyof typeof TEXT_LIMITS;
const TEXT_KEYS = Object.keys(TEXT_LIMITS) as TextKey[];

const pad2 = (n: number) => String(n).padStart(2, "0");
/** £1,234.50 from whole pence, with no floating point. */
export function formatPence(pence: number): string {
  const p = Math.abs(Math.round(pence));
  return `${pence < 0 ? "-" : ""}£${Math.floor(p / 100).toLocaleString("en-GB")}.${pad2(p % 100)}`;
}
/** 37.5 from 3750. */
export const formatHundredths = (h: number) => `${Math.floor(h / 100)}${h % 100 ? `.${pad2(h % 100).replace(/0$/, "")}` : ""}`;

/** Reads "1,250", "1250.5" or "£95.00" as whole hundredths (pence, or hundredths of an hour). Null when it isn't a plain amount. */
export function parseHundredths(text: string): number | null {
  const m = /^£?\s*(\d{1,3}(?:,\d{3})+|\d{1,10})(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!m) return null;
  return Number(m[1]!.replace(/,/g, "")) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
}

/** A line's value in pence: hours × rate rounded to the nearest penny, or the fixed amount. */
export const linePence = (l: FeeLine): number => (l.kind === "time" ? Math.floor((l.qty * l.rate + 50) / 100) : l.amount);

export const DEFAULT_VAT_RATE = 2000;
export const vatRate = (c: Pick<ProposalContent, "vat_rate">) => c.vat_rate ?? DEFAULT_VAT_RATE;
/** "20" from 2000, "12.5" from 1250. */
export const vatPercent = (c: Pick<ProposalContent, "vat_rate">) => formatHundredths(vatRate(c));
export interface ProposalTotals { lines: number[]; subtotal: number; vat: number | null; total: number }
/** VAT is worked out once, on the subtotal, at the document's own rate, and only when the document says VAT is added. */
export function proposalTotals(c: Pick<ProposalContent, "lines" | "vat" | "vat_rate">): ProposalTotals {
  const lines = c.lines.map(linePence);
  const subtotal = lines.reduce((a, b) => a + b, 0);
  const vat = c.vat === "add_20" ? Math.floor((subtotal * vatRate(c) + 5000) / 10000) : null;
  return { lines, subtotal, vat, total: subtotal + (vat ?? 0) };
}

export const validUntil = (c: Pick<ProposalContent, "issue_date" | "valid_days">): DateOnly => addDays(c.issue_date, c.valid_days);
export const lineBasis = (l: FeeLine) => (l.kind === "time" ? `${formatHundredths(l.qty)} h × ${formatPence(l.rate)}` : "Fixed fee");

/** What the document says about VAT, in full, so the treatment is never left to be assumed. */
export function vatStatement(c: Pick<ProposalContent, "vat" | "vat_note" | "vat_rate">): string {
  if (c.vat === "add_20") return vatRate(c) === DEFAULT_VAT_RATE ? "VAT is added at the UK standard rate of 20%." : `VAT is added at ${vatPercent(c)}%.`;
  if (c.vat === "excluded") return "All fees exclude VAT, which will be charged in addition at the rate applying when each invoice is raised.";
  return `No VAT is charged: ${c.vat_note}`;
}
export const totalLabel = (vat: VatMode) => (vat === "add_20" ? "Total including VAT" : vat === "excluded" ? "Total excluding VAT" : "Total");
export const validityStatement = (c: Pick<ProposalContent, "kind" | "issue_date" | "valid_days">) =>
  `This ${c.kind} is valid for ${c.valid_days} calendar ${c.valid_days === 1 ? "day" : "days"} from the date of issue, until ${formatDateGB(validUntil(c))}.`;

/** Rev A, B … Z, AA, AB … */
export function revisionCode(n: number): string {
  let s = "";
  for (let k = Math.floor(n); k > 0; k = Math.floor((k - 1) / 26)) s = String.fromCharCode(65 + ((k - 1) % 26)) + s;
  return s;
}

/** Each non-empty line of a list field is one item. */
export const listItems = (text: string) => text.split("\n").map((s) => s.replace(/^[\s•*-]+/, "").trim()).filter(Boolean);

/** The frozen copy a final PDF is built from; the database builds the same thing and refuses anything that differs. */
export interface ProposalSnapshot { reference: string | null; revision: string; client_name: string; consultancy: string; content: ProposalContent; totals: ProposalTotals; valid_until: DateOnly }
export function buildSnapshot(v: { reference: string | null; revision: string; clientName: string; consultancy: string; content: ProposalContent }): ProposalSnapshot {
  return { reference: v.reference, revision: v.revision, client_name: v.clientName, consultancy: v.consultancy, content: v.content, totals: proposalTotals(v.content), valid_until: validUntil(v.content) };
}

const slug = (s: string) => s.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "document";
export const proposalFileName = (s: Pick<ProposalSnapshot, "reference" | "revision" | "content">, draft: boolean) =>
  `${draft ? "DRAFT-" : ""}${slug(s.reference ?? s.content.title)}-${KIND_LABEL[s.content.kind]}-${draft ? "not-for-issue" : `Rev-${s.revision}`}.pdf`;

/** Reads a stored draft; null when it isn't in the expected shape. */
export function readContent(raw: unknown): ProposalContent | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const text = (k: string) => (typeof r[k] === "string" ? (r[k] as string) : "");
  const kind = r["kind"], vat = r["vat"], issue = r["issue_date"], days = r["valid_days"], lines = r["lines"];
  if ((kind !== "proposal" && kind !== "quotation") || (vat !== "add_20" && vat !== "excluded" && vat !== "none")) return null;
  if (typeof issue !== "string" || !isDateOnly(issue) || typeof days !== "number" || !Array.isArray(lines)) return null;
  const out: FeeLine[] = [];
  for (const l of lines as Record<string, unknown>[]) {
    const description = typeof l?.["description"] === "string" ? (l["description"] as string) : "";
    const int = (k: string) => (Number.isSafeInteger(l?.[k]) && (l[k] as number) >= 0 ? (l[k] as number) : null);
    if (l?.["kind"] === "time") { const qty = int("qty"), rate = int("rate"); if (qty === null || rate === null) return null; out.push({ description, kind: "time", qty, rate }); }
    else if (l?.["kind"] === "fixed") { const amount = int("amount"); if (amount === null) return null; out.push({ description, kind: "fixed", amount }); }
    else return null;
  }
  const tender = r["tender"] == null ? null : readTender(r["tender"]);
  if (r["tender"] != null && !tender) return null;
  const commission = r["commission"] == null ? null : readCommission(r["commission"]);
  if (r["commission"] != null && !commission) return null;
  const rate = r["vat_rate"];
  if (rate != null && !(Number.isSafeInteger(rate) && (rate as number) >= 0 && (rate as number) <= 10000)) return null;
  return { ...(tender ? { tender } : {}), ...(commission ? { commission } : {}), ...(rate != null ? { vat_rate: rate as number } : {}), kind, title: text("title"), attention: text("attention"), client_address: text("client_address"), author_name: text("author_name"), author_role: text("author_role"),
    scope: text("scope"), deliverables: text("deliverables"), assumptions: text("assumptions"), exclusions: text("exclusions"), programme: text("programme"),
    issue_date: issue, valid_days: days, lines: out, vat, vat_note: text("vat_note"), terms: text("terms") };
}

// ---- The form ----
export interface LineForm { key: string; description: string; kind: "time" | "fixed"; qty: string; rate: string; amount: string }
export type ProposalForm = Record<TextKey, string> & { kind: ProposalKind; issue_date: string; valid_days: string; vat: VatMode; vat_rate: string; lines: LineForm[]; tender: TenderForm | null; commission: CommissionContent | null };

const money = (pence: number) => `${Math.floor(pence / 100)}.${pad2(pence % 100)}`;
export function toForm(c: ProposalContent, key: () => string): ProposalForm {
  return { commission: c.commission ?? null, tender: c.tender ? tenderToForm(c.tender, key) : null, kind: c.kind, title: c.title, attention: c.attention, client_address: c.client_address, author_name: c.author_name, author_role: c.author_role, scope: c.scope, deliverables: c.deliverables,
    assumptions: c.assumptions, exclusions: c.exclusions, programme: c.programme, vat_note: c.vat_note, terms: c.terms, issue_date: c.issue_date, valid_days: String(c.valid_days), vat: c.vat, vat_rate: vatPercent(c),
    lines: lineForms(c.lines, key) };
}
export const lineForms = (lines: readonly FeeLine[], key: () => string): LineForm[] =>
  lines.map((l) => ({ key: key(), description: l.description, kind: l.kind, qty: l.kind === "time" ? formatHundredths(l.qty) : "", rate: l.kind === "time" ? money(l.rate) : "", amount: l.kind === "fixed" ? money(l.amount) : "" }));

/**
 * A new draft from the opportunity: only what is safe to put in front of a client. The title, contact, dates and the fee excluding VAT
 * are carried over for review; the internal scope note, estimated hours, win probability and next action never are.
 */
export function prefill(o: Pick<Opportunity, "title" | "fee" | "delivery_start" | "delivery_end">, v: { attention: string; authorName: string; authorRole?: string; today: DateOnly }): ProposalContent {
  const programme = o.delivery_start && o.delivery_end ? `Expected start ${formatDateGB(o.delivery_start)}, expected completion ${formatDateGB(o.delivery_end)}.`
    : o.delivery_start ? `Expected start ${formatDateGB(o.delivery_start)}.` : o.delivery_end ? `Expected completion ${formatDateGB(o.delivery_end)}.` : "";
  const fee = o.fee === null ? null : Math.round(o.fee * 100);
  return { kind: "proposal", title: o.title.slice(0, TEXT_LIMITS.title), attention: v.attention.slice(0, TEXT_LIMITS.attention), client_address: "", author_name: v.authorName.slice(0, TEXT_LIMITS.author_name), author_role: (v.authorRole ?? "").slice(0, TEXT_LIMITS.author_role),
    scope: "", deliverables: "", assumptions: "", exclusions: "", programme, issue_date: v.today, valid_days: DEFAULT_VALID_DAYS,
    lines: fee !== null && fee > 0 ? [{ description: "Professional fee", kind: "fixed", amount: fee }] : [], vat: "excluded", vat_note: "", terms: "" };
}

/** The text a template document prints besides the template itself. General text that is kept but not printed, and stages or list items that are left out, are not searched, so it can't block a final copy. */
export function printedText(c: ProposalContent): unknown {
  const t = c.tender, on = <T extends { included: boolean }>(list: readonly T[]) => list.filter((x) => x.included);
  return [t ? { ...t, stages: on(t.stages), extras: on(t.extras), client_info: on(t.client_info), exclusions: on(t.exclusions) } : null,
    c.title, c.attention, c.client_address, c.author_name, c.author_role, c.vat === "none" ? c.vat_note : ""];
}

export type FormErrors = Partial<Record<string, string>>;
export type CheckedForm = { ok: true; value: ProposalContent } | { ok: false; errors: FormErrors };
const LABEL: Record<TextKey, string> = { title: "The title", attention: "The contact", client_address: "The client address", author_name: "The author", author_role: "The author's role", scope: "The scope",
  deliverables: "Deliverables", assumptions: "Assumptions", exclusions: "Exclusions", programme: "The programme note", vat_note: "The VAT reason", terms: "The terms" };

/** Checks a draft for saving. A draft may be incomplete, but every number must be a real amount and every text within its limit. */
export function checkForm(f: ProposalForm): CheckedForm {
  const errors: FormErrors = {};
  for (const k of TEXT_KEYS) if (f[k].trim().length > TEXT_LIMITS[k]) errors[k] = `${LABEL[k]} can be up to ${TEXT_LIMITS[k].toLocaleString("en-GB")} characters.`;
  if (!f.title.trim()) errors["title"] = "Give the document a title.";
  if (!isDateOnly(f.issue_date)) errors["issue_date"] = "Enter the date of issue.";
  const days = /^\d{1,3}$/.test(f.valid_days.trim()) ? Number(f.valid_days) : NaN;
  if (Number.isNaN(days) || days < 1 || days > 365) errors["valid_days"] = "Validity is a whole number of days, 1 to 365.";
  if (f.vat === "none" && !f.vat_note.trim()) errors["vat_note"] = "Say why no VAT is charged. It is printed on the document.";
  const rate = parseHundredths(f.vat_rate.trim() || "20");
  if (rate === null || rate > 10000) errors["vat_rate"] = "Enter the VAT rate as a percentage from 0 to 100.";
  // Every proposal uses the fee schedule: Stage 0 set-up once and the schedule are the only source of the fee.
  if (!f.commission) errors["commission"] = "The fee schedule is missing. Reload the page.";
  // With the guided template the stages are the fee lines, so the hidden manual lines are not checked or used.
  const formLines = f.tender || f.commission ? [] : f.lines;
  if (formLines.length > MAX_LINES) errors["lines"] = `A document can have up to ${MAX_LINES} fee lines.`;
  const lines: FeeLine[] = [];
  formLines.forEach((l, i) => {
    const description = l.description.trim();
    if (description.length > 300) errors[`line.${i}.description`] = "Keep the description to 300 characters.";
    const read = (field: "qty" | "rate" | "amount", max: number, what: string): number => {
      const raw = l[field].trim();
      const n = raw === "" ? 0 : parseHundredths(raw);
      if (n === null || n > max) { errors[`line.${i}.${field}`] = `Enter ${what} as a number with up to two decimal places.`; return 0; }
      return n;
    };
    if (l.kind === "time") lines.push({ description, kind: "time", qty: read("qty", 10_000_000, "the hours"), rate: read("rate", 100_000_000, "the hourly rate") });
    else lines.push({ description, kind: "fixed", amount: read("amount", 100_000_000_000, "the amount") });
  });
  const tender = f.tender ? checkTender(f.tender, errors) : null;
  if (Object.keys(errors).length) return { ok: false, errors };
  const t = (k: TextKey) => f[k].trim();
  return { ok: true, value: { kind: f.kind, title: t("title"), attention: t("attention"), client_address: t("client_address"), author_name: t("author_name"), author_role: t("author_role"), scope: t("scope"),
    deliverables: t("deliverables"), assumptions: t("assumptions"), exclusions: t("exclusions"), programme: t("programme"), issue_date: f.issue_date, valid_days: days, lines: f.commission ? commissionLines(f.commission) : tender ? tenderLines(tender) : lines, vat: f.vat,
    vat_note: f.vat === "none" ? t("vat_note") : "", terms: t("terms"), vat_rate: rate ?? DEFAULT_VAT_RATE, ...(tender ? { tender } : {}), ...(f.commission ? { commission: f.commission } : {}) } };
}

/**
 * What still stops a draft becoming a final revision. A business on the numbering standard needs the opportunity's
 * reserved project number first: this generator never issues one.
 */
export function finaliseProblems(c: ProposalContent, v: { standard: boolean; reference: string | null; open: boolean }): string[] {
  const out: string[] = [];
  if (!v.open) out.push("This opportunity is closed, so its proposal can't be changed or finalised.");
  if (v.standard && !v.reference) out.push("No project number is reserved for this opportunity. Reserve it on the opportunity first; nothing is issued from here.");
  if (!c.author_name) out.push("Say who the document is from.");
  if (!c.commission) return [...out, "This draft was written before the fee schedule. Check the schedule it has been converted to above, then save it."];
  if (c.commission) return [...out, ...commissionProblems(c.commission).map((k) => COMMISSION_PROBLEM[k] ?? k)];
  if (!c.scope) out.push("Write the scope of services.");
  if (!c.lines.length) out.push("Add at least one fee line.");
  if (c.lines.some((l) => !l.description)) out.push("Describe every fee line.");
  if (c.lines.some((l) => linePence(l) <= 0)) out.push("Every fee line needs an amount above zero.");
  return out;
}

const canonical = (v: unknown): string => (Array.isArray(v) ? `[${v.map(canonical).join(",")}]`
  : v && typeof v === "object" ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`).join(",")}}` : JSON.stringify(v ?? null));
/** True when two snapshots say the same thing apart from the revision letter, so a revision adds nothing. */
export const sameDocument = (a: ProposalSnapshot, b: ProposalSnapshot) => canonical({ ...a, revision: "" }) === canonical({ ...b, revision: "" });
