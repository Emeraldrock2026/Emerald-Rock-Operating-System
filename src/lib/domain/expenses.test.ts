import { describe, expect, it } from "vitest";
import { checkExpenseForm, emptyExpenseForm, expenseTotals, mileageAmount, parseMiles, parseMoney, reimbursement } from "./expenses";

const RATES = { reimburse: 0.45, recharge: 0.55, version: 1 };
const form = (over: Partial<ReturnType<typeof emptyExpenseForm>> = {}) => ({ ...emptyExpenseForm("2026-12-19"), details: "Rail ticket", cost: "120.00", ...over });

describe("expenses", () => {
  it("reads pounds and pence only", () => {
    expect(parseMoney("£1,234.50")).toBe(1234.5);
    expect(parseMoney("12.345")).toBeNull();
    expect(parseMoney("-4")).toBeNull();
    expect(parseMiles("33.3")).toBe(33.3);
    expect(parseMiles("0")).toBeNull();
    expect(parseMiles("2001")).toBeNull();
  });
  it("works mileage out to the penny from the set rate, and not at all without one", () => {
    expect(mileageAmount(100, 0.45)).toBe(45);
    expect(mileageAmount(33.3, 0.45)).toBe(14.99);
    expect(mileageAmount(100, null)).toBeNull();
  });
  it("keeps cost, VAT, reimbursement and recharge apart", () => {
    const r = checkExpenseForm(form({ vat: "20", rechargeable: true, project_id: "p1", recharge: "100", paid_by: "company", reimburse: "50" }), "2026-12-19", RATES);
    expect(r.value).toMatchObject({ cost_amount: 120, vat_amount: 20, reimburse_amount: null, recharge_amount: 100, paid_by: "company" });
    expect(checkExpenseForm(form(), "2026-12-19", RATES).value).toMatchObject({ vat_amount: null, recharge_amount: null, reimburse_amount: null });
  });
  it("refuses what the database would refuse", () => {
    expect(checkExpenseForm(form({ expense_date: "2026-12-20" }), "2026-12-19", RATES).errors.expense_date).toBeTruthy();
    expect(checkExpenseForm(form({ vat: "121" }), "2026-12-19", RATES).errors.vat).toBeTruthy();
    expect(checkExpenseForm(form({ reimburse: "121" }), "2026-12-19", RATES).errors.reimburse).toBeTruthy();
    expect(checkExpenseForm(form({ rechargeable: true }), "2026-12-19", RATES).errors.project_id).toBeTruthy();
    expect(checkExpenseForm(form({ mileage: true, miles: "10", from_place: "York", to_place: "Leeds" }), "2026-12-19", { reimburse: null, recharge: null, version: null }).errors.miles).toMatch(/No mileage rate/);
    expect(checkExpenseForm(form({ mileage: true, miles: "10", from_place: "York", to_place: "Leeds", category: "other" }), "2026-12-19", RATES).errors.category).toBeTruthy();
  });
  it("sends mileage without typed amounts", () => {
    const r = checkExpenseForm(form({ mileage: true, miles: "100", from_place: "York", to_place: "Leeds", cost: "999" }), "2026-12-19", RATES);
    expect(r.value).toMatchObject({ miles: 100, from_place: "York", to_place: "Leeds" });
    expect(r.value).not.toHaveProperty("cost_amount");
  });
  it("tracks reimbursement only for what the person paid", () => {
    expect(reimbursement({ paid_by: "company", reimburse_amount: 0, status: "approved", reimbursed_on: null })).toBe("none");
    expect(reimbursement({ paid_by: "employee", reimburse_amount: 10, status: "submitted", reimbursed_on: null })).toBe("pending");
    expect(reimbursement({ paid_by: "employee", reimburse_amount: 10, status: "approved", reimbursed_on: null })).toBe("due");
    expect(expenseTotals([
      { paid_by: "employee", reimburse_amount: 0.1, status: "approved", reimbursed_on: null }, { paid_by: "employee", reimburse_amount: 0.2, status: "approved", reimbursed_on: null },
      { paid_by: "employee", reimburse_amount: 5, status: "approved", reimbursed_on: "2026-12-01" }, { paid_by: "company", reimburse_amount: 0, status: "approved", reimbursed_on: null },
    ])).toEqual({ due: 0.3, paid: 5, pending: 0 });
  });
});
