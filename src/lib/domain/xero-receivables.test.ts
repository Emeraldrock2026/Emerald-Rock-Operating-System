import { describe, expect, it } from "vitest";
import { buildXeroSnapshot, cashChoice, reconcileXero, type ManualInvoice, type XeroInvoice, type XeroPayment } from "./xero-sync";
import { ageingKey, duplicateManualNumbers, duplicateNumbers, exceptions, filterRows, isOpen, isOverdue, receipts, receivables, sharePercent } from "./xero-receivables";

/** Made-up invoices only. Today is Monday 4 January 2027 throughout. */
const TODAY = "2027-01-04";
const inv = (id: string, o: Partial<XeroInvoice> = {}): XeroInvoice => ({ xero_invoice_id: id, invoice_number: `INV-${id}`, contact_name: "Northgate Rail", status: "AUTHORISED", issue_date: "2026-12-01", due_date: "2027-01-20", total: 1000, amount_paid: 0, amount_credited: 0, amount_due: 1000, ...o });
const raw = (id: string, o: object = {}) => ({ InvoiceID: id, Type: "ACCREC", Status: "AUTHORISED", CurrencyCode: "GBP", InvoiceNumber: `INV-${id}`, Contact: { Name: "Northgate Rail" }, Total: 1000, AmountPaid: 0, AmountCredited: 0, AmountDue: 1000, DateString: "2026-12-01T00:00:00", DueDateString: "2027-01-20T00:00:00", ...o });
const manual = (n: string, gross: number, outstanding: number, cancelled = false): ManualInvoice => ({ invoice_number: n, gross_total: gross, outstanding, cancelled });

describe("what reaches the Xero copy", () => {
  const snap = buildXeroSnapshot([
    raw("gbp"), raw("usd", { CurrencyCode: "USD" }), raw("eur", { CurrencyCode: "EUR" }), raw("void", { Status: "VOIDED" }), raw("deleted", { Status: "DELETED" }),
    raw("draft", { Status: "DRAFT" }), raw("submitted", { Status: "SUBMITTED" }), raw("bill", { Type: "ACCPAY" }), raw("credit-note", { Type: "ACCRECCREDIT" }),
    raw("credited", { AmountCredited: 250, AmountDue: 750 }), raw("paid", { Status: "PAID", AmountPaid: 1000, AmountDue: 0 }), raw("no-currency", { CurrencyCode: undefined }),
    raw("bad-total", { Total: "abc" }), raw("string-money", { Total: "120.50", AmountDue: "20.50", AmountPaid: "100.00" }),
  ], [
    { PaymentID: "p1", Status: "AUTHORISED", PaymentType: "ACCRECPAYMENT", Amount: 1000, Date: "2026-12-20T00:00:00", Invoice: { InvoiceID: "paid" } },
    { PaymentID: "p2", Status: "DELETED", PaymentType: "ACCRECPAYMENT", Amount: 5, Invoice: { InvoiceID: "gbp" } },
    { PaymentID: "p3", Status: "AUTHORISED", PaymentType: "ACCRECPAYMENT", Amount: 5, Invoice: { InvoiceID: "usd" } },
    { PaymentID: "p4", Status: "AUTHORISED", PaymentType: "ACCPAYPAYMENT", Amount: 5, Invoice: { InvoiceID: "gbp" } },
    { PaymentID: "p5", Status: "AUTHORISED", PaymentType: "ACCRECPAYMENT", Amount: 5, Invoice: { InvoiceID: "void" } },
  ]);
  it("keeps only authorised or paid GBP sales invoices; voided, deleted, draft, bills and credit notes never arrive", () => {
    expect(snap.invoices.map((i) => i.xero_invoice_id).sort()).toEqual(["credited", "gbp", "paid", "string-money"]);
  });
  it("counts invoices in other currencies and leaves them out rather than converting them (one with no currency is treated the same)", () => {
    expect(snap.skippedOtherCurrency).toBe(3);
    expect(receivables(snap.invoices, TODAY).outstanding).toBe(1000 + 750 + 20.5);
  });
  it("keeps only authorised sales payments against invoices that are in the copy", () => {
    expect(snap.payments.map((x) => x.xero_payment_id)).toEqual(["p1"]);
  });
  it("uses Xero's own credited and outstanding figures as given", () => {
    expect(snap.invoices.find((i) => i.xero_invoice_id === "credited")).toMatchObject({ total: 1000, amount_credited: 250, amount_due: 750, amount_paid: 0 });
  });
});

