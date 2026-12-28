import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import { AlignmentType, BorderStyle, Document, Footer, Header, HeadingLevel, ImageRun, Packer, PageNumber, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } from "docx";
import type { Section } from "@/lib/domain/library";

/**
 * Branded Word and PDF copies of one revision, built in the browser from the revision the person was allowed to read.
 * Nothing is fetched from elsewhere and nothing is saved: the released revision in the Library stays the controlled copy.
 */
export interface ExportMeta {
  business: string; reference: string; revision: string; title: string; typeName: string; classification: string; status: string;
  owner: string; author: string; approver: string; issued: string; reviewDue: string; changeDescription: string; fileName: string | null;
  /** The five Emerald Rock pillars are printed only for the business on the standard Emerald Rock identity. */
  pillars: boolean; logo: Uint8Array | null; released: boolean;
}
export const PILLARS = "PLAN  |  CONTROL  |  PROTECT  |  IMPROVE  |  DEVELOP";
export const metaRows = (m: ExportMeta): [string, string][] => [
  ["Reference", m.reference], ["Revision", m.revision], ["Document Type", m.typeName], ["Classification", m.classification], ["Status", m.status],
  ["Owner", m.owner || "Not assigned"], ["Author", m.author || "Not assigned"], ["Approver", m.approver || "Not assigned"], ["Issue Date", m.issued || "Not issued"], ["Review Date", m.reviewDue || "Not set"],
];
export const footerLine = (m: ExportMeta) => `${m.reference} Rev ${m.revision}  ·  ${m.classification}  ·  ${m.released ? m.status : `${m.status} - uncontrolled until published`}`;
export const exportName = (m: ExportMeta, ext: string) => `${m.reference}-Rev${m.revision}-${m.title.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "document"}.${ext}`;

const EMERALD = rgb(0.184, 0.549, 0.424), INK = rgb(0.06, 0.1, 0.09), GREY = rgb(0.4, 0.44, 0.42), RULE = rgb(0.82, 0.84, 0.83);
/** The built-in PDF fonts cover Western European text; anything else is replaced so a document never fails to export. */
const safe = (s: string) => s.replace(/\t/g, "    ").replace(/[^\x20-\x7e\xa0-\xff‘’“”–—•…€™\n]/g, "?");
function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const out: string[] = [];
  for (const para of safe(text).split("\n")) {
    let line = "";
    for (const word of para.split(/ +/)) {
      let rest = word;
      // A single unbroken run longer than the line is cut to fit rather than clipped.
      while (font.widthOfTextAtSize(rest, size) > width) {
        let n = rest.length; while (n > 1 && font.widthOfTextAtSize(rest.slice(0, n), size) > width) n--;
        if (line) { out.push(line); line = ""; }
        out.push(rest.slice(0, n)); rest = rest.slice(n);
      }
      if (line && font.widthOfTextAtSize(`${line} ${rest}`, size) > width) { out.push(line); line = rest; } else line = line ? `${line} ${rest}` : rest;
    }
    out.push(line);
  }
  return out;
}

