import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { todayIn } from "@/lib/domain/dates";
import { pnlPeriod, type PnlPeriod, type PnlRead } from "@/lib/domain/xero-pnl";
import { admin, guard, isOwner, outcome, releaseState, requireAssent, requireNamed, requireRelease, viewGuard, type Caller, type Gate, type XeroOutcome } from "@/lib/xero-gates.server";
import { completePnlConsent, readProfitAndLoss, startPnlConsent } from "@/lib/xero-pnl.server";
import { consumeState } from "@/lib/xero.server";
import { XeroError } from "@/lib/xero/oauth";
import { hasPnlScope, pnlAssentProblem, pnlReleased, XERO_PNL_POLICY, XERO_PNL_RELEASE_SETTING, XERO_PNL_STATE_PREFIX } from "@/lib/xero/pnl";
import { xeroAssentProblem, XERO_POLICY, xeroPolicySha256, type XeroPolicyStatus } from "@/lib/xero/policy";

/**
 * Entry points for Xero's Profit & Loss. Every gated step (accepting, asking Xero for the permission, the callback
 * and reading) runs the ordinary connection's checks first, in their usual order and unchanged (xero-gates.server.ts):
 * release, verified identity from server settings, the database's verified owner with Commercial on, acceptance of
 * the ordinary notice. Then the Profit & Loss checks: its own switch (XERO_PNL_RELEASE) and the verified owner's own
 * acceptance of the Profit & Loss notice. Only then is a token touched. Readiness (xeroPnlState) returns yes/no
 * answers only, never anything from Xero. Results carry a short code for a failure; nothing the caller sent is logged.
 */
const tenant = z.object({ tenantId: z.string().uuid() });
const rpc = (supabase: Caller) => supabase as unknown as { rpc(f: string, a: Record<string, string>): PromiseLike<{ data: unknown; error: { message: string } | null }> };

async function readPnlGate(supabase: Caller, tenantId: string): Promise<Gate | null> {
  const r = await rpc(supabase).rpc("xero_pnl_gate", { _tenant: tenantId });
  const d = r.data as Record<string, unknown> | null;
  if (r.error || !d || typeof d !== "object") return null;
  return { policyVersion: typeof d["policyVersion"] === "string" ? d["policyVersion"] : null, contentSha256: typeof d["contentSha256"] === "string" ? d["contentSha256"] : null, assented: d["assented"] === true };
}
function requirePnlRelease(): void {
  requireRelease();
  if (!pnlReleased((process.env as Record<string, string | undefined>)[XERO_PNL_RELEASE_SETTING], true)) throw new XeroError("XERO_PNL_NOT_RELEASED");
}
async function requirePnlAssent(supabase: Caller, tenantId: string): Promise<void> {
  const problem = pnlAssentProblem(XERO_PNL_POLICY, await xeroPolicySha256(XERO_PNL_POLICY), await readPnlGate(supabase, tenantId));
  if (problem) throw new XeroError(problem);
}
/** Every check before a token is touched, in order. */
async function gates(supabase: Caller, tenantId: string, userId: string): Promise<void> {
  requirePnlRelease();
  requireNamed(tenantId, userId);
  await guard(supabase, tenantId);
  await requireAssent(supabase, tenantId);
  await requirePnlAssent(supabase, tenantId);
}

export interface XeroPnlReadiness {
  /** The database records this person as the verified owner. Nobody else is told anything further. */
  owner: boolean;
  ordinaryReleased: boolean; released: boolean;
  ordinaryNoticeAccepted: boolean;
  notice: { version: string; status: XeroPolicyStatus; publishedInDatabase: boolean; accepted: boolean; controlsInstalled: boolean };
  connected: boolean; permissionGranted: boolean;
}
/** Which safeguards are in place for this person. Booleans only; for anyone but the verified owner, all false. */
export const xeroPnlState = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.input<typeof tenant>) => tenant.parse(d))
  .handler(({ data, context }): Promise<XeroOutcome<XeroPnlReadiness>> => outcome(async () => {
    await viewGuard(context.supabase, data.tenantId);
    const owner = await isOwner(context.supabase, data.tenantId);
    const closed = { owner: false, ordinaryReleased: false, released: false, ordinaryNoticeAccepted: false, connected: false, permissionGranted: false,
      notice: { version: XERO_PNL_POLICY.version, status: XERO_PNL_POLICY.status, publishedInDatabase: false, accepted: false, controlsInstalled: false } };
    if (!owner) return closed;
    const ordinaryOpen = releaseState() === "open";
    const gate = await readPnlGate(context.supabase, data.tenantId);
    const sha = await xeroPolicySha256(XERO_PNL_POLICY);
    const ordinaryGate = await rpc(context.supabase).rpc("xero_gate", { _tenant: data.tenantId });
    const og = ordinaryGate.error || !ordinaryGate.data ? null : (ordinaryGate.data as Record<string, unknown>);
    // The owner's own row, read as the owner under the database's owner-only rule.
    const c = await context.supabase.from("xero_connections").select("status, scopes").eq("tenant_id", data.tenantId).maybeSingle();
    const connected = !c.error && c.data?.status === "connected";
    return {
      owner: true, ordinaryReleased: ordinaryOpen, released: pnlReleased((process.env as Record<string, string | undefined>)[XERO_PNL_RELEASE_SETTING], ordinaryOpen),
      ordinaryNoticeAccepted: xeroAssentProblem(XERO_POLICY, await xeroPolicySha256(), og ? { policyVersion: typeof og["policyVersion"] === "string" ? og["policyVersion"] : null, contentSha256: typeof og["contentSha256"] === "string" ? og["contentSha256"] : null, assented: og["assented"] === true } : null) === null,
      notice: { version: XERO_PNL_POLICY.version, status: XERO_PNL_POLICY.status, controlsInstalled: gate !== null,
        publishedInDatabase: !!gate && gate.policyVersion === XERO_PNL_POLICY.version && gate.contentSha256 === sha, accepted: pnlAssentProblem(XERO_PNL_POLICY, sha, gate) === null },
      connected, permissionGranted: connected && hasPnlScope(c.data?.scopes),
    };
  }));

