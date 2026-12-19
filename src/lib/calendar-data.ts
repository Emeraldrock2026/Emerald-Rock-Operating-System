import { queryOptions, useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { availability, type Availability, type Closure } from "@/lib/domain/calendar";

/**
 * Working calendar reads. Keys start ["tenant", tenantId, "calendar", …] so switching business drops them.
 * Closure days are visible to everyone in the business; availability returns only (person, day) pairs and the
 * database limits it to the caller's own days unless they manage the plan.
 */
const must = <T,>(r: { data: T; error: unknown }): T => { if (r.error) throw r.error; return r.data; };

export const closuresQuery = (tenantId: string) => queryOptions({
  queryKey: ["tenant", tenantId, "calendar", "closures"],
  queryFn: async (): Promise<Closure[]> => (must(await supabase.from("calendar_closures").select("id, kind, name, starts_on, ends_on")
    .eq("tenant_id", tenantId).order("starts_on").order("id").limit(1000)) ?? []) as Closure[],
});

export const calendarSettingsQuery = (tenantId: string) => queryOptions({
  queryKey: ["tenant", tenantId, "calendar", "settings"],
  queryFn: async () => must(await supabase.from("tenant_calendar_settings").select("holiday_region, holidays_refreshed_at, holidays_from, holidays_to").eq("tenant_id", tenantId).maybeSingle()),
});

export const blocksQuery = (tenantId: string, from: string, to: string) => queryOptions({
  queryKey: ["tenant", tenantId, "calendar", "blocks", from, to],
  queryFn: async () => must(await supabase.rpc("availability_blocks", { _tenant: tenantId, _from: from, _to: to })) ?? [],
});

export const leaveConflictsQuery = (tenantId: string) => queryOptions({
  queryKey: ["tenant", tenantId, "calendar", "leave-conflicts"],
  queryFn: async () => (must(await supabase.rpc("leave_calendar_conflicts", { _tenant: tenantId })) ?? []).map((r) => ({ ...r, hours: Number(r.hours) })),
});

export const bookingClashesQuery = (tenantId: string) => queryOptions({
  queryKey: ["tenant", tenantId, "calendar", "booking-clashes"],
  queryFn: async () => (must(await supabase.rpc("calendar_booking_clashes", { _tenant: tenantId })) ?? []).map((r) => ({ ...r, hours: Number(r.hours), bookings: Number(r.bookings) })),
});

/** Closure days and unavailable days for a date range. `av` is undefined until both have loaded; nothing is assumed meanwhile. */
export function useAvailability(tenantId: string, from: string, to: string, enabled = true): { av: Availability | undefined; error: unknown; refetch: () => void } {
  const closures = useQuery({ ...closuresQuery(tenantId), enabled });
  const blocks = useQuery({ ...blocksQuery(tenantId, from, to), enabled });
  return {
    av: closures.data && blocks.data ? availability(closures.data, blocks.data, from, to) : undefined,
    error: closures.error ?? blocks.error,
    refetch: () => { void closures.refetch(); void blocks.refetch(); },
  };
}
