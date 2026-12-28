import { PDFDocument } from "pdf-lib";
import { loadAppendixPdf, type PlanAppendix } from "./plan-data";
import type { ProposalSnapshot } from "./domain/proposals";
/** The exact public metadata the database freezes with a proposal. Never private programme content. */
export function appendixSnapshot(a:PlanAppendix):NonNullable<ProposalSnapshot["plan_appendix"]>{
 return {id:a.id,programme_id:a.programme_id,programme_version:a.programme_version,programme_title:a.programme_title,programme_revision:a.programme_revision,page_size:a.page_size,pages:a.pages,sha256:a.sha256};
}
/** Copies the actual generated programme pages onto the proposal, not a link or a filename. */
export async function appendProgrammePdf(proposal:Uint8Array,a:PlanAppendix):Promise<{bytes:Uint8Array;pages:number}>{
 const appendix=await loadAppendixPdf(a);const doc=await PDFDocument.load(proposal);const source=await PDFDocument.load(appendix);
 if(source.getPageCount()!==a.pages)throw new Error("PLAN_APPENDIX_FILE: the appendix page count does not match its record");
 const pages=await doc.copyPages(source,source.getPageIndices());for(const page of pages)doc.addPage(page);
 return {bytes:await doc.save(),pages:doc.getPageCount()};
}
