import { LineCapStyle, PDFDocument, StandardFonts, rgb, setCharacterSpacing, type PDFFont, type PDFPage, type RGB } from "pdf-lib";
import { fromDay, toDay, weekdayOf, workCalendar } from "@/lib/domain/plan/calendar";
import { calendarNote, COLUMN_LABEL, PLAN_COLUMNS, legendOf, monthName, scheduleOf, shortDate, type PlanColumn, type PlanContent, type PlanPage } from "@/lib/domain/plan/content";
import { MAX_LEGEND_PRINTED } from "@/lib/domain/plan/legend";
import type { ScheduledActivity } from "@/lib/domain/plan/schedule";
import { pdfSafe, wrapText } from "@/lib/domain/reports";

/**
 * The printed programme, built in the browser from the document on screen. It follows the Emerald Rock proposal
 * programme sheet exactly (dark band with the mountain mark and emerald wireframe, metadata strip, activity table with
 * an aligned timeline, legend, notes and the footer strapline on every page) and fills it only with the programme's own
 * content. Coordinates are points from the top-left corner, as in the source drawing; A3 keeps the same recipe and
 * gives the table more room.
 */
export interface PlanPdfFonts { regular: Uint8Array | ArrayBuffer; light: Uint8Array | ArrayBuffer; semibold: Uint8Array | ArrayBuffer; bold: Uint8Array | ArrayBuffer }
export interface PlanPdfOptions { page?: PlanPage; /** Selawik (the open twin of Segoe UI). Without it the standard PDF sans-serif is used. */ fonts?: PlanPdfFonts | null; generatedAt?: string }
export type PlanPdfScale = "day" | "week" | "month";
export interface PlanPdf { bytes: Uint8Array; pages: number; page: PlanPage; scale: PlanPdfScale; rowHeight: number; rowsPerPage: number[]; fontsEmbedded: boolean; /** Every piece of text drawn, page by page, for checking. */ text: string[][]; /** Where each legend entry was placed, line by line, for checks. */ legend: { x: number; width: number; colour: string | null; label: string }[][] }

export const PLAN_PAGE: Record<PlanPage, { w: number; h: number }> = { A4: { w: 842, h: 595.4 }, A3: { w: 1190.55, h: 841.89 } };
export const PLAN_STRAPLINE = ["PLAN", "CONTROL", "PROTECT", "IMPROVE", "DEVELOP"] as const;
const hex = (h: string): RGB => { const n = parseInt(h.slice(1), 16); return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255); };
const INK = "#102925", GREEN = "#08765E", SOFT = "#556C67", WHITE = "#FFFFFF", GRID = "#DDE7E4", MINT = "#E7F4EF";
const MARK: [number, number][][] = [
  [[357, 281], [364, 269], [429, 187], [461, 163], [505, 109], [519, 111], [558, 155], [575, 192], [601, 209], [648, 274], [587, 292], [548, 302], [484, 306], [416, 273], [357, 281]],
  [[416, 273], [505, 225], [513, 225], [591, 278], [610, 281]],
];
const ROW = 22, MIN_ROW = 16, TABLE_TOP = 209;

interface Column { /** First and last day the column stands for. */ from: number; to: number; label: string; shaded: boolean; weekStart: boolean }
interface Group { from: number; to: number; label: string }
interface Timeline { scale: PlanPdfScale; columns: Column[]; groups: Group[]; width: number; /** Left edge of a day inside the timeline, in points from its start. */ left(day: number): number; right(day: number): number }

