import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { pilotAcceptRefusal, pilotChecklist, pilotEnvReadiness, pilotReady, type PilotReadiness } from "@/lib/xero/pilot";
import { XERO_POLICY, xeroAssentProblem, xeroPolicySha256, xeroPolicyText } from "@/lib/xero/policy";
import {
  pilotAssentProblem, pilotPublicationProblem, XERO_PILOT_POLICY, XERO_PILOT_POLICY_SCOPE, XERO_PILOT_VERSION, xeroPilotPolicyOpenItems, xeroPilotPolicySha256, xeroPilotPolicyText,
  type PilotPolicyGate, type XeroPilotPolicy,
} from "./xero-pilot.policy.server";

const src = (path: string) => readFileSync(join(process.cwd(), path), "utf8");
const DAN = "11111111-1111-4111-8111-111111111111", ERC = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", ORG = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const CALLBACK = "https://id-preview--33227cd4-f4b1-569a-b159-ba78dade449c.lovable.app/xero/callback";
const env = (over: Record<string, string | undefined> = {}) => ({ XERO_PILOT_USER_ID: DAN, XERO_PILOT_BUSINESS_ID: ERC, XERO_PILOT_ORGANISATION_ID: ORG, XERO_REDIRECT_URI: CALLBACK, XERO_CLIENT_ID: "id", XERO_CLIENT_SECRET: "s", XERO_TOKEN_KEY: "k".repeat(40), ...over });
/** A finished wording, as it would be after Dan's answers: published, with nothing left open. */
const live: XeroPilotPolicy = { ...XERO_PILOT_POLICY, status: "published", sections: [{ heading: "1. Fixture", paragraphs: ["Fixture wording with nothing left open."] }] };
const gateFor = async (p: XeroPilotPolicy, over: Partial<PilotPolicyGate> = {}): Promise<PilotPolicyGate> =>
  ({ scope: XERO_PILOT_POLICY_SCOPE, policyVersion: p.version, contentSha256: await xeroPilotPolicySha256(p), assented: true, assentedAt: "2027-01-10T10:00:00.000Z", ...over });

