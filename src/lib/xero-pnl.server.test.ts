import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { completePnlConsent, readProfitAndLoss, startPnlConsent } from "./xero-pnl.server";
import { authoriseUrl, hashState, sealToken, XERO_SCOPES, XeroError, type Fetch } from "./xero/oauth";
import { hasPnlScope, pnlAssentProblem, pnlAuthoriseUrl, pnlReleased, XERO_PNL_POLICY, XERO_PNL_SCOPE, XERO_PNL_STATE_PREFIX } from "./xero/pnl";
import { XERO_POLICY, xeroAssentProblem, xeroPolicySha256 } from "./xero/policy";

/**
 * Adding the Profit & Loss permission and reading the report, against an in-memory stand-in for the database and a
 * scripted stand-in for Xero. No network call is made and no real credential, organisation or figure is used.
 */
type Row = Record<string, unknown>;
const TENANT = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee", OTHER_TENANT = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const USER = "dddddddd-dddd-4ddd-8ddd-dddddddddddd", OTHER_USER = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const ORG = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", ORG_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const CONN = "11111111-1111-4111-8111-111111111111", CONN_B = "22222222-2222-4222-8222-222222222222";
const KEY = "k".repeat(40);
const jwt = (claims: object) => `h.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.s`;

function fakeDb(o: { controls?: boolean } = {}) {
  const tables: Record<string, Row[]> = { xero_connections: [], xero_tokens: [], xero_oauth_states: [], xero_sync_runs: [], xero_invoice_snapshots: [], xero_payment_snapshots: [] };
  const audit: Row[] = [];
  const limits = { used: 0, blocked: false, noted: 0 };
  const writes: string[] = [];
  const t = (n: string) => (tables[n] ??= []);
  class Q {
    private op: "select" | "insert" | "upsert" | "update" = "select"; private tests: ((r: Row) => boolean)[] = []; private payload: Row = {}; private one = false;
    constructor(private name: string) {}
    select() { return this; }
    insert(r: Row) { this.op = "insert"; this.payload = r; return this; }
    upsert(r: Row) { this.op = "upsert"; this.payload = r; return this; }
    update(r: Row) { this.op = "update"; this.payload = r; return this; }
    eq(c: string, v: unknown) { this.tests.push((r) => r[c] === v); return this; }
    neq(c: string, v: unknown) { this.tests.push((r) => r[c] !== v); return this; }
    or() { return this; }
    maybeSingle() { this.one = true; return this; }
    then<A>(done: (v: { data: unknown; error: null }) => A) {
      const rows = t(this.name), hit = rows.filter((r) => this.tests.every((f) => f(r)));
      if (this.op !== "select") writes.push(`${this.op}:${this.name}`);
      if (this.op === "insert") rows.push({ used_at: null, ...this.payload });
      if (this.op === "upsert") { const old = rows.find((r) => r["tenant_id"] === this.payload["tenant_id"]); if (old) Object.assign(old, this.payload); else rows.push({ ...this.payload }); }
      if (this.op === "update") for (const r of hit) Object.assign(r, this.payload);
      return Promise.resolve({ data: this.one ? hit[0] ?? null : hit, error: null }).then(done);
    }
  }
  const admin = {
    from: (n: string) => new Q(n),
    rpc: async (fn: string, a: Record<string, unknown>) => {
      if (o.controls === false) return { data: null, error: { message: `Could not find the function public.${fn}` } };
      if (fn === "xero_requests_reserve") { if (a["_enforce"] !== false && limits.blocked) return { data: null, error: { message: "XERO_COOLDOWN: wait" } }; limits.used += 1; return { data: 1, error: null }; }
      if (fn === "xero_note_rate_limit") { limits.noted += 1; limits.blocked = true; return { data: null, error: null }; }
      if (fn === "xero_pnl_audit_write") { audit.push({ action: a["_action"], outcome: a["_outcome"], requests: a["_requests"], actor: a["_actor"] }); return { data: null, error: null }; }
      return { data: null, error: { message: `unexpected ${fn}` } };
    },
  };
  return { tables, admin: admin as never, audit, limits, writes };
}

