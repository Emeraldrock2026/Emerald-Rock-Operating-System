import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { buildXeroSnapshot, readAllXeroPages, XERO_PAGE_SIZE, XERO_PAID_WINDOW_DAYS } from "@/lib/domain/xero-sync";
import {
  authoriseUrl, checkState, deleteConnection, exchangeCode, grantOrganisations, hashState, listConnections, newState, openToken, revokeToken,
  sealToken, STATE_MINUTES, usableAccessToken, XeroError, xeroConfig, xeroSetup, type Fetch, type TokenSet, type XeroConfig, type XeroOrganisation, type XeroSetup,
} from "@/lib/xero/oauth";

/**
 * Server-only Xero work for one business. Callers (xero.functions.ts) have already checked, as the signed-in
 * person, that they are an Owner/Admin with Commercial on for this business; only then is the service client
 * used, because tokens and OAuth states are unreadable to every signed-in user. Tokens are sealed before they are
 * stored and are never returned, logged or put in an error. Only GET requests are ever sent to Xero's accounting API.
 */
type Admin = SupabaseClient<Database>;
const API = "https://api.xero.com/api.xro/2.0";
const realFetch: Fetch = (url, init) => fetch(url, init);
const env = () => process.env as Record<string, string | undefined>;
const dbFail = (error: { message: string } | null) => { if (error) throw new XeroError("XERO_STORE_FAILED"); };

export function setup(): XeroSetup { return xeroSetup(env()); }

async function storeTokens(admin: Admin, cfg: XeroConfig, tenantId: string, t: TokenSet): Promise<void> {
  dbFail((await admin.from("xero_tokens").upsert({
    tenant_id: tenantId, refresh_token_enc: await sealToken(cfg.tokenKey, tenantId, t.refreshToken), access_token_enc: await sealToken(cfg.tokenKey, tenantId, t.accessToken),
    access_expires_at: t.expiresAt.toISOString(), refresh_lock_until: null, rotated_at: new Date().toISOString(),
  })).error);
}

/** Step 1: a single-use state bound to this person, this business and the configured callback; returns Xero's consent address. */
export async function startAuthorisation(admin: Admin, tenantId: string, userId: string): Promise<string> {
  const cfg = xeroConfig(env());
  const existing = await admin.from("xero_connections").select("status").eq("tenant_id", tenantId).maybeSingle();
  dbFail(existing.error);
  if (existing.data?.status === "connected") throw new XeroError("XERO_ALREADY_CONNECTED");
  const state = newState();
  const now = Date.now();
  dbFail((await admin.from("xero_oauth_states").delete().lt("expires_at", new Date(now - 86_400_000).toISOString())).error);
  dbFail((await admin.from("xero_oauth_states").insert({ state_hash: await hashState(state), tenant_id: tenantId, user_id: userId, redirect_uri: cfg.redirectUri, expires_at: new Date(now + STATE_MINUTES * 60_000).toISOString() })).error);
  return authoriseUrl(cfg, state);
}

/** Marks the state used in the same statement that reads it, so it can never work twice. */
export async function consumeState(admin: Admin, state: string, userId: string): Promise<string> {
  const cfg = xeroConfig(env());
  const now = new Date();
  const used = await admin.from("xero_oauth_states").update({ used_at: now.toISOString() }).eq("state_hash", await hashState(state)).is("used_at", null)
    .select("tenant_id, user_id, redirect_uri, expires_at, used_at").maybeSingle();
  dbFail(used.error);
  return checkState(used.data, { userId, redirectUri: cfg.redirectUri, now }).tenantId;
}

