import { describe, expect, it } from "vitest";
import { buildXeroSnapshot, cashChoice, cashChoiceBlocked, readAllXeroPages, reconcileXero, xeroDate, xeroFreshness } from "./xero-sync";

const inv = (o: Record<string, unknown>) => ({ Type: "ACCREC", Status: "AUTHORISED", CurrencyCode: "GBP", InvoiceID: "i1", InvoiceNumber: "INV-0001", Contact: { Name: "Acme" },
  DateString: "2026-11-09T00:00:00", DueDateString: "2026-12-09T00:00:00", Total: 1200, AmountPaid: 500, AmountCredited: 0, AmountDue: 700, ...o });

describe("Xero dates and pages", () => {
  it("reads both date forms and nothing else", () => {
    expect(xeroDate("/Date(1518685950940+0000)/")).toBe("2018-02-15");
    expect(xeroDate("2026-12-09T00:00:00")).toBe("2026-12-09");
    expect(xeroDate("soon")).toBeNull();
    expect(xeroDate(undefined)).toBeNull();
  });
  it("reads every page and refuses to return a partial list", async () => {
    const pages = [[1, 2], [3, 4], [5]];
    const asked: number[] = [];
    expect(await readAllXeroPages(async (p) => { asked.push(p); return pages[p - 1] ?? []; }, 2, 5)).toEqual([1, 2, 3, 4, 5]);
    expect(asked).toEqual([1, 2, 3]);
    expect(await readAllXeroPages(async () => [], 2, 5)).toEqual([]);
    await expect(readAllXeroPages(async () => [1, 2], 2, 3)).rejects.toThrow("XERO_TOO_MANY");
    await expect(readAllXeroPages(async (p) => { if (p === 2) throw new Error("XERO_READ_FAILED"); return [1, 2]; }, 2, 5)).rejects.toThrow("XERO_READ_FAILED");
  });
});

describe("Xero snapshot", () => {
  it("keeps GBP authorised and paid sales invoices once each, with Xero's own figures", () => {
    const s = buildXeroSnapshot([
      inv({}), inv({ AmountDue: 650, AmountCredited: 50 }),
      inv({ InvoiceID: "i2", Status: "PAID", AmountPaid: 300, AmountDue: 0, Total: 300, InvoiceNumber: "INV-0002" }),
      inv({ InvoiceID: "i3", CurrencyCode: "USD" }), inv({ InvoiceID: "i3", CurrencyCode: "USD" }),
      inv({ InvoiceID: "i4", Type: "ACCPAY" }), inv({ InvoiceID: "i5", Status: "DRAFT" }), inv({ InvoiceID: "i6", Status: "VOIDED" }),
      inv({ InvoiceID: "i7", Total: "abc" }), inv({ InvoiceID: "" }), null, "x",
    ], []);
    expect(s.invoices.map((i) => i.xero_invoice_id)).toEqual(["i1", "i2"]);
    expect(s.invoices[0]).toMatchObject({ amount_due: 650, amount_credited: 50, amount_paid: 500, total: 1200, due_date: "2026-12-09", contact_name: "Acme" });
    expect(s.skippedOtherCurrency).toBe(1);
  });
  it("keeps only authorised customer payments on kept invoices, once each", () => {
    const pay = (o: Record<string, unknown>) => ({ PaymentID: "p1", Status: "AUTHORISED", PaymentType: "ACCRECPAYMENT", Invoice: { InvoiceID: "i1" }, Amount: 500, Date: "/Date(1765670400000+0000)/", Reference: "BACS", ...o });
    const s = buildXeroSnapshot([inv({})], [pay({}), pay({}), pay({ PaymentID: "p2", Status: "DELETED" }), pay({ PaymentID: "p3", PaymentType: "ACCPAYPAYMENT" }),
      pay({ PaymentID: "p4", Invoice: { InvoiceID: "elsewhere" } }), pay({ PaymentID: "p5", PaymentType: "ARCREDITPAYMENT" }), pay({ PaymentID: "p6", Amount: null })]);
    expect(s.payments).toEqual([{ xero_payment_id: "p1", xero_invoice_id: "i1", payment_date: "2025-12-14", amount: 500, reference: "BACS" }]);
  });
});

