import { addDays, isDateOnly, type DateOnly } from "./dates";

/**
 * Business development rules: pipeline stages, totals, filters, due dates and form checks.
 * Opportunities are prospective work only: nothing here feeds allocations, finance or cash.
 * The database enforces every rule again; this file decides what the screens show.
 */
export const STAGES = ["enquiry", "qualified", "pricing", "submitted", "negotiation", "won", "lost", "no_bid"] as const;
export type Stage = (typeof STAGES)[number];
export const OPEN_STAGES = ["enquiry", "qualified", "pricing", "submitted", "negotiation"] as const satisfies readonly Stage[];
export type OpenStage = (typeof OPEN_STAGES)[number];
export const STAGE_LABEL: Record<Stage, string> = {
  enquiry: "Enquiry", qualified: "Qualified", pricing: "Pricing", submitted: "Submitted", negotiation: "Negotiation", won: "Won", lost: "Lost", no_bid: "No bid",
};
export const isStage = (v: unknown): v is Stage => typeof v === "string" && (STAGES as readonly string[]).includes(v);
export const isOpenStage = (s: Stage): s is OpenStage => (OPEN_STAGES as readonly string[]).includes(s);
/** A tender is still to be submitted only before the Submitted stage. */
const beforeSubmission = (s: Stage) => s === "enquiry" || s === "qualified" || s === "pricing";

