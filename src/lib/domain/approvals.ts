import type { DateOnly } from "./dates";

/**
 * Approvals centre: pending leave and submitted timesheets the signed-in person may decide.
 * The database decides what is returned (approval_summary / approval_inbox, migration 0047): everything in the
 * business for an Owner/Admin, direct reports with the matching grant for a line manager. These helpers only
 * read that answer defensively and shape it for the screen; they never widen it.
 */
export interface ApprovalSummary { approver: boolean; admin: boolean; timeOn: boolean; timesheets: number; leave: number }
export const NO_APPROVALS: ApprovalSummary = { approver: false, admin: false, timeOn: false, timesheets: 0, leave: 0 };

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const num = (v: unknown): number => { const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN; return Number.isFinite(n) ? n : 0; };
const count = (v: unknown): number => Math.max(0, Math.trunc(num(v)));
const round2 = (n: number) => Math.round(n * 100) / 100;

export function parseSummary(json: unknown): ApprovalSummary {
  const o = obj(json);
  return { approver: o["approver"] === true, admin: o["admin"] === true, timeOn: o["time_on"] === true, timesheets: count(o["timesheets"]), leave: count(o["leave"]) };
}

export type InboxLineKind = "project_chargeable" | "project_non_chargeable" | "internal";
export interface InboxLine {
  work_date: DateOnly; kind: InboxLineKind; internal_category: string | null;
  /** Reference and name, or a neutral label when the approver cannot open that project. */
  project: string | null; planned_hours: number | null; actual_hours: number; client_narrative: string;
}
export interface InboxTimesheet {
  id: string; version: number; employee_id: string; person: string; own: boolean;
  week_start: DateOnly; submitted_at: string | null; hours: number; lines: InboxLine[];
}
export interface InboxLeave {
  id: string; version: number; employee_id: string; person: string;
  starts_on: DateOnly; ends_on: DateOnly; hours: number; chargeDays?: number; leaveType?: string; moved?: boolean; days: { date: DateOnly; hours: number; part?: "full" | "am" | "pm" }[]; note: string; requested_at: string | null;
}
export interface ApprovalInbox { admin: boolean; timeOn: boolean; timesheets: InboxTimesheet[]; leave: InboxLeave[] }

const KINDS: readonly string[] = ["project_chargeable", "project_non_chargeable", "internal"];

/** Only the allowlisted fields are kept, so anything unexpected in the answer never reaches the screen. */
export function parseInbox(json: unknown): ApprovalInbox {
  const o = obj(json);
  const list = (v: unknown) => (Array.isArray(v) ? v.map(obj) : []);
  return {
    admin: o["admin"] === true,
    timeOn: o["time_on"] === true,
    timesheets: list(o["timesheets"]).filter((t) => str(t["id"])).map((t) => ({
      id: str(t["id"]), version: count(t["version"]), employee_id: str(t["employee_id"]), person: str(t["person"]) || "Unknown person",
      own: t["own"] === true, week_start: str(t["week_start"]), submitted_at: str(t["submitted_at"]) || null, hours: round2(num(t["hours"])),
      lines: list(t["lines"]).filter((l) => KINDS.includes(str(l["kind"]))).map((l) => ({
        work_date: str(l["work_date"]), kind: str(l["kind"]) as InboxLineKind, internal_category: str(l["internal_category"]) || null,
        project: str(l["project"]) || null, planned_hours: l["planned_hours"] == null ? null : round2(num(l["planned_hours"])),
        actual_hours: round2(num(l["actual_hours"])), client_narrative: str(l["client_narrative"]),
      })),
    })),
    leave: list(o["leave"]).filter((r) => str(r["id"])).map((r) => ({
      id: str(r["id"]), version: count(r["version"]), employee_id: str(r["employee_id"]), person: str(r["person"]) || "Unknown person",
      starts_on: str(r["starts_on"]), ends_on: str(r["ends_on"]), hours: round2(num(r["hours"])),
      days: list(r["day_hours"]).map((d) => ({ date: str(d["date"]), hours: round2(num(d["hours"])), part: (d["part"] === "am" || d["part"] === "pm" ? d["part"] : "full") as "full" | "am" | "pm" })).filter((d) => d.date && d.hours > 0),
      ...(r["days"] !== undefined ? { chargeDays: num(r["days"]), leaveType: str(r["leave_type"]), moved: r["moved"] === true } : {}),
      note: str(r["note"]).trim(), requested_at: str(r["requested_at"]) || null,
    })),
  };
}

export interface SheetBreakdown { planned: number; chargeable: number; nonChargeable: number; internal: number; leave: number; worked: number }

/** The split an approver needs: chargeable, non-chargeable, internal and leave, with leave never counted as work. */
export function sheetBreakdown(lines: readonly InboxLine[]): SheetBreakdown {
  const b = { planned: 0, chargeable: 0, nonChargeable: 0, internal: 0, leave: 0, worked: 0 };
  for (const l of lines) {
    b.planned += l.planned_hours ?? 0;
    if (l.kind === "project_chargeable") b.chargeable += l.actual_hours;
    else if (l.kind === "project_non_chargeable") b.nonChargeable += l.actual_hours;
    else if (l.internal_category === "leave") b.leave += l.actual_hours;
    else b.internal += l.actual_hours;
  }
  b.worked = b.chargeable + b.nonChargeable + b.internal;
  return { planned: round2(b.planned), chargeable: round2(b.chargeable), nonChargeable: round2(b.nonChargeable), internal: round2(b.internal), leave: round2(b.leave), worked: round2(b.worked) };
}

export type DecisionKind = "approve" | "refuse";

/** Returning a timesheet or declining leave always needs a reason; the database refuses without one too. */
export function decisionProblem(kind: DecisionKind, reason: string): string | null {
  if (reason.trim().length > 1000) return "Keep the reason under 1,000 characters.";
  return kind === "refuse" && !reason.trim() ? "Give a reason so the person knows what to change." : null;
}

export interface ManagerCandidate { id: string; full_name: string; active: boolean; user_id: string | null }

/** People who can be chosen as someone's line manager: active, and never the person themselves. */
export function managerCandidates<T extends ManagerCandidate>(people: readonly T[], employeeId: string): T[] {
  return people.filter((p) => p.active && p.id !== employeeId).sort((a, b) => a.full_name.localeCompare(b.full_name));
}

/** What an Owner/Admin should know about the chosen manager before relying on them. Null when nothing needs saying. */
export function managerWarning(manager: ManagerCandidate | undefined, grants: { leave: boolean; timesheets: boolean }, timeOn: boolean): string | null {
  if (!manager) return null;
  if (!manager.active) return "This line manager is inactive, so they cannot approve anything. Choose someone else.";
  if (!manager.user_id) return "This line manager has no login linked yet, so they cannot approve anything until one is linked.";
  if (!grants.leave && !grants.timesheets) return "No approvals are switched on, so this records who the line manager is and nothing more.";
  if (grants.timesheets && !timeOn) return "Time is switched off for this business, so timesheet approval has no effect until it is switched on.";
  return null;
}
