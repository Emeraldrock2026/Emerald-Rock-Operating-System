import {describe,it,expect,vi} from "vitest";
import {PDFDocument} from "pdf-lib";
import {appendixSnapshot,appendProgrammePdf} from "./plan-proposal";
import type {PlanAppendix} from "./plan-data";
const m=vi.hoisted(()=>({load:vi.fn()}));vi.mock('./plan-data',()=>({loadAppendixPdf:m.load}));
const a:PlanAppendix={id:"a",programme_id:"p",programme_version:4,programme_title:"ZZ Programme",programme_revision:"B",page_size:"A3",pages:2,storage_path:"private/path.pdf",sha256:"x",size_bytes:500,attached_at:"now"};
describe("actual proposal appendix pages",()=>{
 it("copies actual A3 PDF pages after the A4 proposal pages and exposes only frozen metadata",async()=>{const p=await PDFDocument.create();p.addPage([595,842]);const appendix=await PDFDocument.create();appendix.addPage([1190.55,841.89]);appendix.addPage([1190.55,841.89]);m.load.mockResolvedValue(await appendix.save());const out=await appendProgrammePdf(await p.save(),a);const d=await PDFDocument.load(out.bytes);expect(out.pages).toBe(3);expect(d.getPage(0).getWidth()).toBe(595);expect(d.getPage(2).getWidth()).toBe(1190.55);expect(appendixSnapshot(a)).toEqual({id:"a",programme_id:"p",programme_version:4,programme_title:"ZZ Programme",programme_revision:"B",page_size:"A3",pages:2,sha256:"x"});});
 it("refuses missing pages rather than making an incomplete final copy",async()=>{const p=await PDFDocument.create();p.addPage();m.load.mockResolvedValue(await p.save());await expect(appendProgrammePdf(await p.save(),a)).rejects.toThrow('page count');});
});