const BASE = XERO_SCOPES.split(" ");
function fakeXero() {
  const calls: { method: string; url: string }[] = [];
  const s = { scopes: [...BASE, XERO_PNL_SCOPE], user: "xu-1", event: "evt-2", connections: [{ id: CONN, tenantId: ORG, tenantType: "ORGANISATION", tenantName: "Made Up Ltd", authEventId: "evt-2", createdDateUtc: "2026-01-01T00:00:00", updatedDateUtc: "2026-12-29T00:00:00" }] as Row[],
    tokenStatus: 200, report: 200 as number, priorReport: 200 as number, body: null as unknown };
  const ok = (body: unknown, status = 200) => ({ ok: status >= 200 && status < 300, status, text: async () => (typeof body === "string" ? body : JSON.stringify(body)), headers: { get: (n: string) => (n.toLowerCase() === "retry-after" ? "120" : null) } });
  const pnl = (net: string) => ({ Reports: [{ Rows: [{ RowType: "Section", Title: "Income", Rows: [{ RowType: "Row", Cells: [{ Value: "Sales" }, { Value: net }] }] }, { RowType: "Section", Title: "", Rows: [{ RowType: "SummaryRow", Cells: [{ Value: "Net Profit" }, { Value: net }] }] }] }] });
  let reports = 0;
  const fetcher: Fetch = async (url, init) => {
    calls.push({ method: init?.method ?? "GET", url });
    if (url === "https://identity.xero.com/connect/token") return s.tokenStatus === 200 ? ok({ access_token: jwt({ authentication_event_id: s.event, xero_userid: s.user, scope: s.scopes }), refresh_token: "refresh-new", expires_in: 1800 }) : ok({ error: "invalid_grant" }, 400);
    if (url === "https://api.xero.com/connections") return ok(s.connections);
    if (url.startsWith("https://api.xero.com/connections/")) return ok({}, 204);
    if (url.startsWith("https://api.xero.com/api.xro/2.0/Reports/ProfitAndLoss")) { reports += 1; const status = reports === 1 ? s.report : s.priorReport; return status === 200 ? ok(s.body ?? pnl(reports === 1 ? "100.00" : "80.00")) : ok({}, status); }
    return ok({}, 500);
  };
  return { fetcher, calls, s };
}

async function connected(db: ReturnType<typeof fakeDb>, scopes = XERO_SCOPES) {
  db.tables["xero_connections"] = [{ tenant_id: TENANT, status: "connected", xero_tenant_id: ORG, xero_connection_id: CONN, xero_user_id: "xu-1", scopes, current_run_id: "run-1", last_success_at: "2026-12-28T09:00:00Z", last_error: null, candidates: [] }];
  db.tables["xero_tokens"] = [{ tenant_id: TENANT, refresh_token_enc: await sealToken(KEY, TENANT, "refresh-old"), access_token_enc: await sealToken(KEY, TENANT, "access-old"), access_expires_at: new Date(Date.now() + 1_500_000).toISOString() }];
  db.tables["xero_invoice_snapshots"] = [{ tenant_id: TENANT, run_id: "run-1", total: 1 }];
}
const snapshot = (db: ReturnType<typeof fakeDb>) => JSON.stringify([db.tables["xero_connections"], db.tables["xero_tokens"], db.tables["xero_invoice_snapshots"], db.tables["xero_sync_runs"]]);
const code = async (p: Promise<unknown>) => { try { await p; return "OK"; } catch (e) { return e instanceof XeroError ? e.code : `threw ${String(e)}`; } };
const SETTINGS = { XERO_RELEASE: "approved", XERO_PNL_RELEASE: "approved", XERO_CLIENT_ID: "client", XERO_CLIENT_SECRET: "secret", XERO_REDIRECT_URI: "https://app.example/xero/callback", XERO_TOKEN_KEY: KEY,
  XERO_PILOT_USER_ID: USER, XERO_PILOT_BUSINESS_ID: TENANT, XERO_PILOT_ORGANISATION_ID: ORG };
const saved: Record<string, string | undefined> = {};
beforeEach(() => { for (const [k, v] of Object.entries(SETTINGS)) { saved[k] = process.env[k]; process.env[k] = v; } });
afterEach(() => { for (const k of Object.keys(SETTINGS)) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } });

