import { describe, expect, it } from "vitest";
import { authoriseUrl, checkState, deleteConnection, exchangeCode, grantOrganisations, otherOrganisations, hashState, newState, openToken, redirectProblem, refreshTokens, revokeToken, sealToken, tokenClaims, usableAccessToken, XeroError, xeroConfig, xeroSetup, type Fetch, type TokenSet, type TokenStore, type XeroConfig } from "./oauth";

const cfg: XeroConfig = { clientId: "CLIENT", clientSecret: "SECRET-VALUE", redirectUri: "https://os.example.com/xero/callback", tokenKey: "k".repeat(64) };
const jwt = (claims: object) => `h.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.s`;
const ACCESS = jwt({ authentication_event_id: "evt-1", xero_userid: "user-1", scope: ["offline_access", "accounting.invoices.read", "accounting.payments.read"] });
const reply = (status: number, body: unknown): Fetch => async () => ({ ok: status >= 200 && status < 300, status, text: async () => (typeof body === "string" ? body : JSON.stringify(body)) });
const code = async (p: Promise<unknown>) => { try { await p; return "no error"; } catch (e) { return e instanceof XeroError ? e.code : String(e); } };

describe("Xero configuration", () => {
  it("names missing settings without their values and builds nothing until complete", () => {
    expect(xeroSetup({}).missing).toEqual(["XERO_CLIENT_ID", "XERO_CLIENT_SECRET", "XERO_REDIRECT_URI", "XERO_TOKEN_KEY"]);
    expect(xeroSetup({ XERO_CLIENT_ID: "a", XERO_CLIENT_SECRET: "b", XERO_REDIRECT_URI: cfg.redirectUri, XERO_TOKEN_KEY: "short" }).missing).toEqual(["XERO_TOKEN_KEY"]);
    expect(() => xeroConfig({ XERO_CLIENT_ID: "a" })).toThrow("XERO_NOT_CONFIGURED");
    expect(xeroConfig({ XERO_CLIENT_ID: "a", XERO_CLIENT_SECRET: "b", XERO_REDIRECT_URI: cfg.redirectUri, XERO_TOKEN_KEY: cfg.tokenKey }).redirectUri).toBe(cfg.redirectUri);
  });
  it("accepts only this app's exact https callback", () => {
    expect(redirectProblem("https://os.example.com/xero/callback")).toBeNull();
    expect(redirectProblem("http://localhost/xero/callback")).toBeNull();
    for (const bad of ["http://os.example.com/xero/callback", "https://os.example.com/xero/callback/", "https://os.example.com/xero/callback?x=1", "https://os.example.com/other", "https://u:p@os.example.com/xero/callback", "nonsense", "https://OS.example.com/xero/callback#a"]) {
      expect(redirectProblem(bad), bad).not.toBeNull();
    }
    expect(() => xeroConfig({ XERO_CLIENT_ID: "a", XERO_CLIENT_SECRET: "b", XERO_REDIRECT_URI: "https://x.test/cb", XERO_TOKEN_KEY: cfg.tokenKey })).toThrow("XERO_NOT_CONFIGURED");
  });
  it("asks Xero for read-only scopes and never puts the secret in the address", () => {
    const u = new URL(authoriseUrl(cfg, "STATE"));
    expect(u.origin + u.pathname).toBe("https://login.xero.com/identity/connect/authorize");
    expect(u.searchParams.get("scope")).toBe("offline_access accounting.invoices.read accounting.payments.read");
    expect(u.searchParams.get("redirect_uri")).toBe(cfg.redirectUri);
    expect(u.searchParams.get("response_type")).toBe("code");
    expect(u.searchParams.get("state")).toBe("STATE");
    expect(u.toString()).not.toContain("SECRET-VALUE");
  });
});

