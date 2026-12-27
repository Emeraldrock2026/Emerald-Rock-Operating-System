import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const input = z.object({ tenantId: z.string().uuid() });
const week = input.extend({ monday: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) });
const finish = input.extend({ code: z.string().min(1).max(4096), proof: z.string().min(1).max(2048) });

export const outlookStatus = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth]).inputValidator((v: z.input<typeof input>) => input.parse(v))
  .handler(async ({ data, context }) => {
    const { connectionStatus } = await import("./outlook-context.server");
    const s = await connectionStatus(context.supabase, context.userId, data.tenantId);
    return { configured: s.state === "ready", connected: s.connected, state: s.state };
  });
export const startOutlook = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((v: z.input<typeof input>) => input.parse(v))
  .handler(async ({ data, context }) => {
    const { startConnection } = await import("./outlook-context.server");
    return startConnection(context.supabase, context.userId, data.tenantId);
  });
export const completeOutlook = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((v: z.input<typeof finish>) => finish.parse(v))
  .handler(async ({ data, context }) => {
    const { completeConnection } = await import("./outlook-context.server");
    return completeConnection(context.supabase, context.userId, data);
  });
export const fetchOutlook = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth]).inputValidator((v: z.input<typeof week>) => week.parse(v))
  .handler(async ({ data, context }) => {
    const { readConnection } = await import("./outlook-context.server");
    return readConnection(context.supabase, context.userId, data);
  });
export const disconnectOutlook = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((v: z.input<typeof input>) => input.parse(v))
  .handler(async ({ data, context }) => {
    const { removeConnection } = await import("./outlook-context.server");
    return removeConnection(context.supabase, context.userId, data.tenantId);
  });
