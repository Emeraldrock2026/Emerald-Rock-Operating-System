import { isDateOnly } from "./dates";

/**
 * The commission fee schedule inside a proposal (content.commission): one client schedule of stage | scope | deliverable | hours | rate | fee.
 * Stage 0 "Contractual engagement and project set-up" is charged once per commission: exactly two hours at the agreed hourly rate, inside the
 * total hours, however many services, edits or revisions there are. It is not one of the eight workflow stages.
 * Hours are hundredths of an hour and money is whole pence. The database repeats every rule (proposal_commission_clean, _lines, _problems).
 * No rate card or agreement wording lives in this file: those belong to each business and are read from its own settings.
 */
export interface FeeLineTime { description: string; kind: "time"; qty: number; rate: number }
export const STAGE0 = { label: "Stage 0", title: "Contractual engagement and project set-up", qty: 200 } as const;
export const STAGE0_LINE = `${STAGE0.label} – ${STAGE0.title}`;
/** New proposals and commercial defaults charge travel at 55p a mile. Earlier documents and expenses keep what they said. */
export const DEFAULT_MILEAGE_PENCE = 55;

export type ScheduleMode = "simple" | "detailed";
export type InvoiceKind = "last_thursday" | "weekly" | "fortnightly" | "milestone" | "completion" | "custom";
export const INVOICE_KINDS: InvoiceKind[] = ["last_thursday", "weekly", "fortnightly", "milestone", "completion", "custom"];
export const INVOICE_LABEL: Record<InvoiceKind, string> = { last_thursday: "Monthly, on the last Thursday", weekly: "Weekly", fortnightly: "Fortnightly", milestone: "On each agreed milestone", completion: "On completion", custom: "Other (describe)" };

export interface ScheduleStage { label: string; title: string; scope: string; deliverable: string; grade: string; qty: number; rate: number }
export interface CommissionTerms { invoice: InvoiceKind; invoice_detail: string; payment_days: number; day_qty: number; lunch_minutes: number; overtime: string; mileage_pence: number; expenses: string }
export interface RateCardRow { grade: string; rate: number; max: number | null }
export interface ContractDetails { form: string; edition: string; options: string; amendments: string; quotation: string }
export const CLIENT_KEYS = ["company_no", "registered_address", "vat_no", "accounts_contact", "timesheet_approver", "po_number", "location", "software"] as const;
export type ClientKey = (typeof CLIENT_KEYS)[number];
export const CLIENT_LABEL: Record<ClientKey, string> = { company_no: "Company number", registered_address: "Registered office", vat_no: "VAT number", accounts_contact: "Accounts contact", timesheet_approver: "Timesheet approver", po_number: "Purchase order", location: "Project location", software: "Planning software" };
export interface AgreementClause { ref: string; text: string; level: number }
export interface CommissionContent {
  services: string[]; mode: ScheduleMode; total_qty: number; rate: number; rate_label: string; stage0_scope: string; stage0_deliverable: string; stages: ScheduleStage[];
  /** Schedule 1 dates: when the services start and are due to finish. Both are needed before a final copy. */
  dates: { commencement: string; completion: string };
  terms: CommissionTerms; show_rate_card: boolean; rate_card: RateCardRow[]; contract: ContractDetails; client: Record<ClientKey, string>;
  agreement?: { version: number; clauses: AgreementClause[] };
}

const pad2 = (n: number) => String(n).padStart(2, "0");
const gbp = (p: number) => `£${Math.floor(p / 100).toLocaleString("en-GB")}.${pad2(p % 100)}`;
const hrs = (h: number) => `${Math.floor(h / 100)}${h % 100 ? `.${pad2(h % 100).replace(/0$/, "")}` : ""}`;
const pence = (qty: number, rate: number) => Math.floor((qty * rate + 50) / 100);

/** Hours by where they sit: the fixed set-up, delivery hours given to a stage, and what is left of the total. Remaining is negative when stages exceed the total. */
export function allowance(m: Pick<CommissionContent, "mode" | "total_qty" | "stages">): { setup: number; delivery: number; allocated: number; remaining: number } {
  const allocated = m.mode === "detailed" ? m.stages.reduce((a, s) => a + s.qty, 0) : 0;
  const delivery = m.total_qty - STAGE0.qty;
  return { setup: STAGE0.qty, delivery, allocated, remaining: delivery - allocated };
}

