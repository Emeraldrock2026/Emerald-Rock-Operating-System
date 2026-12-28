import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { PDFDocument } from "pdf-lib";
import { exportName, footerLine, libraryDocx, libraryPdf, metaRows, PILLARS, type ExportMeta } from "./library-export";
import { EROP_0001 } from "./domain/library-erc";

const meta = (over: Partial<ExportMeta> = {}): ExportMeta => ({ business: "Emerald Rock Consultancy", reference: "EROP-0001", revision: "01", title: "Document Control Procedure", typeName: "Standard Operating Procedures",
  classification: "Internal", status: "Current", owner: "ZZ Owner", author: "ZZ Author", approver: "ZZ Approver", issued: "28/12/2026", reviewDue: "28/12/2027", changeDescription: "First issue", fileName: null, pillars: true, logo: null, released: true, ...over });

describe("Library exports", () => {
  it("builds a paginated PDF carrying the document's identity", async () => {
    const long = [...EROP_0001, { heading: "Long", body: "word ".repeat(4000) + "x".repeat(400) + " £ “quoted” – 日本" }];
    const bytes = await libraryPdf(meta(), long);
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBeGreaterThan(3);
    expect(pdf.getTitle()).toBe("EROP-0001 Document Control Procedure");
    expect(pdf.getSubject()).toContain("revision 01");
    expect(pdf.getPage(0).getSize()).toEqual({ width: 595.28, height: 841.89 });
    expect((await PDFDocument.load(await libraryPdf(meta(), []))).getPageCount()).toBe(1);
  });
  it("builds a Word file with the reference, people, dates, classification, page numbers and the pillars", async () => {
    const zip = await JSZip.loadAsync(await libraryDocx(meta(), EROP_0001));
    const body = await zip.file("word/document.xml")!.async("string");
    for (const text of ["Document Control Procedure", "EROP-0001", "ZZ Owner", "ZZ Approver", "28/12/2026", "28/12/2027", "Internal", "First issue", "1.  Purpose"]) expect(body, text).toContain(text);
    const parts = await Promise.all(Object.keys(zip.files).filter((n) => /word\/(header|footer)\d*\.xml$/.test(n)).map((n) => zip.file(n)!.async("string")));
    const all = parts.join(" ");
    expect(all).toContain(PILLARS); expect(all).toContain("EMERALD ROCK CONSULTANCY"); expect(all).toContain("PAGE"); expect(all).toContain("NUMPAGES");
  });
  it("prints the pillars only for the Emerald Rock identity and marks unreleased copies", async () => {
    const zip = await JSZip.loadAsync(await libraryDocx(meta({ pillars: false, released: false, status: "Draft", business: "ZZ Other Ltd" }), []));
    const parts = (await Promise.all(Object.keys(zip.files).filter((n) => /word\/footer\d*\.xml$/.test(n)).map((n) => zip.file(n)!.async("string")))).join(" ");
    expect(parts).not.toContain("PROTECT");
    expect(parts).toContain("uncontrolled until published");
    expect(footerLine(meta())).toBe("EROP-0001 Rev 01  ·  Internal  ·  Current");
    expect(metaRows(meta({ approver: "" })).find((r) => r[0] === "Approver")?.[1]).toBe("Not assigned");
    expect(exportName(meta(), "pdf")).toBe("EROP-0001-Rev01-Document-Control-Procedure.pdf");
  });
});
