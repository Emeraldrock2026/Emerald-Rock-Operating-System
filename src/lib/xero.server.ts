import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { buildXeroSnapshot, readAllXeroPages, XERO_PAGE_SIZE, XERO_PAID_WINDOW_DAYS } from "@/lib/domain/xero-sync";
import {
  authoriseUrl, checkState, deleteConnection, exchangeCode, grantOrganisations, hashState, listConnections, newState, openToken, otherOrganisations, retryAfterSeconds, revokeToken,
  sealToken, STATE_MINUTES, usableAccessToken, XeroError, xeroConfig, xeroReleaseMode, xeroSetup, type Fetch, type TokenSet, type XeroConfig, type XeroOrganisation, type XeroSetup,
} from "@/lib/xero/oauth";
import { identityRefusal, sameId, verifiedIdentity, type VerifiedIdentity } from "@/lib/xero/identity";

/**
 * Server-only Xero work for one business. Callers (xero.functions.ts) have already checked, as the signed-in
 * person, that they are an Owner/Admin with Commercial on for this business; only then is the service client
 * used, because tokens and OAuth states are unreadable to every signed-in user. Tokens are sealed before they are
 * stored and are never returned, logged or put in an error. Only GET requests are ever sent to Xero's accounting API.
 *
 * Release gate: sign-in, the callback, choosing an organisation and refreshing all refuse on their first line unless
 * the server setting XERO_RELEASE is on, before the database or Xero is touched. Disconnect never asks, so a
 * connection can always be removed. Once released, every call to Xero is first reserved against the business's
 * request budget in the database (drizzle/migrations/0118_xero_compliance_controls.sql); if those controls are not
 * installed the step is refused rather than run without them.
 *
 * Verified identity: the same four steps also refuse unless the business is the one verified business and (where the
 * person is known) the person is the one named owner, and only the one verified Xero organisation can be chosen or
 * read (xero/identity.ts). A connection already stored for a different organisation is refused, never used and never
 * removed on its own. Links at Xero that this sign-in did not create are left alone, and a sign-in is revoked at Xero
 * only when Xero has shown that no other organisation is linked, because revoking ends every link that user made.
 */
type Admin = SupabaseClient<Database>;
const API = "https://api.xero.com/api.xro/2.0";
export const realFetch: Fetch = (url, init) => fetch(url, init);
const env = () => process.env as Record<string, string | undefined>;
const dbFail = (error: { message: string } | null) => { if (error) throw new XeroError("XERO_STORE_FAILED"); };

/** The most calls one refresh may make: under Xero's 60 a minute, so a refresh can never trip the minute limit alone. */
export const XERO_REFRESH_MAX_REQUESTS = 50;
/** A pause between calls to Xero, so they are never sent in a burst. */
export const XERO_PACE_MS = 250;
const REFRESH_MIN_REQUESTS = 3;

export function setup(): XeroSetup { return xeroSetup(env()); }

function requireRelease(): void {
  if (xeroReleaseMode(env()["XERO_RELEASE"]) === "off") throw new XeroError("XERO_NOT_RELEASED");
}
/** After the release gate: this business, and this person when known, must be the verified ones. Returns the identifiers. */
function requireVerified(tenantId: string, userId: string | null): VerifiedIdentity {
  const refusal = identityRefusal(env(), userId, tenantId);
  if (refusal) throw new XeroError(refusal);
  const id = verifiedIdentity(env());
  if (!id) throw new XeroError("XERO_IDENTITY_MISSING");
  return id;
}

/* ---------- Controls kept in the database: request budget, refresh lease, audit ---------- */

type Reply = { data: unknown; error: { message: string } | null };
const CONTROL_CODES = ["XERO_BUSY", "XERO_COOLDOWN", "XERO_DAILY_BUDGET"] as const;

/** Calls one control function. A refusal keeps its code; anything else (including a missing function) means the controls can't be relied on. */
export async function control(admin: Admin, fn: string, args: Record<string, unknown>): Promise<unknown> {
  let r: Reply;
  try { r = await (admin as unknown as { rpc(f: string, a: Record<string, unknown>): PromiseLike<Reply> }).rpc(fn, args); } catch { throw new XeroError("XERO_CONTROLS_MISSING"); }
  if (!r.error) return r.data;
  const message = r.error.message;
  throw new XeroError(CONTROL_CODES.find((c) => message.includes(c)) ?? "XERO_CONTROLS_MISSING");
}

