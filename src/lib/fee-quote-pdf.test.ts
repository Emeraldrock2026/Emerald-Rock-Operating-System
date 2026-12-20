import { describe, expect, it } from "vitest";
import { buildQuotePdf, quoteFileName, type QuoteInput } from "./fee-quote-pdf";

const q: QuoteInput = { business: "Emerald Rock", reference: "VAR-0001", title: "Extra survey", details: "Second survey of the north yard.", requestedBy: "J Client", requestedOn: "2026-12-01",
  projectReference: "ERC-26-0001", projectName: "Yard", clientName: "Acme", price: 400, hours: 5, includeHours: false, programmeImpact: "One week", programmeDays: 5, validUntil: "2026-12-31", status: "draft", preparedOn: "2026-12-20" };

describe("variation quotation PDF", () => {
  it("prints the request, the price excluding VAT and the programme effect, and no internal hours by default", async () => {
    const pdf = await buildQuotePdf(q, { colour: "#2f8c6c", logo: null });
    const t = pdf.text.join("\n");
    expect(new TextDecoder().decode(pdf.bytes.slice(0, 5))).toBe("%PDF-");
    for (const s of ["VAR-0001", "Extra survey", "£400.00", "Price, excluding VAT", "One week", "31/12/2026", "not an instruction to proceed"]) expect(t).toContain(s);
    expect(t).not.toContain("5 hours");
    expect(t).not.toMatch(/budget|charge-out|hourly|cost|invoiced/i);
  });
  it("shows hours only when included, and a reduction as a reduction", async () => {
    expect((await buildQuotePdf({ ...q, includeHours: true }, { colour: "#2f8c6c", logo: null })).text.join("\n")).toContain("5 hours");
    expect((await buildQuotePdf({ ...q, price: -500 }, { colour: "#2f8c6c", logo: null })).text.join("\n")).toContain("Reduction in fee");
  });
  it("is refused without a price", async () => {
    await expect(buildQuotePdf({ ...q, price: null }, { colour: "#2f8c6c", logo: null })).rejects.toThrow("Add the price");
    expect(quoteFileName("VAR-0001")).toBe("VAR-0001-quotation.pdf");
  });
});
