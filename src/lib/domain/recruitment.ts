/**
 * Recruitment rules mirrored for the screen: stages, the moves offered, what is due, counts and form checks.
 * The database decides everything (Owner/Admin only, recruitment_* functions); these only shape the display.
 */
export const STAGES = ["applied", "shortlisted", "interview", "offer", "accepted", "hired", "unsuccessful", "withdrawn"] as const;
export type Stage = (typeof STAGES)[number];
export const ACTIVE_STAGES: readonly Stage[] = ["applied", "shortlisted", "interview", "offer", "accepted"];
export const STAGE_LABEL: Record<Stage, string> = { applied: "Applied", shortlisted: "Shortlisted", interview: "Interview", offer: "Offer", accepted: "Accepted", hired: "Hired", unsuccessful: "Unsuccessful", withdrawn: "Withdrawn" };
export const VACANCY_STATUSES = ["draft", "open", "on_hold", "closed", "filled"] as const;
export type VacancyStatus = (typeof VACANCY_STATUSES)[number];
export const VACANCY_LABEL: Record<VacancyStatus, string> = { draft: "Draft", open: "Open", on_hold: "On Hold", closed: "Closed", filled: "Filled" };

export interface Vacancy { id: string; reference: string; title: string; owner_employee_id: string | null; opens_on: string | null; closes_on: string | null; status: VacancyStatus; salary_min: number | null; salary_max: number | null; notes: string; archived_at: string | null; version: number }
export interface Candidate { id: string; full_name: string; email: string | null; phone: string; version: number }
export interface Application {
  id: string; vacancy_id: string; candidate_id: string; source: string; applied_on: string; stage: Stage; outcome_reason: string; notes: string; interview_on: string | null; interview_feedback: string;
  next_action: string; next_action_due: string | null; owner_employee_id: string | null; cv_path: string | null; cv_name: string | null; retention_review_on: string | null; archived_at: string | null;
  hired_employee_id: string | null; handed_over_at: string | null; version: number;
}
export interface RecruitEvent { id: string; vacancy_id: string; application_id: string | null; kind: string; from: string | null; to: string | null; note: string; at: string; by: string }
export interface Recruitment { vacancies: Vacancy[]; candidates: Candidate[]; applications: Application[]; events: RecruitEvent[]; people: { id: string; full_name: string }[] }
export const EMPTY_RECRUITMENT: Recruitment = { vacancies: [], candidates: [], applications: [], events: [], people: [] };

const rec = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.map(rec).filter((r): r is Record<string, unknown> => !!r) : []);
const str = (v: unknown) => (typeof v === "string" ? v : "");
const strN = (v: unknown) => (typeof v === "string" && v ? v : null);
const numN = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const isStage = (v: unknown): v is Stage => (STAGES as readonly unknown[]).includes(v);
const isStatus = (v: unknown): v is VacancyStatus => (VACANCY_STATUSES as readonly unknown[]).includes(v);

/** Reads the database answer defensively: a row without an id or a known stage is dropped rather than guessed. */
export function parseRecruitment(raw: unknown): Recruitment {
  const r = rec(raw);
  if (!r) return EMPTY_RECRUITMENT;
  return {
    vacancies: list(r["vacancies"]).filter((v) => str(v["id"]) && isStatus(v["status"])).map((v) => ({ id: str(v["id"]), reference: str(v["reference"]), title: str(v["title"]), owner_employee_id: strN(v["owner_employee_id"]),
      opens_on: strN(v["opens_on"]), closes_on: strN(v["closes_on"]), status: v["status"] as VacancyStatus, salary_min: numN(v["salary_min"]), salary_max: numN(v["salary_max"]), notes: str(v["notes"]), archived_at: strN(v["archived_at"]), version: numN(v["version"]) ?? 1 })),
    candidates: list(r["candidates"]).filter((c) => str(c["id"])).map((c) => ({ id: str(c["id"]), full_name: str(c["full_name"]), email: strN(c["email"]), phone: str(c["phone"]), version: numN(c["version"]) ?? 1 })),
    applications: list(r["applications"]).filter((a) => str(a["id"]) && isStage(a["stage"])).map((a) => ({ id: str(a["id"]), vacancy_id: str(a["vacancy_id"]), candidate_id: str(a["candidate_id"]), source: str(a["source"]), applied_on: str(a["applied_on"]),
      stage: a["stage"] as Stage, outcome_reason: str(a["outcome_reason"]), notes: str(a["notes"]), interview_on: strN(a["interview_on"]), interview_feedback: str(a["interview_feedback"]), next_action: str(a["next_action"]),
      next_action_due: strN(a["next_action_due"]), owner_employee_id: strN(a["owner_employee_id"]), cv_path: strN(a["cv_path"]), cv_name: strN(a["cv_name"]), retention_review_on: strN(a["retention_review_on"]),
      archived_at: strN(a["archived_at"]), hired_employee_id: strN(a["hired_employee_id"]), handed_over_at: strN(a["handed_over_at"]), version: numN(a["version"]) ?? 1 })),
    events: list(r["events"]).filter((e) => str(e["id"])).map((e) => ({ id: str(e["id"]), vacancy_id: str(e["vacancy_id"]), application_id: strN(e["application_id"]), kind: str(e["kind"]), from: strN(e["from"]), to: strN(e["to"]), note: str(e["note"]), at: str(e["at"]), by: str(e["by"]) })),
    people: list(r["people"]).filter((p) => str(p["id"])).map((p) => ({ id: str(p["id"]), full_name: str(p["full_name"]) })),
  };
}

