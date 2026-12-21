import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { friendlyError } from "@/lib/db-errors";
import { parseOverview, parsePerson, type Overview, type PersonPerformance } from "@/lib/domain/performance";

/**
 * Performance & development reads and writes. One read per person returns what the database allows this viewer to see;
 * every save goes through a checked function. Nothing here is logged.
 */
export const performancePersonQuery = (tenantId: string, employeeId: string) => queryOptions({
  queryKey: ["tenant", tenantId, "space", employeeId, "performance"],
  queryFn: async (): Promise<PersonPerformance> => {
    const { data, error } = await supabase.rpc("performance_person", { _tenant: tenantId, _employee: employeeId });
    if (error) throw error;
    const p = parsePerson(data);
    if (!p) throw new Error("NOT_AUTHORISED: these records aren't available to you");
    return p;
  },
});
export const performanceOverviewQuery = (tenantId: string) => queryOptions({
  queryKey: ["tenant", tenantId, "performance", "overview"],
  queryFn: async (): Promise<Overview> => {
    const { data, error } = await supabase.rpc("performance_overview", { _tenant: tenantId });
    if (error) throw error;
    return parseOverview(data);
  },
});

const sent = (r: { error: unknown }) => { if (r.error) throw r.error; };
export interface Who { tenantId: string; employeeId: string }

export const saveMeeting = async (w: Who, a: { id: string; type: string; scheduled_for: string; status: string; held_on: string | null; notes: string; version: number }) =>
  sent(await supabase.rpc("save_meeting", { _tenant: w.tenantId, _employee: w.employeeId, _meeting: a.id, _type: a.type, _scheduled_for: a.scheduled_for, _status: a.status, _held_on: a.held_on, _notes: a.notes, _version: a.version } as never));
export const saveMeetingAction = async (w: Who, a: { meetingId: string; id: string; description: string; owner: string; due_on: string | null; done: boolean; version: number }) =>
  sent(await supabase.rpc("save_meeting_action", { _tenant: w.tenantId, _meeting: a.meetingId, _action: a.id, _description: a.description, _owner: a.owner, _due_on: a.due_on, _done: a.done, _version: a.version } as never));
export const startReview = async (w: Who, year: number, quarter: number) =>
  sent(await supabase.rpc("start_review", { _tenant: w.tenantId, _employee: w.employeeId, _year: year, _quarter: quarter }));
export const saveReviewReflection = async (w: Who, a: { id: string; reflection: string; upward: string; version: number }) =>
  sent(await supabase.rpc("save_review_reflection", { _tenant: w.tenantId, _review: a.id, _reflection: a.reflection, _upward: a.upward, _version: a.version }));
export const saveReviewFeedback = async (w: Who, a: { id: string; feedback: string; goals: string; status: string; version: number }) =>
  sent(await supabase.rpc("save_review_feedback", { _tenant: w.tenantId, _review: a.id, _feedback: a.feedback, _goals: a.goals, _status: a.status, _version: a.version }));
export const saveDevelopmentPlan = async (w: Who, a: { direction: string; next_steps: string; version: number }) =>
  sent(await supabase.rpc("save_development_plan", { _tenant: w.tenantId, _employee: w.employeeId, _direction: a.direction, _next_steps: a.next_steps, _version: a.version }));
export const saveDevelopmentGoal = async (w: Who, a: { id: string; objective: string; success_measure: string; target_on: string | null; support_needed: string; progress_note: string; status: string; training: string | null; version: number }) =>
  sent(await supabase.rpc("save_development_goal", { _tenant: w.tenantId, _employee: w.employeeId, _goal: a.id, _objective: a.objective, _measure: a.success_measure, _target_on: a.target_on, _support: a.support_needed,
    _progress: a.progress_note, _status: a.status, _training: a.training, _version: a.version } as never));

/** A save for one person: a plain message, then this person's records and the overview are read again, whatever happened. */
export function usePerfWrite<A>(w: Who, fn: (arg: A) => Promise<unknown>, done: string, after?: () => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => { toast.success(done); after?.(); },
    onError: (e) => toast.error(friendlyError(e)),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["tenant", w.tenantId, "space", w.employeeId] });
      void qc.invalidateQueries({ queryKey: ["tenant", w.tenantId, "performance"] });
    },
  });
}
