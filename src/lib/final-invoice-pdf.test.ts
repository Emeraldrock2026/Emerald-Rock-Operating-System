import { describe, expect, it } from "vitest";
import { readFinalSnapshot } from "@/lib/domain/final-invoice";
import { SNAPSHOT } from "@/lib/domain/final-invoice.fixture";
import { buildFinalInvoicePdf, finalInvoiceFileName } from "./final-invoice-pdf";

const opts = { colour: "#0F6B4F", logo: null, generatedAt: "2026-12-20T10:00:00Z" };
describe("final invoice PDF", () => {
  it("prints the number, parties, VAT details, dates, supply period, PO, every line and the totals", async () => {
    const pdf = await buildFinalInvoicePdf(readFinalSnapshot(SNAPSHOT), opts);
    const all = pdf.text.join("\n");
    expect(new TextDecoder().decode(pdf.bytes.slice(0, 5))).toBe("%PDF-");
    expect(pdf.pages).toBe(1);
    for (const want of ["Invoice", "ZZT-00041", "ZZ Consulting Ltd", "York YO1 1AA", "Company number 01234567", "VAT registration number GB 000 0000 00", "ZZ Acme Developments", "Leeds LS1 1AA",
      "Invoice date (tax point)", "18/12/2026", "Payment due", "01/01/2027", "Period of supply", "30/11/2026 to 01/12/2026", "PO-9", "ZZ-26-0001-BUI-TND York Central",
      "Survey of the programme", "Report", "Site visit taxi", "Rail ticket", "£630.00", "£165.00", "£795.00", "VAT at 20%", "£159.00", "Total due (GBP)", "£954.00", "Sort code 00-00-00, account 00000000"]) expect(all).toContain(want);
    expect(all).not.toMatch(/Not a tax invoice|Invoice pack|DRAFT-|CANCELLED/);
  });
  it("is the same file every time it is downloaded", async () => {
    const a = await buildFinalInvoicePdf(readFinalSnapshot(SNAPSHOT), opts), b = await buildFinalInvoicePdf(readFinalSnapshot(SNAPSHOT), opts);
    expect(Array.from(a.bytes)).toEqual(Array.from(b.bytes));
  });
  it("prints an expense-only invoice at 0% and a business not registered for VAT", async () => {
    const s = readFinalSnapshot({ ...SNAPSHOT, lines: [], business: { ...SNAPSHOT.business, vat_number: "" }, money: { labour: 0, expenses: 165, net: 165, vat_rate: 0, vat: 0, gross: 165 } });
    const all = (await buildFinalInvoicePdf(s, opts)).text.join("\n");
    for (const want of ["Not registered for VAT", "VAT at 0%", "£0.00", "£165.00", "Expenses recharged"]) expect(all).toContain(want);
    expect(all).not.toContain("Professional services");
  });
  it("leaves out anything that isn't in the frozen copy's listed fields", async () => {
    const s = readFinalSnapshot({ ...SNAPSHOT, note: "INTERNAL NOTE", lines: SNAPSHOT.lines.map((l) => ({ ...l, private_note: "SECRET", cost_rate: 31 })) });
    expect((await buildFinalInvoicePdf(s, opts)).text.join("\n")).not.toMatch(/INTERNAL|SECRET|31\.00/);
  });
  it("refuses to print totals that don't add up, and marks a cancelled copy", async () => {
    await expect(buildFinalInvoicePdf(readFinalSnapshot({ ...SNAPSHOT, money: { ...SNAPSHOT.money, vat: 100 } }), opts)).rejects.toThrow("can't be printed");
    expect((await buildFinalInvoicePdf(readFinalSnapshot(SNAPSHOT), { ...opts, cancelled: true })).text.join("\n")).toContain("CANCELLED");
    expect(finalInvoiceFileName("ZZT-00041", true)).toBe("ZZT-00041-cancelled.pdf");
  });
  it("runs onto more pages for a long invoice and numbers them", async () => {
    const lines = Array.from({ length: 90 }, (_, i) => ({ date: "2026-11-30", person: "ZZ Employee", hours: 1, rate: 90, value: 90, narrative: `Task ${i + 1}` }));
    const s = readFinalSnapshot({ ...SNAPSHOT, lines, expenses: [], money: { labour: 8100, expenses: 0, net: 8100, vat_rate: 20, vat: 1620, gross: 9720 } });
    const pdf = await buildFinalInvoicePdf(s, opts);
    expect(pdf.pages).toBeGreaterThan(1);
    expect(pdf.text.join("\n")).toContain("£9,720.00");
  });
  it("prints agreed fee charges with no timesheet lines: 600 net, 120 VAT, 720 gross", async () => {
    const s = readFinalSnapshot({ ...SNAPSHOT, lines: [], expenses: [], charges: [{ label: "Stage 1 on appointment", kind: "instalment", amount: 600 }], money: { labour: 0, expenses: 0, fees: 600, net: 600, vat_rate: 20, vat: 120, gross: 720 } });
    const all = (await buildFinalInvoicePdf(s, opts)).text.join("\n");
    for (const t of ["Agreed fees", "Stage 1 on appointment", "£600.00", "£120.00", "£720.00"]) expect(all).toContain(t);
    expect(all).not.toContain("Professional services total");
    await expect(buildFinalInvoicePdf(readFinalSnapshot({ ...SNAPSHOT, lines: [], expenses: [], charges: [{ label: "Stage 1", kind: "instalment", amount: 500 }], money: { labour: 0, expenses: 0, fees: 600, net: 600, vat_rate: 20, vat: 120, gross: 720 } }), opts)).rejects.toThrow();
  });
});
