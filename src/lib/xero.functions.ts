import { createServerFn } from "@tanstack/react-start";
import { admin, guard, isOwner, outcome, readGate, released, releaseState, requireAssent, requireNamed, requireRelease, viewGuard, type XeroOutcome } from "@/lib/xero-gates.server";
export type { XeroOutcome };
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { chooseOrganisation, completeAuthorisation, consumeState, disconnect, refresh, setup, startAuthorisation, type SyncResult } from "@/lib/xero.server";
import { XeroError, type XeroReleaseState, type XeroSetup } from "@/lib/xero/oauth";
import { identityReadiness, type IdentityReadiness } from "@/lib/xero/identity";
import { XERO_PNL_STATE_PREFIX } from "@/lib/xero/pnl";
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
    // A sign-in started to add the Profit & Loss permission is finished only by its own entry point.
    if (data.state.startsWith(XERO_PNL_STATE_PREFIX)) throw new XeroError("XERO_STATE_INVALID");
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
