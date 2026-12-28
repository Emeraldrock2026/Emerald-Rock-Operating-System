import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { readContent, type PlanContent } from "@/lib/domain/plan/content";
import { readAllPages } from "@/lib/read-all-pages";

/**
 * Programmes and templates saved by Plan. The database decides who may read each one, and every change goes through a
 * checked action that refuses an out-of-date copy, so nothing here widens what a person can see or overwrite.
 */
export const planKey = (tenantId: string) => ["tenant", tenantId, "plan"] as const;
const PRIVATE = { staleTime: 0, gcTime: 0 } as const;
export type PlanKind = "programme" | "template";
export interface PlanSummary {
  id: string; kind: PlanKind; title: string; revision: string; project_id: string | null; opportunity_id: string | null; version: number;
  archived_at: string | null; created_by: string; updated_at: string; client: string; projectName: string; projectRef: string; activities: number;
}
export interface PlanRecord extends PlanSummary { content: PlanContent }
const LIST = "id, kind, title, revision, project_id, opportunity_id, version, archived_at, created_by, updated_at, client:content->>client, projectName:content->>projectName, projectRef:content->>projectRef, activities:content->activities";
type Raw = Omit<PlanSummary, "kind" | "client" | "projectName" | "projectRef" | "activities"> & { kind: string; client: string | null; projectName: string | null; projectRef: string | null; activities: unknown };
const summary = (r: Raw): PlanSummary => ({ ...r, kind: r.kind === "template" ? "template" : "programme", client: r.client ?? "", projectName: r.projectName ?? "", projectRef: r.projectRef ?? "", activities: Array.isArray(r.activities) ? r.activities.length : 0 });

/** Every programme and template this person may see, newest change first. */
export const planListQuery = (tenantId: string) =>
  queryOptions({
    queryKey: [...planKey(tenantId), "list"],
    ...PRIVATE,
    queryFn: async (): Promise<PlanSummary[]> => {
      const rows = await readAllPages<Raw>((a, b) => supabase.from("plan_programmes").select(LIST).eq("tenant_id", tenantId).order("updated_at", { ascending: false }).order("id").range(a, b) as unknown as PromiseLike<{ data: Raw[] | null; error: unknown }>);
      return rows.map(summary);
    },
  });

/** One programme with its document, or null when it does not exist or is not this person's to see. */
export const planQuery = (tenantId: string, id: string, today: string) =>
  queryOptions({
    queryKey: [...planKey(tenantId), "one", id],
    ...PRIVATE,
    queryFn: async (): Promise<PlanRecord | null> => {
      if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return null;
      const { data, error } = await supabase.from("plan_programmes").select("id, kind, title, revision, project_id, opportunity_id, version, archived_at, created_by, updated_at, content").eq("tenant_id", tenantId).eq("id", id).maybeSingle();
      if (error) throw error;
      if (!data) return null;
      const content = readContent(data.content, today);
      // The row's own title and revision are what lists and the database use, so they win over a stale copy inside the document.
      const doc = { ...content, title: data.title, revision: data.revision };
      return { ...summary({ ...data, client: doc.client, projectName: doc.projectName, projectRef: doc.projectRef, activities: doc.activities }), content: doc };
    },
  });

const json = (c: PlanContent) => c as unknown as Json;
export interface NewPlan { requestId: string; kind: PlanKind; content: PlanContent; projectId: string | null; opportunityId: string | null }
/** Creates a programme or template. The request id makes a retry after a lost reply return the same one. */
export async function createPlan(tenantId: string, p: NewPlan): Promise<string> {
  const { data, error } = await supabase.rpc("plan_create", { _tenant: tenantId, _request_id: p.requestId, _kind: p.kind, _title: p.content.title.trim() || "Programme", _revision: p.content.revision,
    _project: p.projectId as string, _opportunity: p.opportunityId as string, _content: json(p.content) });
  if (error) throw error;
  return data;
}
/** Saves the document; refused if it was changed elsewhere since `version`. Returns the new version. */
export async function savePlan(tenantId: string, id: string, version: number, content: PlanContent): Promise<number> {
  const { data, error } = await supabase.rpc("plan_save", { _tenant: tenantId, _id: id, _expected_version: version, _title: content.title.trim() || "Programme", _revision: content.revision, _content: json(content) });
  if (error) throw error;
  return data;
}
export async function renamePlan(tenantId: string, id: string, version: number, title: string): Promise<number> {
  const { data, error } = await supabase.rpc("plan_rename", { _tenant: tenantId, _id: id, _expected_version: version, _title: title });
  if (error) throw error;
  return data;
}
export async function archivePlan(tenantId: string, id: string, version: number, archived: boolean): Promise<number> {
  const { data, error } = await supabase.rpc("plan_archive", { _tenant: tenantId, _id: id, _expected_version: version, _archived: archived });
  if (error) throw error;
  return data;
}
/** Ties the programme to a project and/or a proposal, or unties it. The database checks both as the signed-in person. */
export async function linkPlan(tenantId: string, id: string, version: number, projectId: string | null, opportunityId: string | null): Promise<number> {
  const { data, error } = await supabase.rpc("plan_link", { _tenant: tenantId, _id: id, _expected_version: version, _project: projectId as string, _opportunity: opportunityId as string });
  if (error) throw error;
  return data;
}
export const isStale = (e: unknown) => /STALE_RECORD/.test(e instanceof Error ? e.message : typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : "");

