import { PDFDocument, rgb, StandardFonts, type PDFFont, type RGB } from "pdf-lib";
import { formatDateGB } from "@/lib/domain/dates";
import { wrapText } from "@/lib/domain/reports";

/**
 * A quotation for additional scope, for the client. It prints only what is listed in QuoteInput: the request, the price
 * excluding VAT, the programme impact and how long the quotation stands. It never carries internal hours unless they are
 * explicitly included, and never rates, costs, budgets, internal notes or what has been invoiced. It is a quotation, not
 * an instruction or an invoice: nothing is sent, and nothing changes until an approval is recorded.
 */
export interface QuoteInput {
  business: string; reference: string; title: string; details: string; requestedBy: string; requestedOn: string | null;
  projectReference: string; projectName: string; clientName: string;
  price: number | null; hours: number | null; includeHours: boolean; programmeImpact: string; programmeDays: number | null; validUntil: string | null;
  status: string; preparedOn: string;
}
export interface QuotePdf { bytes: Uint8Array; pages: number; text: string[] }
const W = 595.28, H = 841.89, M = 48, FOOT = 56;
const INK = rgb(0.07, 0.09, 0.08), GREY = rgb(0.38, 0.41, 0.4), LINE = rgb(0.82, 0.84, 0.82), WHITE = rgb(1, 1, 1);
const hex = (h: string): RGB => { const m = /^#?([0-9a-f]{6})$/i.exec(h); const n = m ? parseInt(m[1]!, 16) : 0x2f8c6c; return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255); };
const gbp = (n: number) => `${n < 0 ? "-" : ""}£${Math.abs(n).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const quoteFileName = (reference: string) => `${reference.replace(/[^A-Za-z0-9-]/g, "_")}-quotation.pdf`;

export async function buildQuotePdf(q: QuoteInput, o: { colour: string; logo: { bytes: ArrayBuffer; mime: string } | null }): Promise<QuotePdf> {
  if (q.price === null && !(q.includeHours && q.hours !== null)) throw new Error("Add the price before preparing a quotation.");
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const known = new Set(font.getCharacterSet());
  const safe = (t: string) => Array.from(t.replace(/\r\n?/g, "\n").replace(/\t/g, "  ").replace(/−/g, "-")).map((ch) => (ch === "\n" || known.has(ch.codePointAt(0)!) ? ch : "?")).join("");
  const text: string[] = [];
  let page = doc.addPage([W, H]), y = H - M;
  const put = (t: string, x: number, yy: number, size = 10, f: PDFFont = font, colour: RGB = INK) => { const s = safe(t).replace(/\n/g, " "); text.push(s); page.drawText(s, { x, y: yy, size, font: f, color: colour }); };
  const right = (t: string, x: number, yy: number, size = 10, f: PDFFont = font) => put(t, x - f.widthOfTextAtSize(safe(t), size), yy, size, f);
  const need = (h: number) => { if (y - h < FOOT) { page = doc.addPage([W, H]); y = H - M; } };
  const para = (t: string, size = 10) => { for (const block of safe(t).split("\n")) for (const l of wrapText(block, W - 2 * M, (s) => font.widthOfTextAtSize(s, size))) { need(size + 4); put(l, M, y, size); y -= size + 4; } };
  const heading = (t: string) => { need(34); y -= 8; put(t, M, y, 11, bold); y -= 6; page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.6, color: LINE }); y -= 14; };
  const pair = (k: string, v: string) => { need(15); put(k, M, y, 9, bold, GREY); put(v, M + 130, y, 10); y -= 15; };

  page.drawRectangle({ x: 0, y: H - 86, width: W, height: 86, color: hex(o.colour) });
  let x = M;
  if (o.logo) {
    try { const img = o.logo.mime === "image/png" ? await doc.embedPng(o.logo.bytes) : await doc.embedJpg(o.logo.bytes); const s = Math.min(120 / img.width, 40 / img.height); page.drawImage(img, { x: M, y: H - 64, width: img.width * s, height: img.height * s }); x = M + img.width * s + 14; } catch { /* the business name is printed instead */ }
  }
  put(q.business, x, H - 44, 15, bold, WHITE); put("Quotation for additional scope", x, H - 62, 10, font, WHITE);
  text.push(safe(q.reference)); page.drawText(safe(q.reference), { x: W - M - bold.widthOfTextAtSize(safe(q.reference), 15), y: H - 44, size: 15, font: bold, color: WHITE });
  y = H - 112;
  pair("Client", q.clientName || "Not recorded"); pair("Project", `${q.projectReference} ${q.projectName}`.trim()); pair("Quotation reference", q.reference); pair("Prepared on", formatDateGB(q.preparedOn));
  if (q.requestedBy || q.requestedOn) pair("Requested by", [q.requestedBy, q.requestedOn ? formatDateGB(q.requestedOn) : ""].filter(Boolean).join(", "));
  pair("Valid until", q.validUntil ? formatDateGB(q.validUntil) : "Not stated");
  heading(q.title);
  para(q.details || "No further description was recorded.");
  heading("Our quotation");
  need(70);
  page.drawRectangle({ x: M, y: y - 52, width: W - 2 * M, height: 62, color: rgb(0.945, 0.941, 0.918) });
  put(q.price !== null && q.price < 0 ? "Reduction in fee, excluding VAT" : "Price, excluding VAT", M + 12, y - 8, 10, bold); right(q.price === null ? "To be agreed" : gbp(q.price), W - M - 12, y - 8, 13, bold);
  put("VAT will be added at the rate in force where it applies.", M + 12, y - 26, 9, font, GREY);
  if (q.includeHours && q.hours !== null) { put("Estimated time", M + 12, y - 42, 9, bold, GREY); right(`${q.hours.toLocaleString("en-GB", { maximumFractionDigits: 2 })} hours`, W - M - 12, y - 42, 10); }
  y -= 72;
  heading("Effect on the programme");
  para(q.programmeImpact || "No effect on the programme was recorded.");
  if (q.programmeDays !== null) { need(16); put(`Estimated effect: ${q.programmeDays} ${Math.abs(q.programmeDays) === 1 ? "day" : "days"}`, M, y, 10, bold); y -= 16; }
  heading("Authorisation");
  para("This quotation is not an instruction to proceed. The additional scope will be carried out, and the fee changed, only once it is authorised in writing by the client. Please quote the reference above when replying.");
  y -= 10; need(60);
  for (const k of ["Authorised by (name and role)", "Signature", "Date", "Order or instruction reference"]) { need(24); put(k, M, y, 9, bold, GREY); page.drawLine({ start: { x: M + 170, y: y - 2 }, end: { x: W - M, y: y - 2 }, thickness: 0.6, color: LINE }); y -= 24; }
  const pages = doc.getPages();
  pages.forEach((p, i) => { p.drawText(safe(`${q.business} · ${q.reference} · quotation, not an invoice`), { x: M, y: 30, size: 8, font, color: GREY }); const t = `Page ${i + 1} of ${pages.length}`; p.drawText(t, { x: W - M - font.widthOfTextAtSize(t, 8), y: 30, size: 8, font, color: GREY }); });
  return { bytes: await doc.save(), pages: pages.length, text };
}
