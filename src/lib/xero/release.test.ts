import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { isPreviewHost } from "@/lib/domain/programme-integrity/native";
import { AI_FORBIDDEN_SOURCE, RIVER_CALLABLE_FUNCTIONS, RIVER_NEVER_SEES, RIVER_READABLE_TABLES, riverSourceAllowed } from "@/lib/domain/river/access";
import { RIVER_INSTRUCTIONS } from "@/lib/domain/river/prompt";
import { retryAfterSeconds, XERO_SCOPES, xeroReleased, xeroReleaseMode } from "./oauth";
import { XERO_POLICY, xeroAssentProblem, xeroPolicySha256, xeroPolicyText, type XeroPolicy } from "./policy";

const src = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

describe("Xero release gate rule", () => {
  it("is off for anything but the two exact values", () => {
    for (const v of [undefined, "", " ", "APPROVED", "Approved", "approved ", " approved", "true", "1", "on", "yes", "preview", "preview-uat ", "live"]) expect([v, xeroReleaseMode(v)]).toEqual([v, "off"]);
    expect(xeroReleaseMode("approved")).toBe("approved");
    expect(xeroReleaseMode("preview-uat")).toBe("preview-uat");
  });
  it("opens the supervised test on previews only, and never the published site or a custom domain", () => {
    const preview = isPreviewHost("id-preview--33227cd4-f4b1-569a-b159-ba78dade449c.lovable.app");
    const published = isPreviewHost("emerald-crew-compass.lovable.app");
    expect([preview, published, isPreviewHost("os.emeraldrockgroup.com")]).toEqual([true, false, false]);
    expect(xeroReleased("preview-uat", preview)).toBe(true);
    expect(xeroReleased("preview-uat", published)).toBe(false);
    expect(xeroReleased(undefined, preview)).toBe(false);
    expect(xeroReleased("approved", published)).toBe(true);
  });
  it("every gated server function checks the gate before it reads anything, and disconnect never does", () => {
    const text = src("src/lib/xero.functions.ts");
    const body = (name: string) => { const from = text.indexOf(`export const ${name} =`); return text.slice(from, text.indexOf("\nexport const ", from + 10) === -1 ? undefined : text.indexOf("\nexport const ", from + 10)); };
    for (const name of ["startXero", "completeXero", "chooseXeroOrganisation", "refreshXero"]) {
      const b = body(name);
      const gate = b.indexOf("requireRelease();");
      expect([name, gate > 0]).toEqual([name, true]);
      for (const later of ["await guard(", "await admin()", "consumeState(", "requireAssent("]) if (b.includes(later)) expect([name, later, b.indexOf(later) > gate]).toEqual([name, later, true]);
      if (name !== "completeXero") expect([name, b.includes("await requireAssent(")]).toEqual([name, true]);
    }
    const d = body("disconnectXero");
    expect(d.includes("requireRelease")).toBe(false);
    expect(d.includes("requireAssent")).toBe(false);
    expect(d.includes("await guard(")).toBe(true);
  });
  it("the supervised test value is tied to the one preview address registered as the callback", () => {
    expect(src("src/lib/xero.functions.ts")).toContain('preview = isPreviewHost(host) && !host.startsWith("live--") && host === new URL(process.env["XERO_REDIRECT_URI"] ?? "").hostname.toLowerCase();');
  });
  it("asks Xero for the three read-only permissions and nothing else", () => {
    expect(XERO_SCOPES).toBe("offline_access accounting.invoices.read accounting.payments.read");
  });
  it("reads Retry-After as whole seconds between a minute and a day, and ignores anything else", () => {
    const res = (v: string | null) => ({ headers: { get: (n: string) => (n.toLowerCase() === "retry-after" ? v : null) } });
    expect([retryAfterSeconds(res("120")), retryAfterSeconds(res("5")), retryAfterSeconds(res("999999")), retryAfterSeconds(res(null)), retryAfterSeconds(res("soon")), retryAfterSeconds(res("-3")), retryAfterSeconds({})]).toEqual([120, 60, 86_400, null, null, null, null]);
  });
});

