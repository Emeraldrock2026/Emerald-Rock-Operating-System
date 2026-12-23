import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { buildSnapshot, type ProposalContent } from "@/lib/domain/proposals";
import { buildProposalPdf, PAGE } from "./proposal-pdf";

const brand = { colour: "#2F8C6C", logo: null };
const words = (n: number, w = "programme") => Array.from({ length: n }, (_, i) => `${w}${i % 7}`).join(" ");
const content: ProposalContent = { kind: "proposal", title: "York Central – Plots E1–E3: tender planning and “baseline” programme support for the main works", attention: "Jo Bloggs", client_address: "1 Station Road\nYork\nYO1 1AA",
  author_name: "Daniel Thorpe", author_role: "Director", scope: `${words(500)}\n\n${words(300)}`, deliverables: Array.from({ length: 25 }, (_, i) => `Deliverable ${i + 1} ${words(18)}`).join("\n"),
  assumptions: "Information is issued on time\nOne round of comments", exclusions: "Site attendance\nExpert witness work", programme: "Expected start 04/01/2027.", issue_date: "2026-12-19", valid_days: 14,
  lines: Array.from({ length: 40 }, (_, i) => (i % 2 ? { description: `Fixed item ${i} ${words(30)}`, kind: "fixed" as const, amount: 125000 + i } : { description: `Planner time ${i}`, kind: "time" as const, qty: 3750, rate: 9500 })),
  vat: "add_20", vat_note: "", terms: words(1100, "term") };
const snap = (over: Partial<Parameters<typeof buildSnapshot>[0]> = {}) => buildSnapshot({ reference: "ERC-26-0556-BUI-TND", revision: "B", clientName: "Acme Developments (Northern) Limited", consultancy: "Emerald Rock Consultancy Ltd", content, ...over });

describe("proposal PDF", () => {
  it("paginates long content on A4 with nothing outside the margins", async () => {
    const pdf = await buildProposalPdf(snap(), { draft: false, brand });
    const doc = await PDFDocument.load(pdf.bytes);
    expect(doc.getPageCount()).toBe(pdf.pages);
    expect(pdf.pages).toBeGreaterThan(4);
    for (const p of doc.getPages()) expect([Math.round(p.getWidth()), Math.round(p.getHeight())]).toEqual([595, 842]);
    for (const d of pdf.drawn) {
      expect(d.x, d.text).toBeGreaterThanOrEqual(PAGE.margin - 0.01);
      expect(d.x + d.width, d.text).toBeLessThanOrEqual(PAGE.width - PAGE.margin + 0.01);
      expect(d.y, d.text).toBeGreaterThanOrEqual(30);
      expect(d.y + d.size, d.text).toBeLessThanOrEqual(PAGE.height);
    }
    // Body text never runs into the footer.
    for (const d of pdf.drawn.filter((x) => !/^Page \d+ of \d+$/.test(x.text) && x.y < 50)) expect(["ERC-26-0556-BUI-TND  ·  Rev B", "Emerald Rock Consultancy Ltd"]).toContain(d.text);
  });
  it("puts the full reference, revision and page number on every page of a final copy, with no draft mark", async () => {
    const pdf = await buildProposalPdf(snap(), { draft: false, brand });
    for (let p = 1; p <= pdf.pages; p++) {
      const texts = pdf.drawn.filter((d) => d.page === p).map((d) => d.text);
      expect(texts).toContain("ERC-26-0556-BUI-TND  ·  Rev B");
      expect(texts).toContain(`Page ${p} of ${pdf.pages}`);
    }
    const all = pdf.drawn.map((d) => d.text).join("\n");
    expect(all).not.toMatch(/draft/i);
    for (const t of ["Acme Developments (Northern) Limited", "Emerald Rock Consultancy Ltd", "Daniel Thorpe", "19/12/2026", "02/01/2027", "37.5 h × £95.00", "VAT at 20%", "Total including VAT", "Rev B"]) expect(all).toContain(t);
    expect(all).toContain("York Central – Plots E1–E3");
  });
  it("prints the totals it was given, in pounds and pence", async () => {
    const s = snap({ content: { ...content, lines: [{ description: "Planner", kind: "time", qty: 3750, rate: 9500 }, { description: "Workshop", kind: "fixed", amount: 125000 }] } });
    const all = (await buildProposalPdf(s, { draft: false, brand })).drawn.map((d) => d.text);
    for (const t of ["£3,562.50", "£1,250.00", "£4,812.50", "£962.50", "£5,775.00"]) expect(all).toContain(t);
  });
  it("marks every page of a draft and says when no reference is reserved", async () => {
    const pdf = await buildProposalPdf(snap({ reference: null, revision: "A" }), { draft: true, brand });
    for (let p = 1; p <= pdf.pages; p++) {
      const texts = pdf.drawn.filter((d) => d.page === p).map((d) => d.text);
      expect(texts).toContain("DRAFT PREVIEW  -  NOT FOR ISSUE  -  NOT AN OFFER");
      expect(texts).toContain("DRAFT - not for issue");
    }
    const all = pdf.drawn.map((d) => d.text).join("\n");
    expect(all).toContain("Reference not yet reserved");
    expect(all).not.toContain("Rev A");
  });
  it("states the VAT treatment when no VAT amount is shown", async () => {
    const s = snap({ content: { ...content, lines: content.lines.slice(0, 2), vat: "none", vat_note: "The client is established outside the UK." } });
    const all = (await buildProposalPdf(s, { draft: false, brand })).drawn.map((d) => d.text).join(" ");
    expect(all).toContain("No VAT is charged: The client is established outside the UK.");
    expect(all).not.toContain("VAT at 20%");
  });
  it("copes with characters the built-in fonts can't draw", async () => {
    const s = snap({ content: { ...content, title: "Ελληνικά 🚧 tender – café", lines: content.lines.slice(0, 1), scope: "Tab\there\r\nnext line 中文", terms: "", deliverables: "" } });
    const pdf = await buildProposalPdf(s, { draft: false, brand });
    expect(pdf.pages).toBeGreaterThan(0);
    expect(pdf.drawn.map((d) => d.text).join(" ")).toContain("tender – café");
  });
});

