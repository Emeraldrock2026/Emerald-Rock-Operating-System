import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { readAllPages } from "@/lib/read-all-pages";
import { CV_TYPES, parseRecruitment, type Recruitment } from "@/lib/domain/recruitment";
import { parseOffboarding, parseTasks, type Offboarding, type Priority, type Task } from "@/lib/domain/tasks";

/**
 * Recruitment, the personal to-do list and the offboarding checklist. The database decides everything: recruitment and
 * offboarding answer only an Owner/Admin through their functions; a task is readable only by the person who owns it.
 * Nothing here is logged, searched or sent anywhere.
 */
export const RECRUITMENT_BUCKET = "recruitment-files";
interface Problem { code?: string; message: string }
interface Reply { data: unknown; error: Problem | null }
interface Loose { rpc(fn: string, args: Record<string, unknown>): PromiseLike<Reply> }
const db = supabase as unknown as Loose;
const call = async (fn: string, args: Record<string, unknown>): Promise<unknown> => { const r = await db.rpc(fn, args); if (r.error) throw r.error; return r.data; };

export const recruitmentKey = (tenantId: string) => ["tenant", tenantId, "recruitment"] as const;
export const recruitmentQuery = (tenantId: string) => queryOptions({
  queryKey: recruitmentKey(tenantId),
  queryFn: async (): Promise<Recruitment> => parseRecruitment(await call("recruitment_overview", { _tenant: tenantId })),
  retry: false,
});

export type VacancyInput = { title: string; reference: string; owner_employee_id: string; opens_on: string; closes_on: string; status: string; salary_min: string; salary_max: string; notes: string };
export const saveVacancy = (tenantId: string, id: string | null, version: number | null, data: VacancyInput) => call("recruitment_vacancy_save", { _tenant: tenantId, _id: id, _data: data, _version: version });
export const archiveVacancy = (tenantId: string, id: string, version: number, archive: boolean) => call("recruitment_vacancy_archive", { _tenant: tenantId, _id: id, _archive: archive, _version: version });

export type ApplicationInput = { full_name: string; email: string; phone: string; source: string; applied_on: string; notes: string; interview_on: string; interview_feedback: string; next_action: string; next_action_due: string; owner_employee_id: string; retention_review_on: string };
export const saveApplication = (tenantId: string, a: { id: string; version: number } | { vacancy: string; candidate: string | null }, data: ApplicationInput) =>
  call("recruitment_application_save", "id" in a ? { _tenant: tenantId, _id: a.id, _vacancy: null, _candidate: null, _data: data, _version: a.version }
    : { _tenant: tenantId, _id: null, _vacancy: a.vacancy, _candidate: a.candidate, _data: data, _version: null });
export const moveApplication = (tenantId: string, id: string, version: number, stage: string, reason: string) => call("recruitment_move", { _tenant: tenantId, _id: id, _stage: stage, _reason: reason, _version: version });
export const archiveApplication = (tenantId: string, id: string, version: number, archive: boolean) => call("recruitment_archive", { _tenant: tenantId, _id: id, _archive: archive, _version: version });
export const handOver = (tenantId: string, id: string, version: number, start: string, probation: boolean, weeks: number[]) =>
  call("recruitment_handover", { _tenant: tenantId, _id: id, _start: start, _probation: probation, _weeks: probation ? weeks : null, _version: version }) as Promise<{ employee_id?: string }>;

/** Uploads into the application's own private folder, registers it, then removes the file it replaced. */
export async function attachCv(tenantId: string, a: { id: string; version: number }, file: File, ext: string): Promise<void> {
  const path = `${tenantId}/${a.id}/${crypto.randomUUID()}.${ext}`;
  const up = await supabase.storage.from(RECRUITMENT_BUCKET).upload(path, file, { contentType: CV_TYPES[ext] ?? "application/pdf", upsert: false });
  if (up.error) throw up.error;
  let previous: unknown;
  try { previous = ((await call("recruitment_set_cv", { _tenant: tenantId, _id: a.id, _path: path, _name: file.name.slice(0, 200), _version: a.version })) as { previous?: unknown } | null)?.previous; }
  catch (e) { await supabase.storage.from(RECRUITMENT_BUCKET).remove([path]); throw e; }
  if (typeof previous === "string" && previous) await supabase.storage.from(RECRUITMENT_BUCKET).remove([previous]);
}
export async function removeCv(tenantId: string, a: { id: string; version: number; cv_path: string | null }): Promise<void> {
  await call("recruitment_set_cv", { _tenant: tenantId, _id: a.id, _path: null, _name: null, _version: a.version });
  if (a.cv_path) { const r = await supabase.storage.from(RECRUITMENT_BUCKET).remove([a.cv_path]); if (r.error) throw r.error; }
}
/** The file itself, read with the person's own access; no shareable link is made. */
export async function openCv(path: string): Promise<Blob> {
  const { data, error } = await supabase.storage.from(RECRUITMENT_BUCKET).download(path);
  if (error || !data) throw error ?? new Error("The CV could not be opened.");
  return data;
}

