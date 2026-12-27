import { createServerFn } from "@tanstack/react-start";
import { getRequest, setResponseHeader } from "@tanstack/react-start/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/integrations/supabase/types";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { XeroOutcome } from "@/lib/xero.functions";
import { pilotComplete, pilotConsumeState, pilotDisconnect, pilotRead, pilotStart, pilotStoreState } from "@/lib/xero-pilot.server";
import { XeroError } from "@/lib/xero/oauth";
import { pilotAllowlist, pilotEnvReadiness, pilotHost, pilotOriginOk, pilotRefusal, type PilotHost, type PilotReadiness, type PilotView } from "@/lib/xero/pilot";
import { XERO_POLICY, xeroAssentProblem, xeroPolicySha256 } from "@/lib/xero/policy";

/**
 * Entry points for the restricted Xero pilot. Order of checks for connect, the callback and reading:
 *  1. the address: only the preview host registered as the Xero callback (the published site is refused first, and told nothing);
 *  2. the switches and the allowlist: XERO_PILOT_RELEASE on, XERO_RELEASE off, three ids saved;
 *  3. the person and the business are exactly the allowlisted ids;
 *  4. the database, as the signed-in person: an active Owner/Admin of that business with Commercial on (`finance_admin`);
 *  5. the database again: this person has accepted the current, published privacy notice and terms.
 * Only then is the service client created. Disconnect needs only check 4, so the sign-in can always be removed.
 * Results carry a short code for a failure; nothing the caller sent and nothing Xero returned is logged.
 */
const tenant = z.object({ tenantId: z.string().uuid() });
type Caller = SupabaseClient<Database>;
const env = () => process.env as Record<string, string | undefined>;

function where(): { host: PilotHost; originOk: boolean } {
  try {
    const req = getRequest();
    const redirect = env()["XERO_REDIRECT_URI"];
    return { host: pilotHost(req.url, redirect), originOk: pilotOriginOk(req.headers.get("origin"), redirect) };
  } catch { return { host: "not-preview", originOk: false }; }
}
function requirePilotGate(userId: string, tenantId: string | null): void {
  const refusal = pilotRefusal({ env: env(), ...where(), userId, tenantId });
  if (refusal) throw new XeroError(refusal);
}
async function guard(supabase: Caller, tenantId: string): Promise<void> {
  const allowed = await supabase.rpc("finance_admin", { _tenant: tenantId });
  if (allowed.error || allowed.data !== true) throw new XeroError("NOT_AUTHORISED");
}
type Gate = { policyVersion: string | null; contentSha256: string | null; assented: boolean };
async function readGate(supabase: Caller, tenantId: string): Promise<Gate | null> {
  const r = await (supabase as unknown as { rpc(f: string, a: Record<string, string>): PromiseLike<{ data: unknown; error: { message: string } | null }> }).rpc("xero_gate", { _tenant: tenantId });
  const d = r.data as Record<string, unknown> | null;
  if (r.error || !d || typeof d !== "object") return null;
  return { policyVersion: typeof d["policyVersion"] === "string" ? d["policyVersion"] : null, contentSha256: typeof d["contentSha256"] === "string" ? d["contentSha256"] : null, assented: d["assented"] === true };
}
async function requireAssent(supabase: Caller, tenantId: string): Promise<void> {
  const problem = xeroAssentProblem(XERO_POLICY, await xeroPolicySha256(), await readGate(supabase, tenantId));
  if (problem) throw new XeroError(problem);
}
const admin = async () => (await import("@/integrations/supabase/client.server")).supabaseAdmin;
const privateReply = () => { try { setResponseHeader("Cache-Control", "no-store"); } catch { /* headers already sent */ } };
async function outcome<T extends object>(run: () => Promise<T>): Promise<XeroOutcome<T>> {
  privateReply();
  try { return { ok: true, ...(await run()) }; } catch (e) {
    if (e instanceof XeroError) return { ok: false, code: e.code };
    console.error("[xero pilot] unexpected failure");
    return { ok: false, code: "XERO_FAILED" };
  }
}

