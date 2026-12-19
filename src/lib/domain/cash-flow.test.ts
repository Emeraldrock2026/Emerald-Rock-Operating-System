import { describe, expect, it } from "vitest";
import { buildCashForecast, checkReceipt, collectionDate, followUpOrder, invoiceState, parseAmount, parseIssuedInvoice, type CashPosition, type OpenInvoice, type XeroCashItem } from "./cash-flow";

// Saturday 19/12/2026; its week starts Monday 14/12/2026.
const TODAY = "2026-12-19";
const inv = (o: Partial<OpenInvoice> & Pick<OpenInvoice, "id" | "due_date" | "outstanding">): OpenInvoice => ({
  invoice_number: `INV-${o.id}`, client_id: "c", client_name: "Acme", issue_date: "2026-11-01", gross_total: o.outstanding, received: 0,
  expected_date: null, follow_up_note: "", last_received_on: null, version: 1, ...o,
});
const base: CashPosition = { today: TODAY, opening: null, reserve: null, reserve_version: null, actual_in: [], actual_out: [], open_invoices: [], planned_out: [] };

describe("invoice state", () => {
  it("separates outstanding, partially paid, overdue and settled", () => {
    expect(invoiceState({ outstanding: 100, received: 0, due_date: TODAY }, TODAY).state).toBe("outstanding");
    expect(invoiceState({ outstanding: 60, received: 40, due_date: "2026-12-25" }, TODAY).state).toBe("part_paid");
    expect(invoiceState({ outstanding: 60, received: 40, due_date: "2026-12-09" }, TODAY)).toEqual({ state: "overdue", partPaid: true, daysOverdue: 10 });
    expect(invoiceState({ outstanding: 0, received: 100, due_date: "2026-12-01" }, TODAY).state).toBe("settled");
    expect(invoiceState({ outstanding: 100, received: 0, due_date: "2026-12-01", cancelled: true }, TODAY).state).toBe("cancelled");
  });
  it("uses the expected date over the due date, and no date once it has passed", () => {
    expect(collectionDate({ expected_date: "2027-01-05", due_date: "2026-12-01" }, TODAY)).toEqual({ date: "2027-01-05", basis: "expected" });
    expect(collectionDate({ expected_date: null, due_date: "2026-12-30" }, TODAY)).toEqual({ date: "2026-12-30", basis: "due" });
    expect(collectionDate({ expected_date: null, due_date: "2026-12-18" }, TODAY).date).toBeNull();
    expect(collectionDate({ expected_date: "2026-12-18", due_date: "2026-12-01" }, TODAY).date).toBeNull();
    expect(collectionDate({ expected_date: null, due_date: TODAY }, TODAY).date).toBe(TODAY);
    expect(collectionDate({ expected_date: "2026-12-05", due_date: "2026-12-30" }, TODAY)).toEqual({ date: "2026-12-30", basis: "due" });
  });
});

