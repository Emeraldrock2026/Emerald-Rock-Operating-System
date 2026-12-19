import { formatDateGB, isDateOnly, type DateOnly } from "./dates";
import type { Opportunity } from "./opportunities";
import { formatHundredths, parseHundredths, type FeeLine } from "./proposals";

/**
 * The optional guided "ERC tender planning" proposal: a contract confirmation note, Schedule 1, scope by stage, fee estimate,
 * client information required and exclusions. It lives inside an ordinary proposal draft (content.tender), so drafts, versions,
 * the PDF and final revisions are the same ones. The stages' hours and rates are the only source of the fee lines.
 * Wording is reusable ERC wording with client specifics removed; no client, project, rate or hours from a past job is held here.
 * The database repeats every check (proposal_tender_clean, proposal_tender_lines, proposal_problems).
 */
export const TENDER_TEMPLATE = "erc_tender";
export type FeeBasis = "estimate" | "fixed";
export interface TenderStage { included: boolean; label: string; title: string; objective: string; actions: string; deliverables: string; resource: string; qty: number; rate: number }
export interface TenderItem { included: boolean; text: string }
export const TENDER_TEXT = { timesheet_contact: 200, invoice_contact: 200, hours_of_work: 1500, disbursements: 1500, payment_terms: 1500, facilities: 1500, insurance: 1500, introduction: 3000, project_summary: 3000,
  procurement_route: 200, form_of_contract: 200, end_client: 200, key_reviews: 2000, fee_note: 1500, timeline: 2000, agreement: 12000 } as const;
export type TenderTextKey = keyof typeof TENDER_TEXT;
const TEXT_KEYS = Object.keys(TENDER_TEXT) as TenderTextKey[];
export const STAGE_TEXT = { label: 20, title: 120, objective: 500, actions: 3000, deliverables: 2000, resource: 80 } as const;
type StageTextKey = keyof typeof STAGE_TEXT;
const STAGE_KEYS = Object.keys(STAGE_TEXT) as StageTextKey[];
export const ITEM_TEXT = 400, MAX_ITEMS = 20, MAX_STAGES = 8;
type ListKey = "extras" | "client_info" | "exclusions";
const LIST_KEYS: ListKey[] = ["extras", "client_info", "exclusions"];
type DateKey = "commencement" | "completion" | "return_date";
const DATE_KEYS: DateKey[] = ["commencement", "completion", "return_date"];

export type TenderContent = Record<TenderTextKey, string> & Record<DateKey, DateOnly | ""> & { return_time: string; fee_basis: FeeBasis; stages: TenderStage[] } & Record<ListKey, TenderItem[]>;

export const STEPS = ["Contract confirmation note", "Schedule 1 – Nature of consultancy services", "Scope by stage", "Estimate of fee and timeline", "Client information and exclusions", "Review"] as const;
export const FEE_BASIS_LABEL: Record<FeeBasis, string> = { estimate: "Estimated fee allowance (actual hours at the agreed rates)", fixed: "Fixed fee" };

/** ERC's standard wording, offered for editing when the template is chosen. */
export const ERC_WORDING = {
  hours_of_work: "The applicable hourly rate is based upon an 8-hour working day excluding lunch. All hours worked will count against the agreed fee allowance at the applicable hourly rate unless otherwise agreed in writing. Due to the nature and timescale of tender commissions, working hours may be undertaken flexibly, including evenings and weekends where reasonably required to maintain the agreed tender programme.",
  disbursements: "Travel will be charged at 55p per mile. Other expenses, such as train fares, tolls, parking, hotel accommodation and subsistence, will be charged at cost, with receipts provided.",
  payment_terms: "Consultancy Invoices for services rendered will either be submitted for payment bi-weekly or at such other times as the Company may decide. The due date for payment is the date of the invoice. The final date for payment is 14 days from the date of the invoice unless otherwise stated on the invoice.",
} as const;

