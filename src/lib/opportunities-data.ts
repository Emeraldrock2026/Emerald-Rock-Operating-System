import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { readAllPages } from "@/lib/read-all-pages";
import { readWorkload, type WorkloadData } from "@/lib/domain/workload-forecast";
import { isStage, type ActivityKind, type ActivityPayload, type AppointmentPayload, type ClientActivity, type Opportunity, type OpportunityPayload, type Stage } from "@/lib/domain/opportunities";

/**
 * Business development reads and actions. The database refuses every one unless the signed-in person is an active
 * Owner/Admin, or a Resource Manager granted commercial access, with Clients & Projects and Commercial switched on.
 * Rows are read-only to the app: every change goes through a checked database action. Nothing here is sent anywhere.
 */
export const bdKey = (tenantId: string) => ["tenant", tenantId, "bd"] as const;
const PRIVATE = { staleTime: 0, gcTime: 0 } as const;
const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

const OPP_COLS = "id, client_id, contact_id, owner_employee_id, title, scope, stage, submission_deadline, decision_date, delivery_start, delivery_end, fee, estimated_hours, win_probability, next_action, next_action_date, close_reason, closed_on, project_id, final_fee, final_budget_hours, version, created_at, reference";

export const opportunitiesQuery = (tenantId: string) =>
  queryOptions({
    queryKey: [...bdKey(tenantId), "opportunities"],
    ...PRIVATE,
    queryFn: async (): Promise<Opportunity[]> => {
      const rows = await readAllPages((a, b) => supabase.from("opportunities").select(OPP_COLS).eq("tenant_id", tenantId).order("created_at", { ascending: false }).order("id").range(a, b));
      return rows.map((r) => ({ ...r, stage: isStage(r.stage) ? r.stage : "enquiry", fee: num(r.fee), estimated_hours: num(r.estimated_hours), win_probability: num(r.win_probability),
        final_fee: num(r.final_fee), final_budget_hours: num(r.final_budget_hours) }));
    },
  });

export interface OpportunityEvent { id: string; action: "created" | "stage" | "won" | "number" | "proposal"; from_stage: Stage | null; to_stage: Stage; reason: string; changed_by: string | null; changed_at: string }

/** The kept stage history of one opportunity, oldest first. */
export const opportunityEventsQuery = (tenantId: string, opportunityId: string) =>
  queryOptions({
    queryKey: [...bdKey(tenantId), "events", opportunityId],
    ...PRIVATE,
    queryFn: async (): Promise<OpportunityEvent[]> => {
      const rows = await readAllPages((a, b) => supabase.from("opportunity_events").select("id, action, from_stage, to_stage, reason, changed_by, changed_at")
        .eq("tenant_id", tenantId).eq("opportunity_id", opportunityId).order("changed_at").order("id").range(a, b));
      return rows.map((r) => ({ id: r.id, action: r.action === "won" || r.action === "stage" || r.action === "number" || r.action === "proposal" ? r.action : "created", from_stage: isStage(r.from_stage) ? r.from_stage : null,
        to_stage: isStage(r.to_stage) ? r.to_stage : "enquiry", reason: r.reason, changed_by: r.changed_by, changed_at: r.changed_at }));
    },
  });

const ACT_COLS = "id, client_id, opportunity_id, contact_id, kind, occurred_on, summary, follow_up_on, follow_up_action, follow_up_owner_id, follow_up_done_at, created_by, version";
type ActRow = Omit<ClientActivity, "kind"> & { kind: string };
const activity = (r: ActRow): ClientActivity => ({ ...r, kind: (r.kind === "meeting" || r.kind === "note" ? r.kind : "call") satisfies ActivityKind });

/** One client's dated activity history, newest first. */
export const clientActivitiesQuery = (tenantId: string, clientId: string) =>
  queryOptions({
    queryKey: [...bdKey(tenantId), "activities", clientId],
    ...PRIVATE,
    queryFn: async (): Promise<ClientActivity[]> => (await readAllPages((a, b) => supabase.from("client_activities").select(ACT_COLS).eq("tenant_id", tenantId).eq("client_id", clientId)
      .order("occurred_on", { ascending: false }).order("id").range(a, b))).map(activity),
  });