/** Step 2: swap the code for tokens and keep only the organisations ticked in this authorisation, awaiting an explicit choice. */
export async function completeAuthorisation(admin: Admin, tenantId: string, userId: string, code: string, fetcher: Fetch = realFetch): Promise<void> {
  const cfg = xeroConfig(env());
  const existing = await admin.from("xero_connections").select("status").eq("tenant_id", tenantId).maybeSingle();
  dbFail(existing.error);
  if (existing.data?.status === "connected") throw new XeroError("XERO_ALREADY_CONNECTED");
  const tokens = await exchangeCode(fetcher, cfg, code);
  const organisations = grantOrganisations(await listConnections(fetcher, tokens.accessToken), tokens.authEventId);
  if (!organisations.length) {
    await revokeToken(fetcher, cfg, tokens.refreshToken);
    throw new XeroError("XERO_NO_ORGANISATION");
  }
  dbFail((await admin.from("xero_connections").upsert({
    tenant_id: tenantId, status: "pending", xero_tenant_id: null, xero_tenant_name: null, xero_connection_id: null, xero_user_id: tokens.xeroUserId,
    candidates: organisations.map((o) => ({ connection_id: o.connectionId, xero_tenant_id: o.xeroTenantId, name: o.name })), scopes: tokens.scopes.join(" "),
    authorised_by: userId, authorised_at: new Date().toISOString(), selected_at: null, current_run_id: null, last_success_at: null, last_error: null, last_error_at: null, updated_at: new Date().toISOString(),
  })).error);
  dbFail((await admin.from("xero_sync_runs").delete().eq("tenant_id", tenantId)).error);
  await storeTokens(admin, cfg, tenantId, tokens);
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
async function sharedConnectionIds(admin: Admin, tenantId: string): Promise<Set<string>> {
  const others = await admin.from("xero_connections").select("xero_connection_id, candidates").neq("tenant_id", tenantId);
  dbFail(others.error);
  return new Set((others.data ?? []).flatMap((o) => [o.xero_connection_id, ...candidates(o.candidates).map((c) => c.connectionId)]).filter((x): x is string => !!x));
}

function candidates(v: unknown): XeroOrganisation[] {
  return Array.isArray(v) ? v.flatMap((c) => {
    const r = c as Record<string, unknown> | null;
    return r && typeof r["connection_id"] === "string" && typeof r["xero_tenant_id"] === "string" ? [{ connectionId: r["connection_id"], xeroTenantId: r["xero_tenant_id"], name: typeof r["name"] === "string" ? r["name"] : "" }] : [];
  }) : [];
}

/** Step 3: the owner names one organisation from this authorisation. The others are unlinked at Xero. Never rebinds a live connection. */
export async function chooseOrganisation(admin: Admin, tenantId: string, xeroTenantId: string, fetcher: Fetch = realFetch): Promise<void> {
  const c = await admin.from("xero_connections").select("status, candidates").eq("tenant_id", tenantId).maybeSingle();
  dbFail(c.error);
  if (!c.data || c.data.status !== "pending") throw new XeroError("XERO_NOT_PENDING");
  const all = candidates(c.data.candidates);
  const chosen = all.find((o) => o.xeroTenantId === xeroTenantId);
  if (!chosen) throw new XeroError("XERO_ORGANISATION_NOT_AUTHORISED");
  const token = await accessToken(admin, tenantId, fetcher);
  const shared = await sharedConnectionIds(admin, tenantId);
  for (const other of all) if (other !== chosen && !shared.has(other.connectionId)) await deleteConnection(fetcher, token, other.connectionId);
  const done = await admin.from("xero_connections").update({ status: "connected", xero_tenant_id: chosen.xeroTenantId, xero_tenant_name: chosen.name, xero_connection_id: chosen.connectionId, candidates: [], selected_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq("tenant_id", tenantId).eq("status", "pending").select("tenant_id").maybeSingle();
  dbFail(done.error);
  if (!done.data) throw new XeroError("XERO_NOT_PENDING");
}

/**
 * Removes this business's link. The organisation's connection is deleted at Xero; the refresh token is revoked only
 * when no other business here was authorised by the same Xero user, because revoking would cut those off too.
 * Local tokens and copies are always removed, whatever Xero answered. Returns whether Xero confirmed.
 */
export async function disconnect(admin: Admin, tenantId: string, fetcher: Fetch = realFetch): Promise<{ confirmedByXero: boolean }> {
  const c = await admin.from("xero_connections").select("xero_connection_id, xero_user_id, candidates").eq("tenant_id", tenantId).maybeSingle();
  dbFail(c.error);
  let confirmed = false;
  if (c.data) {
    try {
      const cfg = xeroConfig(env());
      const token = await accessToken(admin, tenantId, fetcher);
      const inUse = await sharedConnectionIds(admin, tenantId);
      const ids = [c.data.xero_connection_id, ...candidates(c.data.candidates).map((o) => o.connectionId)].filter((x): x is string => !!x && !inUse.has(x));
      confirmed = (await Promise.all(ids.map((id) => deleteConnection(fetcher, token, id)))).every(Boolean);
      const shared = c.data.xero_user_id ? await admin.from("xero_connections").select("tenant_id", { count: "exact", head: true }).eq("xero_user_id", c.data.xero_user_id).neq("tenant_id", tenantId) : null;
      if (shared && !shared.error && (shared.count ?? 0) === 0) {
        const t = await admin.from("xero_tokens").select("refresh_token_enc").eq("tenant_id", tenantId).maybeSingle();
        if (t.data) confirmed = (await revokeToken(fetcher, cfg, await openToken(cfg.tokenKey, tenantId, t.data.refresh_token_enc))) && confirmed;
      }
    } catch { confirmed = false; }
  }
  dbFail((await admin.from("xero_sync_runs").delete().eq("tenant_id", tenantId)).error);
  dbFail((await admin.from("xero_connections").delete().eq("tenant_id", tenantId)).error);
  dbFail((await admin.from("xero_oauth_states").delete().eq("tenant_id", tenantId)).error);
  return { confirmedByXero: confirmed };
}

/** One read-only page from Xero's accounting API. */
async function getPage(fetcher: Fetch, token: string, xeroTenantId: string, path: string, key: string, page: number, modifiedSince: Date | null): Promise<unknown[]> {
  let res: Awaited<ReturnType<Fetch>>;
  try {
    res = await fetcher(`${API}/${path}${path.includes("?") ? "&" : "?"}page=${page}&pageSize=${XERO_PAGE_SIZE}`, { method: "GET", headers: {
      Authorization: `Bearer ${token}`, "xero-tenant-id": xeroTenantId, Accept: "application/json", ...(modifiedSince ? { "If-Modified-Since": modifiedSince.toUTCString() } : {}),
    } });
  } catch { throw new XeroError("XERO_UNREACHABLE"); }
  if (res.status === 304) return [];
  if (!res.ok) throw new XeroError(res.status === 401 ? "XERO_REAUTHORISE" : res.status === 403 ? "XERO_FORBIDDEN" : res.status === 429 ? "XERO_RATE_LIMIT" : "XERO_READ_FAILED", `status ${res.status}`);
  try {
    const rows = (JSON.parse(await res.text()) as Record<string, unknown>)[key];
    if (!Array.isArray(rows)) throw new Error("shape");
    return rows;
  } catch { throw new XeroError("XERO_READ_FAILED", "unreadable response"); }
}

export interface SyncResult { invoices: number; payments: number; skippedOtherCurrency: number }

/**
 * Reads everything first, then stores it as a new run and switches to it in one step. If anything fails, the
 * previous complete copy stays exactly as it was and only the error is recorded.
 */
export async function refresh(admin: Admin, tenantId: string, userId: string, fetcher: Fetch = realFetch): Promise<SyncResult> {
  const c = await admin.from("xero_connections").select("status, xero_tenant_id").eq("tenant_id", tenantId).maybeSingle();
  dbFail(c.error);
  if (!c.data || c.data.status === "pending" || !c.data.xero_tenant_id) throw new XeroError("XERO_NOT_CONNECTED");
  if (c.data.status === "reauthorise") throw new XeroError("XERO_REAUTHORISE");
  const org = c.data.xero_tenant_id;
  let runId: string | null = null;
  try {
    const token = await accessToken(admin, tenantId, fetcher);
    const since = new Date(Date.now() - XERO_PAID_WINDOW_DAYS * 86_400_000);
    const where = encodeURIComponent('Type=="ACCREC"');
    const open = await readAllXeroPages((p) => getPage(fetcher, token, org, `Invoices?where=${where}&Statuses=AUTHORISED`, "Invoices", p, null));
    const paid = await readAllXeroPages((p) => getPage(fetcher, token, org, `Invoices?where=${where}&Statuses=PAID`, "Invoices", p, since));
    const pays = await readAllXeroPages((p) => getPage(fetcher, token, org, `Payments?where=${encodeURIComponent('Status=="AUTHORISED"')}`, "Payments", p, since));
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
    return { invoices: snap.invoices.length, payments: snap.payments.length, skippedOtherCurrency: snap.skippedOtherCurrency };
  } catch (e) {
    const code = e instanceof XeroError ? e.code : e instanceof Error && e.message.startsWith("XERO_TOO_MANY") ? "XERO_TOO_MANY" : "XERO_READ_FAILED";
    if (runId) await admin.from("xero_sync_runs").delete().eq("id", runId).eq("status", "loading");
    await admin.from("xero_connections").update({ last_error: code, last_error_at: new Date().toISOString(), ...(code === "XERO_REAUTHORISE" ? { status: "reauthorise" } : {}) }).eq("tenant_id", tenantId).neq("status", "pending");
    console.error(`[xero] refresh failed: ${code}`);
    throw new XeroError(code);
  }
}