const stage = (label: string, title: string, objective: string, actions: string, deliverables: string): TenderStage => ({ included: true, label, title, objective, actions, deliverables, resource: "", qty: 0, rate: 0 });
/** Stages 0 to 4 as issued, with the client's name replaced by "the client". Hours and rates always start empty. */
export const defaultStages = (): TenderStage[] => [
  stage("Stage 0", "Project setup and contractual engagement", "Project mobilisation, confirmation of the tender planning brief and agreement of required deliverables.",
    "Process client onboarding and establish the required client and project information. Hold an initial tender planning meeting with the client team to confirm the scope, tender requirements, key dates, programme format and required submission deliverables.",
    "Fee Proposal and confirmation of scope, programme requirements and tender deliverables."),
  stage("Stage 1", "Tender Review & Planning Strategy", "Review and understand the available tender information, project requirements, constraints and proposed delivery strategy.",
    "Review the relevant tender documentation, drawings, specifications, contract information and employer requirements made available by the client. Identify key contractual dates, sectional or access requirements, design and procurement constraints, construction interfaces and other programme-critical information. Engage with the tender team to understand the proposed construction methodology, logistics, phasing, temporary works and key supply-chain assumptions.",
    "Review of the tender and contract information. Attendance at tender planning workshops to establish key dates, constraints, methodology, sequencing, design, procurement and delivery strategy. Develop Initial logistics & phasing plan."),
  stage("Stage 2", "Tender Programme Development", "Development of the tender programme based upon the agreed construction methodology and tender strategy.",
    "Develop a fully logic-linked tender programme incorporating, where applicable: Pre-construction and mobilisation activities. Design development, approvals and information release. Procurement and key subcontractor activities. Site establishment and enabling works. Construction activities and agreed sequencing. Testing, commissioning and completion activities. Key contractual and tender milestones. Client, stakeholder and third-party interfaces. Appropriate allowances for identified programme risks and constraints. Activity durations and sequencing will be developed collaboratively with the client tender team using available project information, proposed methodology and relevant construction experience.",
    "Development of a fully logic-linked tender programme from first principles, incorporating the agreed construction sequence, design, procurement, key interfaces, milestones and contract requirements."),
  stage("Stage 3", "Programme Review & Tender Assurance", "Review and optimisation of the developed programme prior to tender submission.",
    "Undertake programme integrity and logic checks to confirm that the programme provides a coherent and credible representation of the proposed delivery strategy. Review the critical and near-critical paths, key interfaces, programme constraints and opportunities for optimisation. Incorporate agreed amendments arising from tender reviews and workshops with the client team. Ensure the final programme clearly communicates the proposed construction methodology and supports the wider tender submission.",
    "Programme integrity review, critical path analysis and collaborative review with the client tender team. Incorporation of agreed comments, methodology development and programme optimisation."),
  stage("Stage 4", "Final Tender Deliverables", "Finalisation and issue of the agreed tender planning deliverables.",
    "Incorporate final agreed tender amendments and issue the completed programme in the agreed native and PDF formats, together with any other programme outputs expressly identified within the agreed deliverables. Following submission, Emerald Rock Consultancy will retain an electronic record of the final tender programme and associated planning deliverables in accordance with its project document-control procedures.",
    "Finalisation and issue of the tender programme in native and PDF formats, together with an indicative high-level workforce/resource profile to support welfare and tender planning, ready for inclusion within the tender submission."),
];
const items = (included: boolean, texts: string[]): TenderItem[] => texts.map((text) => ({ included, text }));
export const DEFAULT_EXTRAS = ["Site visit report", "Logistics and phasing plans", "Plant and welfare schedules", "Risk inputs", "Settlement presentation", "Programme narrative"];
export const DEFAULT_CLIENT_INFO = [
  "The tender pack, including drawings, specifications, employer's requirements and any tender addenda.",
  "Contract milestones, including key dates and any sectional completion or access requirements.",
  "Current design information, with design responsibilities and information release assumptions.",
  "Site access arrangements, constraints and logistics information.",
  "Quantities, where available, to support activity durations.",
  "Supply chain input on lead-in periods, durations and outputs for key packages.",
  "The client's programme standards, templates and required submission format.",
];
export const DEFAULT_EXCLUSIONS = ["Surveys.", "Cash loading of the programme.", "Detailed lifting studies.", "4D modelling.", "Post-tender support."];
export const DEFAULT_KEY_REVIEWS = "Initial tender planning meeting – [Date]\nTender planning workshop – [Date]\nProgramme review with the tender team – [Date]\nFinal programme issue – [Date]";

