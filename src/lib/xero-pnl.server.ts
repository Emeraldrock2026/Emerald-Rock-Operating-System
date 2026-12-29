import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { parsePnl, type PnlRead, type PnlReport } from "@/lib/domain/xero-pnl";
import { accessToken, codeOf, control, metered, noteRateLimit, realFetch, sharedConnectionIds, storeTokens } from "@/lib/xero.server";
import { deleteConnection, exchangeCode, grantOrganisations, hashState, listConnections, newState, retryAfterSeconds, STATE_MINUTES, XeroError, xeroConfig, xeroReleaseMode, type Fetch, type TokenSet, type XeroOrganisation } from "@/lib/xero/oauth";
import { identityRefusal, sameId, verifiedIdentity, type VerifiedIdentity } from "@/lib/xero/identity";
import { hasPnlScope, pnlAuthoriseUrl, pnlConsentProblem, pnlReleased, pnlReportUrl, XERO_PNL_RELEASE_SETTING, XERO_PNL_STATE_PREFIX } from "@/lib/xero/pnl";

/**
 * Server-only work for Xero's Profit & Loss. Callers (xero-pnl.functions.ts) have already checked, as the signed-in
 * person, the release switches, the verified identity, the verified owner and both acceptances. Everything is checked
 * again here before a token is touched, and every call to Xero goes through metered().
 *
 * What this never does: store the report, write to xero_connections' status, copies or errors, revoke a sign-in,
 * unlink the connection in use, or log anything Xero or the caller sent. A failed or declined attempt to add the
 * permission leaves the stored sign-in, the invoice and payment copy and the cash forecast exactly as they were.
 */
type Admin = SupabaseClient<Database>;
const env = () => process.env as Record<string, string | undefined>;
const dbFail = (error: { message: string } | null) => { if (error) throw new XeroError("XERO_STORE_FAILED"); };

function requireOpen(tenantId: string, userId: string): VerifiedIdentity {
  if (xeroReleaseMode(env()["XERO_RELEASE"]) === "off") throw new XeroError("XERO_NOT_RELEASED");
  if (!pnlReleased(env()[XERO_PNL_RELEASE_SETTING], true)) throw new XeroError("XERO_PNL_NOT_RELEASED");
  const refusal = identityRefusal(env(), userId, tenantId);
  if (refusal) throw new XeroError(refusal);
  const id = verifiedIdentity(env());
  if (!id) throw new XeroError("XERO_IDENTITY_MISSING");
  return id;
}

export type PnlAuditAction = "consent_start" | "consent_complete" | "read";
/** One line: who, which step, a short code, how many calls. Never a date range, account, amount or Xero identifier. */
async function pnlAudit(admin: Admin, tenantId: string, userId: string, action: PnlAuditAction, outcome: string, requests: number, strict: boolean): Promise<void> {
  try { await control(admin, "xero_pnl_audit_write", { _tenant: tenantId, _actor: userId, _action: action, _outcome: /^[A-Z][A-Z0-9_]{1,39}$/.test(outcome) ? outcome : "XERO_FAILED", _requests: requests }); }
  catch { if (strict) throw new XeroError("XERO_PNL_CONTROLS_MISSING"); }
}

interface Live { xero_tenant_id: string; xero_connection_id: string | null; xero_user_id: string | null; scopes: string }
/** The working connection, for the verified organisation only. Read, never changed. */
async function liveConnection(admin: Admin, tenantId: string, verified: VerifiedIdentity): Promise<Live> {
  const c = await admin.from("xero_connections").select("status, xero_tenant_id, xero_connection_id, xero_user_id, scopes").eq("tenant_id", tenantId).maybeSingle();
  dbFail(c.error);
  if (!c.data || c.data.status === "pending" || !c.data.xero_tenant_id) throw new XeroError("XERO_NOT_CONNECTED");
  if (c.data.status !== "connected") throw new XeroError("XERO_REAUTHORISE");
  if (!sameId(c.data.xero_tenant_id, verified.organisationId)) throw new XeroError("XERO_ORGANISATION_MISMATCH");
  return { xero_tenant_id: c.data.xero_tenant_id, xero_connection_id: c.data.xero_connection_id, xero_user_id: c.data.xero_user_id, scopes: c.data.scopes ?? "" };
}

/** Step 1 of the owner's opt-in: a single-use state for this person and business, and Xero's consent address asking for the one extra permission. */
export async function startPnlConsent(admin: Admin, tenantId: string, userId: string): Promise<string> {
  const verified = requireOpen(tenantId, userId);
  const cfg = xeroConfig(env());
  const c = await liveConnection(admin, tenantId, verified);
  if (hasPnlScope(c.scopes)) throw new XeroError("XERO_PNL_ALREADY_GRANTED");
  // Written first: with no audit trail, Xero is not asked.
  await pnlAudit(admin, tenantId, userId, "consent_start", "OK", 0, true);
  const state = `${XERO_PNL_STATE_PREFIX}${newState()}`;
  dbFail((await admin.from("xero_oauth_states").insert({ state_hash: await hashState(state), tenant_id: tenantId, user_id: userId, redirect_uri: cfg.redirectUri, expires_at: new Date(Date.now() + STATE_MINUTES * 60_000).toISOString() })).error);
  return pnlAuthoriseUrl(cfg, state);
}

/**
 * Step 2: Xero's code is swapped for a sign-in, which replaces the stored one only if pnlConsentProblem() finds
 * nothing wrong. Otherwise it is dropped: the stored sign-in is not overwritten, nothing is revoked (revoking would end
 * the working connection too) and the connection row is not written to. Either way, an organisation first linked in
 * this very sign-in other than the one in use is unlinked again; anything linked before is left alone.
 */
