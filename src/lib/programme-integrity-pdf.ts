import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage, type RGB } from "pdf-lib";
import { comparisonActivityRows, type ComparisonStatus } from "./domain/programme-integrity/comparison-presentation";
import { sourceFormatLabel } from "./domain/programme-integrity/native";
import { pdfSafe, wrapText } from "@/lib/domain/reports";
import type { ContractReview } from "@/lib/domain/programme-integrity/contract-review";
import { CHECK_GROUPS, CHECK_HELP, COMPARED_FIELD_LABEL, comparedValue, describeFinding, describeLimit, describeResult, describeWeight, THRESHOLD_FIELDS, type ActivityLabels } from "@/lib/domain/programme-integrity/presentation";
import { STATUS_LABEL, type SessionAssessment } from "@/lib/domain/programme-integrity/session";
import type { CheckResult, CheckStatus } from "@/lib/domain/programme-integrity/types";
import { REPORT_TIMEZONE, reportTimestamp, sourceDate } from "@/lib/domain/programme-integrity/dates";

export const INTEGRITY_PDF_TITLE = "PlanSure — Programme Integrity Assessment";
/** Evidence rows printed per check and per comparison list. The spreadsheet and JSON downloads always hold every item. */
export const PDF_EVIDENCE_LIMIT = 500;
export interface IntegrityPdfInput {
  /** The exact assessment on screen. Nothing is recalculated here. */
  result: SessionAssessment;
  labels: ActivityLabels;
  businessName: string;
  /** The business's brand colour; a colour too pale for print falls back to dark emerald. */
  colour: string;
  logo: { bytes: ArrayBuffer | Uint8Array; mime: string } | null;
  project: { reference: string; name: string } | null;
  /** Typed by the person running the check; the file itself carries no revision label. */
  revision: string;
  /** No longer read: the run date is always shown in UK time (see domain/programme-integrity/dates.ts). */
  timezone?: string;
  contractReview: ContractReview | null;
}
export interface IntegrityPdf { bytes: Uint8Array; pages: number; logoUsed: boolean; /** Every piece of text drawn, in order, for checking. */ text: string[] }

const W = 595.28, H = 841.89, M = 42, TOP = H - 84, BOTTOM = 54, CW = W - 2 * M;
const INK = rgb(0.09, 0.11, 0.1), MUTED = rgb(0.36, 0.39, 0.38), RULE = rgb(0.82, 0.85, 0.83), BLACK = rgb(0.03, 0.05, 0.04), WHITE = rgb(1, 1, 1), TINT = rgb(0.955, 0.97, 0.962);
const EMERALD = rgb(0.06, 0.33, 0.25);
const STATUS_COLOUR: Record<CheckStatus, RGB> = { pass: rgb(0.05, 0.42, 0.25), fail: rgb(0.7, 0.12, 0.12), notAssessed: rgb(0.6, 0.38, 0.02), notApplicable: MUTED };
const COMPARISON_INK = { Changed: STATUS_COLOUR.fail, Added: STATUS_COLOUR.fail, Deleted: STATUS_COLOUR.fail, Unchanged: STATUS_COLOUR.pass };
const COMPARISON_TINT = { Changed: rgb(0.99, 0.95, 0.95), Added: rgb(0.99, 0.95, 0.95), Deleted: rgb(0.99, 0.95, 0.95), Unchanged: rgb(0.94, 0.98, 0.95) };
const REVIEW_LABEL = { pending: "Not reviewed yet", reviewed: "Reviewed", issue: "Issue found" } as const;

function accent(hex: string): RGB {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return EMERALD;
  const n = parseInt(m[1]!, 16), r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  // Headings and table heads carry white or sit on white, so the colour has to be dark.
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.32 ? EMERALD : rgb(r, g, b);
}
const clean = (s: string) => pdfSafe(s.replace(/→/g, "->").replace(/≥/g, ">=").replace(/≤/g, "<=")).replace(/\n{3,}/g, "\n\n");

