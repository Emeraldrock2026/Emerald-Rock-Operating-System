import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { buildXeroSnapshot, readAllXeroPages, XERO_PAID_WINDOW_DAYS } from "@/lib/domain/xero-sync";
import { audit, control, getPage, metered, noteRateLimit, realFetch, XERO_REFRESH_MAX_REQUESTS } from "@/lib/xero.server";
import {
  authoriseUrl, checkState, deleteConnection, exchangeCode, grantOrganisations, hashState, listConnections, newState, openToken, revokeToken, sealToken,
  STATE_MINUTES, usableAccessToken, XeroError, xeroConfig, type Fetch, type TokenSet, type XeroConfig,
} from "@/lib/xero/oauth";
import { earlierOrganisations, pilotAllowlist, pilotEnvRefusal, pilotId, pinOrganisation, XERO_PILOT_STATE_PREFIX, type PilotAllowlist, type PilotView } from "@/lib/xero/pilot";

/**
 * Server-only work for the restricted Xero pilot (see xero/pilot.ts and docs/xero/pilot.md).
 *
 * Kept apart from the ordinary connection: its sign-in lives in xero_pilot_connections / xero_pilot_states, which no
 * signed-in user can read and no other code reads, and it never writes to the ordinary connection, its tokens, the stored
 * copies, cash or exports. Invoices and payments are read on request, returned to the caller and not stored anywhere.
 * Every step re-checks the switches and the three allowlisted ids on its first line, before the database or Xero is
 * touched; disconnect alone never asks, so the sign-in can always be removed. Every call to Xero is counted through
 * metered(), and audit lines carry codes and counts only. Tokens are sealed with a pilot-only binding, so a sealed
 * token copied into another table or business cannot be opened.
 */
type Admin = SupabaseClient<Database>;
type Reply<T> = { data: T | null; error: { message: string; code?: string } | null; count?: number | null };
/* eslint-disable @typescript-eslint/no-explicit-any -- the pilot tables are proposed, so they are not in the generated types yet */
const loose = (admin: Admin) => admin as unknown as { from(table: string): any };
/* eslint-enable @typescript-eslint/no-explicit-any */
const CONNECTIONS = "xero_pilot_connections";
const STATES = "xero_pilot_states";
const env = () => process.env as Record<string, string | undefined>;
const binding = (tenantId: string) => `pilot:${tenantId}`;
const codeOf = (e: unknown) => (e instanceof XeroError ? e.code : "XERO_FAILED");
const missingTable = (error: { message: string; code?: string } | null) => !!error && (error.code === "PGRST205" || error.code === "42P01" || /could not find the table|does not exist/i.test(error.message));
const dbFail = (error: { message: string; code?: string } | null) => { if (error) throw new XeroError(missingTable(error) ? "XERO_PILOT_STORE_MISSING" : "XERO_STORE_FAILED"); };

function requirePilot(userId: string, tenantId: string): PilotAllowlist {
  const refusal = pilotEnvRefusal(env(), userId, tenantId);
  const { allow } = pilotAllowlist(env());
  if (refusal || !allow) throw new XeroError(refusal ?? "XERO_PILOT_NOT_CONFIGURED");
  return allow;
}

interface PilotRow {
  tenant_id: string; user_id: string; xero_tenant_id: string; xero_connection_id: string; refresh_token_enc: string; access_token_enc: string;
  access_expires_at: string; authorised_at: string; last_read_at: string | null; last_error: string | null;
}
const COLUMNS = "tenant_id, user_id, xero_tenant_id, xero_connection_id, refresh_token_enc, access_token_enc, access_expires_at, authorised_at, last_read_at, last_error";
async function readRow(admin: Admin, tenantId: string): Promise<PilotRow | null> {
  const r = (await loose(admin).from(CONNECTIONS).select(COLUMNS).eq("tenant_id", tenantId).maybeSingle()) as Reply<PilotRow>;
  dbFail(r.error);
  return r.data;
}
/** The ordinary connection must hold nothing for any business, so removing an organisation here can never cut one off there. */
async function ordinaryUnused(admin: Admin): Promise<boolean> {
  const r = await admin.from("xero_connections").select("tenant_id", { count: "exact", head: true });
  if (r.error) throw new XeroError("XERO_STORE_FAILED");
  return (r.count ?? 0) === 0;
}

