import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import {
  EMPTY_CAREER, parseExperience, parseHistory, parseLevels, parseLinked, parseMemberships, parseProfile, parseSkills, parseSkillsMatrix,
  type Career, type PathwayLevel, type SkillsMatrixData,
} from "@/lib/domain/career";
import { StaleRecordError } from "@/lib/db-errors";
import { toGreyJpeg } from "@/lib/grey-photo";

/**
 * Professional profile, skills, project experience and Development Pathway reads and saves. Row rules decide everything:
 * the person themselves or an Owner/Admin. `available` is false while the database has no place for these yet, so the
 * rest of My Space is unaffected. Nothing here is logged.
 */
export const PHOTO_BUCKET = "employee-photos";
export type CareerTable = "employee_employment_history" | "employee_memberships" | "employee_skills" | "employee_project_experience";
interface Problem { code?: string; message: string }
interface Reply { data: unknown; error: Problem | null }
/* The generated database types do not know these tables until the database update is applied. */
interface Loose { from(table: string): any; rpc(fn: string, args: Record<string, unknown>): PromiseLike<Reply> } // eslint-disable-line @typescript-eslint/no-explicit-any
const db = supabase as unknown as Loose;

/** The database's way of saying the table, column or function does not exist yet. */
export const notSwitchedOn = (e: Problem | null | undefined): boolean =>
  !!e && (["42P01", "42703", "42883", "PGRST202", "PGRST204", "PGRST205"].includes(e.code ?? "") || /does not exist|could not find the (table|function)|schema cache/i.test(e.message));
export class CareerUnavailable extends Error { constructor() { super("This isn't switched on yet. Nothing was saved."); } }
const fail = (e: Problem): never => { throw notSwitchedOn(e) ? new CareerUnavailable() : Object.assign(new Error(e.message), { code: e.code }); };
const ok = (r: Reply): unknown => (r.error ? fail(r.error) : r.data);

export interface CareerState extends Career { available: boolean }
const key = (tenantId: string, employeeId: string, what: string) => ["tenant", tenantId, "space", employeeId, what] as const;

export const careerQuery = (tenantId: string, employeeId: string) => queryOptions({
  queryKey: key(tenantId, employeeId, "career"),
  queryFn: async (): Promise<CareerState> => {
    const mine = (table: string, cols: string) => db.from(table).select(cols).eq("tenant_id", tenantId).eq("employee_id", employeeId);
    const replies: Reply[] = await Promise.all([
      mine("employee_career_profiles", "professional_title, summary, years_experience, photo_path, version").maybeSingle(),
      mine("employee_employment_history", "id, employer, role, started_on, ended_on, version").order("started_on", { ascending: false, nullsFirst: false }).order("id").limit(200),
      mine("employee_memberships", "id, body, grade, postnominals, renewal_on, version").order("body").order("id").limit(200),
      mine("employee_skills", "id, category, name, level, rated_by, version").order("name").order("id").limit(500),
      mine("employee_project_experience", "id, project_id, name, client, value_gbp, sector, contract_type, role, started_on, ended_on, responsibilities, version").order("id").limit(500),
      db.rpc("employee_profile_projects", { _tenant: tenantId, _employee: employeeId }),
      db.from("pathway_levels").select("id, name, role_summary, responsibilities, position, version").eq("tenant_id", tenantId).order("position").order("id").limit(200),
      mine("employee_pathway_levels", "level_id").maybeSingle(),
    ]);
    if (replies.some((r) => notSwitchedOn(r.error))) return { ...EMPTY_CAREER, available: false };
    const [profile, history, memberships, skills, experience, linked, levels, level] = replies.map(ok);
    const levelId = (level as { level_id?: unknown } | null)?.level_id;
    return { available: true, profile: parseProfile(profile), history: parseHistory(history), memberships: parseMemberships(memberships), skills: parseSkills(skills),
      experience: parseExperience(experience), linked: parseLinked(linked), levels: parseLevels(levels), levelId: typeof levelId === "string" ? levelId : null };
  },
  retry: false,
});

type Who = { tenantId: string; employeeId: string };
const changed = (r: Reply) => { const d = ok(r); if (!Array.isArray(d) || !d.length) throw new StaleRecordError(); };

export async function saveCareerProfile(w: Who, version: number | null, row: { professional_title: string; summary: string; years_experience: number | null }): Promise<void> {
  if (version === null) ok(await db.from("employee_career_profiles").insert({ ...row, tenant_id: w.tenantId, employee_id: w.employeeId }).select("employee_id"));
  else changed(await db.from("employee_career_profiles").update(row).eq("tenant_id", w.tenantId).eq("employee_id", w.employeeId).eq("version", version).select("employee_id"));
}
export async function saveCareerItem(w: Who, table: CareerTable, row: Record<string, unknown>, existing?: { id: string; version: number }): Promise<void> {
  if (existing) changed(await db.from(table).update(row).eq("tenant_id", w.tenantId).eq("employee_id", w.employeeId).eq("id", existing.id).eq("version", existing.version).select("id"));
  else ok(await db.from(table).insert({ ...row, tenant_id: w.tenantId, employee_id: w.employeeId }).select("id"));
}
export async function removeCareerItem(w: Who, table: CareerTable, id: string): Promise<void> {
  changed(await db.from(table).delete().eq("tenant_id", w.tenantId).eq("employee_id", w.employeeId).eq("id", id).select("id"));
}

