/**
 * Xero OAuth 2.0 (standard authorisation code flow for a web server app) as small pure functions.
 * Nothing here reads the environment or the database: the caller passes configuration and a fetch function in,
 * so every path can be tested with fixtures and no real Xero call. No token ever appears in an error message.
 * Read-only scopes only; this app never writes to Xero.
 */
export const XERO_SCOPES = "offline_access accounting.invoices.read accounting.payments.read";
export const XERO_AUTHORISE_URL = "https://login.xero.com/identity/connect/authorize";
export const XERO_TOKEN_URL = "https://identity.xero.com/connect/token";
export const XERO_REVOKE_URL = "https://identity.xero.com/connect/revocation";
export const XERO_CONNECTIONS_URL = "https://api.xero.com/connections";
export const XERO_CALLBACK_PATH = "/xero/callback";
export const STATE_MINUTES = 10;

export interface XeroConfig { clientId: string; clientSecret: string; redirectUri: string; tokenKey: string }
export type XeroSetting = "XERO_CLIENT_ID" | "XERO_CLIENT_SECRET" | "XERO_REDIRECT_URI" | "XERO_TOKEN_KEY";
export interface XeroSetup { missing: XeroSetting[]; redirectUri: string | null; redirectProblem: string | null }
export type Fetch = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{ ok: boolean; status: number; text: () => Promise<string>; headers?: { get(name: string): string | null } }>;

export class XeroError extends Error {
  /** Seconds Xero asked us to wait (its Retry-After header), when it said so. */
  retryAfter: number | null = null;
  constructor(public code: string, detail = "") { super(detail ? `${code}: ${detail}` : code); }
}

/* ---------- Release gate: off unless the server setting says otherwise ---------- */

export const XERO_RELEASE_SETTING = "XERO_RELEASE";
export type XeroReleaseMode = "off" | "preview-uat" | "approved";
/** Only two exact values open anything. A missing, blank, mistyped or differently cased value is off. */
export function xeroReleaseMode(setting: string | undefined): XeroReleaseMode {
  return setting === "approved" || setting === "preview-uat" ? setting : "off";
}
/**
 * Whether sign-in, the callback, choosing an organisation and refreshing may run for a request to this host.
 * "preview-uat" opens previews only (for a supervised test); "approved" opens every address. Disconnect never asks.
 */
export function xeroReleased(setting: string | undefined, hostIsPreview: boolean): boolean {
  const mode = xeroReleaseMode(setting);
  return mode === "approved" || (mode === "preview-uat" && hostIsPreview);
}

export type XeroReleaseState = "open" | "off" | "address";
export interface XeroReleaseEvidence {
  /** The server setting XERO_RELEASE. */
  setting: string | undefined;
  /** The address the server itself received the request on. Behind the preview's proxy this is the local hop. */
  requestUrl: string;
  /** The saved callback address (XERO_REDIRECT_URI). */
  redirectUri: string | undefined;
  /** The browser's Origin header, or null. */
  origin: string | null;
  /** X-Forwarded-Host, or null. Only ever used to refuse, never to allow. */
  forwardedHost: string | null;
  /** The preview address the hosting platform gave this server process at start-up, or null when it is not the preview's own server. */
  platformPreviewHost: string | null;
}
const LOCAL = new Set(["localhost", "127.0.0.1"]);
/**
 * The preview address this process was started for, from the platform's own start-up settings, and only when they say
 * this is the preview's server. The published site's server has none of these, so it can never claim to be the preview.
 */
export function platformPreviewHost(env: Record<string, string | undefined>): string | null {
  if (env["LOVABLE_SANDBOX"] !== "1" || env["LOVABLE_DEV_SERVER"] !== "true") return null;
  const h = (env["LOVABLE_PREVIEW_HOST"] ?? "").trim().toLowerCase();
  return /^[a-z0-9.-]+$/.test(h) && !LOCAL.has(h) ? h : null;
}
/**
 * Whether the gated steps may run for this request, and if not, why: the switch is off, or this is not the dedicated
 * address. "approved" opens every address. "preview-uat" opens exactly one: the preview host saved as the callback.
 * A request counts as being to that host in one of two ways only:
 *  - the server received it on that host directly; or
 *  - the server received it on its local hop behind the preview's proxy (the preview's server refuses requests that
 *    name the public host itself), the platform started this process as the preview's server for exactly that host,
 *    and the browser's Origin header is exactly that address. A missing Origin refuses.
 * Headers can only narrow: an Origin or X-Forwarded-Host that names anything else refuses in both cases, and no header
 * is ever enough to open an address by itself.
 */
