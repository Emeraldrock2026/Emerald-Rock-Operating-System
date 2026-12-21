import { addDays, formatDateGB, isDateOnly, type DateOnly } from "./dates";

/**
 * Employment documents and policy acknowledgements: issued versions, who each went to and who has acknowledged receipt.
 * The database decides who may issue, read, open the file and acknowledge (migration 0097); this file only reads what came
 * back and words it. An acknowledgement is a record of receipt of one exact version by the person themselves. It is never
 * assumed, never made for someone else and is not a legal signature.
 */
export type HrDocKind = "policy" | "handbook" | "contract";
export const HR_DOC_KINDS: { value: HrDocKind; label: string }[] = [
  { value: "policy", label: "Policy" },
  { value: "handbook", label: "Handbook" },
  { value: "contract", label: "Employment contract" },
];
export const kindLabel = (k: HrDocKind): string => HR_DOC_KINDS.find((x) => x.value === k)?.label ?? "Document";
export const HR_DOCUMENT_BUCKET = "hr-documents";
export const REVIEW_SOON_DAYS = 30;

export interface HrVersion {
  version_id: string; document_id: string; kind: HrDocKind; title: string; employee_id: string | null;
  version_no: number; version_label: string; file_name: string; size_bytes: number;
  acknowledge_by: DateOnly | null; review_on: DateOnly | null; issued_at: string; issued_by_name: string;
  latest: boolean; bucket: string; path: string | null;
}
export interface HrAssignment { id: string; version_id: string; employee_id: string; full_name: string; active: boolean; linked: boolean; assigned_at: string; acknowledged_at: string | null }
export interface HrRegister { versions: HrVersion[]; assignments: HrAssignment[] }
export interface MyHrDocument extends HrVersion { assignment_id: string; assigned_at: string; acknowledged_at: string | null }

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const day = (v: unknown): DateOnly | null => (typeof v === "string" && isDateOnly(v) ? v : null);

function version(x: unknown): HrVersion | null {
  const r = obj(x); const k = r["kind"];
  const id = str(r["version_id"]); const doc = str(r["document_id"]);
  if (!id || !doc || (k !== "policy" && k !== "handbook" && k !== "contract")) return null;
  return {
    version_id: id, document_id: doc, kind: k, title: str(r["title"]), employee_id: str(r["employee_id"]) || null,
    version_no: Number(r["version_no"]) || 1, version_label: str(r["version_label"]), file_name: str(r["file_name"]) || "document.pdf", size_bytes: Number(r["size_bytes"]) || 0,
    acknowledge_by: day(r["acknowledge_by"]), review_on: day(r["review_on"]), issued_at: str(r["issued_at"]), issued_by_name: str(r["issued_by_name"]),
    latest: r["latest"] === true, bucket: str(r["bucket"]), path: str(r["path"]) || null,
  };
}

export function parseRegister(raw: unknown): HrRegister {
  const o = obj(raw);
  return {
    versions: arr(o["versions"]).flatMap((x) => { const v = version(x); return v ? [v] : []; }),
    assignments: arr(o["assignments"]).flatMap((x): HrAssignment[] => {
      const r = obj(x); const id = str(r["id"]); const v = str(r["version_id"]); const e = str(r["employee_id"]);
      if (!id || !v || !e) return [];
      return [{ id, version_id: v, employee_id: e, full_name: str(r["full_name"]), active: r["active"] === true, linked: r["linked"] === true, assigned_at: str(r["assigned_at"]), acknowledged_at: str(r["acknowledged_at"]) || null }];
    }),
  };
}

export function parseMyDocuments(raw: unknown): MyHrDocument[] {
  return arr(obj(raw)["items"]).flatMap((x): MyHrDocument[] => {
    const v = version(x); const r = obj(x); const id = str(r["assignment_id"]);
    return v && id ? [{ ...v, assignment_id: id, assigned_at: str(r["assigned_at"]), acknowledged_at: str(r["acknowledged_at"]) || null }] : [];
  });
}

