import { formatDateGB, isDateOnly, type DateOnly } from "./dates";

/**
 * Employee CV. The source is the database function employee_cv_source(): the person themselves or an Owner/Admin only,
 * and only allowlisted fields. Everything else on the CV is typed by the person preparing it and is never saved.
 * Nothing is written for them: no responsibilities are invented and work planned after today is never shown as done.
 */
export interface CvProject { project_id: string; reference: string; name: string; client: string | null; first_on: DateOnly; last_on: DateOnly; ongoing: boolean }
export interface CvTraining { id: string; kind: "course" | "certification"; title: string; provider: string; completed_on: DateOnly; expires_on: DateOnly | null }
export interface CvSource { person: { full_name: string; job_title: string }; projects: CvProject[]; training: CvTraining[]; projectHistory: boolean }

const str = (v: unknown) => (typeof v === "string" ? v : "");
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** Keeps only the fields a CV may use, whatever else a response might contain. */
export function parseCvSource(raw: unknown): CvSource {
  const r = rec(raw);
  const person = rec(r["person"]);
  const projects = list(r["projects"]).map(rec)
    .filter((p) => str(p["project_id"]) && isDateOnly(str(p["first_on"])) && isDateOnly(str(p["last_on"])))
    .map((p): CvProject => ({ project_id: str(p["project_id"]), reference: str(p["reference"]), name: str(p["name"]), client: str(p["client"]) || null,
      first_on: str(p["first_on"]), last_on: str(p["last_on"]), ongoing: p["ongoing"] === true }));
  const training = list(r["training"]).map(rec)
    .filter((t) => str(t["id"]) && (t["kind"] === "course" || t["kind"] === "certification") && isDateOnly(str(t["completed_on"])))
    .map((t): CvTraining => ({ id: str(t["id"]), kind: t["kind"] as CvTraining["kind"], title: str(t["title"]), provider: str(t["provider"]),
      completed_on: str(t["completed_on"]), expires_on: isDateOnly(str(t["expires_on"])) ? str(t["expires_on"]) : null }));
  return { person: { full_name: str(person["full_name"]), job_title: str(person["job_title"]) }, projects, training, projectHistory: r["project_history"] === true };
}

export const CV_LIMITS = { role: 120, summary: 1500, bullet: 300, bullets: 8 } as const;

/** What the person preparing the CV has chosen and typed. Held only in the open preview. */
export interface CvChoices {
  role: string;
  summary: string;
  projects: Record<string, { include: boolean; bullets: string[] }>;
  training: Record<string, boolean>;
}

/** Starts with the real role, every real project and qualification selected, and nothing written. */
export function defaultChoices(source: CvSource): CvChoices {
  return {
    role: source.person.job_title,
    summary: "",
    projects: Object.fromEntries(source.projects.map((p) => [p.project_id, { include: true, bullets: [] }])),
    training: Object.fromEntries(source.training.map((t) => [t.id, true])),
  };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function monthYear(date: DateOnly): string {
  return `${MONTHS[Number(date.slice(5, 7)) - 1] ?? ""} ${date.slice(0, 4)}`;
}

/** "Mar 2026 - Present" while work is still planned after today; otherwise first to last month actually planned. */
export function periodLabel(p: Pick<CvProject, "first_on" | "last_on" | "ongoing">): string {
  const from = monthYear(p.first_on);
  const to = p.ongoing ? "Present" : monthYear(p.last_on);
  return from === to ? from : `${from} - ${to}`;
}

export interface CvDocument {
  name: string;
  role: string;
  summary: string;
  experience: { title: string; client: string; period: string; bullets: string[] }[];
  training: { title: string; detail: string; date: string }[];
}

const clean = (s: string, max: number) => s.replace(/\s+/g, " ").trim().slice(0, max);

/** The CV exactly as previewed and printed: real records that were selected plus the text that was typed. */
export function cvDocument(source: CvSource, choices: CvChoices, today: DateOnly): CvDocument {
  return {
    name: clean(source.person.full_name, 200),
    role: clean(choices.role, CV_LIMITS.role),
    summary: choices.summary.replace(/\r\n?/g, "\n").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, CV_LIMITS.summary),
    experience: source.projects.filter((p) => choices.projects[p.project_id]?.include).map((p) => ({
      title: clean(p.name, 200),
      client: clean(p.client ?? "", 200),
      period: periodLabel(p),
      bullets: (choices.projects[p.project_id]?.bullets ?? []).map((b) => clean(b, CV_LIMITS.bullet)).filter(Boolean).slice(0, CV_LIMITS.bullets),
    })),
    training: source.training.filter((t) => choices.training[t.id]).map((t) => ({
      title: clean(t.title, 200),
      detail: [t.kind === "certification" ? "Certificate" : "Course", clean(t.provider, 200),
        t.expires_on ? `${t.expires_on < today ? "expired" : "valid to"} ${formatDateGB(t.expires_on)}` : ""].filter(Boolean).join(" · "),
      date: monthYear(t.completed_on),
    })),
  };
}

export const cvIsEmpty = (d: CvDocument) => !d.summary && d.experience.length === 0 && d.training.length === 0;

export function cvFileName(name: string, today: DateOnly): string {
  const safe = name.replace(/[^A-Za-z0-9 '-]/g, "").replace(/\s+/g, " ").trim() || "Employee";
  return `CV - ${safe} - ${today}.pdf`;
}
