import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/integrations/supabase/types";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isPreviewHost } from "@/lib/domain/programme-integrity/native";
import { chooseOrganisation, completeAuthorisation, consumeState, disconnect, refresh, setup, startAuthorisation, type SyncResult } from "@/lib/xero.server";
import { platformPreviewHost, XeroError, xeroReleaseState, type XeroReleaseState, type XeroSetup } from "@/lib/xero/oauth";
import { identityReadiness, identityRefusal, type IdentityReadiness } from "@/lib/xero/identity";
import { XERO_POLICY, xeroAssentProblem, xeroPolicySha256, type XeroPolicyStatus } from "@/lib/xero/policy";

/**
 * Every Xero entry point. Order of checks for sign-in, the callback, choosing an organisation and refreshing:
 *  1. the release gate (server setting XERO_RELEASE; off unless set) - nothing else is read if it is off;
 *  2. the verified identity (xero/identity.ts), from server settings alone, before the database is asked anything: this
 *     business is the one verified business and this person the one named owner; anything missing or different refuses,
 *     with one answer that names neither. In the callback the person is checked before the stored state is read and
 *     the business straight after, because the business is only known from that state;
 *  3. the database, as the signed-in person: an active Owner/Admin of that business with Commercial on
 *     (`finance_admin`) who is also the verified owner the database records for it (`xero_named_reader`);
 *  4. the database again: this person has accepted the current, published privacy notice and terms for this business.
 * Only then are tokens touched. Disconnect needs only check 3: the database's verified owner can always remove the
 * connection, whatever the release gate, the server settings or acceptance say, and nobody else can.
 * Reading readiness (xeroSetupState) needs only Owner/Admin with Commercial on; it returns yes/no answers, never Xero data.
 * Results carry a short code for a failure, never a token, a secret or Xero's raw reply. Nothing the caller sent is logged.
 */
const tenant = z.object({ tenantId: z.string().uuid() });
export type XeroOutcome<T = object> = ({ ok: true } & T) | { ok: false; code: string };
type Caller = SupabaseClient<Database>;
interface Gate { policyVersion: string | null; contentSha256: string | null; assented: boolean }

/**
 * For the supervised test value, the request must be to the one preview address registered as the Xero callback and
 * no other (xeroReleaseState in xero/oauth.ts). The preview's server receives requests on a local hop behind the
 * platform's proxy, so the public host is established from the platform's own start-up settings plus the browser's
 * Origin, never from a forwarded header. Anything unreadable refuses.
 */
function releaseState(): XeroReleaseState {
  const env = process.env as Record<string, string | undefined>;
  try {
    const request = getRequest();
    return xeroReleaseState({ setting: env["XERO_RELEASE"], requestUrl: request.url, redirectUri: env["XERO_REDIRECT_URI"], origin: request.headers.get("origin"),
      forwardedHost: request.headers.get("x-forwarded-host"), platformPreviewHost: platformPreviewHost(env) }, isPreviewHost);
  } catch { return env["XERO_RELEASE"] === "approved" ? "open" : env["XERO_RELEASE"] === "preview-uat" ? "address" : "off"; }
}
const released = (): boolean => releaseState() === "open";
function requireRelease(): void { const s = releaseState(); if (s !== "open") throw new XeroError(s === "address" ? "XERO_WRONG_ADDRESS" : "XERO_NOT_RELEASED"); }

/** May open Settings > Xero at all: an active Owner/Admin of the business with Commercial on. Shows readiness only. */
async function viewGuard(supabase: Caller, tenantId: string): Promise<void> {
  const allowed = await supabase.rpc("finance_admin", { _tenant: tenantId });
  if (allowed.error || allowed.data !== true) throw new XeroError("NOT_AUTHORISED");
}
/** The database's own record of the verified owner of this business (tenants.owner_user_id), asked as the signed-in person. */
async function isOwner(supabase: Caller, tenantId: string): Promise<boolean> {
  const r = await supabase.rpc("xero_named_reader", { _tenant: tenantId });
  return !r.error && r.data === true;
}
/**
 * May manage Xero: an active Owner/Admin with Commercial on who is also the verified owner the database records for
 * this business. Anything else, an error or a missing rule included, refuses.
 */
async function guard(supabase: Caller, tenantId: string): Promise<void> {
  await viewGuard(supabase, tenantId);
  if (!(await isOwner(supabase, tenantId))) throw new XeroError("XERO_NOT_NAMED");
}
/** What the database says about the policy and this person's acceptance; null when the controls are not installed. */
async function readGate(supabase: Caller, tenantId: string): Promise<Gate | null> {
  const r = await (supabase as unknown as { rpc(f: string, a: Record<string, string>): PromiseLike<{ data: unknown; error: { message: string } | null }> }).rpc("xero_gate", { _tenant: tenantId });
  const d = r.data as Record<string, unknown> | null;
  if (r.error || !d || typeof d !== "object") return null;
  return { policyVersion: typeof d["policyVersion"] === "string" ? d["policyVersion"] : null, contentSha256: typeof d["contentSha256"] === "string" ? d["contentSha256"] : null, assented: d["assented"] === true };
}
/** The verified business and the named owner, from server settings. Checked before the database is asked anything. */
function requireNamed(tenantId: string, userId: string): void {
  const refusal = identityRefusal(process.env as Record<string, string | undefined>, userId, tenantId);
  if (refusal) throw new XeroError(refusal);
}
async function requireAssent(supabase: Caller, tenantId: string): Promise<void> {
  const problem = xeroAssentProblem(XERO_POLICY, await xeroPolicySha256(), await readGate(supabase, tenantId));
  if (problem) throw new XeroError(problem);
}
const admin = async () => (await import("@/integrations/supabase/client.server")).supabaseAdmin;
async function outcome<T extends object>(run: () => Promise<T>): Promise<XeroOutcome<T>> {
  try { return { ok: true, ...(await run()) }; } catch (e) {
    if (e instanceof XeroError) return { ok: false, code: e.code };
    console.error("[xero] unexpected failure");
    return { ok: false, code: "XERO_FAILED" };
  }
}