// ---------- States ----------
/** Superseded: a newer version exists, so this one can no longer be acknowledged. An acknowledgement already given stays. */
export type AckState = "acknowledged" | "overdue" | "pending" | "superseded";
export function ackState(v: Pick<HrVersion, "latest" | "acknowledge_by">, acknowledgedAt: string | null, today: DateOnly): AckState {
  if (acknowledgedAt) return "acknowledged";
  if (!v.latest) return "superseded";
  return v.acknowledge_by && v.acknowledge_by < today ? "overdue" : "pending";
}
export const ACK_LABEL: Record<AckState, string> = { acknowledged: "Acknowledged", overdue: "Overdue", pending: "Pending", superseded: "Not acknowledged (superseded)" };

/** The expiry or review date of a document's current version: passed, within 30 days, later, or none set. */
export type ReviewState = "expired" | "due" | "ok" | "none";
export function reviewState(reviewOn: DateOnly | null, today: DateOnly): ReviewState {
  if (!reviewOn) return "none";
  if (reviewOn < today) return "expired";
  return reviewOn <= addDays(today, REVIEW_SOON_DAYS) ? "due" : "ok";
}

/** Date and time in UK form, London time. Empty when the stamp is missing or unreadable; never guessed. */
export function stampGB(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(d);
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  return `${g("day")}/${g("month")}/${g("year")} ${g("hour")}:${g("minute")}`;
}

// ---------- The HR register ----------
export interface RegisterRow { assignment: HrAssignment; state: AckState }
export interface RegisterVersion { version: HrVersion; rows: RegisterRow[]; counts: Record<AckState, number> }
export interface RegisterDocument { document_id: string; kind: HrDocKind; title: string; employee_id: string | null; current: RegisterVersion; earlier: RegisterVersion[]; review: ReviewState }

const noCounts = (): Record<AckState, number> => ({ acknowledged: 0, overdue: 0, pending: 0, superseded: 0 });
const ORDER: Record<AckState, number> = { overdue: 0, pending: 1, superseded: 2, acknowledged: 3 };

/** Documents by title, each with its current version and earlier versions, people ordered overdue, pending, then acknowledged. */
export function registerDocuments(reg: HrRegister, today: DateOnly): RegisterDocument[] {
  const byDoc = new Map<string, RegisterVersion[]>();
  for (const v of reg.versions) {
    const rows = reg.assignments.filter((a) => a.version_id === v.version_id).map((a) => ({ assignment: a, state: ackState(v, a.acknowledged_at, today) }))
      .sort((a, b) => ORDER[a.state] - ORDER[b.state] || a.assignment.full_name.localeCompare(b.assignment.full_name) || a.assignment.id.localeCompare(b.assignment.id));
    const counts = noCounts();
    for (const r of rows) counts[r.state] += 1;
    byDoc.set(v.document_id, [...(byDoc.get(v.document_id) ?? []), { version: v, rows, counts }]);
  }
  return [...byDoc.values()].flatMap((list): RegisterDocument[] => {
    const sorted = [...list].sort((a, b) => b.version.version_no - a.version.version_no);
    const current = sorted[0];
    if (!current) return [];
    const v = current.version;
    return [{ document_id: v.document_id, kind: v.kind, title: v.title, employee_id: v.employee_id, current, earlier: sorted.slice(1), review: reviewState(v.review_on, today) }];
  }).sort((a, b) => a.title.localeCompare(b.title) || a.document_id.localeCompare(b.document_id));
}

export interface RegisterTotals { pending: number; overdue: number; acknowledged: number; expired: number; due: number }
/** Totals over current versions only; an earlier version never counts as outstanding. */
export function registerTotals(docs: readonly RegisterDocument[]): RegisterTotals {
  const t: RegisterTotals = { pending: 0, overdue: 0, acknowledged: 0, expired: 0, due: 0 };
  for (const d of docs) {
    t.pending += d.current.counts.pending; t.overdue += d.current.counts.overdue; t.acknowledged += d.current.counts.acknowledged;
    if (d.review === "expired") t.expired += 1;
    if (d.review === "due") t.due += 1;
  }
  return t;
}