export type XeroAuditAction = "connect_start" | "connect_complete" | "choose" | "refresh" | "disconnect";
/** One audit line: who, which step, a short outcome code and how many calls were made. Never a name, id from Xero, amount or token. */
export async function audit(admin: Admin, tenantId: string, userId: string | null, action: XeroAuditAction, outcome: string, requests: number | null, strict: boolean): Promise<void> {
  try { await control(admin, "xero_audit_write", { _tenant: tenantId, _actor: userId, _action: action, _outcome: /^[A-Z][A-Z0-9_]{1,39}$/.test(outcome) ? outcome : "XERO_FAILED", _requests: requests }); }
  catch (e) { if (strict) throw e; }
}

interface Meter { fetcher: Fetch; used: () => number }
/**
 * Wraps the fetch so every call to Xero is counted in the database before it is sent. With `enforce`, a call the
 * budget, a rate-limit pause or a lost lease does not allow is never sent. Without it (disconnect only) the call is
 * still counted when the controls exist, but never held back.
 */
export function metered(admin: Admin, tenantId: string, fetcher: Fetch, o: { lease: string | null; enforce: boolean; cap: number }): Meter {
  let used = 0;
  const pace = fetcher === realFetch ? XERO_PACE_MS : 0;
  return {
    used: () => used,
    fetcher: async (url, init) => {
      if (used >= o.cap) throw new XeroError("XERO_TOO_MANY");
      const args = { _tenant: tenantId, _n: 1, _lease: o.lease, _enforce: o.enforce };
      if (o.enforce) await control(admin, "xero_requests_reserve", args);
      else { try { await control(admin, "xero_requests_reserve", args); } catch { /* disconnect goes ahead regardless */ } }
      if (used > 0 && pace) await new Promise((r) => setTimeout(r, pace));
      used += 1;
      return fetcher(url, init);
    },
  };
}

/** After Xero says "too many requests", nothing more is sent for this business until the time it gave has passed. */
export async function noteRateLimit(admin: Admin, tenantId: string, e: unknown): Promise<void> {
  if (!(e instanceof XeroError) || e.code !== "XERO_RATE_LIMIT") return;
  try { await control(admin, "xero_note_rate_limit", { _tenant: tenantId, _retry_after: e.retryAfter }); } catch { /* the refusal itself is still returned */ }
}
export const codeOf = (e: unknown) => (e instanceof XeroError ? e.code : "XERO_FAILED");

export async function storeTokens(admin: Admin, cfg: XeroConfig, tenantId: string, t: TokenSet): Promise<void> {
  dbFail((await admin.from("xero_tokens").upsert({
    tenant_id: tenantId, refresh_token_enc: await sealToken(cfg.tokenKey, tenantId, t.refreshToken), access_token_enc: await sealToken(cfg.tokenKey, tenantId, t.accessToken),
    access_expires_at: t.expiresAt.toISOString(), refresh_lock_until: null, rotated_at: new Date().toISOString(),
  })).error);
}

/** Step 1: a single-use state bound to this person, this business and the configured callback; returns Xero's consent address. */
export async function startAuthorisation(admin: Admin, tenantId: string, userId: string): Promise<string> {
  requireRelease();
  requireVerified(tenantId, userId);
  const cfg = xeroConfig(env());
  const existing = await admin.from("xero_connections").select("status").eq("tenant_id", tenantId).maybeSingle();
  dbFail(existing.error);
  if (existing.data?.status === "connected") throw new XeroError("XERO_ALREADY_CONNECTED");
  // Written first: if the audit trail isn't there, no sign-in is started.
  await audit(admin, tenantId, userId, "connect_start", "OK", 0, true);
  const state = newState();
  const now = Date.now();
  dbFail((await admin.from("xero_oauth_states").delete().lt("expires_at", new Date(now - 86_400_000).toISOString())).error);
  dbFail((await admin.from("xero_oauth_states").insert({ state_hash: await hashState(state), tenant_id: tenantId, user_id: userId, redirect_uri: cfg.redirectUri, expires_at: new Date(now + STATE_MINUTES * 60_000).toISOString() })).error);
  return authoriseUrl(cfg, state);
}