export const isOpenStage = (s: Stage) => ACTIVE_STAGES.includes(s);
/** The next step forward, offered as the main button. Hired is never a plain move: it happens only at the onboarding handover. */
export function forwardStage(s: Stage): Stage | null {
  const i = ACTIVE_STAGES.indexOf(s);
  return i >= 0 && i < ACTIVE_STAGES.length - 1 ? ACTIVE_STAGES[i + 1]! : null;
}
/** Every move the database will accept from a stage. An outcome, or reopening one, needs a reason. */
export function stageMoves(s: Stage): { to: Stage; needsReason: boolean }[] {
  if (s === "hired") return [];
  const closed = !isOpenStage(s);
  return [...ACTIVE_STAGES.filter((x) => x !== s).map((to) => ({ to, needsReason: closed })),
    ...(["unsuccessful", "withdrawn"] as const).filter((x) => x !== s).map((to) => ({ to, needsReason: true }))];
}
export const canHandOver = (a: Pick<Application, "stage" | "archived_at" | "hired_employee_id">) => a.stage === "accepted" && !a.archived_at && !a.hired_employee_id;

export type DueState = "overdue" | "today" | "upcoming" | "none";
/** Only a live application with a dated next action can be due. Dates are YYYY-MM-DD strings, compared as text. */
export function dueState(a: Pick<Application, "stage" | "archived_at" | "next_action_due">, today: string): DueState {
  if (!isOpenStage(a.stage) || a.archived_at || !a.next_action_due) return "none";
  return a.next_action_due < today ? "overdue" : a.next_action_due === today ? "today" : "upcoming";
}
export const retentionDue = (a: Pick<Application, "retention_review_on" | "stage">, today: string) => !isOpenStage(a.stage) && !!a.retention_review_on && a.retention_review_on <= today;

export function recruitmentCounts(d: Recruitment, today: string) {
  const live = d.applications.filter((a) => !a.archived_at);
  return {
    openVacancies: d.vacancies.filter((v) => !v.archived_at && v.status === "open").length,
    vacancies: d.vacancies.filter((v) => !v.archived_at).length,
    applications: live.filter((a) => isOpenStage(a.stage)).length,
    due: live.filter((a) => ["overdue", "today"].includes(dueState(a, today))).length + d.applications.filter((a) => retentionDue(a, today)).length,
    overdue: live.filter((a) => dueState(a, today) === "overdue").length,
    archive: d.vacancies.filter((v) => v.archived_at).length + d.applications.filter((a) => a.archived_at).length,
  };
}
export function vacancyCounts(d: Recruitment, vacancyId: string) {
  const mine = d.applications.filter((a) => a.vacancy_id === vacancyId);
  return { total: mine.length, active: mine.filter((a) => isOpenStage(a.stage)).length, hired: mine.filter((a) => a.stage === "hired").length };
}

