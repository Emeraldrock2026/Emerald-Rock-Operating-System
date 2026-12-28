import { isDateOnly, type DateOnly } from "./dates";
import { codeLabel, SECTORS } from "./project-numbering";

/**
 * Professional profile, skills, project experience and the Development Pathway. The database is the source of truth
 * (the person themselves or an Owner/Admin; levels are defined and assigned by Owner/Admins only). These rules only
 * arrange what was saved: nothing is invented, no level or rating is assumed, and a linked project's own details are
 * never changed from here.
 */
export const SKILL_LEVELS = [
  { level: 1, label: "Awareness" }, { level: 2, label: "Foundation" }, { level: 3, label: "Competent" }, { level: 4, label: "Advanced" }, { level: 5, label: "Expert / Mentor" },
] as const;
export const SOFTWARE_SUGGESTIONS = ["Asta Powerproject", "Microsoft Project", "Primavera P6", "TILOS", "Excel", "Power BI", "Bluebeam Revu"] as const;
export const CONTRACT_TYPES = [
  "NEC4 ECC Option A", "NEC4 ECC Option B", "NEC4 ECC Option C", "NEC4 ECC Option D", "NEC4 ECC Option E", "NEC4 ECC Option F", "NEC4 PSC", "NEC3 ECC",
  "JCT Design and Build", "JCT Standard Building Contract", "JCT Intermediate Building Contract", "JCT Minor Works", "FIDIC Red Book", "FIDIC Yellow Book", "Bespoke",
] as const;
export const CAREER_LIMITS = { title: 120, summary: 1500, name: 200, skill: 120, grade: 120, postnominals: 40, responsibilities: 3000, level: 120, role: 2000, duties: 5000 } as const;

export type SkillCategory = "software" | "professional";
export const SKILL_CATEGORY_LABEL: Record<SkillCategory, string> = { software: "Software", professional: "Professional" };

export interface CareerProfile { professional_title: string; summary: string; years_experience: number | null; photo_path: string | null; version: number }
export interface EmploymentEntry { id: string; employer: string; role: string; started_on: DateOnly | null; ended_on: DateOnly | null; version: number }
export interface Membership { id: string; body: string; grade: string; postnominals: string; renewal_on: DateOnly | null; version: number }
export interface Skill { id: string; category: SkillCategory; name: string; level: number | null; rated_by: "self" | "admin"; version: number }
export interface ExperienceRow {
  id: string; project_id: string | null; name: string; client: string; value_gbp: number | null; sector: string; contract_type: string; role: string;
  started_on: DateOnly | null; ended_on: DateOnly | null; responsibilities: string; version: number;
}
export interface LinkedProject { project_id: string; reference: string; name: string; client: string; sector: string; contract_form: string; first_on: DateOnly | null; last_on: DateOnly | null; ongoing: boolean }
export interface PathwayLevel { id: string; name: string; role_summary: string; responsibilities: string; position: number; version: number }
export interface Career {
  profile: CareerProfile | null; history: EmploymentEntry[]; memberships: Membership[]; skills: Skill[]; experience: ExperienceRow[];
  linked: LinkedProject[]; levels: PathwayLevel[]; levelId: string | null;
}
export const EMPTY_CAREER: Career = { profile: null, history: [], memberships: [], skills: [], experience: [], linked: [], levels: [], levelId: null };

// ---- Reading what the database returned: only the fields named here are ever kept ----
type Raw = Record<string, unknown>;
const obj = (v: unknown): Raw | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Raw) : null);
const rows = (v: unknown): Raw[] => (Array.isArray(v) ? v.flatMap((x) => { const o = obj(x); return o ? [o] : []; }) : []);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const date = (v: unknown): DateOnly | null => (typeof v === "string" && isDateOnly(v) ? v : null);
const int = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? Math.trunc(v) : 0);
const num = (v: unknown): number | null => { const n = typeof v === "string" && v.trim() ? Number(v) : v; return typeof n === "number" && Number.isFinite(n) ? n : null; };

export function parseProfile(v: unknown): CareerProfile | null {
  const o = obj(v);
  if (!o) return null;
  const years = num(o["years_experience"]);
  return { professional_title: str(o["professional_title"]), summary: str(o["summary"]), years_experience: years === null ? null : Math.trunc(years), photo_path: str(o["photo_path"]) || null, version: int(o["version"]) };
}
export const parseHistory = (v: unknown): EmploymentEntry[] => rows(v).filter((o) => str(o["id"]) && str(o["employer"]).trim())
  .map((o) => ({ id: str(o["id"]), employer: str(o["employer"]), role: str(o["role"]), started_on: date(o["started_on"]), ended_on: date(o["ended_on"]), version: int(o["version"]) }));