/** Marks the state used in the same statement that reads it, so it can never work twice. */
export async function consumeState(admin: Admin, state: string, userId: string): Promise<string> {
  requireRelease();
  // The person is checked before the stored state is read or marked used; the business is only known from that state.
  const named = verifiedIdentity(env());
  if (!named) throw new XeroError("XERO_IDENTITY_MISSING");
  if (!sameId(userId, named.personId)) throw new XeroError("XERO_NOT_NAMED");
  const cfg = xeroConfig(env());
  const now = new Date();
  const used = await admin.from("xero_oauth_states").update({ used_at: now.toISOString() }).eq("state_hash", await hashState(state)).is("used_at", null)
    .select("tenant_id, user_id, redirect_uri, expires_at, used_at").maybeSingle();
  dbFail(used.error);
  const tenantId = checkState(used.data, { userId, redirectUri: cfg.redirectUri, now }).tenantId;
  requireVerified(tenantId, userId);
  return tenantId;
}

/** Step 2: swap the code for tokens and keep only the organisations ticked in this authorisation, awaiting an explicit choice. */
export async function completeAuthorisation(admin: Admin, tenantId: string, userId: string, code: string, fetcher: Fetch = realFetch): Promise<void> {
  requireRelease();
  const verified = requireVerified(tenantId, userId);
  const cfg = xeroConfig(env());
  const m = metered(admin, tenantId, fetcher, { lease: null, enforce: true, cap: 5 });
  let issued: TokenSet | null = null;
  let stored = false;
  // Links made in this sign-in, and how many organisations this Xero user had linked before it (null until Xero has said).
  let fresh: string[] = [];
  let already: number | null = null;
  try {
    const existing = await admin.from("xero_connections").select("status").eq("tenant_id", tenantId).maybeSingle();
    dbFail(existing.error);
    if (existing.data?.status === "connected") throw new XeroError("XERO_ALREADY_CONNECTED");
    const tokens = await exchangeCode(m.fetcher, cfg, code);
    issued = tokens;
    const listed = await listConnections(m.fetcher, tokens.accessToken);
    const organisations = grantOrganisations(listed, tokens.authEventId);
    fresh = organisations.filter((o) => o.existing === false).map((o) => o.connectionId);
    already = otherOrganisations(listed, fresh);
    if (!organisations.length) throw new XeroError("XERO_NO_ORGANISATION");
    // The verified organisation must be among those ticked. Nothing is kept for a sign-in that does not include it.
    if (!organisations.some((o) => sameId(o.xeroTenantId, verified.organisationId))) throw new XeroError("XERO_ORGANISATION_MISMATCH");
    await audit(admin, tenantId, userId, "connect_complete", "OK", m.used(), true);
    dbFail((await admin.from("xero_connections").upsert({
      tenant_id: tenantId, status: "pending", xero_tenant_id: null, xero_tenant_name: null, xero_connection_id: null, xero_user_id: tokens.xeroUserId,
      candidates: organisations.map((o) => ({ connection_id: o.connectionId, xero_tenant_id: o.xeroTenantId, name: o.name, verified: sameId(o.xeroTenantId, verified.organisationId), existing: o.existing !== false })), scopes: tokens.scopes.join(" "),
      authorised_by: userId, authorised_at: new Date().toISOString(), selected_at: null, current_run_id: null, last_success_at: null, last_error: null, last_error_at: null, updated_at: new Date().toISOString(),
    })).error);
    dbFail((await admin.from("xero_sync_runs").delete().eq("tenant_id", tenantId)).error);
    await storeTokens(admin, cfg, tenantId, tokens);
    stored = true;
  } catch (e) {
    // Tokens Xero issued but this app did not keep are handed back, so nothing is left authorised without a record here.
    // The hand-back is counted like every other call but never held back, as with disconnect.
    // Revoking ends every link this Xero user made to the app, so it is used only when Xero has shown there is no other.
    // Otherwise only the links this sign-in created are removed, one by one, and the unstored tokens are simply dropped.
    const back = metered(admin, tenantId, fetcher, { lease: null, enforce: false, cap: 8 });
    if (issued && !stored) {
      if (already === 0) { try { await revokeToken(back.fetcher, cfg, issued.refreshToken); } catch { /* nothing more can be done here */ } }
      else if (already !== null) for (const id of fresh.slice(0, 6)) { try { await deleteConnection(back.fetcher, issued.accessToken, id); } catch { /* the rest are still tried */ } }
    }
    await noteRateLimit(admin, tenantId, e);
    await audit(admin, tenantId, userId, "connect_complete", codeOf(e), m.used() + back.used(), false);
    throw e;
  }
}

