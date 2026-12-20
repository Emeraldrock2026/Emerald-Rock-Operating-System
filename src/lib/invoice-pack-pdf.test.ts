import { describe, expect, it } from "vitest";
import { buildInvoicePack, type PackInput } from "./invoice-pack-pdf";

const PNG = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0)).buffer;
const input = (over: Partial<PackInput> = {}): PackInput => ({
  business: "Emerald Rock Consultancy", colour: "#0F6B4F", logo: null, reference: "DRAFT-0002", status: "reviewed", projectReference: "ERC-26-0556-BUI-TND", projectName: "York Central",
  clientName: "Acme Developments", poReference: "PO-9", periodFrom: "2026-11-30", periodTo: "2026-12-01", invoiceDate: "2026-12-10", dueDate: "2026-12-24", vatRate: 20,
  lines: [{ date: "2026-11-30", person: "P4 Employee", hours: 4, rate: 90, value: 360, narrative: "Survey of the programme" }, { date: "2026-12-01", person: "P4 Employee", hours: 3, rate: 90, value: 270, narrative: "Report" }],
  expenses: [{ date: "2026-11-30", category: "travel", details: "Site visit mileage", person: "P4 Employee", amount: 55 }, { date: "2026-12-01", category: "travel", details: "Rail ticket", person: "P4 Employee", amount: 110 }],
  receipts: [], ...over,
});

describe("invoice pack PDF", () => {
  it("itemises time and expenses with the reference, PO, VAT and totals", async () => {
    const pack = await buildInvoicePack(input());
    const all = pack.text.join("\n");
    expect(new TextDecoder().decode(pack.bytes.slice(0, 5))).toBe("%PDF-");
    expect(pack.pages).toBe(1);
    for (const want of ["DRAFT-0002 · ERC-26-0556-BUI-TND", "PO-9", "Acme Developments", "Survey of the programme", "Rail ticket (P4 Employee)", "Time", "Expenses", "Net amount", "Total including VAT", "£630.00", "£165.00", "£795.00", "VAT at 20%", "£159.00", "£954.00", "Not a tax invoice."]) expect(all).toContain(want);
  });
  it("lists agreed fee charges and includes them in the totals: 600 fees, 120 VAT, 720 total", async () => {
    const all = (await buildInvoicePack(input({ lines: [], expenses: [], charges: [{ label: "Stage 1 on appointment", amount: 600 }] }))).text.join("\n");
    for (const want of ["Agreed fees", "Stage 1 on appointment", "Agreed fees total", "£600.00", "£120.00", "£720.00"]) expect(all).toContain(want);
    expect(all).not.toContain("Approved time");
  });
  it("adds charges to time and says which agreed day rate the time is at", async () => {
    const all = (await buildInvoicePack(input({ expenses: [], lines: [{ date: "2026-11-30", person: "P4 Employee", hours: 4, rate: 75, value: 300, narrative: "Half day", rate_basis: "agreed_day", day_rate: 600, hours_per_day: 8 }], charges: [{ label: "Extra survey", amount: 400 }] }))).text.join("\n");
    for (const want of ["agreed day rate of £600.00 for a day of 8 hours", "£300.00", "£400.00", "£700.00", "£140.00", "£840.00"]) expect(all).toContain(want);
  });
  it("shows no VAT or total when none was chosen", async () => {
    const all = (await buildInvoicePack(input({ vatRate: null }))).text.join("\n");
    expect(all).toContain("Not stated");
    expect(all).not.toContain("£954.00");
  });
  it("adds each ticked receipt on its own page and reports any it can't read", async () => {
    const pack = await buildInvoicePack(input({ receipts: [{ label: "Rail ticket", bytes: PNG, mime: "image/png" }, { label: "Broken", bytes: new Uint8Array([1, 2, 3]).buffer, mime: "image/jpeg" }] }));
    expect(pack.skipped).toEqual(["Broken"]);
    expect(pack.pages).toBe(3);
  });
  it("keeps going over many lines without losing any", async () => {
    const lines = Array.from({ length: 120 }, (_, i) => ({ date: "2026-12-01", person: "P", hours: 1, rate: 90, value: 90, narrative: `Line ${i + 1} of the work` }));
    const pack = await buildInvoicePack(input({ lines, expenses: [] }));
    expect(pack.pages).toBeGreaterThan(2);
    expect(pack.text.filter((t) => /^Line \d+ of the work$/.test(t))).toHaveLength(120);
    expect(pack.text.join("\n")).toContain("£10,800.00");
  });
  it("handles an expense-only draft and a stated 0% rate", async () => {
    const all = (await buildInvoicePack(input({ lines: [], vatRate: 0 }))).text.join("\n");
    for (const want of ["Recharged expenses", "£165.00", "VAT at 0%", "£0.00"]) expect(all).toContain(want);
    expect(all).not.toContain("Approved time");
    expect(all).not.toContain("Not stated");
  });
  it("carries nothing but the client-safe fields it is given", async () => {
    const keys = Object.keys(input()).sort();
    expect(keys).not.toContain("note");
    expect(Object.keys(input().lines[0]!).sort()).toEqual(["date", "hours", "narrative", "person", "rate", "value"]);
    expect(Object.keys(input().expenses[0]!).sort()).toEqual(["amount", "category", "date", "details", "person"]);
  });
});
