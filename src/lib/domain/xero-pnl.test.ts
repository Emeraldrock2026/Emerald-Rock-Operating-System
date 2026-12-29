import { describe, expect, it } from "vitest";
import { comparePnl, lineSum, parsePnl, pnlAmount, pnlKind, pnlPeriod, pnlReading, pnlSummary, type PnlPeriod } from "./xero-pnl";

/** Made-up reports in the shape Xero returns for /Reports/ProfitAndLoss with standardLayout=true. No real figures. */
const acc = (n: number) => `aaaaaaaa-aaaa-4aaa-8aaa-${String(n).padStart(12, "0")}`;
const row = (name: string, value: string, id?: number) => ({ RowType: "Row", Cells: [{ Value: name, ...(id ? { Attributes: [{ Value: acc(id), Id: "account" }] } : {}) }, { Value: value }] });
const total = (name: string, value: string) => ({ RowType: "SummaryRow", Cells: [{ Value: name }, { Value: value }] });
const section = (Title: string, Rows: unknown[]) => ({ RowType: "Section", Title, Rows });
const report = (rows: unknown[]) => ({ Reports: [{ ReportID: "ProfitAndLoss", Rows: [{ RowType: "Header", Cells: [{ Value: "" }, { Value: "30 Nov 26" }] }, ...rows] }] });
const standard = (o: { sales?: string; rent?: string; net?: string; extra?: unknown[] } = {}) => report([
  section("Income", [row("Sales", o.sales ?? "10000.00", 1), total("Total Income", o.sales ?? "10000.00")]),
  section("Less Cost of Sales", [row("Subcontractors", "2000.00", 2), total("Total Cost of Sales", "2000.00")]),
  section("", [total("Gross Profit", "8000.00")]),
  section("Plus Other Income", [row("Interest Income", "50.00", 3), total("Total Other Income", "50.00")]),
  section("Less Operating Expenses", [row("Rent", o.rent ?? "1500.00", 4), row("Software", "450.25", 5), row("Supplier Refund", "-100.00", 6), ...(o.extra ?? []), total("Total Operating Expenses", "1850.25")]),
  section("", [total("Net Profit", o.net ?? "6199.75")]),
]);
const parse = (b: unknown) => { const r = parsePnl(b, "2026-11-01", "2026-11-30"); if (!r) throw new Error("not a report"); return r; };

describe("reading Xero's amounts", () => {
  it("reads pence exactly and keeps negatives, however Xero writes them", () => {
    expect([pnlAmount("1234.56"), pnlAmount("-12.00"), pnlAmount("(12.00)"), pnlAmount("1,234.5"), pnlAmount("0.00"), pnlAmount(19.99)]).toEqual([123456, -1200, -1200, 123450, 0, 1999]);
  });
  it("treats blank or unreadable amounts as missing, never nought", () => {
    for (const v of ["", " ", "n/a", "-", null, undefined, {}, "12.3.4", "£5"]) expect(pnlAmount(v)).toBeNull();
  });
  it("places sections by Xero's own headings and honours Less/Plus", () => {
    expect(["Income", "Turnover", "Less Cost of Sales", "Plus Other Income", "Less Operating Expenses", "Administrative Costs", "Less Taxation", "Plus Grants", "Depreciation"].map(pnlKind))
      .toEqual(["income", "income", "costOfSales", "otherIncome", "expenses", "expenses", "otherDeduct", "otherAdd", "unknown"]);
  });
});