describe("the permission is separate and never added silently", () => {
  it("the ordinary sign-in asks for exactly what it always did", () => {
    const u = new URL(authoriseUrl({ clientId: "c", redirectUri: "https://app.example/xero/callback" }, "s"));
    expect(u.searchParams.get("scope")).toBe("offline_access accounting.invoices.read accounting.payments.read");
    expect(hasPnlScope(XERO_SCOPES)).toBe(false);
  });
  it("the opt-in asks for that and one read-only report permission, nothing wider", () => {
    const scope = new URL(pnlAuthoriseUrl({ clientId: "c", redirectUri: "https://app.example/xero/callback" }, "s")).searchParams.get("scope")?.split(" ") ?? [];
    expect(scope).toEqual([...BASE, "accounting.reports.profitandloss.read"]);
    expect(scope.some((s) => /write|transactions|settings|contacts|journals|bank|payroll|reports\.read$/.test(s))).toBe(false);
  });
  it("has its own switch, which cannot open where the ordinary connection is closed", () => {
    expect([pnlReleased("approved", true), pnlReleased("approved", false), pnlReleased(undefined, true), pnlReleased("yes", true), pnlReleased("Approved", true)]).toEqual([true, false, false, false, false]);
  });
  it("its notice awaits review, and neither notice's acceptance counts for the other", async () => {
    expect(XERO_PNL_POLICY.status).toBe("awaiting-approval");
    expect(XERO_PNL_POLICY.version).toMatch(/^pnl-\d{4}-\d{2}-\d{2}$/);
    const sha = await xeroPolicySha256(XERO_PNL_POLICY), ordinary = await xeroPolicySha256(XERO_POLICY);
    expect(sha).not.toBe(ordinary);
    expect(pnlAssentProblem(XERO_PNL_POLICY, sha, { policyVersion: XERO_PNL_POLICY.version, contentSha256: sha, assented: true })).toBe("XERO_PNL_NOTICE_DRAFT");
    const published = { ...XERO_PNL_POLICY, status: "published" as const };
    expect(pnlAssentProblem(published, sha, null)).toBe("XERO_PNL_CONTROLS_MISSING");
    expect(pnlAssentProblem(published, sha, { policyVersion: XERO_PNL_POLICY.version, contentSha256: sha, assented: false })).toBe("XERO_PNL_ASSENT_REQUIRED");
    expect(pnlAssentProblem(published, sha, { policyVersion: XERO_PNL_POLICY.version, contentSha256: sha, assented: true })).toBeNull();
    // An acceptance of the ordinary notice, offered to the Profit & Loss gate, and the reverse.
    expect(pnlAssentProblem(published, sha, { policyVersion: XERO_POLICY.version, contentSha256: ordinary, assented: true })).toBe("XERO_PNL_NOTICE_UNPUBLISHED");
    expect(pnlAssentProblem({ ...XERO_POLICY }, ordinary, { policyVersion: XERO_POLICY.version, contentSha256: ordinary, assented: true })).toBe("XERO_PNL_NOTICE_DRAFT");
    expect(xeroAssentProblem(XERO_POLICY, ordinary, { policyVersion: XERO_PNL_POLICY.version, contentSha256: sha, assented: true })).toBe("XERO_POLICY_UNPUBLISHED");
  });
});

