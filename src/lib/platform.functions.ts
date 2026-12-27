import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { deleteBusinessFlow } from "./platform.server";

const deleteSchema = z.object({ tenantId: z.string().uuid(), confirm: z.string().min(1).max(200) });

/**
 * Permanently deletes one business. The database refuses anyone who is not a platform administrator before anything
 * privileged is created; stored files are removed only after the business itself is gone.
 */
export const deleteBusiness = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof deleteSchema>) => deleteSchema.parse(input))
  .handler(async ({ data, context }) =>
    deleteBusinessFlow(
      {
        remove: async (tenantId, confirm) => {
          const r = await context.supabase.rpc("platform_delete_business", { _tenant: tenantId, _confirm: confirm });
          return { data: r.data, error: r.error ? { message: r.error.message } : null };
        },
        privileged: async () => {
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          return {
            files: async (tenantId) => {
              const r = await supabaseAdmin.rpc("platform_deleted_business_files", { _tenant: tenantId });
              return { data: r.data, error: r.error ? { message: r.error.message } : null };
            },
            removeFiles: async (bucket, names) => {
              const r = await supabaseAdmin.storage.from(bucket).remove(names);
              return { error: r.error ? { message: r.error.message } : null };
            },
          };
        },
      },
      data,
    ),
  );