/** A fresh template for an opportunity. Only its expected dates and tender deadline are carried over; hours and rates are never filled in. */
export function newTender(o: Pick<Opportunity, "delivery_start" | "delivery_end" | "submission_deadline">): TenderContent {
  return { timesheet_contact: "", invoice_contact: "", ...ERC_WORDING, facilities: "", insurance: "",
    introduction: "This schedule describes the tender planning services to be provided in support of the client's tender submission.", project_summary: "", procurement_route: "", form_of_contract: "", end_client: "",
    key_reviews: DEFAULT_KEY_REVIEWS, fee_note: "", timeline: "", agreement: "", commencement: o.delivery_start ?? "", completion: o.delivery_end ?? "", return_date: o.submission_deadline ?? "", return_time: "",
    fee_basis: "estimate", stages: defaultStages(), extras: items(false, DEFAULT_EXTRAS), client_info: items(true, DEFAULT_CLIENT_INFO), exclusions: items(true, DEFAULT_EXCLUSIONS) };
}

export const stageLineLabel = (s: Pick<TenderStage, "label" | "title" | "resource">) => `${s.label}${s.title ? ` – ${s.title}` : ""}${s.resource ? ` (${s.resource})` : ""}`;
/** The fee lines: one hours × rate line per included stage, in order, and nothing else. */
export const tenderLines = (t: Pick<TenderContent, "stages">): FeeLine[] => t.stages.filter((s) => s.included).map((s) => ({ description: stageLineLabel(s), kind: "time", qty: s.qty, rate: s.rate }));
/** Total hours of the included stages, in hundredths. */
export const tenderHours = (t: Pick<TenderContent, "stages">) => t.stages.filter((s) => s.included).reduce((a, s) => a + s.qty, 0);

/** What the document says about how the fee is charged. */
export function feeBasisStatement(basis: FeeBasis, consultancy: string): string {
  return basis === "estimate"
    ? `The fee is an estimated allowance. Fees are charged for the actual hours worked at the agreed rates. ${consultancy} will notify the client before the allowance is forecast to be exceeded, and any material change will be agreed before additional work is undertaken.`
    : "The fee is fixed for the scope and deliverables described in this document. Any material change will be agreed before additional work is undertaken.";
}
export const NO_AGREEMENT = "No consultancy agreement terms are included in this document. A separate consultancy agreement is required.";
export const tenderReturn = (t: Pick<TenderContent, "return_date" | "return_time">) => (t.return_date ? `${formatDateGB(t.return_date)}${t.return_time ? ` at ${t.return_time}` : ""}` : "");

const PLACEHOLDER = /\[\s*(time|date)\s*\]/i;
/** Every [Time] or [Date] left in any text of the document. */
export function hasPlaceholder(v: unknown): boolean {
  if (typeof v === "string") return PLACEHOLDER.test(v);
  if (Array.isArray(v)) return v.some(hasPlaceholder);
  return !!v && typeof v === "object" && Object.values(v).some(hasPlaceholder);
}

export interface TenderProblem { step: number; text: string }
/** What stops a template document becoming final, with the step that fixes each. `whole` is the full document content, searched for placeholders. */
export function tenderProblems(t: TenderContent, whole: unknown): TenderProblem[] {
  const out: TenderProblem[] = [];
  if (!t.commencement || !t.completion) out.push({ step: 0, text: "Enter the commencement and completion dates." });
  else if (t.completion < t.commencement) out.push({ step: 0, text: "Completion can't be before commencement." });
  if (!t.payment_terms) out.push({ step: 0, text: "Enter the payment terms." });
  if (!t.project_summary) out.push({ step: 1, text: "Write the project summary." });
  if (!t.return_date || !t.return_time) out.push({ step: 1, text: "Enter the tender return date and time." });
  if (!t.stages.some((s) => s.included)) out.push({ step: 2, text: "Include at least one stage." });
  for (const s of t.stages) {
    if (s.included && !s.title) out.push({ step: 2, text: `${s.label} needs a title.` });
    if (s.included && (s.qty <= 0 || s.rate <= 0)) out.push({ step: 3, text: `${s.label} is included but has no ${s.qty <= 0 ? "hours" : "rate"}.` });
    if (!s.included && (s.qty > 0 || s.rate > 0)) out.push({ step: 3, text: `${s.label} is left out but still has hours or a rate. Clear them, or include the stage.` });
  }
  if (hasPlaceholder(whole)) out.push({ step: 5, text: "A [Date] or [Time] placeholder is still in the text. Replace it or remove the line." });
  return out;
}