export const parseMemberships = (v: unknown): Membership[] => rows(v).filter((o) => str(o["id"]) && str(o["body"]).trim())
  .map((o) => ({ id: str(o["id"]), body: str(o["body"]), grade: str(o["grade"]), postnominals: str(o["postnominals"]), renewal_on: date(o["renewal_on"]), version: int(o["version"]) }));
const level = (v: unknown): number | null => { const n = num(v); return n !== null && Number.isInteger(n) && n >= 1 && n <= 5 ? n : null; };
export const parseSkills = (v: unknown): Skill[] => rows(v).filter((o) => str(o["id"]) && str(o["name"]).trim() && (o["category"] === "software" || o["category"] === "professional"))
  .map((o) => ({ id: str(o["id"]), category: o["category"] as SkillCategory, name: str(o["name"]).trim(), level: level(o["level"]), rated_by: o["rated_by"] === "admin" ? "admin" : "self", version: int(o["version"]) }));
export const parseExperience = (v: unknown): ExperienceRow[] => rows(v).filter((o) => str(o["id"]))
  .map((o) => ({ id: str(o["id"]), project_id: str(o["project_id"]) || null, name: str(o["name"]), client: str(o["client"]), value_gbp: num(o["value_gbp"]), sector: str(o["sector"]),
    contract_type: str(o["contract_type"]), role: str(o["role"]), started_on: date(o["started_on"]), ended_on: date(o["ended_on"]), responsibilities: str(o["responsibilities"]), version: int(o["version"]) }));
/** Linked projects: project details the person may already see. Money and contacts are never read. */
export const parseLinked = (v: unknown): LinkedProject[] => rows(v).filter((o) => str(o["project_id"]) && str(o["name"]))
  .map((o) => ({ project_id: str(o["project_id"]), reference: str(o["reference"]), name: str(o["name"]), client: str(o["client"]), sector: codeLabel(SECTORS, str(o["sector_code"])) ?? "",
    contract_form: str(o["contract_form"]), first_on: date(o["first_on"]), last_on: date(o["last_on"]), ongoing: o["ongoing"] === true }));
export const parseLevels = (v: unknown): PathwayLevel[] => sortLevels(rows(v).filter((o) => str(o["id"]) && str(o["name"]).trim())
  .map((o) => ({ id: str(o["id"]), name: str(o["name"]).trim(), role_summary: str(o["role_summary"]), responsibilities: str(o["responsibilities"]), position: int(o["position"]), version: int(o["version"]) })));

// ---- Skills ----
export const levelName = (l: number | null): string => SKILL_LEVELS.find((x) => x.level === l)?.label ?? "";
/** "3 Competent", or "Not rated" when no level was chosen. Never a default level. */
export const levelLabel = (l: number | null): string => (levelName(l) ? `${l} ${levelName(l)}` : "Not rated");
export const skillKey = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();
/** Why a skill can't be added, or null. Names are compared ignoring capitals and spacing so one skill is listed once. */
export function skillProblem(name: string, existing: readonly Pick<Skill, "id" | "name">[], editingId?: string): string | null {
  const k = skillKey(name);
  if (!k) return "Give the skill a name.";
  if (name.trim().length > CAREER_LIMITS.skill) return `Keep the name to ${CAREER_LIMITS.skill} characters.`;
  if (existing.some((s) => s.id !== editingId && skillKey(s.name) === k)) return "That skill is already listed. Change its rating instead.";
  return null;
}
const byName = (a: string, b: string) => a.localeCompare(b, "en-GB", { sensitivity: "base" });
export const sortSkills = (skills: readonly Skill[]): Skill[] => [...skills].sort((a, b) => a.category.localeCompare(b.category) * -1 || byName(a.name, b.name) || a.id.localeCompare(b.id));

// ---- Project experience ----
export interface ExperienceItem {
  /** project id for a linked project, "x:<row id>" for a typed entry. */
  key: string; linked: boolean; row: ExperienceRow | null; projectId: string | null;
  name: string; reference: string; client: string; value_gbp: number | null; sector: string; contract_type: string; role: string;
  started_on: DateOnly | null; ended_on: DateOnly | null; ongoing: boolean; responsibilities: string;
  /** A saved contribution whose project is no longer listed for the viewer: its project details are not shown. */
  unavailable: boolean;
}
/**
 * One list from the person's linked projects and their saved entries. A linked project appears once, with its own name
 * and client and the person's additions on top; what the person left empty falls back to the project's details.
 */
