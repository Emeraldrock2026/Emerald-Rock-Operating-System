import { createServerFn } from "@tanstack/react-start";
import { getRequest, setResponseHeader } from "@tanstack/react-start/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/integrations/supabase/types";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { XeroOutcome } from "@/lib/xero.functions";
import { pilotComplete, pilotConsumeState, pilotDisconnect, pilotRead, pilotStart, pilotStoreState } from "@/lib/xero-pilot.server";
import { XeroError } from "@/lib/xero/oauth";
import { pilotAssentProblem, pilotPublicationProblem, XERO_PILOT_POLICY, xeroPilotPolicyOpenItems, xeroPilotPolicySha256, type PilotPolicyGate } from "@/lib/xero-pilot.policy.server";
import { pilotAcceptRefusal, pilotAllowlist, pilotEnvReadiness, pilotHost, pilotOriginOk, pilotRefusal, type PilotHost, type PilotPolicyView, type PilotReadiness, type PilotView } from "@/lib/xero/pilot";

/**
 * Entry points for the restricted Xero pilot. Order of checks for connect, the callback and reading:
 *  1. the address: only the preview host registered as the Xero callback (the published site is refused first, and told nothing);
 *  2. the switches and the allowlist: XERO_PILOT_RELEASE on, XERO_RELEASE off, three ids saved;
 *  3. the person and the business are exactly the allowlisted ids;
 *  4. the database, as the signed-in person: an active Owner/Admin of that business with Commercial on (`finance_admin`);
 *  5. the database again: this person has accepted the pilot's OWN notice and terms, published for this business. This
 *     is asked of the pilot's own store only; an acceptance of the ordinary connection's text is never looked at.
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
  // The database's own record of the verified owner must agree with the server settings; anything else refuses.
  const owner = await supabase.rpc("xero_named_reader", { _tenant: tenantId });
  if (owner.error || owner.data !== true) throw new XeroError("XERO_NOT_NAMED");
}
type Rpc = { rpc(f: string, a: Record<string, string>): PromiseLike<{ data: unknown; error: { message: string } | null }> };
/** Only whether the shared request limits and audit trail (0118) are installed. Its acceptance answer is never used here. */
async function controlsInstalled(supabase: Caller, tenantId: string): Promise<boolean> {
  const r = await (supabase as unknown as Rpc).rpc("xero_gate", { _tenant: tenantId });
  return !r.error && !!r.data && typeof r.data === "object";
}
/** The pilot's own notice store, asked as the signed-in person. Null when it is not installed or the person is refused. */
async function readPilotGate(supabase: Caller, tenantId: string): Promise<PilotPolicyGate | null> {
  const r = await (supabase as unknown as Rpc).rpc("xero_pilot_policy_gate", { _tenant: tenantId });
  const d = r.data as Record<string, unknown> | null;
  if (r.error || !d || typeof d !== "object") return null;
  const str = (k: string) => (typeof d[k] === "string" ? (d[k] as string) : null);
  return { scope: str("scope"), policyVersion: str("policyVersion"), contentSha256: str("contentSha256"), assented: d["assented"] === true, assentedAt: str("assentedAt") };
}
async function requireAssent(supabase: Caller, tenantId: string): Promise<void> {
  const problem = pilotAssentProblem(XERO_PILOT_POLICY, await xeroPilotPolicySha256(), await readPilotGate(supabase, tenantId));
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
  .handler(({ data, context }): Promise<XeroOutcome<{ readiness: PilotReadiness; policy: PilotPolicyView | null }>> => outcome(async () => {
    const { host } = where();
    if (host === "not-preview") throw new XeroError("XERO_PILOT_PREVIEW_ONLY");
    await guard(context.supabase, data.tenantId);
    const safeguards = await controlsInstalled(context.supabase, data.tenantId);
    const gate = await readPilotGate(context.supabase, data.tenantId);
    const sha = await xeroPilotPolicySha256();
    const store = await pilotStoreState(await admin(), data.tenantId);
    const named = pilotEnvReadiness(env(), host, context.userId, data.tenantId);
    const accepted = pilotAssentProblem(XERO_PILOT_POLICY, sha, gate) === null;
    return {
      readiness: {
        ...named,
        // Whether any business holds an ordinary connection is told only to the named business.
        safeguards, storage: store.storage, ordinaryUnused: named.namedBusiness && store.ordinaryUnused,
        policyStore: gate !== null, policyPublished: pilotPublicationProblem(XERO_PILOT_POLICY, sha, gate) === null, policyAccepted: accepted,
        connected: store.connected, authorisedAt: store.authorisedAt, lastReadAt: store.lastReadAt, lastError: store.lastError,
      },
      // The wording goes only to the named business; any other business is told nothing about it.
      policy: named.namedBusiness ? {
        version: XERO_PILOT_POLICY.version, status: XERO_PILOT_POLICY.status, title: XERO_PILOT_POLICY.title, sha256: sha, openItems: xeroPilotPolicyOpenItems().length,
        sections: XERO_PILOT_POLICY.sections.map((x) => ({ heading: x.heading, paragraphs: [...x.paragraphs] })), acceptedAt: accepted ? gate?.assentedAt ?? null : null,
      } : null,
    };
  }));

const acceptance = z.object({ tenantId: z.string().uuid(), version: z.string().min(1).max(40), sha256: z.string().regex(/^[0-9a-f]{64}$/), confirm: z.literal(true) });

/**
 * Records the named person's own acceptance of the pilot's notice and terms. Never automatic: the browser must send
 * the version and fingerprint of the wording the person was shown together with an explicit confirmation. Signed-in
 * users cannot call the database function that records it; only this server can, after every check below, and only
 * for the signed-in person. The database then checks again that they are an Owner/Admin with Commercial on and that
 * the version is the one published for this business. It writes to the pilot's own store and can never count for the
 * ordinary connection.
 */
export const acceptXeroPilotPolicy = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.input<typeof acceptance>) => acceptance.parse(d))
  .handler(({ data, context }): Promise<XeroOutcome<{ acceptedAt: string | null }>> => outcome(async () => {
    const refusal = pilotAcceptRefusal({ env: env(), ...where(), userId: context.userId, tenantId: data.tenantId });
    if (refusal) throw new XeroError(refusal);
    await guard(context.supabase, data.tenantId);
    const sha = await xeroPilotPolicySha256();
    const problem = pilotPublicationProblem(XERO_PILOT_POLICY, sha, await readPilotGate(context.supabase, data.tenantId));
    if (problem) throw new XeroError(problem);
    if (data.version !== XERO_PILOT_POLICY.version || data.sha256 !== sha) throw new XeroError("XERO_PILOT_POLICY_CHANGED");
    // The database lets only the server record an acceptance, so it cannot be written from a browser or the published
    // site. It is recorded for the signed-in person and nobody else, and the database re-checks their role itself.
    const db = await admin();
    const r = await (db as unknown as Rpc).rpc("record_xero_pilot_assent", { _tenant: data.tenantId, _user: context.userId, _version: XERO_PILOT_POLICY.version, _content_sha256: sha });
    if (r.error) throw new XeroError(/XERO_PILOT_POLICY_CHANGED/.test(r.error.message) ? "XERO_PILOT_POLICY_CHANGED" : /XERO_PILOT_POLICY/.test(r.error.message) ? "XERO_PILOT_POLICY_UNPUBLISHED" : /NOT_AUTHORISED/.test(r.error.message) ? "NOT_AUTHORISED" : "XERO_PILOT_POLICY_STORE_MISSING");
    return { acceptedAt: typeof r.data === "string" ? r.data : null };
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
