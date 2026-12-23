import { describe, expect, it } from "vitest";
import { agreementGaps, allowance, combineServices, commissionLines, commissionProblems, feeSummary, invoicePhrase, mergeAgreement, mileagePence, newCommission, otherProblem, prefillFromOnboarding, rateChoices, readCommission, relabel, scheduleRows, scheduleSubtotal, STAGE0, STAGE0_LINE, termsStatements, DEFAULT_MILEAGE_PENCE, type CommissionContent, type MasterSettings } from "./commission-schedule";
import { SERVICE_CODES, SERVICE_TEMPLATES } from "./service-templates";

// Made-up master settings in the shape the database returns. The figures are the ones Dan gave on 23/12/2026.
const master: MasterSettings = {
  grades: [{ grade: "Managing Director", rate: 9900, max: null }, { grade: "Operations / Regional Director", rate: 9150, max: null }, { grade: "Forensic Planning", rate: 9200, max: 11650 }], founder_rate: 7500,
  options: { software: ["Primavera P6", "Other"] }, contracts: [], services: {},
  defaults: { invoice: "last_thursday", invoice_detail: "", payment_days: 14, day_qty: 800, lunch_minutes: 60, overtime: "Hours beyond 8 in a day are overtime, subject to the client's requirements.", mileage_pence: 55, expenses: "Other expenses are charged at cost, with receipts.", valid_days: 14, vat: "add_20" },
};
const stage = (qty: number, rate: number, title = "Programme") => ({ label: "Stage 1", title, scope: "Build the programme.", deliverable: "", grade: "", qty, rate });
const base = (over: Partial<CommissionContent> = {}): CommissionContent => ({ ...newCommission(master, { commencement: "2027-01-04", completion: "2027-02-12" }), total_qty: 8800, rate: 7500, stages: [stage(0, 0)], ...over });

describe("Stage 0 and the total hours", () => {
  it("88 hours inclusive at £75 is £6,600 excluding VAT: 2 hours of set-up and 86 of delivery", () => {
    const m = base();
    expect(allowance(m)).toEqual({ setup: 200, delivery: 8600, allocated: 0, remaining: 8600 });
    expect(commissionLines(m)).toEqual([{ description: STAGE0_LINE, kind: "time", qty: 200, rate: 7500 }, { description: "Delivery", kind: "time", qty: 8600, rate: 7500 }]);
    expect(scheduleSubtotal(m)).toBe(660000);
    expect(feeSummary(m)).toBe("88 hours inclusive at £75.00 an hour: £6,600.00 excluding VAT, being 2 hours of set-up and 86 hours of delivery.");
  });
  it("charges set-up exactly once however many services and stages there are", () => {
    const { stages } = combineServices(["TND", "PRE", "BAS"], SERVICE_TEMPLATES);
    const m = base({ services: ["TND", "PRE", "BAS"], mode: "detailed", stages: stages.map((s, i) => ({ ...s, qty: i === 0 ? 8600 : 0, rate: 7500 })) });
    const lines = commissionLines(m);
    expect(lines.filter((l) => l.description.startsWith("Stage 0"))).toHaveLength(1);
    expect(lines[0]).toMatchObject({ qty: STAGE0.qty, rate: 7500 });
    expect(lines.reduce((a, l) => a + l.qty, 0)).toBe(8800);
  });
  it("a new schedule starts at the two set-up hours with no rate assumed", () => {
    const m = newCommission(master);
    expect(m.total_qty).toBe(200); expect(m.rate).toBe(0); expect(commissionProblems(m)).toEqual(["commission_rate", "commission_dates"]);
    expect(m.dates).toEqual({ commencement: "", completion: "" });
    expect(m.terms.mileage_pence).toBe(DEFAULT_MILEAGE_PENCE);
  });
  it("the simple basis ignores stage hours and groups delivery as one subtotal", () => {
    const m = base({ stages: [stage(4000, 9900)] });
    expect(commissionLines(m)).toHaveLength(2);
    expect(scheduleRows(m).map((r) => r.qty)).toEqual([200, null, 8600]);
    expect(commissionProblems(m)).toEqual([]);
  });
  it("a detailed split with several grades must reconcile to the total before issue", () => {
    const part = base({ mode: "detailed", stages: [stage(4000, 9900), stage(2000, 7700, "Review")] });
    expect(allowance(part).remaining).toBe(2600);
    expect(commissionProblems(part)).toEqual(["commission_reconcile"]);
    expect(commissionLines(part).at(-1)).toEqual({ description: "Delivery – not yet allocated to a stage", kind: "time", qty: 2600, rate: 7500 });
    const full = base({ mode: "detailed", stages: [stage(4000, 9900), stage(4600, 7700, "Review")] });
    expect(commissionProblems(full)).toEqual([]);
    expect(scheduleSubtotal(full)).toBe(15000 + 396000 + 354200);
    expect(feeSummary(full)).toContain("at the rates shown");
    const over = base({ mode: "detailed", stages: [stage(9000, 7500)] });
    expect(commissionProblems(over)).toContain("commission_over");
  });
  it("needs the Schedule 1 dates in order and at least one described delivery stage before issue", () => {
    expect(commissionProblems(base({ dates: { commencement: "2027-01-04", completion: "" } }))).toEqual(["commission_dates"]);
    expect(commissionProblems(base({ dates: { commencement: "2027-02-12", completion: "2027-01-04" } }))).toEqual(["commission_dates_order"]);
    expect(commissionProblems(base({ stages: [] }))).toEqual(["commission_scope"]);
    expect(commissionProblems(base({ stages: [], total_qty: 200 }))).toEqual([]); // set-up only: nothing else to describe
    expect(commissionProblems(base({ mode: "detailed", stages: [stage(8600, 0)] }))).toContain("commission_stage_price");
  });
});

