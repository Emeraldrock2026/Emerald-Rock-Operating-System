import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { chooseOrganisation, completeAuthorisation, consumeState, disconnect, refresh, setup, startAuthorisation } from "./xero.server";
import { XeroError, type Fetch } from "./xero/oauth";

/**
 * The whole server path, sign-in to refresh to disconnect, against an in-memory stand-in for the database and a
 * scripted stand-in for Xero. No network call is made and no real credential is used.
 */
type Row = Record<string, unknown>;
const PK: Record<string, string> = { xero_connections: "tenant_id", xero_tokens: "tenant_id", xero_oauth_states: "state_hash" };
let seq = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`;

const CONTROL_FNS = ["xero_requests_reserve", "xero_refresh_begin", "xero_refresh_end", "xero_note_rate_limit", "xero_audit_write", "xero_disconnect_purge"];
function fakeDb(o: { controls?: boolean } = {}) {
  const tables: Record<string, Row[]> = { xero_connections: [], xero_tokens: [], xero_oauth_states: [], xero_sync_runs: [], xero_invoice_snapshots: [], xero_payment_snapshots: [], xero_cash_selections: [] };
  // A stand-in for the proposed controls, with the same refusals as drizzle/migrations/0118_xero_compliance_controls.sql.
  const limits = { installed: o.controls !== false, budget: 800, used: 0, lease: null as string | null, cooldownUntil: 0, blockedUntil: 0, lastRetryAfter: null as number | null };
  const audit: Row[] = [];
  const rpcCalls: string[] = [];
  let touched = 0;
  const refuse = (m: string) => ({ data: null, error: { message: m } });
  const controls = (fn: string, a: Record<string, unknown>): { data: unknown; error: { message: string } | null } => {
    if (!limits.installed) return refuse(`Could not find the function public.${fn} in the schema cache`);
    const now = Date.now();
    if (fn === "xero_requests_reserve") {
      const n = Number(a["_n"]);
      if (a["_enforce"] !== false) {
        if (a["_lease"] != null && a["_lease"] !== limits.lease) return refuse("XERO_BUSY: this refresh no longer holds the connection");
        if (limits.blockedUntil > now) return refuse("XERO_COOLDOWN: Xero asked this app to wait");
        if (limits.used + n > limits.budget) return refuse("XERO_DAILY_BUDGET: used up");
      }
      limits.used += n;
      return { data: Math.max(limits.budget - limits.used, 0), error: null };
    }
    if (fn === "xero_refresh_begin") {
      if (limits.lease) return refuse("XERO_BUSY: another refresh is running");
      if (Math.max(limits.cooldownUntil, limits.blockedUntil) > now) return refuse("XERO_COOLDOWN: wait");
      if (limits.used + Number(a["_min_requests"]) > limits.budget) return refuse("XERO_DAILY_BUDGET: used up");
      limits.lease = uuid();
      return { data: limits.lease, error: null };
    }
    if (fn === "xero_refresh_end") {
      if (!limits.lease || a["_lease"] !== limits.lease) return { data: false, error: null };
      const wait = a["_outcome"] === "ok" ? 300 : a["_outcome"] === "rate_limited" ? Math.min(Math.max((a["_retry_after"] as number | null) ?? 900, 60), 86_400) : 60;
      limits.lease = null; limits.cooldownUntil = now + wait * 1000;
      if (a["_outcome"] === "rate_limited") { limits.blockedUntil = now + wait * 1000; limits.lastRetryAfter = (a["_retry_after"] as number | null) ?? null; }
      return { data: true, error: null };
    }
    if (fn === "xero_note_rate_limit") { limits.blockedUntil = now + Math.min(Math.max((a["_retry_after"] as number | null) ?? 900, 60), 86_400) * 1000; return { data: null, error: null }; }
    if (fn === "xero_audit_write") { audit.push({ tenant: a["_tenant"], actor: a["_actor"], action: a["_action"], outcome: a["_outcome"], requests: a["_requests"] }); return { data: null, error: null }; }
    const mine = (r: Row) => r["tenant_id"] === a["_tenant"];
    for (const name of ["xero_sync_runs", "xero_cash_selections", "xero_connections", "xero_oauth_states"]) tables[name] = t(name).filter((r) => !mine(r));
    cascade(); limits.lease = null;
    return { data: {}, error: null };
  };
  const t = (name: string) => (tables[name] ??= []);
  const cascade = () => {
    tables["xero_tokens"] = t("xero_tokens").filter((r) => t("xero_connections").some((c) => c["tenant_id"] === r["tenant_id"]));
    for (const s of ["xero_invoice_snapshots", "xero_payment_snapshots"]) tables[s] = t(s).filter((r) => t("xero_sync_runs").some((x) => x["id"] === r["run_id"]));
  };
  class Q {
    private op: "select" | "insert" | "upsert" | "update" | "delete" = "select";
    private tests: ((r: Row) => boolean)[] = [];
    private payload: Row[] = [];
    private patch: Row = {};
    private one: "maybe" | "single" | null = null;
    private head = false;
    constructor(private name: string) { touched += 1; }
    select(_c?: string, o?: { head?: boolean }) { this.head = !!o?.head; return this; }
    insert(rows: Row | Row[]) { this.op = "insert"; this.payload = Array.isArray(rows) ? rows : [rows]; return this; }
    upsert(row: Row) { this.op = "upsert"; this.payload = [row]; return this; }
    update(patch: Row) { this.op = "update"; this.patch = patch; return this; }
    delete() { this.op = "delete"; return this; }
    eq(c: string, v: unknown) { this.tests.push((r) => r[c] === v); return this; }
    neq(c: string, v: unknown) { this.tests.push((r) => r[c] !== v); return this; }
    lt(c: string, v: string) { this.tests.push((r) => typeof r[c] === "string" && (r[c] as string) < v); return this; }
    is(c: string, v: null) { this.tests.push((r) => (r[c] ?? null) === v); return this; }
    or(expr: string) { const now = expr.split(".lt.")[1] ?? ""; this.tests.push((r) => r["refresh_lock_until"] == null || (r["refresh_lock_until"] as string) < now); return this; }
    maybeSingle() { this.one = "maybe"; return this; }
    single() { this.one = "single"; return this; }
    private run(): { data: unknown; error: null; count: number } {
      const rows = t(this.name);
      const hit = (r: Row) => this.tests.every((f) => f(r));
      let out: Row[] = [];
      if (this.op === "select") out = rows.filter(hit);
      if (this.op === "insert") { out = this.payload.map((r) => ({ ...(this.name === "xero_sync_runs" ? { id: uuid(), status: "loading" } : {}), ...(this.name === "xero_oauth_states" ? { used_at: null } : {}), ...r })); rows.push(...out); }
      if (this.op === "upsert") { const k = PK[this.name] ?? "id"; const row = this.payload[0] ?? {}; const old = rows.find((r) => r[k] === row[k]); if (old) Object.assign(old, row); else rows.push({ ...row }); out = [row]; }
      if (this.op === "update") { out = rows.filter(hit); for (const r of out) Object.assign(r, this.patch); }
      if (this.op === "delete") { out = rows.filter(hit); tables[this.name] = rows.filter((r) => !hit(r)); cascade(); }
      return { data: this.head ? null : this.one ? out[0] ?? null : out, error: null, count: out.length };
    }
    then<A>(done: (v: { data: unknown; error: null; count: number }) => A) { return Promise.resolve(this.run()).then(done); }
  }
  const admin = {
    from: (name: string) => new Q(name),
    rpc: async (fn: string, a: { _tenant: string; _run: string; _invoices: number; _payments: number }) => {
      rpcCalls.push(fn);
      if (CONTROL_FNS.includes(fn)) return controls(fn, a as unknown as Record<string, unknown>);
      const c = t("xero_connections").find((r) => r["tenant_id"] === a._tenant);
      const run = t("xero_sync_runs").find((r) => r["id"] === a._run);
      if (!c || !run || c["status"] !== "connected" || c["xero_tenant_id"] !== run["xero_tenant_id"]) return { data: null, error: { message: "XERO_SYNC_SUPERSEDED" } };
      if (t("xero_invoice_snapshots").filter((r) => r["run_id"] === a._run).length !== a._invoices || t("xero_payment_snapshots").filter((r) => r["run_id"] === a._run).length !== a._payments) return { data: null, error: { message: "XERO_SYNC_INCOMPLETE" } };
      run["status"] = "complete";
      Object.assign(c, { current_run_id: a._run, last_success_at: new Date().toISOString(), last_error: null });
      tables["xero_sync_runs"] = t("xero_sync_runs").filter((r) => r["id"] === a._run); cascade();
      return { data: null, error: null };
    },
  };
  return { tables, admin: admin as never, limits, audit, rpcCalls, touched: () => touched, rest: () => { limits.cooldownUntil = 0; limits.blockedUntil = 0; } };
}

const jwt = (claims: object) => `h.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.s`;
const ORG_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ORG_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const CONN_A = "11111111-1111-4111-8111-111111111111";
const CONN_B = "22222222-2222-4222-8222-222222222222";
const CONN_OLD = "33333333-3333-4333-8333-333333333333";
const TENANT = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const USER = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

function fakeXero() {
  const calls: { method: string; url: string }[] = [];
  const s = { refresh: "refresh-1", issued: 1, invoicesStatus: 200, deleteStatus: 204, earlier: true, bExisting: false, onlyB: false, gone: [] as string[], failFromPage: 0, retryAfter: null as string | null, grant: "ok" as "ok" | "invalid_grant", open: [] as unknown[], paid: [] as unknown[], payments: [] as unknown[] };
  const access = () => jwt({ authentication_event_id: "evt-1", xero_userid: "xu-1", scope: ["offline_access", "accounting.invoices.read", "accounting.payments.read"], n: s.issued });
  const ok = (body: unknown, status = 200) => ({ ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(body), headers: { get: (n: string) => (n.toLowerCase() === "retry-after" ? s.retryAfter : null) } });
  const fetcher: Fetch = async (url, init) => {
    const method = init?.method ?? "GET";
    calls.push({ method, url });
    const u = new URL(url);
    if (url === "https://identity.xero.com/connect/token") {
      const form = new URLSearchParams(init?.body ?? "");
      if (form.get("grant_type") === "refresh_token") {
        if (s.grant === "invalid_grant" || form.get("refresh_token") !== s.refresh) return ok({ error: "invalid_grant" }, 400);
        s.issued += 1; s.refresh = `refresh-${s.issued}`;
      } else if (form.get("code") !== "good-code") return ok({ error: "invalid_grant" }, 400);
      return ok({ access_token: access(), refresh_token: s.refresh, expires_in: 1800 });
    }
    if (url === "https://identity.xero.com/connect/revocation") return ok({});
    // Links first made in this sign-in carry the same created and updated time; one that was already there does not.
    const made = "2026-12-27T10:00:00.0000000";
    if (url === "https://api.xero.com/connections") return ok([
      { id: CONN_A, authEventId: "evt-1", tenantId: ORG_A, tenantType: "ORGANISATION", tenantName: "Emerald Rock Ltd", createdDateUtc: made, updatedDateUtc: made },
      { id: CONN_B, authEventId: "evt-1", tenantId: ORG_B, tenantType: "ORGANISATION", tenantName: "Other Co", createdDateUtc: s.bExisting ? "2026-01-05T09:00:00.0000000" : made, updatedDateUtc: made },
      ...(s.earlier ? [{ id: CONN_OLD, authEventId: "evt-OLD", tenantId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", tenantType: "ORGANISATION", tenantName: "Earlier grant", createdDateUtc: "2026-01-05T09:00:00.0000000", updatedDateUtc: "2026-01-05T09:00:00.0000000" }] : []),
    ].filter((c) => !s.gone.includes(c.id) && !(s.onlyB && c.id === CONN_A)));
    if (url.startsWith("https://api.xero.com/connections/")) { if (s.deleteStatus < 300) s.gone.push(url.split("/").pop() ?? ""); return ok({}, s.deleteStatus); }
    if (u.pathname === "/api.xro/2.0/Invoices") {
      if (s.invoicesStatus !== 200) return ok({}, s.invoicesStatus);
      const all = u.searchParams.get("Statuses") === "PAID" ? s.paid : s.open;
      const page = Number(u.searchParams.get("page"));
      if (s.failFromPage && page >= s.failFromPage) return ok({}, 500);
      return ok({ Invoices: all.slice((page - 1) * 100, page * 100) });
    }
    if (u.pathname === "/api.xro/2.0/Payments") return ok({ Payments: Number(u.searchParams.get("page")) === 1 ? s.payments : [] });
    return ok({}, 404);
  };
  return { calls, s, fetcher };
}

const invoice = (n: number, o: object = {}) => ({ InvoiceID: `inv-${n}`, Type: "ACCREC", Status: "AUTHORISED", CurrencyCode: "GBP", InvoiceNumber: `INV-${n}`, Contact: { Name: "Acme" }, Total: 100, AmountPaid: 0, AmountCredited: 0, AmountDue: 100, DueDateString: "2027-01-10T00:00:00", ...o });
const code = async (p: Promise<unknown>) => { try { await p; return "no error"; } catch (e) { return e instanceof XeroError ? e.code : String(e); } };
const ENV = { XERO_CLIENT_ID: "client-id", XERO_CLIENT_SECRET: "client-secret-value", XERO_REDIRECT_URI: "https://os.example.com/xero/callback", XERO_TOKEN_KEY: "k".repeat(64), XERO_RELEASE: "approved", XERO_PILOT_USER_ID: USER, XERO_PILOT_BUSINESS_ID: TENANT, XERO_PILOT_ORGANISATION_ID: ORG_A };
const logged: string[] = [];

beforeEach(() => { Object.assign(process.env, ENV); logged.length = 0; vi.spyOn(console, "error").mockImplementation((...a) => { logged.push(a.join(" ")); }); });
afterEach(() => { for (const k of Object.keys(ENV)) delete process.env[k]; vi.restoreAllMocks(); });

async function connected(db: ReturnType<typeof fakeDb>, x: ReturnType<typeof fakeXero>) {
  const url = await startAuthorisation(db.admin, TENANT, USER);
  const state = new URL(url).searchParams.get("state") ?? "";
  const tenantId = await consumeState(db.admin, state, USER);
  await completeAuthorisation(db.admin, tenantId, USER, "good-code", x.fetcher);
  await chooseOrganisation(db.admin, TENANT, ORG_A, x.fetcher);
  return state;
}

describe("Xero server path with no network", () => {
  it("runs without credentials: reports what is missing and refuses to start", async () => {
    for (const k of Object.keys(ENV)) if (k !== "XERO_RELEASE" && !k.startsWith("XERO_PILOT_")) delete process.env[k];
    const db = fakeDb();
    expect(setup().missing).toEqual(["XERO_CLIENT_ID", "XERO_CLIENT_SECRET", "XERO_REDIRECT_URI", "XERO_TOKEN_KEY"]);
    expect(await code(startAuthorisation(db.admin, TENANT, USER))).toBe("XERO_NOT_CONFIGURED");
    expect(await code(refresh(db.admin, TENANT, USER, fakeXero().fetcher))).toBe("XERO_NOT_CONNECTED");
    expect(db.tables["xero_oauth_states"]).toHaveLength(0);
  });

  it("signs in once, offers only this grant's organisations and waits for an explicit choice", async () => {
    const db = fakeDb(); const x = fakeXero();
    const url = await startAuthorisation(db.admin, TENANT, USER);
    const state = new URL(url).searchParams.get("state") ?? "";
    expect(url).not.toContain("client-secret-value");
    expect(JSON.stringify(db.tables["xero_oauth_states"])).not.toContain(state);
    const other = new URL(await startAuthorisation(db.admin, TENANT, USER)).searchParams.get("state") ?? "";
    expect(await code(consumeState(db.admin, other, "u-someone-else"))).toBe("XERO_NOT_NAMED");
    expect(db.tables["xero_oauth_states"]?.every((r) => r["used_at"] == null)).toBe(true);
    expect(await consumeState(db.admin, state, USER)).toBe(TENANT);
    expect(await code(consumeState(db.admin, state, USER))).toBe("XERO_STATE_INVALID");
    expect(await code(completeAuthorisation(db.admin, TENANT, USER, "bad-code", x.fetcher))).toBe("XERO_REAUTHORISE");
    expect(db.tables["xero_connections"]).toHaveLength(0);
    await completeAuthorisation(db.admin, TENANT, USER, "good-code", x.fetcher);
    const c = db.tables["xero_connections"]?.[0] ?? {};
    expect(c["status"]).toBe("pending");
    expect(c["xero_tenant_id"]).toBeNull();
    expect((c["candidates"] as { name: string }[]).map((o) => o.name)).toEqual(["Emerald Rock Ltd", "Other Co"]);
    const stored = JSON.stringify(db.tables["xero_tokens"]);
    expect(stored).not.toContain("refresh-1");
    expect(stored).toContain("v1.");
    expect(await code(refresh(db.admin, TENANT, USER, x.fetcher))).toBe("XERO_NOT_CONNECTED");
    expect(await code(chooseOrganisation(db.admin, TENANT, "cccccccc-cccc-4ccc-8ccc-cccccccccccc", x.fetcher))).toBe("XERO_ORGANISATION_NOT_AUTHORISED");
    await chooseOrganisation(db.admin, TENANT, ORG_A, x.fetcher);
    expect(db.tables["xero_connections"]?.[0]).toMatchObject({ status: "connected", xero_tenant_id: ORG_A, xero_tenant_name: "Emerald Rock Ltd", candidates: [] });
    expect(x.calls.filter((k) => k.method === "DELETE").map((k) => k.url)).toEqual([`https://api.xero.com/connections/${CONN_B}`]);
    expect(await code(chooseOrganisation(db.admin, TENANT, ORG_B, x.fetcher))).toBe("XERO_NOT_PENDING");
    expect(await code(startAuthorisation(db.admin, TENANT, USER))).toBe("XERO_ALREADY_CONNECTED");
  });

  it("leaves alone a Xero connection another business here relies on", async () => {
    const db = fakeDb(); const x = fakeXero();
    db.tables["xero_connections"]?.push({ tenant_id: "t-other", status: "connected", xero_tenant_id: ORG_B, xero_connection_id: CONN_B, xero_user_id: "xu-1", candidates: [] });
    await connected(db, x);
    expect(x.calls.filter((k) => k.method === "DELETE")).toHaveLength(0);
    db.tables["xero_connections"]?.push({ tenant_id: "t-third", status: "connected", xero_tenant_id: ORG_A, xero_connection_id: CONN_A, xero_user_id: "xu-1", candidates: [] });
    await disconnect(db.admin, TENANT, x.fetcher);
    expect(x.calls.filter((k) => k.method === "DELETE" || k.url.includes("revocation"))).toHaveLength(0);
    expect(db.tables["xero_connections"]?.map((c) => c["tenant_id"])).toEqual(["t-other", "t-third"]);
    expect(db.tables["xero_tokens"]).toHaveLength(0);
  });

  it("reads every page with GET only, replaces the copy whole and rotates the refresh token once", async () => {
    const db = fakeDb(); const x = fakeXero();
    await connected(db, x);
    x.s.open = [...Array.from({ length: 130 }, (_, k) => invoice(k + 1)), invoice(900, { CurrencyCode: "USD" }), invoice(901, { Type: "ACCPAY" })];
    x.s.paid = [invoice(500, { Status: "PAID", AmountPaid: 100, AmountDue: 0 })];
    x.s.payments = [{ PaymentID: "pay-1", Status: "AUTHORISED", PaymentType: "ACCRECPAYMENT", Amount: 100, Date: "2026-12-01T00:00:00", Invoice: { InvoiceID: "inv-500" } }, { PaymentID: "pay-2", Status: "AUTHORISED", PaymentType: "ACCPAYPAYMENT", Amount: 5, Invoice: { InvoiceID: "inv-1" } }];
    const before = x.calls.length;
    expect(await refresh(db.admin, TENANT, USER, x.fetcher)).toEqual({ invoices: 131, payments: 1, skippedOtherCurrency: 1 });
    const api = x.calls.slice(before);
    expect(api.every((k) => k.method === "GET" && k.url.startsWith("https://api.xero.com/api.xro/2.0/"))).toBe(true);
    expect(api.filter((k) => k.url.includes("Statuses=AUTHORISED")).length).toBe(2);
    expect(db.tables["xero_sync_runs"]).toHaveLength(1);
    const first = db.tables["xero_connections"]?.[0]?.["current_run_id"];
    db.rest();

    const token = db.tables["xero_tokens"]?.[0] ?? {};
    token["access_expires_at"] = new Date(Date.now() - 1000).toISOString();
    x.s.open = [invoice(1, { AmountPaid: 40, AmountDue: 60 })]; x.s.paid = []; x.s.payments = [];
    expect(await refresh(db.admin, TENANT, USER, x.fetcher)).toEqual({ invoices: 1, payments: 0, skippedOtherCurrency: 0 });
    expect(x.s.refresh).toBe("refresh-2");
    expect(x.calls.filter((k) => k.url.endsWith("/connect/token")).length).toBe(2);
    expect(db.tables["xero_invoice_snapshots"]).toHaveLength(1);
    expect(db.tables["xero_invoice_snapshots"]?.[0]).toMatchObject({ xero_invoice_id: "inv-1", amount_due: 60, tenant_id: TENANT });
    expect(db.tables["xero_connections"]?.[0]?.["current_run_id"]).not.toBe(first);
    expect(JSON.stringify(db.tables["xero_tokens"])).not.toContain("refresh-2");
  });

  it("keeps the earlier copy and records only a code when a refresh fails", async () => {
    const db = fakeDb(); const x = fakeXero();
    await connected(db, x);
    x.s.open = [invoice(1)];
    await refresh(db.admin, TENANT, USER, x.fetcher);
    const kept = db.tables["xero_connections"]?.[0]?.["current_run_id"];
    db.rest();
    x.s.invoicesStatus = 500;
    expect(await code(refresh(db.admin, TENANT, USER, x.fetcher))).toBe("XERO_READ_FAILED");
    db.rest();
    x.s.invoicesStatus = 429;
    expect(await code(refresh(db.admin, TENANT, USER, x.fetcher))).toBe("XERO_RATE_LIMIT");
    expect(db.tables["xero_connections"]?.[0]).toMatchObject({ current_run_id: kept, last_error: "XERO_RATE_LIMIT", status: "connected" });
    expect(db.tables["xero_invoice_snapshots"]).toHaveLength(1);
    expect(db.tables["xero_sync_runs"]).toHaveLength(1);
    x.s.invoicesStatus = 200;
    db.rest();
    x.s.open = Array.from({ length: 5001 }, (_, k) => invoice(k + 1));
    const sent = x.calls.length;
    expect(await code(refresh(db.admin, TENANT, USER, x.fetcher))).toBe("XERO_TOO_MANY");
    expect(x.calls.length - sent).toBe(50);
    expect(db.tables["xero_invoice_snapshots"]).toHaveLength(1);
    expect(logged.join(" ")).not.toMatch(/refresh-\d|client-secret-value|eyJ/);
  });

  it("asks for a new sign-in when Xero rejects the refresh token, then disconnects cleanly", async () => {
    const db = fakeDb(); const x = fakeXero();
    await connected(db, x);
    (db.tables["xero_tokens"]?.[0] ?? {})["access_expires_at"] = new Date(Date.now() - 1000).toISOString();
    x.s.grant = "invalid_grant";
    expect(await code(refresh(db.admin, TENANT, USER, x.fetcher))).toBe("XERO_REAUTHORISE");
    expect(db.tables["xero_connections"]?.[0]).toMatchObject({ status: "reauthorise", last_error: "XERO_REAUTHORISE" });
    expect(await code(refresh(db.admin, TENANT, USER, x.fetcher))).toBe("XERO_REAUTHORISE");
    expect(await disconnect(db.admin, TENANT, x.fetcher)).toEqual({ confirmedByXero: false });
    expect([db.tables["xero_connections"], db.tables["xero_tokens"], db.tables["xero_sync_runs"], db.tables["xero_oauth_states"]?.filter((s) => s["tenant_id"] === TENANT)].map((r) => r?.length)).toEqual([0, 0, 0, 0]);
  });
});


