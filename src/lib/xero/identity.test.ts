import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { identityReadiness, identityRefusal, isVerifiedOrganisation, sameId, verifiedIdentity, XERO_VERIFIED_SETTINGS } from "./identity";

const P = "dddddddd-dddd-4ddd-8ddd-dddddddddddd", B = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee", O = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const env = (o: Record<string, string | undefined> = {}) => ({ XERO_PILOT_USER_ID: P, XERO_PILOT_BUSINESS_ID: B, XERO_PILOT_ORGANISATION_ID: O, ...o });
const src = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

describe("verified identity for the ordinary Xero connection", () => {
  it("needs all three identifiers, each a plain lower-case id, with the organisation different from the other two", () => {
    expect(verifiedIdentity(env())).toEqual({ personId: P, businessId: B, organisationId: O });
    for (const name of Object.values(XERO_VERIFIED_SETTINGS)) for (const bad of [undefined, "", " ", "x", O.toUpperCase(), `${O} `, "00000000-0000-0000-0000-000000000000"]) expect([name, bad, verifiedIdentity(env({ [name]: bad }))]).toEqual([name, bad, null]);
    expect(verifiedIdentity(env({ XERO_PILOT_ORGANISATION_ID: B }))).toBeNull();
    expect(verifiedIdentity(env({ XERO_PILOT_ORGANISATION_ID: P }))).toBeNull();
  });
  it("refuses with one answer for the wrong person or business and a different one when the settings are not in place", () => {
    expect(identityRefusal(env(), P, B)).toBeNull();
    expect(identityRefusal(env(), P.toUpperCase(), B)).toBeNull();
    expect(identityRefusal(env(), null, B)).toBeNull();
    expect(identityRefusal(env(), "99999999-9999-4999-8999-999999999999", B)).toBe("XERO_NOT_NAMED");
    expect(identityRefusal(env(), P, "ffffffff-ffff-4fff-8fff-ffffffffffff")).toBe("XERO_NOT_NAMED");
    expect(identityRefusal(env(), P, "")).toBe("XERO_NOT_NAMED");
    expect(identityRefusal(env(), "", B)).toBe("XERO_NOT_NAMED");
    expect(identityRefusal(env({ XERO_PILOT_BUSINESS_ID: undefined }), P, B)).toBe("XERO_IDENTITY_MISSING");
    expect(identityRefusal({}, P, B)).toBe("XERO_IDENTITY_MISSING");
  });
  it("compares identifiers exactly and never treats a blank or malformed value as a match", () => {
    expect([sameId(O, O), sameId(O.toUpperCase(), O), sameId("", ""), sameId(null, null), sameId("x", "x"), sameId(O, B)]).toEqual([true, true, false, false, false, false]);
    expect([isVerifiedOrganisation(env(), O), isVerifiedOrganisation(env(), B), isVerifiedOrganisation({}, O), isVerifiedOrganisation(env(), null)]).toEqual([true, false, false, false]);
  });
  it("tells the settings page booleans only", () => {
    expect(identityReadiness(env(), P, B)).toEqual({ saved: true, namedPerson: true, namedBusiness: true });
    expect(identityReadiness(env(), B, P)).toEqual({ saved: true, namedPerson: false, namedBusiness: false });
    expect(identityReadiness({}, P, B)).toEqual({ saved: false, namedPerson: false, namedBusiness: false });
    expect(JSON.stringify(identityReadiness(env(), P, B))).not.toMatch(/[0-9a-f]{8}-/);
  });
  it("every gated entry point checks the release gate, then the verified identity, then the role and verified owner, then acceptance; disconnect checks only the verified owner", () => {
    const f = src("src/lib/xero.functions.ts");
    const body = (name: string) => f.slice(f.indexOf(`export const ${name} =`)).split("\nexport const ")[0] ?? "";
    for (const name of ["startXero", "chooseXeroOrganisation", "refreshXero"]) {
      const b = body(name);
      const at = ["requireRelease();", "requireNamed(data.tenantId, context.userId);", "await guard(context.supabase, data.tenantId);", "await requireAssent(context.supabase, data.tenantId);"].map((x) => b.indexOf(x));
      expect([name, at.every((x) => x > 0), [...at].sort((a, c) => a - c)]).toEqual([name, true, at]);
    }
    const done = body("completeXero");
    expect(done.indexOf("requireNamed(tenantId, context.userId);")).toBeGreaterThan(done.indexOf("await guard(context.supabase, tenantId);"));
    expect(done.indexOf("await completeAuthorisation(")).toBeGreaterThan(done.indexOf("requireNamed(tenantId, context.userId);"));
    const accept = body("acceptXeroPolicy");
    expect(accept.indexOf("requireNamed(data.tenantId, context.userId);")).toBeGreaterThan(0);
    expect(accept.indexOf("requireNamed(data.tenantId, context.userId);")).toBeLessThan(accept.indexOf("await guard(context.supabase, data.tenantId);"));
    // The callback: the server step refuses a missing identity or another person before it reads or marks the stored state.
    const consume = src("src/lib/xero.server.ts"); const c = consume.slice(consume.indexOf("export async function consumeState"));
    expect(c.indexOf('throw new XeroError("XERO_NOT_NAMED")')).toBeLessThan(c.indexOf('admin.from("xero_oauth_states")'));
    // Disconnect: the database's verified owner only, never held back by the release gate or the server settings.
    expect(body("disconnectXero")).not.toContain("requireNamed");
    expect(body("disconnectXero")).not.toContain("requireRelease");
    expect(body("disconnectXero").indexOf("await guard(context.supabase, data.tenantId);")).toBeGreaterThan(0);
    expect(body("disconnectXero").indexOf("await guard(context.supabase, data.tenantId);")).toBeLessThan(body("disconnectXero").indexOf("disconnect("));
    // The guard every managing entry point uses asks the database for the verified owner and refuses on anything but true.
    // It lives in the shared gates file, moved there unchanged so Profit & Loss runs exactly the same checks.
    const all = src("src/lib/xero-gates.server.ts");
    const g = all.slice(all.indexOf("async function guard("), all.indexOf("/** What the database says about the policy"));
    expect(g).toContain("await viewGuard(supabase, tenantId);");
    expect(g).toContain('if (!(await isOwner(supabase, tenantId))) throw new XeroError("XERO_NOT_NAMED");');
    expect(all).toContain('const r = await supabase.rpc("xero_named_reader", { _tenant: tenantId });\n  return !r.error && r.data === true;');
    // Only the readiness question uses the wider check, and it returns no Xero data.
    expect((all + f).split("await viewGuard(").length - 1).toBe(2);
    // Profit & Loss has one readiness question of its own, also yes/no only; every other step there uses the full gates.
    const pnl = src("src/lib/xero-pnl.functions.ts");
    expect(pnl.split("await viewGuard(").length - 1).toBe(1);
    expect(pnl.slice(pnl.indexOf("export const xeroPnlState ="), pnl.indexOf("export const acceptXeroPnlNotice =")).split("await viewGuard(").length - 1).toBe(1);
    for (const name of ["startXeroPnl", "readXeroPnl"]) expect(pnl.slice(pnl.indexOf(`export const ${name} =`)).split("\nexport const ")[0]).toContain("await gates(context.supabase, data.tenantId, context.userId);");
    expect(body("xeroSetupState")).toContain("await viewGuard(context.supabase, data.tenantId);");
    expect(body("xeroSetupState")).not.toContain("admin()");
    // The restricted trial uses the same database check.
    const pilot = src("src/lib/xero-pilot.functions.ts");
    expect(pilot).toContain('const owner = await supabase.rpc("xero_named_reader", { _tenant: tenantId });\n  if (owner.error || owner.data !== true) throw new XeroError("XERO_NOT_NAMED");');
  });
  it("is the only ordinary file that reads those settings, and it takes nothing else from the restricted trial", () => {
    const me = src("src/lib/xero/identity.ts");
    // Built from parts so this test does not itself name the trial's tables.
    const trial = new RegExp([["XERO", "PILOT", "RELEASE"].join("_"), ["xero", "pilot", ""].join("_"), ["xero", "pilot"].join("-"), 'from "\\./pilot"'].join("|"));
    expect(trial.test(me)).toBe(false);
    const ids = new RegExp(`${["XERO", "PILOT", ""].join("_")}(USER|BUSINESS|ORGANISATION)_ID`);
    expect(ids.test(me)).toBe(true);
    for (const p of ["src/lib/xero.functions.ts", "src/lib/xero.server.ts", "src/lib/xero/policy.ts", "src/lib/xero/oauth.ts", "src/lib/domain/xero-sync.ts", "src/lib/domain/xero-receivables.ts", "src/components/finance/xero-reconciliation.tsx"]) expect([p, trial.test(src(p)) || ids.test(src(p))]).toEqual([p, false]);
  });
});