export interface XeroReadiness {
  setup: XeroSetup; released: boolean; controlsInstalled: boolean; identity: IdentityReadiness;
  /** Why not released, when it is not: the switch is off, or this is not the one address it was released for. */
  release: XeroReleaseState;
  /** The database records this person as the verified owner of this business. Only that person manages Xero. */
  owner: boolean;
  policy: { version: string; status: XeroPolicyStatus; publishedInDatabase: boolean; accepted: boolean };
}
/** Which settings and safeguards are in place. Names and the callback address only; never a value of a secret. */
export const xeroSetupState = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.input<typeof tenant>) => tenant.parse(d))
  .handler(({ data, context }): Promise<XeroOutcome<XeroReadiness>> => outcome(async () => {
    await viewGuard(context.supabase, data.tenantId);
    const gate = await readGate(context.supabase, data.tenantId);
    const sha = await xeroPolicySha256();
    return {
      setup: setup(), released: released(), release: releaseState(), controlsInstalled: gate !== null, owner: await isOwner(context.supabase, data.tenantId),
      identity: identityReadiness(process.env as Record<string, string | undefined>, context.userId, data.tenantId),
      policy: { version: XERO_POLICY.version, status: XERO_POLICY.status, publishedInDatabase: !!gate && gate.policyVersion === XERO_POLICY.version && gate.contentSha256 === sha, accepted: xeroAssentProblem(XERO_POLICY, sha, gate) === null },
    };
  }));

/** Records this person's acceptance of the published text for this business. Refused while the text is a draft. */
export const acceptXeroPolicy = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.input<typeof tenant>) => tenant.parse(d))
  .handler(({ data, context }): Promise<XeroOutcome> => outcome(async () => {
    requireNamed(data.tenantId, context.userId);
    await guard(context.supabase, data.tenantId);
    if (XERO_POLICY.status !== "published") throw new XeroError("XERO_POLICY_DRAFT");
    const r = await (context.supabase as unknown as { rpc(f: string, a: Record<string, string>): PromiseLike<{ error: { message: string } | null }> })
      .rpc("record_xero_assent", { _tenant: data.tenantId, _version: XERO_POLICY.version, _content_sha256: await xeroPolicySha256() });
    if (r.error) throw new XeroError(/XERO_POLICY/.test(r.error.message) ? "XERO_POLICY_UNPUBLISHED" : "XERO_CONTROLS_MISSING");
    return {};
  }));

export const startXero = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.input<typeof tenant>) => tenant.parse(d))
  .handler(({ data, context }): Promise<XeroOutcome<{ url: string }>> => outcome(async () => {
    requireRelease();
    requireNamed(data.tenantId, context.userId);
    await guard(context.supabase, data.tenantId);
    await requireAssent(context.supabase, data.tenantId);
    return { url: await startAuthorisation(await admin(), data.tenantId, context.userId) };
  }));

const callback = z.object({ code: z.string().min(1).max(2000), state: z.string().min(20).max(200) });

/** The callback page hands over Xero's code and state. The business comes from the stored state, never from the browser. */
export const completeXero = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.input<typeof callback>) => callback.parse(d))
  .handler(({ data, context }): Promise<XeroOutcome<{ tenantId: string }>> => outcome(async () => {
    requireRelease();
    const db = await admin();
    const tenantId = await consumeState(db, data.state, context.userId);
    await guard(context.supabase, tenantId);
    requireNamed(tenantId, context.userId);
    await requireAssent(context.supabase, tenantId);
    await completeAuthorisation(db, tenantId, context.userId, data.code);
    return { tenantId };
  }));

const choice = z.object({ tenantId: z.string().uuid(), xeroTenantId: z.string().uuid() });

export const chooseXeroOrganisation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.input<typeof choice>) => choice.parse(d))
  .handler(({ data, context }): Promise<XeroOutcome<{ leftLinked: number }>> => outcome(async () => {
    requireRelease();
    requireNamed(data.tenantId, context.userId);
    await guard(context.supabase, data.tenantId);
    await requireAssent(context.supabase, data.tenantId);
    return chooseOrganisation(await admin(), data.tenantId, data.xeroTenantId, undefined, context.userId);
  }));

/** Always available to the verified owner, and to nobody else: not held back by the release gate, server settings, acceptance or request limits. */
export const disconnectXero = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.input<typeof tenant>) => tenant.parse(d))
  .handler(({ data, context }): Promise<XeroOutcome<{ confirmedByXero: boolean }>> => outcome(async () => {
    await guard(context.supabase, data.tenantId);
    return disconnect(await admin(), data.tenantId, undefined, context.userId);
  }));

export const refreshXero = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.input<typeof tenant>) => tenant.parse(d))
  .handler(({ data, context }): Promise<XeroOutcome<SyncResult>> => outcome(async () => {
    requireRelease();
    requireNamed(data.tenantId, context.userId);
    await guard(context.supabase, data.tenantId);
    await requireAssent(context.supabase, data.tenantId);
    return refresh(await admin(), data.tenantId, context.userId);
  }));
