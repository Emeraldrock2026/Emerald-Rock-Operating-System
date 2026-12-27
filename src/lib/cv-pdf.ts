import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import type { CvDocument } from "@/lib/domain/cv";
import { pdfSafe, wrapText } from "@/lib/domain/reports";

export interface CvBrand { businessName: string; colour: string; logo: { bytes: ArrayBuffer; mime: string } | null }

const hex = (h: string) => { const m = /^#?([0-9a-f]{6})$/i.exec(h); const n = m ? parseInt(m[1]!, 16) : 0x1f5c45; return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255); };
const W = 595.28, H = 841.89, M = 54, FOOT = 46;
const INK = rgb(0.12, 0.12, 0.12), GREY = rgb(0.38, 0.38, 0.38);

/** Builds the A4 CV in the browser from the previewed document only. Nothing is uploaded or stored. */
/** `photo` is the person's greyscale JPEG; it is drawn only when the previewed CV has the photo switched on. */
export async function buildCvPdf(cv: CvDocument, brand: CvBrand, generatedOn: string, photo?: ArrayBuffer | Uint8Array | null): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(pdfSafe(`CV - ${cv.name}`)); doc.setAuthor(pdfSafe(brand.businessName)); doc.setCreator("Emerald Rock OS");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const colour = hex(brand.colour);
  let logo: PDFImage | null = null;
  try {
    if (brand.logo?.mime === "image/png") logo = await doc.embedPng(brand.logo.bytes);
    else if (brand.logo && /jpe?g/.test(brand.logo.mime)) logo = await doc.embedJpg(brand.logo.bytes);
  } catch { logo = null; }
  let face: PDFImage | null = null;
  try { if (cv.photo && photo) face = await doc.embedJpg(photo); } catch { face = null; }

  let page!: PDFPage; let y = 0;
  const newPage = (first: boolean) => {
    page = doc.addPage([W, H]);
    page.drawRectangle({ x: 0, y: H - 8, width: W, height: 8, color: colour });
    if (first) {
      if (logo) { const sc = logo.scaleToFit(130, 40); page.drawImage(logo, { x: W - M - sc.width, y: H - 34 - sc.height, width: sc.width, height: sc.height }); }
      else { const t = pdfSafe(brand.businessName); page.drawText(t, { x: W - M - bold.widthOfTextAtSize(t, 10), y: H - 48, size: 10, font: bold, color: colour }); }
      y = H - 62;
    } else {
      page.drawText(pdfSafe(cv.name), { x: M, y: H - 36, size: 9, font: bold, color: GREY });
      y = H - 64;
    }
  };
  const ensure = (h: number) => { if (y - h < FOOT + 14) newPage(false); };
  const lines = (text: string, f: PDFFont, size: number, width: number) => wrapText(pdfSafe(text), width, (t) => f.widthOfTextAtSize(t, size));
  const para = (text: string, f: PDFFont, size: number, c = INK, x = M, gap = 4) => {
    for (const line of lines(text, f, size, W - M - x)) {
      ensure(size + gap);
      if (line) page.drawText(line, { x, y: y - size, size, font: f, color: c });
      y -= size + gap;
    }
  };
  const heading = (text: string) => {
    ensure(64); y -= 12;
    page.drawText(text.toUpperCase(), { x: M, y: y - 10, size: 10, font: bold, color: colour });
    y -= 15;
    page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.7, color: colour });
    y -= 8;
  };

  newPage(true);
  const PHOTO = 64;
  const left = face ? M + PHOTO + 14 : M;
  const top = y;
  if (face) page.drawImage(face, { x: M, y: top - PHOTO, width: PHOTO, height: PHOTO });
  const nameWidth = W - M - left - 150;
  const fullName = [cv.name || "Name not set", cv.postnominals].filter(Boolean).join(" ");
  for (const l of lines(fullName, bold, 24, nameWidth)) { page.drawText(l, { x: left, y: y - 24, size: 24, font: bold, color: INK }); y -= 29; }
  if (cv.role) for (const l of lines(cv.role, font, 13, nameWidth)) { page.drawText(l, { x: left, y: y - 13, size: 13, font, color: colour }); y -= 18; }
  if (cv.years) { page.drawText(pdfSafe(cv.years), { x: left, y: y - 10, size: 10, font, color: GREY }); y -= 15; }
  if (face) y = Math.min(y, top - PHOTO - 4);
  y -= 6;

  if (cv.summary) { heading("Profile"); para(cv.summary, font, 10.5, INK, M, 4.5); }

  if (cv.skills.length) {
    heading("Skills and competencies");
    for (const g of cv.skills) {
      ensure(30);
      page.drawText(pdfSafe(g.group), { x: M, y: y - 10, size: 10, font: bold, color: INK }); y -= 14;
      para(g.items.join("  -  "), font, 10, INK, M, 4);
      y -= 4;
    }
  }

  if (cv.experience.length) {
    heading("Project experience");
    for (const e of cv.experience) {
      ensure(e.bullets.length ? 56 : 34);
      const period = pdfSafe(e.period);
      const pw = font.widthOfTextAtSize(period, 9.5);
      const titleLines = lines(e.title, bold, 11, W - 2 * M - pw - 14);
      page.drawText(period, { x: W - M - pw, y: y - 11, size: 9.5, font, color: GREY });
      for (const l of titleLines) { ensure(15); page.drawText(l, { x: M, y: y - 11, size: 11, font: bold, color: INK }); y -= 15; }
      if (e.client) para(e.client, font, 9.5, GREY, M, 3.5);
      if (e.meta) para(e.meta.replace(/·/g, "-"), font, 9.5, GREY, M, 3.5);
      y -= 2;
      for (const b of e.bullets) {
        const bl = lines(b, font, 10, W - 2 * M - 14);
        ensure(14);
        page.drawCircle({ x: M + 4, y: y - 6.5, size: 1.5, color: colour });
        for (const l of bl) { ensure(14); page.drawText(l, { x: M + 14, y: y - 10, size: 10, font, color: INK }); y -= 14; }
      }
      y -= 8;
    }
  }

  const dated = (title: string, detail: string, right: string) => {
    ensure(30);
    const r = pdfSafe(right);
    const rw = r ? font.widthOfTextAtSize(r, 9.5) : 0;
    if (r) page.drawText(r, { x: W - M - rw, y: y - 10.5, size: 9.5, font, color: GREY });
    for (const l of lines(title, bold, 10.5, W - 2 * M - rw - 14)) { ensure(14); page.drawText(l, { x: M, y: y - 10.5, size: 10.5, font: bold, color: INK }); y -= 14; }
    if (detail) para(detail.replace(/·/g, "-"), font, 9.5, GREY, M, 3.5);
    y -= 6;
  };
  if (cv.employment.length) { heading("Employment history"); for (const e of cv.employment) dated(e.title, e.detail, e.period); }
  if (cv.memberships.length) { heading("Professional memberships"); for (const m of cv.memberships) dated(m.title, m.detail, ""); }

  if (cv.training.length) {
    heading("Training and qualifications");
    for (const t of cv.training) {
      ensure(30);
      const date = pdfSafe(t.date);
      const dw = font.widthOfTextAtSize(date, 9.5);
      page.drawText(date, { x: W - M - dw, y: y - 10.5, size: 9.5, font, color: GREY });
      for (const l of lines(t.title, bold, 10.5, W - 2 * M - dw - 14)) { ensure(14); page.drawText(l, { x: M, y: y - 10.5, size: 10.5, font: bold, color: INK }); y -= 14; }
      if (t.detail) para(t.detail.replace(/·/g, "-"), font, 9.5, GREY, M, 3.5);
      y -= 6;
    }
  }

  const pages = doc.getPages();
  pages.forEach((pg, i) => {
    const left = pdfSafe(`${brand.businessName} - CV prepared ${generatedOn}`);
    const right = `Page ${i + 1} of ${pages.length}`;
    pg.drawLine({ start: { x: M, y: FOOT }, end: { x: W - M, y: FOOT }, thickness: 0.4, color: rgb(0.8, 0.8, 0.8) });
    pg.drawText(left, { x: M, y: FOOT - 13, size: 7.5, font, color: GREY });
    pg.drawText(right, { x: W - M - font.widthOfTextAtSize(right, 7.5), y: FOOT - 13, size: 7.5, font, color: GREY });
  });
  return doc.save();
}
