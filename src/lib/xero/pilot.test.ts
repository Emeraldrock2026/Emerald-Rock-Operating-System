import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { AI_FORBIDDEN_SOURCE, RIVER_CALLABLE_FUNCTIONS, RIVER_READABLE_TABLES, riverSourceAllowed } from "@/lib/domain/river/access";
import { xeroReleased } from "./oauth";
import {
  earlierOrganisations, ordinaryOff, pilotAllowlist, pilotChecklist, pilotEnvReadiness, pilotEnvRefusal, pilotHost, pilotId, pilotOriginOk, pilotReady, pilotRefusal, pilotSwitchOn, pinOrganisation,
  type PilotReadiness,
} from "./pilot";

const src = (path: string) => readFileSync(join(process.cwd(), path), "utf8");
const files = (dir: string): string[] => readdirSync(join(process.cwd(), dir)).flatMap((f) => { const p = `${dir}/${f}`; return statSync(join(process.cwd(), p)).isDirectory() ? files(p) : [p]; });
const DAN = "11111111-1111-4111-8111-111111111111", ERC = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", ORG = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const PREVIEW = "https://id-preview--33227cd4-f4b1-569a-b159-ba78dade449c.lovable.app";
const CALLBACK = `${PREVIEW}/xero/callback`;
const env = (over: Record<string, string | undefined> = {}) => ({ XERO_PILOT_RELEASE: "preview-uat", XERO_PILOT_USER_ID: DAN, XERO_PILOT_BUSINESS_ID: ERC, XERO_PILOT_ORGANISATION_ID: ORG, XERO_REDIRECT_URI: CALLBACK, XERO_CLIENT_ID: "c", XERO_CLIENT_SECRET: "s", XERO_TOKEN_KEY: "k".repeat(40), ...over });

describe("restricted pilot: allowlist", () => {
  it("needs three exact lower-case ids and names only the settings that are missing", () => {
    expect(pilotAllowlist(env())).toEqual({ allow: { userId: DAN, businessId: ERC, organisationId: ORG }, missing: [] });
    expect(pilotAllowlist({}).missing).toEqual(["XERO_PILOT_USER_ID", "XERO_PILOT_BUSINESS_ID", "XERO_PILOT_ORGANISATION_ID"]);
    for (const bad of ["", " ", "Dan Thorpe", "EMERALD ROCK CONSULTANCY LIMITED", ` ${ORG}`, `${ORG} `, ORG.toUpperCase(), "00000000-0000-0000-0000-000000000000", ORG.replace(/-/g, ""), `${ORG},${ERC}`, "*"]) {
      expect([bad, pilotAllowlist(env({ XERO_PILOT_ORGANISATION_ID: bad })).allow]).toEqual([bad, null]);
      expect([bad, pilotAllowlist(env({ XERO_PILOT_USER_ID: bad })).missing]).toEqual([bad, ["XERO_PILOT_USER_ID"]]);
    }
    expect(pilotAllowlist(env({ XERO_PILOT_ORGANISATION_ID: ERC })).missing).toEqual(["XERO_PILOT_ORGANISATION_ID"]);
  });
  it("compares ids exactly and never by anything that is not an id", () => {
    expect([pilotId(DAN.toUpperCase()), pilotId("dan"), pilotId(null), pilotId(`${DAN}x`)]).toEqual([DAN, "", "", ""]);
  });
});

describe("restricted pilot: switches", () => {
  it("has one exact on value and is separate from the ordinary release", () => {
    for (const v of [undefined, "", "approved", "Preview-UAT", "preview-uat ", "true", "on"]) expect([v, pilotSwitchOn({ XERO_PILOT_RELEASE: v })]).toEqual([v, false]);
    expect(pilotSwitchOn({ XERO_PILOT_RELEASE: "preview-uat" })).toBe(true);
    expect(xeroReleased(env()["XERO_RELEASE" as never], true)).toBe(false);
    expect([ordinaryOff({}), ordinaryOff({ XERO_RELEASE: "preview-uat" }), ordinaryOff({ XERO_RELEASE: "approved" })]).toEqual([true, false, false]);
  });
  it("refuses in a fixed order and gives another person or business one answer that names neither", () => {
    const ask = (over: Record<string, string | undefined>, userId = DAN, tenantId: string | null = ERC) => pilotEnvRefusal(env(over), userId, tenantId);
    expect(ask({})).toBeNull();
    expect(ask({ XERO_RELEASE: "preview-uat", XERO_PILOT_RELEASE: undefined, XERO_PILOT_USER_ID: undefined })).toBe("XERO_PILOT_CONFLICT");
    expect(ask({ XERO_PILOT_RELEASE: undefined, XERO_PILOT_USER_ID: undefined })).toBe("XERO_NOT_RELEASED");
    expect(ask({ XERO_PILOT_USER_ID: undefined })).toBe("XERO_PILOT_NOT_CONFIGURED");
    expect(ask({}, "22222222-2222-4222-8222-222222222222")).toBe("XERO_PILOT_NOT_ALLOWED");
    expect(ask({}, DAN, "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb")).toBe("XERO_PILOT_NOT_ALLOWED");
    expect(ask({}, "", ERC)).toBe("XERO_PILOT_NOT_ALLOWED");
    expect(ask({}, DAN, null)).toBeNull();
  });
});