describe("proposal PDF with the fee schedule", () => {
  it("prints one schedule with set-up once, the fee summary, 55p mileage, the chosen invoicing schedule and the merged agreement", async () => {
    const { commissionLines, newCommission } = await import("@/lib/domain/commission-schedule");
    const master = { grades: [{ grade: "Test grade", rate: 9900, max: null }, { grade: "Range grade", rate: 9200, max: 11650 }], founder_rate: 7500, options: {}, contracts: [], services: {},
      defaults: { invoice: "last_thursday" as const, invoice_detail: "", payment_days: 14, day_qty: 800, lunch_minutes: 60, overtime: "Hours beyond 8 in a day are overtime.", mileage_pence: 55, expenses: "At cost, with receipts.", valid_days: 14, vat: "add_20" as const } };
    const commission = { ...newCommission(master, { commencement: "2027-01-04", completion: "2027-02-12" }), total_qty: 8800, rate: 7500, services: ["TND"], stages: [{ label: "Stage 1", title: "Tender programme", scope: "Build the programme.", deliverable: "Programme in native and PDF.", grade: "", qty: 0, rate: 0 }],
      client: { ...newCommission(master).client, company_no: "87654321", registered_address: "1 High Street\nYork" },
      agreement: { version: 1, clauses: [{ ref: "", level: 0, text: "EMERALD ROCK PROJECT NUMBER: {{project_number}}" }, { ref: "", level: 0, text: "{{client_name}}, Company number {{client_company_no}}, whose registered office is {{client_address}}" }, { ref: "11", level: 0, text: "COMPENSATION" },
        { ref: "11.1", level: 1, text: "Invoices for services rendered will either be submitted for payment {{invoice_frequency}} or at such other times as the Company may decide. The final date for payment is {{payment_days}} days from the date of the invoice." }] } };
    const c: ProposalContent = { ...content, scope: "A new teaching block.", deliverables: "", programme: "", terms: "", lines: commissionLines(commission), commission };
    const pdf = await buildProposalPdf(snap({ content: c }), { draft: true, brand });
    const text = pdf.drawn.map((d) => d.text).join(" ");
    expect(pdf.drawn.filter((d) => d.text.startsWith("Stage 0 – Contractual engagement and project set-up"))).toHaveLength(1);
    expect(text).toContain("88 hours inclusive at £75.00 an hour: £6,600.00 excluding VAT, being 2 hours of set-up and 86 hours of delivery.");
    expect(text).toContain("£7,920.00");
    // Schedule 1 holds dates, scope, deliverables and fee together, once.
    for (const once of ["SCHEDULE 1 – SERVICES, DATES AND FEE", "04/01/2027", "12/02/2027", "Build the programme.", "Deliverable: Programme in native and PDF.", "A new teaching block."]) expect(text.split(once)).toHaveLength(2);
    for (const gone of ["SCOPE OF SERVICES", "ESTIMATE OF FEE", "CONTRACT CONFIRMATION NOTE"]) expect(text).not.toContain(gone);
    expect(text).toContain("VAT at 20%");
    const reduced = await buildProposalPdf(snap({ content: { ...c, vat_rate: 1250 } }), { draft: true, brand });
    const rt = reduced.drawn.map((d) => d.text).join(" ");
    expect(rt).toContain("VAT at 12.5%"); expect(rt).toContain("£825.00"); expect(rt).toContain("£7,425.00"); expect(rt).toContain("VAT is added at 12.5%.");
    expect(text).toContain("Mileage is charged at 55p (£0.55) per mile.");
    expect(text).toContain("an 8-hour working day");
    const heading = pdf.drawn.find((d) => d.text === "CONSULTANCY AGREEMENT")!;
    const firstClause = pdf.drawn.find((d) => d.text.startsWith("EMERALD ROCK PROJECT NUMBER:"))!;
    expect(firstClause.page).toBe(heading.page);
    expect(text).toContain("£92.00 to £116.50 an hour");
    expect(text).toMatch(/submitted for payment monthly, on the last Thursday of each month, or at such other/);
    expect(text).toContain("EMERALD ROCK PROJECT NUMBER: ERC-26-0556-BUI-TND");
    expect(text).toContain("Company number 87654321, whose registered office is 1 High Street, York");
    expect(text).not.toMatch(/bi-weekly|\{\{/);
    for (const d of pdf.drawn) { expect(d.x).toBeGreaterThanOrEqual(PAGE.margin - 0.5); expect(d.x + d.width).toBeLessThanOrEqual(PAGE.width - PAGE.margin + 0.5); }
  });
});
