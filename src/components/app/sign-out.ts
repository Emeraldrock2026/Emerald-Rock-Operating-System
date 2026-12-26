import type { QueryClient } from "@tanstack/react-query";
import type { useNavigate } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { riverSession } from "@/lib/river-session";
import { integritySession } from "@/lib/integrity-session";

export async function signOut(queryClient: QueryClient, navigate: ReturnType<typeof useNavigate>) {
  await queryClient.cancelQueries();
  queryClient.clear();
  riverSession.reset();
  integritySession.reset();
  await supabase.auth.signOut();
  navigate({ to: "/auth", search: { redirect: undefined }, replace: true });
}