describe("asking Xero for the permission", () => {
  it("is refused, with nothing written, unless both switches are on and it is the verified person and business", async () => {
    const db = fakeDb(); await connected(db);
    delete process.env["XERO_PNL_RELEASE"];
    expect(await code(startPnlConsent(db.admin, TENANT, USER))).toBe("XERO_PNL_NOT_RELEASED");
    process.env["XERO_PNL_RELEASE"] = "approved"; process.env["XERO_RELEASE"] = "off";
    expect(await code(startPnlConsent(db.admin, TENANT, USER))).toBe("XERO_NOT_RELEASED");
    process.env["XERO_RELEASE"] = "approved";
    expect(await code(startPnlConsent(db.admin, TENANT, OTHER_USER))).toBe("XERO_NOT_NAMED");
    expect(await code(startPnlConsent(db.admin, OTHER_TENANT, USER))).toBe("XERO_NOT_NAMED");
    delete process.env["XERO_PILOT_ORGANISATION_ID"];
    expect(await code(startPnlConsent(db.admin, TENANT, USER))).toBe("XERO_IDENTITY_MISSING");
    expect([db.writes, db.audit]).toEqual([[], []]);
  });
  it("needs a working connection to the verified organisation, and is not offered twice", async () => {
    const db = fakeDb();
    expect(await code(startPnlConsent(db.admin, TENANT, USER))).toBe("XERO_NOT_CONNECTED");
    await connected(db, `${XERO_SCOPES} ${XERO_PNL_SCOPE}`);
    expect(await code(startPnlConsent(db.admin, TENANT, USER))).toBe("XERO_PNL_ALREADY_GRANTED");
    (db.tables["xero_connections"]?.[0] as Row)["xero_tenant_id"] = ORG_B;
    expect(await code(startPnlConsent(db.admin, TENANT, USER))).toBe("XERO_ORGANISATION_MISMATCH");
    expect(db.tables["xero_oauth_states"]).toEqual([]);
  });
  it("without the audit trail, Xero is not asked", async () => {
    const db = fakeDb({ controls: false }); await connected(db);
    expect(await code(startPnlConsent(db.admin, TENANT, USER))).toBe("XERO_PNL_CONTROLS_MISSING");
    expect(db.tables["xero_oauth_states"]).toEqual([]);
  });
  it("stores only a fingerprint of a single-use state that is marked as this flow's, and changes nothing else", async () => {
    const db = fakeDb(); await connected(db); const before = snapshot(db);
    const url = new URL(await startPnlConsent(db.admin, TENANT, USER));
    const state = url.searchParams.get("state") ?? "";
    expect(state.startsWith(XERO_PNL_STATE_PREFIX)).toBe(true);
    expect(db.tables["xero_oauth_states"]).toHaveLength(1);
    expect(db.tables["xero_oauth_states"]?.[0]).toMatchObject({ state_hash: await hashState(state), tenant_id: TENANT, user_id: USER });
    expect(JSON.stringify(db.tables["xero_oauth_states"])).not.toContain(state);
    expect(db.audit).toEqual([{ action: "consent_start", outcome: "OK", requests: 0, actor: USER }]);
    expect(snapshot(db)).toBe(before);
  });
});

