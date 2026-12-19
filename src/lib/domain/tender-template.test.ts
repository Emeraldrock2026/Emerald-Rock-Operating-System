import { describe, expect, it } from "vitest";
import { buildSnapshot, checkForm, finaliseProblems, formatPence, proposalTotals, readContent, sameDocument, toForm, type ProposalContent } from "./proposals";
import { DEFAULT_CLIENT_INFO, DEFAULT_EXCLUSIONS, defaultStages, ERC_WORDING, feeBasisStatement, hasPlaceholder, newTender, readTender, stepOfError, tenderHours, tenderLines, tenderProblems, type TenderContent } from "./tender-template";

const opp = { delivery_start: "2027-01-04", delivery_end: "2027-02-12", submission_deadline: "2027-02-05" } as const;
/** Dan's check: 4, 12, 48, 16 and 8 hours at £75. */
const priced = (): TenderContent => {
  const t = newTender(opp);
  [4, 12, 48, 16, 8].forEach((h, i) => { t.stages[i]!.qty = h * 100; t.stages[i]!.rate = 7500; t.stages[i]!.resource = "Senior Planner"; });
  return { ...t, project_summary: "A new teaching block.", return_time: "12:00", key_reviews: "Initial tender planning meeting – 06/01/2027" };
};
const doc = (tender: TenderContent): ProposalContent => ({ kind: "proposal", title: "Tender planning", attention: "", client_address: "", author_name: "Daniel Thorpe", author_role: "", scope: "", deliverables: "", assumptions: "", exclusions: "",
  programme: "", issue_date: "2026-12-19", valid_days: 14, lines: tenderLines(tender), vat: "excluded", vat_note: "", terms: "", tender });
let n = 0; const key = () => `k${n++}`;

