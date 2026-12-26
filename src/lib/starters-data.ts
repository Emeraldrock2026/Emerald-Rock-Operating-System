import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { parseStarters, type StartersData } from "@/lib/domain/starters";

/**
 * Employee onboarding and probation. Every read and write goes through a checked database function; the tables
 * themselves are closed to the app. The database decides the scope before anything is returned: every plan for an
 * Owner/Admin, current direct reports for a line manager, and a person's own starter tasks and review dates.
 * Nothing here is logged.
 */
const must = <T,>(r: { data: T; error: unknown }): T => { if (r.error) throw r.error; return r.data; };
export const startersKey = (tenantId: string) => ["tenant", tenantId, "starters"] as const;

export const startersQuery = (tenantId: string) => queryOptions({
  queryKey: startersKey(tenantId),
  queryFn: async (): Promise<StartersData> => parseStarters(must(await supabase.rpc("employee_onboarding", { _tenant: tenantId }))),
  staleTime: 0,
  refetchOnMount: "always",
});

export interface StartInput { start: string; probation: boolean; weeks: number[]; requestId: string }
const existing = (j: unknown) => !!j && typeof j === "object" && (j as Record<string, unknown>)["existing"] === true;

/** Starts a plan for someone already in People. One plan per person: a retry returns the plan that exists. */
export async function startOnboarding(tenantId: string, employeeId: string, v: StartInput): Promise<{ existing: boolean }> {
  return { existing: existing(must(await supabase.rpc("start_employee_onboarding", { _tenant: tenantId, _employee: employeeId, _start: v.start, _probation: v.probation, _weeks: v.weeks, _request: v.requestId }))) };
}
/** Adds the person and their plan together, so a retry of the same request can't add the person twice. */
export async function addEmployeeWithOnboarding(tenantId: string, p: { full_name: string; job_title: string; email: string | null }, v: StartInput): Promise<{ existing: boolean; employeeId: string | null }> {
  const j = must(await supabase.rpc("add_employee_with_onboarding", { _tenant: tenantId, _full_name: p.full_name, _job_title: p.job_title, _email: p.email, _start: v.start, _probation: v.probation, _weeks: v.weeks, _request: v.requestId } as never));
  const id = j && typeof j === "object" ? (j as Record<string, unknown>)["employee_id"] : null;
  return { existing: existing(j), employeeId: typeof id === "string" ? id : null };
}
export async function setTaskDone(tenantId: string, taskId: string, done: boolean, version: number) {
  must(await supabase.rpc("set_onboarding_task_done", { _tenant: tenantId, _task: taskId, _done: done, _version: version }));
}
export interface TaskInput { stage: string; category: string; title: string; owner: string; due: string }
export async function saveTask(tenantId: string, planId: string, task: { id: string; version: number } | null, v: TaskInput) {
  must(await supabase.rpc("save_onboarding_task", { _tenant: tenantId, _plan: planId, _task: task?.id ?? null, _stage: v.stage, _category: v.category, _title: v.title, _owner: v.owner, _due: v.due, _version: task?.version ?? null } as never));
}
export async function removeTask(tenantId: string, taskId: string, version: number) {
  must(await supabase.rpc("remove_onboarding_task", { _tenant: tenantId, _task: taskId, _version: version }));
}
export async function setProbation(tenantId: string, planId: string, probation: boolean, version: number) {
  must(await supabase.rpc("set_onboarding_probation", { _tenant: tenantId, _plan: planId, _probation: probation, _version: version }));
}
export async function saveReview(tenantId: string, planId: string, review: { id: string; version: number } | null, v: { label: string; due: string }) {
  must(await supabase.rpc("save_probation_review", { _tenant: tenantId, _plan: planId, _review: review?.id ?? null, _label: v.label, _due: v.due, _version: review?.version ?? null } as never));
}
export async function removeReview(tenantId: string, reviewId: string, version: number) {
  must(await supabase.rpc("remove_probation_review", { _tenant: tenantId, _review: reviewId, _version: version }));
}
export async function setReviewHeld(tenantId: string, reviewId: string, heldOn: string | null, version: number) {
  must(await supabase.rpc("set_probation_review_held", { _tenant: tenantId, _review: reviewId, _held_on: heldOn, _version: version } as never));
}
export async function recordDecision(tenantId: string, planId: string, v: { outcome: string; decidedOn: string; next: string | null; version: number; requestId: string }) {
  must(await supabase.rpc("record_probation_decision", { _tenant: tenantId, _plan: planId, _outcome: v.outcome, _decided_on: v.decidedOn, _next_review_on: v.next, _version: v.version, _request: v.requestId } as never));
}
