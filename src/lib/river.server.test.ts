import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { excerpt } from "./domain/river/fixtures";
import type { RiverProvider, RiverProviderRequest, RiverProviderResult } from "./domain/river/provider";
import { answerRiver, gatewayProvider, riverContextView, riverProviderState, type RiverReads } from "./river.server";

const T = "00000000-0000-4000-8000-00000000f900", OTHER_T = "00000000-0000-4000-8000-00000000f901";
const MINE = "00000000-0000-4000-8000-0000000a0001", NOT_MINE = "00000000-0000-4000-8000-0000000a0002", ELSEWHERE = "00000000-0000-4000-8000-0000000b0001";

/** A made-up business held in memory, answering as the database's access rules would. Nothing real is contacted. */
function world(o: { status?: string; tenantStatus?: string; role?: string; modules?: string[]; programmesOnProject?: boolean; member?: boolean } = {}) {
  const log: string[] = [];
  const projects = [{ id: MINE, reference: "ZZ-26-0001", name: "ZZ Hawthorn Quay MSCP", status: "active" }];
  const active = (o.status ?? "active") === "active" && (o.tenantStatus ?? "active") === "active" && o.member !== false;
  const here = (t: string) => t === T;
  const reads: RiverReads = {
    riverAccess: async (t) => { log.push("riverAccess"); return {ready:true,owner:true,ownerEstablished:true,allowed:here(t)&&active,emergencyOff:false,scopes:["projects","integrity"]}; },
    callControls: async () => ({requestLimit:100,inputCharLimit:150000,outputTokenLimit:2500,requestedCreditBudget:1,creditCeilingVerified:true,usageVerified:true}), // OFFLINE fixture only, not an approved production budget
    reserveCall: async () => { log.push("reserve"); return { ok: true, id: "zz-call-1" }; }, // OFFLINE fixture: no ledger, no spend
    closeCall: async (_id, outcome, usage) => { log.push(`close:${outcome}:${usage ? `${usage.inputTokens}/${usage.outputTokens}` : "-"}`); },
    isActiveMember: async (t) => { log.push("isActiveMember"); return here(t) && active; },
    tenant: async (t) => { log.push("tenant"); return here(t) ? { display_name: "ZZ Test Business", status: o.tenantStatus ?? "active" } : null; },
    membership: async (t) => { log.push("membership"); return here(t) && o.member !== false ? { role: o.role ?? "employee", status: o.status ?? "active", commercial_access: false } : null; },
    modulesOn: async (t) => { log.push("modulesOn"); return here(t) ? o.modules ?? ["clients_projects", "programmes"] : []; },
    projects: async (t) => { log.push("projects"); return here(t) ? projects : []; },
    project: async (t, p) => { log.push("project"); return here(t) ? projects.find((x) => x.id === p) ?? null : null; },
    canViewProject: async (t, p) => { log.push("canViewProject"); return here(t) && p === MINE; },
    programmesOn: async () => { log.push("programmesOn"); return o.programmesOnProject ?? true; },
    workflow: async (t, p) => { log.push("workflow"); return here(t) && p === MINE ? { stage: "delivery", on_hold: false, action: "Issue programme review", due: "2026-12-30" } : null; },
    // The Library scope is off in this made-up business unless a test switches it on, exactly as it ships.
    librarySearch: async () => { log.push("librarySearch"); return null; },
    libraryCurrent: async () => { log.push("libraryCurrent"); return {}; },
    libraryDraft: async () => { log.push("libraryDraft"); return null; },
  };
  return { reads, log };
}
/** A stand-in model for tests only. Its text says so, and it records exactly what it was given. */
function mockProvider(result?: RiverProviderResult) {
  const seen: RiverProviderRequest[] = [];
  const provider: RiverProvider = { id: "mock", label: "Mock provider (test only)", generate: async (r) => { seen.push(r); return result ?? { ok: true, text: "[MOCK PROVIDER] The project is at Stage 6 of 8 [S2].", truncated: false }; } };
  return { provider, seen };
}
const ask = (o: Partial<Parameters<typeof answerRiver>[2]> = {}) => ({ tenantId: T, projectId: null, messages: [{ role: "user" as const, content: "Explain what I can access" }], integrity: null, integrityConfirmed: false, ...o });