describe("Xero's report", () => {
  it("uses Xero's net profit, and the lines add up to it without counting any total twice", () => {
    const r = parse(standard()), s = pnlSummary(r);
    expect(s).toMatchObject({ revenue: 1_000_000, costOfSales: 200_000, grossProfit: 800_000, otherIncome: 5_000, expenses: 185_025, netProfit: 619_975, netLabel: "Net Profit", computedNet: 619_975, difference: 0, reconciled: "yes" });
    expect(r.flags).toEqual([]);
    expect(r.sections.flatMap((x) => x.lines).map((l) => l.name)).toEqual(["Sales", "Subcontractors", "Interest Income", "Rent", "Software", "Supplier Refund"]);
    expect(r.markers.map((m) => m.label)).toEqual(["Gross Profit", "Net Profit"]);
  });
  it("net margin is net profit over operating revenue, excluding other income", () => {
    expect(pnlSummary(parse(standard())).margin).toBeCloseTo(0.619975, 6);
  });
  it("gives no margin when revenue is nought, negative or absent", () => {
    expect(pnlSummary(parse(standard({ sales: "0.00", net: "-3800.25" }))).margin).toBeNull();
    expect(pnlSummary(parse(standard({ sales: "-500.00", net: "-4300.25" }))).margin).toBeNull();
    expect(pnlSummary(parse(report([section("Less Operating Expenses", [row("Rent", "10.00", 4)]), section("", [total("Net Loss", "-10.00")])])))).toMatchObject({ revenue: null, margin: null, netProfit: -1000, reconciled: "yes" });
  });
  it("keeps a credit inside expenses negative rather than flipping it", () => {
    const refund = parse(standard()).sections.find((x) => x.kind === "expenses")?.lines.find((l) => l.name === "Supplier Refund");
    expect(refund?.pence).toBe(-10_000);
  });
  it("flags a breakdown that does not add up to Xero's net profit, and still shows Xero's figure", () => {
    const r = parse(standard({ net: "6000.00" })), s = pnlSummary(r);
    expect([s.netProfit, s.computedNet, s.difference, s.reconciled]).toEqual([600_000, 619_975, 19_975, "no"]);
    expect(r.flags.map((f) => f.code)).toContain("UNRECONCILED");
  });
  it("calls a penny or two rounding, not a failure", () => {
    const r = parse(standard({ net: "6199.76" }));
    expect(pnlSummary(r).reconciled).toBe("rounding");
    expect(r.flags.map((f) => f.code)).toEqual(["ROUNDING"]);
  });
  it("shows a missing amount as missing, withholds the totals that need it and never treats it as nought", () => {
    const r = parse(standard({ rent: "" })), s = pnlSummary(r);
    const expenses = r.sections.find((x) => x.kind === "expenses");
    expect(expenses?.lines[0]?.pence).toBeNull();
    expect(expenses ? lineSum(expenses) : 0).toBeNull();
    expect([s.computedNet, s.reconciled, s.netProfit]).toEqual([null, "unknown", 619_975]);
    expect(r.flags.map((f) => f.code)).toContain("MISSING_AMOUNT");
  });
  it("flags a section it cannot place and leaves it out of the check rather than guessing its sign", () => {
    const r = parse(report([section("Income", [row("Sales", "100.00", 1)]), section("Depreciation", [row("Depreciation", "10.00", 9)]), section("", [total("Net Profit", "90.00")])]));
    expect(pnlSummary(r)).toMatchObject({ netProfit: 9000, computedNet: null, reconciled: "unknown" });
    expect(r.flags.map((f) => f.code)).toContain("UNKNOWN_SECTION");
    expect(r.sections[1]?.lines).toHaveLength(1);
  });
  it("flags a section whose lines do not match Xero's own total", () => {
    const r = parse(standard({ extra: [row("Travel", "25.00", 7)], net: "6174.75" }));
    expect(r.flags.map((f) => f.code)).toEqual(["SECTION_TOTAL"]);
    expect(pnlSummary(r).reconciled).toBe("yes");
  });
  it("shows tax only when Xero's report has it, as a deduction, and never invents it", () => {
    const withTax = parse(report([section("Income", [row("Sales", "1000.00", 1)]), section("Less Taxation", [row("Corporation Tax", "190.00", 8)]), section("", [total("Net Profit", "810.00")])]));
    expect(pnlSummary(withTax)).toMatchObject({ netProfit: 81_000, reconciled: "yes" });
    expect(parse(standard()).sections.flatMap((x) => x.lines).some((l) => /tax/i.test(l.name))).toBe(false);
  });
  it("reports no net profit rather than working one out when Xero prints none", () => {
    const r = parse(report([section("Income", [row("Sales", "100.00", 1)])]));
    expect(pnlSummary(r)).toMatchObject({ netProfit: null, margin: null, reconciled: "unknown" });
    expect(r.flags.map((f) => f.code)).toEqual(["NO_NET"]);
  });
  it("an empty report is no data, and something that is not a report is refused", () => {
    expect(parse(report([])).flags.map((f) => f.code)).toEqual(["EMPTY"]);
    for (const bad of [null, {}, { Reports: [] }, { Reports: [{}] }, "text", { error: "x" }]) expect(parsePnl(bad, "2026-11-01", "2026-11-30")).toBeNull();
  });
  it("keeps two lines for the same account apart and says so", () => {
    const r = parse(report([section("Less Operating Expenses", [row("Rent", "10.00", 4), row("Rent", "5.00", 4)]), section("", [total("Net Profit", "-15.00")])]));
    expect(new Set(r.sections[0]?.lines.map((l) => l.key)).size).toBe(2);
    expect(r.flags.map((f) => f.code)).toContain("DUPLICATE_ACCOUNT");
    expect(pnlSummary(r).reconciled).toBe("yes");
  });
});

