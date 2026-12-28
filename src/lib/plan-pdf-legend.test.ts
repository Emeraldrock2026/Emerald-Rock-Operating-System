import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { buildPlanPdf, PLAN_STRAPLINE } from "./plan-pdf";
import { emptyContent, readContent, type PlanContent } from "./domain/plan/content";
import { addLegendItem, MAX_LEGEND_PRINTED } from "./domain/plan/legend";
import { newActivity } from "./domain/plan/ops";

interface Item { text: string; x: number; y: number; size: number }
interface Rect { x: number; y: number; w: number; h: number; colour: number[] | null }
interface Page { width: number; height: number; items: Item[]; rects: Rect[] }
const extract = (bytes: Uint8Array): Page[] => JSON.parse(execFileSync("python3", ["tests/pdf/plan_extract.py"], { input: bytes, maxBuffer: 40_000_000 }).toString());
const rgb = (k: string) => [1, 3, 5].map((o) => parseInt(k.slice(o, o + 2), 16) / 255);
/** The legend swatch drawn just left of a label, read from the page's drawing commands. */
const swatch = (p: Page, label: Item) => p.rects.filter((r) => Math.abs(r.w - 17) < 0.01 && Math.abs(r.h - 9) < 0.01 && Math.abs(r.x - (label.x - 24)) < 0.01 && Math.abs(r.y - (label.y - 1)) < 0.01);
const find = (p: Page, text: string) => p.items.filter((t) => t.text === text);
const base = (): PlanContent => ({ ...emptyContent("2026-12-14"), title: "Legend Regression", hidden: ["responsibility", "colour"], activities: [
  newActivity("a", "2026-12-14", { name: "Prepare", duration: 3, responsibility: "ERC", colour: "#08765E" }),
  newActivity("b", "2026-12-14", { name: "Review", duration: 2, preds: ["a"], responsibility: "Client", colour: "#2B6CB0" }),
  newActivity("m", "2026-12-14", { name: "Issued", kind: "milestone", preds: ["b"], colour: "#08765E" })] });
const add = (c: PlanContent, colour: string, label: string) => { const r = addLegendItem(c, colour, label); expect(r.problem).toBeNull(); return r.content; };

