/**
 * Library (controlled documents): the rules the screens share. The database decides every read and change
 * (migration 0132); these only arrange what it returned and mirror its steps so buttons match what it will accept.
 */
export type Classification = "public" | "internal" | "confidential" | "restricted";
export const CLASSIFICATIONS: { value: Classification; label: string; about: string }[] = [
  { value: "public", label: "Public", about: "Suitable to share outside the business when someone chooses to. Still only signed-in members can open it here." },
  { value: "internal", label: "Internal", about: "Every active member of the business." },
  { value: "confidential", label: "Confidential", about: "Only the roles and people you choose." },
  { value: "restricted", label: "Restricted", about: "Only the individuals you name." },
];
export const classificationLabel = (c: string) => CLASSIFICATIONS.find((x) => x.value === c)?.label ?? c;

export type RevisionStatus = "draft" | "review" | "approval" | "approved" | "published" | "superseded";
export const STATUS_LABEL: Record<RevisionStatus, string> = { draft: "Draft", review: "In Review", approval: "Awaiting Approval", approved: "Approved, Not Yet Published", published: "Current", superseded: "Superseded" };
export type DocState = "active" | "withdrawn" | "archived";
export const revLabel = (n: number | null | undefined) => (n ? String(n).padStart(2, "0") : "—");

export interface Section { heading: string; hint?: string; body?: string }
export interface LibraryType { id: string; code: string; name: string; sections: Section[]; external: boolean; review_months: number; retention_years: number; active: boolean; version: number; used: boolean }
export interface LibrarySettings { prefix: string; creators: "admins" | "managers" | "everyone"; allow_author_approval: boolean; reminder_days: number; escalation_days: number; version: number }
export interface Tag { standard: string; clause: string }
export type DocRole = "owner" | "author" | "reviewer" | "approver";
export interface DocRow {
  id: string; reference: string; title: string; type_id: string; type_code: string; type_name: string; classification: Classification; state: DocState;
  review_due: string | null; retention_review_on: string | null; tags: Tag[]; version: number; owner: string; approver: string; roles: DocRole[]; insider: boolean; controller: boolean;
  current: { id: string; rev_no: number; issued_on: string | null } | null; working: { id: string; rev_no: number; status: RevisionStatus } | null; must_acknowledge: boolean;
}
export interface Member { user_id: string; name: string; role: string }
export interface Overview { today: string; admin: boolean; me: string; can_create: boolean; settings: LibrarySettings; types: LibraryType[]; members: Member[]; documents: DocRow[] }

export type LibraryTab = "browse" | "create" | "mine" | "approvals" | "register" | "archive" | "settings";
export const TAB_LABEL: Record<LibraryTab, string> = { browse: "Browse", create: "Create", mine: "My Documents", approvals: "Approvals", register: "Register", archive: "Archive", settings: "Settings" };

/** What is waiting on this person for one document, in the order they should deal with it. */
export function waitingOn(d: DocRow, admin: boolean): string | null {
  if (d.state !== "active") return null;
  const w = d.working?.status;
  if (w === "review" && d.roles.includes("reviewer")) return "Review";
  if (w === "approval" && d.roles.includes("approver")) return "Approve";
  if (w === "approved" && (admin || d.roles.includes("owner"))) return "Publish";
  if (w === "draft" && (d.roles.includes("author") || d.roles.includes("owner"))) return "Finish Draft";
  return null;
}
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** Review reminders: the owner ahead of the date, Owner/Admins once it is overdue past the escalation period. */
export function reviewFlag(d: DocRow, o: Pick<Overview, "today" | "admin" | "settings">): "due" | "overdue" | "escalated" | null {
  if (d.state !== "active" || !d.review_due || !d.current) return null;
  const owner = d.roles.includes("owner");
  if (d.review_due < addDays(o.today, -o.settings.escalation_days) && (o.admin || owner)) return "escalated";
  if (d.review_due < o.today && (owner || o.admin)) return "overdue";
  if (owner && d.review_due <= addDays(o.today, o.settings.reminder_days)) return "due";
  return null;
}

export const isBrowsable = (d: DocRow) => d.state === "active" && !!d.current;
export const isMine = (d: DocRow) => d.roles.length > 0 && d.state === "active";
export const needsMe = (d: DocRow, o: Overview) => !!waitingOn(d, o.admin) && waitingOn(d, o.admin) !== "Finish Draft" || d.must_acknowledge || reviewFlag(d, o) !== null;

/** Tabs follow what the person can actually do: nothing appears that would only show an empty or refused page. */
export function libraryTabs(o: Overview): LibraryTab[] {
  const docs = o.documents;
  const tabs: LibraryTab[] = ["browse"];
  if (o.can_create) tabs.push("create");
  if (o.can_create || docs.some(isMine)) tabs.push("mine");
  tabs.push("approvals");
  if (o.admin || docs.some((d) => d.insider)) tabs.push("register");
  if (o.admin || docs.some((d) => d.state !== "active")) tabs.push("archive");
  if (o.admin) tabs.push("settings");
  return tabs;
}

export function matches(d: DocRow, q: string, type = "", classification = ""): boolean {
  const text = q.trim().toLowerCase();
  return (!type || d.type_id === type) && (!classification || d.classification === classification)
    && (!text || [d.reference, d.title, d.type_name, d.owner, ...d.tags.flatMap((t) => [t.standard, t.clause])].some((x) => x.toLowerCase().includes(text)));
}