/* ---------- Release gate, request limits, audit and disconnect: made-up data, no network ---------- */

const GATED = (db: ReturnType<typeof fakeDb>, x: ReturnType<typeof fakeXero>): [string, () => Promise<unknown>][] => [
  ["start", () => startAuthorisation(db.admin, TENANT, USER)],
  ["callback state", () => consumeState(db.admin, "s".repeat(43), USER)],
  ["callback code", () => completeAuthorisation(db.admin, TENANT, USER, "good-code", x.fetcher)],
  ["choose", () => chooseOrganisation(db.admin, TENANT, ORG_A, x.fetcher, USER)],
  ["refresh", () => refresh(db.admin, TENANT, USER, x.fetcher)],
];
const SENSITIVE = /Emerald Rock Ltd|Other Co|Acme|INV-|inv-|refresh-\d|client-secret-value|eyJ|good-code|aaaaaaaa-aaaa|11111111-1111|xu-1|evt-1|\b100\b/;

describe("Xero release gate", () => {
  it.each([["missing", undefined], ["blank", ""], ["wrong case", "APPROVED"], ["a truthy word", "true"], ["padded", "approved "], ["on", "on"]])("is off when the setting is %s: every gated step refuses before the database or Xero is touched", async (_label, value) => {
    if (value === undefined) delete process.env["XERO_RELEASE"]; else process.env["XERO_RELEASE"] = value;
    const db = fakeDb(); const x = fakeXero();
    for (const [step, run] of GATED(db, x)) expect([step, await code(run())]).toEqual([step, "XERO_NOT_RELEASED"]);
    expect(x.calls).toHaveLength(0);
    expect(db.touched()).toBe(0);
    expect(db.rpcCalls).toHaveLength(0);
    expect(Object.values(db.tables).every((rows) => rows.length === 0)).toBe(true);
  });

  it("the supervised preview value opens the server steps (the host rule is checked by the functions layer)", async () => {
    process.env["XERO_RELEASE"] = "preview-uat";
    const db = fakeDb(); const x = fakeXero();
    await connected(db, x);
    expect(db.tables["xero_connections"]?.[0]?.["status"]).toBe("connected");
  });

  it("disconnect still works with the gate off, and still asks Xero to remove and revoke", async () => {
    const db = fakeDb(); const x = fakeXero(); x.s.earlier = false;
    await connected(db, x);
    delete process.env["XERO_RELEASE"];
    const before = x.calls.length;
    expect(await disconnect(db.admin, TENANT, x.fetcher, USER)).toEqual({ confirmedByXero: true });
    const sent = x.calls.slice(before);
    expect(sent.some((k) => k.method === "DELETE" && k.url === `https://api.xero.com/connections/${CONN_A}`)).toBe(true);
    expect(sent.some((k) => k.url === "https://identity.xero.com/connect/revocation")).toBe(true);
    expect([db.tables["xero_connections"], db.tables["xero_tokens"]].map((r) => r?.length)).toEqual([0, 0]);
    expect(db.audit.at(-1)).toMatchObject({ action: "disconnect", outcome: "OK", actor: USER });
  });
});