describe("Xero freshness and reconciliation", () => {
  it("says never, fresh or stale", () => {
    const now = new Date("2026-12-19T12:00:00Z");
    expect(xeroFreshness(null, now)).toBe("never");
    expect(xeroFreshness("2026-12-18T12:00:00Z", now)).toBe("fresh");
    expect(xeroFreshness("2026-12-18T11:59:59Z", now)).toBe("stale");
  });
  it("lines up by invoice number and reports differences without applying them", () => {
    const x = buildXeroSnapshot([inv({}), inv({ InvoiceID: "i2", InvoiceNumber: "inv-0002", Total: 300, AmountPaid: 0, AmountDue: 300, DueDateString: "2027-01-10T00:00:00" }),
      inv({ InvoiceID: "i3", InvoiceNumber: "INV-0003", Total: 90, AmountPaid: 0, AmountDue: 90, DueDateString: "2026-12-01T00:00:00" })], []).invoices;
    const manual = [
      { invoice_number: "INV-0001", gross_total: 1200, outstanding: 700, cancelled: false },
      { invoice_number: "INV-0002", gross_total: 300, outstanding: 100, cancelled: false },
      { invoice_number: "INV-0003", gross_total: 90, outstanding: 90, cancelled: true },
      { invoice_number: "INV-0009", gross_total: 10, outstanding: 10, cancelled: false },
    ];
    const before = JSON.stringify(manual);
    const r = reconcileXero(x, manual, "2026-12-19");
    expect(r.rows.map((row) => [row.xero.invoice_number, row.match, row.differences])).toEqual([["INV-0003", "not_recorded", []], ["INV-0001", "agrees", []], ["inv-0002", "differs", ["outstanding"]]]);
    expect(r.onlyHere.map((m) => m.invoice_number)).toEqual(["INV-0009"]);
    expect([r.xeroOutstanding, r.xeroOverdue, r.agree, r.differ, r.notRecorded]).toEqual([1090, 790, 1, 1, 1]);
    expect(JSON.stringify(manual)).toBe(before);
  });
});

describe("choosing Xero balances for the cash forecast", () => {
  const x = (id: string, number: string, due: number, status: "AUTHORISED" | "PAID" = "AUTHORISED") => ({ xero_invoice_id: id, invoice_number: number, contact_name: "Acme", status, issue_date: null, due_date: "2027-01-10", total: 100, amount_paid: 100 - due, amount_credited: 0, amount_due: due });
  it("allows only authorised invoices with money outstanding that are not already counted", () => {
    const r = reconcileXero([x("a", "INV-1", 100), x("b", "INV-2", 0, "PAID"), x("c", "INV-3", 0), x("d", "inv-4", 40), x("e", "INV-5", 60), x("f", "", 20)],
      [{ invoice_number: "INV-4", gross_total: 100, outstanding: 40, cancelled: false }, { invoice_number: "INV-1", gross_total: 100, outstanding: 100, cancelled: true }], "2026-12-19");
    const by = Object.fromEntries(r.rows.map((row) => [row.xero.xero_invoice_id, cashChoice(row, new Set(["e"]))]));
    expect(by).toEqual({ a: "eligible", b: "paid", c: "nothing_due", d: "recorded_by_hand", e: "in_forecast", f: "eligible" });
  });
  it("keeps a chosen invoice chosen after it is renumbered, by Xero's invoice identity", () => {
    const r = reconcileXero([x("e", "INV-5-REISSUED", 60)], [], "2026-12-19");
    expect(cashChoice(r.rows[0]!, new Set(["e"]))).toBe("in_forecast");
  });
  it("switches choosing off without a live connection and a copy under 24 hours old", () => {
    const now = new Date("2026-12-19T12:00:00Z");
    expect(cashChoiceBlocked("connected", "2026-12-19T09:00:00Z", now)).toBeNull();
    expect(cashChoiceBlocked("connected", "2026-12-18T11:00:00Z", now)).toMatch(/older than 24 hours/);
    expect(cashChoiceBlocked("connected", null, now)).toMatch(/Refresh from Xero/);
    expect(cashChoiceBlocked("reauthorise", "2026-12-19T09:00:00Z", now)).toMatch(/Connect to Xero again/);
    expect(cashChoiceBlocked(null, null, now)).not.toBeNull();
  });
});
