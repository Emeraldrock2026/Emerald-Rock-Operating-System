import { describe, expect, it } from "vitest";
import { checkOnboarding, emailDraft, emptyOnboarding, formSections, onboardingLink, onboardingStatus, profileDifferences, type OnboardingDraft } from "./onboarding";

const filled = (): OnboardingDraft => {
  const f = emptyOnboarding({ name: "Pat Lee", company: "Northgate Build Ltd", email: "pat@northgate.test" });
  return { ...f, project: { ...f.project, name: "Station tender" }, commercial: { ...f.commercial, po_required: "pending" },
    declaration: { name: "Pat Lee", role: "Director", date: "2026-12-20", accurate: true, authorised: true, privacy: true } };
};
const errorsOf = (kind: "prospect" | "commission" | "update", f: unknown) => { const r = checkOnboarding(kind, f); return r.ok ? {} : r.errors; };

describe("Client onboarding form", () => {
  it("starts with only what the inviter typed and 14-day terms", () => {
    const f = emptyOnboarding({ name: "Pat Lee", company: "Northgate", email: "pat@northgate.test" });
    expect(f.entity.invoiced_name).toBe("Northgate");
    expect(f.contacts).toEqual([{ roles: ["primary"], name: "Pat Lee", role: "", email: "pat@northgate.test", phone: "" }]);
    expect(f.commercial.payment_terms_days).toBe(14);
    expect(f.declaration.accurate || f.declaration.authorised || f.declaration.privacy).toBe(false);
  });
  it("accepts a complete form and allows a purchase order that is still pending", () => {
    expect(checkOnboarding("prospect", filled()).ok).toBe(true);
  });
  it("needs all three confirmations, a name and a role on the declaration", () => {
    const f = filled();
    const e = errorsOf("prospect", { ...f, declaration: { ...f.declaration, role: "", privacy: false } });
    expect(Object.keys(e).sort()).toEqual(["declaration.privacy", "declaration.role"]);
  });
  it("needs a primary contact, complete emails and a project name for new work", () => {
    const f = filled();
    expect(errorsOf("prospect", { ...f, contacts: [{ ...f.contacts[0]!, roles: ["commercial"] }] })).toHaveProperty("contacts");
    expect(errorsOf("prospect", { ...f, contacts: [{ ...f.contacts[0]!, email: "pat@" }] })).toHaveProperty("contacts.0.email");
    expect(errorsOf("commission", { ...f, project: { ...f.project, name: " " } })).toHaveProperty(["project.name"]);
    expect(errorsOf("commission", { ...f, commercial: { ...f.commercial, po_required: "" } })).toHaveProperty(["commercial.po_required"]);
  });
  it("shows everything that is missing at once", () => {
    const e = errorsOf("prospect", emptyOnboarding({ name: "Pat Lee", company: "Northgate", email: "pat@northgate.test" }));
    expect(Object.keys(e).sort()).toEqual(["commercial.po_required", "declaration.accurate", "declaration.authorised", "declaration.privacy", "declaration.role", "project.name"]);
  });
  it("lets a details update leave the project and purchase order empty", () => {
    const f = filled();
    expect(checkOnboarding("update", { ...f, project: { ...f.project, name: "" }, commercial: { ...f.commercial, po_required: "" } }).ok).toBe(true);
  });
  it("needs the number when a purchase order already exists, a trading address when different, and sensible dates and invoice emails", () => {
    const f = filled();
    expect(errorsOf("prospect", { ...f, commercial: { ...f.commercial, po_required: "yes" } })).toHaveProperty(["commercial.po_number"]);
    expect(errorsOf("prospect", { ...f, entity: { ...f.entity, trading_same: false } })).toHaveProperty(["entity.trading_address"]);
    expect(errorsOf("prospect", { ...f, project: { ...f.project, start_date: "2027-03-01", finish_date: "2027-02-01" } })).toHaveProperty(["project.finish_date"]);
    expect(checkOnboarding("prospect", { ...f, project: { ...f.project, start_date: "2027-03-01", finish_date: "2027-02-01", finish_tbc: true } }).ok).toBe(true);
    expect(errorsOf("prospect", { ...f, commercial: { ...f.commercial, invoice_emails: "ap@northgate.test; nope" } })).toHaveProperty(["commercial.invoice_emails"]);
  });
  it("refuses anything that is not part of the form", () => {
    expect(checkOnboarding("prospect", { ...filled(), internal_note: "x" }).ok).toBe(false);
    const f = filled();
    expect(checkOnboarding("prospect", { ...f, entity: { ...f.entity, verified_at: "now" } }).ok).toBe(false);
    expect(checkOnboarding("prospect", { ...f, project: { ...f.project, sector: "XXX" } }).ok).toBe(false);
  });
  it("shows the same answers for review and PDF, leaving out empty ones", () => {
    const r = checkOnboarding("prospect", filled());
    if (!r.ok) throw new Error("expected a valid form");
    const s = formSections("prospect", r.value);
    expect(s.map((x) => x.title)).toEqual(["Company to be invoiced", "Contacts", "Project", "Purchase order, invoicing and terms", "Declaration"]);
    expect(s[0]!.rows).toEqual([["Registered name of the company to be invoiced", "Northgate Build Ltd"], ["Trading address", "Same as the registered address"]]);
    expect(s[3]!.rows).toContainEqual(["Proposed payment terms", "14 days"]);
    expect(s[4]!.rows).toContainEqual(["Date", "20/12/2026"]);
    expect(s.flatMap((x) => x.rows).every(([, v]) => v !== "")).toBe(true);
  });
  it("lists only details that differ from the saved client", () => {
    const e = { ...filled().entity, company_number: "87654321", website: "https://northgate.test" };
    expect(profileDifferences(e, { legal_name: "Northgate Build Ltd", registration_number: "87654321", website: "https://old.test" })).toEqual([
      { key: "website", label: "Website", submitted: "https://northgate.test", current: "https://old.test" }]);
  });
  it("treats a link past its date as expired only while it is with the client", () => {
    const now = new Date("2026-12-20T12:00:00Z");
    expect(onboardingStatus("invited", "2026-12-19T12:00:00Z", now)).toBe("expired");
    expect(onboardingStatus("corrections", "2026-12-21T12:00:00Z", now)).toBe("corrections");
    expect(onboardingStatus("submitted", "2026-12-19T12:00:00Z", now)).toBe("submitted");
    expect(onboardingStatus("approved", null, now)).toBe("approved");
  });
  it("builds the link and an email draft that is addressed but never sent by the app", () => {
    const link = onboardingLink("https://app.test/", "a".repeat(64));
    expect(link).toBe(`https://app.test/onboarding/${"a".repeat(64)}`);
    const m = emailDraft({ to: "pat@northgate.test", name: "Pat Lee", business: "Emerald Rock", link, expiresOn: "03/01/2027" });
    expect(m.startsWith("mailto:pat%40northgate.test?subject=")).toBe(true);
    expect(decodeURIComponent(m)).toContain("Dear Pat,");
    expect(decodeURIComponent(m)).toContain(link);
  });
});