describe("Xero controls missing from the database (schema before the proposed change)", () => {
  it("refuses every gated step even with the gate on, without a call to Xero", async () => {
    const db = fakeDb({ controls: false }); const x = fakeXero();
    expect(await code(startAuthorisation(db.admin, TENANT, USER))).toBe("XERO_CONTROLS_MISSING");
    expect(db.tables["xero_oauth_states"]).toHaveLength(0);
    expect(await code(completeAuthorisation(db.admin, TENANT, USER, "good-code", x.fetcher))).toBe("XERO_CONTROLS_MISSING");
    db.tables["xero_connections"]?.push({ tenant_id: TENANT, status: "pending", xero_tenant_id: null, candidates: [{ connection_id: CONN_A, xero_tenant_id: ORG_A, name: "Emerald Rock Ltd" }] });
    expect(await code(chooseOrganisation(db.admin, TENANT, ORG_A, x.fetcher, USER))).toBe("XERO_NOT_CONNECTED");
    Object.assign(db.tables["xero_connections"]?.[0] ?? {}, { status: "connected", xero_tenant_id: ORG_A });
    expect(await code(refresh(db.admin, TENANT, USER, x.fetcher))).toBe("XERO_CONTROLS_MISSING");
    expect(x.calls).toHaveLength(0);
  });

  it("disconnect falls back to what it has always removed, and leaves cash forecast choices alone", async () => {
    const db = fakeDb(); const x = fakeXero();
    await connected(db, x);
    db.tables["xero_cash_selections"]?.push({ tenant_id: TENANT, xero_invoice_id: "inv-1" });
    db.limits.installed = false;
    expect(await disconnect(db.admin, TENANT, x.fetcher, USER)).toEqual({ confirmedByXero: true });
    expect([db.tables["xero_connections"], db.tables["xero_tokens"], db.tables["xero_cash_selections"]].map((r) => r?.length)).toEqual([0, 0, 1]);
  });
});