/**
 * The downloadable report: a light, printable A4 document built in the browser from the assessment already on screen.
 * It adds no judgement of its own. Nothing is uploaded or stored.
 */
export async function buildIntegrityPdf(i: IntegrityPdfInput): Promise<IntegrityPdf> {
  const { report, audit, comparison, comparisonIssue } = i.result, s = report.summary, perDay = report.profile.hoursPerDay;
  const doc = await PDFDocument.create();
  const made = new Date(audit.createdAt), stamp = Number.isNaN(made.getTime()) ? new Date(0) : made;
  doc.setTitle(`${INTEGRITY_PDF_TITLE} - ${clean(report.programme.name)}`); doc.setAuthor(clean(i.businessName) || "Emerald Rock OS"); doc.setCreator("Emerald Rock OS");
  doc.setProducer("Emerald Rock OS"); doc.setCreationDate(stamp); doc.setModificationDate(stamp);
  const font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const brand = accent(i.colour);
  let logo: PDFImage | null = null;
  try {
    if (i.logo?.mime === "image/png") logo = await doc.embedPng(i.logo.bytes);
    else if (i.logo && /jpe?g/.test(i.logo.mime)) logo = await doc.embedJpg(i.logo.bytes);
  } catch { logo = null; }
  const business = clean(i.businessName).trim() || "Emerald Rock";
  const text: string[] = [];
  const fit = (t: string, f: PDFFont, size: number, width: number) => { let out = t; while (out.length > 1 && f.widthOfTextAtSize(out, size) > width) out = `${out.slice(0, -4)}...`; return out; };

  let page!: PDFPage; let y = 0; let tableHead: (() => void) | null = null;
  const newPage = () => {
    page = doc.addPage([W, H]);
    page.drawRectangle({ x: 0, y: H - 12, width: W, height: 12, color: BLACK });
    page.drawRectangle({ x: 0, y: H - 15, width: W, height: 3, color: brand });
    if (logo) { const sc = logo.scaleToFit(150, 38); page.drawImage(logo, { x: M, y: H - 26 - sc.height, width: sc.width, height: sc.height }); }
    else page.drawText(fit(business, bold, 14, 260), { x: M, y: H - 52, size: 14, font: bold, color: brand });
    const right = INTEGRITY_PDF_TITLE, sub = fit(clean(report.programme.name), font, 8, 250);
    page.drawText(right, { x: W - M - bold.widthOfTextAtSize(right, 9), y: H - 42, size: 9, font: bold, color: INK });
    page.drawText(sub, { x: W - M - font.widthOfTextAtSize(sub, 8), y: H - 54, size: 8, font, color: MUTED });
    page.drawLine({ start: { x: M, y: H - 70 }, end: { x: W - M, y: H - 70 }, thickness: 0.6, color: RULE });
    y = TOP;
    const head = tableHead;
    if (head) { tableHead = null; head(); tableHead = head; }
  };
  const ensure = (h: number) => { if (y - h < BOTTOM) newPage(); };
  const wrap = (t: string, f: PDFFont, size: number, width: number) => wrapText(clean(t), width, (x) => f.widthOfTextAtSize(x, size));
  const para = (t: string, o: { f?: PDFFont; size?: number; colour?: RGB; x?: number; width?: number; after?: number } = {}) => {
    const f = o.f ?? font, size = o.size ?? 9, lh = size + 3.5;
    for (const line of wrap(t, f, size, o.width ?? CW)) { ensure(lh); if (line) page.drawText(line, { x: o.x ?? M, y: y - size, size, font: f, color: o.colour ?? INK }); y -= lh; }
    y -= o.after ?? 2; text.push(clean(t));
  };
  const heading = (t: string) => {
    ensure(120); y -= 10;
    page.drawText(clean(t), { x: M, y: y - 13, size: 13, font: bold, color: brand }); y -= 18;
    page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 1.2, color: brand }); y -= 8; text.push(clean(t));
  };
  const subheading = (t: string, colour: RGB = INK) => { ensure(104); y -= 6; page.drawText(fit(clean(t), bold, 10.5, CW), { x: M, y: y - 10.5, size: 10.5, font: bold, color: colour }); y -= 16; text.push(clean(t)); };

  interface Cell { t: string; bold?: boolean; colour?: RGB }
  const row = (cells: (string | Cell)[], widths: number[], o: { head?: boolean; shade?: boolean; size?: number; comparisonStatus?: ComparisonStatus } = {}) => {
    const size = o.size ?? 8, lh = size + 3, pad = 4;
    const cs = cells.map((c) => (typeof c === "string" ? { t: c } : c));
    const wrapped = cs.map((c, k) => wrap(c.t, o.head || c.bold ? bold : font, size, (widths[k] ?? 60) - 2 * pad));
    const n = Math.max(1, ...wrapped.map((l) => l.length)), whole = Math.floor((TOP - BOTTOM - 2 * pad) / lh);
    let done = 0;
    while (done < n) {
      const room = Math.floor((y - BOTTOM - 2 * pad) / lh);
      // A row moves to the next page whole when it can; a row taller than a page continues across pages.
      if (room < 1 || (done === 0 && n <= whole && room < n)) { newPage(); continue; }
      const take = Math.min(room, n - done), h = take * lh + 2 * pad;
      if (o.head) page.drawRectangle({ x: M, y: y - h, width: CW, height: h, color: brand });
      else if (o.comparisonStatus) {
        page.drawRectangle({ x: M, y: y - h, width: CW, height: h, color: COMPARISON_TINT[o.comparisonStatus] });
        page.drawRectangle({ x: M, y: y - h, width: 2, height: h, color: COMPARISON_INK[o.comparisonStatus] });
      }
      else if (o.shade) page.drawRectangle({ x: M, y: y - h, width: CW, height: h, color: TINT });
      let x = M;
      cs.forEach((c, k) => {
        const f = o.head || c.bold ? bold : font;
        (wrapped[k] ?? []).slice(done, done + take).forEach((line, j) => { if (line) page.drawText(line, { x: x + pad, y: y - pad - size - j * lh + 1, size, font: f, color: o.head ? WHITE : c.colour ?? INK }); });
        x += widths[k] ?? 60;
      });
      page.drawLine({ start: { x: M, y: y - h }, end: { x: W - M, y: y - h }, thickness: 0.4, color: RULE });
      y -= h; done += take;
    }
    text.push(cs.map((c) => clean(c.t)).join(" | "));
  };
  const table = (head: string[], widths: number[], rows: (string | Cell)[][], comparisonStatus?: ComparisonStatus) => {
    // Never leave a table head alone at the foot of a page.
    ensure(80);
    const h = () => row(head, widths, { head: true });
    h(); tableHead = h;
    rows.forEach((r, k) => row(r, widths, { shade: k % 2 === 1, ...(comparisonStatus ? { comparisonStatus } : {}) }));
    tableHead = null; y -= 8;
  };
  const status = (c: CheckStatus): Cell => ({ t: STATUS_LABEL[c], bold: true, colour: STATUS_COLOUR[c] });

  // ---- Cover details
  newPage();
  para(INTEGRITY_PDF_TITLE, { f: bold, size: 19, colour: brand, after: 1 });
  para(report.programme.name, { f: bold, size: 12, after: 6 });
  const KV = [128, CW - 128];
  const kv = (rows: [string, string][]) => { rows.forEach(([k, v], n) => row([{ t: k, bold: true, colour: MUTED }, v], KV, { shade: n % 2 === 1, size: 8.5 })); y -= 8; };
  const dataDate = sourceDate(report.programme.dataDate);
  kv([
    ["Programme", report.programme.name],
    ["Programme file", `${audit.source.fileName} (${audit.source.sizeBytes.toLocaleString("en-GB")} bytes)`],
    ["Project reference", i.project ? `${i.project.reference} - ${i.project.name}` : "No project selected"],
    ["Revision", i.revision.trim() || "Not stated"],
    ["Source format", `${sourceFormatLabel(report.programme.sourceFormat)}${report.programme.projectId ? ` (project ID ${report.programme.projectId} in the file)` : ""}`],
    ["Data date", `${dataDate} (${audit.dataDateSource === "file" ? "from the file" : "confirmed by the person running the check"})`],
    ["Baseline", audit.baseline ? `${audit.baseline.fileName} (separate accepted baseline file, confirmed by the person running the check)` : "No separate baseline file supplied"],
    ["Assessment status", s.score === null ? "No score: nothing could be assessed" : s.provisional ? "Provisional - not acceptance of the programme" : "All applicable checks assessed - not acceptance of the programme"],
    ["Run date", `${reportTimestamp(audit.createdAt)} (UK time, ${REPORT_TIMEZONE})`],
    ["File fingerprint", `SHA-256 ${audit.source.sha256}`],
    ["Versions", `Engine ${audit.engineVersion}; reader ${audit.source.parserVersion}; profile ${audit.profileId}`],
  ]);

  // ---- Summary
  heading("Summary");
  const boxes: [string, string, string][] = [
    ["Integrity score", s.score === null ? "No score" : `${s.score}`, s.score === null ? "Nothing could be assessed" : `out of 100${s.provisional ? " - provisional" : ""}`],
    ["Coverage", s.coverage === null ? "None" : `${s.coverage}%`, "of the applicable checks, by weight, could be assessed"],
    ["Activities", `${s.eligible}`, `assessed of ${s.activities}; ${s.remaining} unfinished; ${s.excludedActivities} summaries and similar left out`],
    ["Relationships", `${s.relationships}`, `${s.excludedRelationships} to or from summaries left out`],
  ];
  const bw = (CW - 3 * 8) / 4, bh = 70; ensure(bh + 8);
  boxes.forEach(([label, value, note], k) => {
    const x = M + k * (bw + 8);
    page.drawRectangle({ x, y: y - bh, width: bw, height: bh, borderColor: RULE, borderWidth: 0.8, color: k === 0 ? TINT : WHITE });
    page.drawRectangle({ x, y: y - 3, width: bw, height: 3, color: k === 0 ? brand : BLACK });
    page.drawText(label.toUpperCase(), { x: x + 7, y: y - 16, size: 6.5, font: bold, color: MUTED });
    page.drawText(value, { x: x + 7, y: y - 38, size: 18, font: bold, color: k === 0 ? brand : INK });
    wrap(note, font, 6.5, bw - 14).slice(0, 3).forEach((l, j) => page.drawText(l, { x: x + 7, y: y - 49 - j * 8, size: 6.5, font, color: MUTED }));
    text.push(`${label}: ${value} ${note}`);
  });
  y -= bh + 10;
  const counts: [CheckStatus, number][] = [["pass", s.passed], ["fail", s.failed], ["notAssessed", s.notAssessed], ["notApplicable", s.notApplicable]];
  ensure(16);
  let cx = M;
  page.drawText("Checks by result:", { x: cx, y: y - 9, size: 9, font: bold, color: INK }); cx += bold.widthOfTextAtSize("Checks by result:", 9) + 10;
  for (const [st, n] of counts) { const t = `${STATUS_LABEL[st]} ${n}`; page.drawText(t, { x: cx, y: y - 9, size: 9, font: bold, color: STATUS_COLOUR[st] }); cx += bold.widthOfTextAtSize(t, 9) + 16; }
  text.push(`Checks by result: ${counts.map(([st, n]) => `${STATUS_LABEL[st]} ${n}`).join(", ")}`);
  y -= 20;
  para(s.provisional ? "This score is provisional and is not acceptance of the programme." : "This score is not acceptance of the programme.", { f: bold, size: 9.5 });
  para(`${s.provisional ? `${s.notAssessed} check${s.notAssessed === 1 ? "" : "s"} could not be assessed${s.failed ? " and some findings need review" : ""}, so the score covers only part of the picture. ` : ""}It is an engineering screen of the file as exported: dates and float are not recalculated, and it says nothing about contractual acceptance, liability or entitlement.`);
  para("Score = weight of checks passed / weight of checks assessed. Checks that are not applicable are left out of both score and coverage. The Emerald Rock profile is inspired by the DCMA 14-point assessment and is not a DCMA certification. The critical path test and CPLI need verified evidence from the planning software and are never estimated here.", { colour: MUTED });
  if (report.disclaimer) para(report.disclaimer, { colour: MUTED });
  para(`Durations, float and lags are shown in hours exactly as in the file, with days at ${perDay} h/day alongside for reading. Programme dates are shown as DD/MM/YYYY, with the time where the file gives one, in the programme's own local time; they are never converted between time zones. The run date is the time this report was produced, in UK time. No AI was used to produce any part of this report.`, { colour: MUTED, after: 4 });
  if (report.importWarnings.length) {
    subheading(`Import notes (${report.importWarnings.length})`);
    for (const w of report.importWarnings) para(`- ${w}`, { size: 8.5 });
  }

  // ---- Profile
  heading("Profile and thresholds");
  const pr = report.profile as unknown as Record<string, unknown>;
  table(["Setting", "Value used"], [CW * 0.58, CW * 0.42], [
    ["Profile", report.profile.id],
    ["Working hours per day", `${perDay} h`],
    ["Resource loading required", report.profile.requireResourceLoading ? "Yes" : "No"],
    ["Legitimate open starts", report.profile.allowedOpenStarts.length ? report.profile.allowedOpenStarts.map((u) => i.labels.get(u)?.code ?? u).join(", ") : "None named"],
    ["Legitimate open finishes", report.profile.allowedOpenFinishes.length ? report.profile.allowedOpenFinishes.map((u) => i.labels.get(u)?.code ?? u).join(", ") : "None named"],
    ...THRESHOLD_FIELDS.map((f): string[] => [f.label, `${String(pr[f.key] ?? "Not set")}${f.unit === "%" ? "%" : ` ${f.unit}`}`]),
  ]);

  // ---- Check results
  heading("Check results");
  const byId = new Map(report.checks.map((c) => [c.id, c]));
  const grouped = CHECK_GROUPS.map((g) => ({ title: g.title, checks: g.ids.map((id) => byId.get(id)).filter((c): c is CheckResult => !!c) })).filter((g) => g.checks.length);
  const listed = new Set(grouped.flatMap((g) => g.checks.map((c) => c.id)));
  const other = report.checks.filter((c) => !listed.has(c.id));
  if (other.length) grouped.push({ title: "Other checks", checks: other });
  const CK = [CW * 0.29, CW * 0.14, CW * 0.19, CW * 0.19, CW * 0.11, CW * 0.08];
  for (const g of grouped) {
    subheading(g.title);
    table(["Check", "Outcome", "Result", "Threshold", "Weight", "Items"], CK, g.checks.map((c) => [{ t: c.label, bold: true }, status(c.status), describeResult(c), describeLimit(c), c.weight > 0 ? `${c.weight}` : "Not scored", `${c.findings.length}`]));
  }

  // ---- Evidence
  heading("Findings and evidence by check");
  para("Every check is listed with its method note. Where the check found items, each activity or relationship is shown with the values read from the file.", { colour: MUTED, after: 4 });
  const EV = [CW * 0.42, CW * 0.58];
  for (const g of grouped) for (const c of g.checks) {
    ensure(96); y -= 4;
    page.drawRectangle({ x: M, y: y - 18, width: 3, height: 18, color: STATUS_COLOUR[c.status] });
    page.drawText(fit(clean(c.label), bold, 10.5, CW - 120), { x: M + 9, y: y - 13, size: 10.5, font: bold, color: INK });
    const st = STATUS_LABEL[c.status];
    page.drawText(st, { x: W - M - bold.widthOfTextAtSize(st, 9), y: y - 13, size: 9, font: bold, color: STATUS_COLOUR[c.status] });
    y -= 24; text.push(`${clean(c.label)} - ${st}`);
    para(`Result: ${describeResult(c)}. Threshold: ${describeLimit(c)}. ${describeWeight(c)}. Severity ${c.severity}.`, { size: 8.5 });
    if (CHECK_HELP[c.id]) para(CHECK_HELP[c.id] ?? "", { size: 8.5, colour: MUTED });
    if (c.note) para(`${c.status === "notAssessed" ? "Why it wasn't assessed: " : "Method: "}${c.note}`, { size: 8.5, colour: MUTED });
    if (c.findings.length) {
      y -= 2;
      table([`Activity or relationship (${c.findings.length})`, "Evidence from the file"], EV, c.findings.slice(0, PDF_EVIDENCE_LIMIT).map((f) => { const d = describeFinding(f, i.labels, perDay); return [{ t: d.title, bold: true }, [d.reason, d.detail].filter(Boolean).join("\n") || "Listed by the check"]; }));
      if (c.findings.length > PDF_EVIDENCE_LIMIT) para(`Showing the first ${PDF_EVIDENCE_LIMIT} of ${c.findings.length}. The spreadsheet download lists every item.`, { size: 8, colour: MUTED });
    } else para(c.status === "pass" ? "No items found." : c.status === "fail" ? "No individual items are listed for this check." : "No items to list.", { size: 8.5, colour: MUTED, after: 6 });
  }

  // ---- Baseline comparison
  heading("Baseline comparison");
  if (!audit.baseline) para("No separate accepted baseline file was supplied, so no revision comparison was made.");
  else if (!comparison) para(comparisonIssue ?? "The two files could not be compared.");
  else {
    para(`From ${audit.baseline.fileName} to ${audit.source.fileName}. A list of differences matched by exact activity ID. It is separate from the integrity score and does not judge whether a change is acceptable.`, { after: 2 });
    para(`Baseline fingerprint: SHA-256 ${audit.baseline.sha256}`, { size: 8, colour: MUTED, after: 6 });
    table(["Difference", "Count"], [CW * 0.7, CW * 0.3], [["Activities added", `${comparison.added.length}`], ["Activities removed", `${comparison.removed.length}`], ["Activities changed", `${comparison.changed.length}`], ["Relationships added", `${comparison.addedRelationships.length}`], ["Relationships removed", `${comparison.removedRelationships.length}`]]);
    const capped = (n: number) => { if (n > PDF_EVIDENCE_LIMIT) para(`Showing the first ${PDF_EVIDENCE_LIMIT} of ${n}. The full report (JSON) download has them all.`, { size: 8, colour: MUTED }); };
    const comparisonCell = (st: ComparisonStatus): Cell => ({ t: st, bold: true, colour: COMPARISON_INK[st] });
    const acts = (title: string, items: { code: string; name: string | null | undefined }[], st: ComparisonStatus) => {
      if (!items.length) return;
      subheading(`${title} (${items.length})`);
      table(["Status", "Activity ID", "Name"], [CW * 0.16, CW * 0.24, CW * 0.6], items.slice(0, PDF_EVIDENCE_LIMIT).map((a) => [comparisonCell(st), { t: a.code, bold: true }, a.name || "No name"]), st); capped(items.length);
    };
    const links = (title: string, items: readonly (readonly [string, string, string | null, number | null])[], st: ComparisonStatus) => { if (!items.length) return; subheading(`${title} (${items.length})`); table(["Status", "From", "To", "Type", "Lag"], [CW * 0.16, CW * 0.25, CW * 0.25, CW * 0.14, CW * 0.2], items.slice(0, PDF_EVIDENCE_LIMIT).map((l) => [comparisonCell(st), l[0], l[1], l[2] ?? "Unknown", l[3] === null ? "Unknown" : `${l[3]} h`]), st); capped(items.length); };
    if (comparison.changed.length) {
      subheading(`Activities changed (${comparison.changed.length})`);
      table(["Status", "Activity", "Field", "Baseline", "Current"], [CW * 0.12, CW * 0.22, CW * 0.16, CW * 0.25, CW * 0.25], comparison.changed.slice(0, PDF_EVIDENCE_LIMIT).flatMap((a) => a.changes.map((ch, k): (string | Cell)[] => [comparisonCell("Changed"), k === 0 ? { t: `${a.code}${a.name ? ` - ${a.name}` : ""}`, bold: true } : "", COMPARED_FIELD_LABEL[ch.field] ?? ch.field, comparedValue(ch.field, ch.previous, perDay), comparedValue(ch.field, ch.current, perDay)])), "Changed");
      capped(comparison.changed.length);
    }
    acts("Activities added", comparison.added, "Added"); acts("Activities removed", comparison.removed, "Deleted");
    links("Relationships added", comparison.addedRelationships, "Added"); links("Relationships removed", comparison.removedRelationships, "Deleted");
    const additional = comparisonActivityRows(comparison, i.labels);
    acts("Activities with relationship changes only", additional.filter((a) => a.status === "Changed"), "Changed");
    acts("Activities unchanged", additional.filter((a) => a.status === "Unchanged"), "Unchanged");
    para("Unchanged means no differences in the compared activity fields or relationships. Calendars and other fields are not compared. Activities with relationship changes only are labelled Changed separately; the activity-field and relationship counts above are not altered.", { size: 8, colour: MUTED });
    if (comparison.note) para(comparison.note, { size: 8, colour: MUTED });
  }

  // ---- Contract review, only when the person recorded one
  if (i.contractReview) {
    heading(`Manual contract review (${i.contractReview.form === "Generic" ? "other or bespoke form" : i.contractReview.form})`);
    para("A person's own review notes, recorded by the reviewer named. They are separate from the integrity score, do not change it, and do not establish acceptance, liability or entitlement.", { after: 2 });
    if (i.contractReview.note) para(i.contractReview.note, { size: 8.5, colour: MUTED, after: 6 });
    table(["Item", "Finding", "Evidence relied on", "Reviewer"], [CW * 0.26, CW * 0.14, CW * 0.38, CW * 0.22], i.contractReview.items.map((it) => [{ t: it.label, bold: true }, REVIEW_LABEL[it.status], it.evidence?.trim() || "None recorded", it.reviewer || "-"]));
  }

  heading("About this report");
  para("Produced in the browser from the assessment shown on screen. It was not saved: the programme file was not stored, and this report is not held in Emerald Rock OS. Keep this file if you need a record.");
  para(`The same file and profile always give the same result. Engine ${audit.engineVersion}; reader ${audit.source.parserVersion}; profile ${audit.profileId}.`, { colour: MUTED });

  const pages = doc.getPages();
  const left = fit(`${business} - ${INTEGRITY_PDF_TITLE} - Engineering screen only; not acceptance of the programme.`, font, 7, CW - 70);
  pages.forEach((pg, k) => {
    const n = `Page ${k + 1} of ${pages.length}`;
    pg.drawLine({ start: { x: M, y: 40 }, end: { x: W - M, y: 40 }, thickness: 0.8, color: brand });
    pg.drawText(left, { x: M, y: 28, size: 7, font, color: MUTED });
    pg.drawText(n, { x: W - M - bold.widthOfTextAtSize(n, 7), y: 28, size: 7, font: bold, color: INK });
  });
  text.push(left, `Page ${pages.length} of ${pages.length}`);
  return { bytes: await doc.save(), pages: pages.length, logoUsed: !!logo, text };
}
