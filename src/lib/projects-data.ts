import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { readAllPages } from "@/lib/read-all-pages";

export const clientsQuery = (tenantId: string) =>
  queryOptions({
    queryKey: ["tenant", tenantId, "clients"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("clients")
        .select("id, name, contact_name, contact_email, active, version")
        .eq("tenant_id", tenantId)
        .order("name");
      if (error) throw error;
      return data ?? [];
    },
  });

export const projectsQuery = (tenantId: string) =>
  queryOptions({
    queryKey: ["tenant", tenantId, "projects"],
    queryFn: async () => {
      const [res, names, former] = await Promise.all([
        supabase
          .from("projects")
          .select("id, reference, name, client_id, project_manager_id, status, start_date, planned_finish_date, scope, version, number_id, sector_code, service_code")
          .eq("tenant_id", tenantId)
          .order("reference", { ascending: false }),
        supabase.rpc("my_project_client_names", { _tenant: tenantId }),
        supabase.from("project_reference_aliases").select("project_id, alias").eq("tenant_id", tenantId).order("alias"),
      ]);
      if (res.error) throw res.error;
      if (names.error) throw names.error;
      if (former.error) throw former.error;
      // Former references stay searchable after a project takes its reference under the numbering standard.
      const aliases = new Map<string, string[]>();
      for (const a of former.data ?? []) aliases.set(a.project_id, [...(aliases.get(a.project_id) ?? []), a.alias]);
      const clientName = new Map((names.data ?? []).map((r) => [r.project_id, r.client_name]));
      return (res.data ?? []).map((p) => ({ ...p, client_name: clientName.get(p.id) ?? null, aliases: aliases.get(p.id) ?? [] }));
    },
  });

export type ProjectRow = Awaited<ReturnType<NonNullable<ReturnType<typeof projectsQuery>["queryFn"]>>>[number];

/** Key dates not yet achieved, for every project the person may see (the database decides which). Feeds the register's next step. */
export const openKeyDatesQuery = (tenantId: string) =>
  queryOptions({
    queryKey: ["tenant", tenantId, "projects", "open-key-dates"],
    staleTime: 0,
    queryFn: async () => readAllPages((a, b) => supabase.from("project_key_dates").select("id, project_id, label, due_on").eq("tenant_id", tenantId).is("achieved_on", null)
      .order("due_on").order("id").range(a, b)),
  });