/** Chooses the finest scale that stays readable in the width available, and lays the columns out. */
export function planTimeline(startDay: number, finishDay: number, c: PlanContent, available: number): Timeline {
  const cal = workCalendar(c.calendar);
  const inWeek = (d: number) => (c.calendar.workingDays[weekdayOf(d)] ?? false) || cal.isWorking(d);
  const monday = (d: number) => d - weekdayOf(d);
  const dm = (d: number) => `${fromDay(d).slice(8, 10)}`, mon = (d: number) => monthName(Number(fromDay(d).slice(5, 7)) - 1), year = (d: number) => fromDay(d).slice(0, 4);
  const first = monday(startDay), last = monday(finishDay) + 6;
  const days: number[] = [];
  for (let d = first; d <= last; d++) if (inWeek(d)) days.push(d);
  if (days.length && days.length * 12 <= available) {
    const w = Math.min(40, available / days.length);
    const columns = days.map((d, i): Column => ({ from: d, to: d, label: String(Number(dm(d))), shaded: !cal.isWorking(d), weekStart: i === 0 || monday(d) !== monday(days[i - 1]!) }));
    const groups: Group[] = [];
    let seenYear = "";
    days.forEach((d, i) => {
      if (!columns[i]!.weekStart) { groups[groups.length - 1]!.to = i; return; }
      groups.push({ from: i, to: i, label: "" });
    });
    for (const g of groups) {
      const a = days[g.from]!, b = days[g.to]!, wide = (g.to - g.from + 1) * w;
      const y = year(b) !== seenYear ? ` ${year(b)}` : "";
      const full = mon(a) === mon(b) ? `${dm(a)}-${dm(b)} ${mon(b)}${y}` : `${dm(a)} ${mon(a)} - ${dm(b)} ${mon(b)}${y}`;
      g.label = wide >= 84 ? full : wide >= 40 ? `${dm(a)} ${mon(a)}` : wide >= 16 ? String(Number(dm(a))) : "";
      if (wide >= 84) seenYear = year(b);
    }
    const index = new Map(days.map((d, i) => [d, i]));
    const at = (d: number, edge: 0 | 1) => { let x = d; while (!index.has(x) && x >= first && x <= last) x += edge ? -1 : 1; return ((index.get(x) ?? (edge ? days.length - 1 : 0)) + edge) * w; };
    return { scale: "day", columns, groups, width: days.length * w, left: (d) => at(d, 0), right: (d) => at(d, 1) };
  }
  const weeks = Math.round((last + 1 - first) / 7);
  if (weeks * 14 <= available) {
    const w = Math.min(40, available / weeks);
    const columns = Array.from({ length: weeks }, (_, i): Column => ({ from: first + i * 7, to: first + i * 7 + 6, label: w >= 11 ? String(Number(dm(first + i * 7))) : "", shaded: false, weekStart: true }));
    const groups: Group[] = [];
    columns.forEach((col, i) => { const key = fromDay(col.from).slice(0, 7); const g = groups[groups.length - 1]; if (g && fromDay(columns[g.from]!.from).slice(0, 7) === key) g.to = i; else groups.push({ from: i, to: i, label: "" }); });
    let seenYear = "";
    for (const g of groups) { const d = columns[g.from]!.from, wide = (g.to - g.from + 1) * w; const y = year(d) !== seenYear && wide >= 52 ? ` ${year(d)}` : ""; g.label = wide >= 22 ? `${mon(d)}${y}` : ""; if (y) seenYear = year(d); }
    // Inside a week a bar is placed by the working days it covers, so a Friday finish reaches the end of the column.
    const pos = (d: number, edge: 0 | 1) => {
      const i = Math.max(0, Math.min(weeks - 1, Math.floor((d - first) / 7))), s = first + i * 7;
      let total = 0, before = 0;
      for (let x = s; x < s + 7; x++) if (inWeek(x)) { total += 1; if (x < d || (edge && x === d)) before += 1; }
      return (i + (total ? before / total : 0)) * w;
    };
    return { scale: "week", columns, groups, width: weeks * w, left: (d) => pos(d, 0), right: (d) => pos(d, 1) };
  }
  const ym = (d: number) => { const s = fromDay(d); return Number(s.slice(0, 4)) * 12 + Number(s.slice(5, 7)) - 1; };
  const m0 = ym(startDay), months = ym(finishDay) - m0 + 1, w = Math.min(40, available / months);
  const startOf = (m: number) => toDay(`${String(Math.floor(m / 12)).padStart(4, "0")}-${String((m % 12) + 1).padStart(2, "0")}-01`);
  const columns = Array.from({ length: months }, (_, i): Column => {
    const name = monthName((m0 + i) % 12);
    return { from: startOf(m0 + i), to: startOf(m0 + i + 1) - 1, label: w >= 20 ? name : w >= 7 ? name.slice(0, 1) : "", shaded: false, weekStart: (m0 + i) % 12 === 0 || i === 0 };
  });
  const groups: Group[] = [];
  columns.forEach((_, i) => { const y = Math.floor((m0 + i) / 12); const g = groups[groups.length - 1]; if (g && Math.floor((m0 + g.from) / 12) === y) g.to = i; else groups.push({ from: i, to: i, label: String(y) }); });
  for (const g of groups) if ((g.to - g.from + 1) * w < 24) g.label = "";
  const pos = (d: number, edge: 0 | 1) => { const i = Math.max(0, Math.min(months - 1, ym(d) - m0)), col = columns[i]!; return (i + (d - col.from + edge) / (col.to - col.from + 1)) * w; };
  return { scale: "month", columns, groups, width: months * w, left: (d) => pos(d, 0), right: (d) => pos(d, 1) };
}