describe("coming back from Xero", () => {
  it("on success replaces the sign-in and records the permission, leaving status, copy and history alone", async () => {
    const db = fakeDb(); await connected(db); const x = fakeXero();
    const oldTokens = JSON.stringify(db.tables["xero_tokens"]);
    expect(await completePnlConsent(db.admin, TENANT, USER, "good", x.fetcher)).toEqual({ leftLinked: 0 });
    const c = db.tables["xero_connections"]?.[0] as Row;
    expect(hasPnlScope(c["scopes"] as string)).toBe(true);
    expect([c["status"], c["xero_tenant_id"], c["xero_connection_id"], c["current_run_id"], c["last_success_at"], c["last_error"]]).toEqual(["connected", ORG, CONN, "run-1", "2026-12-28T09:00:00Z", null]);
    expect(JSON.stringify(db.tables["xero_tokens"])).not.toBe(oldTokens);
    expect(db.tables["xero_invoice_snapshots"]).toHaveLength(1);
    expect(x.calls.map((k) => k.method)).toEqual(["POST", "GET"]);
    expect(db.audit.at(-1)).toMatchObject({ action: "consent_complete", outcome: "OK", requests: 2 });
  });
  const kept = async (arrange: (x: ReturnType<typeof fakeXero>, db: ReturnType<typeof fakeDb>) => void, want: string) => {
    const db = fakeDb(); await connected(db); const x = fakeXero(); arrange(x, db);
    const before = snapshot(db);
    expect(await code(completePnlConsent(db.admin, TENANT, USER, "good", x.fetcher))).toBe(want);
    expect(snapshot(db)).toBe(before);
    expect(x.calls.some((k) => k.url.includes("/connect/revocation"))).toBe(false);
    expect(x.calls.some((k) => k.method === "DELETE" && k.url.endsWith(CONN))).toBe(false);
    expect(db.audit.at(-1)).toMatchObject({ action: "consent_complete", outcome: want });
    return { db, x };
  };
  it("if Xero does not grant the permission, the working sign-in, copy and connection are untouched and nothing is revoked", async () => {
    await kept((x) => { x.s.scopes = BASE; }, "XERO_PNL_SCOPE_DECLINED");
  });
  it("if a permission the working connection relies on is missing from the new sign-in, the old one is kept", async () => {
    await kept((x) => { x.s.scopes = ["offline_access", "accounting.invoices.read", XERO_PNL_SCOPE]; }, "XERO_PNL_SCOPE_DECLINED");
  });
  it("if a different organisation was ticked, nothing is kept, the newly made link is removed and the working one is not", async () => {
    const { x } = await kept((f) => { f.s.connections = [{ id: CONN, tenantId: ORG, tenantType: "ORGANISATION", authEventId: "evt-1", createdDateUtc: "a", updatedDateUtc: "b" }, { id: CONN_B, tenantId: ORG_B, tenantType: "ORGANISATION", authEventId: "evt-2", createdDateUtc: "c", updatedDateUtc: "c" }]; }, "XERO_ORGANISATION_MISMATCH");
    expect(x.calls.filter((k) => k.method === "DELETE").map((k) => k.url)).toEqual([`https://api.xero.com/connections/${CONN_B}`]);
  });
  it("an organisation that was already linked before this sign-in is never unlinked", async () => {
    const { x } = await kept((f) => { f.s.connections = [{ id: CONN_B, tenantId: ORG_B, tenantType: "ORGANISATION", authEventId: "evt-2", createdDateUtc: "a", updatedDateUtc: "b" }]; }, "XERO_ORGANISATION_MISMATCH");
    expect(x.calls.filter((k) => k.method === "DELETE")).toEqual([]);
  });
  it("a sign-in by a different Xero user is not kept", async () => { await kept((x) => { x.s.user = "xu-2"; }, "XERO_PNL_OTHER_USER"); });
  it("a failed exchange, as after cancelling or a stale code, changes nothing", async () => { await kept((x) => { x.s.tokenStatus = 400; }, "XERO_REAUTHORISE"); });
  it("a connection that changed organisation meanwhile is refused before Xero is asked", async () => {
    const { x } = await kept((_x, db) => { (db.tables["xero_connections"]?.[0] as Row)["xero_tenant_id"] = ORG_B; }, "XERO_ORGANISATION_MISMATCH");
    expect(x.calls).toEqual([]);
  });
  it("is refused for anyone else, or with either switch off, before anything is read", async () => {
    const db = fakeDb(); await connected(db); const x = fakeXero();
    expect(await code(completePnlConsent(db.admin, TENANT, OTHER_USER, "good", x.fetcher))).toBe("XERO_NOT_NAMED");
    delete process.env["XERO_PNL_RELEASE"];
    expect(await code(completePnlConsent(db.admin, TENANT, USER, "good", x.fetcher))).toBe("XERO_PNL_NOT_RELEASED");
    expect([x.calls, db.writes]).toEqual([[], []]);
  });
});