describe("Xero request limits", () => {
  it("counts every call before sending it and stops at the daily budget, keeping the earlier copy", async () => {
    const db = fakeDb(); const x = fakeXero();
    await connected(db, x);
    x.s.open = [invoice(1)];
    await refresh(db.admin, TENANT, USER, x.fetcher);
    const kept = db.tables["xero_connections"]?.[0]?.["current_run_id"];
    expect(db.limits.used).toBe(x.calls.length);
    db.rest();
    db.limits.budget = db.limits.used + 4;
    x.s.open = Array.from({ length: 700 }, (_, k) => invoice(k + 1));
    const sent = x.calls.length;
    expect(await code(refresh(db.admin, TENANT, USER, x.fetcher))).toBe("XERO_DAILY_BUDGET");
    expect(x.calls.length - sent).toBe(4);
    expect(db.limits.used).toBe(db.limits.budget);
    expect(db.tables["xero_connections"]?.[0]).toMatchObject({ current_run_id: kept, last_error: "XERO_DAILY_BUDGET", status: "connected" });
    expect(db.tables["xero_invoice_snapshots"]).toHaveLength(1);
    db.rest();
    expect(await code(refresh(db.admin, TENANT, USER, x.fetcher))).toBe("XERO_DAILY_BUDGET");
    expect(x.calls.length - sent).toBe(4);
  });

  it("lets one refresh run at a time and spaces the next one out", async () => {
    const db = fakeDb(); const x = fakeXero();
    await connected(db, x);
    x.s.open = [invoice(1)];
    const both = await Promise.all([code(refresh(db.admin, TENANT, USER, x.fetcher)), code(refresh(db.admin, TENANT, USER, x.fetcher))]);
    expect(both.sort()).toEqual(["XERO_BUSY", "no error"]);
    expect(db.tables["xero_sync_runs"]).toHaveLength(1);
    expect(db.limits.lease).toBeNull();
    const sent = x.calls.length;
    expect(await code(refresh(db.admin, TENANT, USER, x.fetcher))).toBe("XERO_COOLDOWN");
    expect(x.calls.length).toBe(sent);
  });

  it("stops at once on 'too many requests' and sends nothing more until Xero's Retry-After has passed", async () => {
    const db = fakeDb(); const x = fakeXero();
    await connected(db, x);
    x.s.invoicesStatus = 429; x.s.retryAfter = "120";
    const sent = x.calls.length;
    expect(await code(refresh(db.admin, TENANT, USER, x.fetcher))).toBe("XERO_RATE_LIMIT");
    expect(x.calls.length - sent).toBe(1);
    expect(db.limits.lastRetryAfter).toBe(120);
    expect(Math.round((db.limits.blockedUntil - Date.now()) / 1000)).toBeGreaterThan(110);
    x.s.invoicesStatus = 200;
    expect(await code(refresh(db.admin, TENANT, USER, x.fetcher))).toBe("XERO_COOLDOWN");
    expect(await code(startAuthorisation(db.admin, "t-second", USER))).not.toBe("XERO_COOLDOWN");
    expect(x.calls.length - sent).toBe(1);
    expect(await disconnect(db.admin, TENANT, x.fetcher, USER)).toEqual({ confirmedByXero: true });
  });

  it("keeps the whole earlier copy when a refresh fails part-way, releases the lease and records only codes and counts", async () => {
    const db = fakeDb(); const x = fakeXero();
    await connected(db, x);
    x.s.open = [invoice(1), invoice(2)];
    await refresh(db.admin, TENANT, USER, x.fetcher);
    const kept = db.tables["xero_connections"]?.[0]?.["current_run_id"];
    db.rest();
    x.s.open = Array.from({ length: 250 }, (_, k) => invoice(k + 1)); x.s.failFromPage = 3;
    const sent = x.calls.length;
    expect(await code(refresh(db.admin, TENANT, USER, x.fetcher))).toBe("XERO_READ_FAILED");
    expect(x.calls.length - sent).toBe(3);
    expect(db.tables["xero_connections"]?.[0]?.["current_run_id"]).toBe(kept);
    expect(db.tables["xero_invoice_snapshots"]).toHaveLength(2);
    expect(db.tables["xero_sync_runs"]).toHaveLength(1);
    expect(db.limits.lease).toBeNull();
    expect(db.audit.at(-1)).toEqual({ tenant: TENANT, actor: USER, action: "refresh", outcome: "XERO_READ_FAILED", requests: 3 });
    expect(db.audit.map((a) => `${String(a["action"])}:${String(a["outcome"])}`)).toEqual(["connect_start:OK", "connect_complete:OK", "choose:OK", "refresh:OK", "refresh:XERO_READ_FAILED"]);
    expect(JSON.stringify(db.audit)).not.toMatch(SENSITIVE);
    expect(logged.join(" ")).not.toMatch(SENSITIVE);
  });
});