export interface Opportunity {
  id: string; client_id: string; contact_id: string | null; owner_employee_id: string | null; title: string; scope: string; stage: Stage;
  submission_deadline: DateOnly | null; decision_date: DateOnly | null; delivery_start: DateOnly | null; delivery_end: DateOnly | null;
  /** Fee excluding VAT, in the business currency. Null means not entered, never zero. */
  fee: number | null; estimated_hours: number | null; win_probability: number | null;
  next_action: string; next_action_date: DateOnly | null; close_reason: string; closed_on: DateOnly | null;
  project_id: string | null; final_fee: number | null; final_budget_hours: number | null; version: number; created_at: string;
  /** The project number reserved for this work; null until someone reserves one. It never changes once set and carries to the project. */
  reference: string | null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Fee multiplied by the win probability; null when either is missing, so a gap is never counted as nothing. */
export function weightedFee(o: Pick<Opportunity, "fee" | "win_probability">): number | null {
  return o.fee === null || o.win_probability === null ? null : round2((o.fee * o.win_probability) / 100);
}

/** What is still not entered on an open opportunity. Closed ones are never chased. */
export function missingInputs(o: Opportunity): string[] {
  if (!isOpenStage(o.stage)) return [];
  return [
    ...(o.fee === null ? ["Fee"] : []),
    ...(o.estimated_hours === null ? ["Estimated hours"] : []),
    ...(o.win_probability === null ? ["Win probability"] : []),
    ...(o.owner_employee_id === null ? ["Responsible person"] : []),
    ...(o.next_action_date === null ? ["Next action date"] : []),
  ];
}

export interface PipelineSummary {
  open: number; byStage: Record<Stage, number>;
  /** Open fees added up, with how many open opportunities have no fee and are therefore left out. */
  gross: number; grossMissing: number;
  /** Open fees weighted by win probability, with how many lack a fee or a probability. */
  weighted: number; weightedMissing: number;
  hours: number; hoursMissing: number;
  overdue: number; dueThisWeek: number;
}

export type DueState = "overdue" | "week" | "later";
/** Overdue before today; "week" is today and the six days after it. */
export function dueState(date: DateOnly, today: DateOnly): DueState {
  return date < today ? "overdue" : date <= addDays(today, 6) ? "week" : "later";
}

export interface KeyDate { kind: "action" | "submission"; date: DateOnly }
/** The dates someone has to act on for an open opportunity: its next action, and the tender deadline until it is submitted. */
export function keyDates(o: Opportunity): KeyDate[] {
  if (!isOpenStage(o.stage)) return [];
  const out: KeyDate[] = [];
  if (o.next_action_date) out.push({ kind: "action", date: o.next_action_date });
  if (o.submission_deadline && beforeSubmission(o.stage)) out.push({ kind: "submission", date: o.submission_deadline });
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** Counts and totals for open opportunities only; won, lost and no-bid are counted by stage but never in the money. */
export function pipelineSummary(list: readonly Opportunity[], today: DateOnly): PipelineSummary {
  const byStage = Object.fromEntries(STAGES.map((s) => [s, 0])) as Record<Stage, number>;
  const s: PipelineSummary = { open: 0, byStage, gross: 0, grossMissing: 0, weighted: 0, weightedMissing: 0, hours: 0, hoursMissing: 0, overdue: 0, dueThisWeek: 0 };
  for (const o of list) {
    byStage[o.stage] += 1;
    if (!isOpenStage(o.stage)) continue;
    s.open += 1;
    if (o.fee === null) s.grossMissing += 1; else s.gross += o.fee;
    const w = weightedFee(o);
    if (w === null) s.weightedMissing += 1; else s.weighted += w;
    if (o.estimated_hours === null) s.hoursMissing += 1; else s.hours += o.estimated_hours;
    const states = keyDates(o).map((k) => dueState(k.date, today));
    if (states.includes("overdue")) s.overdue += 1; else if (states.includes("week")) s.dueThisWeek += 1;
  }
  return { ...s, gross: round2(s.gross), weighted: round2(s.weighted), hours: round2(s.hours) };
}

export type StageFilter = Stage | "open" | "closed" | "all";
export type DueFilter = "overdue" | "week" | "undated";
export interface PipelineFilter { stage: StageFilter; client?: string; /** An employee id, or "none" for unassigned. */ owner?: string; due?: DueFilter; q?: string }

/** Filters by stage, client, responsible person, due date and free text (title, scope, next action and the client's name). */
export function filterOpportunities(list: readonly Opportunity[], f: PipelineFilter, today: DateOnly, clientName: (id: string) => string): Opportunity[] {
  const q = f.q?.trim().toLowerCase() ?? "";
  return list.filter((o) => {
    if (f.stage === "open" ? !isOpenStage(o.stage) : f.stage === "closed" ? isOpenStage(o.stage) : f.stage !== "all" && o.stage !== f.stage) return false;
    if (f.client && o.client_id !== f.client) return false;
    if (f.owner && (f.owner === "none" ? o.owner_employee_id !== null : o.owner_employee_id !== f.owner)) return false;
    if (f.due) {
      const dates = keyDates(o);
      if (!isOpenStage(o.stage)) return false;
      if (f.due === "undated" ? dates.length > 0 : !dates.some((k) => dueState(k.date, today) === f.due)) return false;
    }
    return !q || [o.title, o.scope, o.next_action, clientName(o.client_id), o.reference ?? ""].some((t) => t.toLowerCase().includes(q));
  });
}

/** Open first by nearest key date (undated last), then closed by most recent closing date. */
export function pipelineOrder(list: readonly Opportunity[]): Opportunity[] {
  const key = (o: Opportunity) => keyDates(o)[0]?.date ?? "9999-12-31";
  return [...list].sort((a, b) => {
    const ao = isOpenStage(a.stage), bo = isOpenStage(b.stage);
    if (ao !== bo) return ao ? -1 : 1;
    if (ao) return key(a).localeCompare(key(b)) || a.title.localeCompare(b.title);
    return (b.closed_on ?? "").localeCompare(a.closed_on ?? "") || a.title.localeCompare(b.title);
  });
}

/* ---------- Client activity and follow-ups ---------- */
export const ACTIVITY_KINDS = ["call", "meeting", "note"] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];
export const ACTIVITY_LABEL: Record<ActivityKind, string> = { call: "Call", meeting: "Meeting", note: "Note" };
export interface ClientActivity {
  id: string; client_id: string; opportunity_id: string | null; contact_id: string | null; kind: ActivityKind; occurred_on: DateOnly; summary: string;
  follow_up_on: DateOnly | null; follow_up_action: string; follow_up_owner_id: string | null; follow_up_done_at: string | null; created_by: string | null; version: number;
}
export const followUpOpen = (a: ClientActivity) => a.follow_up_on !== null && a.follow_up_done_at === null;
/** Outstanding follow-ups, oldest date first. */
export function outstandingFollowUps(list: readonly ClientActivity[]): ClientActivity[] {
  return list.filter(followUpOpen).sort((a, b) => (a.follow_up_on ?? "").localeCompare(b.follow_up_on ?? "") || a.id.localeCompare(b.id));
}

/* ---------- My Day ---------- */
export interface MyBdItem { key: string; kind: "action" | "submission" | "follow_up"; date: DateOnly; overdue: boolean; text: string; client_id: string; opportunity_id: string | null }

/**
 * The signed-in person's own open opportunity actions, tender deadlines and client follow-ups: everything overdue,
 * plus what falls within the next 14 days. Only items assigned to them; unassigned work is never shown as theirs.
 */
export function myBdItems(opps: readonly Opportunity[], activities: readonly ClientActivity[], employeeId: string, today: DateOnly): MyBdItem[] {
  const until = addDays(today, 14);
  const items: MyBdItem[] = [];
  for (const o of opps) {
    if (o.owner_employee_id !== employeeId) continue;
    for (const k of keyDates(o)) {
      if (k.date > until) continue;
      items.push({ key: `${o.id}:${k.kind}`, kind: k.kind, date: k.date, overdue: k.date < today, client_id: o.client_id, opportunity_id: o.id,
        text: k.kind === "submission" ? `Tender due: ${o.title}` : `${o.next_action || "Next action"}: ${o.title}` });
    }
  }
  for (const a of outstandingFollowUps(activities)) {
    if (a.follow_up_owner_id !== employeeId || !a.follow_up_on || a.follow_up_on > until) continue;
    items.push({ key: `f:${a.id}`, kind: "follow_up", date: a.follow_up_on, overdue: a.follow_up_on < today, client_id: a.client_id, opportunity_id: a.opportunity_id, text: `Follow up: ${a.follow_up_action}` });
  }
  return items.sort((a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key));
}

/* ---------- Form checks ---------- */
/** A number of 0 or more with up to two decimal places; "" is null (not entered); undefined means not valid. */
export function parseOptionalNumber(raw: string, max: number): number | null | undefined {
  const text = raw.replace(/[£,\s]/g, "");
  if (text === "") return null;
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(text)) return undefined;
  const n = Number(text);
  return n > max ? undefined : n;
}
const optionalDate = (raw: string): DateOnly | null | undefined => (raw === "" ? null : isDateOnly(raw) ? raw : undefined);

