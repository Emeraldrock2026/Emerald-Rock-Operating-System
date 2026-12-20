import { describe, expect, it } from "vitest";
import { csvExportBlock, draftMoney, draftMoneyAt, moneyLine, moneyProblems, sumMoney } from "./invoice-money";
import { vatOn } from "./billing";

describe("invoice draft money", () => {
  it("adds labour and expenses to a net, then VAT and gross: £630 + £165 = £795, 20% VAT £159, gross £954", () => {
    expect(draftMoney({ total_value: 630, expense_total: 165, vat_rate: 20 })).toMatchObject({ labour: 630, expenses: 165, net: 795, vatRate: 20, vat: 159, gross: 954 });
  });
  it("handles an expense-only draft", () => {
    expect(draftMoney({ total_value: 0, expense_total: 165, vat_rate: 20 })).toMatchObject({ labour: 0, net: 165, vat: 33, gross: 198 });
  });
  it("treats 0% as a stated rate and no rate as not stated", () => {
    expect(draftMoney({ total_value: 630, expense_total: 165, vat_rate: 0 })).toMatchObject({ net: 795, vat: 0, gross: 795 });
    expect(draftMoney({ total_value: 630, expense_total: 165, vat_rate: null })).toMatchObject({ net: 795, vat: null, gross: null });
    expect(moneyLine(draftMoney({ total_value: 630, expense_total: 165 }))).toBe("£795.00 ex VAT · VAT not stated");
    expect(moneyLine(draftMoney({ total_value: 630, expense_total: 165, vat_rate: 20 }))).toBe("£795.00 ex VAT · £954.00 incl. 20% VAT");
  });
  it("reads an older draft that has neither expenses nor a rate", () => {
    expect(draftMoney({ total_value: 630 })).toMatchObject({ labour: 630, expenses: 0, net: 630, vatRate: null, vat: null, gross: null });
  });
  it("uses a rate chosen later only when the draft has none", () => {
    expect(draftMoneyAt({ total_value: 100, vat_rate: null }, 20).gross).toBe(120);
    expect(draftMoneyAt({ total_value: 100, vat_rate: 0 }, 20).gross).toBe(100);
  });
  it("rounds to the penny in whole pence, halves up", () => {
    expect(draftMoney({ total_value: 0.1, expense_total: 0.2, vat_rate: 20 })).toMatchObject({ net: 0.3, vat: 0.06, gross: 0.36 });
    expect(draftMoney({ total_value: 0.05, vat_rate: 20 }).vat).toBe(0.01);
    expect(draftMoney({ total_value: 33.33, expense_total: 0.01, vat_rate: 17.5 })).toMatchObject({ net: 33.34, vat: 5.83, gross: 39.17 });
    expect(sumMoney([0.1, 0.2, 0.3])).toBe(0.6);
  });
  it("matches the billing preview's VAT", () => {
    expect(vatOn(795, 20)).toEqual({ vat: 159, gross: 954 });
    expect(vatOn(795, null)).toEqual({ vat: null, gross: null });
  });
  it("names totals that don't match the frozen lines and never counts an item twice", () => {
    const d = { total_value: 630, expense_total: 165, vat_rate: 20 };
    const parts = { lines: [{ value: 270 }, { value: 360 }], expenses: [{ amount: 55 }, { amount: 110 }] };
    expect(moneyProblems(d, parts)).toEqual([]);
    expect(moneyProblems({ ...d, total_value: 795 }, parts)).toHaveLength(1);
    expect(moneyProblems(d, { ...parts, expenses: [{ amount: 55 }] })[0]).toContain("£55.00");
  });
  it("blocks the manual CSV for expenses or amounts that don't add up, and allows a time-only draft", () => {
    const lines = [{ value: 630 }];
    expect(csvExportBlock({ total_value: 630 }, { lines, expenses: [] })).toBeNull();
    expect(csvExportBlock({ total_value: 630, expense_total: 165 }, { lines, expenses: [{ amount: 165 }] })).toContain("£165.00 of recharged expenses");
    expect(csvExportBlock({ total_value: 0, expense_total: 165 }, { lines: [], expenses: [{ amount: 165 }] })).toContain("recharged expenses");
    expect(csvExportBlock({ total_value: 600 }, { lines, expenses: [] })).toContain("don't add up");
  });
});
