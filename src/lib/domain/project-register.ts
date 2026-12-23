import { currentAction, STAGES as WORKFLOW_STAGES, STAGE_LABEL as WORKFLOW_LABEL, isStage as isWorkflowStage, type OverviewRow, type Stage as WorkflowStage } from "./commission";
import type { DateOnly } from "./dates";
import { STAGE_LABEL, STAGES, dueState, isOpenStage, keyDates, type Opportunity, type Stage } from "./opportunities";
import { parseProjectReference } from "./project-numbering";
import { PROJECT_STATUS_LABEL, type ProjectStatus } from "./projects";

/**
 * The Project Register: one list of every enquiry and project the viewer may see, from receipt to archive.
 * It is a view over the existing opportunities and projects, never a second store. An enquiry and the project it
 * became are one row, joined only by the real link (`opportunity.project_id`), never by matching names.
 * Stored workflow stages take precedence; earlier records keep their existing opportunity stage or project status.
 */
export interface RegisterProject {
  id: string; reference: string; name: string; client_id: string | null; client_name: string | null; project_manager_id: string | null;
  status: ProjectStatus; aliases: readonly string[]; number_id?: string | null; sector_code?: string | null; service_code?: string | null;
}
/** An outstanding key date of a project: not yet achieved. */
export interface RegisterKeyDate { project_id: string; label: string; due_on: DateOnly }
export type RegisterGroup = "enquiry" | "won" | "live" | "closed" | "unsuccessful";
export const REGISTER_GROUP_LABEL: Record<RegisterGroup, string> = {
  enquiry: "Open enquiries", won: "Won, no project linked", live: "Live delivery", closed: "Completed and archived", unsuccessful: "Unsuccessful",
};
export const REGISTER_GROUPS = ["enquiry", "won", "live", "closed", "unsuccessful"] as const satisfies readonly RegisterGroup[];
export const isRegisterGroup = (v: unknown): v is RegisterGroup => typeof v === "string" && (REGISTER_GROUPS as readonly string[]).includes(v);

const STATUSES = ["draft", "active", "on_hold", "completed", "archived"] as const satisfies readonly ProjectStatus[];
/** The exact stage of a row: an enquiry stage ("e:pricing") or a project status ("p:active"). */
export type StageKey = `e:${Stage}` | `p:${ProjectStatus}` | `c:${WorkflowStage}`;
export const STAGE_KEYS: readonly StageKey[] = [...STAGES.map((s): StageKey => `e:${s}`), ...STATUSES.map((s): StageKey => `p:${s}`), ...WORKFLOW_STAGES.map((s): StageKey => `c:${s}`)];
export const isStageKey = (v: unknown): v is StageKey => typeof v === "string" && (STAGE_KEYS as readonly string[]).includes(v);
export const stageKeyLabel = (k: StageKey) => (k.startsWith("c:") ? `Workflow: ${WORKFLOW_LABEL[k.slice(2) as WorkflowStage]}` : k.startsWith("e:") ? `Enquiry: ${STAGE_LABEL[k.slice(2) as Stage]}` : `Project: ${PROJECT_STATUS_LABEL[k.slice(2) as ProjectStatus]}`);

export interface RegisterRow {
  /** Stable per record: the project id when there is one, otherwise the enquiry id. */
  key: string; projectId: string | null; opportunityId: string | null;
  /** The original reference: the project's, or the number reserved for the enquiry. Null when none has been given. */
  reference: string | null; aliases: readonly string[]; title: string; clientId: string | null; clientName: string | null;
  group: RegisterGroup; stage: string; stageKey: StageKey;
  /** Shown beside the stage for a project that began as an enquiry, so its history stays visible. */
  origin: string | null;
  /** The Emerald Rock lead: the enquiry's responsible person, or the project manager once it is a project. */
  ownerId: string | null;
  /** Sector and service (work type) codes, from the project or read from the official reference. Null when not known. */
  sector: string | null; service: string | null;
  /** How the enquiry ended, kept after conversion and archive. Null while undecided and for projects that never were an enquiry. */
  outcome: "won" | "lost" | "no_bid" | null;
  /** "none": no reference at all. "legacy": a reference from before the numbering standard. Null when official or not applicable. */
  refGap: "none" | "legacy" | null;
  nextStep: string; nextDate: DateOnly | null; overdue: boolean;
  /** True when the next step is a prompt to add one, not a recorded action. */
  needsNext: boolean;
  /** The commission workflow stage, when this record has a workflow. Older records without one keep null and show as before. */
  workflow: WorkflowStage | null; onHold: boolean;
}