const stageLine = (s: ScheduleStage) => `${s.label}${s.title ? ` – ${s.title}` : ""}${s.grade ? ` (${s.grade})` : ""}`;
/** The fee lines a schedule produces: set-up once, each priced stage, then any delivery hours not given to a stage as one subtotal. Nothing is counted twice. */
export function commissionLines(m: Pick<CommissionContent, "mode" | "total_qty" | "rate" | "stages">): FeeLineTime[] {
  const a = allowance(m);
  const out: FeeLineTime[] = [{ description: STAGE0_LINE, kind: "time", qty: STAGE0.qty, rate: m.rate }];
  if (m.mode === "detailed") for (const s of m.stages) if (s.qty > 0) out.push({ description: stageLine(s), kind: "time", qty: s.qty, rate: s.rate });
  if (a.remaining > 0) out.push({ description: m.mode === "simple" ? "Delivery" : "Delivery – not yet allocated to a stage", kind: "time", qty: a.remaining, rate: m.rate });
  return out;
}

export interface ScheduleRow { stage: string; scope: string; deliverable: string; qty: number | null; rate: number | null; fee: number | null; fixed: boolean }
/** The one client schedule. In the simple basis delivery stages carry no hours of their own and one delivery row carries the subtotal. */
export function scheduleRows(m: CommissionContent): ScheduleRow[] {
  const a = allowance(m);
  const rows: ScheduleRow[] = [{ stage: STAGE0_LINE, scope: m.stage0_scope, deliverable: m.stage0_deliverable, qty: STAGE0.qty, rate: m.rate, fee: pence(STAGE0.qty, m.rate), fixed: true }];
  for (const s of m.stages) {
    const priced = m.mode === "detailed" && s.qty > 0;
    rows.push({ stage: stageLine(s), scope: s.scope, deliverable: s.deliverable, qty: priced ? s.qty : null, rate: priced ? s.rate : null, fee: priced ? pence(s.qty, s.rate) : null, fixed: false });
  }
  if (a.remaining > 0) rows.push({ stage: m.mode === "simple" ? "Delivery (all stages above)" : "Delivery – not yet allocated to a stage", scope: "", deliverable: "", qty: a.remaining, rate: m.rate, fee: pence(a.remaining, m.rate), fixed: false });
  return rows;
}
export const scheduleSubtotal = (m: CommissionContent) => commissionLines(m).reduce((t, l) => t + pence(l.qty, l.rate), 0);

/** One generated sentence for the fee, so the figure is typed once and read the same everywhere. */
export function feeSummary(m: CommissionContent): string {
  const a = allowance(m), sub = scheduleSubtotal(m);
  const rates = new Set(commissionLines(m).map((l) => l.rate));
  const at = rates.size === 1 ? ` at ${gbp(m.rate)} an hour` : " at the rates shown";
  return `${hrs(m.total_qty)} hours inclusive${at}: ${gbp(sub)} excluding VAT, being ${hrs(a.setup)} hours of set-up and ${hrs(Math.max(a.delivery, 0))} hours of delivery.`;
}

/** How invoices are described. The agreement clause, the payment terms and the commercial schedule all use this one phrase. */
export function invoicePhrase(t: Pick<CommissionTerms, "invoice" | "invoice_detail">): string {
  switch (t.invoice) {
    case "last_thursday": return "monthly, on the last Thursday of each month,";
    case "weekly": return "weekly";
    case "fortnightly": return "fortnightly";
    case "milestone": return "on completion of each agreed milestone";
    case "completion": return "on completion of the Consultancy Services";
    default: return t.invoice_detail.trim();
  }
}
/** The commercial terms printed under the schedule. */
export function termsStatements(t: CommissionTerms): { label: string; text: string }[] {
  const lunch = t.lunch_minutes === 60 ? "a one-hour lunch break" : t.lunch_minutes > 0 ? `a ${t.lunch_minutes}-minute lunch break` : "no lunch break";
  return [
    { label: "Invoicing", text: `Invoices are submitted ${invoicePhrase(t)} or at such other times as may be agreed. Payment is due ${t.payment_days} days from the date of the invoice.`.replace(", or", " or") },
    { label: "Working day", text: `Hourly rates are based on ${hrs(t.day_qty).startsWith("8") ? "an" : "a"} ${hrs(t.day_qty)}-hour working day with ${lunch}. ${t.overtime}`.trim() },
    { label: "Travel", text: `Mileage is charged at ${t.mileage_pence}p (${gbp(t.mileage_pence)}) per mile.` },
    { label: "Expenses", text: t.expenses },
  ].filter((x) => x.text.trim());
}
/** Mileage in whole pence for miles given in tenths, at this document's own rate. */
export const mileagePence = (tenthsOfMiles: number, pencePerMile: number) => Math.floor((tenthsOfMiles * pencePerMile + 5) / 10);

