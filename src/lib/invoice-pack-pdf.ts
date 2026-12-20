import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage, type RGB } from "pdf-lib";
import { moneyFrom, sumMoney } from "@/lib/domain/invoice-money";
import { agreedRateNotes } from "@/lib/domain/fees";
import { formatDateGB } from "@/lib/domain/dates";
import { categoryLabel } from "@/lib/domain/expenses";
import { wrapText } from "@/lib/domain/reports";

/**
 * The backing pack for one invoice draft as a paginated A4 PDF: project reference, PO, the approved client worklog, agreed fee charges, recharged
 * expenses, totals with the VAT treatment chosen for the draft, and the receipts ticked for inclusion. Built only from the
 * draft's frozen copy, which never holds private notes, pay or costs. It is a supporting document, not a tax invoice.
 */
export interface PackInput {
  business: string; colour: string; logo: { bytes: ArrayBuffer; mime: string } | null;
  reference: string; status: string; projectReference: string; projectName: string; clientName: string; poReference: string;
  periodFrom: string; periodTo: string; invoiceDate: string; dueDate: string; vatRate: number | null;
  lines: { date: string; person: string; hours: number; rate: number; value: number; narrative: string; rate_basis?: string | undefined; day_rate?: number | null | undefined; hours_per_day?: number | null | undefined }[];
  /** Agreed fee charges on the draft (instalments, retainers, milestones). Left out or empty on drafts made from time. */
  charges?: { label: string; amount: number }[] | undefined;
  expenses: { date: string; category: string; details: string; person: string; amount: number }[];
  receipts: { label: string; bytes: ArrayBuffer; mime: string }[];
}
export interface Pack { bytes: Uint8Array; pages: number; skipped: string[]; text: string[] }

