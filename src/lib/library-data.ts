import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { DocDetail, Overview, Revision, Section } from "@/lib/domain/library";

/** Every Library read and change goes through its database functions, which decide access as the signed-in person. */
const db = supabase as unknown as { rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }> };
export async function libraryRpc<T = unknown>(fn: string, args: Record<string, unknown>): Promise<T> { const r = await db.rpc(fn, args); if (r.error) throw r.error; return r.data as T; }

export const libraryKey = (tenant: string) => ["tenant", tenant, "library"] as const;
export const libraryOverviewQuery = (tenant: string) => queryOptions({ queryKey: [...libraryKey(tenant), "overview"], queryFn: () => libraryRpc<Overview>("library_overview", { _tenant: tenant }) });
export const libraryDocumentQuery = (tenant: string, doc: string) => queryOptions({ queryKey: [...libraryKey(tenant), "document", doc], queryFn: () => libraryRpc<DocDetail>("library_document", { _tenant: tenant, _doc: doc }), retry: false });
export const libraryRevisionQuery = (tenant: string, rev: string) => queryOptions({ queryKey: [...libraryKey(tenant), "revision", rev], queryFn: () => libraryRpc<Revision>("library_revision", { _tenant: tenant, _rev: rev }), retry: false });
export interface LibrarySummary { approvals: number; acknowledgements: number; reviews: number }
export const librarySummaryQuery = (tenant: string) => queryOptions({ queryKey: [...libraryKey(tenant), "summary"], queryFn: () => libraryRpc<LibrarySummary>("library_summary", { _tenant: tenant }), retry: false });

export const createDocument = (tenant: string, type: string, title: string, classification: string, content: Section[] | null, request: string) =>
  libraryRpc<{ id: string; reference: string }>("library_create", { _tenant: tenant, _type: type, _title: title, _classification: classification, _content: content, _request: request });
export const saveDraft = (tenant: string, rev: string, version: number, title: string, content: Section[], change: string) =>
  libraryRpc<{ id: string; version: number }>("library_save_draft", { _tenant: tenant, _rev: rev, _version: version, _title: title, _content: content, _change: change });
export const transition = (tenant: string, rev: string, version: number, action: string, note: string) =>
  libraryRpc("library_transition", { _tenant: tenant, _rev: rev, _version: version, _action: action, _note: note });
export const documentAction = (tenant: string, doc: string, version: number, action: string, note: string) =>
  libraryRpc("library_document_action", { _tenant: tenant, _doc: doc, _version: version, _action: action, _note: note });
export const assign = (tenant: string, doc: string, version: number, patch: Record<string, unknown>) => libraryRpc("library_assign", { _tenant: tenant, _doc: doc, _version: version, _patch: patch });
export const acknowledge = (tenant: string, rev: string) => libraryRpc("library_acknowledge", { _tenant: tenant, _rev: rev });

const BUCKET = "library-files";
export const LIBRARY_FILE_TYPES: Record<string, string> = {
  pdf: "application/pdf", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", txt: "text/plain", csv: "text/csv",
};
export const LIBRARY_FILE_MAX = 25 * 1024 * 1024;
/** Why a chosen file cannot be attached, or null when it can. */
export function fileProblem(name: string, size: number): string | null {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  if (!(ext in LIBRARY_FILE_TYPES)) return "Attach a PDF, Word, Excel, PowerPoint, image, text or CSV file.";
  if (size < 1 || size > LIBRARY_FILE_MAX) return "The file must be 25 MB or smaller.";
  return null;
}
/** Uploads into the draft's private folder, then registers it; an upload that cannot be registered is removed again. */
export async function attachFile(tenant: string, doc: string, rev: string, version: number, file: File): Promise<void> {
  const problem = fileProblem(file.name, file.size); if (problem) throw new Error(problem);
  const ext = file.name.split(".").pop()!.toLowerCase();
  const path = `${tenant}/${doc}/${rev}/${crypto.randomUUID()}.${ext}`;
  const up = await supabase.storage.from(BUCKET).upload(path, file, { contentType: LIBRARY_FILE_TYPES[ext]!, upsert: false }); if (up.error) throw up.error;
  try { await libraryRpc("library_set_file", { _tenant: tenant, _rev: rev, _version: version, _path: path, _name: file.name.slice(0, 200), _size: file.size }); }
  catch (e) { await supabase.storage.from(BUCKET).remove([path]); throw e; }
}
export const removeFile = (tenant: string, rev: string, version: number) => libraryRpc("library_set_file", { _tenant: tenant, _rev: rev, _version: version, _path: null, _name: null, _size: null });
export async function downloadFile(path: string, name: string): Promise<void> {
  const r = await supabase.storage.from(BUCKET).download(path); if (r.error) throw r.error;
  saveBlob(r.data, name);
}
export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob); const a = document.createElement("a"); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