export function xeroReleaseState(e: XeroReleaseEvidence, isPreview: (hostname: string) => boolean): XeroReleaseState {
  const mode = xeroReleaseMode(e.setting);
  if (mode === "off") return "off";
  if (mode === "approved") return "open";
  let cb: URL, req: URL;
  try { cb = new URL(e.redirectUri ?? ""); req = new URL(e.requestUrl); } catch { return "address"; }
  const cbHost = cb.hostname.toLowerCase(), reqHost = req.hostname.toLowerCase();
  if (!isPreview(cbHost) || cbHost.startsWith("live--")) return "address";
  if (e.origin !== null && e.origin !== cb.origin) return "address";
  if (e.forwardedHost !== null && e.forwardedHost.trim().toLowerCase() !== cb.host.toLowerCase()) return "address";
  if (reqHost === cbHost) return "open";
  const behindPreviewProxy = LOCAL.has(reqHost) && !LOCAL.has(cbHost) && e.platformPreviewHost === cbHost && e.origin === cb.origin;
  return behindPreviewProxy ? "open" : "address";
}

/** Xero's Retry-After in whole seconds, kept between one minute and one day; null when it gave none we can read. */
export function retryAfterSeconds(res: { headers?: { get(name: string): string | null } }): number | null {
  const raw = res.headers?.get("retry-after") ?? res.headers?.get("Retry-After") ?? null;
  if (raw === null || !/^\d{1,6}$/.test(raw.trim())) return null;
  return Math.min(86_400, Math.max(60, Number(raw.trim())));
}

/** The callback must be this app's own /xero/callback over https (http only on localhost), with nothing after it. */
export function redirectProblem(uri: string): string | null {
  let u: URL;
  try { u = new URL(uri); } catch { return "It is not a full web address."; }
  if (u.protocol !== "https:" && !(u.protocol === "http:" && u.hostname === "localhost")) return "It must start with https://.";
  if (u.pathname !== XERO_CALLBACK_PATH) return `It must end with ${XERO_CALLBACK_PATH}.`;
  if (u.search || u.hash || u.username || u.password) return "It must not have anything after the path.";
  if (uri !== `${u.origin}${XERO_CALLBACK_PATH}`) return "It must be written exactly as the address followed by the path, with no trailing slash.";
  return null;
}

export function xeroSetup(env: Record<string, string | undefined>): XeroSetup {
  const names: XeroSetting[] = ["XERO_CLIENT_ID", "XERO_CLIENT_SECRET", "XERO_REDIRECT_URI", "XERO_TOKEN_KEY"];
  const missing = names.filter((n) => !(env[n] ?? "").trim());
  const redirectUri = (env["XERO_REDIRECT_URI"] ?? "").trim() || null;
  const short = !missing.includes("XERO_TOKEN_KEY") && (env["XERO_TOKEN_KEY"] ?? "").trim().length < 32;
  return { missing: short ? [...missing, "XERO_TOKEN_KEY"] : missing, redirectUri, redirectProblem: redirectUri ? redirectProblem(redirectUri) : null };
}

/** Configuration, or a refusal naming only which settings are missing (never their values). */
export function xeroConfig(env: Record<string, string | undefined>): XeroConfig {
  const s = xeroSetup(env);
  if (s.missing.length || s.redirectProblem || !s.redirectUri) throw new XeroError("XERO_NOT_CONFIGURED");
  return { clientId: (env["XERO_CLIENT_ID"] ?? "").trim(), clientSecret: (env["XERO_CLIENT_SECRET"] ?? "").trim(), redirectUri: s.redirectUri, tokenKey: (env["XERO_TOKEN_KEY"] ?? "").trim() };
}

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const utf8 = (s: string) => new TextEncoder().encode(s);

