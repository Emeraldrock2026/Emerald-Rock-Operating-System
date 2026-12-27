import { experienceList, levelLabel, postnominals, SKILL_CATEGORY_LABEL, sortSkills, spanLabel, valueLabel, type Career, type ExperienceItem, type LinkedProject } from "./career";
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

/**
 * What the person preparing the CV has chosen and typed for this download. Held only in the open preview. The saved
 * Professional Profile (when the business has it) supplies the starting text and the lists to choose from.
 * `projects` is keyed by project id for linked projects and "x:<entry id>" for typed historic entries.
 */
export interface CvChoices {
  role: string;
  summary: string;
  projects: Record<string, { include: boolean; bullets: string[] }>;
  training: Record<string, boolean>;
  photo: boolean;
  history: Record<string, boolean>;
  memberships: Record<string, boolean>;
  skills: Record<string, boolean>;
}

/** Only the saved profile parts a CV may use. The Development Pathway and private contact details are never passed in. */
export type CvCareer = Pick<Career, "profile" | "history" | "memberships" | "skills" | "experience" | "linked">;

/** Linked projects and typed entries as one list, each project once. Entries whose project the viewer can't see are left out. */
export function cvExperience(source: CvSource, career: CvCareer): ExperienceItem[] {
  const known = new Set(career.linked.map((p) => p.project_id));
  const planned: LinkedProject[] = source.projects.filter((p) => !known.has(p.project_id))
    .map((p) => ({ project_id: p.project_id, reference: p.reference, name: p.name, client: p.client ?? "", sector: "", contract_form: "", first_on: p.first_on, last_on: p.last_on, ongoing: p.ongoing }));
  return experienceList([...career.linked, ...planned], career.experience).filter((x) => !x.unavailable && x.name.trim());
}

/** Starts with the real role, every real record selected, the saved summary if there is one, and nothing else written. */
export function defaultChoices(source: CvSource, career?: CvCareer | null): CvChoices {
  const keys = career ? cvExperience(source, career).map((x) => x.key) : source.projects.map((p) => p.project_id);
  return {
    role: career?.profile?.professional_title.trim() || source.person.job_title,
    summary: career?.profile?.summary ?? "",
    projects: Object.fromEntries(keys.map((k) => [k, { include: true, bullets: [] }])),
    training: Object.fromEntries(source.training.map((t) => [t.id, true])),
    photo: !!career?.profile?.photo_path,
    history: Object.fromEntries((career?.history ?? []).map((h) => [h.id, true])),
    memberships: Object.fromEntries((career?.memberships ?? []).map((m) => [m.id, true])),
    skills: Object.fromEntries((career?.skills ?? []).map((k) => [k.id, true])),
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
  /** Letters after the name from the selected memberships, exactly as saved. */
  postnominals: string;
  role: string;
  /** "12 years' experience", or empty when not recorded. */
  years: string;
  /** True only when a photo is saved and was left switched on for this CV. */
  photo: boolean;
  summary: string;
  skills: { group: string; items: string[] }[];
  experience: { title: string; client: string; period: string; meta: string; bullets: string[] }[];
  employment: { title: string; detail: string; period: string }[];
  memberships: { title: string; detail: string }[];
  training: { title: string; detail: string; date: string }[];
}

const clean = (s: string, max: number) => s.replace(/\s+/g, " ").trim().slice(0, max);
/** Saved responsibilities as points: one per line, list marks removed. */
const points = (text: string) => text.split(/\r?\n/).map((l) => clean(l.replace(/^\s*[-*•–]\s*/, ""), CV_LIMITS.bullet)).filter(Boolean);

/** The CV exactly as previewed and printed: real records that were selected plus the text that was typed. */
export function cvDocument(source: CvSource, choices: CvChoices, today: DateOnly, career?: CvCareer | null): CvDocument {
  const typed = (key: string) => (choices.projects[key]?.bullets ?? []).map((b) => clean(b, CV_LIMITS.bullet)).filter(Boolean);
  const experience = career
    ? cvExperience(source, career).filter((x) => choices.projects[x.key]?.include).map((x) => ({
        title: clean(x.name, 200), client: clean(x.client, 200), period: spanLabel(x.started_on, x.ended_on, x.ongoing),
        meta: [clean(x.role, 200), clean(x.sector, 120), x.contract_type.trim() ? `Contract: ${clean(x.contract_type, 120)}` : "", x.value_gbp !== null ? `Value ${valueLabel(x.value_gbp)}` : ""].filter(Boolean).join(" · "),
        bullets: [...points(x.responsibilities), ...typed(x.key)].slice(0, CV_LIMITS.bullets),
      }))
    : source.projects.filter((p) => choices.projects[p.project_id]?.include).map((p) => ({
        title: clean(p.name, 200), client: clean(p.client ?? "", 200), period: periodLabel(p), meta: "", bullets: typed(p.project_id).slice(0, CV_LIMITS.bullets),
      }));
  const members = (career?.memberships ?? []).filter((m) => choices.memberships[m.id]);
  const picked = sortSkills((career?.skills ?? []).filter((k) => choices.skills[k.id]));
  const years = career?.profile?.years_experience ?? null;
  return {
    name: clean(source.person.full_name, 200),
    postnominals: clean(postnominals(members), 120),
    role: clean(choices.role, CV_LIMITS.role),
    years: years === null ? "" : `${years} ${years === 1 ? "year's" : "years'"} experience`,
    photo: choices.photo && !!career?.profile?.photo_path,
    summary: choices.summary.replace(/\r\n?/g, "\n").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, CV_LIMITS.summary),
    skills: (["software", "professional"] as const).map((cat) => ({ group: SKILL_CATEGORY_LABEL[cat], items: picked.filter((k) => k.category === cat).map((k) => (k.level === null ? clean(k.name, 120) : `${clean(k.name, 120)} (${levelLabel(k.level)})`)) })).filter((g) => g.items.length),
    experience,
    employment: (career?.history ?? []).filter((h) => choices.history[h.id]).map((h) => ({ title: clean(h.employer, 200), detail: clean(h.role, 200), period: spanLabel(h.started_on, h.ended_on) })),
    memberships: members.map((m) => ({ title: clean(m.body, 200), detail: [clean(m.grade, 120), clean(m.postnominals, 40)].filter(Boolean).join(" · ") })),
    training: source.training.filter((t) => choices.training[t.id]).map((t) => ({
      title: clean(t.title, 200),
      detail: [t.kind === "certification" ? "Certificate" : "Course", clean(t.provider, 200),
        t.expires_on ? `${t.expires_on < today ? "expired" : "valid to"} ${formatDateGB(t.expires_on)}` : ""].filter(Boolean).join(" · "),
      date: monthYear(t.completed_on),
    })),
  };
}

export const cvIsEmpty = (d: CvDocument) => !d.summary && d.experience.length === 0 && d.training.length === 0 && d.skills.length === 0 && d.employment.length === 0 && d.memberships.length === 0;

export function cvFileName(name: string, today: DateOnly): string {
  const safe = name.replace(/[^A-Za-z0-9 '-]/g, "").replace(/\s+/g, " ").trim() || "Employee";
  return `CV - ${safe} - ${today}.pdf`;
}