export interface Reminder { key: string; tone: "overdue" | "soon"; text: string; document_id: string }
/** In-app reminders for Owner/Admins: review dates passed, review dates within 30 days, then overdue acknowledgements. */
export function registerReminders(docs: readonly RegisterDocument[]): Reminder[] {
  const out: Reminder[] = [];
  const name = (d: RegisterDocument) => `${d.title} (${d.current.version.version_label})`;
  for (const d of docs) if (d.review === "expired") out.push({ key: `x-${d.document_id}`, tone: "overdue", document_id: d.document_id, text: `${name(d)} passed its expiry or review date on ${formatDateGB(d.current.version.review_on!)}. Issue a new version when it has been reviewed.` });
  for (const d of docs) if (d.review === "due") out.push({ key: `d-${d.document_id}`, tone: "soon", document_id: d.document_id, text: `${name(d)} reaches its expiry or review date on ${formatDateGB(d.current.version.review_on!)}.` });
  for (const d of docs) {
    const late = d.current.rows.filter((r) => r.state === "overdue");
    if (late.length) out.push({ key: `o-${d.document_id}`, tone: "overdue", document_id: d.document_id, text: `${name(d)}: ${late.length} ${late.length === 1 ? "person has" : "people have"} not acknowledged it by ${formatDateGB(d.current.version.acknowledge_by!)} (${late.map((r) => r.assignment.full_name).join(", ")}).` });
  }
  return out;
}

// ---------- The person's own list ----------
/** What still needs the person: current versions not yet acknowledged that have a file to open, overdue first. */
export function myDocumentActions(items: readonly MyHrDocument[], today: DateOnly): { item: MyHrDocument; state: "overdue" | "pending" }[] {
  return items.flatMap((item) => {
    const s = ackState(item, item.acknowledged_at, today);
    return (s === "overdue" || s === "pending") && item.path ? [{ item, state: s }] : [];
  }).sort((a, b) => (a.state === b.state ? 0 : a.state === "overdue" ? -1 : 1) || (a.item.acknowledge_by ?? "9999").localeCompare(b.item.acknowledge_by ?? "9999") || a.item.assignment_id.localeCompare(b.item.assignment_id));
}

// ---------- Issuing ----------
export interface IssueForm {
  kind: HrDocKind; title: string; versionLabel: string; hasFile: boolean; storedContractId: string | null;
  acknowledgeBy: string; reviewOn: string; recipients: readonly string[];
  /** Labels already issued for this document; empty for a new document. */
  existingLabels: readonly string[];
}
/** Problems to fix before anything is uploaded or sent. The database checks the same things again. */
export function issueProblems(f: IssueForm, today: DateOnly): string[] {
  const out: string[] = [];
  if (!f.title.trim()) out.push("Give the document a title.");
  else if (f.title.trim().length > 200) out.push("Keep the title to 200 characters.");
  const label = f.versionLabel.trim();
  if (!label) out.push("Give the version, for example v1.0 or 2026.");
  else if (label.length > 40) out.push("Keep the version to 40 characters.");
  else if (f.existingLabels.some((l) => l.trim().toLowerCase() === label.toLowerCase())) out.push(`Version ${label} has already been issued for this document. A new version needs its own name.`);
  if (f.kind === "contract") {
    if (f.recipients.length !== 1) out.push("A contract is issued to one person. Contracts are never issued in bulk.");
    else if (!f.storedContractId) out.push("Choose the contract already stored for that person. Add it under their Employment contracts first if it is not there.");
  } else {
    if (!f.hasFile) out.push("Choose the PDF file.");
    if (f.recipients.length === 0) out.push("Choose at least one person.");
  }
  for (const [value, what] of [[f.acknowledgeBy, "acknowledge-by"], [f.reviewOn, "expiry or review"]] as const) {
    if (!value) continue;
    if (!isDateOnly(value)) out.push(`The ${what} date isn't a valid date.`);
    else if (value < today) out.push(`The ${what} date must be today or later.`);
  }
  return out;
}
