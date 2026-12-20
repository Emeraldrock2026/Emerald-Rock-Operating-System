import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { readAllPages } from "@/lib/read-all-pages";

/** Projects that can be chosen for fee management: every project in the business that is not archived. */
export const projectsListQuery = (tenantId: string) =>
  queryOptions({
    queryKey: ["tenant", tenantId, "fees", "projects"], staleTime: 0, gcTime: 0,
    queryFn: async (): Promise<{ id: string; reference: string; name: string }[]> =>
      readAllPages((a, b) => supabase.from("projects").select("id, reference, name").eq("tenant_id", tenantId).neq("status", "archived").order("reference").order("id").range(a, b)),
  });
