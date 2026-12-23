import { describe, expect, it } from "vitest";
import { buildSnapshot, checkForm, DEFAULT_VALID_DAYS, finaliseProblems, formatHundredths, formatPence, linePence, listItems, parseHundredths, prefill, proposalFileName, proposalTotals, readContent, revisionCode,
  sameDocument, toForm, totalLabel, validityStatement, validUntil, vatStatement, type ProposalContent } from "./proposals";
import { commissionLines, newCommission, type CommissionContent, type MasterSettings } from "./commission-schedule";

const base: ProposalContent = { kind: "quotation", title: "Tender planning support", attention: "A Client", client_address: "", author_name: "Dan Thorpe", author_role: "Director", scope: "Planning support.",
  deliverables: "Tender programme\nMethod narrative", assumptions: "", exclusions: "", programme: "", issue_date: "2026-12-19", valid_days: 14,
  lines: [{ description: "Planner", kind: "time", qty: 3750, rate: 9500 }, { description: "Workshop", kind: "fixed", amount: 125000 }], vat: "add_20", vat_note: "", terms: "" };

describe("proposal money", () => {
  it("works a time line out as hours times rate, to the penny", () => {
    expect(linePence({ description: "", kind: "time", qty: 3750, rate: 9500 })).toBe(356250); // 37.5 h × £95.00 = £3,562.50
    expect(linePence({ description: "", kind: "time", qty: 333, rate: 9999 })).toBe(33297); // 3.33 h × £99.99 = £332.9667 → £332.97
    expect(linePence({ description: "", kind: "time", qty: 1, rate: 50 })).toBe(1); // half a penny rounds up
    expect(linePence({ description: "", kind: "time", qty: 1, rate: 49 })).toBe(0);
    expect(linePence({ description: "", kind: "fixed", amount: 125000 })).toBe(125000);
  });
  it("adds lines in pence and takes VAT at 20% once, on the subtotal", () => {
    expect(proposalTotals(base)).toEqual({ lines: [356250, 125000], subtotal: 481250, vat: 96250, total: 577500 });
    expect(proposalTotals({ vat: "add_20", lines: [{ description: "", kind: "fixed", amount: 3333 }, { description: "", kind: "fixed", amount: 3334 }, { description: "", kind: "fixed", amount: 1 }] }))
      .toEqual({ lines: [3333, 3334, 1], subtotal: 6668, vat: 1334, total: 8002 }); // £13.336 → £13.34
  });
  it("shows no VAT amount unless VAT at 20% is explicitly added", () => {
    expect(proposalTotals({ ...base, vat: "excluded" })).toMatchObject({ subtotal: 481250, vat: null, total: 481250 });
    expect(proposalTotals({ ...base, vat: "none" })).toMatchObject({ vat: null, total: 481250 });
    expect(totalLabel("add_20")).toBe("Total including VAT");
    expect(totalLabel("excluded")).toBe("Total excluding VAT");
    expect(vatStatement({ vat: "excluded", vat_note: "" })).toContain("exclude VAT");
    expect(vatStatement({ vat: "none", vat_note: "Client is outside the UK." })).toBe("No VAT is charged: Client is outside the UK.");
  });
  it("formats and reads pounds and pence without drift", () => {
    expect(formatPence(481250)).toBe("£4,812.50");
    expect(formatPence(5)).toBe("£0.05");
    expect(formatPence(100000000)).toBe("£1,000,000.00");
    expect(formatHundredths(3750)).toBe("37.5");
    expect(formatHundredths(800)).toBe("8");
    expect(formatHundredths(805)).toBe("8.05");
    expect(parseHundredths("1,250")).toBe(125000);
    expect(parseHundredths("£95.00")).toBe(9500);
    expect(parseHundredths("0.1")).toBe(10);
    expect(parseHundredths("19.99")).toBe(1999);
    for (const bad of ["", "abc", "1.234", "-5", "1,25", "1e3"]) expect(parseHundredths(bad)).toBeNull();
  });
});

describe("proposal dates and revisions", () => {
  it("defaults to 14 calendar days and counts weekends", () => {
    expect(DEFAULT_VALID_DAYS).toBe(14);
    expect(validUntil({ issue_date: "2026-12-19", valid_days: 14 })).toBe("2027-01-02");
    expect(validityStatement(base)).toBe("This quotation is valid for 14 calendar days from the date of issue, until 02/01/2027.");
  });
  it("letters revisions A, B … Z, AA", () => {
    expect([1, 2, 26, 27, 28, 52, 53, 702, 703].map(revisionCode)).toEqual(["A", "B", "Z", "AA", "AB", "AZ", "BA", "ZZ", "AAA"]);
  });
  it("names files so a draft can't be mistaken for an issue", () => {
    const s = buildSnapshot({ reference: "ERC-26-0556-BUI-TND", revision: "B", clientName: "Acme", consultancy: "Emerald Rock", content: base });
    expect(proposalFileName(s, false)).toBe("ERC-26-0556-BUI-TND-Quotation-Rev-B.pdf");
    expect(proposalFileName({ ...s, reference: null }, true)).toBe("DRAFT-Tender-planning-support-Quotation-not-for-issue.pdf");
  });
});

const master: MasterSettings = { grades: [], founder_rate: null, options: {}, contracts: [], services: {},
  defaults: { invoice: "last_thursday", invoice_detail: "", payment_days: 14, day_qty: 800, lunch_minutes: 60, overtime: "", mileage_pence: 55, expenses: "At cost, with receipts.", valid_days: 14, vat: "add_20" } };