describe("receivables summary", () => {
  it("is all nought, with no shares, for an empty copy", () => {
    const r = receivables([], TODAY);
    expect(r).toMatchObject({ outstanding: 0, openCount: 0, overdue: 0, dueIn7: 0, dueIn30: 0, customers: [], largestShare: null, topThreeShare: null });
    expect(r.ageing.every((b) => b.amount === 0 && b.count === 0 && b.share === null)).toBe(true);
    expect(sharePercent(r.largestShare)).toBe("—");
  });
  it("counts only authorised invoices with money owed: paid, fully credited and overpaid ones are not outstanding", () => {
    const xs = [inv("a"), inv("paid", { status: "PAID", amount_paid: 1000, amount_due: 0 }), inv("credited-off", { amount_credited: 1000, amount_due: 0 }), inv("negative", { amount_due: -50 }), inv("paid-with-due", { status: "PAID", amount_due: 10 })];
    expect(xs.map(isOpen)).toEqual([true, false, false, false, false]);
    expect(receivables(xs, TODAY)).toMatchObject({ outstanding: 1000, openCount: 1, credited: 1000, creditedCount: 1 });
  });
  it("date boundaries: due today is not overdue and is due within 7 days; day 7 and day 30 are inside; day 8 and day 31 are outside", () => {
    const xs = [inv("yesterday", { due_date: "2027-01-03", amount_due: 1 }), inv("today", { due_date: "2027-01-04", amount_due: 2 }), inv("d7", { due_date: "2027-01-11", amount_due: 4 }), inv("d8", { due_date: "2027-01-12", amount_due: 8 }),
      inv("d30", { due_date: "2027-02-03", amount_due: 16 }), inv("d31", { due_date: "2027-02-04", amount_due: 32 }), inv("none", { due_date: null, amount_due: 64 })];
    expect(xs.map((x) => isOverdue(x, TODAY))).toEqual([true, false, false, false, false, false, false]);
    expect(receivables(xs, TODAY)).toMatchObject({ outstanding: 127, overdue: 1, overdueCount: 1, dueIn7: 6, dueIn7Count: 2, dueIn30: 30, dueIn30Count: 4, noDueDate: 64, noDueDateCount: 1 });
  });
  it("ageing boundaries: 30, 31, 60, 61, 90 and 91 days past due, across a year end and a leap day", () => {
    const due = (d: string) => ageingKey(inv("x", { due_date: d }), TODAY);
    expect([due("2027-01-04"), due("2027-01-03"), due("2026-12-05"), due("2026-12-04"), due("2026-11-05"), due("2026-11-04"), due("2026-10-06"), due("2026-10-05"), due("2020-01-01")])
      .toEqual(["not_due", "d1_30", "d1_30", "d31_60", "d31_60", "d61_90", "d61_90", "d91_plus", "d91_plus"]);
    expect(ageingKey(inv("x", { due_date: "2028-02-29" }), "2028-03-30")).toBe("d1_30");
    expect(ageingKey(inv("x", { due_date: "2028-02-29" }), "2028-03-31")).toBe("d31_60");
    expect(ageingKey(inv("x", { due_date: null }), TODAY)).toBe("no_due_date");
    expect(ageingKey(inv("x", { status: "PAID", amount_due: 0 }), TODAY)).toBeNull();
  });
  it("the ageing lines add up to the outstanding total to the penny, including awkward pence", () => {
    const xs = [inv("a", { amount_due: 0.1, due_date: "2026-12-30" }), inv("b", { amount_due: 0.2, due_date: "2026-11-20" }), inv("c", { amount_due: 1999.99, due_date: "2027-03-01" }), inv("d", { amount_due: 33.33, due_date: null }), inv("e", { amount_due: 0.07, due_date: "2026-01-01" })];
    const r = receivables(xs, TODAY);
    expect(r.outstanding).toBe(2033.69);
    expect(Math.round(r.ageing.reduce((a, b) => a + b.amount * 100, 0))).toBe(203369);
    expect(r.ageing.reduce((a, b) => a + b.count, 0)).toBe(r.openCount);
  });
  it("part-paid means still owed with something already paid; a credit alone is not a payment", () => {
    const xs = [inv("part", { amount_paid: 400, amount_due: 600 }), inv("credit-only", { amount_credited: 300, amount_due: 700 }), inv("both", { amount_paid: 100, amount_credited: 100, amount_due: 800 }), inv("paid", { status: "PAID", amount_paid: 1000, amount_due: 0 })];
    expect(receivables(xs, TODAY)).toMatchObject({ partPaidCount: 2, partPaidReceived: 500, credited: 400, creditedCount: 2, outstanding: 2100 });
  });
  it("customer balances group by contact name ignoring case and spaces, largest first, with shares of the outstanding total", () => {
    const xs = [inv("1", { contact_name: "Northgate Rail", amount_due: 600, due_date: "2026-12-01" }), inv("2", { contact_name: " northgate rail ", amount_due: 150 }), inv("3", { contact_name: "Calder Water", amount_due: 200 }),
      inv("4", { contact_name: "", amount_due: 50 }), inv("5", { contact_name: "Paid Co", status: "PAID", amount_due: 0 })];
    const r = receivables(xs, TODAY);
    expect(r.customers.map((c) => [c.name, c.outstanding, c.invoices, c.overdue, c.overdueInvoices, c.oldestDue])).toEqual([["Northgate Rail", 750, 2, 600, 1, "2026-12-01"], ["Calder Water", 200, 1, 0, 0, "2027-01-20"], ["", 50, 1, 0, 0, "2027-01-20"]]);
    expect([r.largestShare, r.topThreeShare]).toEqual([0.75, 1]);
    expect(r.customers.map((c) => sharePercent(c.share))).toEqual(["75%", "20%", "5%"]);
  });
  it("never shows 100% for part of the total or 0% for a real amount", () => {
    expect([sharePercent(0.999), sharePercent(1), sharePercent(0.001), sharePercent(0), sharePercent(null)]).toEqual(["99%", "100%", "<1%", "0%", "—"]);
  });
});

