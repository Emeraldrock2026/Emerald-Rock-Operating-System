import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { isPreviewHost } from "@/lib/domain/programme-integrity/native";
import { AI_FORBIDDEN_SOURCE, RIVER_CALLABLE_FUNCTIONS, RIVER_NEVER_SEES, RIVER_READABLE_TABLES, riverSourceAllowed } from "@/lib/domain/river/access";
import { RIVER_INSTRUCTIONS } from "@/lib/domain/river/prompt";
import { platformPreviewHost, retryAfterSeconds, XERO_SCOPES, xeroReleased, xeroReleaseMode, xeroReleaseState, type XeroReleaseEvidence } from "./oauth";
import { XERO_POLICY, xeroAssentProblem, xeroPolicyOpenItems, xeroPolicySha256, xeroPolicyText, type XeroPolicy } from "./policy";
import { XERO_STALE_HOURS } from "@/lib/domain/xero-sync";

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
    // The rule lives in the shared gates file (moved there unchanged so Profit & Loss runs exactly the same checks).
    const f = src("src/lib/xero-gates.server.ts");
    expect(src("src/lib/xero.functions.ts")).not.toMatch(/x-forwarded|referer|getRequest/i);
    expect(f).toContain("return xeroReleaseState({ setting: env[\"XERO_RELEASE\"], requestUrl: request.url, redirectUri: env[\"XERO_REDIRECT_URI\"], origin: request.headers.get(\"origin\"),");
    expect(f).toContain("platformPreviewHost: platformPreviewHost(env) }, isPreviewHost);");
    // The server never reads a forwarded header to decide where a request came to, except to hand it to the rule that can only refuse.
    expect(f.match(/x-forwarded/g)).toHaveLength(1);
    expect(f).not.toMatch(/referer/i);
  });
  describe("release for the dedicated preview address", () => {
    const HOST = "id-preview--33227cd4-f4b1-569a-b159-ba78dade449c.lovable.app", ORIGIN = `https://${HOST}`, CB = `${ORIGIN}/xero/callback`;
    const PLATFORM = { LOVABLE_SANDBOX: "1", LOVABLE_DEV_SERVER: "true", LOVABLE_PREVIEW_HOST: HOST };
    // What the preview's own server receives for a page opened at the dedicated address: the local hop, the browser's Origin.
    const hosted = { setting: "preview-uat", requestUrl: "http://localhost:8080/_serverFn/x", redirectUri: CB, origin: ORIGIN, forwardedHost: null, platformPreviewHost: platformPreviewHost(PLATFORM) };
    const ask = (o: Partial<XeroReleaseEvidence> = {}) => xeroReleaseState({ ...hosted, ...o }, isPreviewHost);
    it("opens for the preview's own server reached from the dedicated address, with or without the proxy's forwarded host", () => {
      expect(ask()).toBe("open");
      expect(ask({ forwardedHost: HOST })).toBe("open");
      expect(ask({ requestUrl: `${ORIGIN}/_serverFn/x`, platformPreviewHost: null })).toBe("open");
    });
    it("says the switch is off, not that the address is wrong, when nothing is released", () => {
      for (const setting of [undefined, "", "Preview-UAT", "preview", "true", "preview-uat "]) expect([setting, ask({ setting })]).toEqual([setting, "off"]);
    });
    it("refuses every other address, naming the address as the reason", () => {
      const other = "id-preview--00000000-0000-0000-0000-000000000000.lovable.app";
      const cases: [string, Partial<XeroReleaseEvidence>][] = [
        ["the published site", { requestUrl: "https://emerald-crew-compass.lovable.app/_serverFn/x", origin: "https://emerald-crew-compass.lovable.app", platformPreviewHost: null }],
        ["a custom domain", { requestUrl: "https://os.emeraldrockgroup.com/_serverFn/x", origin: "https://os.emeraldrockgroup.com", platformPreviewHost: null }],
        ["the published site's server forging every header", { requestUrl: "https://emerald-crew-compass.lovable.app/_serverFn/x", origin: ORIGIN, forwardedHost: HOST, platformPreviewHost: null }],
        ["a local server that is not the platform's preview, forging every header", { origin: ORIGIN, forwardedHost: HOST, platformPreviewHost: null }],
        ["the editor's frame or any other page calling the preview's server", { origin: "https://33227cd4-f4b1-569a-b159-ba78dade449c.lovableproject.com" }],
        ["another project's preview page", { origin: `https://${other}` }],
        ["no Origin at all", { origin: null }],
        ["Origin with the wrong scheme", { origin: `http://${HOST}` }],
        ["a forwarded host for another address", { forwardedHost: other }],
        ["a forwarded host list", { forwardedHost: `${HOST}, ${other}` }],
        ["a draft's preview server", { platformPreviewHost: "id-preview-6--33227cd4-f4b1-569a-b159-ba78dade449c.lovable.app" }],
        ["a branded live preview as the callback", { redirectUri: "https://live--33227cd4-f4b1-569a-b159-ba78dade449c.erc.lovable.app/xero/callback", origin: "https://live--33227cd4-f4b1-569a-b159-ba78dade449c.erc.lovable.app", platformPreviewHost: "live--33227cd4-f4b1-569a-b159-ba78dade449c.erc.lovable.app" }],
        ["a callback that is not a preview address", { redirectUri: "https://emerald-crew-compass.lovable.app/xero/callback", origin: "https://emerald-crew-compass.lovable.app", platformPreviewHost: "emerald-crew-compass.lovable.app" }],
        ["no callback saved", { redirectUri: undefined }],
        ["an unreadable request address", { requestUrl: "" }],
      ];
      for (const [label, o] of cases) expect([label, ask(o)]).toEqual([label, "address"]);
    });
    it("takes the preview address only from the platform's start-up settings for its own preview server", () => {
      expect(platformPreviewHost(PLATFORM)).toBe(HOST);
      for (const env of [{}, { LOVABLE_PREVIEW_HOST: HOST }, { ...PLATFORM, LOVABLE_SANDBOX: undefined }, { ...PLATFORM, LOVABLE_DEV_SERVER: "false" }, { ...PLATFORM, LOVABLE_PREVIEW_HOST: "localhost" }, { ...PLATFORM, LOVABLE_PREVIEW_HOST: "https://x/y" }]) expect(platformPreviewHost(env)).toBeNull();
    });
    it("approved opens every address, and that value is never what the supervised test uses", () => {
      expect(ask({ setting: "approved", requestUrl: "https://emerald-crew-compass.lovable.app/x", origin: null, platformPreviewHost: null })).toBe("open");
    });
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
  it("is published as exactly the wording Dan reviewed, and publication alone is not acceptance", async () => {
    expect(XERO_POLICY.status).toBe("published");
    expect(XERO_POLICY.version).toBe("2026-12-27-3");
    expect(XERO_POLICY.version).toMatch(/^[0-9]{4}-[0-9]{2}-[0-9]{2}(-[0-9]{1,2})?$/);
    const sha = await xeroPolicySha256();
    // The fingerprint Dan approved on 28/12/2026 and the one recorded in the database. Any edit to the wording fails here.
    expect(sha).toBe("859d69fe879e174acd163f07efdf70b1c1d865cffa7727c0e26c3088ef1e044e");
    const listed = { policyVersion: XERO_POLICY.version, contentSha256: sha };
    expect(xeroAssentProblem(XERO_POLICY, sha, { ...listed, assented: false })).toBe("XERO_ASSENT_REQUIRED");
    expect(xeroAssentProblem(XERO_POLICY, sha, { policyVersion: null, contentSha256: null, assented: false })).toBe("XERO_POLICY_UNPUBLISHED");
    expect(xeroAssentProblem(XERO_POLICY, sha, { ...listed, contentSha256: "0".repeat(64), assented: true })).toBe("XERO_POLICY_UNPUBLISHED");
    expect(xeroAssentProblem({ ...XERO_POLICY, status: "awaiting-approval" }, sha, { ...listed, assented: true })).toBe("XERO_POLICY_DRAFT");
    // Publishing and accepting never release the connection: that is a separate server setting.
    expect(xeroReleased(undefined, true)).toBe(false);
    expect(src("src/lib/xero.functions.ts")).toContain('if (XERO_POLICY.status !== "published") throw new XeroError("XERO_POLICY_DRAFT");');
  });
  it("has no placeholder left, and wording with one could never be accepted even if marked published", async () => {
    expect(xeroPolicyOpenItems()).toEqual([]);
    const open: XeroPolicy = { ...XERO_POLICY, status: "published", sections: [{ heading: "1", paragraphs: ["Kept for [period to be confirmed]."] }] };
    const sha = await xeroPolicySha256(open);
    expect(xeroPolicyOpenItems(open)).toHaveLength(1);
    expect(xeroAssentProblem(open, sha, { policyVersion: open.version, contentSha256: sha, assented: true })).toBe("XERO_POLICY_DRAFT");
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
  it("names the company, the responsible person, the data, the purpose, the stated basis, rights, the regulator and the AI exclusion", () => {
    const text = xeroPolicyText();
    for (const phrase of ["EMERALD ROCK CONSULTANCY LIMITED", "16985953", "WA3 2AP", "Owner, Daniel Thorpe", "accounting.invoices.read", "accounting.payments.read", "contact name", "13-week cash forecast", "internal reconciliation",
      "assessed and documented legitimate interests", "object to this processing at any time", "Information Commissioner's Office", "0303 123 1113", "within one month", "does not give data read from Xero", "has no feature that uses it to train",
      "within 24 hours of discovery", "400 days", "dan@emeraldrockgroup.com", "Megan Thorpe", "not verified training or guaranteed availability", "No private deputy email is published"]) expect([phrase, text.includes(phrase)]).toEqual([phrase, true]);
  });
  it("certifies nothing: no claim of compliance, legal review, verified hosting or a fixed retention period", () => {
    const text = xeroPolicyText();
    expect(text).not.toMatch(/is compliant|complies with|guarantees? compliance|fully compliant|GDPR compliant|approved by (a )?(solicitor|lawyer|the ICO)|has been legally reviewed|securely stored|bank[- ]grade|ISO ?27001|SOC ?2/i);
    for (const phrase of ["it is not legal advice and it does not record an independent legal review", "has not been separately confirmed by ERC", "ERC has not verified that", "Not known to ERC when this version was prepared", "no reply had been received",
      "No fixed retention period in days or months has been set", "It is not an assurance about what the hosting provider or the build tooling can reach or do", "has not been formally adopted", "the stored copy is not encrypted by the app"]) expect([phrase, text.includes(phrase)]).toEqual([phrase, true]);
    expect(text).not.toContain("not shared with any other third party");
    expect(text).not.toContain("Paid invoices and payments are read for the last 400 days only");
  });
  it("claims only what the app and its database enforce, and says where that stops", () => {
    const text = xeroPolicyText();
    // Statements the earlier version made more firmly than the app can show.
    for (const gone of ["cannot be opened", "is never given to River", "is never used to train", "It is used for no other purpose", "Nobody can accept on your behalf", "will always be made this way",
      "can be removed in full by disconnecting", "The UK treats European Economic Area", "does not sell the information", "refuses visitors who are not signed in",
      "let active Owner/Admins of this business with Commercial switched on read the stored copy", "could read those records, choose or remove balances"]) expect([gone, text.includes(gone)]).toEqual([gone, false]);
    for (const phrase of ["These are rules in the app and its database. They are not a statement about the hosting provider or the tooling used to build the app",
      "Anyone who holds both the stored value and the key could open it", "What the hosting platform records about requests on its own account is not known to ERC",
      "in the one request checked", "ERC has not taken advice on how that applies here", "The app cannot tell by itself that a fact has changed", "the app enforces reacceptance of new wording but cannot enforce that undertaking",
      "subject to what section 7 says about backups and provider logs", "As ERC read them on 27/12/2026", "Check Xero's current terms at the time"]) expect([phrase, text.includes(phrase)]).toEqual([phrase, true]);
  });
  it("says who can see and manage Xero exactly as the database and server enforce it", () => {
    const text = xeroPolicyText();
    const reads = src("drizzle/migrations/0126_xero_named_owner_reads.sql"), manage = src("drizzle/migrations/0127_xero_owner_only_management.sql"), fns = src("src/lib/xero.functions.ts");
    expect(text).toContain("only the verified owner of the business can sign in to Xero, confirm the organisation, refresh, disconnect, choose or remove balances for the cash forecast, or read the stored copy, the connection details, the chosen balances, the audit trail, the counters and the record of acceptance");
    for (const table of ["xero_connections", "xero_sync_runs", "xero_invoice_snapshots", "xero_payment_snapshots", "xero_cash_selections"]) expect([table, new RegExp(`on public\\.${table}\\s+as restrictive for select`).test(reads)]).toEqual([table, true]);
    for (const table of ["xero_assents", "xero_audit_events", "xero_limits", "xero_request_usage"]) expect([table, new RegExp(`on public\\.${table}\\s+as restrictive for select`).test(manage)]).toEqual([table, true]);
    for (const fn of ["select_xero_invoices_for_cash", "set_xero_cash_expected_date", "remove_xero_cash_selection"]) expect([fn, manage.includes(`('${fn}',`)]).toEqual([fn, true]);
    expect(text).toContain("the database refuses to record an acceptance for anyone other than the verified owner"); expect(reads).toContain("create trigger xero_assents_owner_guard before insert on public.xero_assents");
    expect(text).toContain("says that the Xero part was withheld"); expect(manage).toContain("''restricted'', not public.xero_named_reader(_tenant)");
    expect(text).toContain("an invoice cannot be recorded by hand under a number that is already being followed from Xero"); expect(manage).not.toMatch(/\('guard_issued_vs_xero'/);
    expect(text).toContain("Only the verified owner can disconnect. For that person it works when the connection is switched off, when the server settings are missing and without any acceptance.");
    const drop = fns.slice(fns.indexOf("export const disconnectXero"), fns.indexOf("export const refreshXero"));
    expect(drop).toContain("await guard(context.supabase, data.tenantId);"); expect(drop).not.toMatch(/requireRelease|requireNamed|requireAssent/);
    expect(text).toContain("No way of authorising a second person has been built");
  });
  it("describes what the code really stores, keeps and removes", () => {
    const text = xeroPolicyText();
    const sql59 = src("drizzle/migrations/0059_xero_read_only_connection.sql"), sql118 = src("drizzle/migrations/0118_xero_compliance_controls.sql"), server = src("src/lib/xero.server.ts");
    // Stored invoice and payment fields named in the notice are the columns of the copy, and no others.
    for (const col of ["xero_invoice_id", "invoice_number", "contact_name", "status", "issue_date", "due_date", "total", "amount_paid", "amount_credited", "amount_due", "xero_payment_id", "payment_date", "amount", "reference"]) expect([col, sql59.includes(col)]).toEqual([col, true]);
    expect(/address|email|phone|line_item|bank_/i.test(sql59.slice(sql59.indexOf("create table public.xero_invoice_snapshots"), sql59.indexOf("create or replace function public.xero_activate_run")))).toBe(false);
    expect(text).toContain("at most 50 requests"); expect(server).toContain("export const XERO_REFRESH_MAX_REQUESTS = 50;");
    expect(text).toContain("waits five minutes"); expect(sql118).toContain("when 'ok' then interval '5 minutes'");
    expect(text).toContain("older than 72 hours"); expect(sql118).toContain("interval '72 hours'");
    expect(text).toContain("deletes the earlier one in the same step"); expect(sql59).toContain("delete from public.xero_sync_runs x where x.tenant_id = _tenant and x.id <> _run;");
    expect(text).toContain("more than 7 days old"); expect(text).toContain("after 24 hours"); expect(XERO_STALE_HOURS).toBe(24);
    expect(text).toContain("cannot be deleted from Emerald Rock OS through the app"); expect(src("drizzle/migrations/0119_platform_business_deletion.sql")).toContain("BUSINESS_HAS_XERO");
    for (const gone of ["delete from public.xero_sync_runs r where r.tenant_id = _tenant;", "delete from public.xero_cash_selections s where s.tenant_id = _tenant;", "delete from public.xero_connections x where x.tenant_id = _tenant;", "delete from public.xero_oauth_states s where s.tenant_id = _tenant;"]) expect([gone, sql118.includes(gone)]).toEqual([gone, true]);
    expect(/delete from public\.(xero_audit_events|xero_assents)/.test(sql118)).toBe(false);
    expect(text).toContain("revoked at Xero only when Xero shows that no other organisation is linked"); expect(server).toContain("if (remaining === 0 && shared");
  });
  it("is distinct from the restricted trial's notice in title, version form and fingerprint, and says neither counts for the other", async () => {
    const trial = await import("@/lib/xero-pilot.policy.server");
    expect(XERO_POLICY.title).not.toBe(trial.XERO_PILOT_POLICY.title);
    expect(trial.XERO_PILOT_VERSION.test(XERO_POLICY.version)).toBe(false);
    expect(/^[0-9]{4}-[0-9]{2}-[0-9]{2}(-[0-9]{1,2})?$/.test(trial.XERO_PILOT_POLICY.version)).toBe(false);
    expect(await xeroPolicySha256()).not.toBe(await trial.xeroPilotPolicySha256());
    expect(xeroPolicyText()).toContain("Accepting this text is not acceptance of the trial's, and accepting the trial's is not acceptance of this text.");
    expect(xeroPolicyText()).not.toContain("[scope:");
  });
  it("matches the review copy in docs word for word, which is marked as published and carries the fingerprint", async () => {
    const doc = src("docs/xero/drafts/full-integration-notice-and-terms.md");
    expect(doc).toContain("PUBLISHED ON DAN'S INSTRUCTION");
    expect(doc).not.toContain("AWAITING DAN'S APPROVAL");
    expect(doc).toContain(await xeroPolicySha256());
    const reviewBody = doc.slice(doc.indexOf("## 1."), doc.length).trimEnd();
    expect(reviewBody).toBe(XERO_POLICY.sections.map((s) => `## ${s.heading}\n\n${s.paragraphs.join("\n\n")}`).join("\n\n"));
    expect(src("docs/xero/drafts/superseded/privacy-notice-and-terms-2026-12-27.md")).toContain("SUPERSEDED");
    expect(src("docs/xero/drafts/incident-procedure.md")).toContain("DRAFT FOR DAN'S REVIEW");
  });
  it("records only the confirmed contact and deputy nomination", () => {
    for (const text of [xeroPolicyText(), src("docs/xero/drafts/full-integration-notice-and-terms.md"), src("docs/xero/drafts/incident-procedure.md")]) {
      expect(text).toContain("dan@emeraldrockgroup.com");
      expect(text).toContain("Megan Thorpe");
      expect(text).toContain("not verified training or guaranteed availability");
      expect([...text.matchAll(/[\w.+-]+@emeraldrockgroup\.com/g)].every((m) => m[0] === "dan@emeraldrockgroup.com")).toBe(true);
    }
  });
  it("records separate Xero and ICO clocks and leaves enquiries and the incident procedure as they are", () => {
    const text = xeroPolicyText();
    for (const phrase of ["api@support.xero.com", "api@xero.com", "within 24 hours of discovery", "within 72 hours of awareness", "unlikely to risk people's rights and freedoms", "without undue delay", "must be documented"]) expect(text).toContain(phrase);
    const incident = src("docs/xero/drafts/incident-procedure.md");
    for (const phrase of ["earliest suspicion/discovery", "not automatically identical", "unless the breach is unlikely", "without delaying urgent containment", "before local purge", "Local deletion", "phased updates", "no-report rationale", "not a complete incident record", "reintroduce purged data", "Replacing the token encryption key", "must not delay or suppress statutory notifications"]) expect(incident.toLowerCase()).toContain(phrase.toLowerCase());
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