/* ---------- The programme appendix of a proposal ---------- */
export const PROPOSALS_BUCKET = "proposals";
export interface PlanAppendix { id: string; programme_id: string; programme_version: number; programme_title: string; programme_revision: string; page_size: "A4" | "A3"; pages: number; storage_path: string; sha256: string; size_bytes: number; attached_at: string }
export interface PlanAppendixIssue { revision_id: string; programme_title: string; programme_revision: string; pages: number; sha256: string }
/** The programme currently attached to an enquiry's proposal, if any. Only people who may use the pipeline can read it. */
export const planAppendixQuery = (tenantId: string, opportunityId: string) =>
  queryOptions({
    queryKey: [...planKey(tenantId), "appendix", opportunityId],
    ...PRIVATE,
    queryFn: async (): Promise<PlanAppendix | null> => {
      const { data, error } = await supabase.from("plan_proposal_appendices").select("id, programme_id, programme_version, programme_title, programme_revision, page_size, pages, storage_path, sha256, size_bytes, attached_at")
        .eq("tenant_id", tenantId).eq("opportunity_id", opportunityId).maybeSingle();
      if (error) throw error;
      return data ? { ...data, page_size: data.page_size === "A3" ? "A3" : "A4" } : null;
    },
  });
/** Which final copies of this enquiry's proposal carried a programme appendix. */
export const planAppendixIssuesQuery = (tenantId: string, opportunityId: string) =>
  queryOptions({
    queryKey: [...planKey(tenantId), "appendix-issues", opportunityId],
    ...PRIVATE,
    queryFn: async (): Promise<PlanAppendixIssue[]> => {
      const { data, error } = await supabase.from("plan_appendix_issues").select("revision_id, programme_title, programme_revision, pages, sha256").eq("tenant_id", tenantId).eq("opportunity_id", opportunityId).order("recorded_at").limit(500);
      if (error) throw error;
      return data ?? [];
    },
  });
const removeQuietly = async (path: string | null | undefined) => { if (!path) return; try { await supabase.storage.from(PROPOSALS_BUCKET).remove([path]); } catch { /* An orphaned private file is harmless; the attachment record is what counts. */ } };
/**
 * Stores the programme PDF privately beside the proposal's own files and records it as the proposal's appendix. If the
 * database refuses, the stored file is taken away again. An earlier attachment's file is removed once it is replaced.
 */
export async function attachAppendix(tenantId: string, v: { programmeId: string; opportunityId: string; version: number; pdf: Uint8Array; sha256: string; pages: number; page: "A4" | "A3" }): Promise<void> {
  const path = `${tenantId}/${v.opportunityId}/${crypto.randomUUID()}.pdf`;
  const up = await supabase.storage.from(PROPOSALS_BUCKET).upload(path, new Blob([v.pdf as BlobPart], { type: "application/pdf" }), { contentType: "application/pdf", upsert: false });
  if (up.error) throw new Error("PLAN_APPENDIX_FILE: the programme PDF was not stored");
  const { data, error } = await supabase.rpc("plan_attach_appendix", { _tenant: tenantId, _programme: v.programmeId, _expected_version: v.version, _path: path, _sha256: v.sha256, _size: v.pdf.byteLength, _pages: v.pages, _page_size: v.page });
  if (error) { await removeQuietly(path); throw error; }
  await removeQuietly((data as { replaced_path?: string | null } | null)?.replaced_path);
}
export async function removeAppendix(tenantId: string, opportunityId: string): Promise<void> {
  const { data, error } = await supabase.rpc("plan_remove_appendix", { _tenant: tenantId, _opportunity: opportunityId });
  if (error) throw error;
  await removeQuietly(data);
}
/** The stored appendix PDF, checked against its recorded fingerprint so a final copy can never carry different pages. */
export async function loadAppendixPdf(a: PlanAppendix): Promise<Uint8Array> {
  const { data, error } = await supabase.storage.from(PROPOSALS_BUCKET).download(a.storage_path);
  if (error || !data) throw new Error("PLAN_APPENDIX_FILE: the attached programme could not be read");
  const bytes = new Uint8Array(await data.arrayBuffer());
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as BufferSource));
  if (Array.from(d, (b) => b.toString(16).padStart(2, "0")).join("") !== a.sha256) throw new Error("PLAN_APPENDIX_FILE: the attached programme does not match its record");
  return bytes;
}
export async function recordAppendixIssue(tenantId: string, opportunityId: string, revisionId: string, sha256: string): Promise<void> {
  const { error } = await supabase.rpc("plan_record_appendix_issue", { _tenant: tenantId, _opportunity: opportunityId, _revision: revisionId, _sha256: sha256 });
  if (error) throw error;
}
