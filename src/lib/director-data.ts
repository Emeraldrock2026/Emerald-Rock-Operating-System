import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { readAllPages } from "@/lib/read-all-pages";

/**
 * The one read the director dashboard adds: project key dates not yet achieved and due on or before a date. Everything else on the
 * dashboard reuses the queries of the screens it links to. Row-level rules decide which projects' dates come back.
 */
export interface KeyDateDue { id: string; project_id: string; label: string; due_on: string }
export const keyDatesDueQuery = (tenantId: string, to: string) =>
  queryOptions({
    queryKey: ["tenant", tenantId, "director", "key-dates", to],
    queryFn: async (): Promise<KeyDateDue[]> =>
      readAllPages((a, b) => supabase.from("project_key_dates").select("id, project_id, label, due_on").eq("tenant_id", tenantId).is("achieved_on", null).lte("due_on", to).order("due_on").order("id").range(a, b)),
  });