const W = 595.28, H = 841.89, M = 48, FOOT = 56, CW = W - 2 * M;
const INK = rgb(0.07, 0.09, 0.08), GREY = rgb(0.38, 0.41, 0.4), LINE = rgb(0.82, 0.84, 0.82), WHITE = rgb(1, 1, 1);
const hex = (h: string): RGB => { const m = /^#?([0-9a-f]{6})$/i.exec(h); const n = m ? parseInt(m[1]!, 16) : 0x2f8c6c; return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255); };
const gbp = (n: number) => `£${n.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const sum = (ns: number[]) => sumMoney(ns);

export async function buildInvoicePack(input: PackInput): Promise<Pack> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const known = new Set(font.getCharacterSet());
  const safe = (t: string) => Array.from(t.replace(/\r\n?/g, "\n").replace(/\t/g, "  ")).map((ch) => (ch === "\n" || known.has(ch.codePointAt(0)!) ? ch : "?")).join("");
  const one = (t: string) => safe(t).replace(/\s*\n\s*/g, " ").trim();
  const accent = hex(input.colour);
  const text: string[] = [];
  doc.setTitle(one(`${input.reference} invoice pack ${input.projectReference}`)); doc.setAuthor(one(input.business)); doc.setCreator("Emerald Rock OS");
  let page!: PDFPage; let y = 0;
  const put = (t: string, x: number, yy: number, size: number, f: PDFFont = font, color: RGB = INK) => { if (t) { page.drawText(t, { x, y: yy, size, font: f, color }); text.push(t); } };
  const fit = (t: string, f: PDFFont, size: number, max: number) => { let s = one(t); while (s.length > 1 && f.widthOfTextAtSize(s, size) > max) s = `${s.slice(0, -4).trimEnd()}...`; return s; };
  const right = (t: string, x: number, yy: number, size: number, f: PDFFont = font) => put(t, x - f.widthOfTextAtSize(t, size), yy, size, f);
  const rule = (yy: number) => page.drawLine({ start: { x: M, y: yy }, end: { x: W - M, y: yy }, thickness: 0.6, color: LINE });
  const newPage = () => {
    page = doc.addPage([W, H]);
    page.drawRectangle({ x: 0, y: H - 8, width: W, height: 8, color: accent });
    put(fit(input.business, bold, 9, CW / 2), M, H - 30, 9, bold);
    right(fit(`${input.reference} · ${input.projectReference}`, font, 9, CW / 2), W - M, H - 30, 9);
    y = H - 54;
  };
  const need = (h: number) => { if (y - h < FOOT) newPage(); };
  const heading = (t: string) => { need(40); y -= 10; put(one(t), M, y, 12, bold); y -= 8; rule(y); y -= 14; };

  newPage();
  let logoH = 0;
  try {
    if (input.logo) {
      const img = input.logo.mime === "image/png" ? await doc.embedPng(input.logo.bytes) : await doc.embedJpg(input.logo.bytes);
      const s = Math.min(120 / img.width, 40 / img.height);
      page.drawImage(img, { x: W - M - img.width * s, y: y - img.height * s + 8, width: img.width * s, height: img.height * s });
      logoH = img.height * s;
    }
  } catch { logoH = 0; }
  put("Invoice pack", M, y - 8, 20, bold); y -= Math.max(34, logoH + 6);
  put(one(`Supporting detail for ${input.status === "reviewed" ? "reviewed draft" : "draft"} ${input.reference}. Not a tax invoice.`), M, y, 9, font, GREY); y -= 20;
  const facts: [string, string][] = [
    ["Client", input.clientName], ["Project", `${input.projectReference} ${input.projectName}`], ["PO or client reference", input.poReference || "None given"],
    ["Period of work", `${formatDateGB(input.periodFrom)} to ${formatDateGB(input.periodTo)}`], ["Invoice date", formatDateGB(input.invoiceDate)], ["Due date", formatDateGB(input.dueDate)],
  ];
  for (const [k, v] of facts) { put(k, M, y, 9, font, GREY); put(fit(v, font, 10, CW - 150), M + 150, y, 10); y -= 15; }

  if (input.lines.length) {
    heading("Approved time");
    const cols = { date: M, person: M + 62, note: M + 170, hours: M + 395, rate: M + 445, value: W - M };
    const head = () => { put("Date", cols.date, y, 8, bold, GREY); put("Person", cols.person, y, 8, bold, GREY); put("Work done", cols.note, y, 8, bold, GREY); right("Hours", cols.hours, y, 8, bold); right("Rate", cols.rate, y, 8, bold); right("Amount", cols.value, y, 8, bold); y -= 12; };
    head();
    for (const l of input.lines) {
      const note = wrapText(safe(l.narrative || "No description"), 175, (t) => font.widthOfTextAtSize(t, 9));
      const h = Math.max(1, note.length) * 11 + 5;
      if (y - h < FOOT) { newPage(); head(); }
      put(formatDateGB(l.date), cols.date, y, 9); put(fit(l.person, font, 9, 104), cols.person, y, 9);
      right(l.hours.toLocaleString("en-GB", { maximumFractionDigits: 2 }), cols.hours, y, 9); right(gbp(l.rate), cols.rate, y, 9); right(gbp(l.value), cols.value, y, 9);
      note.forEach((n, i) => put(n, cols.note, y - i * 11, 9));
      y -= h;
    }
    rule(y + 2); y -= 12;
    put("Time total", cols.note, y, 9, bold); right(sum(input.lines.map((l) => l.hours)).toLocaleString("en-GB", { maximumFractionDigits: 2 }), cols.hours, y, 9, bold); right(gbp(sum(input.lines.map((l) => l.value))), cols.value, y, 9, bold); y -= 10;
    for (const n of agreedRateNotes(input.lines)) { need(14); y -= 4; put(one(n), M, y, 8, font, GREY); y -= 10; }
  }
  const charges = input.charges ?? [];
  if (charges.length) {
    heading("Agreed fees");
    for (const c of charges) {
      const note = wrapText(safe(c.label), 380, (t) => font.widthOfTextAtSize(t, 9));
      const h = Math.max(1, note.length) * 11 + 5;
      if (y - h < FOOT) newPage();
      right(gbp(c.amount), W - M, y, 9);
      note.forEach((n, i) => put(n, M, y - i * 11, 9));
      y -= h;
    }
    rule(y + 2); y -= 12;
    put("Agreed fees total", M + 150, y, 9, bold); right(gbp(sum(charges.map((c) => c.amount))), W - M, y, 9, bold); y -= 10;
  }
  if (input.expenses.length) {
    heading("Recharged expenses");
    const head = () => { put("Date", M, y, 8, bold, GREY); put("Category", M + 62, y, 8, bold, GREY); put("Details", M + 150, y, 8, bold, GREY); right("Amount", W - M, y, 8, bold); y -= 12; };
    head();
    for (const e of input.expenses) {
      const note = wrapText(safe(`${e.details} (${e.person})`), 270, (t) => font.widthOfTextAtSize(t, 9));
      const h = Math.max(1, note.length) * 11 + 5;
      if (y - h < FOOT) { newPage(); head(); }
      put(formatDateGB(e.date), M, y, 9); put(fit(categoryLabel(e.category), font, 9, 84), M + 62, y, 9); right(gbp(e.amount), W - M, y, 9);
      note.forEach((n, i) => put(n, M + 150, y - i * 11, 9));
      y -= h;
    }
    rule(y + 2); y -= 12;
    put("Expenses total", M + 150, y, 9, bold); right(gbp(sum(input.expenses.map((e) => e.amount))), W - M, y, 9, bold); y -= 10;
  }
  const v = moneyFrom(sum(input.lines.map((l) => l.value)), sum(input.expenses.map((e) => e.amount)), input.vatRate, sum(charges.map((c) => c.amount)));
  const net = v.net;
  const fy = charges.length ? 18 : 0;
  need(126 + fy); y -= 14;
  page.drawRectangle({ x: W - M - 230, y: y - 98 - fy, width: 230, height: 106 + fy, color: rgb(0.945, 0.941, 0.918) });
  const row = (k: string, val: string, yy: number, f: PDFFont = font) => { put(k, W - M - 220, yy, 10, f); right(val, W - M - 10, yy, 10, f); };
  row("Time", gbp(v.labour), y - 10);
  if (charges.length) { row("Agreed fees", gbp(v.fees), y - 28); y -= fy; }
  row("Expenses", gbp(v.expenses), y - 28);
  row("Net amount", gbp(net), y - 46, bold);
  row(input.vatRate === null ? "VAT" : `VAT at ${input.vatRate}%`, v.vat === null ? "Not stated" : gbp(v.vat), y - 64);
  row("Total including VAT", v.gross === null ? "Not stated" : gbp(v.gross), y - 84, bold);
  y -= 116;
  if (input.vatRate === null) { need(14); put("No VAT treatment was chosen for this draft, so no VAT or total is shown.", M, y, 8, font, GREY); y -= 14; }

  const skipped: string[] = [];
  for (const r of input.receipts) {
    try {
      if (r.mime === "application/pdf") {
        const src = await PDFDocument.load(r.bytes);
        const copied = await doc.copyPages(src, src.getPageIndices());
        copied.forEach((pg) => doc.addPage(pg));
      } else {
        const img = r.mime === "image/png" ? await doc.embedPng(r.bytes) : await doc.embedJpg(r.bytes);
        newPage();
        put(fit(`Receipt: ${r.label}`, bold, 10, CW), M, y, 10, bold); y -= 16;
        const s = Math.min(CW / img.width, (y - FOOT) / img.height, 1.5);
        page.drawImage(img, { x: M, y: y - img.height * s, width: img.width * s, height: img.height * s });
      }
    } catch { skipped.push(r.label); }
  }
  if (skipped.length) { newPage(); put("Receipts that could not be included", M, y, 12, bold); y -= 20; for (const s of skipped) { put(fit(s, font, 9, CW), M, y, 9); y -= 13; } }
  const pages = doc.getPages();
  pages.forEach((pg, i) => {
    const label = `Page ${i + 1} of ${pages.length}`;
    pg.drawRectangle({ x: 0, y: 0, width: W, height: 30, color: WHITE, opacity: 0.85 });
    pg.drawText(label, { x: pg.getWidth() - M - font.widthOfTextAtSize(label, 8), y: 16, size: 8, font, color: GREY });
    pg.drawText(fit(`${input.reference} · ${input.clientName}`, font, 8, CW - 90), { x: M, y: 16, size: 8, font, color: GREY });
  });
  return { bytes: await doc.save(), pages: pages.length, skipped, text };
}
