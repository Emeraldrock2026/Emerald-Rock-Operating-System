import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
/** Plain-text policy download. No browser HTML, remote files or unsanitised executable markup. */
export async function leavePolicyPdf(title: string, body: string, version: number, status: string) {
  const doc = await PDFDocument.create(); const font = await doc.embedFont(StandardFonts.Helvetica); const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const safe = (s: string) => s.replace(/[^\x20-\x7e\n]/g, (x) => ({ "’": "'", "–": "-", "—": "-", "£": "GBP ", "→": " to ", "‘": "'" }[x] ?? " "));
  let page = doc.addPage([595.28, 841.89]), y = 788;
  const next = () => { page.drawText(`Version ${version} - ${status} - Page ${doc.getPageCount()}`, { x: 40, y: 25, size: 9, font }); page = doc.addPage([595.28, 841.89]); y = 788; };
  for (const text of [safe(title), `Version ${version} - ${status}`, "", ...safe(body).split("\n")]) {
    const size = text === safe(title) ? 17 : 10; const f = text === safe(title) ? bold : font; let line = "";
    for (const word of text.split(/\s+/)) {
      if (f.widthOfTextAtSize(line + " " + word, size) > 510 && line) { if (y < 65) next(); page.drawText(line, { x: 40, y, size, font: f, color: rgb(.08,.14,.13) }); y -= size + 5; line = ""; }
      // Long uninterrupted content is cut into fitting segments rather than clipped.
      let rest = word; while (f.widthOfTextAtSize(rest, size) > 510) { const n = Math.max(1, Math.floor(rest.length * 500 / f.widthOfTextAtSize(rest, size))); if (y < 65) next(); page.drawText(rest.slice(0,n), { x:40,y,size,font:f }); y -= size+5; rest = rest.slice(n); }
      line += (line ? " " : "") + rest;
    }
    if (y < 65) next(); if (line) page.drawText(line, { x: 40, y, size, font: f }); y -= size + 7;
  }
  page.drawText(`Version ${version} - ${status} - Page ${doc.getPageCount()}`, { x: 40, y: 25, size: 9, font }); return doc.save();
}
export function downloadLeaveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob); const a = document.createElement("a"); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