/**
 * What is in place for the pilot, for an Owner/Admin with Commercial on, at a preview address only. Yes/no answers,
 * times and setting names; never an id, an organisation name or a secret. Away from a preview it answers nothing.
 */
export const xeroPilotState = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.input<typeof tenant>) => tenant.parse(d))
  .handler(({ data, context }): Promise<XeroOutcome<{ readiness: PilotReadiness }>> => outcome(async () => {
    const { host } = where();
    if (host === "not-preview") throw new XeroError("XERO_PILOT_PREVIEW_ONLY");
    await guard(context.supabase, data.tenantId);
    const gate = await readGate(context.supabase, data.tenantId);
    const sha = await xeroPolicySha256();
    const store = await pilotStoreState(await admin(), data.tenantId);
    const named = pilotEnvReadiness(env(), host, context.userId, data.tenantId);
    return { readiness: {
      ...named,
      // Whether any business holds an ordinary connection is told only to the named business.
      safeguards: gate !== null, storage: store.storage, ordinaryUnused: named.namedBusiness && store.ordinaryUnused,
      policyPublished: XERO_POLICY.status === "published" && !!gate && gate.policyVersion === XERO_POLICY.version && gate.contentSha256 === sha,
      policyAccepted: xeroAssentProblem(XERO_POLICY, sha, gate) === null,
      connected: store.connected, authorisedAt: store.authorisedAt, lastReadAt: store.lastReadAt, lastError: store.lastError,
    } };
  }));

export const startXeroPilot = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.input<typeof tenant>) => tenant.parse(d))
  .handler(({ data, context }): Promise<XeroOutcome<{ url: string }>> => outcome(async () => {
    requirePilotGate(context.userId, data.tenantId);
    await guard(context.supabase, data.tenantId);
    await requireAssent(context.supabase, data.tenantId);
    return { url: await pilotStart(await admin(), data.tenantId, context.userId) };
  }));

const callback = z.object({ code: z.string().min(1).max(2000), state: z.string().min(20).max(200) });

/** The callback page hands over Xero's code and state. The business comes from the stored state and must be the allowlisted one. */
export const completeXeroPilot = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.input<typeof callback>) => callback.parse(d))
  .handler(({ data, context }): Promise<XeroOutcome<{ tenantId: string }>> => outcome(async () => {
    requirePilotGate(context.userId, null);
    // The business is the allowlisted one, never the browser's: the person is checked for it before the service client exists.
    const businessId = pilotAllowlist(env()).allow?.businessId ?? "";
    requirePilotGate(context.userId, businessId);
    await guard(context.supabase, businessId);
    await requireAssent(context.supabase, businessId);
    const db = await admin();
    const tenantId = await pilotConsumeState(db, data.state, context.userId);
    if (tenantId !== businessId) throw new XeroError("XERO_STATE_INVALID");
    await pilotComplete(db, tenantId, context.userId, data.code);
    return { tenantId };
  }));

/** One manual read. The figures go back to the person who asked and are not stored, cached or logged anywhere. */
export const readXeroPilot = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.input<typeof tenant>) => tenant.parse(d))
  .handler(({ data, context }): Promise<XeroOutcome<PilotView>> => outcome(async () => {
    requirePilotGate(context.userId, data.tenantId);
    await guard(context.supabase, data.tenantId);
    await requireAssent(context.supabase, data.tenantId);
    return pilotRead(await admin(), data.tenantId, context.userId);
  }));

/** Always available to an Owner/Admin with Commercial on: not held back by the address, the switches, the allowlist or acceptance. */
export const disconnectXeroPilot = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.input<typeof tenant>) => tenant.parse(d))
  .handler(({ data, context }): Promise<XeroOutcome<{ confirmedByXero: boolean }>> => outcome(async () => {
    await guard(context.supabase, data.tenantId);
    return pilotDisconnect(await admin(), data.tenantId, context.userId);
  }));
