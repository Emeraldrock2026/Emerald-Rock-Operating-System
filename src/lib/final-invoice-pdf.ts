import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage, type RGB } from "pdf-lib";
import { agreedRateNotes } from "@/lib/domain/fees";
import { formatDateGB } from "@/lib/domain/dates";
import { categoryLabel } from "@/lib/domain/expenses";
import { snapshotProblems, type FinalSnapshot } from "@/lib/domain/final-invoice";
import { wrapText } from "@/lib/domain/reports";

/**
 * The final invoice as a paginated A4 PDF, built only from the frozen copy stored when it was created, so every download
 * of one invoice reads the same. It prints the business and billing details, invoice number, invoice date (tax point), due
 * date, period of supply, PO, each frozen time and expense line, and net, VAT and gross. The frozen copy holds no internal
 * notes, pay or costs. It is refused, not adjusted, if the frozen totals don't add up.
 */
export interface FinalPdfOptions { colour: string; logo: { bytes: ArrayBuffer; mime: string } | null; generatedAt: string; cancelled?: boolean }
export interface FinalPdf { bytes: Uint8Array; pages: number; text: string[] }

const W = 595.28, H = 841.89, M = 48, FOOT = 56, CW = W - 2 * M;
const INK = rgb(0.07, 0.09, 0.08), GREY = rgb(0.38, 0.41, 0.4), LINE = rgb(0.82, 0.84, 0.82), WHITE = rgb(1, 1, 1), RED = rgb(0.7, 0.1, 0.1);
const hex = (h: string): RGB => { const m = /^#?([0-9a-f]{6})$/i.exec(h); const n = m ? parseInt(m[1]!, 16) : 0x2f8c6c; return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255); };
const gbp = (n: number) => `£${n.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const finalInvoiceFileName = (number: string, cancelled = false) => `${number.replace(/[^A-Za-z0-9-]/g, "_")}${cancelled ? "-cancelled" : ""}.pdf`;

export async function buildFinalInvoicePdf(s: FinalSnapshot, o: FinalPdfOptions): Promise<FinalPdf> {
  const bad = snapshotProblems(s);
  if (bad.length) throw new Error(`This invoice can't be printed. ${bad.join(" ")}`);
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const known = new Set(font.getCharacterSet());
  const safe = (t: string) => Array.from(t.replace(/\r\n?/g, "\n").replace(/\t/g, "  ")).map((ch) => (ch === "\n" || known.has(ch.codePointAt(0)!) ? ch : "?")).join("");
  const one = (t: string) => safe(t).replace(/\s*\n\s*/g, " ").trim();
  const accent = hex(o.colour);
  const text: string[] = [];
  const at = new Date(o.generatedAt);
  doc.setTitle(one(`Invoice ${s.invoice_number}`)); doc.setAuthor(one(s.business.legal_name)); doc.setCreator("Emerald Rock OS"); doc.setProducer("Emerald Rock OS");
  if (!Number.isNaN(at.getTime())) { doc.setCreationDate(at); doc.setModificationDate(at); }
  let page!: PDFPage; let y = 0;
  const put = (t: string, x: number, yy: number, size: number, f: PDFFont = font, color: RGB = INK) => { if (t) { page.drawText(t, { x, y: yy, size, font: f, color }); text.push(t); } };
  const right = (t: string, x: number, yy: number, size: number, f: PDFFont = font, color: RGB = INK) => put(t, x - f.widthOfTextAtSize(t, size), yy, size, f, color);
  const fit = (t: string, f: PDFFont, size: number, max: number) => { let v = one(t); while (v.length > 1 && f.widthOfTextAtSize(v, size) > max) v = `${v.slice(0, -2)}…`; return v; };
  const rule = (yy: number) => page.drawLine({ start: { x: M, y: yy }, end: { x: W - M, y: yy }, thickness: 0.6, color: LINE });
  const block = (t: string, x: number, width: number, size: number, f: PDFFont = font, color: RGB = INK) => {
    for (const para of safe(t).split("\n")) for (const ln of wrapText(para, width, (v) => f.widthOfTextAtSize(v, size))) { put(ln, x, y, size, f, color); y -= size + 3; }
  };
  const newPage = () => {
    page = doc.addPage([W, H]);
    page.drawRectangle({ x: 0, y: H - 8, width: W, height: 8, color: accent });
    put(fit(s.business.legal_name, bold, 9, CW / 2), M, H - 30, 9, bold);
    right(fit(`Invoice ${s.invoice_number}`, font, 9, CW / 2), W - M, H - 30, 9);
    if (o.cancelled) put("CANCELLED", M + CW / 2 - 30, H - 30, 10, bold, RED);
    y = H - 54;
  };
  const need = (h: number) => { if (y - h < FOOT) newPage(); };
  const heading = (t: string) => { need(40); y -= 10; put(one(t), M, y, 11, bold); y -= 8; rule(y); y -= 14; };

  newPage();
  let logoH = 0;
  try {
    if (o.logo) {
      const img = o.logo.mime === "image/png" ? await doc.embedPng(o.logo.bytes) : await doc.embedJpg(o.logo.bytes);
      const k = Math.min(120 / img.width, 40 / img.height);
      page.drawImage(img, { x: W - M - img.width * k, y: y - img.height * k + 8, width: img.width * k, height: img.height * k });
      logoH = img.height * k;
    }
  } catch { logoH = 0; }
  put(o.cancelled ? "Invoice (cancelled)" : "Invoice", M, y - 8, 22, bold, o.cancelled ? RED : INK); y -= Math.max(36, logoH + 8);

  const top = y;
  put("From", M, y, 8, bold, GREY); y -= 13;
  put(fit(s.business.legal_name, bold, 10, 240), M, y, 10, bold); y -= 13;
  block(s.business.address, M, 240, 9);
  if (s.business.company_number) { put(one(`Company number ${s.business.company_number}`), M, y, 9); y -= 12; }
  put(one(s.business.vat_number ? `VAT registration number ${s.business.vat_number}` : "Not registered for VAT"), M, y, 9); y -= 12;
  const leftEnd = y;
  y = top;
  put("Bill to", M + 270, y, 8, bold, GREY); y -= 13;
  put(fit(s.bill_to.client_name, bold, 10, CW - 270), M + 270, y, 10, bold); y -= 13;
  block(s.bill_to.address, M + 270, CW - 270, 9);
  y = Math.min(leftEnd, y) - 10; rule(y); y -= 16;

  const facts: [string, string][] = [
    ["Invoice number", s.invoice_number], ["Invoice date (tax point)", formatDateGB(s.issue_date)], ["Payment due", formatDateGB(s.due_date)],
    ["Period of supply", s.period_from === s.period_to ? formatDateGB(s.period_from) : `${formatDateGB(s.period_from)} to ${formatDateGB(s.period_to)}`],
    ["Purchase order", s.po_reference || "None given"], ["Project", `${s.project.reference} ${s.project.name}`],
  ];
  for (const [k, v] of facts) { put(k, M, y, 9, font, GREY); put(fit(v, k === "Invoice number" ? bold : font, 10, CW - 150), M + 150, y, 10, k === "Invoice number" ? bold : font); y -= 15; }

  if (s.lines.length) {
    heading("Professional services");
    const cols = { date: M, person: M + 62, note: M + 170, hours: M + 395, rate: M + 445, value: W - M };
    const head = () => { put("Date", cols.date, y, 8, bold, GREY); put("Person", cols.person, y, 8, bold, GREY); put("Description", cols.note, y, 8, bold, GREY); right("Hours", cols.hours, y, 8, bold); right("Rate", cols.rate, y, 8, bold); right("Amount", cols.value, y, 8, bold); y -= 12; };
    head();
    for (const l of s.lines) {
      const note = wrapText(safe(l.narrative || "Professional services"), 175, (t) => font.widthOfTextAtSize(t, 9));
      const h = Math.max(1, note.length) * 11 + 5;
      if (y - h < FOOT) { newPage(); head(); }
      put(formatDateGB(l.date), cols.date, y, 9); put(fit(l.person, font, 9, 104), cols.person, y, 9);
      right(l.hours.toLocaleString("en-GB", { maximumFractionDigits: 2 }), cols.hours, y, 9); right(gbp(l.rate), cols.rate, y, 9); right(gbp(l.value), cols.value, y, 9);
      note.forEach((n, i) => put(n, cols.note, y - i * 11, 9));
      y -= h;
    }
    rule(y + 2); y -= 12;
    put("Professional services total", cols.note, y, 9, bold); right(gbp(s.money.labour), cols.value, y, 9, bold); y -= 10;
    for (const n of agreedRateNotes(s.lines)) { need(14); y -= 4; put(one(n), M, y, 8, font, GREY); y -= 10; }
  }
  if (s.charges.length) {
    heading("Agreed fees");
    for (const c of s.charges) {
      const note = wrapText(safe(c.label), 380, (t) => font.widthOfTextAtSize(t, 9));
      const h = Math.max(1, note.length) * 11 + 5;
      if (y - h < FOOT) newPage();
      right(gbp(c.amount), W - M, y, 9);
      note.forEach((n, i) => put(n, M, y - i * 11, 9));
      y -= h;
    }
    rule(y + 2); y -= 12;
    put("Agreed fees total", M + 150, y, 9, bold); right(gbp(s.money.fees), W - M, y, 9, bold); y -= 10;
  }
  if (s.expenses.length) {
    heading("Expenses recharged");
    const head = () => { put("Date", M, y, 8, bold, GREY); put("Category", M + 62, y, 8, bold, GREY); put("Details", M + 150, y, 8, bold, GREY); right("Amount", W - M, y, 8, bold); y -= 12; };
    head();
    for (const e of s.expenses) {
      const note = wrapText(safe(e.details), 270, (t) => font.widthOfTextAtSize(t, 9));
      const h = Math.max(1, note.length) * 11 + 5;
      if (y - h < FOOT) { newPage(); head(); }
      put(formatDateGB(e.date), M, y, 9); put(fit(categoryLabel(e.category), font, 9, 84), M + 62, y, 9); right(gbp(e.amount), W - M, y, 9);
      note.forEach((n, i) => put(n, M + 150, y - i * 11, 9));
      y -= h;
    }
    rule(y + 2); y -= 12;
    put("Expenses total", M + 150, y, 9, bold); right(gbp(s.money.expenses), W - M, y, 9, bold); y -= 10;
  }

  need(110); y -= 14;
  page.drawRectangle({ x: W - M - 250, y: y - 80, width: 250, height: 88, color: rgb(0.945, 0.941, 0.918) });
  const row = (k: string, val: string, yy: number, f: PDFFont = font, size = 10) => { put(k, W - M - 240, yy, size, f); right(val, W - M - 10, yy, size, f); };
  row("Net amount", gbp(s.money.net), y - 10);
  row(`VAT at ${s.money.vatRate}%`, gbp(s.money.vat ?? 0), y - 28);
  page.drawLine({ start: { x: W - M - 240, y: y - 40 }, end: { x: W - M - 10, y: y - 40 }, thickness: 0.6, color: LINE });
  row("Total due (GBP)", gbp(s.money.gross ?? 0), y - 60, bold, 12);
  y -= 100;

  if (s.business.payment_details) { need(50); put("How to pay", M, y, 9, bold); y -= 13; block(s.business.payment_details, M, CW, 9); y -= 6; }
  need(40); put("Terms", M, y, 9, bold); y -= 13;
  block(`${s.business.terms ? `${s.business.terms}\n` : ""}Payment is due by ${formatDateGB(s.due_date)}. Please quote ${s.invoice_number}${s.po_reference ? ` and ${s.po_reference}` : ""} with your payment.`, M, CW, 9);

  const pages = doc.getPages();
  pages.forEach((pg, i) => {
    const label = `Page ${i + 1} of ${pages.length}`;
    pg.drawRectangle({ x: 0, y: 0, width: W, height: 30, color: WHITE, opacity: 0.85 });
    pg.drawText(label, { x: pg.getWidth() - M - font.widthOfTextAtSize(label, 8), y: 16, size: 8, font, color: GREY });
    pg.drawText(fit(`${s.invoice_number} · ${s.business.legal_name}${s.business.company_number ? ` · Company no. ${s.business.company_number}` : ""}`, font, 8, CW - 90), { x: M, y: 16, size: 8, font, color: GREY });
  });
  return { bytes: await doc.save(), pages: pages.length, text };
}
