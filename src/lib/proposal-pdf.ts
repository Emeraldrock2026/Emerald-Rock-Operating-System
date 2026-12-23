import { degrees, PDFDocument, rgb, StandardFonts, type PDFFont, type PDFImage, type PDFPage, type RGB } from "pdf-lib";
import { formatDateGB } from "@/lib/domain/dates";
import { feeBasisStatement, NO_AGREEMENT, tenderHours, tenderReturn } from "@/lib/domain/tender-template";
import { KIND_LABEL, formatHundredths, formatPence, lineBasis, listItems, totalLabel, validityStatement, vatPercent, vatStatement, type ProposalSnapshot } from "@/lib/domain/proposals";
import { agreementValues, feeSummary, mergeAgreement, rateCardText, scheduleRows, termsStatements } from "@/lib/domain/commission-schedule";
import { wrapText } from "@/lib/domain/reports";

/**
 * The client-facing proposal or quotation as a paginated A4 PDF, built only from a snapshot: the document content, its reference,
 * revision, client and consultancy. A draft carries an unmistakable mark on every page; only a finalised revision is clean.
 */
export interface ProposalBrand { colour: string; logo: { bytes: ArrayBuffer; mime: string; onDark: boolean } | null }
export interface DrawnText { page: number; x: number; y: number; width: number; size: number; text: string }
export interface ProposalPdf { bytes: Uint8Array; pages: number; drawn: DrawnText[] }