// ---- Private photo: greyscale before it is stored; fetched with the signed-in session, never by a link ----
export const photoQuery = (tenantId: string, employeeId: string, path: string | null) => queryOptions({
  queryKey: key(tenantId, employeeId, `photo:${path ?? ""}`),
  queryFn: async (): Promise<Blob | null> => {
    if (!path) return null;
    const { data } = await supabase.storage.from(PHOTO_BUCKET).download(path);
    return data ?? null;
  },
  staleTime: 5 * 60_000,
  retry: false,
});
export async function savePhoto(w: Who, profile: { version: number; photo_path: string | null } | null, file: Blob): Promise<void> {
  const grey = await toGreyJpeg(file);
  const path = `${w.tenantId}/${w.employeeId}/${crypto.randomUUID()}.jpg`;
  const up = await supabase.storage.from(PHOTO_BUCKET).upload(path, grey, { contentType: "image/jpeg", upsert: false });
  if (up.error) throw /bucket not found/i.test(up.error.message) ? new CareerUnavailable() : new Error("The photo couldn't be stored. Nothing was changed.");
  try {
    if (profile) changed(await db.from("employee_career_profiles").update({ photo_path: path }).eq("tenant_id", w.tenantId).eq("employee_id", w.employeeId).eq("version", profile.version).select("employee_id"));
    else ok(await db.from("employee_career_profiles").insert({ photo_path: path, tenant_id: w.tenantId, employee_id: w.employeeId }).select("employee_id"));
  } catch (e) {
    await supabase.storage.from(PHOTO_BUCKET).remove([path]);
    throw e;
  }
  if (profile?.photo_path) await supabase.storage.from(PHOTO_BUCKET).remove([profile.photo_path]);
}
export async function removePhoto(w: Who, profile: { version: number; photo_path: string | null }): Promise<void> {
  changed(await db.from("employee_career_profiles").update({ photo_path: null }).eq("tenant_id", w.tenantId).eq("employee_id", w.employeeId).eq("version", profile.version).select("employee_id"));
  if (profile.photo_path) await supabase.storage.from(PHOTO_BUCKET).remove([profile.photo_path]);
}

// ---- Development Pathway administration (Owner/Admins; the database refuses everyone else) ----
export interface PathwayAdmin { available: boolean; levels: PathwayLevel[]; assigned: Record<string, { level_id: string; version: number }> }
export const pathwayAdminQuery = (tenantId: string) => queryOptions({
  queryKey: ["tenant", tenantId, "pathway-admin"],
  queryFn: async (): Promise<PathwayAdmin> => {
    const [levels, assigned]: Reply[] = await Promise.all([
      db.from("pathway_levels").select("id, name, role_summary, responsibilities, position, version").eq("tenant_id", tenantId).order("position").order("id").limit(200),
      db.from("employee_pathway_levels").select("employee_id, level_id, version").eq("tenant_id", tenantId).order("employee_id").limit(2000),
    ]);
    if (notSwitchedOn(levels?.error) || notSwitchedOn(assigned?.error)) return { available: false, levels: [], assigned: {} };
    const rows = (ok(assigned!) as { employee_id: string; level_id: string; version: number }[] | null) ?? [];
    return { available: true, levels: parseLevels(ok(levels!)), assigned: Object.fromEntries(rows.map((r) => [r.employee_id, { level_id: r.level_id, version: r.version }])) };
  },
  retry: false,
});
export async function saveLevel(tenantId: string, row: { name: string; role_summary: string; responsibilities: string }, existing: { id: string; version: number } | null, position: number): Promise<void> {
  if (existing) changed(await db.from("pathway_levels").update(row).eq("tenant_id", tenantId).eq("id", existing.id).eq("version", existing.version).select("id"));
  else ok(await db.from("pathway_levels").insert({ ...row, position, tenant_id: tenantId }).select("id"));
}
export async function reorderLevels(tenantId: string, moves: { id: string; position: number; version: number }[]): Promise<void> {
  for (const m of moves) changed(await db.from("pathway_levels").update({ position: m.position }).eq("tenant_id", tenantId).eq("id", m.id).eq("version", m.version).select("id"));
}
export async function removeLevel(tenantId: string, id: string): Promise<void> {
  const r: Reply = await db.from("pathway_levels").delete().eq("tenant_id", tenantId).eq("id", id).select("id");
  if (r.error && (r.error.code === "23503" || /foreign key/i.test(r.error.message))) throw new Error("That level is assigned to someone. Move them to another level first.");
  changed(r);
}
/** Sets, changes or clears (null) one person's current level. Nothing else about the person changes. */
export async function assignLevel(tenantId: string, employeeId: string, levelId: string | null, existing: { version: number } | undefined): Promise<void> {
  const q = () => db.from("employee_pathway_levels");
  if (levelId === null) { if (existing) changed(await q().delete().eq("tenant_id", tenantId).eq("employee_id", employeeId).select("employee_id")); return; }
  if (existing) changed(await q().update({ level_id: levelId }).eq("tenant_id", tenantId).eq("employee_id", employeeId).eq("version", existing.version).select("employee_id"));
  else ok(await q().insert({ tenant_id: tenantId, employee_id: employeeId, level_id: levelId }).select("employee_id"));
}

// ---- Saved ratings for the Training & Competence matrix ----
export const skillsMatrixQuery = (tenantId: string) => queryOptions({
  queryKey: ["tenant", tenantId, "space", "skills-matrix"],
  queryFn: async (): Promise<SkillsMatrixData> => {
    const r = await db.rpc("skills_matrix", { _tenant: tenantId });
    if (notSwitchedOn(r.error)) return { ...parseSkillsMatrix(null), available: false };
    return parseSkillsMatrix(ok(r));
  },
  staleTime: 0,
  refetchOnMount: "always",
  retry: false,
});
