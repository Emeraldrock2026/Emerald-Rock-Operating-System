import { formatDateGB, type DateOnly } from "./dates";

/**
 * Xero customer invoice CSV for manual import. Nothing here connects to Xero: the business chooses its own blank
 * Xero template (read in the browser only), the file is built from a reviewed draft's frozen lines, and the owner
 * imports it into Xero by hand as a draft, with amounts tax exclusive. The tax type is typed by the owner exactly
 * as it appears in Xero; it is never guessed and no tax amount is worked out.
 */

/** Xero's own column names, without the * that marks a required one. Anything else in a template is refused. */
const KNOWN_COLUMN = /^(ContactName|EmailAddress|(PO|SA)AddressLine[1-4]|(PO|SA)(City|Region|PostalCode|Country)|InvoiceNumber|Reference|InvoiceDate|DueDate|PlannedDate|Total|TaxTotal|InvoiceAmountPaid|InvoiceAmountDue|InventoryItemCode|Description|Quantity|UnitAmount|Discount|LineAmount|AccountCode|TaxType|TaxAmount|TrackingName[12]|TrackingOption[12]|Currency|Type|Sent|Status|BrandingTheme)$/;
const NEEDED = ["ContactName", "InvoiceNumber", "InvoiceDate", "DueDate", "Description", "Quantity", "UnitAmount", "AccountCode", "TaxType"] as const;
export const TEMPLATE_MAX_BYTES = 20_000;

export interface XeroTemplate {
  /** Headings exactly as they are in the business's template, in its order, including any * prefix. */
  headers: string[];
  /** Whether the template began with a byte order mark; the export keeps it the same. */
  bom: boolean;
  /** Whether the template has a Reference column to carry the purchase order. */
  hasReference: boolean;
}
export type TemplateResult = { ok: true; template: XeroTemplate } | { ok: false; error: string };

/** Strict CSV reader. null = malformed (an unclosed quote, or text straight after a closing quote). */
export function parseCsv(text: string): string[][] | null {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  let wasQuoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] as string;
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else { quoted = false; wasQuoted = true; }
      } else cell += ch;
      continue;
    }
    if (ch === '"') {
      if (cell !== "" || wasQuoted) return null;
      quoted = true;
    } else if (ch === ",") { row.push(cell); cell = ""; wasQuoted = false; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = ""; wasQuoted = false;
    } else {
      if (wasQuoted) return null;
      cell += ch;
    }
  }
  if (quoted) return null;
  if (cell !== "" || wasQuoted || row.length > 0) { row.push(cell); rows.push(row); }
  return rows;
}

const bare = (h: string) => (h.startsWith("*") ? h.slice(1) : h);

/** Checks the business's blank Xero template: headings only, all of them Xero's, none repeated, nothing else in it. */
export function parseXeroTemplate(text: string, bom = false): TemplateResult {
  const no = (error: string): TemplateResult => ({ ok: false, error });
  if (text.length > TEMPLATE_MAX_BYTES) return no("That file is too large to be a blank Xero template.");
  if (text.charCodeAt(0) === 0xfeff) { text = text.slice(1); bom = true; }
  if (text.includes("\u0000")) return no("That file isn't a CSV file.");
  const rows = parseCsv(text);
  if (!rows) return no("That file couldn't be read as CSV. Download a fresh template from Xero.");
  const headers = rows[0] ?? [];
  if (headers.length === 0 || headers.every((h) => h.trim() === "")) return no("That file is empty. Download the template from Xero.");
  if (rows.slice(1).some((r) => r.some((c) => c.trim() !== ""))) return no("The template must be blank: headings only, with no invoice lines. Download a fresh one from Xero.");
  if (headers.length > 80) return no("That file has too many columns to be a Xero invoice template.");
  const seen = new Set<string>();
  for (const h of headers) {
    if (!/^\*?[A-Za-z][A-Za-z0-9]*$/.test(h) || !KNOWN_COLUMN.test(bare(h))) return no(`"${h.slice(0, 40)}" isn't a Xero sales invoice heading. Use the template from Xero without changing it.`);
    if (seen.has(bare(h))) return no(`The heading "${bare(h)}" appears twice. Use the template from Xero without changing it.`);
    seen.add(bare(h));
  }
  const missing = NEEDED.filter((n) => !seen.has(n));
  if (missing.length) return no(`The template is missing ${missing.join(", ")}. Use the sales invoice template from Xero.`);
  return { ok: true, template: { headers: [...headers], bom, hasReference: seen.has("Reference") } };
}