describe("comparison with the prior period", () => {
  const now = parse(report([
    section("Income", [row("Sales", "12000.00", 1)]),
    section("Less Operating Expenses", [row("Rent", "2000.00", 4), row("Software", "300.00", 5), row("Recruitment", "900.00", 10)]),
    section("", [total("Net Profit", "8800.00")]),
  ]));
  const before = parse(report([
    section("Income", [row("Sales", "10000.00", 1)]),
    section("Less Operating Expenses", [row("Rent", "1500.00", 4), row("Software", "450.00", 5), row("Insurance", "600.00", 11)]),
    section("", [total("Net Profit", "7450.00")]),
  ]));
  const c = comparePnl(now, before);
  it("gives the change in pounds and in margin points", () => {
    expect(c.netChange).toBe(135_000);
    expect(c.revenueChange).toBe(200_000);
    expect(c.marginPoints).toBeCloseTo(-1.2, 5);
  });
  it("ranks movements by their effect on profit: more income and less cost are favourable", () => {
    expect(c.favourable.map((d) => [d.name, d.effect, d.note])).toEqual([["Sales", 200_000, null], ["Insurance", 60_000, "gone"], ["Software", 15_000, null]]);
    expect(c.adverse.map((d) => [d.name, d.effect, d.note])).toEqual([["Recruitment", -90_000, "new"], ["Rent", -50_000, null]]);
  });
  it("the listed movements account for the whole change in net profit", () => {
    expect(c.unexplained).toBe(0);
    expect([...c.favourable, ...c.adverse].reduce((t, d) => t + (d.effect ?? 0), 0)).toBe(c.netChange);
  });
  it("does not rank a line with a missing amount and says the bridge is incomplete", () => {
    const gap = comparePnl(parse(standard({ rent: "" })), parse(standard()));
    expect(gap.unranked.map((d) => d.name)).toEqual(["Rent"]);
    expect(gap.unexplained).toBeNull();
  });
});