describe("restricted pilot: address", () => {
  it("trusts only the preview host registered as the Xero callback", () => {
    expect(pilotHost(`${PREVIEW}/_serverFn/abc`, CALLBACK)).toBe("trusted");
    expect(pilotHost("https://emerald-crew-compass.lovable.app/_serverFn/abc", CALLBACK)).toBe("not-preview");
    expect(pilotHost("https://os.emeraldrockgroup.com/x", CALLBACK)).toBe("not-preview");
    expect(pilotHost("https://live--33227cd4-f4b1-569a-b159-ba78dade449c.lovable.app/x", CALLBACK)).toBe("not-preview");
    expect(pilotHost("https://id-preview--00000000-0000-4000-8000-000000000000.lovable.app/x", CALLBACK)).toBe("other-preview");
    expect(pilotHost("http://localhost:8080/x", CALLBACK)).toBe("other-preview");
    expect(pilotHost(`${PREVIEW}/x`, undefined)).toBe("other-preview");
    expect(pilotHost(`${PREVIEW}/x`, "https://emerald-crew-compass.lovable.app/xero/callback")).toBe("other-preview");
    expect(pilotHost("https://emerald-crew-compass.lovable.app/x", "https://emerald-crew-compass.lovable.app/xero/callback")).toBe("not-preview");
    expect(pilotHost("not a url", CALLBACK)).toBe("not-preview");
  });
  it("a browser that names its origin must name the trusted one", () => {
    expect([pilotOriginOk(null, CALLBACK), pilotOriginOk(PREVIEW, CALLBACK), pilotOriginOk("https://emerald-crew-compass.lovable.app", CALLBACK), pilotOriginOk("https://evil.example", CALLBACK), pilotOriginOk(PREVIEW, undefined)]).toEqual([true, true, false, false, false]);
  });
  it("the published site is refused first, whatever else is true", () => {
    const base = { env: env(), userId: DAN, tenantId: ERC };
    expect(pilotRefusal({ ...base, host: "trusted", originOk: true })).toBeNull();
    for (const host of ["not-preview", "other-preview"] as const) expect(pilotRefusal({ ...base, host, originOk: true })).toBe("XERO_PILOT_PREVIEW_ONLY");
    expect(pilotRefusal({ ...base, host: "trusted", originOk: false })).toBe("XERO_PILOT_PREVIEW_ONLY");
    expect(pilotRefusal({ env: {}, userId: "x", tenantId: "y", host: "not-preview", originOk: true })).toBe("XERO_PILOT_PREVIEW_ONLY");
  });
});

describe("restricted pilot: organisation", () => {
  const org = (id: string, name = "") => ({ connectionId: `conn-${id}`, xeroTenantId: id, name });
  it("pins by id only: a matching name with another id is not the organisation", () => {
    const impostor = org("dddddddd-dddd-4ddd-8ddd-dddddddddddd", "EMERALD ROCK CONSULTANCY LIMITED");
    expect(pinOrganisation([impostor], ORG)).toEqual({ pinned: null, others: [impostor] });
    const real = org(ORG.toUpperCase(), "Any Name");
    expect(pinOrganisation([impostor, real], ORG)).toEqual({ pinned: real, others: [impostor] });
    expect(pinOrganisation([real], "").pinned).toBeNull();
  });
  it("counts organisations linked before this sign-in other than the named one", () => {
    const c = (tenantId: string, authEventId: string, tenantType = "ORGANISATION") => ({ tenantId, authEventId, tenantType });
    expect(earlierOrganisations([c(ORG, "now"), c(ORG, "before"), c("dddddddd-dddd-4ddd-8ddd-dddddddddddd", "now"), c("x", "before", "PRACTICE")], "now", ORG)).toBe(0);
    expect(earlierOrganisations([c(ORG, "now"), c("dddddddd-dddd-4ddd-8ddd-dddddddddddd", "before")], "now", ORG)).toBe(1);
    expect(earlierOrganisations(null, "now", ORG)).toBe(0);
  });
});