export const PAGE = { width: 595.28, height: 841.89, margin: 48, foot: 64 } as const;
const W = PAGE.width, H = PAGE.height, M = PAGE.margin, CW = W - 2 * M;
const INK = rgb(0.07, 0.09, 0.08), GREY = rgb(0.38, 0.41, 0.4), LINE = rgb(0.82, 0.84, 0.82), PAPER = rgb(0.945, 0.941, 0.918), DARK = rgb(0.031, 0.043, 0.039), WHITE = rgb(1, 1, 1), ALERT = rgb(0.72, 0.11, 0.11);
const hex = (h: string): RGB => { const m = /^#?([0-9a-f]{6})$/i.exec(h); const n = m ? parseInt(m[1]!, 16) : 0x2f8c6c; return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255); };

export async function buildProposalPdf(s: ProposalSnapshot, opts: { draft: boolean; brand: ProposalBrand }): Promise<ProposalPdf> {
  const c = s.content;
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const known = new Set(font.getCharacterSet());
  // The built-in fonts cover Western European text, £, dashes and curly quotes; anything else is shown as "?" rather than breaking the file.
  const safe = (t: string) => Array.from(t.replace(/\r\n?/g, "\n").replace(/\t/g, "  ")).map((ch) => (ch === "\n" || known.has(ch.codePointAt(0)!) ? ch : "?")).join("");
  const one = (t: string) => safe(t).replace(/\s*\n\s*/g, " ").trim();
  const accent = hex(opts.brand.colour);
  const kind = KIND_LABEL[c.kind];
  const refText = s.reference ?? (opts.draft ? "Reference not yet reserved" : "");
  const revText = opts.draft ? "Draft" : `Rev ${s.revision}`;
  doc.setTitle(one(`${s.reference ?? c.title} ${kind} ${opts.draft ? "DRAFT" : revText}`)); doc.setAuthor(one(s.consultancy)); doc.setCreator("Emerald Rock OS"); doc.setSubject(one(c.title));

  let logo: PDFImage | null = null;
  try {
    if (opts.brand.logo?.mime === "image/png") logo = await doc.embedPng(opts.brand.logo.bytes);
    else if (opts.brand.logo && /jpe?g/.test(opts.brand.logo.mime)) logo = await doc.embedJpg(opts.brand.logo.bytes);
  } catch { logo = null; }

  const drawn: DrawnText[] = [];
  let page!: PDFPage; let pageNo = 0; let y = 0;
  const put = (text: string, x: number, yy: number, size: number, f: PDFFont, color: RGB = INK) => {
    if (!text) return;
    page.drawText(text, { x, y: yy, size, font: f, color });
    drawn.push({ page: pageNo, x, y: yy, width: f.widthOfTextAtSize(text, size), size, text });
  };
  /** One line that must fit: shrinks, then shortens, rather than running off the page. */
  const fit = (text: string, f: PDFFont, size: number, max: number): { text: string; size: number } => {
    let t = one(text), sz = size;
    while (sz > 6.5 && f.widthOfTextAtSize(t, sz) > max) sz -= 0.5;
    while (t.length > 1 && f.widthOfTextAtSize(t, sz) > max) t = `${t.slice(0, -4).trimEnd()}...`;
    return { text: t, size: sz };
  };
  const putFit = (text: string, x: number, yy: number, size: number, f: PDFFont, max: number, color: RGB = INK, align: "left" | "right" = "left") => {
    const r = fit(text, f, size, max);
    put(r.text, align === "right" ? x + max - f.widthOfTextAtSize(r.text, r.size) : x, yy, r.size, f, color);
  };
  const lines = (text: string, f: PDFFont, size: number, width: number) => wrapText(safe(text), width, (t) => f.widthOfTextAtSize(t, size));
  const rule = (yy: number, color: RGB = LINE, thickness = 0.6, x1: number = M, x2: number = W - M) => page.drawLine({ start: { x: x1, y: yy }, end: { x: x2, y: yy }, thickness, color });

  const newPage = (first = false) => {
    page = doc.addPage([W, H]); pageNo += 1;
    if (first) {
      const dark = !logo || !!opts.brand.logo?.onDark;
      const top = opts.draft ? H - 18 : H, bandH = 104;
      page.drawRectangle({ x: 0, y: top - bandH, width: W, height: bandH, color: dark ? DARK : PAPER });
      page.drawRectangle({ x: 0, y: top - bandH - 3, width: W, height: 3, color: accent });
      if (logo) { const sc = logo.scaleToFit(190, 52); page.drawImage(logo, { x: M, y: top - bandH / 2 - sc.height / 2, width: sc.width, height: sc.height }); }
      else putFit(s.consultancy, M, top - bandH / 2 - 6, 18, bold, CW - 170, WHITE);
      putFit(kind.toUpperCase().split("").join(" "), W - M - 160, top - bandH / 2 + 2, 13, bold, 160, dark ? WHITE : INK, "right");
      putFit(opts.draft ? "DRAFT" : revText, W - M - 160, top - bandH / 2 - 14, 9, font, 160, dark ? rgb(0.75, 0.8, 0.77) : GREY, "right");
      y = top - bandH - 40;
    } else {
      const top = opts.draft ? H - 18 : H;
      putFit(s.consultancy, M, top - 34, 9, bold, CW / 2 - 10);
      putFit([kind, refText, revText].filter(Boolean).join("  ·  "), M + CW / 2, top - 34, 8.5, font, CW / 2, GREY, "right");
      rule(top - 42, accent, 1.2);
      y = top - 66;
    }
  };
  const ensure = (h: number) => { if (y - h < PAGE.foot) newPage(); };
  const para = (text: string, size = 10, f: PDFFont = font, color: RGB = INK, x = M, width = CW) => {
    const lead = size * 1.42;
    for (const l of lines(text, f, size, width)) { ensure(lead); put(l, x, y - size, size, f, color); y -= lead; }
  };
  const heading = (label: string, keep = 54) => {
    ensure(keep); y -= 14;
    put(safe(label.toUpperCase()), M, y - 9, 9, bold, accent); y -= 15;
    rule(y); y -= 10;
  };
  const bullets = (text: string) => {
    for (const item of listItems(text)) {
      const ls = lines(item, font, 10, CW - 16);
      ls.forEach((l, i) => { ensure(14.2); if (i === 0) put(safe("•"), M + 2, y - 10, 10, bold, accent); put(l, M + 16, y - 10, 10, font); y -= 14.2; });
      y -= 2;
    }
  };

  // ---- Page one: title, document details, parties ----
  newPage(true);
  for (const l of lines(c.title, bold, 20, CW)) { ensure(26); put(l, M, y - 20, 20, bold); y -= 26; }
  y -= 10;
  const cells: [string, string][] = [["Reference", refText || "-"], ["Revision", revText], ["Date of issue", formatDateGB(c.issue_date)], ["Valid until", formatDateGB(s.valid_until)]];
  const cellW = CW / cells.length;
  ensure(46);
  page.drawRectangle({ x: M, y: y - 42, width: CW, height: 42, color: PAPER });
  cells.forEach(([label, value], i) => {
    put(label.toUpperCase(), M + i * cellW + 10, y - 15, 7, bold, GREY);
    putFit(value, M + i * cellW + 10, y - 31, 10, bold, cellW - 16);
  });
  y -= 60;
  const colW = (CW - 24) / 2;
  const party = (label: string, name: string, rest: string[]) => {
    const out: { text: string; f: PDFFont; size: number; color: RGB }[] = [{ text: label.toUpperCase(), f: bold, size: 7, color: GREY }];
    for (const l of lines(name, bold, 11, colW)) out.push({ text: l, f: bold, size: 11, color: INK });
    for (const r of rest.filter((t) => t.trim())) for (const l of lines(r, font, 9.5, colW)) out.push({ text: l, f: font, size: 9.5, color: INK });
    return out;
  };
  const left = party("Prepared for", s.client_name, [c.attention ? `For the attention of ${c.attention}` : "", c.client_address]);
  const right = party("Prepared by", s.consultancy, [c.author_name, c.author_role]);
  const rows = Math.max(left.length, right.length);
  ensure(Math.min(rows, 12) * 14 + 6);
  for (let i = 0; i < rows; i++) {
    ensure(14);
    const a = left[i], b = right[i];
    if (a) put(a.text, M, y - a.size, a.size, a.f, a.color);
    if (b) put(b.text, M + colW + 24, y - b.size, b.size, b.f, b.color);
    y -= i === 0 ? 13 : 14;
  }
  y -= 8;

  // ---- Body ----
  const t = c.tender;
  /** A labelled row: the label on the left, the wrapped value beside it. Empty values are left out. */
  const kv = (label: string, value: string) => {
    if (!value.trim()) return;
    const lw = 132, lab = lines(label, bold, 8.5, lw - 12), val = lines(value, font, 9.5, CW - lw);
    for (let i = 0; i < Math.max(lab.length, val.length); i++) {
      ensure(13.6);
      if (lab[i]) put(lab[i]!, M, y - 9.5, 8.5, bold, GREY);
      if (val[i]) put(val[i]!, M + lw, y - 9.5, 9.5, font);
      y -= 13.6;
    }
    y -= 5;
  };
  const sub = (label: string) => { ensure(30); put(safe(label.toUpperCase()), M, y - 8, 7.5, bold, GREY); y -= 13; };
  if (t) {
    heading("Contract confirmation note");
    kv("Commencement", t.commencement ? formatDateGB(t.commencement) : "");
    kv("Completion", t.completion ? formatDateGB(t.completion) : "");
    kv("Timesheets to", t.timesheet_contact);
    kv("Invoices to", t.invoice_contact);
    kv("Hours of work", t.hours_of_work);
    kv("Additional disbursements", t.disbursements);
    kv("Payment terms", t.payment_terms);
    kv("Facilities", t.facilities);
    kv("Insurance", t.insurance);

    heading("Schedule 1 – Nature of consultancy services");
    if (t.introduction) { para(t.introduction); y -= 6; }
    if (t.project_summary) { sub("Project summary"); para(t.project_summary); y -= 6; }
    kv("Procurement route", t.procurement_route);
    kv("Form of contract", t.form_of_contract);
    kv("End client", t.end_client);
    kv("Tender return", tenderReturn(t));
    if (listItems(t.key_reviews).length) { sub("Key reviews"); bullets(t.key_reviews); }

    heading("Scope of services by stage", 90);
    for (const st of t.stages.filter((x) => x.included)) {
      ensure(64);
      for (const l of lines(`${st.label}${st.title ? ` – ${st.title}` : ""}`, bold, 11, CW)) { ensure(16); put(l, M, y - 11, 11, bold); y -= 16; }
      if (st.objective) para(st.objective, 9.5, font, GREY);
      y -= 4;
      if (st.actions) { sub("Actions"); para(st.actions, 9.5); y -= 4; }
      if (st.deliverables) { sub("Deliverables"); para(st.deliverables, 9.5); }
      y -= 10;
    }
    const extras = t.extras.filter((x) => x.included && x.text);
    if (extras.length) { sub("Additional deliverables"); bullets(extras.map((x) => x.text).join("\n")); }
  } else if (c.commission) {
    // Schedule 1 holds the dates, scope, deliverables and fee together, once.
    heading("Schedule 1 – Services, dates and fee");
    kv("Commencement", c.commission.dates.commencement ? formatDateGB(c.commission.dates.commencement) : "");
    kv("Completion", c.commission.dates.completion ? formatDateGB(c.commission.dates.completion) : "");
    if (c.scope) { sub("Project summary"); para(c.scope); y -= 4; }
    if (c.programme) { para(c.programme, 9.5); y -= 4; }
  } else {
    if (c.scope) { heading("Scope of services"); para(c.scope); }
    if (listItems(c.deliverables).length) { heading("Deliverables"); bullets(c.deliverables); }
    if (c.programme) { heading("Programme"); para(c.programme); }
    if (listItems(c.assumptions).length) { heading("Assumptions"); bullets(c.assumptions); }
    if (listItems(c.exclusions).length) { heading("Exclusions"); bullets(c.exclusions); }
  }

  // ---- Fees ----
  const m = c.commission;
  if (m) { y -= 4; sub("Stages, scope, deliverables and fee"); } else heading(t ? "Estimate of fee" : "Fees", 150);
  const amountW = 86, basisW = 132, descW = CW - amountW - basisW - 24;
  const xBasis = M + descW + 12, xAmount = W - M - amountW;
  const tableHead = (continued: boolean) => {
    page.drawRectangle({ x: M, y: y - 20, width: CW, height: 20, color: PAPER });
    put(continued ? "DESCRIPTION (CONTINUED)" : "DESCRIPTION", M + 8, y - 13.5, 7.5, bold, GREY);
    put("BASIS", xBasis, y - 13.5, 7.5, bold, GREY);
    const a = "AMOUNT"; put(a, W - M - 8 - bold.widthOfTextAtSize(a, 7.5), y - 13.5, 7.5, bold, GREY);
    y -= 26;
  };
  if (m) {
    // One schedule: each stage with its scope, deliverable, hours, rate and fee. Set-up appears once.
    for (const r of scheduleRows(m)) {
      const title = lines(r.stage, bold, 10, CW - amountW - 12);
      ensure(title.length * 13 + 30);
      title.forEach((l, k) => put(l, M, y - 10 - k * 13, 10, bold));
      if (r.fee !== null) putFit(formatPence(r.fee), xAmount, y - 10, 10, bold, amountW - 8, INK, "right");
      y -= title.length * 13 + 3;
      if (r.qty !== null && r.rate !== null) { put(one(`${formatHundredths(r.qty)} h × ${formatPence(r.rate)} an hour`), M, y - 9, 9, font, GREY); y -= 14; }
      if (r.scope) para(r.scope, 9.5);
      if (r.deliverable) para(`Deliverable: ${r.deliverable}`, 9.5, font, GREY);
      y -= 2; rule(y); y -= 8;
    }
  } else { ensure(70); tableHead(false); }
  if (!c.lines.length) para("No fee lines have been entered.", 9.5, font, GREY);
  if (!m) c.lines.forEach((l, i) => {
    const d = lines(l.description || "(no description)", font, 9.5, descW - 8);
    const b = lines(lineBasis(l), font, 9, basisW);
    const rowH = Math.max(d.length, b.length) * 13 + 9;
    if (y - rowH < PAGE.foot) { newPage(); tableHead(true); }
    d.forEach((t, k) => put(t, M + 8, y - 9.5 - k * 13, 9.5, font));
    b.forEach((t, k) => put(t, xBasis, y - 9.5 - k * 13, 9, font, GREY));
    putFit(formatPence(s.totals.lines[i] ?? 0), xAmount, y - 9.5, 9.5, font, amountW - 8, INK, "right");
    y -= rowH; rule(y + 3);
  });
  const totals: [string, string, boolean][] = [["Subtotal excluding VAT", formatPence(s.totals.subtotal), false]];
  if (s.totals.vat !== null) totals.push([`VAT at ${vatPercent(c)}%`, formatPence(s.totals.vat), false]);
  totals.push([totalLabel(c.vat), formatPence(s.totals.total), true]);
  const vatLines = lines(vatStatement(c), font, 9, CW);
  ensure(totals.length * 18 + 22 + vatLines.length * 12.8);
  y -= 6;
  const boxW = 250, xBox = W - M - boxW;
  for (const [label, value, strong] of totals) {
    if (strong) { rule(y, accent, 1.2, xBox); y -= 5; }
    const f = strong ? bold : font, size = strong ? 11 : 9.5;
    putFit(label, xBox, y - size, size, f, boxW - amountW - 16);
    putFit(value, xAmount, y - size, size, f, amountW - 8, INK, "right");
    y -= 18;
  }
  y -= 4;
  para(vatStatement(c), 9, font, GREY);
  if (m) {
    y -= 4; para(feeSummary(m), 9.5);
    if (listItems(c.deliverables).length) { heading("Additional deliverables"); bullets(c.deliverables); }
    if (listItems(c.assumptions).length) { heading("Assumptions"); bullets(c.assumptions); }
    if (listItems(c.exclusions).length) { heading("Exclusions"); bullets(c.exclusions); }
    heading("Commercial terms");
    for (const x of termsStatements(m.terms)) { sub(x.label); para(x.text, 9.5); y -= 2; }
    const contract = [m.contract.form, m.contract.edition, m.contract.options].filter(Boolean).join(", ");
    if (contract) { sub("Form of contract for the works"); para(contract, 9.5); if (m.contract.amendments) para(`Amendments: ${m.contract.amendments}`, 9.5); if (m.contract.quotation) para(m.contract.quotation, 9.5); }
    if (m.show_rate_card && m.rate_card.length) {
      heading("Rate card");
      para("Hourly rates by grade, excluding VAT. The agreed rate for this commission is shown in the schedule above.", 9, font, GREY);
      for (const g of m.rate_card) kv(g.grade, `${rateCardText(g)} an hour`);
    }
  }
  if (t) {
    y -= 6;
    kv("Basis", t.fee_basis === "estimate" ? "Estimated fee allowance" : "Fixed fee");
    kv("Total hours", `${formatHundredths(tenderHours(t))} h`);
    para(feeBasisStatement(t.fee_basis, s.consultancy), 9.5);
    if (t.fee_note) { y -= 4; para(t.fee_note, 9.5); }
    if (t.timeline) { heading("Timeline"); para(t.timeline); }
    const info = t.client_info.filter((x) => x.included && x.text), excl = t.exclusions.filter((x) => x.included && x.text);
    if (info.length) { heading("Client information required (ERSF06)"); bullets(info.map((x) => x.text).join("\n")); }
    if (excl.length) { heading("Exclusions"); bullets(excl.map((x) => x.text).join("\n")); }
  }

  heading("Validity");
  para(validityStatement(c));
  if (m?.agreement) {
    heading("Consultancy agreement");
    for (const cl of mergeAgreement(m.agreement.clauses, agreementValues(m, { reference: s.reference, clientName: s.client_name }))) {
      if (cl.level === 0 && cl.ref) { y -= 4; sub(`${cl.ref}. ${cl.text}`); }
      else para(cl.ref ? `${cl.ref}  ${cl.text}` : cl.text, 9);
      y -= 2;
    }
  }
  if (t) { heading("Consultancy agreement"); para(t.agreement || NO_AGREEMENT, 9.5); }
  else if (c.terms) { heading("Terms"); para(c.terms, 9.5); }

  // ---- Every page: footer with reference, revision and page number; draft marks ----
  const pages = doc.getPages();
  pages.forEach((pg, i) => {
    page = pg; pageNo = i + 1;
    rule(50);
    const third = CW / 3;
    putFit(opts.draft ? "DRAFT - not for issue" : [refText, revText].filter(Boolean).join("  ·  "), M, 36, 8, opts.draft ? bold : font, third + 40, opts.draft ? ALERT : GREY);
    const mid = fit(s.consultancy, font, 8, third - 50); put(mid.text, W / 2 - font.widthOfTextAtSize(mid.text, mid.size) / 2, 36, mid.size, font, GREY);
    putFit(`Page ${i + 1} of ${pages.length}`, W - M - third + 10, 36, 8, font, third - 10, GREY, "right");
    if (opts.draft) {
      pg.drawRectangle({ x: 0, y: H - 18, width: W, height: 18, color: ALERT });
      const t = "DRAFT PREVIEW  -  NOT FOR ISSUE  -  NOT AN OFFER";
      put(t, W / 2 - bold.widthOfTextAtSize(t, 8.5) / 2, H - 12.5, 8.5, bold, WHITE);
      pg.drawText("DRAFT", { x: 118, y: 250, size: 150, font: bold, color: ALERT, opacity: 0.07, rotate: degrees(52) });
    }
  });
  return { bytes: await doc.save(), pages: pages.length, drawn };
}

export async function sha256OfBytes(bytes: Uint8Array): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