describe("13-week cash forecast", () => {
  it("shows flows but no balances without an opening balance", () => {
    const f = buildCashForecast({ ...base, open_invoices: [inv({ id: "1", due_date: "2026-12-22", outstanding: 500 })] });
    expect(f.balanceToday).toBeNull();
    expect(f.weeks).toHaveLength(13);
    expect(f.weeks[0]).toMatchObject({ start: TODAY, end: "2026-12-20", inflow: 0, closing: null });
    expect(f.weeks[1]).toMatchObject({ start: "2026-12-21", end: "2026-12-27", inflow: 500, opening: null, closing: null });
    expect(f.lowest).toBeNull();
    expect(f.horizonEnd).toBe("2027-03-14");
  });
  it("adds movements since the balance date once, then rolls each week", () => {
    const f = buildCashForecast({
      ...base, reserve: 9000, reserve_version: 1,
      opening: { balance_date: "2026-12-10", amount: 10000, note: "", recorded_at: "" },
      actual_in: [{ day: "2026-12-14", amount: 500 }, { day: "2026-12-16", amount: 700 }, { day: "2026-12-18", amount: -700 }],
      actual_out: [{ day: "2026-12-17", amount: 1580 }],
      open_invoices: [inv({ id: "1", due_date: "2026-12-01", expected_date: "2026-12-29", outstanding: 700, received: 500, gross_total: 1200 }), inv({ id: "2", due_date: "2027-01-15", outstanding: 300.1 })],
      planned_out: [{ id: "a", planned_date: "2026-12-23", description: "Rent", amount: 1600, version: 1 }, { id: "b", planned_date: "2027-01-13", description: "VAT", amount: 250.05, version: 1 }],
    });
    expect(f.receivedSince).toBe(500);
    expect(f.paidSince).toBe(1580);
    expect(f.balanceToday).toBe(8920);
    expect(f.weeks[0]).toMatchObject({ opening: 8920, closing: 8920, belowReserve: true });
    expect(f.weeks[1]).toMatchObject({ outflow: 1600, closing: 7320 });
    expect(f.weeks[2]).toMatchObject({ start: "2026-12-28", inflow: 700, closing: 8020 });
    expect(f.weeks[4]).toMatchObject({ start: "2027-01-11", inflow: 300.1, outflow: 250.05, net: 50.05, closing: 8070.05 });
    expect(f.weeks[12]?.closing).toBe(8070.05);
    expect(f.lowest).toEqual({ closing: 7320, week: "2026-12-21", today: false });
    expect(f.firstBelowReserve).toBe(TODAY);
    expect(f.owed).toBe(1000.1);
    expect(f.overdue).toBe(700);
    expect(f.partPaidCount).toBe(1);
  });
  it("keeps overdue invoices with no new date out of the forecast, and counts late unpaid outflows now", () => {
    const f = buildCashForecast({
      ...base, opening: { balance_date: TODAY, amount: 1000, note: "", recorded_at: "" },
      open_invoices: [inv({ id: "1", due_date: "2026-12-01", outstanding: 400 }), inv({ id: "2", due_date: "2026-11-01", expected_date: "2026-12-10", outstanding: 50 }), inv({ id: "3", due_date: "2027-06-01", outstanding: 900 })],
      planned_out: [{ id: "a", planned_date: "2026-12-11", description: "Late bill", amount: 200, version: 1 }, { id: "b", planned_date: "2027-03-15", description: "Later", amount: 75, version: 1 }],
    });
    expect(f.undated.map((i) => i.id)).toEqual(["1", "2"]);
    expect(f.undatedTotal).toBe(450);
    expect(f.weeks.reduce((a, w) => a + w.inflow, 0)).toBe(0);
    expect(f.laterIn).toBe(900);
    expect(f.laterOut).toBe(75);
    expect(f.lateOutflowTotal).toBe(200);
    expect(f.weeks[0]).toMatchObject({ outflow: 200, closing: 800 });
    expect(f.weeks[12]).toMatchObject({ end: "2027-03-14", closing: 800 });
    expect(f.firstBelowReserve).toBeNull();
  });
  it("counts today's balance in the lowest balance and the reserve check", () => {
    const f = buildCashForecast({ ...base, reserve: 2000, opening: { balance_date: TODAY, amount: 1000, note: "", recorded_at: "" }, open_invoices: [inv({ id: "1", due_date: TODAY, outstanding: 5000 })] });
    expect(f.weeks[0]).toMatchObject({ closing: 6000, belowReserve: false });
    expect(f.lowest).toEqual({ closing: 1000, week: TODAY, today: true });
    expect(f.firstBelowReserve).toBe(TODAY);
  });
  it("handles an overdrawn opening balance and a zero reserve", () => {
    const f = buildCashForecast({ ...base, reserve: 0, opening: { balance_date: TODAY, amount: -250.5, note: "", recorded_at: "" } });
    expect(f.balanceToday).toBe(-250.5);
    expect(f.weeks.every((w) => w.belowReserve)).toBe(true);
  });
});

