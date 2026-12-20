import { describe, expect, it } from "vitest";
import { chargeKindFor, chargeState, checkAgreement, checkDecision, checkVariation, agreementForm, feeSummary, hoursAsDays, isCeiling, plannedTotal, variationActions, variationForm, type FeeCharge, type FeePosition } from "./fees";
import { csvExportBlock, draftMoney, moneyProblems } from "./invoice-money";

const pos = (o: Partial<FeePosition> = {}): FeePosition => ({
  project_id: "p", reference: "ERC-1", name: "Job", status: "active", client_name: "Acme",
  agreement: { basis: "capped", original_fee: 500, original_hours: 100, hours_per_day: null, unit_rate: null, monthly_amount: null, appointment_id: null, agreement_reference: "PO-1", agreed_on: null, note: "", version: 1 },
  agreed_fee: 900, budget_hours: 105, approved: { count: 1, fee: 400, hours: 5 }, pending: { count: 0, fee: 0, hours: 0, unpriced: 0, submitted: 0 },
  billing: { time: 810, charges: 0, expenses: 55, invoiced: 360 }, work: { time_enabled: true, approved_hours: 9, chargeable_value: 810, unrated_hours: 0 }, ...o,
});

describe("fee position", () => {
  it("keeps original, approved change and revised apart, and leaves expenses out of the fee", () => {
    const s = feeSummary(pos())!;
    expect([s.originalFee, s.approvedFee, s.revisedFee]).toEqual([500, 400, 900]);
    expect([s.originalHours, s.approvedHours, s.revisedHours]).toEqual([100, 5, 105]);
    expect([s.drafted, s.invoiced, s.remainingFee]).toEqual([810, 360, 90]);
    expect(s.capStatus).toBe("near");
  });
  it("never counts a pending request as fee", () => {
    const s = feeSummary(pos({ agreed_fee: 500, budget_hours: 100, approved: { count: 0, fee: 0, hours: 0 }, pending: { count: 2, fee: 400, hours: 5, unpriced: 1, submitted: 1 }, billing: { time: 360, charges: 0, expenses: 0, invoiced: 0 } }))!;
    expect(s.revisedFee).toBe(500);
    expect(s.pendingFee).toBe(400);
    expect(s.remainingFee).toBe(140);
    expect(s.warnings.some((w) => w.level === "info" && w.text.includes("1 without a price"))).toBe(true);
  });
  it("blocks at the ceiling for fixed, milestone and capped fees, and only warns for hourly and day rates", () => {
    expect(["fixed", "milestone", "capped"].every((b) => isCeiling(b as never))).toBe(true);
    expect(["hourly", "day", "retainer"].some((b) => isCeiling(b as never))).toBe(false);
    const full = feeSummary(pos({ billing: { time: 500, charges: 400, expenses: 0, invoiced: 0 } }))!;
    expect(full.capStatus).toBe("reached");
    expect(full.warnings[0]?.level).toBe("block");
    const hourly = feeSummary(pos({ agreement: { ...pos().agreement!, basis: "hourly" }, billing: { time: 1000, charges: 0, expenses: 0, invoiced: 0 } }))!;
    expect(hourly.warnings.some((w) => w.level === "block")).toBe(false);
    expect(hourly.warnings.some((w) => w.text.includes("above the agreed fee"))).toBe(true);
  });
  it("warns about work beyond the authorised hours, and says pending requests do not authorise it", () => {
    const s = feeSummary(pos({ budget_hours: 8, pending: { count: 1, fee: 100, hours: 2, unpriced: 0, submitted: 1 } }))!;
    expect(s.remainingHours).toBe(-1);
    expect(s.warnings.some((w) => w.text.includes("beyond the authorised") && w.text.includes("not authorised until"))).toBe(true);
  });
  it("withholds billing and hours from people without Finance, and shows nothing for a project not opted in", () => {
    const s = feeSummary(pos({ billing: null, work: null }))!;
    expect([s.drafted, s.remainingFee, s.hoursUsed]).toEqual([null, null, null]);
    expect(s.capStatus).toBe("unknown");
    expect(feeSummary(pos({ agreement: null }))).toBeNull();
  });
  it("turns hours into days only with a stated day length", () => {
    expect(hoursAsDays(40, 8)).toBe(5);
    expect(hoursAsDays(40, null)).toBeNull();
  });
});

describe("fee agreement form", () => {
  it("starts from the project's current fee and hours when opting in", () => {
    expect(agreementForm(null, { fee: 12500, hours: 120 })).toMatchObject({ fee: "12500", hours: "120", basis: "" });
  });
  it("needs a fee for a ceiling basis, hours per day for a day rate and a monthly amount for a retainer", () => {
    const base = agreementForm(null, { fee: null, hours: null });
    expect(checkAgreement({ ...base, basis: "fixed" }).errors.fee).toBeTruthy();
    expect(checkAgreement({ ...base, basis: "day" }).errors.hoursPerDay).toBeTruthy();
    expect(checkAgreement({ ...base, basis: "retainer" }).errors.monthly).toBeTruthy();
    expect(checkAgreement({ ...base, basis: "hourly" }).data).toMatchObject({ basis: "hourly", original_fee: null, original_hours: null });
    expect(checkAgreement({ ...base, basis: "day", hoursPerDay: "8", unitRate: "640", hours: "80" }).data).toMatchObject({ hours_per_day: 8, unit_rate: 640, original_hours: 80 });
  });
});