describe("Plan legend in actual PDF bytes", () => {
  for (const page of ["A4", "A3"] as const) {
    it(`${page}: an added, unused colour prints with its own swatch; a matching colour prints once; stale labels do not`, async () => {
      let c: PlanContent = { ...base(), page, legend: { "#FF00FF": "Stale Wording" } };
      c = add(add(c, "#b7791f", "Client Review"), "#08765e", "ERC Team");
      const out = await buildPlanPdf(c), p = extract(out.bytes)[0]!;
      expect(out.legend.flat().map((e) => e.label)).toEqual(["ERC Team", "Client", "Client Review", "Milestone"]);
      for (const [label, colour] of [["ERC Team", "#08765E"], ["Client", "#2B6CB0"], ["Client Review", "#B7791F"]] as const) {
        const items = find(p, label).filter((t) => t.y < 110);
        expect(items).toHaveLength(1);
        const s = swatch(p, items[0]!);
        expect(s).toHaveLength(1);
        s[0]!.colour!.forEach((v, j) => expect(v).toBeCloseTo(rgb(colour)[j]!, 6));
      }
      expect(find(p, "ERC")).toHaveLength(0);
      expect(find(p, "Stale Wording")).toHaveLength(0);
      // The bars keep their own colours: the legend never recolours an activity.
      expect(out.text[0]).toContain("Prepare");
    });
    it(`${page}: a programme with no activities still prints its added legend`, async () => {
      const c = add({ ...emptyContent("2026-12-14"), page }, "#6B46C1", "Design Team");
      const out = await buildPlanPdf(c), p = extract(out.bytes)[0]!;
      expect(out.pages).toBe(1);
      const label = find(p, "Design Team");
      expect(label).toHaveLength(1);
      expect(swatch(p, label[0]!)).toHaveLength(1);
      expect(find(p, "No activities yet.")).toHaveLength(1);
    });
    it(`${page}: a long legend wraps, repeats on every page and never meets the table, notes, calendar key or pillars`, async () => {
      let c: PlanContent = { ...base(), page, scale: "day", notes: Array.from({ length: 40 }, (_, i) => `Assumption ${i + 1} about access, inputs and approvals.`).join(" "),
        activities: Array.from({ length: 70 }, (_, i) => newActivity(String(i), "2026-12-14", { name: `Task ${i + 1}`, duration: 1, colour: i % 2 ? "#08765E" : "#2B6CB0", responsibility: i % 2 ? "ERC" : "Client" })) };
      for (let i = 0; i < 24; i++) c = add(c, `#10${(i * 9 + 16).toString(16).padStart(2, "0")}80`, `Workstream ${String(i + 1).padStart(2, "0")} With A Longer Name`);
      const out = await buildPlanPdf(c), pages = extract(out.bytes), right = pages[0]!.width - 30;
      expect(pages.length).toBeGreaterThan(1);
      expect(out.legend.length).toBeGreaterThan(2);
      expect(out.legend.flat()).toHaveLength(26);
      for (const line of out.legend) {
        for (const [i, e] of line.entries()) { expect(e.x).toBeGreaterThanOrEqual(30); expect(e.x + e.width).toBeLessThanOrEqual(right + 0.01); if (i) expect(e.x).toBeGreaterThanOrEqual(line[i - 1]!.x + line[i - 1]!.width + 10); }
      }
      expect(out.rowsPerPage.reduce((a, b) => a + b, 0)).toBe(70);
      for (const [n, p] of pages.entries()) {
        const last = n === pages.length - 1;
        const labels = out.legend.flat().map((e) => { const hit = find(p, e.label).filter((t) => Math.abs(t.x - (e.x + 24)) < 0.01); expect(hit, `${e.label} on page ${n + 1}`).toHaveLength(1); return hit[0]!; });
        const legendTop = Math.max(...labels.map((t) => t.y)), legendBottom = Math.min(...labels.map((t) => t.y));
        // Every legend line sits on its own baseline, a readable distance apart.
        const lines = [...new Set(labels.map((t) => Math.round(t.y * 10) / 10))].sort((a, b) => b - a);
        expect(lines).toHaveLength(out.legend.length);
        lines.slice(1).forEach((y, i) => expect(lines[i]! - y).toBeGreaterThanOrEqual(12.9));
        // Table rows end clear above the legend.
        const tableBottom = p.height - 209 - out.rowsPerPage[n]! * out.rowHeight;
        expect(tableBottom).toBeGreaterThanOrEqual(legendTop + 17.9);
        const rowText = p.items.filter((t) => /^Task \d+$/.test(t.text));
        expect(rowText).toHaveLength(out.rowsPerPage[n]!);
        expect(Math.min(...rowText.map((t) => t.y))).toBeGreaterThan(legendTop + 12);
        // The calendar key shares only the first legend line and starts after its last entry.
        const key = find(p, "Weekends and bank holidays omitted");
        expect(key).toHaveLength(1);
        expect(key[0]!.y).toBeCloseTo(legendTop, 1);
        const first = out.legend[0]!.at(-1)!;
        expect(key[0]!.x).toBeGreaterThan(first.x + first.width + 10);
        // Notes (last page only) sit below the legend; the pillars and page number sit below everything.
        const notes = find(p, "NOTES & ASSUMPTIONS");
        expect(notes).toHaveLength(last ? 1 : 0);
        if (last) { expect(notes[0]!.y).toBeLessThanOrEqual(legendBottom - 12); expect(notes[0]!.y).toBeGreaterThan(51); }
        for (const pillar of PLAN_STRAPLINE) { const w = find(p, pillar); expect(w).toHaveLength(1); expect(w[0]!.y).toBeLessThan(legendBottom - 30); }
        expect(find(p, `PAGE ${n + 1} OF ${pages.length}`)).toHaveLength(1);
      }
    });
  }
  it("more colours than the sheet can list are counted, not silently dropped", async () => {
    const c: PlanContent = { ...base(), activities: Array.from({ length: 34 }, (_, i) => newActivity(String(i), "2026-12-14", { name: `Task ${i + 1}`, duration: 1, colour: `#20${(i + 16).toString(16)}40`, responsibility: `Team ${i + 1}` })) };
    const out = await buildPlanPdf(c), flat = out.legend.flat();
    expect(flat).toHaveLength(MAX_LEGEND_PRINTED);
    expect(flat.at(-1)!.label).toBe("+ 5 more colours");
    for (const p of extract(out.bytes)) expect(find(p, "+ 5 more colours")).toHaveLength(1);
  });
  it("prints the same bytes for a saved and reopened programme, so exports and appendices agree", async () => {
    const c = add(add(base(), "#B7791F", "Client Review"), "#08765E", "ERC Team");
    const again = readContent(JSON.parse(JSON.stringify(c)), "2030-01-01");
    const [one, two] = [await buildPlanPdf(c, { generatedAt: "2026-12-14T12:00:00Z" }), await buildPlanPdf(again, { generatedAt: "2026-12-14T12:00:00Z" })];
    expect(two.legend).toEqual(one.legend);
    expect(two.text).toEqual(one.text);
  });
  it("still honours the selected columns alongside the legend", async () => {
    const c = add({ ...base(), hidden: ["start", "follows"] }, "#B7791F", "Client Review");
    const p = extract((await buildPlanPdf(c)).bytes)[0]!, head = p.items.filter((t) => Math.abs(t.y - (p.height - 183)) < 0.2).map((t) => t.text);
    expect(head.slice(0, 5)).toEqual(["Activity", "Duration", "Finish", "Responsibility", "Bar Colour"]);
    expect(head).not.toContain("Start");
    expect(head).not.toContain("Follows");
  });
});
