import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { readContent, type ProposalContent, type ProposalSnapshot } from "@/lib/domain/proposals";
import { bdKey } from "@/lib/opportunities-data";

/**
 * Proposal drafts and final revisions for an opportunity. The database gives them only to people who may use Opportunities,
 * and every change goes through a checked action. Nothing here issues a project number or sends anything to a client.
 */
export const PROPOSALS_BUCKET = "proposals";
const PRIVATE = { staleTime: 0, gcTime: 0 } as const;

export interface ProposalDraft { content: ProposalContent; version: number; updated_at: string; step: number }
/** The saved working draft, or null when none has been saved (or the saved one can't be read). */
export const proposalDraftQuery = (tenantId: string, opportunityId: string) =>
  queryOptions({
    queryKey: [...bdKey(tenantId), "proposal", opportunityId, "draft"],
    ...PRIVATE,
    queryFn: async (): Promise<ProposalDraft | null> => {
      const { data, error } = await supabase.from("opportunity_proposals").select("content, version, updated_at, resume_step").eq("tenant_id", tenantId).eq("opportunity_id", opportunityId).maybeSingle();
      if (error) throw error;
      if (!data) return null;
      const content = readContent(data.content);
      if (!content) throw new Error("The saved draft couldn't be read.");
      return { content, version: data.version, updated_at: data.updated_at, step: data.resume_step };
    },
  });

/** Which opportunities already have a saved working draft. Reading this never creates one. */
export const proposalDraftIdsQuery = (tenantId: string) =>
  queryOptions({
    queryKey: [...bdKey(tenantId), "proposal", "draft-ids"],
    ...PRIVATE,
    queryFn: async (): Promise<Set<string>> => {
      const ids = new Set<string>();
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabase.from("opportunity_proposals").select("opportunity_id").eq("tenant_id", tenantId).order("opportunity_id").range(from, from + 999);
        if (error) throw error;
        for (const r of data ?? []) ids.add(r.opportunity_id);
        if ((data?.length ?? 0) < 1000) return ids;
      }
    },
  });

export interface ProposalRevision { id: string; revision_no: number; revision_code: string; reference: string | null; snapshot: ProposalSnapshot | null; storage_path: string; size_bytes: number; finalised_at: string; finalised_by: string | null }
/** Final copies, newest first. They never change. */
export const proposalRevisionsQuery = (tenantId: string, opportunityId: string) =>
  queryOptions({
    queryKey: [...bdKey(tenantId), "proposal", opportunityId, "revisions"],
    ...PRIVATE,
    queryFn: async (): Promise<ProposalRevision[]> => {
      const { data, error } = await supabase.from("opportunity_proposal_revisions").select("id, revision_no, revision_code, reference, snapshot, storage_path, size_bytes, finalised_at, finalised_by")
        .eq("tenant_id", tenantId).eq("opportunity_id", opportunityId).order("revision_no", { ascending: false }).limit(200);
      if (error) throw error;
      return (data ?? []).map((r) => {
        const s = r.snapshot as Record<string, unknown> | null;
        const content = readContent(s?.["content"]);
        return { ...r, snapshot: s && content ? ({ ...s, content } as unknown as ProposalSnapshot) : null };
      });
    },
  });

/** Saves the working draft; refused if someone else saved first. Returns the new version. */
export async function saveProposalDraft(tenantId: string, opportunityId: string, content: ProposalContent, version: number | null): Promise<number> {
  const { data, error } = await supabase.rpc("save_proposal_draft", { _tenant: tenantId, _opportunity: opportunityId, _content: content as unknown as Json, ...(version === null ? {} : { _expected_version: version }) });
  if (error) throw error;
  return data;
}

/** Asks the database whether a final copy would be refused, before any PDF is built or stored. Throws the same refusal finalising would. */
export async function checkFinalisable(tenantId: string, opportunityId: string, version: number): Promise<void> {
  const { error } = await supabase.rpc("proposal_final_check", { _tenant: tenantId, _opportunity: opportunityId, _expected_version: version });
  if (error) throw error;
}

/** Stores the final PDF, then freezes the saved draft as the next revision. The database refuses unless the PDF was built from exactly what it freezes. */
export async function finaliseProposal(tenantId: string, opportunityId: string, v: { version: number; snapshot: ProposalSnapshot; pdf: Uint8Array; sha256: string; requestId: string }): Promise<string> {
  // Recheck here too: another caller must not bypass the editor preflight, and the saved draft may have changed while the PDF was being built.
  await checkFinalisable(tenantId, opportunityId, v.version);
  const path = `${tenantId}/${opportunityId}/${crypto.randomUUID()}.pdf`;
  const up = await supabase.storage.from(PROPOSALS_BUCKET).upload(path, new Blob([v.pdf as BlobPart], { type: "application/pdf" }), { contentType: "application/pdf", upsert: false });
  if (up.error) throw new Error("PROPOSAL_FILE: the PDF was not stored");
  const { data, error } = await supabase.rpc("finalise_proposal", { _tenant: tenantId, _opportunity: opportunityId, _expected_version: v.version, _expected: v.snapshot as unknown as Json, _path: path, _sha256: v.sha256,
    _size: v.pdf.byteLength, _request_id: v.requestId, _confirmed: true });
  if (error) {
    // The copy was refused after the PDF was stored: take that file away again so nothing is left behind. A registered final copy can never be removed.
    let cleaned = false;
    try { const removal = await supabase.storage.from(PROPOSALS_BUCKET).remove([path]); cleaned = !removal.error; } catch { /* The original refusal still matters; report unsuccessful cleanup as well. */ }
    if (!cleaned) throw new Error("PROPOSAL_CLEANUP: the final copy was refused and its private upload could not be removed. No issued revision has been changed.", { cause: error });
    throw error;
  }
  return data;
}

/** A one-minute link that downloads a stored final copy under its proper file name. */
export async function revisionDownloadUrl(path: string, fileName: string): Promise<string> {
  const { data, error } = await supabase.storage.from(PROPOSALS_BUCKET).createSignedUrl(path, 60, { download: fileName });
  if (error || !data) throw error ?? new Error("That copy isn't available.");
  return data.signedUrl;
}
