import { describe, expect, it } from "vitest";
import { buildXeroRows, checkExportForm, linePence, parseCsv, parseXeroTemplate, xeroCell, xeroCsv, xeroFileName, type ExportDraft, type ExportForm, type ExportLine } from "./xero-export";
import { previewDraft } from "./invoicing";

const HEAD = "*ContactName,EmailAddress,POAddressLine1,POAddressLine2,POAddressLine3,POAddressLine4,POCity,PORegion,POPostalCode,POCountry,*InvoiceNumber,Reference,*InvoiceDate,*DueDate,Total,InventoryItemCode,*Description,*Quantity,*UnitAmount,Discount,*AccountCode,*TaxType,TaxAmount,TrackingName1,TrackingOption1,TrackingName2,TrackingOption2,Currency,BrandingTheme";
const draft: ExportDraft = { project_reference: "ERC-0007", project_name: "Quay, \"Phase 2\" – Größe", invoice_date: "2026-12-10", due_date: "2026-12-24", total_hours: 13, total_value: 1400 };
const line = (o: Partial<ExportLine>): ExportLine => ({ id: "a", employee_id: "e1", employee_name: "A Planner", work_date: "2026-11-30", hours: 8, rate: 100, value: 800, ...o });
const LINES = [line({}), line({ id: "b", work_date: "2026-12-02", hours: 3, value: 300 }), line({ id: "c", work_date: "2026-12-07", hours: 2, rate: 150, value: 300 })];
const form: ExportForm = { contactName: "Acme, \"Developments\" Ltd", invoiceNumber: "INV-0042", accountCode: "0200", taxType: "20% (VAT on Income)", reference: "PO 00077" };
const template = () => { const r = parseXeroTemplate(HEAD + "\r\n"); if (!r.ok) throw new Error(r.error); return r.template; };

describe("Xero template", () => {
  it("accepts a blank template and keeps the headings exactly, in order, with their * marks", () => {
    expect(template().headers.join(",")).toBe(HEAD);
    expect(template().hasReference).toBe(true);
    expect(parseXeroTemplate("\ufeff" + HEAD + "\r\n,,,\r\n").ok).toBe(true);
  });
  it("refuses a template that holds data, unknown or repeated headings, missing columns or broken CSV", () => {
    expect(parseXeroTemplate(HEAD + "\r\nAcme,,,").ok).toBe(false);
    expect(parseXeroTemplate(HEAD + ",=cmd|x\r\n").ok).toBe(false);
    expect(parseXeroTemplate(HEAD + ",Notes\r\n").ok).toBe(false);
    expect(parseXeroTemplate(HEAD + ",Currency\r\n").ok).toBe(false);
    expect(parseXeroTemplate(HEAD.replace("*TaxType,", "") + "\r\n").ok).toBe(false);
    expect(parseXeroTemplate('*ContactName,"*InvoiceNumber\r\n').ok).toBe(false);
    expect(parseXeroTemplate("").ok).toBe(false);
    expect(parseXeroTemplate("x".repeat(30_000)).ok).toBe(false);
  });
  it("reads quoted CSV strictly", () => {
    expect(parseCsv('a,"b,""c""",d\r\n1,2,3')).toEqual([["a", 'b,"c"', "d"], ["1", "2", "3"]]);
    expect(parseCsv('"a"b')).toBeNull();
    expect(parseCsv('a"b"')).toBeNull();
  });
});

describe("Xero details", () => {
  it("needs the contact, invoice number, account code and tax type; never the internal draft number", () => {
    expect(checkExportForm(form, "DRAFT-0001")).toEqual({});
    expect(Object.keys(checkExportForm({ contactName: "", invoiceNumber: "", accountCode: "", taxType: "", reference: "" }, "DRAFT-0001")).sort()).toEqual(["accountCode", "contactName", "invoiceNumber", "taxType"]);
    expect(checkExportForm({ ...form, invoiceNumber: "draft-0001" }, "DRAFT-0001").invoiceNumber).toBeDefined();
  });
  it("refuses text a spreadsheet could run, line breaks and outer spaces rather than altering it", () => {
    for (const bad of ["=1+1", "+44", "-x", "@SUM(A1)", "a\nb", "a\tb", " Acme"]) expect(checkExportForm({ ...form, contactName: bad }, "D").contactName).toBeDefined();
    expect(checkExportForm({ ...form, reference: "=HYPERLINK(1)" }, "D").reference).toBeDefined();
  });
});

