import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/integrations/supabase/types";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { chooseOrganisation, completeAuthorisation, consumeState, disconnect, refresh, setup, startAuthorisation, type SyncResult } from "@/lib/xero.server";
import { XeroError, type XeroSetup } from "@/lib/xero/oauth";

/**
 * Every Xero entry point. Each one first asks the database, as the signed-in person, whether they are an active
 * Owner/Admin of that business with Commercial on (`finance_admin`); only then does it touch tokens. Results carry
 * a short code for a failure, never a token, a secret or Xero's raw reply.
 */
const tenant = z.object({ tenantId: z.string().uuid() });
export type XeroOutcome<T = object> = ({ ok: true } & T) | { ok: false; code: string };

async function guard(supabase: SupabaseClient<Database>, tenantId: string): Promise<void> {
  const allowed = await supabase.rpc("finance_admin", { _tenant: tenantId });
  if (allowed.error || allowed.data !== true) throw new XeroError("NOT_AUTHORISED");
}
const admin = async () => (await import("@/integrations/supabase/client.server")).supabaseAdmin;
async function outcome<T extends object>(run: () => Promise<T>): Promise<XeroOutcome<T>> {
  try { return { ok: true, ...(await run()) }; } catch (e) {
    if (e instanceof XeroError) return { ok: false, code: e.code };
    console.error("[xero] unexpected failure");
    return { ok: false, code: "XERO_FAILED" };
  }
}

/** Which settings are in place. Names and the callback address only; never a value of a secret. */
export const xeroSetupState = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.input<typeof tenant>) => tenant.parse(d))
  .handler(({ data, context }): Promise<XeroOutcome<{ setup: XeroSetup }>> => outcome(async () => {
    await guard(context.supabase, data.tenantId);
    return { setup: setup() };
  }));

export const startXero = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.input<typeof tenant>) => tenant.parse(d))
  .handler(({ data, context }): Promise<XeroOutcome<{ url: string }>> => outcome(async () => {
    await guard(context.supabase, data.tenantId);
    return { url: await startAuthorisation(await admin(), data.tenantId, context.userId) };
  }));

const callback = z.object({ code: z.string().min(1).max(2000), state: z.string().min(20).max(200) });

/** The callback page hands over Xero's code and state. The business comes from the stored state, never from the browser. */
export const completeXero = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.input<typeof callback>) => callback.parse(d))
  .handler(async ({ data, context }): Promise<XeroOutcome<{ tenantId: string }>> => {
    let tenantId = "";
    const done = await outcome(async () => {
      const db = await admin();
      tenantId = await consumeState(db, data.state, context.userId);
      await guard(context.supabase, tenantId);
      await completeAuthorisation(db, tenantId, context.userId, data.code);
      return { tenantId };
    });
    return done;
  });

const choice = z.object({ tenantId: z.string().uuid(), xeroTenantId: z.string().uuid() });

export const chooseXeroOrganisation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.input<typeof choice>) => choice.parse(d))
  .handler(({ data, context }): Promise<XeroOutcome> => outcome(async () => {
    await guard(context.supabase, data.tenantId);
    await chooseOrganisation(await admin(), data.tenantId, data.xeroTenantId);
    return {};
  }));

export const disconnectXero = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.input<typeof tenant>) => tenant.parse(d))
  .handler(({ data, context }): Promise<XeroOutcome<{ confirmedByXero: boolean }>> => outcome(async () => {
    await guard(context.supabase, data.tenantId);
    return disconnect(await admin(), data.tenantId);
  }));

export const refreshXero = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.input<typeof tenant>) => tenant.parse(d))
  .handler(({ data, context }): Promise<XeroOutcome<SyncResult>> => outcome(async () => {
    await guard(context.supabase, data.tenantId);
    return refresh(await admin(), data.tenantId, context.userId);
  }));