export interface OpportunityForm {
  client_id: string; contact_id: string; owner_employee_id: string; title: string; scope: string; stage: string;
  submission_deadline: string; decision_date: string; delivery_start: string; delivery_end: string;
  fee: string; estimated_hours: string; win_probability: string; next_action: string; next_action_date: string;
}
export type OpportunityPayload = {
  client_id: string; contact_id: string | null; owner_employee_id: string | null; title: string; scope: string; stage: OpenStage;
  submission_deadline: DateOnly | null; decision_date: DateOnly | null; delivery_start: DateOnly | null; delivery_end: DateOnly | null;
  fee: number | null; estimated_hours: number | null; win_probability: number | null; next_action: string; next_action_date: DateOnly | null;
};
export type Checked<T, K extends string> = { ok: true; value: T } | { ok: false; errors: Partial<Record<K, string>> };

/** Checks an opportunity form. Empty money, hours and probability stay empty (not entered); they are never turned into 0. */
export function checkOpportunity(f: OpportunityForm): Checked<OpportunityPayload, keyof OpportunityForm> {
  const errors: Partial<Record<keyof OpportunityForm, string>> = {};
  const title = f.title.trim(), scope = f.scope.trim(), next = f.next_action.trim();
  if (!f.client_id) errors.client_id = "Choose a client.";
  if (!title) errors.title = "Give the opportunity a title."; else if (title.length > 200) errors.title = "Keep the title to 200 characters.";
  if (scope.length > 2000) errors.scope = "Keep the scope to 2,000 characters.";
  if (next.length > 300) errors.next_action = "Keep the next action to 300 characters.";
  const fee = parseOptionalNumber(f.fee, 999999999.99);
  if (fee === undefined) errors.fee = "Enter the fee in pounds and pence, 0 or more, or leave it empty.";
  const hours = parseOptionalNumber(f.estimated_hours, 999999);
  if (hours === undefined) errors.estimated_hours = "Enter hours as a number, 0 or more, or leave it empty.";
  const prob = f.win_probability.trim() === "" ? null : /^\d{1,3}$/.test(f.win_probability.trim()) && Number(f.win_probability) <= 100 ? Number(f.win_probability) : undefined;
  if (prob === undefined) errors.win_probability = "Enter a whole number from 0 to 100, or leave it empty.";
  const dates = { submission_deadline: optionalDate(f.submission_deadline), decision_date: optionalDate(f.decision_date), delivery_start: optionalDate(f.delivery_start),
    delivery_end: optionalDate(f.delivery_end), next_action_date: optionalDate(f.next_action_date) };
  for (const [k, v] of Object.entries(dates) as [keyof typeof dates, DateOnly | null | undefined][]) if (v === undefined) errors[k] = "Enter a valid date.";
  if (dates.delivery_start && dates.delivery_end && dates.delivery_end < dates.delivery_start) errors.delivery_end = "Delivery can't end before it starts.";
  const stage = isStage(f.stage) && isOpenStage(f.stage) ? f.stage : "enquiry";
  if (Object.keys(errors).length || fee === undefined || hours === undefined || prob === undefined) return { ok: false, errors };
  return { ok: true, value: {
    client_id: f.client_id, contact_id: f.contact_id || null, owner_employee_id: f.owner_employee_id || null, title, scope, stage,
    submission_deadline: dates.submission_deadline ?? null, decision_date: dates.decision_date ?? null, delivery_start: dates.delivery_start ?? null,
    delivery_end: dates.delivery_end ?? null, fee, estimated_hours: hours, win_probability: prob, next_action: next, next_action_date: dates.next_action_date ?? null,
  } };
}