// ---- Reading a stored draft ----
const str = (r: Record<string, unknown>, k: string) => (typeof r[k] === "string" ? (r[k] as string) : "");
const whole = (v: unknown) => (Number.isSafeInteger(v) && (v as number) >= 0 ? (v as number) : null);
export function readTender(raw: unknown): TenderContent | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if ((r["fee_basis"] !== "estimate" && r["fee_basis"] !== "fixed") || !Array.isArray(r["stages"])) return null;
  const stages: TenderStage[] = [];
  for (const s of r["stages"] as Record<string, unknown>[]) {
    const qty = whole(s?.["qty"]), rate = whole(s?.["rate"]);
    if (!s || typeof s["included"] !== "boolean" || qty === null || rate === null) return null;
    stages.push({ included: s["included"], label: str(s, "label"), title: str(s, "title"), objective: str(s, "objective"), actions: str(s, "actions"), deliverables: str(s, "deliverables"), resource: str(s, "resource"), qty, rate });
  }
  const list = (k: ListKey): TenderItem[] | null => {
    if (!Array.isArray(r[k])) return null;
    const out: TenderItem[] = [];
    for (const i of r[k] as Record<string, unknown>[]) { if (!i || typeof i["included"] !== "boolean" || typeof i["text"] !== "string") return null; out.push({ included: i["included"], text: i["text"] }); }
    return out;
  };
  const extras = list("extras"), client_info = list("client_info"), exclusions = list("exclusions");
  if (!extras || !client_info || !exclusions) return null;
  const date = (k: DateKey): DateOnly | "" => { const v = str(r, k); return isDateOnly(v) ? v : ""; };
  const text = Object.fromEntries(TEXT_KEYS.map((k) => [k, str(r, k)])) as Record<TenderTextKey, string>;
  return { ...text, commencement: date("commencement"), completion: date("completion"), return_date: date("return_date"), return_time: str(r, "return_time"), fee_basis: r["fee_basis"], stages, extras, client_info, exclusions };
}

// ---- The form ----
export interface StageForm { key: string; included: boolean; label: string; title: string; objective: string; actions: string; deliverables: string; resource: string; qty: string; rate: string }
export interface ItemForm { key: string; included: boolean; text: string }
export type TenderForm = Record<TenderTextKey, string> & Record<DateKey, string> & { return_time: string; fee_basis: FeeBasis; stages: StageForm[] } & Record<ListKey, ItemForm[]>;

const pounds = (pence: number) => `${Math.floor(pence / 100)}.${String(pence % 100).padStart(2, "0")}`;
export function tenderToForm(t: TenderContent, key: () => string): TenderForm {
  const list = (k: ListKey) => t[k].map((i) => ({ key: key(), ...i }));
  return { ...(Object.fromEntries(TEXT_KEYS.map((k) => [k, t[k]])) as Record<TenderTextKey, string>), commencement: t.commencement, completion: t.completion, return_date: t.return_date, return_time: t.return_time, fee_basis: t.fee_basis,
    stages: t.stages.map((s) => ({ key: key(), included: s.included, label: s.label, title: s.title, objective: s.objective, actions: s.actions, deliverables: s.deliverables, resource: s.resource, qty: s.qty ? formatHundredths(s.qty) : "", rate: s.rate ? pounds(s.rate) : "" })),
    extras: list("extras"), client_info: list("client_info"), exclusions: list("exclusions") };
}

const TEXT_LABEL: Record<TenderTextKey, string> = { timesheet_contact: "The timesheet contact", invoice_contact: "The invoicing contact", hours_of_work: "Hours of work", disbursements: "Additional disbursements", payment_terms: "Payment terms",
  facilities: "Facilities", insurance: "Insurance", introduction: "The introduction", project_summary: "The project summary", procurement_route: "The procurement route", form_of_contract: "The form of contract", end_client: "The end client",
  key_reviews: "Key reviews", fee_note: "The fee note", timeline: "The timeline", agreement: "The agreement text" };
const STAGE_LABEL: Record<StageTextKey, string> = { label: "The stage name", title: "The title", objective: "The summary", actions: "The actions", deliverables: "The deliverables", resource: "The resource" };

