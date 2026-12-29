import { getRequest } from "@tanstack/react-start/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { isPreviewHost } from "@/lib/domain/programme-integrity/native";
import { platformPreviewHost, XeroError, xeroReleaseState, type XeroReleaseState } from "@/lib/xero/oauth";
import { identityRefusal } from "@/lib/xero/identity";
import { XERO_POLICY, xeroAssentProblem, xeroPolicySha256 } from "@/lib/xero/policy";

/**
 * The checks every Xero entry point runs, in one place so the ordinary connection (xero.functions.ts) and the
 * Profit & Loss screen (xero-pnl.functions.ts) apply exactly the same ones. Moved here unchanged from xero.functions.ts.
 */
export type XeroOutcome<T = object> = ({ ok: true } & T) | { ok: false; code: string };
export type Caller = SupabaseClient<Database>;
export interface Gate { policyVersion: string | null; contentSha256: string | null; assented: boolean }

/**
 * For the supervised test value, the request must be to the one preview address registered as the Xero callback and
 * no other (xeroReleaseState in xero/oauth.ts). The preview's server receives requests on a local hop behind the
 * platform's proxy, so the public host is established from the platform's own start-up settings plus the browser's
 * Origin, never from a forwarded header. Anything unreadable refuses.
 */
export function releaseState(): XeroReleaseState {
  const env = process.env as Record<string, string | undefined>;
  try {
    const request = getRequest();
    return xeroReleaseState({ setting: env["XERO_RELEASE"], requestUrl: request.url, redirectUri: env["XERO_REDIRECT_URI"], origin: request.headers.get("origin"),
      forwardedHost: request.headers.get("x-forwarded-host"), platformPreviewHost: platformPreviewHost(env) }, isPreviewHost);
  } catch { return env["XERO_RELEASE"] === "approved" ? "open" : env["XERO_RELEASE"] === "preview-uat" ? "address" : "off"; }
}
export const released = (): boolean => releaseState() === "open";
export function requireRelease(): void { const s = releaseState(); if (s !== "open") throw new XeroError(s === "address" ? "XERO_WRONG_ADDRESS" : "XERO_NOT_RELEASED"); }

/** May open Settings > Xero at all: an active Owner/Admin of the business with Commercial on. Shows readiness only. */
export async function viewGuard(supabase: Caller, tenantId: string): Promise<void> {
  const allowed = await supabase.rpc("finance_admin", { _tenant: tenantId });
  if (allowed.error || allowed.data !== true) throw new XeroError("NOT_AUTHORISED");
}
/** The database's own record of the verified owner of this business (tenants.owner_user_id), asked as the signed-in person. */
export async function isOwner(supabase: Caller, tenantId: string): Promise<boolean> {
  const r = await supabase.rpc("xero_named_reader", { _tenant: tenantId });
  return !r.error && r.data === true;
}
/**
 * May manage Xero: an active Owner/Admin with Commercial on who is also the verified owner the database records for
 * this business. Anything else, an error or a missing rule included, refuses.
 */
export async function guard(supabase: Caller, tenantId: string): Promise<void> {
  await viewGuard(supabase, tenantId);
  if (!(await isOwner(supabase, tenantId))) throw new XeroError("XERO_NOT_NAMED");
}
/** What the database says about the policy and this person's acceptance; null when the controls are not installed. */
export async function readGate(supabase: Caller, tenantId: string): Promise<Gate | null> {
  const r = await (supabase as unknown as { rpc(f: string, a: Record<string, string>): PromiseLike<{ data: unknown; error: { message: string } | null }> }).rpc("xero_gate", { _tenant: tenantId });
  const d = r.data as Record<string, unknown> | null;
  if (r.error || !d || typeof d !== "object") return null;
  return { policyVersion: typeof d["policyVersion"] === "string" ? d["policyVersion"] : null, contentSha256: typeof d["contentSha256"] === "string" ? d["contentSha256"] : null, assented: d["assented"] === true };
}
/** The verified business and the named owner, from server settings. Checked before the database is asked anything. */
export function requireNamed(tenantId: string, userId: string): void {
  const refusal = identityRefusal(process.env as Record<string, string | undefined>, userId, tenantId);
  if (refusal) throw new XeroError(refusal);
}
export async function requireAssent(supabase: Caller, tenantId: string): Promise<void> {
  const problem = xeroAssentProblem(XERO_POLICY, await xeroPolicySha256(), await readGate(supabase, tenantId));
  if (problem) throw new XeroError(problem);
}
export const admin = async () => (await import("@/integrations/supabase/client.server")).supabaseAdmin;
export async function outcome<T extends object>(run: () => Promise<T>): Promise<XeroOutcome<T>> {
  try { return { ok: true, ...(await run()) }; } catch (e) {
    if (e instanceof XeroError) return { ok: false, code: e.code };
    console.error("[xero] unexpected failure");
    return { ok: false, code: "XERO_FAILED" };
  }
}