describe("Xero rows", () => {
  it("writes one row per person and rate, with hours as Quantity and the rate as UnitAmount, agreeing with the draft", () => {
    const r = buildXeroRows(draft, LINES);
    expect(r.rows.map((x) => [x.quantity, x.unitAmount, x.amount])).toEqual([["11.00", "100.00", 1100], ["2.00", "150.00", 300]]);
    expect(r.rows[0]?.description).toBe('Professional services: ERC-0007 Quay, "Phase 2" – Größe, A Planner, 30/11/2026 to 02/12/2026');
    expect([r.hours, r.total, r.reconciled]).toEqual([13, 1400, true]);
  });
  it("splits a person's entries row by row when a grouped row would be a penny out, so the file still agrees", () => {
    // 0.25 h at £16.06 is £4.015: two entries are £4.02 each (£8.04), but 0.5 h × £16.06 is £8.03.
    const ls = [line({ hours: 0.25, rate: 16.06, value: 4.02 }), line({ id: "b", work_date: "2026-12-01", hours: 0.25, rate: 16.06, value: 4.02 })];
    const r = buildXeroRows({ ...draft, total_hours: 0.5, total_value: 8.04 }, ls);
    expect(r.rows.map((x) => [x.quantity, x.amount])).toEqual([["0.25", 4.02], ["0.25", 4.02]]);
    expect(r.reconciled).toBe(true);
  });
  it("does not reconcile when the rows and the draft disagree", () => {
    expect(buildXeroRows({ ...draft, total_value: 1400.01 }, LINES).reconciled).toBe(false);
    expect(buildXeroRows({ ...draft, total_hours: 12 }, LINES).reconciled).toBe(false);
    expect(buildXeroRows({ ...draft, total_hours: 0, total_value: 0 }, []).reconciled).toBe(false);
  });
  it("rounds half a penny up like the database, and the draft preview does the same", () => {
    expect(linePence(0.25, 16.06)).toBe(402);
    expect(previewDraft([{ line_id: "l", employee_id: "e", employee_name: "A", work_date: "2026-11-30", hours: 0.25, rate: 16.06, narrative: "" }]).value).toBe(4.02);
  });
});

describe("Xero file", () => {
  it("keeps the heading row, fills only the mapped columns and uses UK dates, GBP and tax-exclusive amounts", () => {
    const csv = xeroCsv(template(), draft, form, buildXeroRows(draft, LINES).rows);
    const rows = parseCsv(csv) as string[][];
    expect(csv.startsWith(HEAD + "\r\n")).toBe(true);
    expect(rows).toHaveLength(3);
    const cols = HEAD.split(",");
    const at = (r: number, c: string) => rows[r]?.[cols.indexOf(c)];
    expect([at(1, "*ContactName"), at(1, "*InvoiceNumber"), at(1, "Reference"), at(1, "*InvoiceDate"), at(1, "*DueDate")]).toEqual(['Acme, "Developments" Ltd', "INV-0042", "PO 00077", "10/12/2026", "24/12/2026"]);
    expect([at(1, "*Quantity"), at(1, "*UnitAmount"), at(1, "*AccountCode"), at(1, "*TaxType"), at(1, "Currency")]).toEqual(["11.00", "100.00", "0200", "20% (VAT on Income)", "GBP"]);
    expect([at(1, "Total"), at(1, "TaxAmount"), at(1, "EmailAddress"), at(1, "BrandingTheme")]).toEqual(["", "", "", ""]);
    expect(at(2, "*Description")).toContain("Größe");
    expect(rows.every((r) => r.length === cols.length)).toBe(true);
    expect(csv).not.toMatch(/(^|,)'/m);
  });
  it("quotes commas, quotes and line breaks without changing the text, and keeps a byte order mark only if the template had one", () => {
    expect(xeroCell('a,"b"')).toBe('"a,""b"""');
    expect(xeroCell("0200")).toBe("0200");
    const t = parseXeroTemplate("\ufeff" + HEAD);
    expect(t.ok && xeroCsv(t.template, draft, form, []).startsWith("\ufeff*ContactName")).toBe(true);
    expect(xeroFileName("INV/00 42")).toBe("xero-invoice-INV-00-42.csv");
  });
  it("agreed day rate that is not a whole penny an hour still reconciles: 650 for 7.5 h plus 86.67 for 1 h", () => {
    const base = { employee_id: "e", employee_name: "Sam", rate: 86.67, rate_basis: "agreed_day", day_rate: 650, hours_per_day: 7.5 };
    const r = buildXeroRows({ ...draft, total_hours: 8.5, total_value: 736.67 }, [{ ...base, id: "a", work_date: "2026-12-01", hours: 7.5, value: 650 }, { ...base, id: "b", work_date: "2026-12-02", hours: 1, value: 86.67 }]);
    expect(r.reconciled).toBe(true);
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]).toMatchObject({ quantity: "1.00", unitAmount: "736.67", amount: 736.67 });
    expect(r.rows[0]?.description).toContain("8.5 hours at the agreed day rate of £650.00 for a day of 7.5 hours");
  });
});