export interface PilotStoreState { storage: boolean; ordinaryUnused: boolean; connected: boolean; authorisedAt: string | null; lastReadAt: string | null; lastError: string | null }
/** What the pilot holds for this business: whether its storage exists and a sign-in is kept. Times and a short code only. */
export async function pilotStoreState(admin: Admin, tenantId: string): Promise<PilotStoreState> {
  let row: PilotRow | null = null;
  let storage = true;
  try { row = await readRow(admin, tenantId); } catch { storage = false; }
  let unused = false;
  try { unused = await ordinaryUnused(admin); } catch { unused = false; }
  return { storage, ordinaryUnused: unused, connected: !!row, authorisedAt: row?.authorised_at ?? null, lastReadAt: row?.last_read_at ?? null, lastError: row?.last_error ?? null };
}

/** Step 1: a single-use state bound to the named person, the named business and the registered callback. */
export async function pilotStart(admin: Admin, tenantId: string, userId: string): Promise<string> {
  requirePilot(userId, tenantId);
  const cfg = xeroConfig(env());
  if (await readRow(admin, tenantId)) throw new XeroError("XERO_ALREADY_CONNECTED");
  if (!(await ordinaryUnused(admin))) throw new XeroError("XERO_PILOT_CONFLICT");
  await audit(admin, tenantId, userId, "connect_start", "OK", 0, true);
  const state = `${XERO_PILOT_STATE_PREFIX}${newState()}`;
  const now = Date.now();
  dbFail(((await loose(admin).from(STATES).delete().lt("expires_at", new Date(now - 86_400_000).toISOString())) as Reply<unknown>).error);
  dbFail(((await loose(admin).from(STATES).insert({ state_hash: await hashState(state), tenant_id: tenantId, user_id: userId, redirect_uri: cfg.redirectUri, expires_at: new Date(now + STATE_MINUTES * 60_000).toISOString() })) as Reply<unknown>).error);
  return authoriseUrl(cfg, state);
}

/**
 * The state is marked used in the statement that reads it. It must have been started by this same named person, for
 * the named business, with the callback configured now; a state started by anyone else is spent and refused.
 */
export async function pilotConsumeState(admin: Admin, state: string, userId: string): Promise<string> {
  const refusal = pilotEnvRefusal(env(), userId, null);
  if (refusal) throw new XeroError(refusal);
  const cfg = xeroConfig(env());
  if (!state.startsWith(XERO_PILOT_STATE_PREFIX)) throw new XeroError("XERO_STATE_INVALID");
  const now = new Date();
  const used = (await loose(admin).from(STATES).update({ used_at: now.toISOString() }).eq("state_hash", await hashState(state)).is("used_at", null)
    .select("tenant_id, user_id, redirect_uri, expires_at, used_at").maybeSingle()) as Reply<{ tenant_id: string; user_id: string; redirect_uri: string; expires_at: string; used_at: string | null }>;
  dbFail(used.error);
  const { tenantId } = checkState(used.data, { userId, redirectUri: cfg.redirectUri, now });
  if (pilotEnvRefusal(env(), userId, tenantId)) throw new XeroError("XERO_STATE_INVALID");
  return tenantId;
}

/**
 * Step 2: swap the code for tokens and keep them only if the named organisation was ticked. Any other organisation
 * ticked in this sign-in is unlinked first. If the named one is absent, another organisation was already linked to
 * this app by the same Xero user, or anything else fails, everything this sign-in granted is handed back to Xero and
 * nothing is stored. There is no choosing step: the organisation is fixed by the server setting.
 */