/** Every follow-up not yet completed, across clients, oldest first. */
export const openFollowUpsQuery = (tenantId: string) =>
  queryOptions({
    queryKey: [...bdKey(tenantId), "follow-ups"],
    ...PRIVATE,
    queryFn: async (): Promise<ClientActivity[]> => (await readAllPages((a, b) => supabase.from("client_activities").select(ACT_COLS).eq("tenant_id", tenantId)
      .not("follow_up_on", "is", null).is("follow_up_done_at", null).order("follow_up_on").order("id").range(a, b))).map(activity),
  });

export async function saveOpportunity(tenantId: string, value: OpportunityPayload, requestId: string, existing: { id: string; version: number } | null): Promise<string> {
  const { data, error } = await supabase.rpc("save_opportunity", { _tenant: tenantId, _data: value, _request_id: requestId, ...(existing ? { _opportunity: existing.id, _expected_version: existing.version } : {}) });
  if (error) throw error;
  return data;
}

/** Logs a new enquiry and reserves its official reference in one checked step. A retry with the same request id returns the same enquiry. */
export async function receiveEnquiry(tenantId: string, value: OpportunityPayload, requestId: string, codes?: { sector: string; service: string } | { numberId: string }): Promise<string> {
  const { data, error } = await supabase.rpc("receive_enquiry", { _tenant: tenantId, _data: value, _request_id: requestId,
    ...(codes && "numberId" in codes ? { _number: codes.numberId } : codes ? { _sector: codes.sector, _service: codes.service } : {}) });
  if (error) throw error;
  const id = (data as { id?: unknown } | null)?.id;
  if (typeof id !== "string") throw new Error("The enquiry was not confirmed as saved. Refresh before trying again.");
  return id;
}

export async function setOpportunityStage(tenantId: string, opportunityId: string, stage: Stage, reason: string, version: number): Promise<void> {
  const { error } = await supabase.rpc("set_opportunity_stage", { _tenant: tenantId, _opportunity: opportunityId, _stage: stage, _reason: reason, _expected_version: version });
  if (error) throw error;
}

/** Marks the opportunity Won and creates its one linked draft project in a single database step; the same request id never makes a second project. */
export async function confirmAppointment(tenantId: string, opportunityId: string, version: number, requestId: string, v: AppointmentPayload, codes?: { sector: string; service: string }): Promise<string> {
  const { data, error } = await supabase.rpc("confirm_opportunity_appointment", { _tenant: tenantId, _opportunity: opportunityId, _expected_version: version, _request_id: requestId,
    _project_name: v.project_name, _start_date: v.start_date, _finish_date: v.finish_date, _final_fee: v.final_fee, _budget_hours: v.budget_hours, _confirmed: true, ...(codes ? { _sector: codes.sector, _service: codes.service } : {}) });
  if (error) throw error;
  return data;
}

export async function logActivity(tenantId: string, clientId: string, v: ActivityPayload, requestId: string): Promise<void> {
  const { error } = await supabase.rpc("log_client_activity", { _tenant: tenantId, _client: clientId, _kind: v.kind, _occurred_on: v.occurred_on, _summary: v.summary, _request_id: requestId,
    ...(v.opportunity_id ? { _opportunity: v.opportunity_id } : {}), ...(v.contact_id ? { _contact: v.contact_id } : {}),
    ...(v.follow_up_on ? { _follow_up_on: v.follow_up_on, _follow_up_action: v.follow_up_action, ...(v.follow_up_owner_id ? { _follow_up_owner: v.follow_up_owner_id } : {}) } : {}) });
  if (error) throw error;
}

export async function completeFollowUp(tenantId: string, activityId: string, version: number): Promise<void> {
  const { error } = await supabase.rpc("complete_client_follow_up", { _tenant: tenantId, _activity: activityId, _expected_version: version });
  if (error) throw error;
}

/** Six months of working capacity and booked hours as totals, plus secured work not yet booked. Read-only; refused without commercial access. */
export const workloadForecastQuery = (tenantId: string) =>
  queryOptions({
    queryKey: [...bdKey(tenantId), "workload-forecast"],
    ...PRIVATE,
    queryFn: async (): Promise<WorkloadData> => {
      const { data, error } = await supabase.rpc("workload_forecast", { _tenant: tenantId });
      if (error) throw error;
      const read = readWorkload(data);
      if (!read) throw new Error("The workload forecast couldn't be read.");
      return read;
    },
  });
