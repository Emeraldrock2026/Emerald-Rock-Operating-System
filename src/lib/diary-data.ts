import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { readAllPages } from "@/lib/read-all-pages";
import { parseFlagInbox, parseMyFlags, type InboxFlag, type MyFlag } from "@/lib/domain/flags";
import type { ExpiryRow } from "@/lib/domain/training-expiry";
import { parseMatrix, type MatrixData } from "@/lib/domain/training-matrix";
import { isPlaceCode, type PlaceCode, type Whereabouts } from "@/lib/domain/whereabouts";

/**
 * Diary reads and writes beyond the private notes: whereabouts, flags to a line manager and team training expiry.
 * Keys start ["tenant", tenantId, …] so switching business drops them. The database decides what comes back:
 * whereabouts for the person and plan managers, flags only through its checked functions, training for the person
 * and Owner/Admins. Nothing here is logged.
 */
const must = <T,>(r: { data: T; error: unknown }): T => { if (r.error) throw r.error; return r.data; };

/** Whereabouts in a date range: the caller's own, or the whole team's for people who manage the plan. */
export const whereaboutsQuery = (tenantId: string, from: string, to: string) => queryOptions({
  queryKey: ["tenant", tenantId, "whereabouts", from, to],
  queryFn: async (): Promise<Whereabouts[]> => {
    const rows = await readAllPages((a, b) => supabase.from("diary_whereabouts").select("employee_id, day, place, detail")
      .eq("tenant_id", tenantId).gte("day", from).lte("day", to).order("day").order("employee_id").range(a, b));
    return rows.flatMap((r) => (isPlaceCode(r.place) ? [{ employee_id: r.employee_id, day: r.day, place: r.place, detail: r.detail }] : []));
  },
});

/** Sets or changes the caller's own choice for a day. One row per person per day, so a retry never duplicates. */
export async function setWhereabouts(tenantId: string, employeeId: string, day: string, place: PlaceCode, detail: string) {
  const { error } = await supabase.from("diary_whereabouts").upsert({ tenant_id: tenantId, employee_id: employeeId, day, place, detail }, { onConflict: "tenant_id,employee_id,day" });
  if (error) throw error;
}
export async function clearWhereabouts(tenantId: string, employeeId: string, day: string) {
  const { error } = await supabase.from("diary_whereabouts").delete().eq("tenant_id", tenantId).eq("employee_id", employeeId).eq("day", day);
  if (error) throw error;
}

const flagsKey = (tenantId: string) => ["tenant", tenantId, "flags"] as const;
export const myFlagsQuery = (tenantId: string) => queryOptions({
  queryKey: [...flagsKey(tenantId), "mine"],
  queryFn: async (): Promise<MyFlag[]> => parseMyFlags(must(await supabase.rpc("my_manager_flags", { _tenant: tenantId }))),
});
/** Flags addressed to the caller as someone's current line manager; empty for everyone else. */
export const flagInboxQuery = (tenantId: string) => queryOptions({
  queryKey: [...flagsKey(tenantId), "inbox"],
  queryFn: async (): Promise<InboxFlag[]> => parseFlagInbox(must(await supabase.rpc("manager_flag_inbox", { _tenant: tenantId }))),
});
export const flagsQueryKey = flagsKey;

export async function raiseFlag(tenantId: string, date: string, message: string, requestId: string) {
  must(await supabase.rpc("raise_manager_flag", { _tenant: tenantId, _date: date, _message: message, _request_id: requestId }));
}
export async function resolveFlag(tenantId: string, id: string, note: string, version: number) {
  must(await supabase.rpc("resolve_manager_flag", { _tenant: tenantId, _flag: id, _note: note, _expected_version: version }));
}

/** Every live training record the caller may read: all of the business for an Owner/Admin, their own otherwise. */
export const teamTrainingQuery = (tenantId: string) => queryOptions({
  queryKey: ["tenant", tenantId, "space", "team-training"],
  queryFn: async (): Promise<ExpiryRow[]> => readAllPages((a, b) => supabase.from("training_records").select("id, employee_id, kind, title, status, expires_on")
    .eq("tenant_id", tenantId).neq("status", "cancelled").order("employee_id").order("id").range(a, b)),
});

/**
 * Training & Competence matrix. The database decides the scope before anything is returned: every active person for an
 * Owner/Admin, current direct reports for a line manager, nobody otherwise; never notes, providers or goals.
 * Always re-read on opening, so a record updated on the person's training screen shows on return.
 */
export const trainingMatrixQuery = (tenantId: string) => queryOptions({
  queryKey: ["tenant", tenantId, "space", "training-matrix"],
  queryFn: async (): Promise<MatrixData> => parseMatrix(must(await supabase.rpc("training_matrix", { _tenant: tenantId }))),
  staleTime: 0,
  refetchOnMount: "always",
});
