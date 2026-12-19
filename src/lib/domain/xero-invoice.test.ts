import { describe, expect, it } from "vitest";
import { buildXeroInvoice, hasWriteScope, readXeroInvoices, xeroReference, type XeroDraftSource } from "./xero-invoice";

const M = { contactId: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb", timeAccount: "200", expenseAccount: "429", taxType: "OUTPUT2", trackingCategory: "Project", trackingOption: "ERC-26-0556" };
const d = (over: Partial<XeroDraftSource> = {}): XeroDraftSource => ({
  reference: "DRAFT-0002", project_reference: "ERC-26-0556-BUI-TND", project_name: "York Central", po_reference: " PO-9 ", invoice_date: "2026-12-10", due_date: "2026-12-24", period_from: "2026-11-30", period_to: "2026-12-01",
  lines: [{ employee_name: "P4 Employee", hours: 4, rate: 90, value: 360 }, { employee_name: "P4 Employee", hours: 3, rate: 90, value: 270 }],
  expenses: [{ expense_date: "2026-11-30", category: "travel", details: "Site visit mileage", amount: 55 }, { expense_date: "2026-12-01", category: "travel", details: "Rail ticket", amount: 110 }], ...over,
});

describe("Xero draft invoice", () => {
  it("is always a tax-exclusive GBP draft sales invoice against the typed contact and codes", () => {
    const { payload, total } = buildXeroInvoice(d(), M);
    expect(payload).toMatchObject({ Type: "ACCREC", Status: "DRAFT", LineAmountTypes: "Exclusive", CurrencyCode: "GBP", Contact: { ContactID: M.contactId }, Date: "2026-12-10", DueDate: "2026-12-24", Reference: "DRAFT-0002 PO-9" });
    expect(payload.LineItems).toHaveLength(3);
    expect(payload.LineItems[0]).toMatchObject({ Quantity: 7, UnitAmount: 90, AccountCode: "200", TaxType: "OUTPUT2", Tracking: [{ Name: "Project", Option: "ERC-26-0556" }] });
    expect(payload.LineItems[1]).toMatchObject({ Quantity: 1, UnitAmount: 55, AccountCode: "429" });
    expect(total).toBe(795);
    expect(JSON.stringify(payload)).not.toMatch(/AUTHORISED|SUBMITTED|SentToContact|Email/);
  });
  it("adds up to the draft exactly even when hours × rate would round differently", () => {
    const { payload, total } = buildXeroInvoice(d({ lines: [{ employee_name: "A", hours: 0.33, rate: 92.5, value: 30.53 }, { employee_name: "A", hours: 0.33, rate: 92.5, value: 30.53 }], expenses: [] }), { ...M, trackingCategory: "" });
    expect(total).toBe(61.06);
    expect(payload.LineItems[0]).toMatchObject({ Quantity: 1, UnitAmount: 61.06 });
    expect(payload.LineItems[0]).not.toHaveProperty("Tracking");
    const sum = payload.LineItems.reduce((s, l) => s + Math.round(l.Quantity * l.UnitAmount * 100), 0) / 100;
    expect(sum).toBe(total);
  });
  it("recognises only its own draft in Xero's reply", () => {
    const ref = xeroReference(d());
    const ok = { Type: "ACCREC", Status: "DRAFT", Reference: ref, InvoiceID: "cccccccc-cccc-cccc-cccc-cccccccccccc", InvoiceNumber: "INV-0042", SubTotal: 795 };
    expect(readXeroInvoices({ Invoices: [ok, { ...ok, Status: "AUTHORISED" }, { ...ok, Reference: "DRAFT-0003" }, { ...ok, Type: "ACCPAY" }, { ...ok, InvoiceID: 5 }] }, ref))
      .toEqual([{ invoiceId: ok.InvoiceID, invoiceNumber: "INV-0042", subTotal: 795 }]);
    expect(readXeroInvoices("nonsense", ref)).toEqual([]);
  });
  it("tells read-only permission from write permission", () => {
    expect(hasWriteScope("offline_access accounting.invoices.read accounting.payments.read")).toBe(false);
    expect(hasWriteScope("offline_access accounting.invoices.read accounting.invoices")).toBe(true);
  });
});