describe("ERC tender planning template", () => {
  it("totals 4 + 12 + 48 + 16 + 8 hours at £75 as 88 hours and £6,600.00 excluding VAT and expenses", () => {
    const c = doc(priced());
    expect(tenderHours(c.tender!)).toBe(8800);
    expect(proposalTotals(c)).toEqual({ lines: [30000, 90000, 360000, 120000, 60000], subtotal: 660000, vat: null, total: 660000 });
    expect(formatPence(proposalTotals(c).subtotal)).toBe("£6,600.00");
    expect(proposalTotals({ ...c, vat: "add_20" })).toMatchObject({ vat: 132000, total: 792000 });
  });
  it("makes the stages the only source of the fee lines", () => {
    const t = priced();
    t.stages[3]!.included = false;
    const lines = tenderLines(t);
    expect(lines.map((l) => l.description)).toEqual(["Stage 0 – Project setup and contractual engagement (Senior Planner)", "Stage 1 – Tender Review & Planning Strategy (Senior Planner)", "Stage 2 – Tender Programme Development (Senior Planner)", "Stage 4 – Final Tender Deliverables (Senior Planner)"]);
    expect(proposalTotals({ lines, vat: "excluded" }).subtotal).toBe(540000);
    // Whatever manual lines the form still holds are ignored once the template is in use.
    const form = toForm(doc(priced()), key);
    form.lines = [{ key: "x", description: "Old line", kind: "fixed", qty: "", rate: "", amount: "99999" }];
    form.tender!.stages[2]!.qty = "40";
    const r = checkForm(form);
    expect(r.ok && r.value.lines.length).toBe(5);
    expect(r.ok && proposalTotals(r.value).subtotal).toBe(600000);
  });
  it("never starts with hours, rates, a client or a project filled in", () => {
    const t = newTender({ delivery_start: null, delivery_end: null, submission_deadline: null });
    expect(t.stages.map((s) => [s.qty, s.rate, s.resource])).toEqual(Array(5).fill([0, 0, ""]));
    expect([t.project_summary, t.end_client, t.timesheet_contact, t.invoice_contact, t.agreement, t.facilities, t.insurance, t.commencement, t.return_date]).toEqual(Array(9).fill(""));
    expect(JSON.stringify(t)).not.toMatch(/York|Pinderfields|the the/i);
    expect(t.stages.map((s) => s.label)).toEqual(["Stage 0", "Stage 1", "Stage 2", "Stage 3", "Stage 4"]);
    expect(t.extras.every((x) => !x.included)).toBe(true);
    expect(t.client_info.map((x) => x.text)).toEqual(DEFAULT_CLIENT_INFO);
    expect(t.exclusions.map((x) => x.text)).toEqual(DEFAULT_EXCLUSIONS);
  });
  it("offers ERC's wording exactly and carries the opportunity's dates", () => {
    const t = newTender(opp);
    expect(t.hours_of_work).toBe(ERC_WORDING.hours_of_work);
    expect(t.disbursements).toBe("Travel will be charged at 55p per mile. Other expenses, such as train fares, tolls, parking, hotel accommodation and subsistence, will be charged at cost, with receipts provided.");
    expect(t.payment_terms).toContain("The final date for payment is 14 days from the date of the invoice");
    expect([t.commencement, t.completion, t.return_date]).toEqual(["2027-01-04", "2027-02-12", "2027-02-05"]);
  });
  it("tells an estimated allowance from a fixed fee", () => {
    const e = feeBasisStatement("estimate", "Emerald Rock Consultancy Ltd");
    expect(e).toContain("actual hours worked at the agreed rates");
    expect(e).toContain("Emerald Rock Consultancy Ltd will notify the client before the allowance is forecast to be exceeded");
    expect(e).toContain("material change will be agreed before additional work");
    expect(feeBasisStatement("fixed", "X")).toMatch(/^The fee is fixed/);
  });
  it("is ready when everything required is in", () => {
    const c = doc(priced());
    expect(tenderProblems(c.tender!, c)).toEqual([]);
    expect(finaliseProblems(c, { standard: true, reference: "ERC-26-0561-EDU-TND", open: true })).toEqual([]);
    expect(finaliseProblems(c, { standard: true, reference: null, open: true })).toHaveLength(1);
  });
  it("catches missing inputs, stale prices on left-out stages and unresolved placeholders", () => {
    const t = priced();
    t.stages[1]!.included = false; // still priced
    t.stages[2]!.qty = 0;
    t.stages[4]!.title = "";
    const c = doc({ ...t, commencement: "", project_summary: "", payment_terms: "", return_time: "", key_reviews: "Final review – [ date ]" });
    const found = tenderProblems(c.tender!, c);
    expect(found.map((p) => p.step)).toEqual([0, 0, 1, 1, 3, 3, 2, 5]);
    expect(found.map((p) => p.text).join(" ")).toMatch(/commencement.*payment terms.*project summary.*return date and time.*Stage 1 is left out but still has hours or a rate.*Stage 2 is included but has no hours.*Stage 4 needs a title.*placeholder/);
    expect(tenderProblems(doc({ ...priced(), completion: "2027-01-01" }).tender!, {})[0]?.text).toBe("Completion can't be before commencement.");
    const none = priced(); none.stages.forEach((s) => { s.included = false; s.qty = 0; s.rate = 0; });
    expect(tenderProblems(none, {}).map((p) => p.text)).toEqual(["Include at least one stage."]);
    expect(hasPlaceholder({ a: ["Return [Time]"] })).toBe(true);
    expect(hasPlaceholder({ a: "[TIME]", b: 1 })).toBe(true);
    expect(hasPlaceholder(doc(priced()))).toBe(false);
    expect(hasPlaceholder(doc({ ...priced(), key_reviews: "x" , timeline: "Issue on [Date]" }))).toBe(true);
    expect(newTender(opp).key_reviews).toContain("[Date]"); // the starting text must be resolved before finalising
  });
  it("survives save and reload unchanged, and reads nothing malformed", () => {
    const c = doc(priced());
    const again = readContent(JSON.parse(JSON.stringify(c)));
    expect(again).toEqual(c);
    const round = checkForm(toForm(c, key));
    expect(round.ok && round.value).toEqual(c);
    const snap = (content: ProposalContent) => buildSnapshot({ reference: "R", revision: "A", clientName: "C", consultancy: "E", content });
    expect(sameDocument(snap(c), snap(again!))).toBe(true);
    const changed = priced(); changed.exclusions[0]!.included = false;
    expect(sameDocument(snap(c), snap(doc(changed)))).toBe(false);
    expect(readTender({ ...c.tender, stages: [{ included: true, qty: -1, rate: 1 }] })).toBeNull();
    expect(readTender({ ...c.tender, fee_basis: "free" })).toBeNull();
    expect(readContent({ ...c, tender: { fee_basis: "estimate" } })).toBeNull();
    expect(readContent({ ...c, tender: undefined })?.tender).toBeUndefined(); // the general path has no template key at all
  });
  it("refuses bad dates, times and amounts, and drops empty list items", () => {
    const f = toForm(doc(priced()), key);
    f.tender!.return_time = "25:00"; f.tender!.stages[0]!.qty = "four"; f.tender!.stages[1]!.rate = "75.123"; f.tender!.client_info.push({ key: "n", included: true, text: "   " });
    const r = checkForm(f);
    expect(r.ok).toBe(false);
    expect(!r.ok && Object.keys(r.errors).sort()).toEqual(["tender.return_time", "tender.stage.0.qty", "tender.stage.1.rate"]);
    f.tender!.return_time = "09:30"; f.tender!.stages[0]!.qty = "4"; f.tender!.stages[1]!.rate = "75";
    const ok = checkForm(f);
    expect(ok.ok && ok.value.tender!.client_info).toHaveLength(DEFAULT_CLIENT_INFO.length);
  });
  it("sends each error to the step that holds its box", () => {
    expect(["title", "tender.payment_terms", "tender.return_time", "tender.stage.2.actions", "tender.extras.1", "tender.stage.2.rate", "vat_note", "tender.exclusions.0", "tender.agreement"].map(stepOfError)).toEqual([0, 0, 1, 2, 2, 3, 3, 4, 4]);
  });
  it("keeps the stage wording as issued, with the client only ever called the client", () => {
    const s = defaultStages();
    expect(s[0]!.deliverables).toBe("Fee Proposal and confirmation of scope, programme requirements and tender deliverables.");
    expect(s[2]!.actions).toContain("Develop a fully logic-linked tender programme incorporating, where applicable:");
    expect(s[3]!.deliverables).toContain("collaborative review with the client tender team");
    expect(s[4]!.objective).toBe("Finalisation and issue of the agreed tender planning deliverables.");
  });
});