export const MERGE_KEYS = ["invoice_frequency", "payment_days", "project_number", "client_name", "client_company_no", "client_address", "agreement_date"] as const;
export type MergeKey = (typeof MERGE_KEYS)[number];
const BLANK: Record<MergeKey, string> = { invoice_frequency: "[invoice frequency]", payment_days: "[days]", project_number: "[project number]", client_name: "[Client]", client_company_no: "[client company number]", client_address: "[client registered office]", agreement_date: "[date of signature]" };
/** Fills the agreement's merge fields. A value that is not known prints as a visible bracketed gap, never as a guess. */
export function mergeAgreement(clauses: readonly AgreementClause[], v: Partial<Record<MergeKey, string>>): AgreementClause[] {
  return clauses.map((c) => ({ ...c, text: c.text.replace(/\{\{(\w+)\}\}/g, (all, k: string) => ((MERGE_KEYS as readonly string[]).includes(k) ? (v[k as MergeKey]?.trim() || BLANK[k as MergeKey]) : all)) }));
}
export function agreementValues(m: CommissionContent, v: { reference: string | null; clientName: string }): Partial<Record<MergeKey, string>> {
  return { invoice_frequency: invoicePhrase(m.terms), payment_days: String(m.terms.payment_days), project_number: v.reference ?? "", client_name: v.clientName, client_company_no: m.client.company_no, client_address: m.client.registered_address.replace(/\s*\n\s*/g, ", ") };
}
/** Merge fields still empty in the agreement as it would print (the signature date is completed on signing). */
export const agreementGaps = (m: CommissionContent, v: { reference: string | null; clientName: string }): string[] =>
  m.agreement ? [...new Set(mergeAgreement(m.agreement.clauses, agreementValues(m, v)).flatMap((c) => c.text.match(/\[(?:invoice frequency|days|project number|Client|client company number|client registered office)\]/g) ?? []))] : [];

export const COMMISSION_PROBLEM: Record<string, string> = {
  commission_rate: "Enter the agreed hourly rate.",
  commission_over: "The stages hold more hours than the total. Raise the total or reduce a stage.",
  commission_reconcile: "The detailed split does not add up to the total hours yet. Allocate the remaining delivery hours or change the total.",
  commission_stage_price: "A stage with hours needs an hourly rate.",
  commission_stage_title: "Name every stage that has hours.",
  commission_invoice: "Describe the invoicing schedule.",
  commission_lines: "The fee lines no longer match the schedule. Save the draft again.",
  commission_dates: "Enter the commencement and completion dates in Schedule 1.",
  commission_dates_order: "Completion can't be before commencement.",
  commission_scope: "Describe the delivery work: add at least one stage with a title and scope.",
};
/** What stops a schedule being issued, as the database's keys. A draft may be saved with any of these. */
export function commissionProblems(m: CommissionContent): string[] {
  const a = allowance(m), out: string[] = [];
  if (m.rate <= 0) out.push("commission_rate");
  if (a.remaining < 0) out.push("commission_over");
  else if (m.mode === "detailed" && a.remaining !== 0) out.push("commission_reconcile");
  if (m.mode === "detailed" && m.stages.some((s) => s.qty > 0 && s.rate <= 0)) out.push("commission_stage_price");
  if (m.mode === "detailed" && m.stages.some((s) => s.qty > 0 && !s.title.trim())) out.push("commission_stage_title");
  if (m.terms.invoice === "custom" && !m.terms.invoice_detail.trim()) out.push("commission_invoice");
  if (!m.dates.commencement || !m.dates.completion) out.push("commission_dates");
  else if (m.dates.completion < m.dates.commencement) out.push("commission_dates_order");
  if (m.total_qty > STAGE0.qty && !m.stages.some((s) => s.title.trim() && s.scope.trim())) out.push("commission_scope");
  return out;
}