const LIVE: readonly ProjectStatus[] = ["draft", "active", "on_hold"];
type Next = Pick<RegisterRow, "nextStep" | "nextDate" | "overdue" | "needsNext">;

/**
 * A project's next step: its earliest key date that has not been achieved, with its date. Without one, a draft says to
 * finish set-up and a live project asks for a next step to be added, rather than claiming delivery is simply under way.
 */
export function projectNext(status: ProjectStatus, dates: readonly Pick<RegisterKeyDate, "label" | "due_on">[], today: DateOnly): Next {
  if (status === "completed") return { nextStep: "Completed: archive once records are final", nextDate: null, overdue: false, needsNext: false };
  if (status === "archived") return { nextStep: "Archived: no further action", nextDate: null, overdue: false, needsNext: false };
  const first = [...dates].sort((a, b) => a.due_on.localeCompare(b.due_on) || a.label.localeCompare(b.label))[0];
  const hold = status === "on_hold" ? "On hold: " : "";
  if (first) return { nextStep: `${hold}${first.label}`, nextDate: first.due_on, overdue: first.due_on < today, needsNext: false };
  if (status === "draft") return { nextStep: "Finish set-up and make the project active", nextDate: null, overdue: false, needsNext: false };
  return { nextStep: status === "on_hold" ? "On hold: add a review date" : "Add next step", nextDate: null, overdue: false, needsNext: true };
}

function enquiryNext(o: Opportunity, today: DateOnly): Next {
  if (o.stage === "won") return { nextStep: "Won, but no project is linked: check the appointment", nextDate: null, overdue: false, needsNext: false };
  if (!isOpenStage(o.stage)) return { nextStep: o.close_reason.trim() ? `Closed: ${o.close_reason.trim()}` : "Closed: no reason recorded", nextDate: o.closed_on, overdue: false, needsNext: false };
  const first = keyDates(o)[0];
  const text = o.next_action.trim() || (first?.kind === "submission" ? "Submit the tender" : "Add next step");
  return { nextStep: first?.kind === "submission" && o.next_action.trim() ? `${text} (tender due)` : text, nextDate: first?.date ?? null,
    overdue: !!first && dueState(first.date, today) === "overdue", needsNext: !o.next_action.trim() && first?.kind !== "submission" };
}

const codes = (reference: string | null) => { const p = reference ? parseProjectReference(reference) : null; return { sector: p?.sector ?? null, service: p?.service ?? null }; };

export interface RegisterOptions {
  /** True when this business uses the numbering standard and the viewer may see it, so missing official references can be flagged. */
  standard?: boolean; keyDates?: readonly RegisterKeyDate[];
  /** The workflows the viewer may see. Where a record has one, its stage, action, owner and due date are the ones shown, so every screen agrees. */
  workflow?: readonly OverviewRow[];
}

/**
 * `opportunities` is null for people without pipeline access: it is never requested for them, so nothing leaks.
 * A linked enquiry whose project the viewer can see becomes that project's row; every other enquiry keeps its own row,
 * lost and no-bid ones included, so unsuccessful work stays on the register.
 */
