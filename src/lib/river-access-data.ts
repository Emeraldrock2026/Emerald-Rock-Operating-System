import { queryOptions, useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { parseRiverGate, RIVER_CLOSED, type RiverGate } from "./domain/river/controls";
/** Database capability only; unavailable old schema, malformed data or any error denies access. This never grants anything. */
export const riverGateQuery = (tenantId: string, userId: string) => queryOptions({
 queryKey: ["tenant", tenantId, "river", "gate", userId], staleTime: 0, retry: false,
 refetchInterval: 5000, refetchOnWindowFocus: true,
 queryFn: async (): Promise<RiverGate> => {
   const { data, error } = await supabase.rpc("river_access" as never, { _tenant: tenantId } as never);
   return error ? RIVER_CLOSED : parseRiverGate(data);
 },
});
export const useRiverGate = (tenantId: string, userId: string) => useQuery(riverGateQuery(tenantId,userId));