/** The business's master commercial settings. Editing a proposal never changes these. */
export interface ContractProfile { key: string; label: string; terms: string[]; note: string }
export interface ServiceStage { key: string; title: string; scope: string; deliverable: string }
export interface ServiceTemplate { included: ServiceStage[]; excluded: { key: string; text: string }[] }
export interface MasterSettings {
  grades: RateCardRow[]; founder_rate: number | null; options: Record<string, string[]>; contracts: ContractProfile[];
  defaults: CommissionTerms & { valid_days: number; vat: "add_20" | "excluded" | "none" }; services: Record<string, ServiceTemplate>;
}
export const OTHER = "Other";
/** A dropdown answer of "Other" only counts once its detail is typed. */
export const otherProblem = (value: string, detail: string) => (value === OTHER && !detail.trim() ? "Say what “Other” is." : null);
export const choiceText = (value: string, detail: string) => (value === OTHER ? detail.trim() : value);

/** Rates a person may pick as the agreed rate: each grade (a range offers both ends; any figure inside it can be typed) and the negotiated option. */
export function rateChoices(s: Pick<MasterSettings, "grades" | "founder_rate">): { label: string; rate: number }[] {
  const out = s.grades.flatMap((g) => (g.max !== null && g.max > g.rate ? [{ label: `${g.grade} (from)`, rate: g.rate }, { label: `${g.grade} (to)`, rate: g.max }] : [{ label: g.grade, rate: g.rate }]));
  return s.founder_rate !== null ? [...out, { label: "Founder negotiated rate", rate: s.founder_rate }] : out;
}
export const rateCardText = (g: RateCardRow) => (g.max !== null && g.max > g.rate ? `${gbp(g.rate)} to ${gbp(g.max)}` : gbp(g.rate));

/** A new schedule from the master settings: total hours start at the two set-up hours and no rate is assumed. */
export function newCommission(s: MasterSettings, dates: { commencement?: string | null; completion?: string | null } = {}): CommissionContent {
  const { valid_days: _v, vat: _t, ...terms } = s.defaults;
  return { services: [], mode: "simple", total_qty: STAGE0.qty, rate: 0, rate_label: "", stage0_scope: "Client onboarding, contract confirmation and project set-up, charged once for the commission.", stage0_deliverable: "Signed appointment and project set-up.",
    stages: [], dates: { commencement: dates.commencement ?? "", completion: dates.completion ?? "" }, terms: { ...terms }, show_rate_card: s.grades.length > 0, rate_card: s.grades.map((g) => ({ ...g })), contract: { form: "", edition: "", options: "", amendments: "", quotation: "" },
    client: { company_no: "", registered_address: "", vat_no: "", accounts_contact: "", timesheet_approver: "", po_number: "", location: "", software: "" } };
}

export interface ServiceConflict { key: string; title: string; excludedBy: string }
/**
 * Stages for the chosen services, in the order chosen. A stage two services share appears once. Where one service includes work another
 * excludes, the work stays in, the exclusion is dropped and the clash is reported so a person decides.
 */
export function combineServices(codes: readonly string[], templates: Record<string, ServiceTemplate>): { stages: ScheduleStage[]; exclusions: string[]; conflicts: ServiceConflict[] } {
  const seen = new Map<string, ServiceStage>(), excl = new Map<string, { text: string; by: string }>();
  for (const code of codes) {
    const t = templates[code];
    if (!t) continue;
    for (const s of t.included) if (!seen.has(s.key)) seen.set(s.key, s);
    for (const e of t.excluded) if (!excl.has(e.key)) excl.set(e.key, { text: e.text, by: code });
  }
  const conflicts: ServiceConflict[] = [];
  for (const [key, e] of excl) { const s = seen.get(key); if (s) conflicts.push({ key, title: s.title, excludedBy: e.by }); }
  const stages = [...seen.values()].map((s, i): ScheduleStage => ({ label: `Stage ${i + 1}`, title: s.title, scope: s.scope, deliverable: s.deliverable, grade: "", qty: 0, rate: 0 }));
  return { stages, exclusions: [...excl].filter(([k]) => !seen.has(k)).map(([, e]) => e.text), conflicts };
}
/** Renumbers stages after an add, remove or reorder, keeping labels a person typed themselves. */
export const relabel = (stages: readonly ScheduleStage[]): ScheduleStage[] => stages.map((s, i) => (/^Stage \d+$/.test(s.label) || !s.label.trim() ? { ...s, label: `Stage ${i + 1}` } : s));