export function buildRegister(projects: readonly RegisterProject[], opportunities: readonly Opportunity[] | null, today: DateOnly, clientName: (id: string) => string | null, opts: RegisterOptions = {}): RegisterRow[] {
  const byProject = new Map<string, Opportunity>();
  for (const o of opportunities ?? []) if (o.project_id && !byProject.has(o.project_id)) byProject.set(o.project_id, o);
  const datesBy = new Map<string, RegisterKeyDate[]>();
  for (const d of opts.keyDates ?? []) datesBy.set(d.project_id, [...(datesBy.get(d.project_id) ?? []), d]);
  const seen = new Set(projects.map((p) => p.id));
  const wfProject = new Map<string, OverviewRow>(), wfEnquiry = new Map<string, OverviewRow>();
  for (const w of opts.workflow ?? []) { if (w.project_id) wfProject.set(w.project_id, w); if (w.opportunity_id) wfEnquiry.set(w.opportunity_id, w); }
  // One authoritative next action: the workflow's own, with its owner and due date. A closed enquiry keeps its outcome and reason instead.
  const fromWorkflow = (w: OverviewRow | undefined, ownerId: string | null): Partial<RegisterRow> & Pick<RegisterRow, "workflow" | "onHold"> => (!w ? { workflow: null, onHold: false } : {
    workflow: w.stage, stage: WORKFLOW_LABEL[w.stage], stageKey: `c:${w.stage}`, onHold: w.on_hold, ownerId: w.stage === "archive" ? null : w.owner_id ?? ownerId, nextStep: `${w.on_hold ? "On hold: " : ""}${currentAction(w)}`, nextDate: w.stage === "archive" ? null : w.due,
    overdue: w.stage !== "archive" && !!w.due && w.due < today, needsNext: false });
  const rows: RegisterRow[] = projects.map((p) => {
    const from = byProject.get(p.id) ?? null;
    const parsed = codes(p.reference);
    return {
      key: p.id, projectId: p.id, opportunityId: from?.id ?? null, reference: p.reference, aliases: p.aliases, title: p.name, clientId: p.client_id, clientName: p.client_name,
      group: LIVE.includes(p.status) ? "live" : "closed", stage: PROJECT_STATUS_LABEL[p.status], stageKey: `p:${p.status}`, origin: from ? `From enquiry: ${STAGE_LABEL[from.stage].toLowerCase()}` : null,
      ownerId: p.project_manager_id, sector: p.sector_code ?? parsed.sector, service: p.service_code ?? parsed.service,
      outcome: from && !isOpenStage(from.stage) ? from.stage : null,
      refGap: opts.standard && !p.number_id && !parseProjectReference(p.reference) ? "legacy" : null,
      ...projectNext(p.status, datesBy.get(p.id) ?? [], today),
      ...fromWorkflow(wfProject.get(p.id) ?? (from ? wfEnquiry.get(from.id) : undefined), p.project_manager_id),
    };
  });
  for (const o of opportunities ?? []) {
    if (o.project_id && seen.has(o.project_id)) continue;
    rows.push({
      key: o.id, projectId: null, opportunityId: o.id, reference: o.reference, aliases: [], title: o.title, clientId: o.client_id, clientName: clientName(o.client_id),
      group: isOpenStage(o.stage) ? "enquiry" : o.stage === "won" ? "won" : "unsuccessful", stage: STAGE_LABEL[o.stage], stageKey: `e:${o.stage}`, origin: null, ownerId: o.owner_employee_id,
      ...codes(o.reference), outcome: isOpenStage(o.stage) ? null : o.stage, refGap: opts.standard && !o.reference ? "none" : null, ...enquiryNext(o, today),
      ...(isOpenStage(o.stage) || o.stage === "won" ? fromWorkflow(wfEnquiry.get(o.id), o.owner_employee_id) : { workflow: wfEnquiry.get(o.id)?.stage ?? null, onHold: false }),
    });
  }
  const order = (g: RegisterGroup) => REGISTER_GROUPS.indexOf(g);
  // Open enquiries first by their nearest date, then delivery, then finished and unsuccessful work; input order is kept within a group.
  return rows.map((r, i) => ({ r, i })).sort((a, b) => order(a.r.group) - order(b.r.group)
    || (a.r.group === "enquiry" || a.r.group === "live" ? (a.r.nextDate ?? "9999-12-31").localeCompare(b.r.nextDate ?? "9999-12-31") : 0) || a.i - b.i).map((x) => x.r);
}

export interface RegisterFilter {
  /** A stage group, one exact stage, or everything. */
  show?: RegisterGroup | StageKey | "all"; client?: string;
  /** A person's id, or "none" for records with no lead. */
  lead?: string; sector?: string; service?: string;
  /** Only records with no official reference. */
  ref?: "missing"; q?: string;
  /** Only records at this workflow stage. */
  wf?: WorkflowStage;
}