export function experienceList(linked: readonly LinkedProject[], saved: readonly ExperienceRow[]): ExperienceItem[] {
  const mine = new Map(saved.filter((r) => r.project_id).map((r) => [r.project_id!, r]));
  const seen = new Set<string>();
  const out: ExperienceItem[] = [];
  for (const p of linked) {
    if (seen.has(p.project_id)) continue;
    seen.add(p.project_id);
    const r = mine.get(p.project_id) ?? null;
    out.push({ key: p.project_id, linked: true, row: r, projectId: p.project_id, name: p.name, reference: p.reference, client: p.client, value_gbp: r?.value_gbp ?? null,
      sector: r?.sector.trim() || p.sector, contract_type: r?.contract_type.trim() || p.contract_form, role: r?.role ?? "",
      started_on: r?.started_on ?? p.first_on, ended_on: r?.ended_on ?? (p.ongoing ? null : p.last_on), ongoing: r?.ended_on ? false : p.ongoing, responsibilities: r?.responsibilities ?? "", unavailable: false });
  }
  for (const r of saved) {
    if (r.project_id && seen.has(r.project_id)) continue;
    if (r.project_id) seen.add(r.project_id);
    out.push({ key: r.project_id ?? `x:${r.id}`, linked: !!r.project_id, row: r, projectId: r.project_id, name: r.project_id ? "" : r.name.trim(), reference: "", client: r.project_id ? "" : r.client,
      value_gbp: r.value_gbp, sector: r.sector, contract_type: r.contract_type, role: r.role, started_on: r.started_on, ended_on: r.ended_on, ongoing: false, responsibilities: r.responsibilities, unavailable: !!r.project_id });
  }
  const end = (x: ExperienceItem) => (x.ongoing ? "9999-12-31" : x.ended_on ?? x.started_on ?? "");
  return out.sort((a, b) => end(b).localeCompare(end(a)) || (b.started_on ?? "").localeCompare(a.started_on ?? "") || byName(a.name, b.name) || a.key.localeCompare(b.key));
}
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthYear = (d: DateOnly) => `${MONTHS[Number(d.slice(5, 7)) - 1] ?? ""} ${d.slice(0, 4)}`;
/** "Mar 2019 - Jun 2021", "Mar 2019 - Present", or empty when no dates were given. Nothing is guessed. */
export function spanLabel(from: DateOnly | null, to: DateOnly | null, ongoing = false): string {
  if (!from && !to) return ongoing ? "Present" : "";
  const a = from ? monthYear(from) : "", b = ongoing ? "Present" : to ? monthYear(to) : "";
  return a && b ? (a === b ? a : `${a} - ${b}`) : a ? (to === null && !ongoing ? `From ${a}` : a) : `To ${b}`;
}
/** "£25,000,000" or "£1,250,000.50". */
export const valueLabel = (n: number | null): string => (n === null ? "" : `£${n.toLocaleString("en-GB", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`);
/** Postnominals as typed, each once, in the order the memberships are listed. */
export function postnominals(memberships: readonly Pick<Membership, "postnominals">[]): string {
  const seen = new Set<string>();
  return memberships.map((m) => m.postnominals.trim()).filter((p) => p && !seen.has(p.toLowerCase()) && (seen.add(p.toLowerCase()), true)).join(" ");
}

// ---- Completion: a light prompt, not a score ----
export interface CompletionPart { key: "profile" | "history" | "memberships" | "skills" | "experience"; label: string; done: boolean }
export function completion(c: Career): { parts: CompletionPart[]; done: number; total: number } {
  const p = c.profile;
  const parts: CompletionPart[] = [
    { key: "profile", label: "Professional Profile", done: !!p && !!(p.summary.trim() || p.professional_title.trim() || p.years_experience !== null) },
    { key: "history", label: "Employment History", done: c.history.length > 0 },
    { key: "memberships", label: "Professional Memberships", done: c.memberships.length > 0 },
    { key: "skills", label: "Skills & Competencies", done: c.skills.length > 0 },
    { key: "experience", label: "Project Experience", done: c.experience.length > 0 },
  ];
  return { parts, done: parts.filter((x) => x.done).length, total: parts.length };
}

// ---- Development Pathway ----
export const sortLevels = (levels: readonly PathwayLevel[]): PathwayLevel[] => [...levels].sort((a, b) => a.position - b.position || byName(a.name, b.name) || a.id.localeCompare(b.id));
export type PathwayState = "none_defined" | "unassigned" | "assigned" | "unknown_level";
/** The person's current level and the one after it in the business's own order. No level is assumed and nobody is moved. */
export function pathwayView(levels: readonly PathwayLevel[], levelId: string | null): { state: PathwayState; current: PathwayLevel | null; next: PathwayLevel | null; step: number; of: number } {
  const order = sortLevels(levels);
  if (!order.length) return { state: "none_defined", current: null, next: null, step: 0, of: 0 };
  if (!levelId) return { state: "unassigned", current: null, next: null, step: 0, of: order.length };
  const i = order.findIndex((l) => l.id === levelId);
  if (i < 0) return { state: "unknown_level", current: null, next: null, step: 0, of: order.length };
  return { state: "assigned", current: order[i]!, next: order[i + 1] ?? null, step: i + 1, of: order.length };
}
/** New positions (1, 2, 3…) after moving one level up or down; null when it is already at that end. */
export function moveLevel(levels: readonly PathwayLevel[], id: string, by: -1 | 1): { id: string; position: number; version: number }[] | null {
  const order = sortLevels(levels);
  const i = order.findIndex((l) => l.id === id), j = i + by;
  if (i < 0 || j < 0 || j >= order.length) return null;
  [order[i], order[j]] = [order[j]!, order[i]!];
  return order.map((l, n) => ({ id: l.id, position: n + 1, version: l.version })).filter((x, n) => order[n]!.position !== x.position);
}

