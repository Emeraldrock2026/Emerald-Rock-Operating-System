import { isDateOnly, type DateOnly } from "./dates";

/**
 * The earlier guided "ERC tender planning" draft shape (content.tender). New drafts never use it: every proposal uses the fee schedule,
 * and a stored draft in this shape is converted when it is opened (domain/proposal-default.ts). Only reading remains here, so an
 * earlier draft's stages, dates and lists can be carried across. Final copies already issued are files and are never rebuilt.
 */
export type FeeBasis = "estimate" | "fixed";
export interface TenderStage { included: boolean; label: string; title: string; objective: string; actions: string; deliverables: string; resource: string; qty: number; rate: number }
export interface TenderItem { included: boolean; text: string }
const TEXT_KEYS = ["timesheet_contact", "invoice_contact", "hours_of_work", "disbursements", "payment_terms", "facilities", "insurance", "introduction", "project_summary", "procurement_route", "form_of_contract", "end_client", "key_reviews", "fee_note", "timeline", "agreement"] as const;
export type TenderTextKey = (typeof TEXT_KEYS)[number];
type ListKey = "extras" | "client_info" | "exclusions";
type DateKey = "commencement" | "completion" | "return_date";
export type TenderContent = Record<TenderTextKey, string> & Record<DateKey, DateOnly | ""> & { return_time: string; fee_basis: FeeBasis; stages: TenderStage[] } & Record<ListKey, TenderItem[]>;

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