describe("reading the report", () => {
  const span = { from: "2026-11-01", to: "2026-11-30" }, prior = { from: "2026-10-01", to: "2026-10-31" };
  const withScope = async (o: { controls?: boolean } = {}) => { const db = fakeDb(o); await connected(db, `${XERO_SCOPES} ${XERO_PNL_SCOPE}`); return db; };
  it("is refused without the permission, and Xero is not asked", async () => {
    const db = fakeDb(); await connected(db); const x = fakeXero();
    expect(await code(readProfitAndLoss(db.admin, TENANT, USER, span, prior, x.fetcher))).toBe("XERO_PNL_PERMISSION_MISSING");
    expect([x.calls, db.limits.used]).toEqual([[], 0]);
  });
  it("is refused for another person or business, with either switch off, or when not connected", async () => {
    const db = await withScope(); const x = fakeXero();
    expect(await code(readProfitAndLoss(db.admin, TENANT, OTHER_USER, span, prior, x.fetcher))).toBe("XERO_NOT_NAMED");
    expect(await code(readProfitAndLoss(db.admin, OTHER_TENANT, USER, span, prior, x.fetcher))).toBe("XERO_NOT_NAMED");
    process.env["XERO_PNL_RELEASE"] = "";
    expect(await code(readProfitAndLoss(db.admin, TENANT, USER, span, prior, x.fetcher))).toBe("XERO_PNL_NOT_RELEASED");
    process.env["XERO_PNL_RELEASE"] = "approved";
    (db.tables["xero_connections"]?.[0] as Row)["status"] = "reauthorise";
    expect(await code(readProfitAndLoss(db.admin, TENANT, USER, span, prior, x.fetcher))).toBe("XERO_REAUTHORISE");
    expect(await code(readProfitAndLoss(fakeDb().admin, TENANT, USER, span, prior, x.fetcher))).toBe("XERO_NOT_CONNECTED");
    expect(x.calls).toEqual([]);
  });
  it("sends two counted, read-only requests on the accrual basis in the standard layout, stores nothing and leaves the connection as it was", async () => {
    const db = await withScope(); const x = fakeXero(); const before = snapshot(db);
    const r = await readProfitAndLoss(db.admin, TENANT, USER, span, prior, x.fetcher);
    expect(x.calls).toEqual([
      { method: "GET", url: "https://api.xero.com/api.xro/2.0/Reports/ProfitAndLoss?fromDate=2026-11-01&toDate=2026-11-30&standardLayout=true&paymentsOnly=false" },
      { method: "GET", url: "https://api.xero.com/api.xro/2.0/Reports/ProfitAndLoss?fromDate=2026-10-01&toDate=2026-10-31&standardLayout=true&paymentsOnly=false" },
    ]);
    expect([r.current.markers[0]?.pence, r.prior?.markers[0]?.pence, r.priorProblem]).toEqual([10_000, 8_000, null]);
    expect(db.limits.used).toBe(2);
    expect([snapshot(db), db.writes]).toEqual([before, []]);
    expect(db.audit).toEqual([{ action: "read", outcome: "OK", requests: 2, actor: USER }]);
    expect(JSON.stringify(db.audit)).not.toMatch(/2026|Sales|100/);
  });
  it("reads one period when no comparison is asked for", async () => {
    const db = await withScope(); const x = fakeXero();
    expect((await readProfitAndLoss(db.admin, TENANT, USER, span, null, x.fetcher)).prior).toBeNull();
    expect(x.calls).toHaveLength(1);
  });
  it("when only the comparison fails, the chosen period is shown and the comparison is absent, not guessed", async () => {
    const db = await withScope(); const x = fakeXero(); x.s.priorReport = 500;
    const r = await readProfitAndLoss(db.admin, TENANT, USER, span, prior, x.fetcher);
    expect([r.current.markers[0]?.pence, r.prior, r.priorProblem]).toEqual([10_000, null, "XERO_READ_FAILED"]);
    expect(db.audit.at(-1)).toMatchObject({ outcome: "PRIOR_UNAVAILABLE" });
  });
  it("a refusal, an unreadable reply or 'too many requests' shows nothing, marks nothing on the connection and is honoured", async () => {
    for (const [status, body, want] of [[403, null, "XERO_PNL_FORBIDDEN"], [401, null, "XERO_PNL_FORBIDDEN"], [200, "not json", "XERO_PNL_UNREADABLE"], [200, { Reports: [] }, "XERO_PNL_UNREADABLE"], [429, null, "XERO_RATE_LIMIT"]] as const) {
      const db = await withScope(); const x = fakeXero(); x.s.report = status; x.s.body = body; const before = snapshot(db);
      expect(await code(readProfitAndLoss(db.admin, TENANT, USER, span, prior, x.fetcher))).toBe(want);
      expect(snapshot(db)).toBe(before);
      expect(db.audit.at(-1)).toMatchObject({ action: "read", outcome: want });
      expect(db.limits.noted).toBe(want === "XERO_RATE_LIMIT" ? 1 : 0);
    }
  });
  it("without the request controls or the audit trail nothing is sent or shown", async () => {
    const db = await withScope({ controls: false }); const x = fakeXero();
    expect(await code(readProfitAndLoss(db.admin, TENANT, USER, span, prior, x.fetcher))).toBe("XERO_CONTROLS_MISSING");
    expect(x.calls).toEqual([]);
  });
  it("a pause Xero asked for is respected before anything is sent", async () => {
    const db = await withScope(); db.limits.blocked = true; const x = fakeXero();
    expect(await code(readProfitAndLoss(db.admin, TENANT, USER, span, prior, x.fetcher))).toBe("XERO_COOLDOWN");
    expect(x.calls).toEqual([]);
  });
});