describe("restricted pilot: readiness", () => {
  const all: PilotReadiness = { ...pilotEnvReadiness(env(), "trusted", DAN, ERC), safeguards: true, storage: true, ordinaryUnused: true, policyStore: true, policyPublished: true, policyAccepted: true, connected: false, authorisedAt: null, lastReadAt: null, lastError: null };
  it("is ready only when every step is done, and carries no id", () => {
    expect(pilotReady(all)).toBe(true);
    for (const over of [{ host: "other-preview" as const }, { switchOn: false }, { ordinaryOff: false }, { ordinaryUnused: false }, { missingIds: ["XERO_PILOT_USER_ID" as const] }, { namedPerson: false }, { namedBusiness: false }, { appSettings: false }, { safeguards: false }, { storage: false }, { policyStore: false }, { policyPublished: false }, { policyAccepted: false }]) {
      expect([over, pilotReady({ ...all, ...over })]).toEqual([over, false]);
    }
    const text = JSON.stringify([all, pilotChecklist(all)]);
    for (const id of [DAN, ERC, ORG]) expect(text.includes(id)).toBe(false);
  });
  it("today's real state (nothing set) is locked", () => {
    const now = pilotEnvReadiness({}, "trusted", DAN, ERC);
    expect([now.switchOn, now.namedPerson, now.namedBusiness, now.missingIds.length]).toEqual([false, false, false, 3]);
  });
});