describe("commercial terms", () => {
  it("mileage is 55p a mile on new schedules", () => {
    expect(mileagePence(1000, 55)).toBe(5500);
    expect(mileagePence(125, 55)).toBe(688);
    expect(termsStatements(base().terms).find((t) => t.label === "Travel")?.text).toBe("Mileage is charged at 55p (£0.55) per mile.");
  });
  it("uses one invoicing phrase everywhere and never says bi-weekly", () => {
    const clause = [{ ref: "11.1", level: 1, text: "Invoices for services rendered will either be submitted for payment {{invoice_frequency}} or at such other times as the Company may decide. The final date for payment is {{payment_days}} days from the date of the invoice." }];
    const m = base({ agreement: { version: 1, clauses: clause } });
    for (const invoice of ["last_thursday", "weekly", "fortnightly", "milestone", "completion"] as const) {
      const t = { ...m.terms, invoice };
      const merged = mergeAgreement(clause, { invoice_frequency: invoicePhrase(t), payment_days: String(t.payment_days) })[0]!.text;
      expect(merged).toContain(invoicePhrase(t)); expect(merged).not.toMatch(/bi-weekly|\{\{/);
      expect(termsStatements(t)[0]!.text).toContain(invoicePhrase(t).replace(/,$/, ""));
    }
    expect(mergeAgreement(clause, {})[0]!.text).toContain("[invoice frequency]");
    expect(commissionProblems(base({ terms: { ...m.terms, invoice: "custom" } }))).toEqual(["commission_invoice"]);
    expect(agreementGaps({ ...m, agreement: { version: 1, clauses: [{ ref: "", level: 0, text: "{{client_name}} with Company number {{client_company_no}}" }] } }, { reference: "X", clientName: "Acme" })).toEqual(["[client company number]"]);
  });
  it("offers each grade, both ends of a range and the negotiated rate, and a proposal's copy never changes the master", () => {
    expect(rateChoices(master).map((c) => c.rate)).toEqual([9900, 9150, 9200, 11650, 7500]);
    const m = newCommission(master); m.rate_card[0]!.rate = 1; m.terms.mileage_pence = 60;
    expect(master.grades[0]!.rate).toBe(9900); expect(master.defaults.mileage_pence).toBe(55);
  });
  it("Other needs its detail", () => { expect(otherProblem("Other", " ")).toBeTruthy(); expect(otherProblem("Other", "Elecosoft")).toBeNull(); expect(otherProblem("Primavera P6", "")).toBeNull(); });
});

describe("service templates", () => {
  it("covers every service code with included and excluded work", () => {
    expect(SERVICE_CODES).toEqual(["TND", "PRE", "BAS", "PM", "PC", "FPL", "CLM", "RES", "AUD", "ADV", "PMO", "TRN"]);
    for (const c of SERVICE_CODES) { expect(SERVICE_TEMPLATES[c]!.included.length).toBeGreaterThan(0); expect(SERVICE_TEMPLATES[c]!.excluded.length).toBeGreaterThan(0); }
  });
  it("combines services without duplicates and reports work one includes and another excludes", () => {
    const r = combineServices(["BAS", "PM"], SERVICE_TEMPLATES);
    expect(r.stages.map((s) => s.label)).toEqual(r.stages.map((_, i) => `Stage ${i + 1}`));
    expect(new Set(r.stages.map((s) => s.title)).size).toBe(r.stages.length);
    expect(r.conflicts.map((c) => c.key).sort()).toEqual(["baseline", "progress_updates"]);
    expect(r.exclusions).not.toContain("Preparing a new baseline programme.");
    expect(combineServices(["TND"], SERVICE_TEMPLATES).conflicts).toEqual([]);
    expect(r.stages.some((s) => /^Stage 0/.test(s.label))).toBe(false);
  });
  it("renumbers after a reorder but keeps typed labels", () => {
    expect(relabel([{ ...stage(0, 0), label: "Stage 4" }, { ...stage(0, 0), label: "Option A" }]).map((s) => s.label)).toEqual(["Stage 1", "Option A"]);
  });
});

describe("stored shape and onboarding prefill", () => {
  it("round-trips and refuses totals under the set-up hours", () => {
    const m = base();
    expect(readCommission(JSON.parse(JSON.stringify(m)))).toEqual(m);
    expect(readCommission({ ...m, total_qty: 100 })).toBeNull();
  });
  it("takes only what the onboarding form holds", () => {
    const p = prefillFromOnboarding({ entity: { company_number: "87654321", registered_address: "1 High St", vat_number: "" }, contacts: [{ roles: ["primary"], name: "Pat Lee", email: "pat@acme.test" }, { roles: ["accounts", "timesheet_approver"], name: "Sam", email: "ap@acme.test" }],
      project: { location: "York", postcode: "YO1", start_date: "2027-02-01", software: "Primavera P6", contract_form: "NEC4 ECC", contract_option: "Option A", services: ["TND"] }, commercial: { po_number: "PO-1" } });
    expect(p).toMatchObject({ company_no: "87654321", registered_address: "1 High St", accounts_contact: "Sam, ap@acme.test", timesheet_approver: "Sam, ap@acme.test", po_number: "PO-1", location: "York, YO1", software: "Primavera P6", attention: "Pat Lee", start: "2027-02-01", contract_form: "NEC4 ECC", services: ["TND"] });
    expect(p.vat_no).toBeUndefined(); expect(prefillFromOnboarding(null)).toEqual({});
  });
});

describe("master service templates", () => {
  it("a business's own template replaces the starting one for new stages only, and needs every stage titled", async () => {
    const { serviceTemplates, templateKey, templateProblem } = await import("./service-templates");
    const own = { TND: { included: [{ key: "own_stage_1", title: "ERC tender review", scope: "Our way.", deliverable: "Note." }], excluded: [] } };
    const before = combineServices(["TND"], serviceTemplates({})).stages;
    const after = combineServices(["TND"], serviceTemplates(own)).stages;
    expect(after.map((s) => s.title)).toEqual(["ERC tender review"]);
    expect(before.length).toBeGreaterThan(1); // a schedule filled earlier keeps what it copied
    expect(combineServices(["BAS"], serviceTemplates(own)).stages).toEqual(combineServices(["BAS"], serviceTemplates({})).stages);
    expect(templateKey("stage", new Set(["own_stage_1"]))).toBe("own_stage_2");
    expect(templateProblem(own)).toBeNull();
    expect(templateProblem({ TND: { included: [{ key: "a", title: " ", scope: "", deliverable: "" }], excluded: [] } })).toContain("TND");
  });
});