describe("Choosing an organisation", () => {
  async function pending(db: ReturnType<typeof fakeDb>, x: ReturnType<typeof fakeXero>) {
    const url = await startAuthorisation(db.admin, TENANT, USER);
    await consumeState(db.admin, new URL(url).searchParams.get("state") ?? "", USER);
    await completeAuthorisation(db.admin, TENANT, USER, "good-code", x.fetcher);
  }
  it("stops on 'too many requests' while unlinking the others: stays pending, honours Xero's wait, and can be done again later", async () => {
    const db = fakeDb(); const x = fakeXero();
    await pending(db, x);
    x.s.deleteStatus = 429; x.s.retryAfter = "90";
    const sent = x.calls.length;
    expect(await code(chooseOrganisation(db.admin, TENANT, ORG_A, x.fetcher, USER))).toBe("XERO_RATE_LIMIT");
    expect(x.calls.length - sent).toBe(1);
    expect(db.tables["xero_connections"]?.[0]).toMatchObject({ status: "pending", xero_tenant_id: null });
    expect((db.tables["xero_connections"]?.[0]?.["candidates"] as unknown[]).length).toBe(2);
    expect(Math.round((db.limits.blockedUntil - Date.now()) / 1000)).toBeGreaterThan(80);
    expect(db.audit.at(-1)).toMatchObject({ action: "choose", outcome: "XERO_RATE_LIMIT", requests: 1 });
    x.s.deleteStatus = 204;
    expect(await code(chooseOrganisation(db.admin, TENANT, ORG_A, x.fetcher, USER))).toBe("XERO_COOLDOWN");
    expect(x.calls.length - sent).toBe(1);
    db.rest();
    await chooseOrganisation(db.admin, TENANT, ORG_A, x.fetcher, USER);
    expect(db.tables["xero_connections"]?.[0]).toMatchObject({ status: "connected", xero_tenant_id: ORG_A });
  });
  it("is not recorded as connected when the budget runs out or Xero fails to unlink the others", async () => {
    const db = fakeDb(); const x = fakeXero();
    await pending(db, x);
    db.limits.budget = db.limits.used;
    const sent = x.calls.length;
    expect(await code(chooseOrganisation(db.admin, TENANT, ORG_A, x.fetcher, USER))).toBe("XERO_DAILY_BUDGET");
    expect(x.calls.length).toBe(sent);
    db.limits.budget = 800; x.s.deleteStatus = 500;
    expect(await code(chooseOrganisation(db.admin, TENANT, ORG_A, x.fetcher, USER))).toBe("XERO_UNLINK_FAILED");
    expect(db.tables["xero_connections"]?.[0]?.["status"]).toBe("pending");
    x.s.deleteStatus = 404;
    await chooseOrganisation(db.admin, TENANT, ORG_A, x.fetcher, USER);
    expect(db.tables["xero_connections"]?.[0]?.["status"]).toBe("connected");
    expect(await disconnect(db.admin, TENANT, x.fetcher, USER)).toEqual({ confirmedByXero: true });
  });
});

