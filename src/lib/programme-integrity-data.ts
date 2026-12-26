import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
/** Same restricted client as the project pages, but only the exact project and its display fields: no portfolio, people or commercial reads. */
export const integrityProjectQuery = (tenantId: string, projectId: string) => queryOptions({
  queryKey: ["tenant", tenantId, "project", projectId, "integrity-context"],
  queryFn: async () => {
    const { data, error } = await supabase.from("projects").select("id, reference, name").eq("tenant_id", tenantId).eq("id", projectId).maybeSingle();
    if (error) throw error;
    return data;
  },
});
/** Both business and project IDs are named, and the existing RLS checks project membership. */
export const integrityProjectModuleQuery = (tenantId: string, projectId: string) => queryOptions({
  queryKey: ["tenant", tenantId, "project", projectId, "integrity-module"],
  queryFn: async () => {
    const { data, error } = await supabase.from("project_modules").select("module_id, enabled").eq("tenant_id", tenantId).eq("project_id", projectId).eq("module_id", "programmes").maybeSingle();
    if (error) throw error;
    return data?.enabled === true;
  },
});