/** A fresh unguessable state. Only its hash is stored, so a database read never yields a usable state. */
export function newState(): string {
  return b64url(crypto.getRandomValues(new Uint8Array(32)));
}

export async function hashState(state: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", utf8(`xero-state:${state}`)));
  return Array.from(d, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function authoriseUrl(cfg: Pick<XeroConfig, "clientId" | "redirectUri">, state: string): string {
  const q = new URLSearchParams({ response_type: "code", client_id: cfg.clientId, redirect_uri: cfg.redirectUri, scope: XERO_SCOPES, state });
  return `${XERO_AUTHORISE_URL}?${q.toString()}`;
}

export interface StateRow { tenant_id: string; user_id: string; redirect_uri: string; expires_at: string; used_at: string | null }

/**
 * The stored state must belong to this signed-in person and to the callback address configured now, and be unused
 * and unexpired. The database marks it used in the same step it is read, so a state works once.
 */
export function checkState(row: StateRow | null, who: { userId: string; redirectUri: string; now: Date }): { tenantId: string } {
  if (!row) throw new XeroError("XERO_STATE_INVALID");
  if (row.user_id !== who.userId) throw new XeroError("XERO_STATE_INVALID");
  if (row.redirect_uri !== who.redirectUri) throw new XeroError("XERO_STATE_INVALID");
  if (Date.parse(row.expires_at) <= who.now.getTime()) throw new XeroError("XERO_STATE_EXPIRED");
  return { tenantId: row.tenant_id };
}

/* ---------- Token protection: AES-256-GCM with a server-only key, bound to the business ---------- */

async function aesKey(tokenKey: string): Promise<CryptoKey> {
  const raw = await crypto.subtle.digest("SHA-256", utf8(`xero-token-key:${tokenKey}`));
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function sealToken(tokenKey: string, tenantId: string, token: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: utf8(`xero:${tenantId}`) }, await aesKey(tokenKey), utf8(token));
  return `v1.${b64url(iv)}.${b64url(new Uint8Array(sealed))}`;
}

/** Fails if the text was altered, belongs to another business, or was sealed with another key. */
export async function openToken(tokenKey: string, tenantId: string, sealed: string): Promise<string> {
  const [v, iv, body] = sealed.split(".");
  if (v !== "v1" || !iv || !body) throw new XeroError("XERO_TOKEN_UNREADABLE");
  try {
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64url(iv), additionalData: utf8(`xero:${tenantId}`) }, await aesKey(tokenKey), fromB64url(body));
    return new TextDecoder().decode(plain);
  } catch {
    throw new XeroError("XERO_TOKEN_UNREADABLE");
  }
}

/* ---------- Token endpoint ---------- */

export interface TokenSet { accessToken: string; refreshToken: string; expiresAt: Date; authEventId: string; xeroUserId: string; scopes: string[] }

/** Reads the claims Xero puts in its access token. The token came straight from Xero over TLS, so it is not re-verified. */
export function tokenClaims(accessToken: string): { authEventId: string; xeroUserId: string; scopes: string[] } {
  try {
    const p = JSON.parse(new TextDecoder().decode(fromB64url(accessToken.split(".")[1] ?? ""))) as Record<string, unknown>;
    const scope = p["scope"];
    return {
      authEventId: typeof p["authentication_event_id"] === "string" ? p["authentication_event_id"] : "",
      xeroUserId: typeof p["xero_userid"] === "string" ? p["xero_userid"] : "",
      scopes: Array.isArray(scope) ? scope.filter((s): s is string => typeof s === "string") : typeof scope === "string" ? scope.split(" ") : [],
    };
  } catch {
    return { authEventId: "", xeroUserId: "", scopes: [] };
  }
}

const basic = (cfg: XeroConfig) => `Basic ${btoa(`${cfg.clientId}:${cfg.clientSecret}`)}`;