describe("asking River", () => {
  it("answers an active member about their own business, with the access source", async () => {
    const w = world(), m = mockProvider();
    const a = await answerRiver(w.reads, m.provider, ask());
    expect(a).toMatchObject({ ok: true, provider: "Mock provider (test only)", sources: [{ ref: "S1", kind: "access" }] });
    expect(m.seen).toHaveLength(1);
    expect(m.seen[0]!.maxOutputTokens).toBe(2500);
    expect(m.seen[0]!.input[0]!.content).toContain("ZZ Test Business");
  });
  it("includes an assigned project's register entry and nothing commercial or personal", async () => {
    const w = world(), m = mockProvider();
    const a = await answerRiver(w.reads, m.provider, ask({ projectId: MINE, messages: [{ role: "user", content: "Summarise this project" }] }));
    expect(a.ok && a.sources.map((s) => s.kind)).toEqual(["access", "project"]);
    const sent = m.seen[0]!.input[0]!.content;
    expect(sent).toContain("ZZ-26-0001");
    expect(sent).toContain("Stage 6 of 8");
    expect(sent).toContain("Issue programme review");
    expect(sent).not.toMatch(/"(rate|salary|fee|budget|email|client_id|project_manager_id)"/);
  });
  it("refuses a project in the same business that the person is not assigned to, without calling the model", async () => {
    const w = world(), m = mockProvider();
    expect(await answerRiver(w.reads, m.provider, ask({ projectId: NOT_MINE }))).toMatchObject({ ok: false, reason: "project_unavailable" });
    expect(await answerRiver(w.reads, m.provider, ask({ projectId: ELSEWHERE }))).toMatchObject({ ok: false, reason: "project_unavailable" });
    expect(m.seen).toHaveLength(0);
  });
  it("refuses another business, even with a project ID the person can open at home", async () => {
    const w = world(), m = mockProvider();
    expect(await answerRiver(w.reads, m.provider, ask({ tenantId: OTHER_T, projectId: MINE }))).toMatchObject({ ok: false, reason: "no_access" });
    expect(m.seen).toHaveLength(0);
    // Refused at the first check: no project, list or module read was even attempted for the other business.
    expect(w.log).toEqual(["isActiveMember"]);
  });
  it("refuses suspended, invited and removed members, strangers, a suspended business and a business without Projects", async () => {
    for (const o of [{ status: "suspended" }, { status: "invited" }, { status: "removed" }, { member: false }, { tenantStatus: "suspended" }, { modules: ["programmes"] }, { role: "platform_admin" }]) {
      const w = world(o), m = mockProvider();
      expect(await answerRiver(w.reads, m.provider, ask())).toMatchObject({ ok: false, reason: "no_access" });
      expect(await riverContextView(w.reads, { tenantId: T, projectId: null }, true)).toMatchObject({ ok: false, refusal: "no_access" });
      expect(m.seen).toHaveLength(0);
    }
  });
  it("says AI is not connected instead of answering when no provider is configured", async () => {
    const w = world();
    const a = await answerRiver(w.reads, null, ask({ projectId: MINE }));
    expect(a).toMatchObject({ ok: false, reason: "not_connected" });
    expect(a.ok ? "" : a.message).toContain("no answer was generated");
  });
  it("passes a provider failure on in plain words and never asks twice", async () => {
    for (const reason of ["credits", "busy", "blocked", "filtered", "empty", "unavailable", "stopped"] as const) {
      const w = world(), m = mockProvider({ ok: false, reason });
      const a = await answerRiver(w.reads, m.provider, ask());
      expect(a).toMatchObject({ ok: false, reason });
      expect(m.seen).toHaveLength(1);
    }
  });
  it("only makes its named reads, plus one usage reservation and its close", async () => {
    const w = world(), m = mockProvider();
    await answerRiver(w.reads, m.provider, ask({ projectId: MINE }));
    expect([...new Set(w.log)].sort()).toEqual(["canViewProject", "close:answered:-", "isActiveMember", "membership", "modulesOn", "programmesOn", "project", "projects", "reserve", "riverAccess", "tenant", "workflow"]);
  });
});