/** Filters by stage, client, lead, sector, service and free text (reference, former references, name, client, stage and next step). */
export function filterRegister(rows: readonly RegisterRow[], f: RegisterFilter): RegisterRow[] {
  const q = f.q?.trim().toLowerCase() ?? "";
  return rows.filter((r) => {
    if (f.show && f.show !== "all" && r.group !== f.show && r.stageKey !== f.show) return false;
    if (f.client && r.clientId !== f.client) return false;
    if (f.lead && (f.lead === "none" ? r.ownerId !== null : r.ownerId !== f.lead)) return false;
    if (f.sector && r.sector !== f.sector) return false;
    if (f.service && r.service !== f.service) return false;
    if (f.ref === "missing" && !r.refGap) return false;
    if (f.wf && r.workflow !== f.wf) return false;
    return !q || [r.reference ?? "", ...r.aliases, r.title, r.clientName ?? "", r.stage, r.nextStep].some((t) => t.toLowerCase().includes(q));
  });
}

export function registerCounts(rows: readonly RegisterRow[]): Record<RegisterGroup, number> {
  const out: Record<RegisterGroup, number> = { enquiry: 0, won: 0, live: 0, closed: 0, unsuccessful: 0 };
  for (const r of rows) out[r.group] += 1;
  return out;
}

export interface WinRate { won: number; lost: number; /** Whole percent, or null when nothing in view has been decided. */ rate: number | null }
/**
 * Won / (Won + Lost) for the rows in view. An enquiry counts once, by its real id, and stays Won after it becomes a project
 * and after that project is archived. No bid, undecided enquiries and projects that never were an enquiry are left out.
 */
export function winRate(rows: readonly RegisterRow[]): WinRate {
  const won = rows.filter((r) => r.outcome === "won").length, lost = rows.filter((r) => r.outcome === "lost").length;
  return { won, lost, rate: won + lost === 0 ? null : Math.round((won / (won + lost)) * 100) };
}

const FILTER_ID = /^[0-9a-f-]{36}$/i;
const FILTER_CODE = /^[A-Z]{2,4}$/;
/** Keeps only register filters that are well formed; anything else in an address is dropped. */
export function validRegisterFilter(search: Record<string, unknown>): RegisterFilter {
  const wf = search["wf"];
  const show = search["show"], client = search["client"], q = search["q"], lead = search["lead"], sector = search["sector"], service = search["service"];
  return {
    ...(isRegisterGroup(show) || isStageKey(show) ? { show } : {}),
    ...(typeof client === "string" && FILTER_ID.test(client) ? { client } : {}),
    ...(typeof lead === "string" && (lead === "none" || FILTER_ID.test(lead)) ? { lead } : {}),
    ...(typeof sector === "string" && FILTER_CODE.test(sector) ? { sector } : {}),
    ...(typeof service === "string" && FILTER_CODE.test(service) ? { service } : {}),
    ...(search["ref"] === "missing" ? { ref: "missing" as const } : {}),
    ...(isWorkflowStage(wf) ? { wf } : {}),
    ...(typeof q === "string" && q.trim() ? { q: q.slice(0, 100) } : {}),
  };
}
/**
 * The register view a detail page was opened from, carried in that page's address so Back returns to the same filters
 * after a refresh. It only ever holds register filters: it is re-validated on every read and is never an address.
 */
export function encodeReturn(filter: RegisterFilter): string | undefined {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(validRegisterFilter({ ...filter }))) if (typeof v === "string" && v !== "all") p.set(k, v);
  return p.toString() || undefined;
}
export function parseReturn(raw: unknown): RegisterFilter {
  if (typeof raw !== "string" || raw.length > 400) return {};
  return validRegisterFilter(Object.fromEntries(new URLSearchParams(raw)));
}
/** The search fields a detail page keeps: a clean return state, or nothing. */
export function returnSearch(raw: unknown): { from?: string } {
  const from = encodeReturn(parseReturn(raw));
  return from ? { from } : {};
}