export async function completePnlConsent(admin: Admin, tenantId: string, userId: string, code: string, fetcher: Fetch = realFetch): Promise<{ leftLinked: number }> {
  const verified = requireOpen(tenantId, userId);
  const cfg = xeroConfig(env());
  const m = metered(admin, tenantId, fetcher, { lease: null, enforce: true, cap: 5 });
  const back = metered(admin, tenantId, fetcher, { lease: null, enforce: false, cap: 6 });
  let issued: TokenSet | null = null;
  let extra: XeroOrganisation[] = [];
  const unlinkExtra = async (): Promise<number> => {
    if (!issued || !extra.length) return 0;
    let left = 0;
    let shared = new Set<string>();
    try { shared = await sharedConnectionIds(admin, tenantId); } catch { return extra.length; }
    for (const o of extra.slice(0, 6)) { if (shared.has(o.connectionId) || !(await deleteConnection(back.fetcher, issued.accessToken, o.connectionId))) left += 1; }
    return left;
  };
  try {
    const c = await liveConnection(admin, tenantId, verified);
    const tokens = await exchangeCode(m.fetcher, cfg, code);
    issued = tokens;
    const granted = grantOrganisations(await listConnections(m.fetcher, tokens.accessToken), tokens.authEventId);
    extra = granted.filter((o) => o.existing === false && o.connectionId !== c.xero_connection_id);
    const problem = pnlConsentProblem(tokens, granted, { xeroUserId: c.xero_user_id, xeroTenantId: c.xero_tenant_id, connectionId: c.xero_connection_id }, verified.organisationId);
    if (problem) throw new XeroError(problem);
    await pnlAudit(admin, tenantId, userId, "consent_complete", "OK", m.used(), true);
    await storeTokens(admin, cfg, tenantId, tokens);
    // Only the list of permissions is updated, and only on the same live connection. Status, copies and errors are untouched.
    dbFail((await admin.from("xero_connections").update({ scopes: tokens.scopes.join(" "), updated_at: new Date().toISOString() }).eq("tenant_id", tenantId).eq("status", "connected").eq("xero_tenant_id", c.xero_tenant_id)).error);
  } catch (e) {
    await noteRateLimit(admin, tenantId, e);
    await unlinkExtra();
    await pnlAudit(admin, tenantId, userId, "consent_complete", codeOf(e), m.used() + back.used(), false);
    throw e instanceof XeroError ? e : new XeroError("XERO_FAILED");
  }
  return { leftLinked: await unlinkExtra() };
}

/** One GET of Xero's Profit and Loss report. The reply is returned for parsing and never logged. */
async function getReport(fetcher: Fetch, token: string, xeroTenantId: string, from: string, to: string): Promise<unknown> {
  let res: Awaited<ReturnType<Fetch>>;
  try { res = await fetcher(pnlReportUrl(from, to), { method: "GET", headers: { Authorization: `Bearer ${token}`, "xero-tenant-id": xeroTenantId, Accept: "application/json" } }); }
  catch (e) { if (e instanceof XeroError) throw e; throw new XeroError("XERO_UNREACHABLE"); }
  if (res.status === 429) { const e = new XeroError("XERO_RATE_LIMIT", "status 429"); e.retryAfter = retryAfterSeconds(res); throw e; }
  if (res.status === 401 || res.status === 403) throw new XeroError("XERO_PNL_FORBIDDEN", `status ${res.status}`);
  if (!res.ok) throw new XeroError("XERO_READ_FAILED", `status ${res.status}`);
  try { return JSON.parse(await res.text()) as unknown; } catch { throw new XeroError("XERO_PNL_UNREADABLE"); }
}

export interface PnlSpanInput { from: string; to: string }
/** Reads the chosen period and, where asked, the comparison period. Nothing is stored and the connection row is not written to. */
export async function readProfitAndLoss(admin: Admin, tenantId: string, userId: string, span: PnlSpanInput, prior: PnlSpanInput | null, fetcher: Fetch = realFetch): Promise<PnlRead> {
  const verified = requireOpen(tenantId, userId);
  const c = await liveConnection(admin, tenantId, verified);
  if (!hasPnlScope(c.scopes)) throw new XeroError("XERO_PNL_PERMISSION_MISSING");
  const m = metered(admin, tenantId, fetcher, { lease: null, enforce: true, cap: 4 });
  try {
    const token = await accessToken(admin, tenantId, m.fetcher);
    const current = parsePnl(await getReport(m.fetcher, token, c.xero_tenant_id, span.from, span.to), span.from, span.to);
    if (!current) throw new XeroError("XERO_PNL_UNREADABLE");
    let before: PnlReport | null = null, priorProblem: string | null = null;
    if (prior) {
      try { before = parsePnl(await getReport(m.fetcher, token, c.xero_tenant_id, prior.from, prior.to), prior.from, prior.to); if (!before) priorProblem = "XERO_PNL_UNREADABLE"; }
      catch (e) { priorProblem = codeOf(e); await noteRateLimit(admin, tenantId, e); }
    }
    // The audit line is written before anything is handed back; if it cannot be written, nothing is shown.
    await pnlAudit(admin, tenantId, userId, "read", priorProblem ? "PRIOR_UNAVAILABLE" : "OK", m.used(), true);
    return { asOf: new Date().toISOString(), current, prior: before, priorProblem };
  } catch (e) {
    const code = codeOf(e) === "XERO_FAILED" ? "XERO_READ_FAILED" : codeOf(e);
    await noteRateLimit(admin, tenantId, e);
    await pnlAudit(admin, tenantId, userId, "read", code, m.used(), false);
    console.error(`[xero] profit and loss read failed: ${code}`);
    throw new XeroError(code);
  }
}
