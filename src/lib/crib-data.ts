import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { parseCribOverrides } from "@/lib/domain/crib-cards";

/** Guidance cards are read and changed only through their database functions, which decide who may edit and which linked documents a person may see. */
const db = supabase as unknown as { rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }> };
export const cribKeyFor = (tenant: string) => ["tenant", tenant, "crib"] as const;
export const cribCardsQuery = (tenant: string) => queryOptions({
  queryKey: cribKeyFor(tenant), staleTime: 60_000, retry: false,
  queryFn: async () => { const r = await db.rpc("crib_cards", { _tenant: tenant }); if (r.error) throw r.error; return parseCribOverrides(r.data); },
});
export async function saveCribCard(tenant: string, key: string, content: { title: string; how: string[]; rules: string[]; documents: string[] }, version: number): Promise<void> {
  const r = await db.rpc("crib_card_save", { _tenant: tenant, _key: key, _content: content, _version: version }); if (r.error) throw r.error;
}
export async function resetCribCard(tenant: string, key: string): Promise<void> {
  const r = await db.rpc("crib_card_reset", { _tenant: tenant, _key: key }); if (r.error) throw r.error;
}
