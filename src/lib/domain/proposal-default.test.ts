import { describe, expect, it } from "vitest";
import { allowance, commissionLines, commissionProblems, invoicePhrase, STAGE0_LINE, type MasterSettings } from "./commission-schedule";
import { withSchedule } from "./proposal-default";
import { checkForm, finaliseProblems, prefill, proposalTotals, readContent, toForm, type ProposalContent } from "./proposals";
import { readTender, type TenderContent } from "./tender-template";

// Made-up settings and drafts. No rate card or agreement wording lives in app code.
const master: MasterSettings = { grades: [{ grade: "Test grade", rate: 9900, max: null }], founder_rate: 7500, options: {}, contracts: [], services: {},
  defaults: { invoice: "last_thursday", invoice_detail: "", payment_days: 14, day_qty: 800, lunch_minutes: 60, overtime: "", mileage_pence: 55, expenses: "At cost, with receipts.", valid_days: 14, vat: "add_20" } };
const opp = { title: "Tender planning", fee: 6600, delivery_start: "2027-01-04", delivery_end: "2027-02-12" } as const;
let n = 0; const key = () => `k${n++}`;
const general: ProposalContent = { kind: "proposal", title: "Tender planning", attention: "", client_address: "", author_name: "Daniel Thorpe", author_role: "", scope: "Planning support.", deliverables: "Programme", assumptions: "", exclusions: "",
  programme: "", issue_date: "2026-12-19", valid_days: 14, lines: [], vat: "excluded", vat_note: "", terms: "" };
const st = (label: string, title: string, qty: number, included = true) => ({ included, label, title, objective: `${title} objective.`, actions: `${title} actions.`, deliverables: `${title} output.`, resource: "", qty: qty * 100, rate: 7500 });
/** An earlier guided tender draft: Dan's check of 4, 12, 48, 16 and 8 hours at £75, with its own four-hour Stage 0 and the old payment wording. */
const tender: TenderContent = { timesheet_contact: "Site lead", invoice_contact: "Accounts", hours_of_work: "8-hour day.", disbursements: "Travel will be charged at 45p per mile.", payment_terms: "Invoices will be submitted bi-weekly.",
  facilities: "", insurance: "", introduction: "", project_summary: "A new teaching block.", procurement_route: "Two stage", form_of_contract: "JCT", end_client: "", key_reviews: "Workshop – 11/01/2027", fee_note: "", timeline: "", agreement: "Old pasted clause.",
  commencement: "2027-01-11", completion: "2027-02-05", return_date: "2027-02-05", return_time: "12:00", fee_basis: "estimate",
  stages: [st("Stage 0", "Project setup and contractual engagement", 4), st("Stage 1", "Review", 12), st("Stage 2", "Programme", 48), st("Stage 3", "Assurance", 16), st("Stage 4", "Final issue", 8), st("Stage 5", "Left out", 0, false)],
  extras: [{ included: true, text: "Site visit report" }, { included: false, text: "Risk inputs" }], client_info: [{ included: true, text: "The tender pack." }], exclusions: [{ included: true, text: "4D modelling." }, { included: false, text: "Surveys." }] };

describe("every proposal starts from the fee schedule", () => {
  it("a new draft has the schedule with set-up once, 55p mileage, last-Thursday monthly invoices and the enquiry's dates, and assumes no hours or rate", () => {
    const { content, notes } = withSchedule(prefill(opp, { attention: "", authorName: "Daniel Thorpe", today: "2026-12-19" }), master, opp, true);
    const m = content.commission!;
    expect(notes).toEqual([]);
    expect(commissionLines(m)).toEqual([{ description: STAGE0_LINE, kind: "time", qty: 200, rate: 0 }]);
    expect(m.total_qty).toBe(200); expect(m.rate).toBe(0);
    expect(m.terms.mileage_pence).toBe(55); expect(m.terms.invoice).toBe("last_thursday"); expect(invoicePhrase(m.terms)).toBe("monthly, on the last Thursday of each month,");
    expect(m.dates).toEqual({ commencement: "2027-01-04", completion: "2027-02-12" });
    expect(content.vat).toBe("add_20"); expect(content.valid_days).toBe(14);
    expect(content.lines).toEqual([]); // the enquiry's fee is not turned into a fee line
    const r = checkForm(toForm(content, key));
    expect(r.ok && r.value.lines).toEqual(commissionLines(m));
    expect(r.ok && r.value.vat_rate).toBe(2000);
  });
  it("leaves a draft that already has the schedule exactly as it is", () => {
    const first = withSchedule(general, master, opp, true).content;
    expect(withSchedule(first, master, opp, false)).toEqual({ content: first, notes: [] });
  });
});