describe("Xero privacy notice and terms", () => {
  const gate = (o: Partial<{ policyVersion: string | null; contentSha256: string | null; assented: boolean }> = {}) => ({ policyVersion: "2027-01-10", contentSha256: "x", assented: true, ...o });
  it("is a draft, says so, and cannot be accepted", async () => {
    expect(XERO_POLICY.status).toBe("draft");
    const sha = await xeroPolicySha256();
    expect(xeroAssentProblem(XERO_POLICY, sha, { policyVersion: XERO_POLICY.version, contentSha256: sha, assented: true })).toBe("XERO_POLICY_DRAFT");
    expect(src("src/lib/xero.functions.ts")).toContain('if (XERO_POLICY.status !== "published") throw new XeroError("XERO_POLICY_DRAFT");');
  });
  it("once published, counts only for the exact wording the database lists as current", async () => {
    const live: XeroPolicy = { ...XERO_POLICY, version: "2027-01-10", status: "published" };
    const sha = await xeroPolicySha256(live);
    expect(xeroAssentProblem(live, sha, null)).toBe("XERO_CONTROLS_MISSING");
    expect(xeroAssentProblem(live, sha, gate({ policyVersion: null, contentSha256: null, assented: false }))).toBe("XERO_POLICY_UNPUBLISHED");
    expect(xeroAssentProblem(live, sha, gate({ contentSha256: "0".repeat(64) }))).toBe("XERO_POLICY_UNPUBLISHED");
    expect(xeroAssentProblem(live, sha, gate({ policyVersion: "2027-02-01", contentSha256: sha }))).toBe("XERO_POLICY_UNPUBLISHED");
    expect(xeroAssentProblem(live, sha, gate({ contentSha256: sha, assented: false }))).toBe("XERO_ASSENT_REQUIRED");
    expect(xeroAssentProblem(live, sha, gate({ contentSha256: sha }))).toBeNull();
    const reworded: XeroPolicy = { ...live, sections: [{ heading: "1", paragraphs: ["Different words."] }] };
    expect(await xeroPolicySha256(reworded)).not.toBe(sha);
  });
  it("names the company, the responsible person, the data, the purpose, the AI exclusion and what is still unresolved", () => {
    const text = xeroPolicyText();
    for (const phrase of ["EMERALD ROCK CONSULTANCY LIMITED", "16985953", "WA3 2AP", "Owner, Daniel Thorpe", "accounting.invoices.read", "accounting.payments.read", "contact name", "13-week cash forecast", "never given to River", "never used to train", "within 24 hours of discovery", "400 days", "dan@emeraldrockgroup.com", "Megan Thorpe", "not verified training or guaranteed availability", "No private deputy email is published"]) expect([phrase, text.includes(phrase)]).toEqual([phrase, true]);
    expect(text).not.toMatch(/is compliant|complies with|guarantees compliance/i);
  });
  it("matches the review copy in docs word for word, which is marked as a draft", () => {
    const doc = src("docs/xero/drafts/privacy-notice-and-terms.md");
    expect(doc).toContain("DRAFT FOR DAN'S REVIEW - NOT IN FORCE");
    for (const s of XERO_POLICY.sections) { expect(doc).toContain(`## ${s.heading}`); for (const p of s.paragraphs) expect(doc).toContain(p); }
    const reviewBody = doc.slice(doc.indexOf("## 1."), doc.indexOf("\n\n---", doc.indexOf("## 1.")));
    expect(reviewBody).toBe(XERO_POLICY.sections.map((s) => `## ${s.heading}\n\n${s.paragraphs.join("\n\n")}`).join("\n\n"));
    expect(src("docs/xero/drafts/incident-procedure.md")).toContain("DRAFT FOR DAN'S REVIEW");
  });
  it("records only the confirmed contact and deputy nomination across the drafts", () => {
    for (const text of [xeroPolicyText(), src("docs/xero/drafts/privacy-notice-and-terms.md"), src("docs/xero/drafts/incident-procedure.md")]) {
      expect(text).toContain("dan@emeraldrockgroup.com");
      expect(text).toContain("Megan Thorpe");
      expect(text).toContain("not verified training or guaranteed availability");
      expect(text).not.toMatch(/\[Operational contact email to be confirmed\.|\[Deputy to be confirmed\.|\[Support and data-rights contact to be confirmed\./);
      expect([...text.matchAll(/[\w.+-]+@emeraldrockgroup\.com/g)].map((m) => m[0])).toEqual(expect.arrayContaining(["dan@emeraldrockgroup.com"]));
      expect([...text.matchAll(/[\w.+-]+@emeraldrockgroup\.com/g)].every((m) => m[0] === "dan@emeraldrockgroup.com")).toBe(true);
    }
    expect(XERO_POLICY.status).toBe("draft");
  });
  it("keeps integration scope, unresolved legal/provider decisions and approved purge distinct", () => {
    const text = xeroPolicyText();
    for (const phrase of ["integration-only", "broader Emerald Rock OS privacy policy", "Lawful basis", "controller/processor allocation", "not itself a determination of lawful basis", "Retention periods", "Dan approved the disconnect purge rule and migration 0118", "Original", "Local purge is not proof", "backups may retain deleted data", "Indirect", "no-model-access restriction is broader"]) {
      expect(text.toLowerCase()).toContain(phrase.toLowerCase());
    }
    expect(text).not.toContain("Subject to Dan's approval of the deletion rule");
    expect(text).not.toContain("not shared with any other third party");
    expect(text).not.toContain("Paid invoices and payments are read for the last 400 days only");
  });
  it("records separate Xero and ICO clocks, thresholds, processors and no-report records", () => {
    const text = xeroPolicyText();
    for (const phrase of ["api@support.xero.com", "api@xero.com", "within 24 hours of discovery", "within 72 hours of awareness", "unlikely to risk people's rights and freedoms", "High-risk breaches", "without undue delay", "including reasons for not reporting", "processors must notify the controller"]) expect(text).toContain(phrase);
    const incident = src("docs/xero/drafts/incident-procedure.md");
    for (const phrase of ["earliest suspicion/discovery", "not automatically identical", "unless the breach is unlikely", "without delaying urgent containment", "before local purge", "Local deletion", "phased updates", "no-report rationale", "not a complete incident record", "reintroduce purged data", "Replacing the token encryption key", "must not delay or suppress statutory notifications"]) expect(incident.toLowerCase()).toContain(phrase.toLowerCase());
  });
  it("records the current draft fingerprint and leaves enquiries unsent and facts unverified", async () => {
    expect(src("docs/xero/drafts/privacy-notice-and-terms.md")).toContain(await xeroPolicySha256());
    const enquiries = src("docs/xero/hosting-evidence.md");
    for (const phrase of ["Ready-To-Send Lovable Enquiry — Not Sent", "Ready-To-Send Xero Enquiry — Not Sent", "£0 plan", "project-specific evidence", "AI build agent/sandbox", "Demo Company", "XERO_RELEASE", "Backup expiry"]) expect(enquiries).toContain(phrase);
    expect(enquiries).not.toContain("€0");
  });
});

describe("Xero data never reaches River or any other AI feature", () => {
  const blocked = ["xero_connections", "xero_tokens", "xero_invoice_snapshots", "xero_payment_snapshots", "xero_cash_selections", "xero_sync_runs", "xero_audit_events", "cash_balances", "cash_outflows", "issued_invoices", "invoice_drafts", "final_invoices", "finance_month_costs"];
  const blockedFns = ["cash_position", "xero_cash_items", "xero_gate", "select_xero_invoices_for_cash", "project_financials", "director_overview", "invoice_draft_money", "billing_candidates"];
  it("refuses every Xero, cash and invoice source by name", () => {
    for (const t of blocked) expect([t, riverSourceAllowed("table", t)]).toEqual([t, false]);
    for (const f of blockedFns) expect([f, riverSourceAllowed("function", f)]).toEqual([f, false]);
    for (const t of RIVER_READABLE_TABLES) expect([t, AI_FORBIDDEN_SOURCE.test(t), riverSourceAllowed("table", t)]).toEqual([t, false, true]);
    for (const f of RIVER_CALLABLE_FUNCTIONS) expect([f, AI_FORBIDDEN_SOURCE.test(f), riverSourceAllowed("function", f)]).toEqual([f, false, true]);
    expect(riverSourceAllowed("table", "projects; xero_tokens")).toBe(false);
    expect(riverSourceAllowed("function", "tenants")).toBe(false);
  });
  it("River's server code reads only through that check and names nothing outside the list", () => {
    const text = src("src/lib/river.functions.ts");
    expect(text).toContain("const sb = onlyRiverSources(unguarded);");
    const named = [...text.matchAll(/\.(from|rpc)\("([a-z_]+)"/g)].map((m) => [m[1] === "from" ? "table" : "function", m[2] ?? ""] as const);
    expect(named.length).toBeGreaterThan(8);
    for (const [kind, name] of named) expect([name, riverSourceAllowed(kind, name)]).toEqual([name, true]);
    expect(text).not.toMatch(/supabaseAdmin|client\.server/);
  });
  it("tells the person and the model that Xero is out of scope", () => {
    expect(RIVER_NEVER_SEES.some((x) => /Xero/.test(x))).toBe(true);
    expect(RIVER_INSTRUCTIONS).toContain("anything read from Xero or worked out from it");
  });
  it("no file that calls an AI model reads a Xero, cash or invoice source, and no Xero file calls an AI model", () => {
    const lib = join(process.cwd(), "src/lib");
    const files = readdirSync(lib).filter((f) => /\.(functions|server)\.ts$/.test(f) && !f.includes(".test."));
    const callers = files.filter((f) => /ai-gateway|ai\.gateway\.lovable|LOVABLE_API_KEY/.test(readFileSync(join(lib, f), "utf8")));
    expect(callers.sort()).toEqual(["compare.functions.ts", "health.functions.ts", "rebalance.functions.ts", "river.functions.ts", "river.server.ts"]);
    for (const f of callers) {
      const text = readFileSync(join(lib, f), "utf8");
      const named = [...text.matchAll(/\.(?:from|rpc)\(\s*"([a-z_]+)"/g)].map((m) => m[1] ?? "");
      for (const name of named) expect([f, name, AI_FORBIDDEN_SOURCE.test(name)]).toEqual([f, name, false]);
      // Comments may say what is excluded; code may not name it.
      const code = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
      expect([f, /xero/i.test(code)]).toEqual([f, false]);
    }
    for (const f of ["src/lib/xero.server.ts", "src/lib/xero.functions.ts", "src/lib/xero/oauth.ts", "src/lib/xero-data.ts", "src/lib/domain/xero-sync.ts", "src/lib/cash-data.ts"]) expect([f, /ai-gateway|ai\.gateway|LOVABLE_API_KEY|river/i.test(src(f))]).toEqual([f, false]);
  });
  it("the Xero server files log fixed words and codes only, never what the caller or Xero sent", () => {
    for (const f of ["src/lib/xero.server.ts", "src/lib/xero.functions.ts", "src/lib/xero/oauth.ts"]) {
      const logs = [...src(f).matchAll(/console\.\w+\(([^\n]*)\)/g)].map((m) => m[1] ?? "");
      for (const l of logs) expect([f, l, /^(`\[xero\] refresh failed: \$\{code\}`|"\[xero\] unexpected failure")$/.test(l)]).toEqual([f, l, true]);
    }
  });
});
