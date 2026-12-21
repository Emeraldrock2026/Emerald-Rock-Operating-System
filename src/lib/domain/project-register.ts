import type { DateOnly } from "./dates";
import { STAGE_LABEL, dueState, isOpenStage, keyDates, type Opportunity } from "./opportunities";
import { PROJECT_STATUS_LABEL, type ProjectStatus } from "./projects";

/**
 * The Project Register: one list of every enquiry and project the viewer may see, from receipt to archive.
 * It is a view over the existing opportunities and projects, never a second store. An enquiry and the project it
 * became are one row, joined only by the real link (`opportunity.project_id`), never by matching names.
 * Stages are the existing opportunity stages and project statuses; nothing is invented here.
 */
export interface RegisterProject {
  id: string; reference: string; name: string; client_id: string | null; client_name: string | null; project_manager_id: string | null;
  status: ProjectStatus; aliases: readonly string[];
}
export type RegisterGroup = "enquiry" | "won" | "live" | "closed" | "unsuccessful";
export const REGISTER_GROUP_LABEL: Record<RegisterGroup, string> = {
  enquiry: "Open enquiries", won: "Won, no project linked", live: "Live delivery", closed: "Completed and archived", unsuccessful: "Unsuccessful",
};
export const REGISTER_GROUPS = ["enquiry", "won", "live", "closed", "unsuccessful"] as const satisfies readonly RegisterGroup[];
export const isRegisterGroup = (v: unknown): v is RegisterGroup => typeof v === "string" && (REGISTER_GROUPS as readonly string[]).includes(v);

export interface RegisterRow {
  /** Stable per record: the project id when there is one, otherwise the enquiry id. */
  key: string; projectId: string | null; opportunityId: string | null;
  /** The original reference: the project's, or the number reserved for the enquiry. Null when none has been given. */
  reference: string | null; aliases: readonly string[]; title: string; clientId: string | null; clientName: string | null;
  group: RegisterGroup; stage: string;
  /** Shown beside the stage for a project that began as an enquiry, so its history stays visible. */
  origin: string | null; ownerId: string | null;
  nextStep: string; nextDate: DateOnly | null; overdue: boolean;
}

const LIVE: readonly ProjectStatus[] = ["draft", "active", "on_hold"];
const PROJECT_NEXT: Record<ProjectStatus, string> = {
  draft: "Finish set-up and make the project active", active: "Delivery under way", on_hold: "On hold: review before restarting",
  completed: "Completed: archive once records are final", archived: "Archived: no further action",
};

function enquiryNext(o: Opportunity, today: DateOnly): Pick<RegisterRow, "nextStep" | "nextDate" | "overdue"> {
  if (o.stage === "won") return { nextStep: "Won, but no project is linked: check the appointment", nextDate: null, overdue: false };
  if (!isOpenStage(o.stage)) return { nextStep: o.close_reason.trim() ? `Closed: ${o.close_reason.trim()}` : "Closed: no reason recorded", nextDate: o.closed_on, overdue: false };
  const first = keyDates(o)[0];
  const text = o.next_action.trim() || (first?.kind === "submission" ? "Submit the tender" : "No next step set");
  return { nextStep: first?.kind === "submission" && o.next_action.trim() ? `${text} (tender due)` : text, nextDate: first?.date ?? null, overdue: !!first && dueState(first.date, today) === "overdue" };
}

/**
 * `opportunities` is null for people without pipeline access: it is never requested for them, so nothing leaks.
 * A linked enquiry whose project the viewer can see becomes that project's row; every other enquiry keeps its own row,
 * lost and no-bid ones included, so unsuccessful work stays on the register.
 */
export function buildRegister(projects: readonly RegisterProject[], opportunities: readonly Opportunity[] | null, today: DateOnly, clientName: (id: string) => string | null): RegisterRow[] {
  const byProject = new Map<string, Opportunity>();
  for (const o of opportunities ?? []) if (o.project_id && !byProject.has(o.project_id)) byProject.set(o.project_id, o);
  const seen = new Set(projects.map((p) => p.id));
  const rows: RegisterRow[] = projects.map((p) => {
    const from = byProject.get(p.id) ?? null;
    return {
      key: p.id, projectId: p.id, opportunityId: from?.id ?? null, reference: p.reference, aliases: p.aliases, title: p.name, clientId: p.client_id, clientName: p.client_name,
      group: LIVE.includes(p.status) ? "live" : "closed", stage: PROJECT_STATUS_LABEL[p.status], origin: from ? `From enquiry: ${STAGE_LABEL[from.stage].toLowerCase()}` : null,
      ownerId: p.project_manager_id, nextStep: PROJECT_NEXT[p.status], nextDate: null, overdue: false,
    };
  });
  for (const o of opportunities ?? []) {
    if (o.project_id && seen.has(o.project_id)) continue;
    rows.push({
      key: o.id, projectId: null, opportunityId: o.id, reference: o.reference, aliases: [], title: o.title, clientId: o.client_id, clientName: clientName(o.client_id),
      group: isOpenStage(o.stage) ? "enquiry" : o.stage === "won" ? "won" : "unsuccessful", stage: STAGE_LABEL[o.stage], origin: null, ownerId: o.owner_employee_id, ...enquiryNext(o, today),
    });
  }
  const order = (g: RegisterGroup) => REGISTER_GROUPS.indexOf(g);
  // Open enquiries first by their nearest date, then delivery, then finished and unsuccessful work; input order is kept within a group.
  return rows.map((r, i) => ({ r, i })).sort((a, b) => order(a.r.group) - order(b.r.group)
    || (a.r.group === "enquiry" ? (a.r.nextDate ?? "9999-12-31").localeCompare(b.r.nextDate ?? "9999-12-31") : 0) || a.i - b.i).map((x) => x.r);
}

export interface RegisterFilter { show?: RegisterGroup | "all"; client?: string; q?: string }

/** Filters by stage group, client and free text (reference, former references, name, client, stage and next step). */
export function filterRegister(rows: readonly RegisterRow[], f: RegisterFilter): RegisterRow[] {
  const q = f.q?.trim().toLowerCase() ?? "";
  return rows.filter((r) => {
    if (f.show && f.show !== "all" && r.group !== f.show) return false;
    if (f.client && r.clientId !== f.client) return false;
    return !q || [r.reference ?? "", ...r.aliases, r.title, r.clientName ?? "", r.stage, r.nextStep].some((t) => t.toLowerCase().includes(q));
  });
}

export function registerCounts(rows: readonly RegisterRow[]): Record<RegisterGroup, number> {
  const out: Record<RegisterGroup, number> = { enquiry: 0, won: 0, live: 0, closed: 0, unsuccessful: 0 };
  for (const r of rows) out[r.group] += 1;
  return out;
}