/** The verified owner's own acceptance of the published Profit & Loss notice. Refused while it awaits review. */
export const acceptXeroPnlNotice = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.input<typeof tenant>) => tenant.parse(d))
  .handler(({ data, context }): Promise<XeroOutcome> => outcome(async () => {
    requireNamed(data.tenantId, context.userId);
    await guard(context.supabase, data.tenantId);
    if (XERO_PNL_POLICY.status !== "published") throw new XeroError("XERO_PNL_NOTICE_DRAFT");
    const r = await rpc(context.supabase).rpc("record_xero_pnl_assent", { _tenant: data.tenantId, _version: XERO_PNL_POLICY.version, _content_sha256: await xeroPolicySha256(XERO_PNL_POLICY) });
    if (r.error) throw new XeroError(/XERO_PNL_NOTICE/.test(r.error.message) ? "XERO_PNL_NOTICE_UNPUBLISHED" : /XERO_NOT_NAMED/.test(r.error.message) ? "XERO_NOT_NAMED" : "XERO_PNL_CONTROLS_MISSING");
    return {};
  }));

/** The owner's opt-in: returns Xero's consent address asking for the one extra read-only permission. */
export const startXeroPnl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.input<typeof tenant>) => tenant.parse(d))
  .handler(({ data, context }): Promise<XeroOutcome<{ url: string }>> => outcome(async () => {
    await gates(context.supabase, data.tenantId, context.userId);
    return { url: await startPnlConsent(await admin(), data.tenantId, context.userId) };
  }));

const callback = z.object({ code: z.string().min(1).max(2000), state: z.string().min(20).max(200) });
/** The callback for a sign-in started above. The business comes from the stored state, never from the browser. */
export const completeXeroPnl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.input<typeof callback>) => callback.parse(d))
  .handler(({ data, context }): Promise<XeroOutcome<{ tenantId: string; leftLinked: number }>> => outcome(async () => {
    requirePnlRelease();
    if (!data.state.startsWith(XERO_PNL_STATE_PREFIX)) throw new XeroError("XERO_STATE_INVALID");
    const db = await admin();
    const tenantId = await consumeState(db, data.state, context.userId);
    await gates(context.supabase, tenantId, context.userId);
    return { tenantId, ...(await completePnlConsent(db, tenantId, context.userId, data.code)) };
  }));

const choice = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("month"), month: z.string().regex(/^\d{4}-\d{2}$/) }),
  z.object({ mode: z.literal("fytd") }),
  z.object({ mode: z.literal("range"), from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }),
]);
const read = z.object({ tenantId: z.string().uuid(), choice, compare: z.boolean() });

/** Manual refresh only. The dates are worked out here from the choice, so a browser cannot ask for a longer or future period. */
export const readXeroPnl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.input<typeof read>) => read.parse(d))
  .handler(({ data, context }): Promise<XeroOutcome<PnlRead & { period: PnlPeriod }>> => outcome(async () => {
    await gates(context.supabase, data.tenantId, context.userId);
    const period = pnlPeriod(data.choice, todayIn("Europe/London"));
    if ("error" in period) throw new XeroError("XERO_PNL_PERIOD");
    const result = await readProfitAndLoss(await admin(), data.tenantId, context.userId, { from: period.from, to: period.to }, data.compare ? { from: period.prior.from, to: period.prior.to } : null);
    return { ...result, period };
  }));