describe("programme findings shared with River", () => {
  it("are sent only when sharing was confirmed", async () => {
    const w = world(), m = mockProvider();
    expect(await answerRiver(w.reads, m.provider, ask({ integrity: excerpt() }))).toMatchObject({ ok: false, reason: "unconfirmed" });
    expect(m.seen).toHaveLength(0);
    const a = await answerRiver(w.reads, m.provider, ask({ integrity: excerpt(), integrityConfirmed: true }));
    expect(a.ok && a.sources.map((s) => s.kind)).toEqual(["access", "integrity"]);
    expect(m.seen[0]!.input[0]!.content).toContain("session-supplied");
    expect(m.seen[0]!.input[0]!.content).toContain("64.96");
  });
  it("are refused when malformed, oversized, for another business, for another project, or where Programmes is off", async () => {
    const cases: [Partial<Parameters<typeof world>[0]>, unknown, string | null][] = [
      [{}, { junk: true }, null], [{}, { ...excerpt(), padding: "x".repeat(70_000) }, null], [{}, excerpt({ tenantId: OTHER_T }), null],
      [{}, excerpt({ projectId: NOT_MINE }), MINE], [{ modules: ["clients_projects"] }, excerpt(), null], [{ programmesOnProject: false }, excerpt({ projectId: MINE }), MINE],
    ];
    for (const [o, integrity, projectId] of cases) {
      const w = world(o ?? {}), m = mockProvider();
      expect(await answerRiver(w.reads, m.provider, ask({ integrity, integrityConfirmed: true, projectId }))).toMatchObject({ ok: false, reason: "attachment" });
      expect(m.seen).toHaveLength(0);
    }
  });
  it("leave the excerpt the person holds untouched", async () => {
    const w = world(), m = mockProvider(), mine = excerpt(), before = JSON.stringify(mine);
    await answerRiver(w.reads, m.provider, ask({ integrity: mine, integrityConfirmed: true }));
    expect(JSON.stringify(mine)).toBe(before);
  });
});

describe("the River page's own facts", () => {
  it("lists only the person's projects and whether AI is connected", async () => {
    const w = world();
    const r = await riverContextView(w.reads, { tenantId: T, projectId: MINE }, true);
    expect(r).toMatchObject({ ok: true, view: { provider: { connected: false }, access: { role: "Employee", projectCount: 1, integrityAllowed: true }, projects: [{ id: MINE, status: "Active" }], project: { reference: "ZZ-26-0001", stage: "Stage 6 of 8 · Delivery" } } });
    expect(await riverContextView(w.reads, { tenantId: T, projectId: NOT_MINE }, true)).toMatchObject({ ok: false, refusal: "project_unavailable" });
  });
  it("works in a business with no projects yet", async () => {
    const w = world(); w.reads.projects = async () => [];
    expect(await riverContextView(w.reads, { tenantId: T, projectId: null }, false)).toMatchObject({ ok: true, view: { projects: [], project: null, access: { projectCount: 0 } } });
  });
  it("is connected only when the switch is on and the server has its key", () => {
    expect(riverProviderState(true, "none").connected).toBe(false);
    expect(riverProviderState(false, "lovable-ai").connected).toBe(false);
    expect(riverProviderState(true, "lovable-ai")).toEqual({ connected: true, label: "Built-in AI" });
    expect(riverProviderState(true).connected).toBe(false);
  });
});