describe("receipts in the copy", () => {
  const invoices = [inv("a", { amount_paid: 400, amount_due: 600 }), inv("b", { status: "PAID", amount_paid: 1000, amount_due: 0 })];
  const pay = (id: string, o: Partial<XeroPayment>): XeroPayment => ({ xero_payment_id: id, xero_invoice_id: "a", payment_date: "2026-12-20", amount: 400, reference: "", ...o });
  it("lists payments newest first beside their invoice and marks one smaller than the invoice total as a part-payment", () => {
    const r = receipts(invoices, [pay("p1", {}), pay("p2", { xero_invoice_id: "b", amount: 1000, payment_date: "2027-01-02" }), pay("p3", { payment_date: null, amount: 5 }), pay("p4", { xero_invoice_id: "gone", amount: 7 })], TODAY);
    expect(r.rows.map((x) => [x.payment.xero_payment_id, x.invoice?.xero_invoice_id ?? null, x.partPayment])).toEqual([["p2", "b", false], ["p1", "a", true], ["p4", null, false], ["p3", "a", true]]);
    expect(r).toMatchObject({ total: 1412, undatedCount: 1 });
  });
  it("the last 30 days run from 30 days ago (exclusive) to today (inclusive); future-dated and undated payments are left out", () => {
    const r = receipts(invoices, [pay("old", { payment_date: "2026-12-05", amount: 1 }), pay("first", { payment_date: "2026-12-06", amount: 2 }), pay("today", { payment_date: "2027-01-04", amount: 4 }), pay("future", { payment_date: "2027-01-05", amount: 8 }), pay("none", { payment_date: null, amount: 16 })], TODAY);
    expect([r.last30, r.last30Count, r.total]).toEqual([6, 2, 31]);
  });
});