const schedule: CommissionContent = { ...newCommission(master, { commencement: "2027-01-04", completion: "2027-02-12" }), total_qty: 8800, rate: 7500,
  stages: [{ label: "Stage 1", title: "Tender programme", scope: "Build the programme.", deliverable: "Programme.", grade: "", qty: 0, rate: 0 }] };
/** A draft as it is saved now: the schedule is the only source of the fee lines. */
const current: ProposalContent = { ...base, scope: "", deliverables: "", lines: commissionLines(schedule), vat_rate: 2000, commission: schedule };

describe("proposal drafts", () => {
  const today = "2026-12-19";
  it("prefills only client-facing fields from the opportunity", () => {
    const o = { title: "Station programme review", fee: 12000, delivery_start: "2027-01-04", delivery_end: "2027-03-26", scope: "INTERNAL: undercut rival", estimated_hours: 120, win_probability: 60, next_action: "Chase" };
    const c = prefill(o, { attention: "Jo Bloggs", authorName: "Dan Thorpe", today });
    expect(c).toMatchObject({ title: "Station programme review", attention: "Jo Bloggs", author_name: "Dan Thorpe", issue_date: today, valid_days: 14, scope: "", vat: "excluded",
      lines: [{ description: "Professional fee", kind: "fixed", amount: 1200000 }], programme: "Expected start 04/01/2027, expected completion 26/03/2027." });
    const all = JSON.stringify(c);
    for (const secret of ["INTERNAL", "undercut", "Chase"]) expect(all).not.toContain(secret);
    expect(Object.keys(c)).not.toEqual(expect.arrayContaining(["win_probability", "estimated_hours", "next_action"]));
  });
  it("leaves the fee line out when no fee is entered, never a zero", () => {
    expect(prefill({ title: "T", fee: null, delivery_start: null, delivery_end: null }, { attention: "", authorName: "", today }).lines).toEqual([]);
  });
  it("round-trips a draft through the form", () => {
    let n = 0;
    const r = checkForm(toForm(current, () => String(n++)));
    expect(r).toEqual({ ok: true, value: current });
    expect(proposalTotals(current)).toEqual({ lines: [15000, 645000], subtotal: 660000, vat: 132000, total: 792000 });
  });
  it("refuses a draft without the fee schedule, whatever fee lines it carries", () => {
    let n = 0;
    const r = checkForm(toForm(base, () => String(n++)));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(Object.keys(r.errors)).toEqual(["commission"]);
  });
  it("refuses a bad title, validity, VAT reason or VAT rate", () => {
    let n = 0;
    const f = toForm(current, () => String(n++));
    const r = checkForm({ ...f, title: " ", valid_days: "0", vat: "none", vat_note: "", vat_rate: "120" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(Object.keys(r.errors).sort()).toEqual(["title", "valid_days", "vat_note", "vat_rate"]);
  });
  it("takes VAT at the document's own rate, 20% unless another is entered", () => {
    let n = 0;
    const f = toForm(current, () => String(n++));
    expect(f.vat_rate).toBe("20");
    const r = checkForm({ ...f, vat_rate: "12.5" });
    expect(r.ok && r.value.vat_rate).toBe(1250);
    expect(proposalTotals({ ...current, vat_rate: 1250 })).toMatchObject({ subtotal: 660000, vat: 82500, total: 742500 });
    expect(proposalTotals({ ...current, vat_rate: 0 })).toMatchObject({ vat: 0, total: 660000 });
    expect(vatStatement({ vat: "add_20", vat_note: "", vat_rate: 1250 })).toBe("VAT is added at 12.5%.");
    expect(vatStatement({ vat: "add_20", vat_note: "" })).toBe("VAT is added at the UK standard rate of 20%.");
    expect(proposalTotals({ vat: "add_20", lines: [{ description: "", kind: "fixed", amount: 3333 }] })).toMatchObject({ vat: 667 }); // a document from before the rate could be edited
    expect(readContent({ ...current, vat_rate: 20000 })).toBeNull();
  });
  it("reads a stored draft and rejects a malformed one", () => {
    expect(readContent(JSON.parse(JSON.stringify(base)))).toEqual(base);
    expect(readContent({ ...base, lines: [{ description: "x", kind: "time", qty: 1.5, rate: 1 }] })).toBeNull();
    expect(readContent({ ...base, vat: "maybe" })).toBeNull();
  });
  it("lists what stops finalising, including a missing official reference", () => {
    expect(finaliseProblems(current, { standard: true, reference: "ERC-26-0556-BUI-TND", open: true })).toEqual([]);
    expect(finaliseProblems(current, { standard: true, reference: null, open: true })).toEqual(["No project number is reserved for this opportunity. Reserve it on the opportunity first; nothing is issued from here."]);
    expect(finaliseProblems(current, { standard: false, reference: null, open: true })).toEqual([]);
    expect(finaliseProblems({ ...current, author_name: "", commission: { ...schedule, rate: 0 } }, { standard: false, reference: null, open: false })).toHaveLength(3);
    // A draft stored before the fee schedule cannot be made final as it stands.
    expect(finaliseProblems(base, { standard: false, reference: null, open: true })).toEqual(["This draft was written before the fee schedule. Check the schedule it has been converted to above, then save it."]);
  });
  it("spots a revision that changes nothing", () => {
    const a = buildSnapshot({ reference: "R", revision: "A", clientName: "Acme", consultancy: "ERC", content: base });
    expect(sameDocument(a, { ...a, revision: "B" })).toBe(true);
    expect(sameDocument(a, buildSnapshot({ reference: "R", revision: "B", clientName: "Acme", consultancy: "ERC", content: { ...base, terms: "New" } }))).toBe(false);
  });
  it("splits list fields into items", () => {
    expect(listItems("- One\n\n• Two \n  three")).toEqual(["One", "Two", "three"]);
  });
});