export async function libraryPdf(m: ExportMeta, sections: readonly Section[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`${m.reference} ${m.title}`); doc.setAuthor(m.business); doc.setSubject(`${m.typeName}, revision ${m.revision}, ${m.classification}`);
  const R = await doc.embedFont(StandardFonts.Helvetica), B = await doc.embedFont(StandardFonts.HelveticaBold);
  let logo: PDFImage | null = null;
  if (m.logo) { try { logo = await doc.embedPng(m.logo); } catch { logo = null; } }
  const W = 595.28, H = 841.89, L = 50, RIGHT = W - 50, TOP = H - 92, BOTTOM = 78, width = RIGHT - L;
  let page!: PDFPage, y = 0;
  const header = () => {
    let x = L;
    if (logo) { const h = 26, w = (logo.width / logo.height) * h; page.drawImage(logo, { x: L, y: H - 62, width: w, height: h }); x = L + w + 10; }
    page.drawText(safe(m.business).toUpperCase(), { x, y: H - 52, size: 9, font: B, color: INK });
    const ref = safe(`${m.reference}  Rev ${m.revision}`); page.drawText(ref, { x: RIGHT - B.widthOfTextAtSize(ref, 9), y: H - 52, size: 9, font: B, color: EMERALD });
    page.drawLine({ start: { x: L, y: H - 72 }, end: { x: RIGHT, y: H - 72 }, thickness: 0.8, color: RULE });
  };
  const add = () => { page = doc.addPage([W, H]); header(); y = TOP; };
  const need = (h: number) => { if (y - h < BOTTOM) add(); };
  const lines = (text: string, font: PDFFont, size: number, colour = INK, gap = 4) => {
    for (const l of wrap(text, font, size, width)) { need(size + gap); if (l) page.drawText(l, { x: L, y: y - size, size, font, color: colour }); y -= size + gap; }
  };
  add();
  lines(m.typeName.toUpperCase(), B, 8, EMERALD, 6);
  lines(m.title, B, 20, INK, 6); y -= 8;
  const rows = metaRows(m), colW = width / 2;
  rows.forEach(([k, v], i) => {
    const col = i % 2, x = L + col * colW;
    if (col === 0) { need(30); page.drawLine({ start: { x: L, y }, end: { x: RIGHT, y }, thickness: 0.5, color: RULE }); }
    page.drawText(k.toUpperCase(), { x, y: y - 11, size: 6.5, font: B, color: GREY });
    page.drawText(wrap(v, R, 10, colW - 12)[0] ?? "", { x, y: y - 24, size: 10, font: R, color: INK });
    if (col === 1 || i === rows.length - 1) y -= 30;
  });
  page.drawLine({ start: { x: L, y }, end: { x: RIGHT, y }, thickness: 0.5, color: RULE }); y -= 16;
  if (m.changeDescription) { lines("CHANGE IN THIS REVISION", B, 6.5, GREY, 5); lines(m.changeDescription, R, 10); y -= 10; }
  if (m.fileName) { lines(`The controlled content of this revision includes the attached file: ${m.fileName}`, R, 10, GREY); y -= 10; }
  sections.forEach((s, i) => {
    need(46);
    lines(`${i + 1}.  ${s.heading}`, B, 12.5, INK, 6); y -= 2;
    lines((s.body ?? "").trim() || "Not completed.", R, 10, (s.body ?? "").trim() ? INK : GREY, 4.5); y -= 12;
  });
  const pages = doc.getPages();
  pages.forEach((p, i) => {
    p.drawLine({ start: { x: L, y: 62 }, end: { x: RIGHT, y: 62 }, thickness: 0.8, color: RULE });
    if (m.pillars) p.drawText(PILLARS, { x: (W - B.widthOfTextAtSize(PILLARS, 7.5)) / 2, y: 46, size: 7.5, font: B, color: EMERALD });
    p.drawText(safe(footerLine(m)), { x: L, y: 28, size: 8, font: R, color: GREY });
    const n = `Page ${i + 1} of ${pages.length}`; p.drawText(n, { x: RIGHT - R.widthOfTextAtSize(n, 8), y: 28, size: 8, font: R, color: GREY });
  });
  return doc.save();
}