describe("variations", () => {
  it("allows edits only before sending and decisions only after", () => {
    expect(variationActions("draft")).toEqual(["edit", "submit", "withdraw"]);
    expect(variationActions("submitted")).toEqual(["approve", "reject", "reopen", "withdraw"]);
    expect(variationActions("approved")).toEqual([]);
    expect(variationActions("rejected")).toEqual([]);
  });
  it("accepts a reduction and refuses a malformed price", () => {
    expect(checkVariation({ ...variationForm(null), title: "Omit workshop", price: "-500" }).data).toMatchObject({ price: -500, extra_hours: null });
    expect(checkVariation({ ...variationForm(null), title: "Extra", price: "12.345" }).errors.price).toBeTruthy();
    expect(checkVariation({ ...variationForm(null), title: "x" }).errors.title).toBeTruthy();
  });
  it("needs the authoriser, date and evidence reference to approve, and a reason to reject or withdraw", () => {
    expect(Object.keys(checkDecision("approve", { on: "", who: "", evidence: "", note: "" }, "2026-12-20", "2026-12-18")).sort()).toEqual(["evidence", "on", "who"]);
    expect(checkDecision("approve", { on: "2026-12-17", who: "J Client", evidence: "EMAIL-1", note: "" }, "2026-12-20", "2026-12-18").on).toContain("before");
    expect(checkDecision("approve", { on: "2026-12-21", who: "J Client", evidence: "EMAIL-1", note: "" }, "2026-12-20", "2026-12-18").on).toContain("future");
    expect(checkDecision("approve", { on: "2026-12-19", who: "J Client", evidence: "EMAIL-1", note: "" }, "2026-12-20", "2026-12-18")).toEqual({});
    expect(checkDecision("reject", { on: "2026-12-19", who: "", evidence: "", note: "" }, "2026-12-20", null).note).toBeTruthy();
    expect(checkDecision("withdraw", { on: "", who: "", evidence: "", note: "No longer needed" }, "2026-12-20", null)).toEqual({});
  });
});

describe("agreed charges", () => {
  const c = (o: Partial<FeeCharge>): FeeCharge => ({ id: "c", kind: "instalment", label: "Stage 1", amount: 600, period_month: null, due_on: null, achieved_on: null, variation_id: null, status: "planned", cancel_reason: "", version: 1, draft: null, ...o });
  it("matches the charge kind to the fee basis", () => {
    expect([chargeKindFor("fixed"), chargeKindFor("retainer"), chargeKindFor("milestone"), chargeKindFor("hourly"), chargeKindFor("capped")]).toEqual(["instalment", "retainer", "milestone", null, null]);
  });
  it("a charge on a live draft or a milestone not reached can't be drafted", () => {
    expect(chargeState(c({}))).toBe("ready");
    expect(chargeState(c({ draft: { id: "d", reference: "DRAFT-0001", status: "draft" } }))).toBe("on_draft");
    expect(chargeState(c({ kind: "milestone" }))).toBe("awaiting_milestone");
    expect(chargeState(c({ kind: "milestone", achieved_on: "2026-12-01" }))).toBe("ready");
    expect(chargeState(c({ status: "cancelled" }))).toBe("cancelled");
  });
  it("totals planned charges without cancelled ones or retainers", () => {
    expect(plannedTotal([c({}), c({ amount: 400 }), c({ amount: 50, status: "cancelled" }), c({ kind: "retainer", amount: 800, period_month: "2026-11-01" })])).toBe(1000);
  });
  it("counts agreed charges in the one money calculation: 600 net, 120 VAT, 720 gross", () => {
    const d = { total_value: 0, expense_total: 0, fee_total: 600, vat_rate: 20 };
    expect(draftMoney(d)).toMatchObject({ labour: 0, fees: 600, net: 600, vat: 120, gross: 720 });
    expect(moneyProblems(d, { lines: [], expenses: [], charges: [{ amount: 600 }] })).toEqual([]);
    expect(moneyProblems(d, { lines: [], expenses: [], charges: [{ amount: 500 }] })).toHaveLength(1);
    expect(csvExportBlock(d, { lines: [], expenses: [], charges: [{ amount: 600 }] })).toContain("agreed fee charges");
    expect(draftMoney({ total_value: 630, expense_total: 165, vat_rate: 20 })).toMatchObject({ fees: 0, net: 795, vat: 159, gross: 954 });
  });
});