export async function pilotComplete(admin: Admin, tenantId: string, userId: string, code: string, fetcher: Fetch = realFetch): Promise<void> {
  const allow = requirePilot(userId, tenantId);
  const cfg = xeroConfig(env());
  const m = metered(admin, tenantId, fetcher, { lease: null, enforce: true, cap: 10 });
  let issued: TokenSet | null = null;
  let granted: string[] = [];
  let stored = false;
  try {
    if (await readRow(admin, tenantId)) throw new XeroError("XERO_ALREADY_CONNECTED");
    if (!(await ordinaryUnused(admin))) throw new XeroError("XERO_PILOT_CONFLICT");
    const tokens = await exchangeCode(m.fetcher, cfg, code);
    issued = tokens;
    const connections = await listConnections(m.fetcher, tokens.accessToken);
    const organisations = grantOrganisations(connections, tokens.authEventId);
    granted = organisations.map((o) => o.connectionId);
    if (!organisations.length) throw new XeroError("XERO_NO_ORGANISATION");
    const { pinned, others } = pinOrganisation(organisations, allow.organisationId);
    if (!pinned) throw new XeroError("XERO_PILOT_ORGANISATION_MISMATCH");
    if (earlierOrganisations(connections, tokens.authEventId, allow.organisationId) > 0) throw new XeroError("XERO_PILOT_OTHER_ORGANISATION");
    for (const other of others) if (!(await deleteConnection(m.fetcher, tokens.accessToken, other.connectionId, true))) throw new XeroError("XERO_UNLINK_FAILED");
    await audit(admin, tenantId, userId, "connect_complete", "OK", m.used(), true);
    dbFail(((await loose(admin).from(CONNECTIONS).insert({
      tenant_id: tenantId, user_id: userId, xero_tenant_id: pilotId(pinned.xeroTenantId), xero_connection_id: pinned.connectionId, xero_user_id: tokens.xeroUserId, scopes: tokens.scopes.join(" "),
      refresh_token_enc: await sealToken(cfg.tokenKey, binding(tenantId), tokens.refreshToken), access_token_enc: await sealToken(cfg.tokenKey, binding(tenantId), tokens.accessToken),
      access_expires_at: tokens.expiresAt.toISOString(),
    })) as Reply<unknown>).error);
    stored = true;
  } catch (e) {
    // Counted like every other call, never held back: whatever Xero granted in this sign-in is removed and the token revoked.
    const back = metered(admin, tenantId, fetcher, { lease: null, enforce: false, cap: 12 });
    if (issued && !stored) {
      for (const id of granted) { try { await deleteConnection(back.fetcher, issued.accessToken, id); } catch { /* the revoke below still runs */ } }
      try { await revokeToken(back.fetcher, cfg, issued.refreshToken); } catch { /* nothing more can be done here */ }
    }
    await noteRateLimit(admin, tenantId, e);
    await audit(admin, tenantId, userId, "connect_complete", codeOf(e), m.used() + back.used(), false);
    throw e;
  }
}

async function pilotAccessToken(admin: Admin, cfg: XeroConfig, tenantId: string, fetcher: Fetch): Promise<string> {
  const t = () => loose(admin).from(CONNECTIONS);
  return usableAccessToken({
    read: async () => { const row = await readRow(admin, tenantId); return row ? { refreshSealed: row.refresh_token_enc, accessSealed: row.access_token_enc, accessExpiresAt: row.access_expires_at } : null; },
    lease: async (refreshSealed) => {
      const lease = (await t().update({ refresh_lock_until: new Date(Date.now() + 30_000).toISOString() }).eq("tenant_id", tenantId).eq("refresh_token_enc", refreshSealed)
        .or(`refresh_lock_until.is.null,refresh_lock_until.lt.${new Date().toISOString()}`).select("tenant_id").maybeSingle()) as Reply<{ tenant_id: string }>;
      dbFail(lease.error);
      return !!lease.data;
    },
    save: async (tokens) => {
      dbFail(((await t().update({
        refresh_token_enc: await sealToken(cfg.tokenKey, binding(tenantId), tokens.refreshToken), access_token_enc: await sealToken(cfg.tokenKey, binding(tenantId), tokens.accessToken),
        access_expires_at: tokens.expiresAt.toISOString(), refresh_lock_until: null, rotated_at: new Date().toISOString(),
      }).eq("tenant_id", tenantId)) as Reply<unknown>).error);
    },
    release: async () => { await t().update({ refresh_lock_until: null }).eq("tenant_id", tenantId); },
    markReauthorise: async () => { await t().update({ last_error: "XERO_REAUTHORISE", last_error_at: new Date().toISOString() }).eq("tenant_id", tenantId); },
  }, cfg, binding(tenantId), fetcher);
}


/**
 * One manual, read-only look at the named organisation. The stored sign-in must have been made by this same person
 * and be for exactly the organisation in the server setting, or nothing is sent. What comes back is returned to the
 * caller and nowhere else: no invoice, payment, name or amount is stored, logged or cached; only the time and a short
 * outcome code are kept. One read at a time, spaced by the same cooldown and daily budget as the ordinary refresh.
 */