export async function libraryDocx(m: ExportMeta, sections: readonly Section[]): Promise<Uint8Array> {
  const none = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" }, thin = { style: BorderStyle.SINGLE, size: 4, color: "D1D6D4" };
  const cellOf = (k: string, v: string) => new TableCell({ width: { size: 50, type: WidthType.PERCENTAGE }, borders: { top: thin, bottom: thin, left: none, right: none }, margins: { top: 80, bottom: 80 },
    children: [new Paragraph({ children: [new TextRun({ text: k.toUpperCase(), bold: true, size: 14, color: "66706B" })] }), new Paragraph({ children: [new TextRun({ text: v, size: 21 })] })] });
  const rows = metaRows(m), table: TableRow[] = [];
  for (let i = 0; i < rows.length; i += 2) table.push(new TableRow({ children: [cellOf(rows[i]![0], rows[i]![1]), rows[i + 1] ? cellOf(rows[i + 1]![0], rows[i + 1]![1]) : cellOf("", "")] }));
  const body = sections.flatMap((s, i) => [
    new Paragraph({ heading: HeadingLevel.HEADING_2, spacing: { before: 280, after: 100 }, children: [new TextRun({ text: `${i + 1}.  ${s.heading}`, bold: true, size: 26, color: "0F1A17" })] }),
    ...((s.body ?? "").trim() || "Not completed.").split("\n").map((line) => new Paragraph({ spacing: { after: 100 }, children: [new TextRun({ text: line, size: 21 })] })),
  ]);
  const head = new Header({ children: [new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: "D1D6D4", space: 6 } }, children: [
    ...(m.logo ? [new ImageRun({ type: "png", data: m.logo, transformation: { width: 44, height: 30 } }), new TextRun({ text: "   " })] : []),
    new TextRun({ text: m.business.toUpperCase(), bold: true, size: 18 }), new TextRun({ text: `\t${m.reference}  Rev ${m.revision}`, bold: true, size: 18, color: "2F8C6C" }),
  ], tabStops: [{ type: "right", position: 9026 }] })] });
  const foot = new Footer({ children: [
    ...(m.pillars ? [new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 80 }, children: [new TextRun({ text: PILLARS, bold: true, size: 15, color: "2F8C6C" })] })] : []),
    new Paragraph({ tabStops: [{ type: "right", position: 9026 }], children: [new TextRun({ text: footerLine(m), size: 16, color: "66706B" }), new TextRun({ children: ["\tPage ", PageNumber.CURRENT, " of ", PageNumber.TOTAL_PAGES], size: 16, color: "66706B" })] }),
  ] });
  const doc = new Document({
    creator: m.business, title: `${m.reference} ${m.title}`, description: `${m.typeName}, revision ${m.revision}, ${m.classification}`,
    styles: { default: { document: { run: { font: "Segoe UI" } } } },
    sections: [{ properties: { page: { margin: { top: 1300, bottom: 1300, left: 1440, right: 1440 } } }, headers: { default: head }, footers: { default: foot }, children: [
      new Paragraph({ children: [new TextRun({ text: m.typeName.toUpperCase(), bold: true, size: 16, color: "2F8C6C" })] }),
      new Paragraph({ heading: HeadingLevel.TITLE, spacing: { after: 200 }, children: [new TextRun({ text: m.title, bold: true, size: 40, color: "0F1A17" })] }),
      new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: table }),
      ...(m.changeDescription ? [new Paragraph({ spacing: { before: 240 }, children: [new TextRun({ text: "CHANGE IN THIS REVISION", bold: true, size: 14, color: "66706B" })] }), new Paragraph({ children: [new TextRun({ text: m.changeDescription, size: 21 })] })] : []),
      ...(m.fileName ? [new Paragraph({ spacing: { before: 200 }, children: [new TextRun({ text: `The controlled content of this revision includes the attached file: ${m.fileName}`, size: 21, color: "66706B" })] })] : []),
      ...body,
    ] }],
  });
  const b64 = await Packer.toBase64String(doc);
  const bin = atob(b64), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

/** The mountain mark cropped from its artwork, as PNG bytes for the exports. Null when the browser cannot prepare it. */
export async function loadMarkPng(url: string): Promise<Uint8Array | null> {
  try {
    const blob = await (await fetch(url)).blob();
    const bitmap = await createImageBitmap(blob);
    const s = bitmap.width / 1600, canvas = document.createElement("canvas"); canvas.width = 851; canvas.height = 583;
    canvas.getContext("2d")!.drawImage(bitmap, 371 * s, 521 * s, 851 * s, 583 * s, 0, 0, 851, 583);
    const png = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/png"));
    return png ? new Uint8Array(await png.arrayBuffer()) : null;
  } catch { return null; }
}
