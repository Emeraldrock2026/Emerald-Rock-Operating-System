import { describe, expect, it } from "vitest";
import { checkNumbering, checkSettingsForm, createGaps, finalState, invoiceNumber, readFinalSnapshot, snapshotProblems, type InvoiceSettings } from "./final-invoice";
import { SNAPSHOT } from "./final-invoice.fixture";
import { draftMoney } from "./invoice-money";

const settings = (over: Partial<InvoiceSettings> = {}): InvoiceSettings => ({ legal_name: "ZZ Consulting Ltd", address: "1 High Street", company_number: "", vat_number: "GB 1", payment_details: "", terms: "", number_prefix: "ZZT", next_number: 41, numbering_confirmed_at: "2026-12-20T10:00:00Z", version: 2, ...over });
const ready = { reviewed: true, settings: settings(), money: draftMoney({ total_value: 630, expense_total: 165, vat_rate: 20 }), consistent: true, billTo: "ZZ Acme, 2 Low Street", issuedByHand: false };

describe("final invoices", () => {
  it("reads only the listed fields of the frozen copy", () => {
    const s = readFinalSnapshot({ ...SNAPSHOT, note: "INTERNAL", lines: [{ ...SNAPSHOT.lines[0], private_note: "SECRET", cost: 12 }, SNAPSHOT.lines[1]] });
    expect(JSON.stringify(s)).not.toMatch(/INTERNAL|SECRET|cost/);
    expect(s.money).toMatchObject({ labour: 630, expenses: 165, net: 795, vatRate: 20, vat: 159, gross: 954 });
    expect(snapshotProblems(s)).toEqual([]);
  });
  it("refuses a frozen copy whose totals don't add up or that has no VAT rate", () => {
    expect(snapshotProblems(readFinalSnapshot({ ...SNAPSHOT, money: { ...SNAPSHOT.money, gross: 955 } }))).toHaveLength(1);
    expect(snapshotProblems(readFinalSnapshot({ ...SNAPSHOT, expenses: [] }))).toHaveLength(1);
    expect(snapshotProblems(readFinalSnapshot({ ...SNAPSHOT, money: { ...SNAPSHOT.money, vat_rate: null } }))[0]).toContain("No VAT rate");
    expect(snapshotProblems(readFinalSnapshot({ ...SNAPSHOT, lines: [], money: { labour: 0, expenses: 165, net: 165, vat_rate: 0, vat: 0, gross: 165 } }))).toEqual([]);
  });
  it("numbers invoices in their own sequence", () => {
    expect(invoiceNumber("INV", 7)).toBe("INV-00007");
    expect(checkNumbering("INV", "41")).toEqual({});
    expect(checkNumbering("inv 1", "0")).toEqual({ prefix: expect.any(String), next: expect.any(String) });
  });
  it("lists what stops an invoice being created", () => {
    expect(createGaps(ready)).toEqual([]);
    expect(createGaps({ ...ready, settings: null })).toEqual(["Enter the business invoice details.", "Confirm the invoice number prefix and next number."]);
    expect(createGaps({ ...ready, settings: settings({ numbering_confirmed_at: null }) })).toEqual(["Confirm the invoice number prefix and next number."]);
    expect(createGaps({ ...ready, money: draftMoney({ total_value: 630 }) })[0]).toContain("No rate is not the same as 0%");
    expect(createGaps({ ...ready, settings: settings({ vat_number: "" }) })).toEqual(["Add the business VAT number before charging VAT."]);
    expect(createGaps({ ...ready, settings: settings({ vat_number: "" }), money: draftMoney({ total_value: 630, vat_rate: 0 }) })).toEqual([]);
    expect(createGaps({ ...ready, billTo: " " })).toHaveLength(1);
    expect(createGaps({ ...ready, reviewed: false, consistent: false, issuedByHand: true })).toHaveLength(3);
  });
  it("needs a legal name and address", () => {
    expect(Object.keys(checkSettingsForm({ legalName: "", address: "", companyNumber: "", vatNumber: "", paymentDetails: "", terms: "" }))).toEqual(["legalName", "address"]);
  });
  it("tells created from issued and cancelled", () => {
    expect(finalState({ cancelled_at: null, issued_invoice_id: null, issued_cancelled: false })).toBe("created");
    expect(finalState({ cancelled_at: null, issued_invoice_id: "i", issued_cancelled: false })).toBe("issued");
    expect(finalState({ cancelled_at: null, issued_invoice_id: "i", issued_cancelled: true })).toBe("issue_cancelled");
    expect(finalState({ cancelled_at: "2026-12-20", issued_invoice_id: "i", issued_cancelled: true })).toBe("cancelled");
  });
});