export interface ApplicationFilter { vacancy?: string | undefined; stage?: string | undefined; q?: string | undefined; archived?: boolean | undefined }
export function filterApplications(d: Recruitment, f: ApplicationFilter): Application[] {
  const q = (f.q ?? "").trim().toLowerCase();
  const cand = new Map(d.candidates.map((c) => [c.id, c]));
  const vac = new Map(d.vacancies.map((v) => [v.id, v]));
  return d.applications.filter((a) => {
    if (!!a.archived_at !== !!f.archived) return false;
    if (f.vacancy && a.vacancy_id !== f.vacancy) return false;
    if (f.stage === "active" ? !isOpenStage(a.stage) : f.stage && a.stage !== f.stage) return false;
    if (!q) return true;
    const c = cand.get(a.candidate_id), v = vac.get(a.vacancy_id);
    return [c?.full_name, c?.email, v?.title, v?.reference, a.source].some((x) => (x ?? "").toLowerCase().includes(q));
  });
}
export function filterVacancies(d: Recruitment, q: string, archived: boolean): Vacancy[] {
  const s = q.trim().toLowerCase();
  return d.vacancies.filter((v) => !!v.archived_at === archived && (!s || v.title.toLowerCase().includes(s) || v.reference.toLowerCase().includes(s)));
}

const gbp = (n: number) => `£${n.toLocaleString("en-GB")}`;
export function salaryLabel(min: number | null, max: number | null): string {
  if (min === null && max === null) return "Not stated";
  if (min !== null && max !== null) return min === max ? gbp(min) : `${gbp(min)} to ${gbp(max)}`;
  return min !== null ? `From ${gbp(min)}` : `Up to ${gbp(max!)}`;
}

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const wholePounds = (s: string) => (s.trim() === "" ? null : /^\d{1,8}$/.test(s.trim()) ? Number(s.trim()) : NaN);
/** Form checks that match the database's, so the person is told before anything is sent. Returns the first problem, or null. */
export function checkVacancy(f: { title: string; opens_on: string; closes_on: string; salary_min: string; salary_max: string }): string | null {
  if (!f.title.trim()) return "Enter the role.";
  if (f.title.trim().length > 160) return "Keep the role to 160 characters.";
  if (f.opens_on && f.closes_on && f.closes_on < f.opens_on) return "The closing date can't be before the opening date.";
  const lo = wholePounds(f.salary_min), hi = wholePounds(f.salary_max);
  if (Number.isNaN(lo) || Number.isNaN(hi)) return "Enter the salary in whole pounds, or leave it blank.";
  if (lo !== null && hi !== null && hi < lo) return "The top of the salary range can't be below the bottom.";
  return null;
}
export function checkApplication(f: { full_name: string; email: string; applied_on: string }, today: string): string | null {
  if (!f.full_name.trim()) return "Enter the candidate's name.";
  if (f.email.trim() && !EMAIL.test(f.email.trim())) return "That email address doesn't look right.";
  if (!f.applied_on) return "Enter the application date.";
  if (f.applied_on > today) return "The application date can't be in the future.";
  return null;
}
export const CV_TYPES: Record<string, string> = { pdf: "application/pdf", doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" };
export const CV_MAX_BYTES = 10 * 1024 * 1024;
export function checkCv(name: string, size: number): { ext: string } | { error: string } {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  if (!(ext in CV_TYPES)) return { error: "Upload the CV as a PDF or Word document." };
  if (size < 1 || size > CV_MAX_BYTES) return { error: "The CV must be 10 MB or smaller." };
  return { ext };
}
const EVENT_LABEL: Record<string, string> = { vacancy_created: "Vacancy created", vacancy_status: "Vacancy status changed", vacancy_archived: "Vacancy archived", vacancy_restored: "Vacancy restored", application_added: "Application recorded",
  stage: "Stage changed", interview_date: "Interview date changed", next_action: "Next action changed", cv_added: "CV added", cv_removed: "CV removed", handover: "Handed over to onboarding", application_archived: "Application archived", application_restored: "Application restored" };
const pretty = (v: string | null) => (v === null ? "none" : isStage(v) ? STAGE_LABEL[v] : isStatus(v) ? VACANCY_LABEL[v] : v);
export function eventLine(e: RecruitEvent): string {
  const base = EVENT_LABEL[e.kind] ?? "Updated";
  const change = e.kind === "stage" || e.kind === "vacancy_status" ? `: ${pretty(e.from)} to ${pretty(e.to)}` : "";
  return `${base}${change}${e.note ? ` (${e.note})` : ""}`;
}