export interface ExportForm { contactName: string; invoiceNumber: string; accountCode: string; taxType: string; reference: string }
export type ExportErrors = Partial<Record<keyof ExportForm, string>>;
const LIMITS: Record<keyof ExportForm, number> = { contactName: 255, invoiceNumber: 50, accountCode: 20, taxType: 100, reference: 255 };

/** Text for a CSV cell is written as typed, so anything a spreadsheet could run as a formula is refused, not altered. */
function textError(value: string, max: number, required: boolean, what: string): string | undefined {
  if (value.trim() === "") return required ? `Enter ${what}.` : undefined;
  if (value !== value.trim()) return "Remove the spaces at the start or end.";
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f-\u009f]/.test(value)) return "Remove line breaks and tabs.";
  if (/^[=+\-@]/.test(value)) return "This can't start with =, +, - or @.";
  if (value.length > max) return `Keep this to ${max} characters.`;
  return undefined;
}

export function checkExportForm(f: ExportForm, draftReference: string): ExportErrors {
  const e: ExportErrors = {};
  const set = (k: keyof ExportForm, required: boolean, what: string) => { const m = textError(f[k], LIMITS[k], required, what); if (m) e[k] = m; };
  set("contactName", true, "the contact name exactly as it is in Xero");
  set("invoiceNumber", true, "the Xero invoice number");
  set("accountCode", true, "the account code exactly as it is in Xero");
  set("taxType", true, "the tax rate name exactly as it is in Xero");
  set("reference", false, "");
  if (!e.invoiceNumber && f.invoiceNumber.toLowerCase() === draftReference.toLowerCase()) e.invoiceNumber = "Use the Xero invoice number, not the internal draft reference.";
  return e;
}

export interface ExportLine { id: string; employee_id: string; employee_name: string; work_date: DateOnly; hours: number; rate: number; value: number;
  /** An agreed day rate is pro-rated from the day rate, so hours × the hourly figure need not equal the value. */
  rate_basis?: string | undefined; day_rate?: number | null | undefined; hours_per_day?: number | null | undefined }
export interface ExportDraft { project_reference: string; project_name: string; invoice_date: DateOnly; due_date: DateOnly; total_hours: number; total_value: number }
export interface XeroRow { description: string; quantity: string; unitAmount: string; amount: number }
export interface XeroRows {
  rows: XeroRow[];
  hours: number;
  total: number;
  /** True only when the rows add up to the draft's hours and value to the penny. The file is not offered otherwise. */
  reconciled: boolean;
}

const cents = (n: number) => Math.round(n * 100);
/** hours × rate to the penny, halves rounded up, in whole numbers so it matches the database. */
export const linePence = (hours: number, rate: number) => Math.floor((cents(hours) * cents(rate) + 50) / 100);
// eslint-disable-next-line no-control-regex
const clean = (s: string) => s.replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ").replace(/\s+/g, " ").trim();
const span = (a: DateOnly, b: DateOnly) => (a === b ? formatDateGB(a) : `${formatDateGB(a)} to ${formatDateGB(b)}`);

/**
 * One file row per person and rate: Quantity = hours, UnitAmount = hourly rate excluding VAT. Xero multiplies the two,
 * so where that would differ by a penny from the draft (entries rounded one by one), that person's entries are
 * written one per row instead, which always agrees with the draft.
 */