/** A usable access token for this business; see usableAccessToken for the rotation rules. */
export async function accessToken(admin: Admin, tenantId: string, fetcher: Fetch = realFetch): Promise<string> {
  const cfg = xeroConfig(env());
  return usableAccessToken({
    read: async () => {
      const row = await admin.from("xero_tokens").select("refresh_token_enc, access_token_enc, access_expires_at").eq("tenant_id", tenantId).maybeSingle();
      dbFail(row.error);
      return row.data ? { refreshSealed: row.data.refresh_token_enc, accessSealed: row.data.access_token_enc, accessExpiresAt: row.data.access_expires_at } : null;
    },
    lease: async (refreshSealed) => {
      const lease = await admin.from("xero_tokens").update({ refresh_lock_until: new Date(Date.now() + 30_000).toISOString() }).eq("tenant_id", tenantId)
        .eq("refresh_token_enc", refreshSealed).or(`refresh_lock_until.is.null,refresh_lock_until.lt.${new Date().toISOString()}`).select("tenant_id").maybeSingle();
      dbFail(lease.error);
      return !!lease.data;
    },
    save: (tokens) => storeTokens(admin, cfg, tenantId, tokens),
    release: async () => { await admin.from("xero_tokens").update({ refresh_lock_until: null }).eq("tenant_id", tenantId); },
    markReauthorise: async () => {
      await admin.from("xero_connections").update({ status: "reauthorise", last_error: "XERO_REAUTHORISE", last_error_at: new Date().toISOString() }).eq("tenant_id", tenantId).eq("status", "connected");
    },
  }, cfg, tenantId, fetcher);
}

/**
 * Connection ids at Xero that another business here still relies on (chosen or awaiting a choice). One Xero user can
 * link the same organisation for two businesses; deleting it for one would cut the other off, so these are left alone.
 */
export async function sharedConnectionIds(admin: Admin, tenantId: string): Promise<Set<string>> {
  const others = await admin.from("xero_connections").select("xero_connection_id, candidates").neq("tenant_id", tenantId);
  dbFail(others.error);
  return new Set((others.data ?? []).flatMap((o) => [o.xero_connection_id, ...candidates(o.candidates).map((c) => c.connectionId)]).filter((x): x is string => !!x));
}

function candidates(v: unknown): XeroOrganisation[] {
  return Array.isArray(v) ? v.flatMap((c) => {
    const r = c as Record<string, unknown> | null;
    return r && typeof r["connection_id"] === "string" && typeof r["xero_tenant_id"] === "string" ? [{ connectionId: r["connection_id"], xeroTenantId: r["xero_tenant_id"], name: typeof r["name"] === "string" ? r["name"] : "", existing: r["existing"] !== false }] : [];
  }) : [];
}

/**
 * Step 3: the owner confirms the one verified organisation from this authorisation; no other can be chosen. Other
 * organisations first linked in this sign-in are unlinked at Xero; ones that were linked before it, or that another
 * business here relies on, are left exactly as they were and counted in the answer. Never rebinds a live connection.
 */