describe("exceptions against invoices recorded in this app", () => {
  const xero = [
    inv("agrees"), inv("total", { total: 1200, amount_due: 1200 }), inv("part", { amount_paid: 400, amount_due: 600 }), inv("missing"), inv("paid-missing", { status: "PAID", amount_paid: 1000, amount_due: 0 }),
    inv("dup-1", { invoice_number: "INV-DUP" }), inv("dup-2", { invoice_number: " inv-dup " }), inv("blank", { invoice_number: "  " }),
  ];
  const here = [manual("INV-agrees", 1000, 1000), manual("inv-total", 1000, 1000), manual("INV-part", 1000, 1000), manual("INV-DUP", 1000, 1000), manual("INV-only-here", 500, 500), manual("INV-missing", 1000, 1000, true)];
  const r = reconcileXero(xero, here, TODAY);
  const e = exceptions(r);
  it("finds missing records on each side, duplicates, blank numbers and discrepancies, with the amounts and the difference", () => {
    expect(e.counts).toEqual({ duplicate_in_xero: 2, total_differs: 1, outstanding_differs: 2, missing_here: 1, missing_in_xero: 1, no_number: 1 });
    expect(e.total).toBe(8);
    expect(e.rows.find((x) => x.kind === "total_differs")).toMatchObject({ invoiceNumber: "INV-total", xero: 1200, here: 1000, difference: 200 });
    expect(e.rows.filter((x) => x.kind === "outstanding_differs").map((x) => [x.invoiceNumber, x.xero, x.here, x.difference])).toEqual([["INV-part", 600, 1000, -400], ["INV-total", 1200, 1000, 200]]);
    expect(e.rows.find((x) => x.kind === "missing_in_xero")).toMatchObject({ invoiceNumber: "INV-only-here", here: 500, xero: null });
  });
  it("a cancelled record here does not count as recorded, and a paid Xero invoice with no record here is not an exception", () => {
    expect(e.rows.filter((x) => x.kind === "missing_here").map((x) => x.invoiceNumber)).toEqual(["INV-missing"]);
    expect(e.rows.some((x) => x.invoiceNumber === "INV-paid-missing")).toBe(false);
  });
  it("an invoice with no number is never matched to a record and never reported as a duplicate of another blank", () => {
    const blanks = exceptions(reconcileXero([inv("b1", { invoice_number: "" }), inv("b2", { invoice_number: "" })], [manual("", 1000, 1000)], TODAY));
    expect(blanks.counts).toMatchObject({ no_number: 2, duplicate_in_xero: 0, missing_here: 0 });
  });
  it("reports duplicate numbers on either side", () => {
    expect([...duplicateNumbers(xero)]).toEqual(["inv-dup"]);
    expect(duplicateManualNumbers([manual("A-1", 1, 1), manual(" a-1", 2, 2), manual("A-2", 1, 1), manual("A-2", 1, 1, true)])).toEqual(["a-1"]);
  });
  it("no exceptions when both sides agree", () => {
    expect(exceptions(reconcileXero([inv("agrees")], [manual("INV-agrees", 1000, 1000)], TODAY)).total).toBe(0);
  });
  it("the cash forecast never takes the same money twice: recorded by hand, already chosen, paid, nothing due and both duplicates are all refused", () => {
    const chosen = new Set(["missing"]);
    const by = Object.fromEntries(r.rows.map((row) => [row.xero.xero_invoice_id, cashChoice(row, chosen)]));
    expect(by).toMatchObject({ agrees: "recorded_by_hand", total: "recorded_by_hand", part: "recorded_by_hand", missing: "in_forecast", "paid-missing": "paid", "dup-1": "recorded_by_hand", "dup-2": "recorded_by_hand", blank: "eligible" });
    expect(cashChoice({ xero: inv("z", { amount_credited: 1000, amount_due: 0 }), match: "not_recorded", manual: null, differences: [] }, new Set())).toBe("nothing_due");
  });
});

describe("narrowing the invoice list", () => {
  const xero = [inv("open", { due_date: "2027-03-01" }), inv("late", { due_date: "2026-12-01", contact_name: "Calder Water" }), inv("soon", { due_date: "2027-01-08" }), inv("part", { amount_paid: 1, amount_due: 999, due_date: "2027-01-30" }),
    inv("cred", { amount_credited: 10, amount_due: 990, due_date: null }), inv("paid", { status: "PAID", amount_paid: 1000, amount_due: 0 })];
  const rows = reconcileXero(xero, [manual("INV-open", 1000, 1000)], TODAY).rows;
  const ids = (filter: Parameters<typeof filterRows>[1]["filter"], search = "", customer: string | null = null) => filterRows(rows, { filter, search, customer }, TODAY).map((x) => x.xero.xero_invoice_id).sort();
  it("applies each filter", () => {
    expect(ids("all")).toHaveLength(6);
    expect(ids("open")).toEqual(["cred", "late", "open", "part", "soon"]);
    expect(ids("overdue")).toEqual(["late"]);
    expect(ids("due7")).toEqual(["soon"]);
    expect(ids("due30")).toEqual(["part", "soon"]);
    expect(ids("part_paid")).toEqual(["part"]);
    expect(ids("credited")).toEqual(["cred"]);
    expect(ids("paid")).toEqual(["paid"]);
    expect(ids("exceptions")).toEqual(["cred", "late", "paid", "part", "soon"]);
  });
  it("searches number and contact, every word, any case, and narrows to one customer", () => {
    expect(ids("all", "calder")).toEqual(["late"]);
    expect(ids("all", "  INV-PA ")).toEqual(["paid", "part"]);
    expect(ids("all", "northgate inv-so")).toEqual(["soon"]);
    expect(ids("all", "nothing-like-this")).toEqual([]);
    expect(ids("open", "", "calder water")).toEqual(["late"]);
  });
});