/** Checks the template part of a draft for saving, adding to `errors` (keys start "tender."). A draft may be incomplete. */
export function checkTender(f: TenderForm, errors: Partial<Record<string, string>>): TenderContent {
  const limit = (n: number) => n.toLocaleString("en-GB");
  for (const k of TEXT_KEYS) if (f[k].trim().length > TENDER_TEXT[k]) errors[`tender.${k}`] = `${TEXT_LABEL[k]} can be up to ${limit(TENDER_TEXT[k])} characters.`;
  for (const k of DATE_KEYS) if (f[k] !== "" && !isDateOnly(f[k])) errors[`tender.${k}`] = "Enter a date.";
  const time = f.return_time.trim();
  if (time !== "" && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) errors["tender.return_time"] = "Enter the time as HH:MM, for example 12:00.";
  if (!f.stages.length || f.stages.length > MAX_STAGES) errors["tender.stages"] = "The stages couldn't be read.";
  const stages: TenderStage[] = f.stages.map((s, i) => {
    for (const k of STAGE_KEYS) if (s[k].trim().length > STAGE_TEXT[k]) errors[`tender.stage.${i}.${k}`] = `${STAGE_LABEL[k]} can be up to ${limit(STAGE_TEXT[k])} characters.`;
    const num = (field: "qty" | "rate", max: number, what: string) => {
      const raw = s[field].trim(), n = raw === "" ? 0 : parseHundredths(raw);
      if (n === null || n > max) { errors[`tender.stage.${i}.${field}`] = `Enter ${what} as a number with up to two decimal places.`; return 0; }
      return n;
    };
    return { included: s.included, label: s.label.trim() || `Stage ${i}`, title: s.title.trim(), objective: s.objective.trim(), actions: s.actions.trim(), deliverables: s.deliverables.trim(), resource: s.resource.trim(), qty: num("qty", 10_000_000, "the hours"), rate: num("rate", 100_000_000, "the hourly rate") };
  });
  const list = (k: ListKey): TenderItem[] => {
    const kept = f[k].map((i, n) => ({ i, n })).filter(({ i }) => i.text.trim());
    if (kept.length > MAX_ITEMS) errors[`tender.${k}`] = `Keep this list to ${MAX_ITEMS} items.`;
    return kept.map(({ i, n }) => { if (i.text.trim().length > ITEM_TEXT) errors[`tender.${k}.${n}`] = `Keep each item to ${ITEM_TEXT} characters.`; return { included: i.included, text: i.text.trim() }; });
  };
  const date = (k: DateKey): DateOnly | "" => (isDateOnly(f[k]) ? f[k] : "");
  return { ...(Object.fromEntries(TEXT_KEYS.map((k) => [k, f[k].trim()])) as Record<TenderTextKey, string>), commencement: date("commencement"), completion: date("completion"), return_date: date("return_date"), return_time: time,
    fee_basis: f.fee_basis, stages, extras: list("extras"), client_info: list("client_info"), exclusions: list("exclusions") };
}

const STEP_OF: Record<string, number> = { title: 0, kind: 0, issue_date: 0, valid_days: 0, author_name: 0, author_role: 0, attention: 0, client_address: 0, vat: 3, vat_note: 3,
  "tender.commencement": 0, "tender.completion": 0, "tender.timesheet_contact": 0, "tender.invoice_contact": 0, "tender.hours_of_work": 0, "tender.disbursements": 0, "tender.payment_terms": 0, "tender.facilities": 0, "tender.insurance": 0,
  "tender.introduction": 1, "tender.project_summary": 1, "tender.procurement_route": 1, "tender.form_of_contract": 1, "tender.end_client": 1, "tender.return_date": 1, "tender.return_time": 1, "tender.key_reviews": 1,
  "tender.stages": 2, "tender.extras": 2, "tender.fee_note": 3, "tender.timeline": 3, "tender.client_info": 4, "tender.exclusions": 4, "tender.agreement": 4 };
/** Which step holds the box an error belongs to, so the flow can take the person there. */
export function stepOfError(key: string): number {
  const stageField = /^tender\.stage\.\d+\.(\w+)$/.exec(key);
  if (stageField) return ["qty", "rate", "resource"].includes(stageField[1]!) ? 3 : 2;
  const listed = /^(tender\.(?:extras|client_info|exclusions))\.\d+$/.exec(key);
  return STEP_OF[listed ? listed[1]! : key] ?? 0;
}
export const LIST_KEYS_ALL = LIST_KEYS;
