import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { parseAbsenceCalendar, parseSickness, type AbsenceCalendar, type SicknessData } from "@/lib/domain/absence";

/**
 * Leave & absence reads and writes. The calendar key sits under ["tenant", tenantId, "calendar", …] and sickness under
 * ["tenant", tenantId, "space", employeeId, …], so the saves that already refresh availability and My Space refresh these too.
 * The database decides who and what comes back; nothing here is logged.
 */
export const absenceCalendarQuery = (tenantId: string, from: string, to: string) => queryOptions({
  queryKey: ["tenant", tenantId, "calendar", "absence", from, to],
  queryFn: async (): Promise<AbsenceCalendar> => {
    const { data, error } = await supabase.rpc("absence_calendar", { _tenant: tenantId, _from: from, _to: to });
    if (error) throw error;
    return parseAbsenceCalendar(data);
  },
});

export const sicknessQuery = (tenantId: string, employeeId: string) => queryOptions({
  queryKey: ["tenant", tenantId, "space", employeeId, "sickness"],
  queryFn: async (): Promise<SicknessData> => {
    const { data, error } = await supabase.rpc("sickness_records", { _tenant: tenantId, _employee: employeeId });
    if (error) throw error;
    return parseSickness(data);
  },
});

const sent = (r: { error: unknown }) => { if (r.error) throw r.error; };

export const recordSickness = async (tenantId: string, employeeId: string, from: string, to: string, requestId: string) =>
  sent(await supabase.rpc("record_sickness", { _tenant: tenantId, _employee: employeeId, _from: from, _to: to, _request: requestId }));
export const changeSickness = async (tenantId: string, id: string, from: string, to: string, version: number) =>
  sent(await supabase.rpc("change_sickness", { _tenant: tenantId, _absence: id, _from: from, _to: to, _version: version }));
export const cancelSickness = async (tenantId: string, id: string, version: number) =>
  sent(await supabase.rpc("cancel_sickness", { _tenant: tenantId, _absence: id, _version: version }));