describe("periods", () => {
  const ok = (p: ReturnType<typeof pnlPeriod>): PnlPeriod => { if ("error" in p) throw new Error(p.error); return p; };
  it("a finished month runs to its last day and is compared with the month before", () => {
    const p = ok(pnlPeriod({ mode: "month", month: "2026-11" }, "2026-12-29"));
    expect([p.from, p.to, p.partial, p.prior.from, p.prior.to]).toEqual(["2026-11-01", "2026-11-30", null, "2026-10-01", "2026-10-31"]);
  });
  it("the current month stops today, is labelled a part month and is compared with the same days of the month before", () => {
    const p = ok(pnlPeriod({ mode: "month", month: "2026-12" }, "2026-12-29"));
    expect([p.from, p.to, p.prior.from, p.prior.to]).toEqual(["2026-12-01", "2026-12-29", "2026-11-01", "2026-11-29"]);
    expect(p.partial).toContain("Part month");
    expect(ok(pnlPeriod({ mode: "month", month: "2027-03" }, "2027-03-31")).prior.to).toBe("2027-02-28");
    expect(ok(pnlPeriod({ mode: "month", month: "2027-01" }, "2027-02-10")).prior).toMatchObject({ from: "2026-12-01", to: "2026-12-31" });
  });
  it("the financial year starts on 1 February and ends on 31 January", () => {
    const dec = ok(pnlPeriod({ mode: "fytd" }, "2026-12-29"));
    expect([dec.from, dec.to, dec.prior.from, dec.prior.to]).toEqual(["2026-02-01", "2026-12-29", "2025-02-01", "2025-12-29"]);
    expect(dec.partial).toContain("31/01/2027");
    expect(ok(pnlPeriod({ mode: "fytd" }, "2027-01-31"))).toMatchObject({ from: "2026-02-01", to: "2027-01-31", partial: null });
    expect(ok(pnlPeriod({ mode: "fytd" }, "2027-02-01"))).toMatchObject({ from: "2027-02-01", to: "2027-02-01" });
    expect(ok(pnlPeriod({ mode: "fytd" }, "2028-02-29")).prior.to).toBe("2027-02-28");
  });
  it("a chosen range is compared with the same number of days immediately before", () => {
    const p = ok(pnlPeriod({ mode: "range", from: "2026-11-10", to: "2026-11-19" }, "2026-12-29"));
    expect([p.prior.from, p.prior.to, p.partial]).toEqual(["2026-10-31", "2026-11-09", null]);
  });
  it("refuses future, backwards, malformed and over-long periods", () => {
    for (const c of [{ mode: "month", month: "2027-01" }, { mode: "month", month: "2026-13" }, { mode: "range", from: "2026-12-01", to: "2026-12-30" }, { mode: "range", from: "2026-12-10", to: "2026-12-01" },
      { mode: "range", from: "2025-12-01", to: "2026-12-29" }, { mode: "range", from: "2026-02-30", to: "2026-03-01" }, { mode: "range", from: "", to: "" }] as const) expect("error" in pnlPeriod(c, "2026-12-29")).toBe(true);
    expect("error" in pnlPeriod({ mode: "range", from: "2025-12-30", to: "2026-12-29" }, "2026-12-29")).toBe(false);
  });
});

describe("River's reading (fixed rules, no model)", () => {
  const period = pnlPeriod({ mode: "month", month: "2026-11" }, "2026-12-29") as PnlPeriod;
  it("states Xero's figure, the margin, the biggest movements with their evidence, and what to check", () => {
    const now = parse(standard({ rent: "2500.00", net: "5199.75", extra: [] })), before = parse(standard());
    const r = pnlReading(now, comparePnl(now, before), period);
    expect(r.headline).toBe("Xero reports a net profit of £5,199.75 for 01/11/2026 to 30/11/2026.");
    expect(r.points.some((p) => p.text.includes("Largest adverse movement: Rent") && p.evidence[0] === `expenses:${acc(4)}`)).toBe(true);
    expect(r.points.some((p) => p.text.includes("£1,000.00 worse"))).toBe(true);
    expect(r.actions[0]).toContain("Open Rent in Xero");
    expect(r.cautions.some((c) => c.includes("no tax line"))).toBe(true);
  });
  it("is the same every time for the same figures", () => {
    const a = parse(standard()), b = parse(standard({ sales: "9000.00", net: "5199.75" }));
    expect(pnlReading(a, comparePnl(a, b), period)).toEqual(pnlReading(a, comparePnl(a, b), period));
  });
  it("says so when there is no figure, a loss, no comparison or a failed check, and never fills a gap", () => {
    const none = pnlReading(parse(report([])), null, period);
    expect(none.headline).toContain("no net profit line");
    expect(JSON.stringify(none)).not.toMatch(/£0\.00/);
    const loss = pnlReading(parse(standard({ sales: "1000.00", net: "-2800.25" })), null, period);
    expect(loss.headline).toContain("net loss of £2,800.25");
    expect(loss.actions.some((a) => a.includes("shows a loss"))).toBe(true);
    expect(loss.cautions.some((c) => c.includes("no comparison period"))).toBe(true);
    expect(pnlReading(parse(standard({ net: "1.00" })), null, period).cautions.some((c) => c.includes("do not add up"))).toBe(true);
  });
  it("warns that a cost missing from this period may simply not be entered yet", () => {
    const now = parse(report([section("Income", [row("Sales", "100.00", 1)]), section("", [total("Net Profit", "100.00")])]));
    const before = parse(report([section("Income", [row("Sales", "100.00", 1)]), section("Less Operating Expenses", [row("Rent", "40.00", 4)]), section("", [total("Net Profit", "60.00")])]));
    expect(pnlReading(now, comparePnl(now, before), period).actions.some((a) => a.includes("still to be entered"))).toBe(true);
  });
});