describe("Xero state", () => {
  const row = { tenant_id: "t1", user_id: "u1", redirect_uri: cfg.redirectUri, expires_at: "2026-12-19T12:10:00Z", used_at: null };
  const who = { userId: "u1", redirectUri: cfg.redirectUri, now: new Date("2026-12-19T12:05:00Z") };
  it("is unguessable and stored only as a hash", async () => {
    const a = newState();
    expect(a).not.toBe(newState());
    expect(a.length).toBeGreaterThanOrEqual(43);
    expect(await hashState(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(await hashState(a)).not.toContain(a);
  });
  it("is bound to the person, the business and the exact callback, and expires", () => {
    expect(checkState(row, who)).toEqual({ tenantId: "t1" });
    expect(() => checkState(null, who)).toThrow("XERO_STATE_INVALID");
    expect(() => checkState(row, { ...who, userId: "u2" })).toThrow("XERO_STATE_INVALID");
    expect(() => checkState(row, { ...who, redirectUri: "https://evil.example/xero/callback" })).toThrow("XERO_STATE_INVALID");
    expect(() => checkState(row, { ...who, now: new Date("2026-12-19T12:10:00Z") })).toThrow("XERO_STATE_EXPIRED");
  });
});

describe("Xero token protection", () => {
  it("round-trips, and refuses another business, another key or altered text", async () => {
    const sealed = await sealToken(cfg.tokenKey, "tenant-a", "refresh-token-value");
    expect(sealed).not.toContain("refresh-token-value");
    expect(await sealToken(cfg.tokenKey, "tenant-a", "refresh-token-value")).not.toBe(sealed);
    expect(await openToken(cfg.tokenKey, "tenant-a", sealed)).toBe("refresh-token-value");
    expect(await code(openToken(cfg.tokenKey, "tenant-b", sealed))).toBe("XERO_TOKEN_UNREADABLE");
    expect(await code(openToken("z".repeat(64), "tenant-a", sealed))).toBe("XERO_TOKEN_UNREADABLE");
    expect(await code(openToken(cfg.tokenKey, "tenant-a", `${sealed.slice(0, -2)}AA`))).toBe("XERO_TOKEN_UNREADABLE");
    expect(await code(openToken(cfg.tokenKey, "tenant-a", "plain"))).toBe("XERO_TOKEN_UNREADABLE");
  });
});

describe("Xero token endpoint", () => {
  const now = new Date("2026-12-19T12:00:00Z");
  it("exchanges a code with the exact callback and client credentials in the header", async () => {
    let seen: Parameters<Fetch> | null = null;
    const f: Fetch = async (...a) => { seen = a; return { ok: true, status: 200, text: async () => JSON.stringify({ access_token: ACCESS, refresh_token: "R1", expires_in: 1800 }) }; };
    const t = await exchangeCode(f, cfg, "CODE", now);
    expect(t).toMatchObject({ refreshToken: "R1", authEventId: "evt-1", xeroUserId: "user-1" });
    expect(t.expiresAt.toISOString()).toBe("2026-12-19T12:30:00.000Z");
    const [url, init] = seen!;
    expect(url).toBe("https://identity.xero.com/connect/token");
    expect(init?.headers?.["Authorization"]).toBe(`Basic ${Buffer.from("CLIENT:SECRET-VALUE").toString("base64")}`);
    const body = new URLSearchParams(init?.body);
    expect(Object.fromEntries(body)).toEqual({ grant_type: "authorization_code", code: "CODE", redirect_uri: cfg.redirectUri });
  });
  it("returns the rotated refresh token and never the old one", async () => {
    const t = await refreshTokens(reply(200, { access_token: ACCESS, refresh_token: "R2", expires_in: 1800 }), cfg, "R1", now);
    expect(t.refreshToken).toBe("R2");
  });
  it("turns failures into codes that carry no token or secret", async () => {
    expect(await code(refreshTokens(reply(400, { error: "invalid_grant" }), cfg, "R1"))).toBe("XERO_REAUTHORISE");
    expect(await code(exchangeCode(reply(401, { error: "invalid_client" }), cfg, "C"))).toBe("XERO_CLIENT_REJECTED");
    expect(await code(refreshTokens(reply(429, ""), cfg, "R1"))).toBe("XERO_RATE_LIMIT");
    expect(await code(refreshTokens(reply(200, { access_token: ACCESS }), cfg, "R1"))).toBe("XERO_TOKEN_FAILED");
    expect(await code(refreshTokens(async () => { throw new Error("socket R1 SECRET-VALUE"); }, cfg, "R1"))).toBe("XERO_UNREACHABLE");
    try { await refreshTokens(reply(500, "boom R1 SECRET-VALUE"), cfg, "R1"); } catch (e) { expect(String(e)).not.toMatch(/R1|SECRET-VALUE/); }
  });
  it("reads claims, and copes with a token that is not a JWT", () => {
    expect(tokenClaims(ACCESS).scopes).toContain("accounting.invoices.read");
    expect(tokenClaims("garbage")).toEqual({ authEventId: "", xeroUserId: "", scopes: [] });
  });
  it("reports whether Xero confirmed a revocation or a removed connection", async () => {
    expect(await revokeToken(reply(200, ""), cfg, "R1")).toBe(true);
    expect(await revokeToken(reply(400, ""), cfg, "R1")).toBe(false);
    expect(await deleteConnection(reply(204, ""), "A", "0b6f1f6e-3c1b-4d6f-9d7e-0a1b2c3d4e5f")).toBe(true);
    expect(await deleteConnection(reply(404, ""), "A", "0b6f1f6e-3c1b-4d6f-9d7e-0a1b2c3d4e5f")).toBe(true);
    expect(await deleteConnection(reply(204, ""), "A", "../other")).toBe(false);
  });
});

describe("Xero organisations", () => {
  it("lists only organisations ticked in this authorisation", () => {
    const connections = [
      { id: "c1", authEventId: "evt-1", tenantId: "org-1", tenantType: "ORGANISATION", tenantName: "Emerald Rock Ltd" },
      { id: "c2", authEventId: "evt-0", tenantId: "org-2", tenantType: "ORGANISATION", tenantName: "Earlier grant" },
      { id: "c3", authEventId: "evt-1", tenantId: "pm-1", tenantType: "PRACTICEMANAGER", tenantName: "Practice" },
      { id: "c4", authEventId: "evt-1", tenantId: "org-1", tenantType: "ORGANISATION", tenantName: "Duplicate" },
      null, "x",
    ];
    expect(grantOrganisations(connections, "evt-1")).toEqual([{ connectionId: "c1", xeroTenantId: "org-1", name: "Emerald Rock Ltd", existing: true }]);
    // Only a link whose created and updated times are the same was first made in this sign-in; unreadable dates count as existing.
    const dated = (created: unknown, updated: unknown) => grantOrganisations([{ id: "c9", authEventId: "evt-1", tenantId: "org-9", tenantType: "ORGANISATION", createdDateUtc: created, updatedDateUtc: updated }], "evt-1")[0]?.existing;
    expect([dated("2026-12-27T10:00:00", "2026-12-27T10:00:00"), dated("2026-01-01T10:00:00", "2026-12-27T10:00:00"), dated("", ""), dated(1, 1), dated(undefined, "2026-12-27T10:00:00")]).toEqual([false, true, true, true, true]);
    expect([otherOrganisations(connections, []), otherOrganisations(connections, ["c1", "c4"]), otherOrganisations(connections, ["c1", "c2", "c4"]), otherOrganisations(null, []), otherOrganisations({}, [])]).toEqual([3, 1, 0, null, null]);
    expect(grantOrganisations(connections, "")).toEqual([]);
    expect(grantOrganisations({ nope: true }, "evt-1")).toEqual([]);
  });
});

describe("Xero refresh rotation", () => {
  const T0 = new Date("2026-12-19T12:00:00Z");
  async function fixture(expiresAt: string) {
    const state = { refresh: "R1", access: "A1", expiresAt, leased: false, reauth: 0, saves: [] as string[], calls: [] as string[] };
    const seal = (v: string) => sealToken(cfg.tokenKey, "t1", v);
    const store: TokenStore = {
      read: async () => ({ refreshSealed: await seal(state.refresh), accessSealed: await seal(state.access), accessExpiresAt: state.expiresAt }),
      lease: async () => { if (state.leased) return false; state.leased = true; return true; },
      save: async (t: TokenSet) => { state.refresh = t.refreshToken; state.access = t.accessToken; state.expiresAt = t.expiresAt.toISOString(); state.leased = false; state.saves.push(t.refreshToken); },
      release: async () => { state.leased = false; },
      markReauthorise: async () => { state.reauth++; },
    };
    // The fake store's lease ignores which sealed text was read; the real one also checks it is still the stored one.
    const clock = { now: () => T0, wait: () => new Promise<void>((r) => setTimeout(r, 10)) };
    return { state, store, clock };
  }
  const rotating = (state: { calls: string[] }): Fetch => async (_u, init) => {
    const used = new URLSearchParams(init?.body).get("refresh_token") ?? "";
    state.calls.push(used);
    await new Promise((r) => setTimeout(r, 5));
    return { ok: true, status: 200, text: async () => JSON.stringify({ access_token: `A-after-${used}`, refresh_token: `R-after-${used}`, expires_in: 1800 }) };
  };
  it("uses a still-valid access token without calling Xero", async () => {
    const { state, store, clock } = await fixture("2026-12-19T12:20:00Z");
    expect(await usableAccessToken(store, cfg, "t1", rotating(state), clock)).toBe("A1");
    expect(state.calls).toEqual([]);
  });
  it("stores the rotated refresh token before handing back the new access token", async () => {
    const { state, store, clock } = await fixture("2026-12-19T12:00:30Z");
    expect(await usableAccessToken(store, cfg, "t1", rotating(state), clock)).toBe("A-after-R1");
    expect(state.calls).toEqual(["R1"]);
    expect(state.saves).toEqual(["R-after-R1"]);
    expect(state.leased).toBe(false);
  });
  it("spends a refresh token once when two requests arrive together", async () => {
    const { state, store, clock } = await fixture("2026-12-19T11:00:00Z");
    const f = rotating(state);
    const [a, b] = await Promise.all([usableAccessToken(store, cfg, "t1", f, clock), usableAccessToken(store, cfg, "t1", f, clock)]);
    expect(state.calls).toEqual(["R1"]);
    expect(a).toBe("A-after-R1");
    expect(b).toBe("A-after-R1");
  });
  it("marks the connection for re-authorisation when Xero refuses the refresh token", async () => {
    const { state, store, clock } = await fixture("2026-12-19T11:00:00Z");
    expect(await code(usableAccessToken(store, cfg, "t1", reply(400, { error: "invalid_grant" }), clock))).toBe("XERO_REAUTHORISE");
    expect([state.reauth, state.leased, state.refresh]).toEqual([1, false, "R1"]);
  });
  it("leaves everything as it was after a passing fault", async () => {
    const { state, store, clock } = await fixture("2026-12-19T11:00:00Z");
    expect(await code(usableAccessToken(store, cfg, "t1", reply(503, ""), clock))).toBe("XERO_TOKEN_FAILED");
    expect([state.reauth, state.leased, state.refresh, state.saves.length]).toEqual([0, false, "R1", 0]);
  });
  it("says there is no connection when no token is stored", async () => {
    const { store, clock } = await fixture("2026-12-19T11:00:00Z");
    expect(await code(usableAccessToken({ ...store, read: async () => null }, cfg, "t1", reply(200, {}), clock))).toBe("XERO_NOT_CONNECTED");
  });
});