describe("River's server code", () => {
  const server = readFileSync("src/lib/river.server.ts", "utf8"), fns = readFileSync("src/lib/river.functions.ts", "utf8");
  it("cannot write, use a privileged client, read files or fetch an address", () => {
    for (const src of [server, fns]) expect(src).not.toMatch(/\.(insert|update|upsert|delete)\(|supabaseAdmin|client\.server|service_role|\.storage\b|\bfetch\(|createSignedUrl|\beval\(|new Function/);
  });
  it("reads only four tables' display fields and named access checks, and writes only its own usage record through two named functions", () => {
    expect([...fns.matchAll(/from\("([a-z_]+)" as never\)/g)].map((m) => m[1]).sort()).toEqual(["projects", "projects", "tenant_memberships", "tenant_modules", "tenants"]);
    expect([...fns.matchAll(/flag\("([a-z_]+)"|rpc\("([a-z_]+)" as never/g)].map((m) => m[1] ?? m[2]).sort()).toEqual(["can_view_project", "commission_overview", "is_active_member", "project_module_active", "river_access", "river_call_controls", "river_close_call", "river_library_current", "river_library_draft", "river_library_search", "river_reserve_call"]);
    expect(fns.match(/createServerFn/g)).toHaveLength(6);
    expect(fns.match(/\.middleware\(\[requireSupabaseAuth\]\)/g)).toHaveLength(5);
    expect(fns).not.toMatch(/data\.(role|userId|access|modules)/);
  });
  it("ships switched off, with no key in the code", () => {
    expect(server).toMatch(/export const RIVER_PROVIDER = "none" as/);
    expect(server + fns).not.toMatch(/sk-[A-Za-z0-9]{8,}|apiKey\s*:|Bearer /);
  });
});

describe("the built-in AI connection (no network: the library is replaced by a stand-in)", () => {
  afterEach(() => { vi.doUnmock("@lovable.dev/ai-gateway"); vi.resetModules(); });
  class GatewayError extends Error { code = "x"; outcome = "failed"; ids = {}; recovery = "none"; remote: { code?: string } | undefined = undefined; }
  class PaymentRequiredError extends GatewayError {} class RateLimitError extends GatewayError {} class PermissionDeniedError extends GatewayError {}
  class CancelledError extends GatewayError {} class AuthenticationError extends GatewayError {} class ConfigurationError extends GatewayError {}
  const errors = { GatewayError, PaymentRequiredError, RateLimitError, PermissionDeniedError, CancelledError, AuthenticationError, ConfigurationError };
  const request = { instructions: "fixed", input: [{ role: "user" as const, content: "q" }], maxOutputTokens: 2500 };
  async function withStream(streamResponse: (payload: Record<string, unknown>, options: Record<string, unknown>) => unknown) {
    const calls: { payload: Record<string, unknown>; options: Record<string, unknown> }[] = [];
    vi.doMock("@lovable.dev/ai-gateway", () => ({ ...errors, streamResponse: async (payload: Record<string, unknown>, options: Record<string, unknown>) => { calls.push({ payload, options }); return streamResponse(payload, options); } }));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    return { calls };
  }
  const events = (list: Record<string, unknown>[]) => (async function* () { for (const e of list) yield e; })();

  it("reads the whole stream, with a fixed model, a bounded reply and no tools", async () => {
    const { calls } = await withStream(() => events([{ type: "response.output_text.delta", delta: "Hello " }, { type: "response.output_text.delta", delta: "there" }, { type: "response.completed" }]));
    const signal = new AbortController().signal;
    expect(await gatewayProvider().generate(request, signal)).toEqual({ ok: true, text: "Hello there", truncated: false });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.payload).toEqual({ model: "openai/gpt-6.1-sol", instructions: "fixed", max_output_tokens: 2500, input: [{ role: "user", content: "q" }] });
    expect(calls[0]!.options).toEqual({ signal });
  });
  it("marks a length-limited answer and refuses a filtered or unfinished one", async () => {
    await withStream(() => events([{ type: "response.output_text.delta", delta: "Part" }, { type: "response.incomplete", response: { incomplete_details: { reason: "max_output_tokens" } } }]));
    expect(await gatewayProvider().generate(request)).toEqual({ ok: true, text: "Part", truncated: true });
    vi.resetModules();
    await withStream(() => events([{ type: "response.output_text.delta", delta: "Part" }, { type: "response.incomplete", response: { incomplete_details: { reason: "content_filter" } } }]));
    expect(await gatewayProvider().generate(request)).toEqual({ ok: false, reason: "filtered" });
    vi.resetModules();
    await withStream(() => events([{ type: "response.output_text.delta", delta: "Part" }]));
    expect(await gatewayProvider().generate(request)).toEqual({ ok: false, reason: "empty" });
  });
  it("turns each failure into a plain reason, once, without logging the question", async () => {
    const table: [Error, string][] = [[new PaymentRequiredError(), "credits"], [new RateLimitError(), "busy"], [new PermissionDeniedError(), "blocked"], [new CancelledError(), "stopped"], [new AuthenticationError(), "not_connected"], [new GatewayError(), "unavailable"], [new Error("boom"), "unavailable"]];
    for (const [error, reason] of table) {
      vi.resetModules();
      const { calls } = await withStream(() => { throw error; });
      expect(await gatewayProvider().generate({ ...request, input: [{ role: "user", content: "SECRET QUESTION" }] })).toEqual({ ok: false, reason });
      expect(calls).toHaveLength(1);
      expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("SECRET QUESTION");
    }
  });
});

describe("owner-only readiness and immediate revocation", () => {
  it("refuses a grant that disappeared without calling provider or reading project context",async()=>{
    const w=world(), m=mockProvider();w.reads.riverAccess=async()=>({ready:true,owner:false,ownerEstablished:true,allowed:false,emergencyOff:false,scopes:[]});
    expect(await answerRiver(w.reads,m.provider,ask({projectId:MINE}))).toMatchObject({ok:false,reason:"no_access"});expect(m.seen).toHaveLength(0);expect(w.log).not.toContain("project");
  });
  it("refuses calls if real usage or genuine credit ceilings are unverified, even when a provider is configured",async()=>{
    const w=world(),m=mockProvider();w.reads.callControls=async()=>null;
    expect(await answerRiver(w.reads,m.provider,ask())).toMatchObject({ok:false,reason:"controls_unverified"});expect(m.seen).toHaveLength(0);
  });
  it("never calls the provider without a reservation, and says so plainly when the month's limit is reached",async()=>{
    for (const reason of ["limit_reached","controls_unverified"] as const) {
      const w=world(),m=mockProvider();w.reads.reserveCall=async()=>({ok:false,reason});
      expect(await answerRiver(w.reads,m.provider,ask())).toMatchObject({ok:false,reason});expect(m.seen).toHaveLength(0);expect(w.log.some((x)=>x.startsWith("close"))).toBe(false);
    }
    const w=world(),m=mockProvider();w.reads.reserveCall=async()=>{throw new Error("ledger missing");};
    expect(await answerRiver(w.reads,m.provider,ask())).toMatchObject({ok:false,reason:"controls_unverified"});expect(m.seen).toHaveLength(0);
  });
  it("reserves only after every access check and immediately before the single provider call, then records the outcome",async()=>{
    const w=world(),m=mockProvider({ok:true,text:"ZZ answer",truncated:false,usage:{inputTokens:12,outputTokens:7}});
    expect(await answerRiver(w.reads,m.provider,ask())).toMatchObject({ok:true});
    expect(m.seen).toHaveLength(1);expect(w.log.filter((x)=>x==="reserve")).toHaveLength(1);expect(w.log).toContain("close:answered:12/7");
    expect(w.log.indexOf("reserve")).toBeGreaterThan(w.log.lastIndexOf("riverAccess",w.log.indexOf("reserve")));
  });
  it("takes no reservation when access, the attachment or the controls already refuse",async()=>{
    const a=world({member:false}),m=mockProvider();await answerRiver(a.reads,m.provider,ask());expect(a.log).not.toContain("reserve");
    const b=world();b.reads.callControls=async()=>null;await answerRiver(b.reads,m.provider,ask());expect(b.log).not.toContain("reserve");
    const c=world();await answerRiver(c.reads,null,ask());expect(c.log).not.toContain("reserve");expect(m.seen).toHaveLength(0);
  });
  it("keeps the reservation counted when the provider fails or throws, and never retries",async()=>{
    const w=world(),m=mockProvider({ok:false,reason:"unavailable"});
    expect(await answerRiver(w.reads,m.provider,ask())).toMatchObject({ok:false,reason:"unavailable"});expect(w.log).toContain("close:unknown:-");expect(m.seen).toHaveLength(1);
    const t=world();const thrower={id:"zz",label:"ZZ",generate:async()=>{throw new Error("boom");}};
    expect(await answerRiver(t.reads,thrower,ask())).toMatchObject({ok:false,reason:"unavailable"});expect(t.log).toContain("close:unknown:-");expect(t.log.filter((x)=>x==="reserve")).toHaveLength(1);
    const u=world(),n=mockProvider();u.reads.closeCall=async()=>{throw new Error("ledger write failed");};
    expect(await answerRiver(u.reads,n.provider,ask())).toMatchObject({ok:true});
  });
  it("keeps integrity-only project-bound handoff but reads no register workflow",async()=>{
    const w=world(),m=mockProvider();w.reads.riverAccess=async()=>({ready:true,owner:false,ownerEstablished:true,allowed:true,emergencyOff:false,scopes:["integrity"]});
    const attachment=excerpt();attachment.binding.projectId=MINE;
    const result=await answerRiver(w.reads,m.provider,ask({projectId:MINE,integrity:attachment,integrityConfirmed:true}));
    expect(result.ok).toBe(true);expect(w.log).not.toContain("workflow");expect(w.log).not.toContain("projects");expect(m.seen[0]?.input[0]?.content).toContain("programme_integrity_excerpt");
  });
  it("discards an answer if access is revoked during generation",async()=>{
    const w=world(),m=mockProvider();let calls=0;w.reads.riverAccess=async()=>({ready:true,owner:true,ownerEstablished:true,allowed:++calls<3,emergencyOff:false,scopes:["projects","integrity"]});
    expect(await answerRiver(w.reads,m.provider,ask())).toMatchObject({ok:false,reason:"no_access"});expect(m.seen).toHaveLength(1);
  });
  it("fails oversized input before provider generation",async()=>{
    const w=world(),m=mockProvider();expect(await answerRiver(w.reads,m.provider,ask({messages:[{role:"user",content:"x".repeat(2001)}]}))).toMatchObject({ok:false,reason:"invalid_input"});expect(m.seen).toHaveLength(0);
  });
});