describe("placeholders in text that is not printed", () => {
  it("does not block a template document over [Date] left in the hidden general text, but still blocks on a printed field", async () => {
    const { printedText } = await import("./proposals");
    const t = newTender({ delivery_start: "2027-01-04", delivery_end: "2027-02-12", submission_deadline: "2027-02-05" });
    t.stages.forEach((s) => { s.qty = 400; s.rate = 7500; });
    const tender = { ...t, project_summary: "A block.", return_time: "12:00", key_reviews: "" };
    const c: ProposalContent = { kind: "proposal", title: "Tender planning", attention: "", client_address: "", author_name: "D", author_role: "", scope: "Start on [Date]", deliverables: "", assumptions: "", exclusions: "", programme: "",
      issue_date: "2026-12-19", valid_days: 14, lines: tenderLines(tender), vat: "excluded", vat_note: "", terms: "Sign by [Time]", tender };
    expect(finaliseProblems(c, { standard: false, reference: null, open: true })).toEqual([]);
    expect(tenderProblems(tender, printedText({ ...c, title: "Tender [Date]" })).map((p) => p.step)).toEqual([5]);
    // Left-out stages and list items, and a VAT reason that isn't printed, don't block either; included ones do.
    const off = { ...tender, stages: tender.stages.map((x, i) => (i === 4 ? { ...x, included: false, qty: 0, rate: 0, actions: "Issue on [Date]" } : x)), extras: [{ included: false, text: "Report by [Date]" }] };
    expect(finaliseProblems({ ...c, tender: off, lines: tenderLines(off), vat_note: "[Time]" }, { standard: false, reference: null, open: true })).toEqual([]);
    const on = { ...off, extras: [{ included: true, text: "Report by [Date]" }] };
    expect(tenderProblems(on, printedText({ ...c, tender: on })).map((p) => p.step)).toEqual([5]);
    const res = { ...tender, stages: tender.stages.map((x, i) => (i === 0 ? { ...x, resource: "[Date]" } : x)) }; // the resource is printed on the fee line
    expect(tenderProblems(res, printedText({ ...c, tender: res })).map((p) => p.step)).toEqual([5]);
  });
});
