import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { readAllPages } from "@/lib/read-all-pages";
import { STATUSES, type FinalCopy, type PoState, type Signing, type SigningMethod } from "@/lib/domain/signing";
import { bdKey } from "@/lib/opportunities-data";
import { sha256OfBytes } from "@/lib/proposal-pdf";

/** Proposal approval and signing, for people who can use Opportunities. The database refuses everyone else and changes nothing except through its checked actions. */
export const signingKey = (tenantId: string) => [...bdKey(tenantId), "signing"] as const;
export const SIGNED_BUCKET = "signed-proposals";
const PRIVATE = { staleTime: 0, gcTime: 0 } as const;
const PO: PoState[] = ["unknown", "not_required", "pending", "received"];
const date = (v: string | null) => v;

const COLS = "id, opportunity_id, revision_id, revision_code, reference, title, client_name, total_pence, valid_until, status, method, signer_name, signer_email, review_note, issued_on, issue_note, reminder_on, signed_on, signed_name, verified, demo, signed_pdf_path, certificate_path, close_reason, po_state, po_number, envelope_status, envelope_synced_at, created_at, version, revision:opportunity_proposal_revisions(revision_no, storage_path)";
export const signingsQuery = (tenantId: string) =>
  queryOptions({
    queryKey: [...signingKey(tenantId), "list"],
    ...PRIVATE,
    queryFn: async (): Promise<Signing[]> => {
      const rows = await readAllPages((a, b) => supabase.from("proposal_signings").select(COLS).eq("tenant_id", tenantId).order("created_at", { ascending: false }).order("id").range(a, b));
      return rows.map(({ revision, ...r }) => ({ ...r, revision_no: revision?.revision_no ?? 0, revision_path: revision?.storage_path ?? "", total_pence: r.total_pence === null ? null : Number(r.total_pence),
        valid_until: date(r.valid_until), issued_on: date(r.issued_on), reminder_on: date(r.reminder_on), signed_on: date(r.signed_on),
        status: STATUSES.find((s) => s === r.status) ?? "withdrawn", method: (r.method === "manual" || r.method === "docusign" ? r.method : null) satisfies SigningMethod | null, po_state: PO.find((p) => p === r.po_state) ?? "unknown" }));
    },
  });

/** Every final copy, with only the few details the tracker shows. */
export const finalCopiesQuery = (tenantId: string) =>
  queryOptions({
    queryKey: [...signingKey(tenantId), "copies"],
    ...PRIVATE,
    queryFn: async (): Promise<FinalCopy[]> => {
      const rows = await readAllPages((a, b) => supabase.from("opportunity_proposal_revisions")
        .select("id, opportunity_id, revision_no, revision_code, reference, finalised_at, title:snapshot->content->>title, client_name:snapshot->>client_name, total:snapshot->totals->total")
        .eq("tenant_id", tenantId).order("finalised_at", { ascending: false }).order("id").range(a, b));
      return (rows as unknown as (Omit<FinalCopy, "total_pence" | "title" | "client_name"> & { title: string | null; client_name: string | null; total: unknown })[])
        .map(({ total, ...r }) => ({ ...r, title: r.title ?? "", client_name: r.client_name ?? "", total_pence: typeof total === "number" ? total : null }));
    },
  });

export interface SigningEvent { id: string; action: string; occurred_at: string }
export const EVENT_LABEL: Record<string, string> = {
  started: "Put forward for approval", approved: "Approved internally", revise: "Sent back for a new revision", issued_manual: "Issue recorded by hand", send_started: "DocuSign send started", send_failed: "DocuSign send refused",
  sent_docusign: "Sent through DocuSign", signed_manual: "Signed copy archived by hand", signed_verified: "Signature verified by DocuSign", declined: "Declined", withdrawn: "Withdrawn", voided: "Voided in DocuSign",
  superseded: "Replaced by a newer copy", po: "Purchase order status changed", reminder: "Reminder date changed",
};
export const signingEventsQuery = (tenantId: string, signingId: string) =>
  queryOptions({
    queryKey: [...signingKey(tenantId), "events", signingId],
    ...PRIVATE,
    queryFn: async (): Promise<SigningEvent[]> => {
      const { data, error } = await supabase.from("proposal_signing_events").select("id, action, occurred_at").eq("tenant_id", tenantId).eq("signing_id", signingId).order("occurred_at").order("id").limit(200);
      if (error) throw error;
      return data ?? [];
    },
  });