describe("pilot notice: kept apart from the ordinary connection's notice", () => {
  it("the ordinary draft is unchanged and still a draft", async () => {
    expect([XERO_POLICY.version, XERO_POLICY.status]).toEqual(["2026-12-27", "draft"]);
    expect(src("docs/xero/drafts/privacy-notice-and-terms.md")).toContain(await xeroPolicySha256());
    expect(src("src/lib/xero/policy.ts")).not.toMatch(/pilot/i);
  });
  it("a pilot version name can never be an ordinary one, and the reverse", () => {
    const ordinary = /^[0-9]{4}-[0-9]{2}-[0-9]{2}(-[0-9]{1,2})?$/; // the check on xero_policy_versions.version (0118)
    expect(src("drizzle/migrations/0118_xero_compliance_controls.sql")).toContain("check (version ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}(-[0-9]{1,2})?$')");
    expect([XERO_PILOT_VERSION.test(XERO_PILOT_POLICY.version), ordinary.test(XERO_PILOT_POLICY.version)]).toEqual([true, false]);
    expect([XERO_PILOT_VERSION.test(XERO_POLICY.version), ordinary.test(XERO_POLICY.version)]).toEqual([false, true]);
    for (const v of ["2026-12-27", "pilot", "pilot-", "Pilot-2026-12-27", "pilot-2026-12-27 ", "x-pilot-2026-12-27"]) expect([v, XERO_PILOT_VERSION.test(v)]).toEqual([v, false]);
  });
  it("the two wordings have different fingerprints even if the sections were identical", async () => {
    const same: XeroPilotPolicy = { ...XERO_PILOT_POLICY, version: XERO_POLICY.version, title: XERO_POLICY.title, sections: XERO_POLICY.sections };
    expect(xeroPilotPolicyText(same)).not.toBe(xeroPolicyText());
    expect(await xeroPilotPolicySha256(same)).not.toBe(await xeroPolicySha256());
    expect(await xeroPilotPolicySha256()).not.toBe(await xeroPolicySha256());
    expect(xeroPilotPolicyText().startsWith(`[scope: ${XERO_PILOT_POLICY_SCOPE}]`)).toBe(true);
  });
  it("a recorded pilot acceptance never satisfies the ordinary gate", async () => {
    const g = await gateFor(live);
    const ordinaryLive = { ...XERO_POLICY, status: "published" as const };
    // Even if the pilot's answer were handed to the ordinary rule, the version and fingerprint are not the ordinary text's.
    expect(xeroAssentProblem(ordinaryLive, await xeroPolicySha256(ordinaryLive), g)).toBe("XERO_POLICY_UNPUBLISHED");
    expect(xeroAssentProblem(XERO_POLICY, await xeroPolicySha256(), g)).toBe("XERO_POLICY_DRAFT");
  });
  it("a recorded ordinary acceptance never satisfies the pilot gate", async () => {
    const ordinaryLive = { ...XERO_POLICY, status: "published" as const };
    const ordinaryGate = { policyVersion: ordinaryLive.version, contentSha256: await xeroPolicySha256(ordinaryLive), assented: true };
    const sha = await xeroPilotPolicySha256(live);
    // The ordinary store's answer has no pilot scope, and its version and fingerprint are not the pilot's.
    expect(pilotAssentProblem(live, sha, { ...ordinaryGate, scope: null, assentedAt: null })).toBe("XERO_PILOT_POLICY_UNPUBLISHED");
    expect(pilotAssentProblem(live, sha, { ...ordinaryGate, scope: XERO_PILOT_POLICY_SCOPE, assentedAt: null })).toBe("XERO_PILOT_POLICY_UNPUBLISHED");
    // The ordinary wording dressed as the pilot's is refused for its scope and version.
    const dressed = { ...ordinaryLive, scope: "ordinary" } as XeroPilotPolicy;
    expect(pilotAssentProblem(dressed, ordinaryGate.contentSha256, { ...ordinaryGate, scope: XERO_PILOT_POLICY_SCOPE, assentedAt: null })).toBe("XERO_PILOT_POLICY_UNPUBLISHED");
    expect(pilotAssentProblem({ ...dressed, scope: XERO_PILOT_POLICY_SCOPE }, ordinaryGate.contentSha256, { ...ordinaryGate, scope: XERO_PILOT_POLICY_SCOPE, assentedAt: null })).toBe("XERO_PILOT_POLICY_UNPUBLISHED");
  });
  it("in the code, each flow asks only its own store", () => {
    const pilot = src("src/lib/xero-pilot.functions.ts"), ordinary = src("src/lib/xero.functions.ts");
    expect(/pilot/i.test(ordinary)).toBe(false);
    for (const never of ["record_xero_assent", "XERO_POLICY", "xeroAssentProblem", "xeroPolicySha256", "@/lib/xero/policy", "xero_assents"]) expect([never, pilot.includes(never)]).toEqual([never, false]);
    // xero_gate is asked once, only for whether the shared limits and audit trail exist; its acceptance answer is discarded.
    expect(pilot.match(/"xero_gate"/g)).toHaveLength(1);
    const controls = pilot.slice(pilot.indexOf("async function controlsInstalled("), pilot.indexOf("async function readPilotGate("));
    expect(controls).toContain('rpc("xero_gate"');
    expect(/assented|policyVersion|contentSha256/.test(controls)).toBe(false);
    const need = pilot.slice(pilot.indexOf("async function requireAssent("), pilot.indexOf("const admin = async"));
    expect(need).toContain("pilotAssentProblem(XERO_PILOT_POLICY, await xeroPilotPolicySha256(), await readPilotGate(supabase, tenantId))");
    expect(pilot.match(/rpc\("([a-z_]+)"/g)?.sort()).toEqual(['rpc("finance_admin"', 'rpc("record_xero_pilot_assent"', 'rpc("xero_gate"', 'rpc("xero_pilot_policy_gate"']);
  });
});

describe("pilot notice: refused unless published for this business in this wording, and personally accepted", () => {
  it("today's wording is a draft with open items, so nothing can be accepted or used", async () => {
    const sha = await xeroPilotPolicySha256();
    expect(XERO_PILOT_POLICY.status).toBe("draft");
    expect(xeroPilotPolicyOpenItems().length).toBeGreaterThan(0);
    expect(pilotAssentProblem(XERO_PILOT_POLICY, sha, null)).toBe("XERO_PILOT_POLICY_STORE_MISSING");
    // Even with a matching row and a recorded acceptance in the store, a draft is refused.
    expect(pilotAssentProblem(XERO_PILOT_POLICY, sha, await gateFor(XERO_PILOT_POLICY))).toBe("XERO_PILOT_POLICY_DRAFT");
    // Marking it published while items in square brackets remain is refused too.
    const rushed: XeroPilotPolicy = { ...XERO_PILOT_POLICY, status: "published" };
    expect(pilotAssentProblem(rushed, await xeroPilotPolicySha256(rushed), await gateFor(rushed))).toBe("XERO_PILOT_POLICY_DRAFT");
  });
  it("checks the store, the version and the exact wording before acceptance counts", async () => {
    const sha = await xeroPilotPolicySha256(live);
    expect(pilotAssentProblem(live, sha, await gateFor(live))).toBeNull();
    expect(pilotAssentProblem(live, sha, null)).toBe("XERO_PILOT_POLICY_STORE_MISSING");
    expect(pilotAssentProblem(live, sha, await gateFor(live, { policyVersion: null, contentSha256: null, assented: false }))).toBe("XERO_PILOT_POLICY_UNPUBLISHED");
    expect(pilotAssentProblem(live, sha, await gateFor(live, { policyVersion: "pilot-2027-02-01" }))).toBe("XERO_PILOT_POLICY_UNPUBLISHED");
    expect(pilotAssentProblem(live, sha, await gateFor(live, { contentSha256: "0".repeat(64) }))).toBe("XERO_PILOT_POLICY_UNPUBLISHED");
    expect(pilotAssentProblem(live, sha, await gateFor(live, { scope: "something-else" }))).toBe("XERO_PILOT_POLICY_UNPUBLISHED");
    expect(pilotAssentProblem(live, sha, await gateFor(live, { assented: false, assentedAt: null }))).toBe("XERO_PILOT_ASSENT_REQUIRED");
    expect(pilotPublicationProblem(live, sha, await gateFor(live, { assented: false }))).toBeNull();
  });
  it("a reworded text or a new version withdraws an earlier acceptance", async () => {
    const accepted = await gateFor(live);
    const reworded: XeroPilotPolicy = { ...live, sections: [{ heading: "1. Fixture", paragraphs: ["Different words."] }] };
    expect(pilotAssentProblem(reworded, await xeroPilotPolicySha256(reworded), accepted)).toBe("XERO_PILOT_POLICY_UNPUBLISHED");
    const next: XeroPilotPolicy = { ...live, version: "pilot-2027-01-20" };
    expect(pilotAssentProblem(next, await xeroPilotPolicySha256(next), accepted)).toBe("XERO_PILOT_POLICY_UNPUBLISHED");
  });
  it("readiness needs the store, the publication and the personal acceptance, each on its own line", () => {
    const all: PilotReadiness = { ...pilotEnvReadiness(env({ XERO_PILOT_RELEASE: "preview-uat" }), "trusted", DAN, ERC), safeguards: true, storage: true, ordinaryUnused: true, policyStore: true, policyPublished: true, policyAccepted: true, connected: false, authorisedAt: null, lastReadAt: null, lastError: null };
    expect(pilotReady(all)).toBe(true);
    for (const over of [{ policyStore: false }, { policyPublished: false }, { policyAccepted: false }]) expect([over, pilotReady({ ...all, ...over })]).toEqual([over, false]);
    expect(pilotChecklist(all).map((s) => s.key)).toEqual(["host", "appSettings", "ids", "person", "business", "safeguards", "storage", "ordinary", "policyStore", "policy", "assent", "switch"]);
  });
});

describe("pilot notice: who may accept, where, and never automatically", () => {
  const ok = { env: env(), host: "trusted" as const, originOk: true, userId: DAN, tenantId: ERC };
  it("only the named person, for the named business, at the registered preview address, with the ordinary connection off", () => {
    expect(pilotAcceptRefusal(ok)).toBeNull(); // the pilot switch need not be on yet
    expect(pilotAcceptRefusal({ ...ok, host: "not-preview" })).toBe("XERO_PILOT_PREVIEW_ONLY");
    expect(pilotAcceptRefusal({ ...ok, host: "other-preview" })).toBe("XERO_PILOT_PREVIEW_ONLY");
    expect(pilotAcceptRefusal({ ...ok, originOk: false })).toBe("XERO_PILOT_PREVIEW_ONLY");
    expect(pilotAcceptRefusal({ ...ok, env: env({ XERO_RELEASE: "approved" }) })).toBe("XERO_PILOT_CONFLICT");
    expect(pilotAcceptRefusal({ ...ok, env: env({ XERO_PILOT_ORGANISATION_ID: undefined }) })).toBe("XERO_PILOT_NOT_CONFIGURED");
    expect(pilotAcceptRefusal({ ...ok, userId: "22222222-2222-4222-8222-222222222222" })).toBe("XERO_PILOT_NOT_ALLOWED");
    expect(pilotAcceptRefusal({ ...ok, tenantId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" })).toBe("XERO_PILOT_NOT_ALLOWED");
  });
  it("the server records acceptance only after every check, for the wording the person was shown, with an explicit confirmation", () => {
    const fns = src("src/lib/xero-pilot.functions.ts");
    const from = fns.indexOf("export const acceptXeroPilotPolicy ="), b = fns.slice(from, fns.indexOf("\nexport const ", from + 10));
    const order = ["pilotAcceptRefusal(", "await guard(context.supabase, data.tenantId);", "pilotPublicationProblem(XERO_PILOT_POLICY, sha,", 'throw new XeroError("XERO_PILOT_POLICY_CHANGED")', 'rpc("record_xero_pilot_assent"'].map((x) => b.indexOf(x));
    expect(order.every((n) => n > 0)).toBe(true);
    expect([...order].sort((a, c) => a - c)).toEqual(order);
    expect(fns).toContain("confirm: z.literal(true)");
    expect(b).not.toContain("await admin()"); // recorded as the signed-in person, never with the privileged client
    // Nothing else in the pilot records an acceptance: not the status call, connect, the callback or a read.
    expect(fns.match(/record_xero_pilot_assent/g)).toHaveLength(1);
    expect(src("src/lib/xero-pilot.server.ts")).not.toMatch(/assent/i);
  });
  it("the screen never ticks the box itself and sends the version and fingerprint it displayed", () => {
    const ui = src("src/components/finance/xero-pilot.tsx");
    expect(ui).toContain("const [agreed, setAgreed] = useState(false);");
    expect(ui.match(/setAgreed\(true\)/g)).toBeNull();
    expect(ui).toContain('accept({ data: { tenantId, version: shown?.version ?? "", sha256: shown?.sha256 ?? "", confirm: true } })');
    expect(ui).toContain("disabled={!opened || !agreed || acceptance.isPending}");
    expect(ui).toContain('const canAccept = !!policy && r.policyPublished && !r.policyAccepted && r.namedPerson && r.host === "trusted";');
    expect(ui).not.toMatch(/acceptance\.mutate\(\)(?![}\s]*>)/); // called only from the button's onClick
  });
});

describe("pilot notice: preview-only visibility", () => {
  it("the wording lives in a server-only file that no page, component or shared module imports", () => {
    const fns = src("src/lib/xero-pilot.functions.ts");
    expect(fns).toContain('from "@/lib/xero-pilot.policy.server"');
    for (const f of ["src/components/finance/xero-pilot.tsx", "src/routes/_authenticated/t.$tenantId.settings.xero.tsx", "src/lib/xero/pilot.ts", "src/lib/xero-data.ts", "src/lib/xero.functions.ts"]) {
      expect([f, /xero-pilot\.policy|\bXERO_PILOT_POLICY\b/.test(src(f))]).toEqual([f, false]);
    }
    expect(src("src/components/finance/xero-pilot.tsx")).not.toContain("What Is Shown And Not Saved");
  });
  it("the status call refuses away from a preview before anything else, and gives the wording only to the named business", () => {
    const fns = src("src/lib/xero-pilot.functions.ts");
    const from = fns.indexOf("export const xeroPilotState ="), b = fns.slice(from, fns.indexOf("\nconst acceptance", from));
    expect(b.indexOf('if (host === "not-preview") throw new XeroError("XERO_PILOT_PREVIEW_ONLY");')).toBeGreaterThan(0);
    expect(b.indexOf("await guard(")).toBeGreaterThan(b.indexOf('"XERO_PILOT_PREVIEW_ONLY"'));
    expect(b.indexOf("XERO_PILOT_POLICY.sections")).toBeGreaterThan(b.indexOf("await guard("));
    expect(b).toContain("policy: named.namedBusiness ? {");
    expect(b).toContain("} : null,");
  });
  it("AI code never names the pilot notice or its store", () => {
    const access = src("src/lib/domain/river/access.ts");
    expect(/xero_pilot_policy|xero_pilot_assents|xero-pilot\.policy/.test(access)).toBe(false);
  });
});

describe("pilot notice: the wording says only what the code does and claims nothing unapproved", () => {
  const text = xeroPilotPolicyText();
  it("matches the review copy in the docs", async () => {
    const doc = src("docs/xero/drafts/pilot-notice-and-terms.md");
    expect(doc).toContain(await xeroPilotPolicySha256());
    expect(doc).toContain("DRAFT FOR DAN'S REVIEW - NOT IN FORCE");
    expect(doc).toContain(XERO_PILOT_POLICY.sections.map((s) => `## ${s.heading}\n\n${s.paragraphs.join("\n\n")}`).join("\n\n"));
  });
  it("quotes the figures the code uses", () => {
    const server = src("src/lib/xero-pilot.server.ts");
    expect([src("src/lib/domain/xero-sync.ts").includes("XERO_PAID_WINDOW_DAYS = 400"), text.includes("modified-since cutoff of 400 days")]).toEqual([true, true]);
    expect([src("src/lib/xero/oauth.ts").includes("STATE_MINUTES = 10"), text.includes("A state lasts ten minutes")]).toEqual([true, true]);
    expect([src("drizzle/migrations/0118_xero_compliance_controls.sql").includes("when 'ok' then interval '5 minutes'"), text.includes("waits five minutes")]).toEqual([true, true]);
    expect([src("drizzle/migrations/0118_xero_compliance_controls.sql").includes("u.hour < now() - interval '72 hours'"), text.includes("older than 72 hours")]).toEqual([true, true]);
    expect([src("drizzle/migrations/0124_xero_pilot_store.sql").includes("create unique index xero_pilot_connections_single"), text.includes("at most one such record")]).toEqual([true, true]);
    expect([src("src/lib/xero/oauth.ts").includes('name: "AES-GCM"'), text.includes("AES-GCM")]).toEqual([true, true]);
    // Every column of the sign-in record is described; none of them can hold a name, invoice or amount.
    expect(server).toContain("xero_user_id: tokens.xeroUserId, scopes: tokens.scopes.join(\" \")");
    for (const phrase of ["your account identifier", "the Xero organisation's identifier", "Xero's connection identifier", "Xero's identifier for the Xero user", "the permissions granted", "in encrypted form", "the last read and the last problem"]) expect([phrase, text.includes(phrase)]).toEqual([phrase, true]);
    expect(text).toContain("accounting.invoices.read and accounting.payments.read");
    expect(text).toContain("no scheduled or background reading");
  });
  it("keeps lawful basis, retention, hosting and build-tool access open, and claims no compliance", () => {
    for (const phrase of ["Lawful basis: not yet determined", "not approved", "Retention periods", "are not decided", "backup retention is unverified", "whether any processing takes place outside the UK", "replies are pending", "The tooling used to build this app has platform-level access", "not an assurance about unverified provider or build-tooling access", "Scope to be confirmed by Dan"]) expect([phrase, text.includes(phrase)]).toEqual([phrase, true]);
    expect(text).not.toMatch(/\b(UK GDPR compliant|GDPR[- ]compliant|fully compliant|is compliant|complies with|we rely on legitimate interests|our lawful basis is|ISO ?27001|SOC ?2|guarantee[sd]? that)\b/i);
    expect(text).not.toMatch(/not shared with any (other )?third party/i);
    expect([...text.matchAll(/[\w.+-]+@emeraldrockgroup\.com/g)].every((m) => m[0] === "dan@emeraldrockgroup.com")).toBe(true);
  });
  it("does not describe the ordinary connection's stored copies, cash forecast or purge as the pilot's", () => {
    expect(text).not.toMatch(/switches to a new complete copy|13-week cash forecast|disconnect purge rule|imported Xero invoice\/payment copies/);
    expect(text).toContain("Nothing from the pilot feeds Finance, the cash forecast, Xero Reconciliation, exports or reports.");
  });
});

describe("pilot notice: proposed storage is separate, additive and not applied", () => {
  const sql = src("docs/xero/proposed/xero_pilot_policy.sql");
  const code = sql.replace(/^\s*--.*$/gm, "");
  it("creates only its own tables and functions and never touches the ordinary ones", () => {
    expect(sql.startsWith("-- PROPOSED, NOT APPLIED.")).toBe(true);
    expect([...code.matchAll(/create table public\.(\w+)/g)].map((m) => m[1])).toEqual(["xero_pilot_policy_versions", "xero_pilot_assents"]);
    expect([...code.matchAll(/create function public\.(\w+)/g)].map((m) => m[1])).toEqual(["xero_pilot_policy_version_guard", "xero_pilot_policy_gate", "record_xero_pilot_assent"]);
    expect(/xero_policy_versions|public\.xero_assents|xero_gate\b|record_xero_assent|xero_audit_events/.test(code)).toBe(false);
    expect(/\b(drop|alter (table|function) public\.(?!xero_pilot_)|create or replace|insert into public\.(?!xero_pilot_assents)|create policy)\b/i.test(code)).toBe(false);
    expect(code).toContain("check (version ~ '^pilot-[0-9]{4}-[0-9]{2}-[0-9]{2}(-[0-9]{1,2})?$')");
    expect(code).toContain("where x.tenant_id = _tenant");
    expect(code).toContain("revoke all on public.xero_pilot_policy_versions, public.xero_pilot_assents from public, anon, authenticated;");
  });
  it("is outside migration history, has an undo file, and nothing is published", () => {
    for (const f of ["drizzle/migrations/0124_xero_pilot_store.sql"]) expect(src(f)).not.toMatch(/xero_pilot_policy|xero_pilot_assents/);
    expect(src("src/integrations/supabase/types.ts")).not.toMatch(/xero_pilot_policy|xero_pilot_assents/);
    const undo = src("docs/xero/rollback/xero_pilot_policy_rollback.sql");
    for (const name of ["record_xero_pilot_assent", "xero_pilot_policy_gate", "xero_pilot_assents", "xero_pilot_policy_versions", "xero_pilot_policy_version_guard"]) expect([name, undo.includes(name)]).toEqual([name, true]);
    expect(code).not.toMatch(/insert into public\.xero_pilot_policy_versions/);
  });
});