export function buildXeroRows(draft: ExportDraft, lines: readonly ExportLine[]): XeroRows {
  const groups = new Map<string, ExportLine[]>();
  for (const l of [...lines].sort((a, b) => a.employee_name.localeCompare(b.employee_name) || a.rate - b.rate || a.work_date.localeCompare(b.work_date) || a.id.localeCompare(b.id))) {
    const k = `${l.employee_id}|${cents(l.rate)}|${l.rate_basis === "agreed_day" ? `${l.day_rate}/${l.hours_per_day}` : ""}`;
    const g = groups.get(k);
    if (g) g.push(l); else groups.set(k, [l]);
  }
  const project = clean(`${draft.project_reference} ${draft.project_name}`);
  const describe = (name: string, from: DateOnly, to: DateOnly) => `Professional services: ${project}, ${clean(name)}, ${span(from, to)}`.slice(0, 1000);
  const rows: XeroRow[] = [];
  let pence = 0;
  let hundredths = 0;
  let exact = true;
  const push = (name: string, from: DateOnly, to: DateOnly, h: number, rate: number) => {
    const amount = Math.floor((h * cents(rate) + 50) / 100);
    rows.push({ description: describe(name, from, to), quantity: (h / 100).toFixed(2), unitAmount: rate.toFixed(2), amount: amount / 100 });
    pence += amount; hundredths += h;
  };
  for (const g of groups.values()) {
    const first = g[0] as ExportLine;
    if (first.rate_basis === "agreed_day" && first.day_rate != null && first.hours_per_day != null) {
      // Day rate pro rata: one row per person at Quantity 1 and the stored amount, which always agrees with the draft.
      const dates = g.map((l) => l.work_date).sort();
      const h = g.reduce((a, l) => a + cents(l.hours), 0), amount = g.reduce((a, l) => a + cents(l.value), 0);
      const desc = `${describe(first.employee_name, dates[0] as DateOnly, dates[dates.length - 1] as DateOnly)}, ${(h / 100).toLocaleString("en-GB", { maximumFractionDigits: 2 })} hours at the agreed day rate of £${first.day_rate.toFixed(2)} for a day of ${first.hours_per_day} hours`.slice(0, 1000);
      rows.push({ description: desc, quantity: "1.00", unitAmount: (amount / 100).toFixed(2), amount: amount / 100 });
      pence += amount; hundredths += h;
      continue;
    }
    const h = g.reduce((a, l) => a + cents(l.hours), 0);
    const stored = g.reduce((a, l) => a + cents(l.value), 0);
    if (Math.floor((h * cents(first.rate) + 50) / 100) === stored) {
      const dates = g.map((l) => l.work_date).sort();
      push(first.employee_name, dates[0] as DateOnly, dates[dates.length - 1] as DateOnly, h, first.rate);
    } else {
      for (const l of g) {
        if (linePence(l.hours, l.rate) !== cents(l.value)) exact = false;
        push(l.employee_name, l.work_date, l.work_date, cents(l.hours), l.rate);
      }
    }
  }
  return { rows, hours: hundredths / 100, total: pence / 100, reconciled: exact && rows.length > 0 && pence === cents(draft.total_value) && hundredths === cents(draft.total_hours) };
}

/** One cell, written as it is: quoted when it holds a comma, quote, line break or outer space. Never altered. */
export function xeroCell(value: string): string {
  return /[",\r\n]|^\s|\s$/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/** The import file: the template's own heading row, then one row per line, every other column left blank. */
export function xeroCsv(template: XeroTemplate, draft: ExportDraft, form: ExportForm, rows: readonly XeroRow[]): string {
  const value = (column: string, r: XeroRow): string => {
    switch (column) {
      case "ContactName": return form.contactName;
      case "InvoiceNumber": return form.invoiceNumber;
      case "Reference": return form.reference;
      case "InvoiceDate": return formatDateGB(draft.invoice_date);
      case "DueDate": return formatDateGB(draft.due_date);
      case "Description": return r.description;
      case "Quantity": return r.quantity;
      case "UnitAmount": return r.unitAmount;
      case "AccountCode": return form.accountCode;
      case "TaxType": return form.taxType;
      case "Currency": return "GBP";
      default: return "";
    }
  };
  const out = [template.headers.map(xeroCell).join(",")];
  for (const r of rows) out.push(template.headers.map((h) => xeroCell(value(bare(h), r))).join(","));
  return (template.bom ? "\ufeff" : "") + out.join("\r\n") + "\r\n";
}

export function xeroFileName(invoiceNumber: string): string {
  const slug = invoiceNumber.replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "invoice";
  return `xero-invoice-${slug}.csv`;
}