const run = async (p: PromiseLike<{ error: unknown }>) => { const { error } = await p; if (error) throw error; };
export async function startSigning(tenantId: string, revisionId: string, name: string, email: string, requestId: string): Promise<void> {
  await run(supabase.rpc("start_proposal_signing", { _tenant: tenantId, _revision: revisionId, _signer_name: name, _signer_email: email, _request_id: requestId }));
}
export async function decideSigning(tenantId: string, s: Pick<Signing, "id" | "version">, approve: boolean, note: string): Promise<void> {
  await run(supabase.rpc("decide_proposal_signing", { _tenant: tenantId, _signing: s.id, _expected_version: s.version, _approve: approve, _note: note }));
}
export async function recordIssue(tenantId: string, s: Pick<Signing, "id" | "version">, issuedOn: string, reminderOn: string | null, note: string): Promise<void> {
  await run(supabase.rpc("record_signing_issue", { _tenant: tenantId, _signing: s.id, _expected_version: s.version, _issued_on: issuedOn, _reminder_on: reminderOn, _note: note } as never));
}
export async function setReminder(tenantId: string, s: Pick<Signing, "id" | "version">, reminderOn: string | null): Promise<void> {
  await run(supabase.rpc("set_signing_reminder", { _tenant: tenantId, _signing: s.id, _expected_version: s.version, _reminder_on: reminderOn } as never));
}
export async function setPo(tenantId: string, s: Pick<Signing, "id" | "version">, state: PoState, number: string): Promise<void> {
  await run(supabase.rpc("set_signing_po", { _tenant: tenantId, _signing: s.id, _expected_version: s.version, _state: state, _number: number }));
}
export async function closeSigning(tenantId: string, s: Pick<Signing, "id" | "version">, outcome: "declined" | "withdrawn", reason: string): Promise<void> {
  await run(supabase.rpc("close_proposal_signing", { _tenant: tenantId, _signing: s.id, _expected_version: s.version, _outcome: outcome, _reason: reason }));
}
async function store(tenantId: string, s: Pick<Signing, "id" | "opportunity_id">, file: File): Promise<{ path: string; sha: string }> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length < 5 || String.fromCharCode(...bytes.subarray(0, 5)) !== "%PDF-") throw new Error("SIGNING_FILE: choose a PDF file");
  const path = `${tenantId}/${s.opportunity_id}/${s.id}/${crypto.randomUUID()}.pdf`;
  const up = await supabase.storage.from(SIGNED_BUCKET).upload(path, file, { contentType: "application/pdf", upsert: false });
  if (up.error) throw new Error("SIGNING_FILE: the PDF couldn't be stored. Check it is a PDF of 25 MB or less and try again");
  return { path, sha: await sha256OfBytes(bytes) };
}
/** Stores the signed PDF (and certificate, if there is one) privately, then records the copy as signed, archived by hand. */
export async function archiveSignedCopy(tenantId: string, s: Pick<Signing, "id" | "version" | "opportunity_id">, v: { signedOn: string; signedName: string; signed: File; certificate: File | null }): Promise<void> {
  const signed = await store(tenantId, s, v.signed);
  const cert = v.certificate ? await store(tenantId, s, v.certificate) : null;
  await run(supabase.rpc("record_signed_copy", { _tenant: tenantId, _signing: s.id, _expected_version: s.version, _signed_on: v.signedOn, _signed_name: v.signedName, _signed_path: signed.path, _signed_sha: signed.sha,
    _cert_path: cert?.path ?? null, _cert_sha: cert?.sha ?? null } as never));
}
export async function signedFileUrl(bucket: "proposals" | typeof SIGNED_BUCKET, path: string, fileName: string): Promise<string> {
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, 60, { download: fileName });
  if (error || !data) throw new Error("The file couldn't be opened. Try again.");
  return data.signedUrl;
}
export async function setDocusignEnabled(tenantId: string, enabled: boolean): Promise<void> {
  await run(supabase.rpc("set_docusign_enabled", { _tenant: tenantId, _enabled: enabled }));
}