// ---- Skills in the Training & Competence matrix ----
export interface SkillsMatrixData { available: boolean; scope: "all" | "reports" | "none"; canEdit: boolean; me: string | null; people: { id: string; full_name: string; job_title: string }[];
  skills: { employee_id: string; category: SkillCategory; name: string; level: number | null; rated_by: "self" | "admin" }[] }
export function parseSkillsMatrix(raw: unknown): SkillsMatrixData {
  const o = obj(raw);
  const people = rows(o?.["people"]).filter((p) => str(p["id"])).map((p) => ({ id: str(p["id"]), full_name: str(p["full_name"]) || "Person", job_title: str(p["job_title"]) }));
  const known = new Set(people.map((p) => p.id));
  const skills = rows(o?.["skills"]).filter((s) => known.has(str(s["employee_id"])) && str(s["name"]).trim() && (s["category"] === "software" || s["category"] === "professional"))
    .map((s) => ({ employee_id: str(s["employee_id"]), category: s["category"] as SkillCategory, name: str(s["name"]).trim(), level: level(s["level"]), rated_by: s["rated_by"] === "admin" ? "admin" as const : "self" as const }));
  const scope = o?.["scope"] === "all" || o?.["scope"] === "reports" ? o["scope"] : "none";
  return { available: true, scope: people.length || scope === "all" ? scope : "none", canEdit: o?.["can_edit"] === true, me: str(o?.["me"]) || null, people, skills };
}
/** "none" = the person has not listed this skill; "unrated" = listed without a level. Neither is ever shown as a level. */
export interface SkillCell { state: "rated" | "unrated" | "none"; level: number | null; self: boolean }
export interface SkillColumn { key: string; name: string; category: SkillCategory }
export interface SkillsGrid { columns: SkillColumn[]; rows: { person: { id: string; full_name: string; job_title: string }; cells: Record<string, SkillCell> }[] }
const NO_SKILL: SkillCell = { state: "none", level: null, self: false };
export function buildSkillsGrid(data: Pick<SkillsMatrixData, "people" | "skills">): SkillsGrid {
  const cols = new Map<string, SkillColumn>();
  const cells = new Map<string, SkillCell>();
  for (const s of data.skills) {
    const key = `${s.category}|${skillKey(s.name)}`;
    const seen = cols.get(key);
    if (!seen || s.name < seen.name) cols.set(key, { key, name: s.name, category: s.category });
    cells.set(`${s.employee_id}|${key}`, { state: s.level === null ? "unrated" : "rated", level: s.level, self: s.rated_by === "self" });
  }
  const columns = [...cols.values()].sort((a, b) => (a.category === b.category ? 0 : a.category === "software" ? -1 : 1) || byName(a.name, b.name) || a.key.localeCompare(b.key));
  const people = [...data.people].sort((a, b) => byName(a.full_name, b.full_name) || a.id.localeCompare(b.id));
  return { columns, rows: people.map((person) => ({ person, cells: Object.fromEntries(columns.map((c) => [c.key, cells.get(`${person.id}|${c.key}`) ?? NO_SKILL])) })) };
}
export const skillCellAt = (row: SkillsGrid["rows"][number], key: string): SkillCell => row.cells[key] ?? NO_SKILL;
export const skillCellText = (c: SkillCell): string => (c.state === "none" ? "Not listed" : c.state === "unrated" ? "Not rated" : `${levelLabel(c.level)}${c.self ? " · Self-rated" : " · Rated by Owner/Admin"}`);

/** ERC's eight career levels, offered to Owner/Admins as an optional starting point. Nothing is added unless they choose it. */
export const ERC_PATHWAY_TEMPLATE = ["Graduate Planning Consultant", "Assistant Planning Consultant", "Planning Consultant", "Senior Planning Consultant", "Principal Consultant", "Associate Director", "Director", "Partner"] as const;
/** The template names this business does not already have, in template order (names compare without case or outer spaces). */
export function missingTemplateLevels(levels: readonly Pick<PathwayLevel, "name">[]): string[] {
  const have = new Set(levels.map((l) => l.name.trim().toLowerCase()));
  return ERC_PATHWAY_TEMPLATE.filter((n) => !have.has(n.toLowerCase()));
}
