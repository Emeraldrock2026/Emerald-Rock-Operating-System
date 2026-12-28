import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { readAllPages } from "./read-all-pages";
import { planKey } from "./plan-data";
export interface PlanOption { id: string; name: string; reference: string; client: string; start: string | null }
/** Only the projects this person may see, and proposals only when the database permits the pipeline. */
export const planOptionsQuery = (tenantId: string, proposals: boolean) => queryOptions({
  queryKey: [...planKey(tenantId), "options", proposals], staleTime: 0,
  queryFn: async (): Promise<{ projects: PlanOption[]; proposals: PlanOption[] }> => {
    const [projects, names, opportunities, clients] = await Promise.all([
      readAllPages((a,b) => supabase.from("projects").select("id,name,reference,start_date").eq("tenant_id",tenantId).order("name").order("id").range(a,b)),
      supabase.rpc("my_project_client_names",{ _tenant: tenantId }),
      proposals ? readAllPages((a,b) => supabase.from("opportunities").select("id,title,reference,client_id,delivery_start").eq("tenant_id",tenantId).order("title").order("id").range(a,b)) : Promise.resolve([]),
      proposals ? readAllPages((a,b) => supabase.from("clients").select("id,name").eq("tenant_id",tenantId).order("id").range(a,b)) : Promise.resolve([]),
    ]);
    if (names.error) throw names.error;
    const cn = new Map((names.data??[]).map(r=>[r.project_id,r.client_name])), cc = new Map(clients.map(r=>[r.id,r.name]));
    return { projects: projects.map(p=>({id:p.id,name:p.name,reference:p.reference,client:cn.get(p.id)??"",start:p.start_date})), proposals: opportunities.map(o=>({id:o.id,name:o.title,reference:o.reference??"",client:cc.get(o.client_id)??"",start:o.delivery_start})) };
  },
});