describe("Xero disconnect", () => {
  it("does not revoke blind when no access token can be obtained (Xero could not say what else is linked), reports it unconfirmed, and removes chosen cash balances with the copy", async () => {
    const db = fakeDb(); const x = fakeXero();
    await connected(db, x);
    db.tables["xero_cash_selections"]?.push({ tenant_id: TENANT, xero_invoice_id: "inv-1" }, { tenant_id: "t-other", xero_invoice_id: "inv-9" });
    (db.tables["xero_tokens"]?.[0] ?? {})["access_token_enc"] = "v1.broken.value";
    (db.tables["xero_tokens"]?.[0] ?? {})["access_expires_at"] = new Date(Date.now() + 600_000).toISOString();
    const before = x.calls.length;
    expect(await disconnect(db.admin, TENANT, x.fetcher, USER)).toEqual({ confirmedByXero: false });
    expect(x.calls.slice(before).map((k) => k.url)).toEqual([]);
    expect(db.tables["xero_tokens"]).toHaveLength(0);
    expect(db.tables["xero_cash_selections"]).toEqual([{ tenant_id: "t-other", xero_invoice_id: "inv-9" }]);
    expect(db.audit.at(-1)).toMatchObject({ action: "disconnect", outcome: "XERO_UNCONFIRMED" });
  });

  it("is not held back by a refresh in progress or a used-up budget", async () => {
    const db = fakeDb(); const x = fakeXero();
    await connected(db, x);
    db.limits.lease = "someone-else"; db.limits.budget = db.limits.used; db.limits.blockedUntil = Date.now() + 3_600_000;
    expect(await disconnect(db.admin, TENANT, x.fetcher, USER)).toEqual({ confirmedByXero: true });
    expect(db.tables["xero_connections"]).toHaveLength(0);
  });

  it("drops tokens Xero issued, without revoking blind, when the sign-in fails before Xero has listed what is linked", async () => {
    const db = fakeDb(); const x = fakeXero();
    const url = await startAuthorisation(db.admin, TENANT, USER);
    await consumeState(db.admin, new URL(url).searchParams.get("state") ?? "", USER);
    db.limits.budget = db.limits.used + 1;
    expect(await code(completeAuthorisation(db.admin, TENANT, USER, "good-code", x.fetcher))).toBe("XERO_DAILY_BUDGET");
    expect(x.calls.map((k) => k.url)).toEqual(["https://identity.xero.com/connect/token"]);
    expect(db.limits.used).toBe(db.limits.budget);
    expect(db.audit.at(-1)).toMatchObject({ action: "connect_complete", outcome: "XERO_DAILY_BUDGET", requests: 1 });
    expect([db.tables["xero_connections"], db.tables["xero_tokens"]].map((r) => r?.length)).toEqual([0, 0]);
  });
});