async function tokenCall(fetcher: Fetch, cfg: XeroConfig, form: Record<string, string>, now: Date): Promise<TokenSet> {
  let res: Awaited<ReturnType<Fetch>>;
  try {
    res = await fetcher(XERO_TOKEN_URL, { method: "POST", headers: { Authorization: basic(cfg), "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body: new URLSearchParams(form).toString() });
  } catch (e) { if (e instanceof XeroError) throw e; throw new XeroError("XERO_UNREACHABLE"); }
  const text = await res.text();
  let body: Record<string, unknown> = {};
  try { body = JSON.parse(text) as Record<string, unknown>; } catch { /* not JSON */ }
  if (!res.ok) {
    const error = typeof body["error"] === "string" ? body["error"] : "";
    if (error === "invalid_grant") throw new XeroError("XERO_REAUTHORISE");
    if (error === "invalid_client" || error === "unauthorized_client") throw new XeroError("XERO_CLIENT_REJECTED");
    if (res.status === 429) { const e = new XeroError("XERO_RATE_LIMIT"); e.retryAfter = retryAfterSeconds(res); throw e; }
    throw new XeroError("XERO_TOKEN_FAILED", `status ${res.status}`);
  }
  const access = body["access_token"];
  const refresh = body["refresh_token"];
  const expires = Number(body["expires_in"]);
  if (typeof access !== "string" || !access || typeof refresh !== "string" || !refresh || !(expires > 0)) throw new XeroError("XERO_TOKEN_FAILED", "incomplete response");
  return { accessToken: access, refreshToken: refresh, expiresAt: new Date(now.getTime() + expires * 1000), ...tokenClaims(access) };
}

export const exchangeCode = (fetcher: Fetch, cfg: XeroConfig, code: string, now = new Date()) =>
  tokenCall(fetcher, cfg, { grant_type: "authorization_code", code, redirect_uri: cfg.redirectUri }, now);

/** Xero issues a new refresh token every time; the caller must store it before using the access token. */
export const refreshTokens = (fetcher: Fetch, cfg: XeroConfig, refreshToken: string, now = new Date()) =>
  tokenCall(fetcher, cfg, { grant_type: "refresh_token", refresh_token: refreshToken }, now);

/** Asks Xero to revoke the refresh token. true = Xero confirmed. */
export async function revokeToken(fetcher: Fetch, cfg: XeroConfig, refreshToken: string): Promise<boolean> {
  try {
    const res = await fetcher(XERO_REVOKE_URL, { method: "POST", headers: { Authorization: basic(cfg), "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: refreshToken }).toString() });
    return res.ok;
  } catch { return false; }
}

/* ---------- Organisations ---------- */

/**
 * `existing` is true unless Xero's own dates show the link was first made in this sign-in (created and last updated at
 * the same moment). A link that was already there, or whose dates cannot be read, is "existing" and is never unlinked
 * by this app on someone's behalf.
 */
export interface XeroOrganisation { connectionId: string; xeroTenantId: string; name: string; existing?: boolean }

/** Only organisations the user ticked in THIS authorisation. Earlier grants and other tenant types are never listed. */
export function grantOrganisations(connections: unknown, authEventId: string): XeroOrganisation[] {
  if (!Array.isArray(connections) || !authEventId) return [];
  const out: XeroOrganisation[] = [];
  for (const c of connections) {
    if (!c || typeof c !== "object") continue;
    const r = c as Record<string, unknown>;
    if (r["authEventId"] !== authEventId || r["tenantType"] !== "ORGANISATION") continue;
    if (typeof r["id"] !== "string" || typeof r["tenantId"] !== "string") continue;
    if (out.some((o) => o.xeroTenantId === r["tenantId"])) continue;
    const made = r["createdDateUtc"], changed = r["updatedDateUtc"];
    out.push({ connectionId: r["id"], xeroTenantId: r["tenantId"], name: typeof r["tenantName"] === "string" ? r["tenantName"].slice(0, 200) : "", existing: !(typeof made === "string" && made !== "" && made === changed) });
  }
  return out;
}

/**
 * How many organisations this Xero user has linked to the app apart from the ones named. null when the list cannot be
 * read. Revoking a sign-in at Xero ends every link that user made to the app, so callers revoke only on a clear 0.
 */
export function otherOrganisations(connections: unknown, exceptConnectionIds: readonly string[]): number | null {
  if (!Array.isArray(connections)) return null;
  return connections.filter((c) => {
    const r = c && typeof c === "object" ? (c as Record<string, unknown>) : null;
    return !!r && r["tenantType"] === "ORGANISATION" && typeof r["id"] === "string" && !exceptConnectionIds.includes(r["id"]);
  }).length;
}

export async function listConnections(fetcher: Fetch, accessToken: string): Promise<unknown> {
  let res: Awaited<ReturnType<Fetch>>;
  try { res = await fetcher(XERO_CONNECTIONS_URL, { method: "GET", headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" } }); } catch (e) { if (e instanceof XeroError) throw e; throw new XeroError("XERO_UNREACHABLE"); }
  if (res.status === 429) { const e = new XeroError("XERO_RATE_LIMIT"); e.retryAfter = retryAfterSeconds(res); throw e; }
  if (!res.ok) throw new XeroError(res.status === 401 ? "XERO_REAUTHORISE" : "XERO_READ_FAILED", `status ${res.status}`);
  try { return JSON.parse(await res.text()) as unknown; } catch { throw new XeroError("XERO_READ_FAILED", "unreadable response"); }
}

/**
 * Removes one organisation's link to this app at Xero. true = removed or already gone. With `strict`, a refusal by this
 * app's own request limits and a "too many requests" answer from Xero are thrown rather than reported as false, so the
 * caller stops and Xero's wait is honoured; without it (disconnect) every failure is simply "not confirmed".
 */
export async function deleteConnection(fetcher: Fetch, accessToken: string, connectionId: string, strict = false): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/i.test(connectionId)) return false;
  let res: Awaited<ReturnType<Fetch>>;
  try {
    res = await fetcher(`${XERO_CONNECTIONS_URL}/${connectionId}`, { method: "DELETE", headers: { Authorization: `Bearer ${accessToken}` } });
  } catch (e) { if (strict && e instanceof XeroError) throw e; return false; }
  if (strict && res.status === 429) { const e = new XeroError("XERO_RATE_LIMIT"); e.retryAfter = retryAfterSeconds(res); throw e; }
  return res.ok || res.status === 404;
}

/* ---------- Refresh rotation ---------- */

export interface TokenStore {
  read(): Promise<{ refreshSealed: string; accessSealed: string; accessExpiresAt: string } | null>;
  /** true = this caller alone may refresh the token it just read. */
  lease(refreshSealed: string): Promise<boolean>;
  /** Stores the new pair and ends the lease. */
  save(tokens: TokenSet): Promise<void>;
  release(): Promise<void>;
  markReauthorise(): Promise<void>;
}

/**
 * A usable access token. Xero replaces the refresh token on every use, so only the caller holding the lease may
 * refresh, and the new pair is stored before the access token is handed back. Anyone else waits and reads the
 * stored result. A refused refresh marks the connection as needing re-authorisation; a passing fault changes nothing.
 */
export async function usableAccessToken(store: TokenStore, cfg: XeroConfig, tenantId: string, fetcher: Fetch,
  clock: { now: () => Date; wait: (ms: number) => Promise<void> } = { now: () => new Date(), wait: (ms) => new Promise((r) => setTimeout(r, ms)) }): Promise<string> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const row = await store.read();
    if (!row) throw new XeroError("XERO_NOT_CONNECTED");
    if (Date.parse(row.accessExpiresAt) - clock.now().getTime() > 90_000) return openToken(cfg.tokenKey, tenantId, row.accessSealed);
    if (!(await store.lease(row.refreshSealed))) { await clock.wait(1500); continue; }
    try {
      const fresh = await refreshTokens(fetcher, cfg, await openToken(cfg.tokenKey, tenantId, row.refreshSealed), clock.now());
      // Xero has already retired the old refresh token, so a failed save is tried once more before giving up.
      try { await store.save(fresh); } catch { await store.save(fresh); }
      return fresh.accessToken;
    } catch (e) {
      await store.release();
      if (e instanceof XeroError && (e.code === "XERO_REAUTHORISE" || e.code === "XERO_TOKEN_UNREADABLE")) {
        await store.markReauthorise();
        throw new XeroError("XERO_REAUTHORISE");
      }
      throw e;
    }
  }
  throw new XeroError("XERO_BUSY");
}
