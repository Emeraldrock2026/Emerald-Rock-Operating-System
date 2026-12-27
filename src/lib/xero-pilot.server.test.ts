import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pilotComplete, pilotConsumeState, pilotDisconnect, pilotRead, pilotStart, pilotStoreState } from "./xero-pilot.server";
import { hashState, openToken, XERO_SCOPES, XeroError, type Fetch } from "./xero/oauth";

/**
 * The restricted pilot's whole server path against an in-memory stand-in for the database and a scripted stand-in for
 * Xero. Every id, name and amount is made up; no network call is made and no real credential is used.
 */
type Row = Record<string, unknown>;
const DAN = "11111111-1111-4111-8111-111111111111", OTHER_OWNER = "22222222-2222-4222-8222-222222222222";
const ERC = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", OTHER_BUSINESS = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ORG = "cccccccc-cccc-4ccc-8ccc-cccccccccccc", ORG2 = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const CONN = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee", CONN2 = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const KEY = "k".repeat(40), CALLBACK = "https://id-preview--zz.lovable.app/xero/callback";
const CONTACT = "Fictional Client ZZ Ltd";

function fakeDb(o: { store?: boolean; controls?: boolean; ordinary?: number } = {}) {
  const tables: Record<string, Row[]> = { xero_pilot_connections: [], xero_pilot_states: [], xero_connections: Array.from({ length: o.ordinary ?? 0 }, (_, i) => ({ tenant_id: `x${i}` })) };
  const audit: Row[] = [];
  const limits = { lease: null as string | null, cooldownUntil: 0, used: 0 };
  let touched = 0;
  const t = (n: string) => (tables[n] ??= []);
  class Q {
    private op = "select"; private tests: ((r: Row) => boolean)[] = []; private payload: Row[] = []; private patch: Row = {}; private head = false;
    constructor(private name: string) { touched += 1; }
    select(_c?: string, opt?: { head?: boolean }) { this.head = !!opt?.head; return this; }
    insert(r: Row) { this.op = "insert"; this.payload = [r]; return this; }
    update(p: Row) { this.op = "update"; this.patch = p; return this; }
    delete() { this.op = "delete"; return this; }
    eq(c: string, v: unknown) { this.tests.push((r) => r[c] === v); return this; }
    lt(c: string, v: string) { this.tests.push((r) => typeof r[c] === "string" && (r[c] as string) < v); return this; }
    is(c: string, v: null) { this.tests.push((r) => (r[c] ?? null) === v); return this; }
    or(expr: string) { const now = expr.split(".lt.")[1] ?? ""; this.tests.push((r) => r["refresh_lock_until"] == null || (r["refresh_lock_until"] as string) < now); return this; }
    maybeSingle() { return this; }
    private run(): { data: unknown; error: { message: string; code?: string } | null; count?: number } {
      if (this.name.startsWith("xero_pilot_") && o.store === false) return { data: null, error: { code: "PGRST205", message: `Could not find the table 'public.${this.name}' in the schema cache` } };
      const rows = t(this.name);
      const hit = (r: Row) => this.tests.every((f) => f(r));
      if (this.op === "insert") {
        if (this.name === "xero_pilot_connections" && rows.length) return { data: null, error: { code: "23505", message: "duplicate key value violates unique constraint" } };
        rows.push({ ...(this.name === "xero_pilot_states" ? { used_at: null } : { authorised_at: new Date().toISOString(), last_read_at: null, last_error: null, refresh_lock_until: null }), ...(this.payload[0] ?? {}) });
        return { data: null, error: null };
      }
      const out = rows.filter(hit);
      if (this.op === "update") for (const r of out) Object.assign(r, this.patch);
      if (this.op === "delete") tables[this.name] = rows.filter((r) => !hit(r));
      if (this.head) return { data: null, error: null, count: out.length };
      return { data: out[0] ?? null, error: null };
    }
    then<A>(res: (v: { data: unknown; error: { message: string; code?: string } | null; count?: number }) => A) { return Promise.resolve(this.run()).then(res); }
  }
  const rpc = (fn: string, a: Record<string, unknown>) => {
    const refuse = (m: string) => Promise.resolve({ data: null, error: { message: m } });
    if (o.controls === false) return refuse(`Could not find the function public.${fn} in the schema cache`);
    if (fn === "xero_requests_reserve") { if (a["_enforce"] !== false && a["_lease"] != null && a["_lease"] !== limits.lease) return refuse("XERO_BUSY: lost"); limits.used += 1; return Promise.resolve({ data: 1, error: null }); }
    if (fn === "xero_refresh_begin") { if (limits.lease) return refuse("XERO_BUSY: running"); if (limits.cooldownUntil > Date.now()) return refuse("XERO_COOLDOWN: wait"); limits.lease = "lease-1"; return Promise.resolve({ data: limits.lease, error: null }); }
    if (fn === "xero_refresh_end") { limits.lease = null; limits.cooldownUntil = Date.now() + 300_000; return Promise.resolve({ data: true, error: null }); }
    if (fn === "xero_audit_write") audit.push({ tenant: a["_tenant"], actor: a["_actor"], action: a["_action"], outcome: a["_outcome"], requests: a["_requests"] });
    return Promise.resolve({ data: null, error: null });
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { admin: { from: (n: string) => new Q(n), rpc } as any, tables, audit, limits, touched: () => touched };
}

const jwt = (claims: Row) => `h.${btoa(JSON.stringify(claims)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}.s`;
function fakeXero(o: { ticked?: string[]; earlier?: string[] } = {}) {
  const calls: { method: string; url: string; org: string | null }[] = [];
  const event = "event-1";
  const ids: Record<string, string> = { [ORG]: CONN, [ORG2]: CONN2 };
  const connections = [
    ...(o.ticked ?? [ORG]).map((org) => ({ id: ids[org], tenantId: org, tenantType: "ORGANISATION", tenantName: `Fictional Org ${org.slice(0, 4)}`, authEventId: event })),
    ...(o.earlier ?? []).map((org) => ({ id: ids[org], tenantId: org, tenantType: "ORGANISATION", tenantName: "Fictional Earlier Org", authEventId: "event-0" })),
  ];
  const reply = (status: number, body: unknown) => Promise.resolve({ ok: status >= 200 && status < 300, status, text: () => Promise.resolve(JSON.stringify(body)) });
  const fetcher: Fetch = (url, init) => {
    const method = init?.method ?? "GET";
    calls.push({ method, url, org: init?.headers?.["xero-tenant-id"] ?? null });
    if (url.endsWith("/connect/token")) return reply(200, { access_token: jwt({ authentication_event_id: event, xero_userid: "xero-user-zz", scope: XERO_SCOPES.split(" ") }), refresh_token: `refresh-${calls.length}`, expires_in: 1800 });
    if (url.endsWith("/connect/revocation")) return reply(200, {});
    if (url.endsWith("/connections")) return reply(200, connections);
    if (url.includes("/connections/")) return reply(204, {});
    if (url.includes("/Invoices?") && url.includes("AUTHORISED")) return reply(200, { Invoices: [{ InvoiceID: "inv-1", Type: "ACCREC", Status: "AUTHORISED", CurrencyCode: "GBP", InvoiceNumber: "ZZ-001", Contact: { Name: CONTACT }, Total: 1234.56, AmountDue: 1234.56, AmountPaid: 0, DateString: "2026-12-01T00:00:00", DueDateString: "2026-12-31T00:00:00" }] });
    if (url.includes("/Invoices?")) return reply(200, { Invoices: [{ InvoiceID: "inv-2", Type: "ACCREC", Status: "PAID", CurrencyCode: "GBP", InvoiceNumber: "ZZ-002", Contact: { Name: CONTACT }, Total: 600, AmountDue: 0, AmountPaid: 600 }] });
    if (url.includes("/Payments?")) return reply(200, { Payments: [{ PaymentID: "pay-1", Status: "AUTHORISED", PaymentType: "ACCRECPAYMENT", Invoice: { InvoiceID: "inv-2" }, Amount: 600, Reference: "ZZ ref" }] });
    return reply(404, {});
  };
  return { fetcher, calls };
}
const code = async (run: () => Promise<unknown>) => { try { await run(); return "OK"; } catch (e) { return e instanceof XeroError ? e.code : `unexpected:${String(e)}`; } };
const open = (over: Record<string, string | undefined> = {}) => {
  const all: Record<string, string | undefined> = { XERO_CLIENT_ID: "client-zz", XERO_CLIENT_SECRET: "secret-zz", XERO_REDIRECT_URI: CALLBACK, XERO_TOKEN_KEY: KEY, XERO_PILOT_RELEASE: "preview-uat", XERO_RELEASE: undefined, XERO_PILOT_USER_ID: DAN, XERO_PILOT_BUSINESS_ID: ERC, XERO_PILOT_ORGANISATION_ID: ORG, ...over };
  for (const [k, v] of Object.entries(all)) { if (v === undefined) vi.stubEnv(k, ""); else vi.stubEnv(k, v); }
};
async function signedIn(db: ReturnType<typeof fakeDb>, x: ReturnType<typeof fakeXero>) {
  const state = new URL(await pilotStart(db.admin, ERC, DAN)).searchParams.get("state") ?? "";
  await pilotComplete(db.admin, await pilotConsumeState(db.admin, state, DAN), DAN, "code-zz", x.fetcher);
  return state;
}

let errors: ReturnType<typeof vi.spyOn>;
beforeEach(() => { open(); errors = vi.spyOn(console, "error").mockImplementation(() => undefined); });
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe("restricted Xero pilot: closed unless everything is exact", () => {
  it("refuses every gated step before touching the database or Xero when a switch or id is wrong", async () => {
    const cases: [string, Record<string, string | undefined>, string, string, string][] = [
      ["pilot switch missing", { XERO_PILOT_RELEASE: undefined }, DAN, ERC, "XERO_NOT_RELEASED"],
      ["pilot switch set to approved", { XERO_PILOT_RELEASE: "approved" }, DAN, ERC, "XERO_NOT_RELEASED"],
      ["ordinary connection in supervised test", { XERO_RELEASE: "preview-uat" }, DAN, ERC, "XERO_PILOT_CONFLICT"],
      ["ordinary connection approved", { XERO_RELEASE: "approved" }, DAN, ERC, "XERO_PILOT_CONFLICT"],
      ["no named person", { XERO_PILOT_USER_ID: undefined }, DAN, ERC, "XERO_PILOT_NOT_CONFIGURED"],
      ["organisation given as a name", { XERO_PILOT_ORGANISATION_ID: "EMERALD ROCK CONSULTANCY LIMITED" }, DAN, ERC, "XERO_PILOT_NOT_CONFIGURED"],
      ["another Owner/Admin of the same business", {}, OTHER_OWNER, ERC, "XERO_PILOT_NOT_ALLOWED"],
      ["the named person in another business", {}, DAN, OTHER_BUSINESS, "XERO_PILOT_NOT_ALLOWED"],
    ];
    for (const [label, over, user, tenant, want] of cases) {
      open(over);
      const db = fakeDb(); const x = fakeXero();
      expect([label, await code(() => pilotStart(db.admin, tenant, user))]).toEqual([label, want]);
      expect([label, await code(() => pilotComplete(db.admin, tenant, user, "code-zz", x.fetcher))]).toEqual([label, want]);
      expect([label, await code(() => pilotRead(db.admin, tenant, user, x.fetcher))]).toEqual([label, want]);
      expect([label, db.touched(), x.calls.length, db.audit.length]).toEqual([label, 0, 0, 0]);
    }
  });
  it("refuses when its own storage, the app settings or the audit trail are missing, or the ordinary connection holds anything", async () => {
    const x = fakeXero();
    expect(await code(() => pilotStart(fakeDb({ store: false }).admin, ERC, DAN))).toBe("XERO_PILOT_STORE_MISSING");
    expect(await code(() => pilotStart(fakeDb({ controls: false }).admin, ERC, DAN))).toBe("XERO_CONTROLS_MISSING");
    expect(await code(() => pilotStart(fakeDb({ ordinary: 1 }).admin, ERC, DAN))).toBe("XERO_PILOT_CONFLICT");
    open({ XERO_CLIENT_SECRET: undefined });
    expect(await code(() => pilotStart(fakeDb().admin, ERC, DAN))).toBe("XERO_NOT_CONFIGURED");
    expect(x.calls).toEqual([]);
  });
});

describe("restricted Xero pilot: sign-in", () => {
  it("starts with read-only permissions and stores only a hash of a pilot-marked, single-use state", async () => {
    const db = fakeDb();
    const url = new URL(await pilotStart(db.admin, ERC, DAN));
    const state = url.searchParams.get("state") ?? "";
    expect([url.searchParams.get("scope"), url.searchParams.get("redirect_uri"), state.startsWith("p.")]).toEqual([XERO_SCOPES, CALLBACK, true]);
    expect(db.tables["xero_pilot_states"]).toHaveLength(1);
    expect(db.tables["xero_pilot_states"]?.[0]?.["state_hash"]).toBe(await hashState(state));
    expect(JSON.stringify(db.tables)).not.toContain(state);
    expect(db.audit).toEqual([{ tenant: ERC, actor: DAN, action: "connect_start", outcome: "OK", requests: 0 }]);
  });
  it("a callback from another signed-in person is refused; a replay, an unmarked state and a state for another business are refused", async () => {
    const db = fakeDb();
    const state = new URL(await pilotStart(db.admin, ERC, DAN)).searchParams.get("state") ?? "";
    expect(await code(() => pilotConsumeState(db.admin, state, OTHER_OWNER))).toBe("XERO_PILOT_NOT_ALLOWED");
    expect(await pilotConsumeState(db.admin, state, DAN)).toBe(ERC);
    expect(await code(() => pilotConsumeState(db.admin, state, DAN))).toBe("XERO_STATE_INVALID");
    expect(await code(() => pilotConsumeState(db.admin, "s".repeat(43), DAN))).toBe("XERO_STATE_INVALID");
    db.tables["xero_pilot_states"]?.push({ state_hash: await hashState("p.other"), tenant_id: OTHER_BUSINESS, user_id: DAN, redirect_uri: CALLBACK, expires_at: new Date(Date.now() + 60_000).toISOString(), used_at: null });
    expect(await code(() => pilotConsumeState(db.admin, "p.other", DAN))).toBe("XERO_STATE_INVALID");
  });
  it("keeps only the named organisation, unlinks any other ticked with it, and seals the tokens for the pilot alone", async () => {
    const db = fakeDb(); const x = fakeXero({ ticked: [ORG2, ORG] });
    await signedIn(db, x);
    const row = db.tables["xero_pilot_connections"]?.[0] ?? {};
    expect([db.tables["xero_pilot_connections"]?.length, row["tenant_id"], row["user_id"], row["xero_tenant_id"], row["xero_connection_id"]]).toEqual([1, ERC, DAN, ORG, CONN]);
    expect(x.calls.filter((c) => c.method === "DELETE").map((c) => c.url)).toEqual([`https://api.xero.com/connections/${CONN2}`]);
    const sealed = String(row["refresh_token_enc"]);
    expect(sealed.startsWith("v1.") && !sealed.includes("refresh-")).toBe(true);
    expect(await openToken(KEY, `pilot:${ERC}`, sealed)).toMatch(/^refresh-/);
    expect(await code(() => openToken(KEY, ERC, sealed))).toBe("XERO_TOKEN_UNREADABLE");
    expect(db.tables["xero_connections"]).toEqual([]);
    expect(Object.keys(db.tables).sort()).toEqual(["xero_connections", "xero_pilot_connections", "xero_pilot_states"]);
    expect(JSON.stringify(db.tables)).not.toContain("Fictional Org");
  });
  it("a different organisation is never kept: its link is removed, the token revoked and nothing stored", async () => {
    const db = fakeDb(); const x = fakeXero({ ticked: [ORG2] });
    expect(await code(() => signedIn(db, x))).toBe("XERO_PILOT_ORGANISATION_MISMATCH");
    expect(db.tables["xero_pilot_connections"]).toEqual([]);
    expect(x.calls.some((c) => c.method === "DELETE" && c.url.endsWith(CONN2))).toBe(true);
    expect(x.calls.some((c) => c.url.endsWith("/connect/revocation"))).toBe(true);
    expect(db.audit.at(-1)).toMatchObject({ action: "connect_complete", outcome: "XERO_PILOT_ORGANISATION_MISMATCH" });
  });
  it("refuses when the same Xero user had already linked another organisation to this app", async () => {
    const db = fakeDb(); const x = fakeXero({ ticked: [ORG], earlier: [ORG2] });
    expect(await code(() => signedIn(db, x))).toBe("XERO_PILOT_OTHER_ORGANISATION");
    expect(db.tables["xero_pilot_connections"]).toEqual([]);
    expect(x.calls.filter((c) => c.method === "DELETE").map((c) => c.url)).toEqual([`https://api.xero.com/connections/${CONN}`]);
    expect(x.calls.some((c) => c.url.endsWith("/connect/revocation"))).toBe(true);
  });
  it("cannot hold a second sign-in", async () => {
    const db = fakeDb(); const x = fakeXero();
    await signedIn(db, x);
    expect(await code(() => pilotStart(db.admin, ERC, DAN))).toBe("XERO_ALREADY_CONNECTED");
  });
});

describe("restricted Xero pilot: manual read and disconnect", () => {
  it("reads by hand for the named organisation only, returns the figures and stores, logs and audits none of them", async () => {
    const db = fakeDb(); const x = fakeXero();
    await signedIn(db, x);
    const before = x.calls.length;
    const view = await pilotRead(db.admin, ERC, DAN, x.fetcher);
    expect([view.invoices.length, view.payments.length, view.invoices[0]?.contact_name, view.requests]).toEqual([2, 1, CONTACT, 3]);
    const reads = x.calls.slice(before);
    expect(reads.every((c) => c.method === "GET" && c.org === ORG && c.url.startsWith("https://api.xero.com/api.xro/2.0/"))).toBe(true);
    const kept = JSON.stringify([db.tables, db.audit, errors.mock.calls]);
    for (const secret of [CONTACT, "ZZ-001", "1234.56", "inv-1", "pay-1", "ZZ ref"]) expect([secret, kept.includes(secret)]).toEqual([secret, false]);
    expect(db.audit.at(-1)).toEqual({ tenant: ERC, actor: DAN, action: "refresh", outcome: "OK", requests: 3 });
    expect(typeof db.tables["xero_pilot_connections"]?.[0]?.["last_read_at"]).toBe("string");
    expect(await code(() => pilotRead(db.admin, ERC, DAN, x.fetcher))).toBe("XERO_COOLDOWN");
    expect(x.calls.length).toBe(before + 3);
  });
  it("sends nothing if the stored sign-in is not for the organisation or person named now", async () => {
    const db = fakeDb(); const x = fakeXero();
    await signedIn(db, x);
    const before = x.calls.length;
    open({ XERO_PILOT_ORGANISATION_ID: ORG2 });
    expect(await code(() => pilotRead(db.admin, ERC, DAN, x.fetcher))).toBe("XERO_PILOT_ORGANISATION_MISMATCH");
    open();
    (db.tables["xero_pilot_connections"]?.[0] ?? {})["user_id"] = OTHER_OWNER;
    expect(await code(() => pilotRead(db.admin, ERC, DAN, x.fetcher))).toBe("XERO_PILOT_ORGANISATION_MISMATCH");
    expect(x.calls.length).toBe(before);
  });
  it("can always be disconnected, even with the pilot closed and its settings removed", async () => {
    const db = fakeDb(); const x = fakeXero();
    await signedIn(db, x);
    open({ XERO_PILOT_RELEASE: undefined, XERO_PILOT_USER_ID: undefined, XERO_PILOT_BUSINESS_ID: undefined, XERO_PILOT_ORGANISATION_ID: undefined });
    expect(await code(() => pilotRead(db.admin, ERC, DAN, x.fetcher))).toBe("XERO_NOT_RELEASED");
    expect(await pilotDisconnect(db.admin, ERC, OTHER_OWNER, x.fetcher)).toEqual({ confirmedByXero: true });
    expect([db.tables["xero_pilot_connections"], db.tables["xero_pilot_states"]]).toEqual([[], []]);
    expect(x.calls.some((c) => c.method === "DELETE" && c.url.endsWith(CONN))).toBe(true);
    expect(x.calls.at(-1)?.url.endsWith("/connect/revocation")).toBe(true);
    expect(db.audit.at(-1)).toMatchObject({ action: "disconnect", outcome: "OK" });
    expect(await pilotDisconnect(db.admin, ERC, DAN, x.fetcher)).toEqual({ confirmedByXero: false });
    expect(await pilotDisconnect(fakeDb({ store: false }).admin, ERC, DAN, x.fetcher)).toEqual({ confirmedByXero: false });
  });
  it("reports what is in place without an id, name or token", async () => {
    const db = fakeDb(); const x = fakeXero();
    expect(await pilotStoreState(fakeDb({ store: false }).admin, ERC)).toMatchObject({ storage: false, connected: false });
    await signedIn(db, x);
    const s = await pilotStoreState(db.admin, ERC);
    expect([s.storage, s.connected, s.ordinaryUnused]).toEqual([true, true, true]);
    expect(Object.keys(s).sort()).toEqual(["authorisedAt", "connected", "lastError", "lastReadAt", "ordinaryUnused", "storage"]);
  });
});
