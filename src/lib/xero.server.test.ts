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

function fakeDb() {
  const tables: Record<string, Row[]> = { xero_connections: [], xero_tokens: [], xero_oauth_states: [], xero_sync_runs: [], xero_invoice_snapshots: [], xero_payment_snapshots: [] };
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
    constructor(private name: string) {}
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
    rpc: async (_fn: string, a: { _tenant: string; _run: string; _invoices: number; _payments: number }) => {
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
  return { tables, admin: admin as never };
}

const jwt = (claims: object) => `h.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.s`;
const ORG_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ORG_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const CONN_A = "11111111-1111-4111-8111-111111111111";
const CONN_B = "22222222-2222-4222-8222-222222222222";
const TENANT = "t-erc";
const USER = "u-owner";

function fakeXero() {
  const calls: { method: string; url: string }[] = [];
  const s = { refresh: "refresh-1", issued: 1, invoicesStatus: 200, grant: "ok" as "ok" | "invalid_grant", open: [] as unknown[], paid: [] as unknown[], payments: [] as unknown[] };
  const access = () => jwt({ authentication_event_id: "evt-1", xero_userid: "xu-1", scope: ["offline_access", "accounting.invoices.read", "accounting.payments.read"], n: s.issued });
  const ok = (body: unknown, status = 200) => ({ ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(body) });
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
    if (url === "https://api.xero.com/connections") return ok([
      { id: CONN_A, authEventId: "evt-1", tenantId: ORG_A, tenantType: "ORGANISATION", tenantName: "Emerald Rock Ltd" },
      { id: CONN_B, authEventId: "evt-1", tenantId: ORG_B, tenantType: "ORGANISATION", tenantName: "Other Co" },
      { id: "33333333-3333-4333-8333-333333333333", authEventId: "evt-OLD", tenantId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", tenantType: "ORGANISATION", tenantName: "Earlier grant" },
    ]);
    if (url.startsWith("https://api.xero.com/connections/")) return ok({}, 204);
    if (u.pathname === "/api.xro/2.0/Invoices") {
      if (s.invoicesStatus !== 200) return ok({}, s.invoicesStatus);
      const all = u.searchParams.get("Statuses") === "PAID" ? s.paid : s.open;
      const page = Number(u.searchParams.get("page"));
      return ok({ Invoices: all.slice((page - 1) * 100, page * 100) });
    }
    if (u.pathname === "/api.xro/2.0/Payments") return ok({ Payments: Number(u.searchParams.get("page")) === 1 ? s.payments : [] });
    return ok({}, 404);
  };
  return { calls, s, fetcher };
}

const invoice = (n: number, o: object = {}) => ({ InvoiceID: `inv-${n}`, Type: "ACCREC", Status: "AUTHORISED", CurrencyCode: "GBP", InvoiceNumber: `INV-${n}`, Contact: { Name: "Acme" }, Total: 100, AmountPaid: 0, AmountCredited: 0, AmountDue: 100, DueDateString: "2027-01-10T00:00:00", ...o });
const code = async (p: Promise<unknown>) => { try { await p; return "no error"; } catch (e) { return e instanceof XeroError ? e.code : String(e); } };
const ENV = { XERO_CLIENT_ID: "client-id", XERO_CLIENT_SECRET: "client-secret-value", XERO_REDIRECT_URI: "https://os.example.com/xero/callback", XERO_TOKEN_KEY: "k".repeat(64) };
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
    for (const k of Object.keys(ENV)) delete process.env[k];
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
    expect(await code(consumeState(db.admin, other, "u-someone-else"))).toBe("XERO_STATE_INVALID");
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
    x.s.invoicesStatus = 500;
    expect(await code(refresh(db.admin, TENANT, USER, x.fetcher))).toBe("XERO_READ_FAILED");
    x.s.invoicesStatus = 429;
    expect(await code(refresh(db.admin, TENANT, USER, x.fetcher))).toBe("XERO_RATE_LIMIT");
    expect(db.tables["xero_connections"]?.[0]).toMatchObject({ current_run_id: kept, last_error: "XERO_RATE_LIMIT", status: "connected" });
    expect(db.tables["xero_invoice_snapshots"]).toHaveLength(1);
    expect(db.tables["xero_sync_runs"]).toHaveLength(1);
    x.s.invoicesStatus = 200;
    x.s.open = Array.from({ length: 5001 }, (_, k) => invoice(k + 1));
    expect(await code(refresh(db.admin, TENANT, USER, x.fetcher))).toBe("XERO_TOO_MANY");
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