export async function buildPlanPdf(content: PlanContent, opts: PlanPdfOptions = {}): Promise<PlanPdf> {
  const size: PlanPage = opts.page ?? content.page, { w: W, h: H } = PLAN_PAGE[size];
  const doc = await PDFDocument.create();
  let custom = false;
  let R: PDFFont, S: PDFFont, B: PDFFont, LT: PDFFont;
  const A = await doc.embedFont(StandardFonts.Helvetica);
  try {
    if (!opts.fonts) throw new Error("standard fonts");
    const fontkit = (await import("@pdf-lib/fontkit")).default;
    doc.registerFontkit(fontkit);
    R = await doc.embedFont(opts.fonts.regular, { subset: true }); S = await doc.embedFont(opts.fonts.semibold, { subset: true });
    B = await doc.embedFont(opts.fonts.bold, { subset: true }); LT = await doc.embedFont(opts.fonts.light, { subset: true });
    custom = true;
  } catch {
    R = LT = A; S = B = await doc.embedFont(StandardFonts.HelveticaBold);
  }
  const sets = new Map<PDFFont, Set<number>>();
  const clean = (s: string, f: PDFFont) => {
    const t = (custom && f !== A ? s.replace(/\r\n?/g, "\n").replace(/\t/g, "  ") : pdfSafe(s)).replace(/\n+/g, " ");
    if (!custom || f === A) return t;
    let set = sets.get(f);
    if (!set) { set = new Set(f.getCharacterSet()); sets.set(f, set); }
    return [...t].map((ch) => (set.has(ch.codePointAt(0)!) ? ch : "?")).join("");
  };
  const stamp = new Date(opts.generatedAt ?? `${content.issueDate}T12:00:00Z`);
  const title = content.title.trim() || "Programme";
  doc.setTitle(pdfSafe(`${title} - Rev ${content.revision}`)); doc.setAuthor("Emerald Rock Consultancy"); doc.setCreator("Emerald Rock OS - Plan"); doc.setProducer("Emerald Rock OS");
  if (!Number.isNaN(stamp.getTime())) { doc.setCreationDate(stamp); doc.setModificationDate(stamp); }

  const s = scheduleOf(content), rows = s.rows;
  const right = W - 30, extra = W - 842;
  // Use the editor's order, never the order in which checkboxes were toggled.
  const visible = PLAN_COLUMNS.filter(col => !content.hidden.includes(col));
  const widths: Record<PlanColumn, number> = { duration: 46, start: 65, finish: 65, responsibility: 86, colour: 60, follows: 68 };
  const factor = size === "A3" ? 1.15 : 1;
  const optionalWidth = visible.reduce((n, col) => n + widths[col] * factor, 0);
  const nameWidth = (size === "A3" ? 250 : 148) + (PLAN_COLUMNS.length - visible.length) * 15;
  let left = 30 + nameWidth;
  const cells = visible.map(col => { const cell = { col, x: left, width: widths[col] * factor }; left += cell.width; return cell; });
  const X = { name: 41, L: 30 + nameWidth + optionalWidth };
  const references = new Map(rows.map((row, i) => [row.id, i + 1]));
  const cellValue = (row: ScheduledActivity, col: PlanColumn): string => {
    switch (col) {
      case "duration": return row.kind === "task" ? String(row.duration) : row.kind === "milestone" ? "0" : row.span ? String(row.span) : "";
      case "start": return row.startDay === null ? "" : shortDate(fromDay(row.startDay));
      case "finish": return row.finishDay === null ? "" : shortDate(fromDay(row.finishDay));
      case "responsibility": return row.responsibility.trim();
      case "follows": return row.preds.map(id => references.get(id)).filter((n): n is number => n !== undefined).join(", ") || "—";
      case "colour": return ""; // A swatch, not an unrelated colour string.
    }
  };
  const available = right - X.L;
  const today = toDay(content.start);
  const startDay = s.startDay ?? today, finishDay = s.finishDay ?? startDay;
  const tl = planTimeline(startDay, finishDay, content, available);
  const cw = tl.width / Math.max(1, tl.columns.length);

  // Bottom of the page: footer line, notes growing upward from their line, legend above them.
  const footerY = H - 35.4;
  const notesBase = H - 51.4;
  let page!: PDFPage; let drawn: string[] = [];
  const text: string[][] = [];
  const width = (t: string, f: PDFFont, z: number, space = 0) => f.widthOfTextAtSize(t, z) + space * Math.max(0, [...t].length - 1);
  const put = (x: number, y: number, raw: string, z: number, k: string, f: PDFFont, align = 0, space = 0) => {
    const t = clean(raw, f);
    if (!t) return;
    if (space) page.pushOperators(setCharacterSpacing(space));
    page.drawText(t, { x: x - align * width(t, f, z, space), y: H - y, size: z, font: f, color: hex(k) });
    if (space) page.pushOperators(setCharacterSpacing(0));
    drawn.push(t);
  };
  const fit = (raw: string, f: PDFFont, z: number, max: number, space = 0) => { let t = clean(raw, f); if (width(t, f, z, space) <= max) return t; while (t.length > 1 && width(`${t}...`, f, z, space) > max) t = t.slice(0, -1); return `${t.trimEnd()}...`; };
  const box = (x: number, y: number, w: number, h: number, k: string, r = 0) => {
    if (w <= 0 || h <= 0) return;
    if (!r) { page.drawRectangle({ x, y: H - y - h, width: w, height: h, color: hex(k) }); return; }
    const q = Math.min(r, w / 2, h / 2);
    page.drawSvgPath(`M ${q},0 H ${w - q} Q ${w},0 ${w},${q} V ${h - q} Q ${w},${h} ${w - q},${h} H ${q} Q 0,${h} 0,${h - q} V ${q} Q 0,0 ${q},0 Z`, { x, y: H - y, color: hex(k) });
  };
  const line = (x: number, y: number, x2: number, y2: number, k = GRID, w = 0.55) => page.drawLine({ start: { x, y: H - y }, end: { x: x2, y: H - y2 }, thickness: w, color: hex(k), lineCap: LineCapStyle.Round });
  const diamond = (x: number, y: number, k: string) => page.drawSvgPath("M 0,-5.66 L 5.66,0 L 0,5.66 L -5.66,0 Z", { x, y: H - y, color: hex(k) });

  const noteLines = (() => {
    const n = clean(content.notes.trim(), R);
    if (!n) return [] as string[];
    const label = width("NOTES & ASSUMPTIONS", B, 7.2, 1) + 10;
    const lines = wrapText(n, right - 30 - label, (t) => R.widthOfTextAtSize(t, 8.2));
    const rest = lines.length > 1 ? wrapText(lines.slice(1).join(" "), right - 30, (t) => R.widthOfTextAtSize(t, 8.2)) : [];
    const all = [lines[0] ?? "", ...rest];
    return all.length > 8 ? [...all.slice(0, 7), fit(`${all[7]} ${all.slice(8).join(" ")}`, R, 8.2, right - 30)] : all;
  })();
  // The legend wraps onto as many lines as it needs; the table gives up rows to it, so nothing is clipped or overlaps.
  const cornerNote = tl.scale === "day" ? calendarNote(content.calendar) : "Bars drawn to working days";
  const legendLines = (() => {
    const all = legendOf(content);
    const shown: { colour: string | null; label: string; mark: "swatch" | "diamond" | "none" }[] = (all.length > MAX_LEGEND_PRINTED ? all.slice(0, MAX_LEGEND_PRINTED - 1) : all).map((e) => ({ colour: e.colour, label: e.label, mark: "swatch" }));
    if (rows.some((r) => r.kind === "milestone")) shown.push({ colour: null, label: "Milestone", mark: "diamond" });
    if (all.length > MAX_LEGEND_PRINTED) shown.push({ colour: null, label: `+ ${all.length - MAX_LEGEND_PRINTED + 1} more colours`, mark: "none" });
    const lines: { x: number; width: number; colour: string | null; label: string; mark: "swatch" | "diamond" | "none" }[][] = [[]];
    const firstLimit = right - width(clean(cornerNote, R), R, 8.5) - 16;
    let lx = 30;
    for (const e of shown) {
      const label = fit(e.label, S, 8.6, 150), own = (e.mark === "none" ? 0 : 24) + width(label, S, 8.6);
      if (lx + own > (lines.length === 1 ? firstLimit : right) && lines[lines.length - 1]!.length) { lines.push([]); lx = 30; }
      lines[lines.length - 1]!.push({ x: lx, width: own, colour: e.colour, label, mark: e.mark });
      lx += own + 22;
    }
    return lines;
  })();
  const LEGEND_LINE = 13;
  const legendBase = (last: boolean) => H - 74.4 - (last ? Math.max(0, noteLines.length - 1) * 11 : 0);
  const legendTop = (last: boolean) => legendBase(last) - (legendLines.length - 1) * LEGEND_LINE;
  const tableLimit = (last: boolean) => legendTop(last) - 18;
  // Keep all predecessor references readable, including long lists, on every size/page.
  const cellLines = (row: ScheduledActivity, cell: (typeof cells)[number]) => wrapText(clean(cellValue(row, cell.col), S), cell.width - 12, t => S.widthOfTextAtSize(t, 7.6));
  const minRow = Math.max(MIN_ROW, ...rows.flatMap(row => cells.map(cell => cellLines(row, cell).length * 8.5 + 6)));
  const standardRow = Math.max(ROW, minRow);
  const cap = Math.max(1, Math.floor((tableLimit(false) - TABLE_TOP) / standardRow)), capLast = Math.max(1, Math.floor((tableLimit(true) - TABLE_TOP) / standardRow));
  const onePage = rows.length <= Math.floor((tableLimit(true) - TABLE_TOP) / minRow);
  const rowH = onePage && rows.length > capLast ? (tableLimit(true) - TABLE_TOP) / rows.length : standardRow;
  const chunks: ScheduledActivity[][] = [];
  if (onePage) chunks.push(rows);
  else {
    let i = 0;
    while (i < rows.length) {
      let n = Math.min(cap, rows.length - i);
      // A heading is never left alone at the foot of a page.
      if (i + n < rows.length && n > 1 && rows[i + n - 1]!.kind === "summary") n -= 1;
      chunks.push(rows.slice(i, i + n)); i += n;
    }
    const lastChunk = chunks[chunks.length - 1]!;
    if (lastChunk.length > capLast) { chunks.push(lastChunk.splice(capLast)); }
  }
  if (!chunks.length) chunks.push([]);

  const frame = (pageNo: number, last: boolean) => {
    page = doc.addPage([W, H]); drawn = []; text.push(drawn);
    // Dark band with the emerald wireframe on the right.
    box(-2, -2, W + 4, 112, "#061412");
    for (let i = 0; i < 12; i++) { const y = 12 + 12 * i; for (const j of [0, 2, 4]) { line(565 + extra, y + 66 + j, 728 + extra, y + j, "#116052", 0.43); line(728 + extra, y + j, 842 + extra, y + 41 + j, "#116052", 0.43); } }
    for (let i = -8; i < 7; i++) { const x = 728 + 19 * i + extra, y = 12 + Math.abs(i) * (i < 0 ? 7.69 : 6.83); line(x, y, x, 165, "#14715E", 0.7); line(x + 3, y + 1, x + 3, 165, "#125146", 0.4); }
    box(-2, 110, W + 4, 120, WHITE); box(-2, 108, W + 4, 2, GREEN);
    // The Emerald Rock mountain mark and wordmark.
    for (const p of MARK) for (let i = 0; i + 1 < p.length; i++) { const [x, y] = p[i]!, [x2, y2] = p[i + 1]!; line(105 + (x - 505) * 0.195, 18 + (y - 100) * 0.195, 105 + (x2 - 505) * 0.195, 18 + (y2 - 100) * 0.195, "#10816A", 2.65); }
    put(105, 78, "EMERALD ROCK", 13, WHITE, A, 0.5, 3.1); put(105, 93, "CONSULTANCY", 9.5, "#29AE91", A, 0.5, 3.6);
    line(197, 20, 197, 88, "#37544D");
    // Client, project and programme title.
    const room = W - 220 - 40;
    if (content.client.trim()) put(220, 31, fit(content.client.trim().toUpperCase(), B, 8, room, 1.4), 8, "#65D3B8", B, 0, 1.4);
    const project = content.projectName.trim() || title;
    let z = 25; const tight = 565 + extra - 220 - 14;
    while (z > 16 && width(clean(project, S), S, z) > tight) z -= 1;
    put(220, 62, fit(project, S, z, width(clean(project, S), S, z) > tight ? room : tight), z, WHITE, S);
    if (content.projectName.trim()) put(220, 85, fit(title, LT, 12, room), 12, "#D5E3DF", LT);
    // Metadata strip.
    const meta: [number, string, string][] = [
      [30, "PROJECT REFERENCE", content.projectRef.trim() || "Not set"], [224, "ISSUE DATE / REVISION", `${shortDate(content.issueDate)} / Rev ${content.revision}`],
      [415, "PROGRAMME START", s.startDay === null ? "Not set" : shortDate(fromDay(s.startDay))], [615, "PROGRAMME FINISH", s.finishDay === null ? "Not set" : shortDate(fromDay(s.finishDay))]];
    meta.forEach(([x0, label, val], i) => {
      const x = 30 + (x0 - 30) * ((W - 60) / 782), next = i + 1 < meta.length ? 30 + (meta[i + 1]![0] - 30) * ((W - 60) / 782) : right;
      if (x > 30) line(x - 16, 126, x - 16, 153);
      put(x, 132, label, 7.2, SOFT, B, 0, 1); put(x, 150, fit(val, S, 11.5, next - x - 22), 11.5, x0 >= 415 ? GREEN : INK, S);
    });
    // Table head and timeline head.
    box(30, 168, right - 30, 23, INK); box(30, 191, right - 30, 18, "#EEF3F1");
    put(X.name, 183, "Activity", 9, WHITE, S);
    cells.forEach(cell => put(cell.x + 6, 183, COLUMN_LABEL[cell.col], 8, WHITE, S));
    put(X.name, 203, fit(title, S, 8, X.L - X.name - 12), 8, SOFT, S);
    tl.groups.forEach((g, i) => {
      const w = tl.width / tl.columns.length, x = X.L + g.from * w, gw = (g.to - g.from + 1) * w;
      if (g.label) put(x + gw / 2, 183, fit(g.label, S, 8.6, gw - 4), 8.6, WHITE, S, 0.5);
      if (i) line(x, 168, x, 191, "#49615C");
    });
    tl.columns.forEach((col, i) => { if (col.label) put(X.L + cw * i + cw / 2, 203, col.label, cw < 14 ? 6.4 : 8, SOFT, S, 0.5); });
    // Legend, notes and footer.
    const ly = legendTop(last);
    legendLines.forEach((entries, n) => entries.forEach((e) => {
      const y = ly + n * LEGEND_LINE;
      if (e.mark === "swatch") box(e.x, y - 8, 17, 9, e.colour!, 1);
      if (e.mark === "diamond") diamond(e.x + 8, y - 3.5, INK);
      put(e.x + (e.mark === "none" ? 0 : 24), y, e.label, 8.6, e.mark === "none" ? SOFT : INK, S);
    }));
    put(right, ly, cornerNote, 8.5, SOFT, R, 1);
    if (last && noteLines.length) {
      const top = notesBase - (noteLines.length - 1) * 11;
      put(30, top, "NOTES & ASSUMPTIONS", 7.2, SOFT, B, 0, 1);
      noteLines.forEach((l, i) => put(i === 0 ? 30 + width("NOTES & ASSUMPTIONS", B, 7.2, 1) + 10 : 30, top + i * 11, l, 8.2, SOFT, R));
    }
    line(30, footerY, right, footerY);
    const fy = H - 17, span = Math.min(520, W - 360), cx = W / 2, step = span / (PLAN_STRAPLINE.length - 1);
    PLAN_STRAPLINE.forEach((word, i) => {
      const x = cx - span / 2 + i * step;
      put(x, fy, word, 10.5, GREEN, B, 0.5, 2.6);
      if (i) line(x - step / 2, fy - 9, x - step / 2, fy + 2, "#B5CBC5", 0.6);
    });
    put(30, fy, `REVISION ${content.revision}`.toUpperCase(), 7.2, SOFT, B, 0, 0.8);
    put(right, fy, `PAGE ${pageNo} OF ${chunks.length}`, 7.2, SOFT, B, 1, 0.8);
  };

  chunks.forEach((chunk, p) => {
    frame(p + 1, p === chunks.length - 1);
    const k = rowH / ROW, base = 14.5 * k + (1 - k) * 2;
    chunk.forEach((row, i) => {
      const y = TABLE_TOP + i * rowH, indent = Math.min(row.level, 4) * 8;
      if (row.kind === "summary") box(30, y, right - 30, rowH, MINT);
      tl.columns.forEach((col, j) => { if (col.shaded) box(X.L + j * cw, y, cw, rowH, "#EFF1F1"); });
      for (let j = 0; j <= tl.columns.length; j++) { const strong = j === tl.columns.length || tl.columns[j]!.weekStart; line(X.L + j * cw, y, X.L + j * cw, y + rowH, strong ? "#C4D5D1" : GRID, strong ? 0.55 : 0.3); }
      line(30, y + rowH, right, y + rowH);
      const f = row.kind === "summary" ? B : row.kind === "milestone" ? S : R, nameW = nameWidth - 11 - indent - 8, name = row.name.trim() || (row.kind === "summary" ? "Untitled Section" : row.kind === "milestone" ? "Untitled Milestone" : "Untitled Activity");
      if (width(clean(name, f), f, 8.6) <= nameW) put(X.name + indent, y + base, name, 8.6, INK, f);
      else {
        const lines = wrapText(clean(name, f), nameW, (t) => f.widthOfTextAtSize(t, 7.1));
        const two = rowH >= 19 && lines.length > 1;
        if (two) { put(X.name + indent, y + rowH / 2 - 1.6, lines[0]!, 7.1, INK, f); put(X.name + indent, y + rowH / 2 + 6.4, fit(lines.slice(1).join(" "), f, 7.1, nameW), 7.1, INK, f); }
        else put(X.name + indent, y + base, fit(name, f, 7.6, nameW), 7.6, INK, f);
      }
      cells.forEach(cell => {
        if (cell.col === "colour") { box(cell.x + 6, y + (rowH - 9) / 2, 17, 9, row.colour); return; }
        const lines = cellLines(row, cell);
        const top = y + (rowH - lines.length * 8.5) / 2 + 7;
        lines.forEach((value, j) => put(cell.x + 6, top + j * 8.5, value, 7.6, cell.col === "responsibility" ? row.colour : INK, S));
      });
      if (row.startDay === null || row.finishDay === null) return;
      if (row.kind === "summary") {
        const x1 = X.L + tl.left(row.startDay), x2 = X.L + tl.right(row.finishDay), mid = y + rowH / 2;
        box(x1, mid - 2, Math.max(3, x2 - x1), 4, row.colour);
        line(x1, mid, x1, mid + 5, row.colour, 1); line(x2, mid, x2, mid + 5, row.colour, 1);
        return;
      }
      if (row.kind === "milestone") { diamond(X.L + (tl.left(row.startDay) + tl.right(row.startDay)) / 2, y + rowH / 2, row.colour); return; }
      const top = y + (rowH - 10) / 2;
      if (tl.scale !== "day") { const x1 = tl.left(row.startDay), x2 = tl.right(row.finishDay); box(X.L + x1 + 1.5, top, Math.max(3, x2 - x1 - 3), 10, row.colour, 1.4); return; }
      // Day scale: the bar breaks around days that are not worked, as on the source sheet.
      const inset = Math.min(3, cw / 5);
      let from = -1;
      for (let j = 0; j <= tl.columns.length; j++) {
        const col = tl.columns[j], on = !!col && col.from >= row.startDay && col.from <= row.finishDay && !col.shaded;
        if (on && from < 0) from = j;
        if (!on && from >= 0) { box(X.L + from * cw + inset, top, (j - from) * cw - 2 * inset, 10, row.colour, 1.4); from = -1; }
      }
    });
    if (!rows.length) put(X.name, TABLE_TOP + 14.5, "No activities yet.", 8.6, SOFT, R);
  });
  return { bytes: await doc.save(), pages: chunks.length, page: size, scale: tl.scale, rowHeight: rowH, rowsPerPage: chunks.map((c) => c.length), fontsEmbedded: custom, text,
    legend: legendLines.map((entries) => entries.map((e) => ({ x: e.x, width: e.width, colour: e.colour, label: e.label }))) };
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as BufferSource));
  return Array.from(d, (b) => b.toString(16).padStart(2, "0")).join("");
}
/** ERC-26-0001 Programme Rev A.pdf, with anything a file system dislikes removed. */
export function planFileName(c: PlanContent, page: PlanPage): string {
  const safe = (s: string) => s.replace(/[^A-Za-z0-9 ._-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
  return `${[safe(c.projectRef), safe(c.title) || "Programme", `Rev ${safe(c.revision)}`, page === "A3" ? "A3" : ""].filter(Boolean).join(" - ")}.pdf`;
}
