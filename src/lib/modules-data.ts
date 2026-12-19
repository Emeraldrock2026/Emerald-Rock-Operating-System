import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

/** The module catalogue, read only by Settings → Modules. */
export const modulesCatalogueQuery = queryOptions({
  queryKey: ["modules-catalogue"],
  staleTime: 60 * 60 * 1000,
  queryFn: async () => {
    const { data, error } = await supabase.from("modules").select("id, name, description, depends_on").order("sort_order");
    if (error) throw error;
    return data ?? [];
  },
});
