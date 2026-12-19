import { describe, expect, it } from "vitest";
import { emptyHireForm, hireModel, lastForecastDay, parseHireForm, type HireBaseline, type HireInput } from "./hiring-scenario";

const x: HireInput = { start: "2027-01-01", annualCost: 36500, upfront: 500, monthlyHours: 155, rate: 100, utilisationPct: 40 };
const months: HireBaseline[] = [{ month: "2027-01-01", surplus: 2000, downsideSurplus: 1500 }, { month: "2027-02-01", surplus: null, downsideSurplus: null }];

describe("hiring scenario", () => {
  it("spreads the annual cost by calendar day, as the forecast does, and adds one-off costs to the start month", () => {
    const r = hireModel(months, x);
    expect(r?.cost).toBe(6400); // £100 a day for 59 days + £500
    expect(r?.rows[0]?.cost).toBe(3600);
    expect(hireModel(months, { ...x, start: "2027-01-16" })?.cost).toBe(4900);
  });
  it("counts only the additional hours the hire would charge", () => {
    const r = hireModel(months, x);
    expect(r?.value).toBe(12400);
    expect(r?.hours).toBe(124);
    expect(r?.rows[0]?.hours).toBe(62);
    expect(hireModel(months, { ...x, utilisationPct: 0 })?.delta).toBe(-6400);
  });
  it("gives break-even hours and utilisation over the months shown", () => {
    const r = hireModel(months, x);
    expect(r?.breakEvenHours).toBe(64);
    expect(r?.breakEvenPct).toBeCloseTo((100 * 64) / 310, 6);
  });
  it("shows the baseline beside the scenario, on both views, and never fills a withheld month", () => {
    const r = hireModel(months, x);
    expect(r?.rows[0]?.surplus).toBe(2000);
    expect(r?.rows[0]?.after).toBe(4600);
    expect(r?.rows[0]?.downsideAfter).toBe(4100);
    expect(r?.rows[1]?.after).toBeNull();
    expect(r?.surplusAfter).toBeNull();
    const full = hireModel([{ month: "2027-01-01", surplus: 2000, downsideSurplus: 1500 }], x);
    expect(full?.surplusBefore).toBe(2000);
    expect(full?.surplusAfter).toBe(4600);
    expect(full?.downsideAfter).toBe(4100);
  });
  it("refuses unusable inputs", () => {
    expect(hireModel(months, { ...x, rate: 0 })).toBeNull();
    expect(hireModel(months, { ...x, utilisationPct: 101 })).toBeNull();
    expect(hireModel(months, { ...x, start: "2027-02-29" })).toBeNull();
    expect(hireModel(months, { ...x, start: "2027-03-01" })).toBeNull(); // outside the months shown
    expect(hireModel(months, x, "2027-01-02")).toBeNull(); // before the forecast's today
    expect(hireModel(months, { ...x, annualCost: -1 })).toBeNull();
    expect(hireModel(months, { ...x, monthlyHours: 745 })).toBeNull();
  });
  it("handles a leap year by its own day count", () => {
    const r = hireModel([{ month: "2028-02-01", surplus: 0, downsideSurplus: 0 }], { ...x, start: "2028-02-01", annualCost: 36600, upfront: 0 });
    expect(r?.cost).toBe(2900); // 29 days at £100
  });
});

describe("hiring scenario form", () => {
  const today = "2026-12-19";
  const last = lastForecastDay([{ month: "2026-12-01" }, { month: "2027-05-01" }]);
  it("starts empty apart from the date, with no example figures", () => {
    expect(emptyHireForm(today)).toEqual({ start: today, annualCost: "", upfront: "", monthlyHours: "", rate: "", utilisationPct: "" });
    expect(parseHireForm(emptyHireForm(today), today, last)).toEqual({ value: null, complete: false, errors: {} });
    expect(last).toBe("2027-05-31");
  });
  it("accepts typed figures, including 0 for no one-off cost", () => {
    const p = parseHireForm({ start: "2027-01-04", annualCost: "£48,000", upfront: "0", monthlyHours: "140", rate: "85.50", utilisationPct: "70%" }, today, last);
    expect(p.value).toEqual({ start: "2027-01-04", annualCost: 48000, upfront: 0, monthlyHours: 140, rate: 85.5, utilisationPct: 70 });
  });
  it("explains each unusable figure", () => {
    const p = parseHireForm({ start: "2026-12-01", annualCost: "0", upfront: "-5", monthlyHours: "800", rate: "0", utilisationPct: "120" }, today, last);
    expect(p.value).toBeNull();
    expect(Object.keys(p.errors).sort()).toEqual(["annualCost", "monthlyHours", "rate", "start", "upfront", "utilisationPct"]);
    expect(parseHireForm({ ...emptyHireForm("2027-06-01") }, today, last).errors.start).toBeTruthy();
  });
});
