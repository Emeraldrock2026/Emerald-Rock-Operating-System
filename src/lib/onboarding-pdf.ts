import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage, type RGB } from "pdf-lib";
import { formSections, KIND_LABEL, type OnboardingForm, type OnboardingKind } from "@/lib/domain/onboarding";
import { wrapText } from "@/lib/domain/reports";

/** The submitted onboarding form as a paginated A4 PDF, built only from the stored snapshot, so every download of a submission reads the same. */
export interface OnboardingPdfInput { business: string; colour: string; kind: OnboardingKind; company: string; submissionNo: number; submittedAt: string; form: OnboardingForm }
const W = 595.28, H = 841.89, M = 48, FOOT = 56, CW = W - 2 * M, LABEL_W = 170;
const INK = rgb(0.07, 0.09, 0.08), GREY = rgb(0.38, 0.41, 0.4), LINE = rgb(0.82, 0.84, 0.82), WHITE = rgb(1, 1, 1);
const hex = (h: string): RGB => { const m = /^#?([0-9a-f]{6})$/i.exec(h); const n = m ? parseInt(m[1]!, 16) : 0x2f8c6c; return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255); };

export async function buildOnboardingPdf(v: OnboardingPdfInput): Promise<{ bytes: Uint8Array; pages: number; text: string[] }> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const known = new Set(font.getCharacterSet());
  const safe = (t: string) => Array.from(t.replace(/\r\n?/g, "\n").replace(/\t/g, "  ")).map((ch) => (ch === "\n" || known.has(ch.codePointAt(0)!) ? ch : "?")).join("");
  const accent = hex(v.colour);
  doc.setTitle(safe(`Client onboarding form - ${v.company}`)); doc.setAuthor(safe(v.business)); doc.setCreator("Emerald Rock OS");
  const text: string[] = [];
  let page!: PDFPage; let y = 0;
  const put = (t: string, x: number, yy: number, size: number, f: PDFFont, color: RGB = INK) => { if (t) { page.drawText(t, { x, y: yy, size, font: f, color }); text.push(t); } };
  const newPage = () => {
    page = doc.addPage([W, H]);
    page.drawRectangle({ x: 0, y: H - 6, width: W, height: 6, color: accent });
    put(safe(v.business), M, H - 30, 9, bold, GREY);
    put("Client onboarding form (ERSF01)", W - M - font.widthOfTextAtSize("Client onboarding form (ERSF01)", 9), H - 30, 9, font, GREY);
    y = H - 54;
  };
  const need = (h: number) => { if (y - h < FOOT) newPage(); };
  newPage();
  put(safe(v.company), M, y - 8, 18, bold); y -= 30;
  put(safe(`${KIND_LABEL[v.kind]} · submission ${v.submissionNo} · received ${v.submittedAt}`), M, y, 9, font, GREY); y -= 20;
  for (const s of formSections(v.kind, v.form)) {
    need(40);
    page.drawRectangle({ x: M, y: y - 6, width: CW, height: 20, color: accent });
    put(safe(s.title), M + 8, y, 10.5, bold, WHITE); y -= 24;
    for (const [label, value] of s.rows) {
      const ll = wrapText(safe(label), LABEL_W - 8, (t) => bold.widthOfTextAtSize(t, 8.5));
      const vl = wrapText(safe(value), CW - LABEL_W, (t) => font.widthOfTextAtSize(t, 9.5));
      const n = Math.max(ll.length, vl.length);
      for (let i = 0; i < n; i++) {
        need(13);
        put(ll[i] ?? "", M, y, 8.5, bold, GREY); put(vl[i] ?? "", M + LABEL_W, y, 9.5, font); y -= 13;
      }
      need(8); page.drawLine({ start: { x: M, y: y + 6 }, end: { x: W - M, y: y + 6 }, thickness: 0.5, color: LINE }); y -= 6;
    }
    y -= 10;
  }
  const pages = doc.getPages();
  pages.forEach((p, i) => {
    const t = `Page ${i + 1} of ${pages.length}`;
    p.drawText(t, { x: W - M - font.widthOfTextAtSize(t, 8), y: 30, size: 8, font, color: GREY });
    p.drawText(safe("As submitted by the client. Confidential."), { x: M, y: 30, size: 8, font, color: GREY });
  });
  return { bytes: await doc.save(), pages: pages.length, text };
}
export const onboardingFileName = (company: string, no: number) => `${company.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "client"}-onboarding-form-submission-${no}.pdf`;