const ukDate = (d: string | null) => (d ? d.split("-").reverse().join("/") : "");
const cell = (v: string) => {
  // A value that a spreadsheet would run as a formula is made plain text.
  const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
export const REGISTER_HEADINGS = ["Reference", "Title", "Type", "Classification", "State", "Current Revision", "Issue Date", "Review Due", "Revision In Progress", "Owner", "Approver", "Standards And Clauses"];
/** The document register as CSV, with the standards and clauses each document is tagged to. */
export function registerCsv(docs: readonly DocRow[]): string {
  const rows = docs.map((d) => [d.reference, d.title, d.type_name, classificationLabel(d.classification), d.state === "active" ? "Active" : d.state === "withdrawn" ? "Withdrawn" : "Archived",
    d.current ? revLabel(d.current.rev_no) : "", ukDate(d.current?.issued_on ?? null), ukDate(d.review_due), d.working ? `${revLabel(d.working.rev_no)} ${STATUS_LABEL[d.working.status]}` : "", d.owner, d.approver,
    d.tags.map((t) => (t.clause ? `${t.standard} ${t.clause}` : t.standard)).join("; ")]);
  return [REGISTER_HEADINGS, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}

/** Tags typed one per line as "Standard | Clause". */
export function parseTags(text: string): Tag[] {
  return text.split("\n").map((l) => l.split("|").map((x) => x.trim())).filter((p) => p[0]).map((p) => ({ standard: p[0]!.slice(0, 80), clause: (p[1] ?? "").slice(0, 40) })).slice(0, 40);
}
export const tagsText = (tags: readonly Tag[]) => tags.map((t) => (t.clause ? `${t.standard} | ${t.clause}` : t.standard)).join("\n");
/** A type's section template typed one per line as "Heading | guidance". */
export function parseSections(text: string): Section[] {
  return text.split("\n").map((l) => l.split("|").map((x) => x.trim())).filter((p) => p[0]).map((p) => ({ heading: p[0]!.slice(0, 200), hint: (p.slice(1).join(" | ") || "").slice(0, 600) })).slice(0, 40);
}
export const sectionsText = (s: readonly Section[]) => s.map((x) => (x.hint ? `${x.heading} | ${x.hint}` : x.heading)).join("\n");

export interface Revision {
  id: string; rev_no: number; status: RevisionStatus; title: string; content: Section[]; file_path: string | null; file_name: string | null; file_size: number | null;
  change_description: string; issued_on: string | null; version: number; content_hash: string | null; author: string; reviewed_by: string; approved_by: string; approved_at: string | null; published_at: string | null;
}
export interface DocDetail {
  id: string; reference: string; title: string; type_id: string; classification: Classification; state: DocState; state_note: string; review_due: string | null; retention_review_on: string | null;
  tags: Tag[]; source: Record<string, string>; version: number; insider: boolean; controller: boolean; admin: boolean; me: string;
  people: { owner_id: string; author_id: string; reviewer_id: string | null; approver_id: string | null; owner: string; author: string; reviewer: string; approver: string };
  current: Revision | null; working: Revision | null; acknowledged: boolean; must_acknowledge: boolean;
  revisions: { id: string; rev_no: number; status: RevisionStatus; change_description: string; issued_on: string | null; approved_by: string; published_at: string | null; has_file: boolean }[];
  events: { at: string; actor: string; action: string; detail: Record<string, unknown> }[];
  access: { user_id: string | null; role: string | null; name: string }[];
  distribution: { user_id: string; name: string; acknowledged_at: string | null }[];
}

export type Step = "submit" | "review_ok" | "approve" | "return" | "publish";
/** The workflow steps this person may take on the working revision; the database re-checks each one. */
export function stepsFor(d: DocDetail, allowAuthorApproval: boolean): Step[] {
  const w = d.working;
  if (!w || d.state !== "active") return [];
  const me = d.me, p = d.people, editor = d.admin || me === p.owner_id || me === p.author_id;
  if (w.status === "draft") return editor ? ["submit"] : [];
  if (w.status === "review") return me === p.reviewer_id ? ["review_ok", "return"] : [];
  if (w.status === "approval") return me === p.approver_id ? [...(allowAuthorApproval || me !== p.author_id ? (["approve"] as Step[]) : []), "return"] : [];
  if (w.status === "approved") return [...(d.admin || me === p.owner_id ? (["publish"] as Step[]) : []), ...(d.admin || me === p.owner_id || me === p.approver_id ? (["return"] as Step[]) : [])];
  return [];
}
export const STEP_LABEL: Record<Step, string> = { submit: "Submit For Review", review_ok: "Review Complete", approve: "Approve", return: "Return For Changes", publish: "Publish" };
/** What stops a draft being submitted, in plain words; null when it can go. */
export function submitProblem(d: DocDetail, change: string, content: readonly Section[], hasFile: boolean): string | null {
  if (change.trim().length < 5) return "Describe what has changed (at least a few words).";
  if (!d.people.reviewer_id || !d.people.approver_id) return "A reviewer and an approver must be assigned first.";
  if (!hasFile && !content.some((s) => (s.body ?? "").trim())) return "Write at least one section or attach a file.";
  return null;
}
export const EVENT_LABEL: Record<string, string> = {
  created: "Created", assigned: "People, classification or lists changed", submit: "Submitted for review", review_ok: "Review completed", approve: "Approved", return: "Returned for changes", publish: "Published",
  new_revision: "New revision started", discard_draft: "Draft discarded", review_confirm: "Periodic review recorded", withdraw: "Withdrawn", archive: "Archived", reinstate: "Reinstated", disposal_review: "Retention review recorded",
  file_attached: "File attached", file_removed: "File removed",
};