export async function pilotRead(admin: Admin, tenantId: string, userId: string, fetcher: Fetch = realFetch): Promise<PilotView> {
  const allow = requirePilot(userId, tenantId);
  const cfg = xeroConfig(env());
  const row = await readRow(admin, tenantId);
  if (!row) throw new XeroError("XERO_NOT_CONNECTED");
  if (pilotId(row.user_id) !== allow.userId || pilotId(row.xero_tenant_id) !== allow.organisationId) throw new XeroError("XERO_PILOT_ORGANISATION_MISMATCH");
  const org = allow.organisationId;
  let lease: string;
  try {
    const got = await control(admin, "xero_refresh_begin", { _tenant: tenantId, _min_requests: 3 });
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
  try {
    const token = await pilotAccessToken(admin, cfg, tenantId, m.fetcher);
    const since = new Date(Date.now() - XERO_PAID_WINDOW_DAYS * 86_400_000);
    const where = encodeURIComponent('Type=="ACCREC"');
    const open = await readAllXeroPages((p) => getPage(m.fetcher, token, org, `Invoices?where=${where}&Statuses=AUTHORISED`, "Invoices", p, null));
    const paid = await readAllXeroPages((p) => getPage(m.fetcher, token, org, `Invoices?where=${where}&Statuses=PAID`, "Invoices", p, since));
    const pays = await readAllXeroPages((p) => getPage(m.fetcher, token, org, `Payments?where=${encodeURIComponent('Status=="AUTHORISED"')}`, "Payments", p, since));
    const snap = buildXeroSnapshot([...paid, ...open], pays);
    const readAt = new Date().toISOString();
    await loose(admin).from(CONNECTIONS).update({ last_read_at: readAt, last_error: null, last_error_at: null }).eq("tenant_id", tenantId);
    await end("ok", null);
    await audit(admin, tenantId, userId, "refresh", "OK", m.used(), false);
    return { invoices: snap.invoices, payments: snap.payments, skippedOtherCurrency: snap.skippedOtherCurrency, readAt, requests: m.used() };
  } catch (e) {
    const code = e instanceof XeroError ? e.code : e instanceof Error && e.message.startsWith("XERO_TOO_MANY") ? "XERO_TOO_MANY" : "XERO_READ_FAILED";
    await loose(admin).from(CONNECTIONS).update({ last_error: code, last_error_at: new Date().toISOString() }).eq("tenant_id", tenantId);
    await end(code === "XERO_RATE_LIMIT" ? "rate_limited" : "failed", e instanceof XeroError ? e.retryAfter : null);
    await audit(admin, tenantId, userId, "refresh", code, m.used(), false);
    console.error(`[xero pilot] read failed: ${code}`);
    throw new XeroError(code);
  }
}

/**
 * Removes the pilot's sign-in. Never held back by the switches, the allowlist, acceptance or the request budget, so it
 * works after the pilot is closed. The organisation's link is deleted at Xero and the refresh token revoked, each
 * tried on its own; the stored sign-in and any pending sign-in are always removed, whatever Xero answered.
 */
export async function pilotDisconnect(admin: Admin, tenantId: string, userId: string | null, fetcher: Fetch = realFetch): Promise<{ confirmedByXero: boolean }> {
  let row: PilotRow | null = null;
  try { row = await readRow(admin, tenantId); } catch (e) { if (!(e instanceof XeroError) || e.code !== "XERO_PILOT_STORE_MISSING") throw e; }
  let confirmed = false;
  const m = metered(admin, tenantId, fetcher, { lease: null, enforce: false, cap: 6 });
  if (row) {
    let cfg: XeroConfig | null = null;
    try { cfg = xeroConfig(env()); } catch { cfg = null; }
    if (cfg) {
      let removed = false;
      try { removed = await deleteConnection(m.fetcher, await pilotAccessToken(admin, cfg, tenantId, m.fetcher), row.xero_connection_id); } catch { removed = false; }
      let revoked = false;
      try {
        // Read again: obtaining the access token above may have replaced the refresh token.
        const latest = await readRow(admin, tenantId);
        revoked = latest ? await revokeToken(m.fetcher, cfg, await openToken(cfg.tokenKey, binding(tenantId), latest.refresh_token_enc)) : false;
      } catch { revoked = false; }
      confirmed = removed && revoked;
    }
    dbFail(((await loose(admin).from(CONNECTIONS).delete().eq("tenant_id", tenantId)) as Reply<unknown>).error);
    dbFail(((await loose(admin).from(STATES).delete().eq("tenant_id", tenantId)) as Reply<unknown>).error);
  }
  await audit(admin, tenantId, userId, "disconnect", !row ? "XERO_NOT_CONNECTED" : confirmed ? "OK" : "XERO_UNCONFIRMED", m.used(), false);
  return { confirmedByXero: confirmed };
}
