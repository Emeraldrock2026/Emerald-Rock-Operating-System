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