describe("chosen Xero balances in the forecast", () => {
  const xi = (o: Partial<XeroCashItem> & Pick<XeroCashItem, "id" | "amount_due">): XeroCashItem => ({
    xero_invoice_id: `x-${o.id}`, invoice_number: `XINV-${o.id}`, contact_name: "Acme", due_date: "2026-12-30", expected_date: null, total: 1000, amount_paid: 0, amount_credited: 0, state: "counted", version: 1, ...o,
  });
  const xero = (items: XeroCashItem[]) => ({ status: "connected" as const, organisation: "Org", last_success_at: "2026-12-19T09:00:00Z", last_error: null, paid_after_balance: null, items });
  it("counts nothing from Xero unless chosen", () => {
    const f = buildCashForecast({ ...base, xero: null });
    expect([f.xeroOwed, f.xeroCounted.length, f.weeks.every((w) => w.inflow === 0)]).toEqual([0, 0, true]);
    expect(buildCashForecast(base).xeroOwed).toBe(0);
  });
  it("adds only the outstanding balance, once, beside invoices recorded by hand", () => {
    const f = buildCashForecast({ ...base, opening: { balance_date: "2026-12-10", amount: 1000, note: "", recorded_at: "" }, open_invoices: [inv({ id: "1", due_date: "2026-12-30", outstanding: 200 })],
      xero: xero([xi({ id: "a", total: 1200, amount_paid: 500, amount_credited: 100, amount_due: 600 }), xi({ id: "b", amount_due: 300, expected_date: "2027-01-12" })]) });
    expect(f.weeks[2]).toMatchObject({ start: "2026-12-28", inflow: 800 });
    expect(f.weeks[2]?.xero.map((x) => x.id)).toEqual(["a"]);
    expect(f.weeks[4]).toMatchObject({ start: "2027-01-11", inflow: 300 });
    expect([f.owed, f.xeroOwed, f.balanceToday, f.receivedSince]).toEqual([200, 900, 1000, 0]);
    expect(f.weeks[12]?.closing).toBe(2100);
  });
  it("forecasts 400 for a part-paid invoice of 1,000 with 400 due, and adds no receipt", () => {
    const f = buildCashForecast({ ...base, opening: { balance_date: "2026-12-10", amount: 5000, note: "", recorded_at: "" }, xero: { ...xero([xi({ id: "pp", total: 1000, amount_paid: 600, amount_due: 400 })]), paid_after_balance: 600 } });
    expect(f.weeks.reduce((a, w) => a + w.inflow, 0)).toBe(400);
    expect([f.xeroOwed, f.receivedSince, f.balanceToday, f.weeks[12]?.closing]).toEqual([400, 0, 5000, 5400]);
  });
  it("leaves out paid, missing, disconnected and hand-recorded balances and reports them", () => {
    const states = ["paid", "nothing_due", "missing", "recorded_by_hand", "disconnected", "other_organisation", "no_copy", "too_old"] as const;
    const f = buildCashForecast({ ...base, xero: xero([xi({ id: "ok", amount_due: 50 }), ...states.map((state, k) => xi({ id: String(k), amount_due: 999, state }))]) });
    expect([f.xeroOwed, f.xeroExcluded.length, f.weeks.reduce((a, w) => a + w.inflow, 0)]).toEqual([50, 8, 50]);
  });
  it("never forecasts a past date, a missing due date or a zero balance as collected", () => {
    const f = buildCashForecast({ ...base, xero: xero([xi({ id: "late", due_date: "2026-12-01", amount_due: 70 }), xi({ id: "nodate", due_date: null, amount_due: 30 }), xi({ id: "zero", amount_due: 0 }),
      xi({ id: "moved", due_date: "2026-12-01", expected_date: "2026-12-22", amount_due: 10 }), xi({ id: "far", due_date: "2027-06-01", amount_due: 5 })]) });
    expect(f.xeroUndated.map((x) => x.id)).toEqual(["late", "nodate"]);
    expect([f.xeroUndatedTotal, f.weeks[1]?.inflow, f.laterIn, f.xeroOwed]).toEqual([100, 10, 5, 115]);
  });
});

describe("follow-up order and forms", () => {
  it("lists the longest overdue first", () => {
    const list = [inv({ id: "a", due_date: "2027-01-10", outstanding: 1 }), inv({ id: "b", due_date: "2026-12-10", outstanding: 1 }), inv({ id: "c", due_date: "2026-11-10", outstanding: 1 }), inv({ id: "d", due_date: "2026-11-10", outstanding: 0 })];
    expect(followUpOrder(list, TODAY).map((i) => i.id)).toEqual(["c", "b", "a"]);
  });
  it("reads amounts in pounds and pence only", () => {
    expect(parseAmount("£1,250.50")).toBe(1250.5);
    expect(parseAmount("0")).toBeNull();
    expect(parseAmount("0", { zero: true })).toBe(0);
    expect(parseAmount("-5")).toBeNull();
    expect(parseAmount("−250.50", { negative: true })).toBe(-250.5);
    expect(parseAmount("1.005")).toBeNull();
    expect(parseAmount("")).toBeNull();
    expect(parseAmount("1e3")).toBeNull();
  });
  it("refuses a receipt above the outstanding amount or dated in the future", () => {
    expect(checkReceipt("700", TODAY, 700, TODAY)).toEqual({ amount: 700, errors: {} });
    expect(checkReceipt("700.01", TODAY, 700, TODAY).errors.amount).toMatch(/more than is outstanding/);
    expect(checkReceipt("10", "2026-12-20", 700, TODAY).errors.date).toMatch(/future/);
    expect(checkReceipt("0", TODAY, 700, TODAY).amount).toBeNull();
  });
  it("checks an issued invoice before it is sent", () => {
    const ok = { clientId: "c", invoiceNumber: " INV-0042 ", issueDate: "2026-12-01", dueDate: "2026-12-15", gross: "1,200.00", draftId: "", note: "" };
    expect(parseIssuedInvoice(ok, TODAY).value).toEqual({ clientId: "c", invoiceNumber: "INV-0042", issueDate: "2026-12-01", dueDate: "2026-12-15", gross: 1200, draftId: null, note: "" });
    expect(parseIssuedInvoice({ ...ok, issueDate: "2026-12-20" }, TODAY).errors.issueDate).toBeTruthy();
    expect(parseIssuedInvoice({ ...ok, dueDate: "2026-11-30" }, TODAY).errors.dueDate).toBeTruthy();
    expect(parseIssuedInvoice({ ...ok, gross: "0" }, TODAY).errors.gross).toBeTruthy();
    expect(parseIssuedInvoice({ ...ok, invoiceNumber: "=1+1" }, TODAY).errors.invoiceNumber).toBeTruthy();
    expect(parseIssuedInvoice({ ...ok, clientId: "" }, TODAY).value).toBeNull();
  });
});