describe("drafts written before the fee schedule", () => {
  it("converts the guided tender draft: its own Stage 0 becomes the fixed two hours, the total stays 88 and the difference must be reconciled", () => {
    const stored = readContent(JSON.parse(JSON.stringify({ ...general, tender })))!;
    const { content, notes } = withSchedule(stored, master, opp, false);
    const m = content.commission!;
    expect(content.tender).toBeUndefined();
    expect(m.total_qty).toBe(8800); expect(m.rate).toBe(7500); expect(m.mode).toBe("detailed");
    expect(m.stages.map((s) => [s.label, s.qty])).toEqual([["Stage 1", 1200], ["Stage 2", 4800], ["Stage 3", 1600], ["Stage 4", 800]]);
    expect(allowance(m)).toEqual({ setup: 200, delivery: 8600, allocated: 8400, remaining: 200 });
    expect(commissionLines(m).filter((l) => l.description.startsWith("Stage 0"))).toEqual([{ description: STAGE0_LINE, kind: "time", qty: 200, rate: 7500 }]);
    expect(commissionProblems(m)).toEqual(["commission_reconcile"]);
    expect(proposalTotals({ ...content, lines: commissionLines(m) }).subtotal).toBe(660000);
    expect(m.dates).toEqual({ commencement: "2027-01-11", completion: "2027-02-05" });
    expect(m.terms.mileage_pence).toBe(55); expect(m.terms.invoice).toBe("last_thursday");
    expect(m.client.timesheet_approver).toBe("Site lead"); expect(m.contract.form).toBe("JCT");
    expect(content.scope).toBe("A new teaching block."); expect(content.exclusions).toBe("4D modelling."); expect(content.deliverables).toBe("Site visit report");
    expect(content.assumptions).toContain("Client to provide: The tender pack."); expect(content.assumptions).toContain("Tender return: 05/02/2027 at 12:00");
    const all = JSON.stringify(content);
    for (const gone of ["bi-weekly", "45p", "Left out", "Surveys.", "Risk inputs", "Old pasted clause."]) expect(all).not.toContain(gone);
    expect(notes.join(" ")).toMatch(/Stage 0 \(4 h\) is replaced by the fixed two-hour set-up/);
    expect(m.agreement).toBeUndefined();
  });
  it("converts a manual draft without inventing hours: time lines give the total, fixed amounts are listed for the person and not carried", () => {
    const manual: ProposalContent = { ...general, lines: [{ description: "Planner", kind: "time", qty: 4000, rate: 9500 }, { description: "Workshop", kind: "fixed", amount: 125000 }] };
    const { content, notes } = withSchedule(manual, master, opp, false);
    expect(content.commission!.total_qty).toBe(4000); expect(content.commission!.rate).toBe(9500); expect(content.commission!.stages).toEqual([]);
    expect(content.lines).toEqual([]);
    expect(notes[0]).toContain("Planner £3,800.00; Workshop £1,250.00");
    const mixed = withSchedule({ ...manual, lines: [{ description: "A", kind: "time", qty: 1000, rate: 9500 }, { description: "B", kind: "time", qty: 1000, rate: 7700 }] }, master, opp, false).content.commission!;
    expect(mixed.rate).toBe(0); // two rates: none is chosen for the person
    expect(withSchedule(general, master, opp, false).content.commission!.total_qty).toBe(200);
  });
  it("an unconverted stored draft cannot be made final, and a malformed tender draft is not read", () => {
    expect(finaliseProblems({ ...general, tender }, { standard: false, reference: null, open: true })).toHaveLength(1);
    expect(readTender({ ...tender, fee_basis: "guess" })).toBeNull();
    expect(readTender({ ...tender, stages: [{ ...tender.stages[0], qty: 1.5 }] })).toBeNull();
    expect(readContent({ ...general, tender: { stages: "x" } })).toBeNull();
  });
});