/* ---------- Verified identity: one named owner, one business, one Xero organisation. Made-up ids, no network ---------- */

describe("Xero verified identity on the ordinary connection", () => {
  const OTHER_TENANT = "ffffffff-ffff-4fff-8fff-ffffffffffff";
  const OTHER_USER = "99999999-9999-4999-8999-999999999999";
  const nothingDone = (db: ReturnType<typeof fakeDb>, x: ReturnType<typeof fakeXero>) => { expect(x.calls).toHaveLength(0); expect(Object.values(db.tables).every((r) => r.length === 0)).toBe(true); };

  it.each([["missing", undefined], ["blank", ""], ["not an id", "emerald-rock"], ["upper case", ORG_A.toUpperCase()], ["padded", ` ${ORG_A}`], ["nil", "00000000-0000-0000-0000-000000000000"], ["the business id again", TENANT]])("fails closed when the organisation setting is %s: no step runs, nothing is sent or stored", async (_l, value) => {
    if (value === undefined) delete process.env["XERO_PILOT_ORGANISATION_ID"]; else process.env["XERO_PILOT_ORGANISATION_ID"] = value;
    const db = fakeDb(); const x = fakeXero();
    for (const [step, run] of GATED(db, x)) expect([step, await code(run())]).toEqual([step, "XERO_IDENTITY_MISSING"]);
    expect(db.touched()).toBe(0);
    nothingDone(db, x);
  });

  it("refuses another business and another person with one answer, before the database or Xero is touched", async () => {
    const db = fakeDb(); const x = fakeXero();
    expect(await code(startAuthorisation(db.admin, OTHER_TENANT, USER))).toBe("XERO_NOT_NAMED");
    expect(await code(startAuthorisation(db.admin, TENANT, OTHER_USER))).toBe("XERO_NOT_NAMED");
    expect(await code(completeAuthorisation(db.admin, OTHER_TENANT, USER, "good-code", x.fetcher))).toBe("XERO_NOT_NAMED");
    expect(await code(chooseOrganisation(db.admin, TENANT, ORG_A, x.fetcher, OTHER_USER))).toBe("XERO_NOT_NAMED");
    expect(await code(refresh(db.admin, OTHER_TENANT, USER, x.fetcher))).toBe("XERO_NOT_NAMED");
    expect(await code(refresh(db.admin, TENANT, OTHER_USER, x.fetcher))).toBe("XERO_NOT_NAMED");
    expect(await code(consumeState(db.admin, "s".repeat(43), OTHER_USER))).toBe("XERO_NOT_NAMED");
    nothingDone(db, x);
    expect(db.touched()).toBe(0);
  });

  it("only the verified organisation can be chosen; another ticked organisation is refused and the sign-in stays pending", async () => {
    const db = fakeDb(); const x = fakeXero();
    const url = await startAuthorisation(db.admin, TENANT, USER);
    await consumeState(db.admin, new URL(url).searchParams.get("state") ?? "", USER);
    await completeAuthorisation(db.admin, TENANT, USER, "good-code", x.fetcher);
    expect((db.tables["xero_connections"]?.[0]?.["candidates"] as { verified: boolean; existing: boolean }[]).map((c) => [c.verified, c.existing])).toEqual([[true, false], [false, false]]);
    expect(await code(chooseOrganisation(db.admin, TENANT, ORG_B, x.fetcher, USER))).toBe("XERO_ORGANISATION_MISMATCH");
    expect(db.tables["xero_connections"]?.[0]).toMatchObject({ status: "pending", xero_tenant_id: null });
    expect(x.calls.filter((k) => k.method === "DELETE")).toHaveLength(0);
    expect(await chooseOrganisation(db.admin, TENANT, ORG_A, x.fetcher, USER)).toEqual({ leftLinked: 0 });
  });

  it("a sign-in that does not include the verified organisation keeps nothing, removes only the links it created and never revokes while an earlier organisation is linked", async () => {
    const db = fakeDb(); const x = fakeXero(); x.s.onlyB = true;
    const url = await startAuthorisation(db.admin, TENANT, USER);
    await consumeState(db.admin, new URL(url).searchParams.get("state") ?? "", USER);
    expect(await code(completeAuthorisation(db.admin, TENANT, USER, "good-code", x.fetcher))).toBe("XERO_ORGANISATION_MISMATCH");
    expect([db.tables["xero_connections"], db.tables["xero_tokens"]].map((r) => r?.length)).toEqual([0, 0]);
    expect(x.calls.filter((k) => k.method === "DELETE").map((k) => k.url)).toEqual([`https://api.xero.com/connections/${CONN_B}`]);
    expect(x.calls.some((k) => k.url.includes("revocation"))).toBe(false);
    expect(db.audit.at(-1)).toMatchObject({ action: "connect_complete", outcome: "XERO_ORGANISATION_MISMATCH" });
  });

  it("the same mismatch with nothing else linked hands the sign-in back by revoking it", async () => {
    const db = fakeDb(); const x = fakeXero(); x.s.onlyB = true; x.s.earlier = false;
    const url = await startAuthorisation(db.admin, TENANT, USER);
    await consumeState(db.admin, new URL(url).searchParams.get("state") ?? "", USER);
    expect(await code(completeAuthorisation(db.admin, TENANT, USER, "good-code", x.fetcher))).toBe("XERO_ORGANISATION_MISMATCH");
    expect(x.calls.filter((k) => k.url.includes("revocation"))).toHaveLength(1);
    expect(x.calls.filter((k) => k.method === "DELETE")).toHaveLength(0);
  });

  it("an organisation that was already linked before this sign-in is never unlinked, and is counted as left alone", async () => {
    const db = fakeDb(); const x = fakeXero(); x.s.bExisting = true;
    const url = await startAuthorisation(db.admin, TENANT, USER);
    await consumeState(db.admin, new URL(url).searchParams.get("state") ?? "", USER);
    await completeAuthorisation(db.admin, TENANT, USER, "good-code", x.fetcher);
    expect(await chooseOrganisation(db.admin, TENANT, ORG_A, x.fetcher, USER)).toEqual({ leftLinked: 1 });
    expect(x.calls.filter((k) => k.method === "DELETE")).toHaveLength(0);
    // Disconnecting later removes only this business's own link and does not revoke, because others remain linked.
    const before = x.calls.length;
    expect(await disconnect(db.admin, TENANT, x.fetcher, USER)).toEqual({ confirmedByXero: true });
    const sent = x.calls.slice(before);
    expect(sent.filter((k) => k.method === "DELETE").map((k) => k.url)).toEqual([`https://api.xero.com/connections/${CONN_A}`]);
    expect(sent.some((k) => k.url.includes("revocation"))).toBe(false);
    expect(x.s.gone).toEqual([CONN_A]);
  });

  it("a connection stored for another organisation is never read from and is left in place for the owner to disconnect", async () => {
    const db = fakeDb(); const x = fakeXero();
    await connected(db, x);
    (db.tables["xero_connections"]?.[0] ?? {})["xero_tenant_id"] = ORG_B;
    const before = x.calls.length;
    expect(await code(refresh(db.admin, TENANT, USER, x.fetcher))).toBe("XERO_ORGANISATION_MISMATCH");
    expect(x.calls.length).toBe(before);
    expect(db.rpcCalls.includes("xero_refresh_begin")).toBe(false);
    expect(db.tables["xero_connections"]).toHaveLength(1);
    expect(db.tables["xero_tokens"]).toHaveLength(1);
    process.env["XERO_PILOT_ORGANISATION_ID"] = "";
    expect(await disconnect(db.admin, TENANT, x.fetcher, USER)).toMatchObject({ confirmedByXero: true });
    expect(db.tables["xero_connections"]).toHaveLength(0);
  });

  it("disconnect needs no verified identity, so a connection can always be removed", async () => {
    const db = fakeDb(); const x = fakeXero(); x.s.earlier = false;
    await connected(db, x);
    for (const k of ["XERO_PILOT_USER_ID", "XERO_PILOT_BUSINESS_ID", "XERO_PILOT_ORGANISATION_ID"]) delete process.env[k];
    expect(await disconnect(db.admin, TENANT, x.fetcher, OTHER_USER)).toEqual({ confirmedByXero: true });
    expect(x.calls.some((k) => k.url.includes("revocation"))).toBe(true);
  });
});