const isInt = (v: unknown, min: number, max: number): v is number => Number.isSafeInteger(v) && (v as number) >= min && (v as number) <= max;
const str = (o: Record<string, unknown>, k: string) => (typeof o[k] === "string" ? (o[k] as string) : "");
const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const rows = (v: unknown): RateCardRow[] | null => {
  if (!Array.isArray(v)) return null;
  const out: RateCardRow[] = [];
  for (const g of v) { const r = obj(g); if (!r || !isInt(r["rate"], 0, 100_000_000) || !(r["max"] == null || isInt(r["max"], 0, 100_000_000))) return null; out.push({ grade: str(r, "grade"), rate: r["rate"], max: (r["max"] as number | null) ?? null }); }
  return out;
};
const readTerms = (v: unknown): CommissionTerms | null => {
  const t = obj(v);
  if (!t || !INVOICE_KINDS.includes(t["invoice"] as InvoiceKind) || !isInt(t["payment_days"], 0, 120) || !isInt(t["day_qty"], 100, 2400) || !isInt(t["lunch_minutes"], 0, 180) || !isInt(t["mileage_pence"], 0, 1000)) return null;
  return { invoice: t["invoice"] as InvoiceKind, invoice_detail: str(t, "invoice_detail"), payment_days: t["payment_days"], day_qty: t["day_qty"], lunch_minutes: t["lunch_minutes"], overtime: str(t, "overtime"), mileage_pence: t["mileage_pence"], expenses: str(t, "expenses") };
};
/** Reads a stored schedule; null when it isn't in the expected shape. */
export function readCommission(raw: unknown): CommissionContent | null {
  const r = obj(raw);
  if (!r || (r["mode"] !== "simple" && r["mode"] !== "detailed") || !isInt(r["total_qty"], STAGE0.qty, 10_000_000) || !isInt(r["rate"], 0, 100_000_000) || !Array.isArray(r["stages"]) || !Array.isArray(r["services"])) return null;
  const terms = readTerms(r["terms"]), card = rows(r["rate_card"]), contract = obj(r["contract"]), client = obj(r["client"]);
  if (!terms || !card || !contract || !client) return null;
  const stages: ScheduleStage[] = [];
  for (const s of r["stages"]) { const o = obj(s); if (!o || !isInt(o["qty"], 0, 10_000_000) || !isInt(o["rate"], 0, 100_000_000)) return null; stages.push({ label: str(o, "label"), title: str(o, "title"), scope: str(o, "scope"), deliverable: str(o, "deliverable"), grade: str(o, "grade"), qty: o["qty"], rate: o["rate"] }); }
  const ag = r["agreement"] == null ? null : obj(r["agreement"]);
  if (r["agreement"] != null && (!ag || !isInt(ag["version"], 1, 100_000) || !Array.isArray(ag["clauses"]))) return null;
  const dt = obj(r["dates"]) ?? {}, day = (k: string) => (isDateOnly(str(dt, k)) ? str(dt, k) : "");
  return { services: (r["services"] as unknown[]).filter((x): x is string => typeof x === "string"), mode: r["mode"], total_qty: r["total_qty"], rate: r["rate"], rate_label: str(r, "rate_label"), stage0_scope: str(r, "stage0_scope"), stage0_deliverable: str(r, "stage0_deliverable"), stages, dates: { commencement: day("commencement"), completion: day("completion") }, terms,
    show_rate_card: r["show_rate_card"] === true, rate_card: card, contract: { form: str(contract, "form"), edition: str(contract, "edition"), options: str(contract, "options"), amendments: str(contract, "amendments"), quotation: str(contract, "quotation") },
    client: Object.fromEntries(CLIENT_KEYS.map((k) => [k, str(client, k)])) as Record<ClientKey, string>,
    ...(ag ? { agreement: { version: ag["version"] as number, clauses: (ag["clauses"] as unknown[]).map((c) => { const o = obj(c) ?? {}; return { ref: str(o, "ref"), text: str(o, "text"), level: isInt(o["level"], 0, 2) ? (o["level"] as number) : 0 }; }) } } : {}) };
}
/** Reads master settings as the database returns them; null when they can't be read. */
export function readMaster(raw: unknown): MasterSettings | null {
  const r = obj(raw); if (!r) return null;
  const grades = rows(r["grades"]), d = obj(r["defaults"]), terms = readTerms(r["defaults"]);
  if (!grades || !d || !terms || !isInt(d["valid_days"], 1, 365) || (d["vat"] !== "add_20" && d["vat"] !== "excluded" && d["vat"] !== "none") || !Array.isArray(r["contracts"])) return null;
  const options: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(obj(r["options"]) ?? {})) options[k] = Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  const services: Record<string, ServiceTemplate> = {};
  for (const [k, v] of Object.entries(obj(r["services"]) ?? {})) { const o = obj(v); if (o && Array.isArray(o["included"]) && Array.isArray(o["excluded"])) services[k] = o as unknown as ServiceTemplate; }
  return { grades, founder_rate: isInt(r["founder_rate"], 1, 100_000_000) ? r["founder_rate"] : null, options,
    contracts: (r["contracts"] as unknown[]).flatMap((c) => { const o = obj(c); return o ? [{ key: str(o, "key"), label: str(o, "label"), terms: Array.isArray(o["terms"]) ? (o["terms"] as unknown[]).filter((x): x is string => typeof x === "string") : [], note: str(o, "note") }] : []; }),
    defaults: { ...terms, valid_days: d["valid_days"], vat: d["vat"] }, services };
}
/** Client details taken once from an approved onboarding form, for the proposal, the agreement and later stages. Only what the form holds; nothing is made up. */
export function prefillFromOnboarding(snapshot: unknown): Partial<Record<ClientKey, string>> & { attention?: string; start?: string; finish?: string; scope?: string; contract_form?: string; contract_options?: string; services?: string[] } {
  const s = obj(snapshot); if (!s) return {};
  const e = obj(s["entity"]) ?? {}, p = obj(s["project"]) ?? {}, c = obj(s["commercial"]) ?? {};
  const contacts = Array.isArray(s["contacts"]) ? (s["contacts"] as unknown[]).map(obj).filter((x): x is Record<string, unknown> => !!x) : [];
  const who = (role: string) => { const x = contacts.find((k) => Array.isArray(k["roles"]) && (k["roles"] as unknown[]).includes(role)); return x ? [str(x, "name"), str(x, "email")].filter(Boolean).join(", ") : ""; };
  const out: ReturnType<typeof prefillFromOnboarding> = {};
  const put = (k: ClientKey, v: string) => { if (v.trim()) out[k] = v.trim(); };
  put("company_no", str(e, "company_number")); put("registered_address", str(e, "registered_address")); put("vat_no", str(e, "vat_number"));
  put("accounts_contact", who("accounts")); put("timesheet_approver", who("timesheet_approver")); put("po_number", str(c, "po_number"));
  put("location", [str(p, "location"), str(p, "postcode")].filter(Boolean).join(", ")); put("software", str(p, "software"));
  const primary = who("primary"); if (primary) out.attention = primary.split(",")[0]!;
  if (isDateOnly(str(p, "start_date"))) out.start = str(p, "start_date");
  if (isDateOnly(str(p, "finish_date"))) out.finish = str(p, "finish_date");
  if (str(p, "scope_request").trim()) out.scope = str(p, "scope_request").trim();
  if (str(p, "contract_form").trim()) out.contract_form = str(p, "contract_form").trim();
  if (str(p, "contract_option").trim()) out.contract_options = str(p, "contract_option").trim();
  if (Array.isArray(p["services"]) && p["services"].length) out.services = (p["services"] as unknown[]).filter((x): x is string => typeof x === "string");
  return out;
}