describe("restricted pilot: isolation in the code", () => {
  const server = src("src/lib/xero-pilot.server.ts");
  const fns = src("src/lib/xero-pilot.functions.ts");
  const body = (name: string) => { const from = fns.indexOf(`export const ${name} =`); const to = fns.indexOf("\nexport const ", from + 10); return fns.slice(from, to === -1 ? undefined : to); };
  it("every gated entry point checks the address, switches and allowlist before the database, and disconnect never does", () => {
    for (const name of ["startXeroPilot", "completeXeroPilot", "readXeroPilot"]) {
      const b = body(name);
      const gate = b.indexOf("requirePilotGate(");
      expect([name, gate > 0]).toEqual([name, true]);
      for (const later of ["await guard(", "await admin()", "pilotConsumeState(", "await requireAssent("]) if (b.includes(later)) expect([name, later, b.indexOf(later) > gate]).toEqual([name, later, true]);
      expect([name, b.includes("await guard("), b.includes("await requireAssent(")]).toEqual([name, true, true]);
    }
    const done = body("completeXeroPilot");
    expect(done).toContain('const businessId = pilotAllowlist(env()).allow?.businessId ?? "";');
    expect(done.indexOf("await guard(context.supabase, businessId);")).toBeGreaterThan(done.indexOf("requirePilotGate(context.userId, businessId);"));
    expect(done.indexOf("await admin()")).toBeGreaterThan(done.indexOf("await requireAssent(context.supabase, businessId);"));
    expect(done.indexOf('if (tenantId !== businessId) throw new XeroError("XERO_STATE_INVALID");')).toBeGreaterThan(done.indexOf("pilotConsumeState("));
    expect(done.indexOf("pilotComplete(")).toBeGreaterThan(done.indexOf("await requireAssent("));
    const d = body("disconnectXeroPilot");
    expect([d.includes("requirePilotGate"), d.includes("requireAssent"), d.includes("await guard(")]).toEqual([false, false, true]);
    const s = body("xeroPilotState");
    expect(s.indexOf('if (host === "not-preview") throw new XeroError("XERO_PILOT_PREVIEW_ONLY");')).toBeGreaterThan(0);
    expect(s.indexOf("await guard(")).toBeGreaterThan(s.indexOf('"XERO_PILOT_PREVIEW_ONLY"'));
    expect(s.indexOf("await admin()")).toBeGreaterThan(s.indexOf("await guard("));
  });
  it("every server step re-checks the pilot on its first line, except disconnect", () => {
    for (const name of ["pilotStart", "pilotComplete", "pilotRead"]) {
      const from = server.indexOf(`export async function ${name}(`);
      const first = server.slice(server.indexOf("{\n", from) + 2).split("\n")[0] ?? "";
      expect([name, first.includes("requirePilot(userId, tenantId)")]).toEqual([name, true]);
    }
    const dis = server.slice(server.indexOf("export async function pilotDisconnect("));
    expect(dis.includes("requirePilot(")).toBe(false);
  });
  it("touches only its own two tables, plus a count of the ordinary connection; never the stored copies, tokens, cash or exports", () => {
    const named = [...server.matchAll(/\.from\(([^)]+)\)/g)].map((m) => m[1]);
    expect([...new Set(named)].sort()).toEqual(['"xero_connections"', "CONNECTIONS", "STATES"]);
    expect(server).toContain('const CONNECTIONS = "xero_pilot_connections";');
    expect(server).toContain('const STATES = "xero_pilot_states";');
    expect(server).toContain('admin.from("xero_connections").select("tenant_id", { count: "exact", head: true })');
    for (const never of ["xero_tokens", "xero_sync_runs", "xero_invoice_snapshots", "xero_payment_snapshots", "xero_cash_selections", "xero_activate_run", "xero_disconnect_purge", "invoice_draft", "cash_"]) expect([never, server.includes(never)]).toEqual([never, false]);
    expect([...server.matchAll(/control\(admin, "([a-z_]+)"/g)].map((m) => m[1]).sort()).toEqual(["xero_refresh_begin", "xero_refresh_end"]);
    expect(server.match(/console\.(log|info|warn|error|debug)\(/g)).toEqual(["console.error("]);
    expect(server).toContain("console.error(`[xero pilot] read failed: ${code}`);");
  });
  it("nothing outside the pilot's own files reads its tables", () => {
    const own = ["src/lib/xero-pilot.server.ts", "src/lib/xero-pilot.server.test.ts", "src/lib/xero/pilot.test.ts", "src/integrations/supabase/types.ts"];
    // The pilot's entry points also call its own notice store by function name; they read no pilot table directly.
    const fnsOnly = [...src("src/lib/xero-pilot.functions.ts").matchAll(/[a-z_]*xero_pilot_[a-z_]+/g)].map((m) => m[0]);
    expect([...new Set(fnsOnly)].sort()).toEqual(["record_xero_pilot_assent", "xero_pilot_policy_gate"]);
    own.push("src/lib/xero-pilot.functions.ts", "src/lib/xero-pilot.policy.server.ts", "src/lib/xero-pilot.policy.test.ts");
    const hits = files("src").filter((f) => /\.(ts|tsx)$/.test(f) && !own.includes(f) && /xero_pilot_/.test(src(f)));
    expect(hits).toEqual([]);
  });
  it("AI code cannot name the pilot or its tables", () => {
    for (const t of ["xero_pilot_connections", "xero_pilot_states"]) { expect(AI_FORBIDDEN_SOURCE.test(t)).toBe(true); expect(riverSourceAllowed("table", t)).toBe(false); }
    expect([...RIVER_READABLE_TABLES, ...RIVER_CALLABLE_FUNCTIONS].some((n) => /xero|pilot/i.test(n))).toBe(false);
    const ai = files("src").filter((f) => /river|rebalance|health|drawing-compar|ai-gateway/i.test(f) && /\.(ts|tsx)$/.test(f) && !/\.test\./.test(f));
    expect(ai.length).toBeGreaterThan(5);
    for (const f of ai) expect([f, /xero-pilot|xero\/pilot|PilotView|readXeroPilot/.test(src(f))]).toEqual([f, false]);
  });
  it("the screen keeps the figures in the component only: no query cache, no browser storage", () => {
    const ui = src("src/components/finance/xero-pilot.tsx");
    expect(ui).toContain("const [view, setView] = useState<PilotView | null>(null);");
    expect(ui).toContain("const look = useMutation({");
    expect(/localStorage|sessionStorage|indexedDB|setQueryData|document\.cookie/.test(ui)).toBe(false);
    expect(ui).toContain("if (!state.data?.ok) return null;");
    expect(src("src/lib/xero-pilot.functions.ts")).toContain('setResponseHeader("Cache-Control", "no-store")');
  });
  it("the ordinary connection's gates are unchanged and never look at the pilot", () => {
    const ordinary = src("src/lib/xero.functions.ts");
    expect(/pilot/i.test(ordinary)).toBe(false);
    const gates = src("src/lib/xero-gates.server.ts");
    expect(/pilot/i.test(gates)).toBe(false);
    expect(ordinary).toContain('from "@/lib/xero-gates.server"');
    expect(gates).toContain('return xeroReleaseState({ setting: env["XERO_RELEASE"]');
    expect(/PILOT/.test(src("src/lib/xero.server.ts"))).toBe(false);
  });
  it("the applied storage is server-only, additive and has an undo file", () => {
    const sql = src("drizzle/migrations/0124_xero_pilot_store.sql");
    expect(sql).toContain("revoke all on public.xero_pilot_connections, public.xero_pilot_states from public, anon, authenticated;");
    expect(sql.match(/create policy/gi)).toBeNull();
    expect(/\b(drop|alter table public\.(?!xero_pilot_)|create (or replace )?function|insert into|update public)/i.test(sql)).toBe(false);
    expect(/contact|invoice_number|amount|total|tenant_name/i.test(sql.replace(/^--.*$/gm, "").replace(/comment on.*$/gm, ""))).toBe(false);
    expect(readdirSync(join(process.cwd(), "drizzle/migrations")).filter((f) => /pilot/i.test(f))).toEqual(["0124_xero_pilot_store.sql", "0125_xero_pilot_policy.sql"]);
    expect(src("docs/xero/rollback/xero_pilot_store_rollback.sql")).toContain("drop table if exists public.xero_pilot_connections;");
  });
});