export async function chooseOrganisation(admin: Admin, tenantId: string, xeroTenantId: string, fetcher: Fetch = realFetch, userId: string | null = null): Promise<{ leftLinked: number }> {
  requireRelease();
  const verified = requireVerified(tenantId, userId);
  const m = metered(admin, tenantId, fetcher, { lease: null, enforce: true, cap: 12 });
  try {
    const c = await admin.from("xero_connections").select("status, candidates").eq("tenant_id", tenantId).maybeSingle();
    dbFail(c.error);
    if (!c.data || c.data.status !== "pending") throw new XeroError("XERO_NOT_PENDING");
    const all = candidates(c.data.candidates);
    const chosen = all.find((o) => o.xeroTenantId === xeroTenantId);
    if (!chosen) throw new XeroError("XERO_ORGANISATION_NOT_AUTHORISED");
    if (!sameId(chosen.xeroTenantId, verified.organisationId)) throw new XeroError("XERO_ORGANISATION_MISMATCH");
    let leftLinked = 0;
    const token = await accessToken(admin, tenantId, m.fetcher);
    const shared = await sharedConnectionIds(admin, tenantId);
    // Stops at the first organisation that could not be unlinked: the sign-in stays "pending" so the choice can be made
    // again, and nothing is recorded as connected while an unchosen organisation is still authorised at Xero.
    for (const other of all) {
      if (other === chosen) continue;
      if (shared.has(other.connectionId) || other.existing !== false) { leftLinked += 1; continue; }
      if (!(await deleteConnection(m.fetcher, token, other.connectionId, true))) throw new XeroError("XERO_UNLINK_FAILED");
    }
    await audit(admin, tenantId, userId, "choose", "OK", m.used(), true);
    const done = await admin.from("xero_connections").update({ status: "connected", xero_tenant_id: chosen.xeroTenantId, xero_tenant_name: chosen.name, xero_connection_id: chosen.connectionId, candidates: [], selected_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq("tenant_id", tenantId).eq("status", "pending").select("tenant_id").maybeSingle();
    dbFail(done.error);
    if (!done.data) throw new XeroError("XERO_NOT_PENDING");
    return { leftLinked };
  } catch (e) {
    await noteRateLimit(admin, tenantId, e);
    await audit(admin, tenantId, userId, "choose", codeOf(e), m.used(), false);
    throw e;
  }
}

/**
 * Removes this business's link, and is never held back by the release gate, the request budget or a refresh in
 * progress. Each step at Xero is tried on its own: the organisation's connection is deleted, and the refresh token is
 * revoked even when no access token could be obtained (revoked only when no other business here was authorised by the
 * same Xero user, because revoking would cut those off too). Local tokens and copies are always removed, whatever
 * Xero answered. Returns whether Xero confirmed everything.
 */
export async function disconnect(admin: Admin, tenantId: string, fetcher: Fetch = realFetch, userId: string | null = null): Promise<{ confirmedByXero: boolean }> {
  const c = await admin.from("xero_connections").select("xero_connection_id, xero_user_id, candidates").eq("tenant_id", tenantId).maybeSingle();
  dbFail(c.error);
  let confirmed = false;
  const m = metered(admin, tenantId, fetcher, { lease: null, enforce: false, cap: 20 });
  if (c.data) {
    let cfg: XeroConfig | null = null;
    try { cfg = xeroConfig(env()); } catch { cfg = null; }
    if (cfg) {
      let removed = false;
      // Organisations this Xero user still has linked to the app once ours are gone; null when Xero could not be asked.
      let remaining: number | null = null;
      try {
        const token = await accessToken(admin, tenantId, m.fetcher);
        const inUse = await sharedConnectionIds(admin, tenantId);
        // Ours to remove: the chosen organisation, and anything awaiting a choice that this sign-in itself created.
        const ids = [c.data.xero_connection_id, ...candidates(c.data.candidates).filter((o) => o.existing === false || o.connectionId === c.data?.xero_connection_id).map((o) => o.connectionId)].filter((x): x is string => !!x && !inUse.has(x));
        removed = (await Promise.all(ids.map((id) => deleteConnection(m.fetcher, token, id)))).every(Boolean);
        try { remaining = otherOrganisations(await listConnections(m.fetcher, token), ids); } catch { remaining = null; }
      } catch { removed = false; }
      // Revoked only on a clear "no other organisation is linked": revoking would end those links too. When others
      // remain there is nothing more to do at Xero; when Xero could not be asked, the removal is reported as unconfirmed.
      let revoked = remaining !== null;
      try {
        const shared = c.data.xero_user_id ? await admin.from("xero_connections").select("tenant_id", { count: "exact", head: true }).eq("xero_user_id", c.data.xero_user_id).neq("tenant_id", tenantId) : null;
        if (remaining === 0 && shared && !shared.error && (shared.count ?? 0) === 0) {
          // Read again: obtaining the access token above may have replaced the refresh token.
          const t = await admin.from("xero_tokens").select("refresh_token_enc").eq("tenant_id", tenantId).maybeSingle();
          revoked = t.data ? await revokeToken(m.fetcher, cfg, await openToken(cfg.tokenKey, tenantId, t.data.refresh_token_enc)) : false;
        }
      } catch { revoked = false; }
      confirmed = removed && revoked;
    }
  }
  // With the controls installed (migration 0118), one database step removes every copy taken from Xero (including balances chosen
  // for the cash forecast). Without them, the removal is exactly what it has always been.
  let purged = false;
  try { await control(admin, "xero_disconnect_purge", { _tenant: tenantId }); purged = true; } catch { purged = false; }
  if (!purged) {
    dbFail((await admin.from("xero_sync_runs").delete().eq("tenant_id", tenantId)).error);
    dbFail((await admin.from("xero_connections").delete().eq("tenant_id", tenantId)).error);
    dbFail((await admin.from("xero_oauth_states").delete().eq("tenant_id", tenantId)).error);
  }
  await audit(admin, tenantId, userId, "disconnect", !c.data ? "XERO_NOT_CONNECTED" : confirmed ? "OK" : "XERO_UNCONFIRMED", m.used(), false);
  return { confirmedByXero: confirmed };
}

/** One read-only page from Xero's accounting API. */
export async function getPage(fetcher: Fetch, token: string, xeroTenantId: string, path: string, key: string, page: number, modifiedSince: Date | null): Promise<unknown[]> {
  let res: Awaited<ReturnType<Fetch>>;
  try {
    res = await fetcher(`${API}/${path}${path.includes("?") ? "&" : "?"}page=${page}&pageSize=${XERO_PAGE_SIZE}`, { method: "GET", headers: {
      Authorization: `Bearer ${token}`, "xero-tenant-id": xeroTenantId, Accept: "application/json", ...(modifiedSince ? { "If-Modified-Since": modifiedSince.toUTCString() } : {}),
    } });
  } catch (e) { if (e instanceof XeroError) throw e; throw new XeroError("XERO_UNREACHABLE"); }
  if (res.status === 304) return [];
  if (res.status === 429) { const e = new XeroError("XERO_RATE_LIMIT", "status 429"); e.retryAfter = retryAfterSeconds(res); throw e; }
  if (!res.ok) throw new XeroError(res.status === 401 ? "XERO_REAUTHORISE" : res.status === 403 ? "XERO_FORBIDDEN" : "XERO_READ_FAILED", `status ${res.status}`);
  try {
    const rows = (JSON.parse(await res.text()) as Record<string, unknown>)[key];
    if (!Array.isArray(rows)) throw new Error("shape");
    return rows;
  } catch { throw new XeroError("XERO_READ_FAILED", "unreadable response"); }
}

export interface SyncResult { invoices: number; payments: number; skippedOtherCurrency: number }

/**
 * Reads everything first, then stores it as a new run and switches to it in one step. If anything fails, the
 * previous complete copy stays exactly as it was and only the error is recorded. One refresh at a time per business
 * (a lease in the database), spaced out by a cooldown, inside the daily request budget; a "too many requests" answer
 * stops the refresh at once and nothing more is sent until the time Xero gave has passed.
 */
export async function refresh(admin: Admin, tenantId: string, userId: string, fetcher: Fetch = realFetch): Promise<SyncResult> {
  requireRelease();
  const verified = requireVerified(tenantId, userId);
  const c = await admin.from("xero_connections").select("status, xero_tenant_id").eq("tenant_id", tenantId).maybeSingle();
  dbFail(c.error);
  if (!c.data || c.data.status === "pending" || !c.data.xero_tenant_id) throw new XeroError("XERO_NOT_CONNECTED");
  if (c.data.status === "reauthorise") throw new XeroError("XERO_REAUTHORISE");
  const org = c.data.xero_tenant_id;
  // A connection stored for any other organisation is never read from. It is left in place for the owner to disconnect.
  if (!sameId(org, verified.organisationId)) throw new XeroError("XERO_ORGANISATION_MISMATCH");
  let lease: string;
  try {
    const got = await control(admin, "xero_refresh_begin", { _tenant: tenantId, _min_requests: REFRESH_MIN_REQUESTS });
    if (typeof got !== "string" || !got) throw new XeroError("XERO_CONTROLS_MISSING");
    lease = got;
  } catch (e) {
    await audit(admin, tenantId, userId, "refresh", codeOf(e), 0, false);
    throw e;
  }
  const m = metered(admin, tenantId, fetcher, { lease, enforce: true, cap: XERO_REFRESH_MAX_REQUESTS });
  const end = async (outcome: "ok" | "rate_limited" | "failed", retryAfter: number | null) => {
    try { await control(admin, "xero_refresh_end", { _tenant: tenantId, _lease: lease, _outcome: outcome, _retry_after: retryAfter }); } catch { /* the lease lapses on its own */ }
  };
  let runId: string | null = null;
  try {
    const token = await accessToken(admin, tenantId, m.fetcher);
    const since = new Date(Date.now() - XERO_PAID_WINDOW_DAYS * 86_400_000);
    const where = encodeURIComponent('Type=="ACCREC"');
    const open = await readAllXeroPages((p) => getPage(m.fetcher, token, org, `Invoices?where=${where}&Statuses=AUTHORISED`, "Invoices", p, null));
    const paid = await readAllXeroPages((p) => getPage(m.fetcher, token, org, `Invoices?where=${where}&Statuses=PAID`, "Invoices", p, since));
    const pays = await readAllXeroPages((p) => getPage(m.fetcher, token, org, `Payments?where=${encodeURIComponent('Status=="AUTHORISED"')}`, "Payments", p, since));
    const snap = buildXeroSnapshot([...paid, ...open], pays);

    dbFail((await admin.from("xero_sync_runs").delete().eq("tenant_id", tenantId).eq("status", "loading")).error);
    const run = await admin.from("xero_sync_runs").insert({ tenant_id: tenantId, xero_tenant_id: org, started_by: userId, paid_since: since.toISOString().slice(0, 10) }).select("id").single();
    dbFail(run.error);
    runId = run.data?.id ?? null;
    if (!runId) throw new XeroError("XERO_STORE_FAILED");
    const id = runId;
    for (let k = 0; k < snap.invoices.length; k += 500) dbFail((await admin.from("xero_invoice_snapshots").insert(snap.invoices.slice(k, k + 500).map((i) => ({ ...i, tenant_id: tenantId, run_id: id })))).error);
    for (let k = 0; k < snap.payments.length; k += 500) dbFail((await admin.from("xero_payment_snapshots").insert(snap.payments.slice(k, k + 500).map((p) => ({ ...p, tenant_id: tenantId, run_id: id })))).error);
    const live = await admin.rpc("xero_activate_run", { _tenant: tenantId, _run: id, _invoices: snap.invoices.length, _payments: snap.payments.length, _skipped: snap.skippedOtherCurrency });
    if (live.error) throw new XeroError(/XERO_SYNC_SUPERSEDED/.test(live.error.message) ? "XERO_SYNC_SUPERSEDED" : "XERO_STORE_FAILED");
    await end("ok", null);
    await audit(admin, tenantId, userId, "refresh", "OK", m.used(), false);
    return { invoices: snap.invoices.length, payments: snap.payments.length, skippedOtherCurrency: snap.skippedOtherCurrency };
  } catch (e) {
    const code = e instanceof XeroError ? e.code : e instanceof Error && e.message.startsWith("XERO_TOO_MANY") ? "XERO_TOO_MANY" : "XERO_READ_FAILED";
    if (runId) await admin.from("xero_sync_runs").delete().eq("id", runId).eq("status", "loading");
    await admin.from("xero_connections").update({ last_error: code, last_error_at: new Date().toISOString(), ...(code === "XERO_REAUTHORISE" ? { status: "reauthorise" } : {}) }).eq("tenant_id", tenantId).neq("status", "pending");
    await end(code === "XERO_RATE_LIMIT" ? "rate_limited" : "failed", e instanceof XeroError ? e.retryAfter : null);
    await audit(admin, tenantId, userId, "refresh", code, m.used(), false);
    console.error(`[xero] refresh failed: ${code}`);
    throw new XeroError(code);
  }
}
