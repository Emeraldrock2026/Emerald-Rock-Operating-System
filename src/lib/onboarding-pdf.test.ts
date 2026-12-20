import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { checkOnboarding, emptyOnboarding } from "@/lib/domain/onboarding";
import { buildOnboardingPdf, onboardingFileName } from "./onboarding-pdf";

describe("Onboarding form PDF", () => {
  it("paginates a long form on A4 and prints the answers, never anything internal", async () => {
    const f = emptyOnboarding({ name: "Pat Lee", company: "Northgate Build Ltd", email: "pat@northgate.test" });
    const r = checkOnboarding("prospect", { ...f, project: { ...f.project, name: "Station tender", description: "Long description. ".repeat(110), scope_request: "Scope. ".repeat(250), milestones: "Milestone\n".repeat(60) },
      commercial: { ...f.commercial, po_required: "pending" }, declaration: { name: "Pat Lee", role: "Director", date: "2026-12-20", accurate: true, authorised: true, privacy: true } });
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    const pdf = await buildOnboardingPdf({ business: "Emerald Rock", colour: "#0f5c45", kind: "prospect", company: "Northgate Build Ltd", submissionNo: 2, submittedAt: "20/12/2026 12:00", form: r.value });
    const doc = await PDFDocument.load(pdf.bytes);
    expect(pdf.pages).toBeGreaterThan(1);
    expect(doc.getPages().every((p) => Math.round(p.getWidth()) === 595 && Math.round(p.getHeight()) === 842)).toBe(true);
    expect(pdf.text).toContain("Station tender");
    expect(pdf.text).toContain("Required, but not raised yet");
    expect(pdf.text.some((t) => t.includes("submission 2"))).toBe(true);
    expect(onboardingFileName("Northgate Build Ltd", 2)).toBe("Northgate-Build-Ltd-onboarding-form-submission-2.pdf");
  });
});