// ---- Personal to-do list
export const tasksKey = (tenantId: string, userId: string) => ["tenant", tenantId, "my-tasks", userId] as const;
export interface TaskList { tasks: Task[]; projects: Record<string, { reference: string; name: string }> }
export const tasksQuery = (tenantId: string, userId: string) => queryOptions({
  queryKey: tasksKey(tenantId, userId),
  queryFn: async (): Promise<TaskList> => {
    const rows = await readAllPages((from, to) => supabase.from("personal_tasks").select("id, title, notes, due_on, priority, project_id, done_at, created_at").eq("tenant_id", tenantId).eq("user_id", userId).order("created_at").order("id").range(from, to));
    const tasks = parseTasks(rows);
    const ids = [...new Set(tasks.flatMap((t) => (t.project_id ? [t.project_id] : [])))];
    const projects: TaskList["projects"] = {};
    if (ids.length) {
      // Only projects the person may open today come back; a link to any other shows as no longer available, with no name.
      const p = await supabase.from("projects").select("id, reference, name").eq("tenant_id", tenantId).in("id", ids);
      if (p.error) throw p.error;
      for (const row of p.data ?? []) projects[row.id] = { reference: row.reference, name: row.name };
    }
    return { tasks, projects };
  },
});
export type TaskInput = { title: string; notes: string; due_on: string | null; priority: Priority; project_id: string | null };
export async function addTask(tenantId: string, t: TaskInput): Promise<void> {
  const { error } = await supabase.from("personal_tasks").insert({ tenant_id: tenantId, ...t, title: t.title.trim() });
  if (error) throw error;
}
export async function updateTask(id: string, patch: Partial<TaskInput> & { done_at?: string | null }): Promise<void> {
  const { data, error } = await supabase.from("personal_tasks").update(patch).eq("id", id).select("id");
  if (error) throw error;
  if (!data?.length) throw new Error("TASK_GONE: that task is no longer there");
}
export async function removeTask(id: string): Promise<void> {
  const { error } = await supabase.from("personal_tasks").delete().eq("id", id);
  if (error) throw error;
}

// ---- Offboarding checklist (Owner/Admin only)
export const offboardingKey = (tenantId: string, employeeId: string) => ["tenant", tenantId, "offboarding", employeeId] as const;
export const offboardingQuery = (tenantId: string, employeeId: string) => queryOptions({
  queryKey: offboardingKey(tenantId, employeeId),
  queryFn: async (): Promise<Offboarding | null> => parseOffboarding(await call("offboarding_get", { _tenant: tenantId, _employee: employeeId })),
  retry: false,
});
export const startOffboarding = (tenantId: string, employeeId: string, leaving: string) => call("offboarding_start", { _tenant: tenantId, _employee: employeeId, _leaving: leaving });
export const tickOffboarding = (tenantId: string, o: { id: string; version: number }, key: string, done: boolean, note: string) => call("offboarding_item", { _tenant: tenantId, _id: o.id, _key: key, _done: done, _note: note, _version: o.version });
export const closeOffboarding = (tenantId: string, o: { id: string; version: number }, status: "completed" | "cancelled") => call("offboarding_close", { _tenant: tenantId, _id: o.id, _status: status, _version: o.version });

/** Projects the person may open today, for linking a task. Row rules decide the list. */
export const taskProjectsQuery = (tenantId: string) => queryOptions({
  queryKey: ["tenant", tenantId, "my-task-projects"] as const,
  queryFn: async (): Promise<{ id: string; reference: string; name: string }[]> => {
    return readAllPages((from, to) => supabase.from("projects").select("id, reference, name").eq("tenant_id", tenantId).order("reference", { ascending: false }).order("id").range(from, to));
  },
});