export interface AppointmentForm { project_name: string; start_date: string; finish_date: string; final_fee: string; budget_hours: string; confirmed: boolean }
export interface AppointmentPayload { project_name: string; start_date: DateOnly; finish_date: DateOnly; final_fee: number; budget_hours: number }

/** A confirmed appointment needs every figure: the final fee and budget hours are typed, never copied silently from the estimate. */
export function checkAppointment(f: AppointmentForm): Checked<AppointmentPayload, keyof AppointmentForm> {
  const errors: Partial<Record<keyof AppointmentForm, string>> = {};
  const name = f.project_name.trim();
  if (!name || name.length > 200) errors.project_name = "Enter a project name, up to 200 characters.";
  if (!isDateOnly(f.start_date)) errors.start_date = "Enter the project start date.";
  if (!isDateOnly(f.finish_date)) errors.finish_date = "Enter the planned finish date.";
  else if (isDateOnly(f.start_date) && f.finish_date < f.start_date) errors.finish_date = "The finish can't be before the start.";
  const fee = parseOptionalNumber(f.final_fee, 999999999.99);
  if (!fee) errors.final_fee = "Enter the final agreed fee excluding VAT, above 0.";
  const hours = parseOptionalNumber(f.budget_hours, 999999);
  if (!hours) errors.budget_hours = "Enter the budget hours, above 0.";
  if (!f.confirmed) errors.confirmed = "Tick to confirm the client has appointed the business.";
  if (Object.keys(errors).length || !fee || !hours) return { ok: false, errors };
  return { ok: true, value: { project_name: name, start_date: f.start_date, finish_date: f.finish_date, final_fee: fee, budget_hours: hours } };
}

export interface ActivityForm { kind: string; occurred_on: string; summary: string; opportunity_id: string; contact_id: string; follow_up_on: string; follow_up_action: string; follow_up_owner_id: string }
export interface ActivityPayload { kind: ActivityKind; occurred_on: DateOnly; summary: string; opportunity_id: string | null; contact_id: string | null; follow_up_on: DateOnly | null; follow_up_action: string; follow_up_owner_id: string | null }

export function checkActivity(f: ActivityForm, today: DateOnly): Checked<ActivityPayload, keyof ActivityForm> {
  const errors: Partial<Record<keyof ActivityForm, string>> = {};
  const kind = (ACTIVITY_KINDS as readonly string[]).includes(f.kind) ? (f.kind as ActivityKind) : null;
  if (!kind) errors.kind = "Choose call, meeting or note.";
  if (!isDateOnly(f.occurred_on)) errors.occurred_on = "Enter the date."; else if (f.occurred_on > today) errors.occurred_on = "The date can't be in the future.";
  const summary = f.summary.trim(), action = f.follow_up_action.trim();
  if (!summary || summary.length > 2000) errors.summary = "Say what happened, in up to 2,000 characters.";
  const follow = optionalDate(f.follow_up_on);
  if (follow === undefined) errors.follow_up_on = "Enter a valid date.";
  else if (follow === null && (action || f.follow_up_owner_id)) errors.follow_up_on = "A follow-up needs a date.";
  else if (follow && isDateOnly(f.occurred_on) && follow < f.occurred_on) errors.follow_up_on = "The follow-up can't be before the activity.";
  if (follow && (!action || action.length > 300)) errors.follow_up_action = "Say what the follow-up is, in up to 300 characters.";
  if (Object.keys(errors).length || !kind || follow === undefined || !isDateOnly(f.occurred_on)) return { ok: false, errors };
  return { ok: true, value: { kind, occurred_on: f.occurred_on, summary, opportunity_id: f.opportunity_id || null, contact_id: f.contact_id || null,
    follow_up_on: follow, follow_up_action: follow ? action : "", follow_up_owner_id: follow ? f.follow_up_owner_id || null : null } };
}

export interface ProposalChoice { opportunity: Opportunity; hasDraft: boolean }
/** What the "Create proposal" shortcut offers: open opportunities only, saved drafts first, then the newest. Won, lost and no-bid work is never offered. From a client's profile only that client's opportunities are offered. */
export function proposalChoices(opps: readonly Opportunity[], draftIds: ReadonlySet<string>, clientId?: string): ProposalChoice[] {
  return opps.filter((o) => isOpenStage(o.stage) && (!clientId || o.client_id === clientId)).map((o) => ({ opportunity: o, hasDraft: draftIds.has(o.id) }))
    .sort((a, b) => Number(b.hasDraft) - Number(a.hasDraft) || b.opportunity.created_at.localeCompare(a.opportunity.created_at) || a.opportunity.id.localeCompare(b.opportunity.id));
}
