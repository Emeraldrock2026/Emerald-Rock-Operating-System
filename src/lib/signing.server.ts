import { DocusignError, sha256Hex, type Docusign } from "@/lib/docusign.server";

/**
 * Sending a proposal for signature and reading the result back. The database decides every state change through
 * service-only actions; this module only orders the steps so that a send is never repeated and a signature is recorded
 * as verified only after DocuSign said so and the signed PDF and certificate are stored.
 */
export interface Begin { state: "send" | "reconcile" | "exists"; envelopeId?: string; path?: string; sha256?: string; signerName?: string; signerEmail?: string; subject?: string }
export interface SigningRow { id: string; opportunityId: string; method: string | null; status: string; envelopeId: string | null; createdAt: string }
export interface SigningStore {
  begin(tenantId: string, signingId: string, requestId: string, actor: string): Promise<Begin>;
  sent(tenantId: string, signingId: string, envelopeId: string, actor: string): Promise<void>;
  abort(tenantId: string, signingId: string, actor: string): Promise<void>;
  apply(tenantId: string, signingId: string, v: { status: string; signedOn?: string; signedPath?: string; signedSha?: string; certPath?: string; certSha?: string; reason?: string }, actor: string): Promise<string>;
  row(tenantId: string, signingId: string): Promise<SigningRow | null>;
  proposalPdf(path: string): Promise<Uint8Array>;
  putFile(path: string, bytes: Uint8Array): Promise<void>;
}
export type SigningOutcome = { ok: true; status: string } | { ok: false; code: string; message: string };
const MESSAGES: Record<string, string> = {
  AUTH: "DocuSign did not accept the saved settings. Check the integration key, user, account and private key, and that consent has been granted.",
  KEY: "The saved DocuSign private key can't be read. Paste the whole key, including its first and last lines.",
  REFUSED: "DocuSign refused the request. Nothing was sent.", UNREACHABLE: "DocuSign couldn't be reached.", BAD_REPLY: "DocuSign's reply couldn't be read.",
};
const fail = (e: unknown, unsure: string): SigningOutcome => {
  if (e instanceof DocusignError) return { ok: false, code: `DOCUSIGN_${e.code}`, message: e.definite ? MESSAGES[e.code]! : `${MESSAGES[e.code]!} ${unsure}` };
  const m = e instanceof Error ? e.message : "";
  const coded = /^([A-Z_]+):\s*(.*)$/s.exec(m);
  return { ok: false, code: coded?.[1] ?? "SIGNING_FAILED", message: coded?.[2] ?? "That couldn't be completed. Try again." };
};

export async function sendForSignature(store: SigningStore, ds: Docusign, v: { tenantId: string; signingId: string; requestId: string; actor: string }): Promise<SigningOutcome> {
  let begun: Begin;
  try { begun = await store.begin(v.tenantId, v.signingId, v.requestId, v.actor); } catch (e) { return fail(e, ""); }
  if (begun.state === "exists") return { ok: true, status: "issued" };
  const unsure = "It isn't known whether it was sent. Press Send again and it will be checked, not sent twice.";
  try {
    if (begun.state === "reconcile") {
      const row = await store.row(v.tenantId, v.signingId);
      const found = await ds.find(v.signingId, row?.createdAt ?? new Date(0).toISOString());
      if (found) { await store.sent(v.tenantId, v.signingId, found, v.actor); return { ok: true, status: "issued" }; }
    }
    const pdf = await store.proposalPdf(begun.path!);
    // Only the frozen copy that was approved may leave: its fingerprint must match the one recorded when it was finalised.
    if ((await sha256Hex(pdf)) !== begun.sha256) {
      await store.abort(v.tenantId, v.signingId, v.actor);
      return { ok: false, code: "SIGNING_FILE", message: "The stored PDF doesn't match the approved final copy, so it was not sent." };
    }
    const envelopeId = await ds.send({ signingId: v.signingId, pdf, fileName: `${begun.subject || "Proposal"}.pdf`, subject: begun.subject || "Proposal for signature", signerName: begun.signerName!, signerEmail: begun.signerEmail! });
    await store.sent(v.tenantId, v.signingId, envelopeId, v.actor);
    return { ok: true, status: "issued" };
  } catch (e) {
    if (e instanceof DocusignError && e.definite) { try { await store.abort(v.tenantId, v.signingId, v.actor); } catch { /* left for the next attempt to reconcile */ } }
    return fail(e, unsure);
  }
}

export async function syncSignature(store: SigningStore, ds: Docusign, v: { tenantId: string; signingId: string; actor: string; uuid: () => string }): Promise<SigningOutcome> {
  try {
    const row = await store.row(v.tenantId, v.signingId);
    if (!row || row.method !== "docusign" || !row.envelopeId) return { ok: false, code: "SIGNING_STATE", message: "This copy was not sent through DocuSign." };
    if (row.status !== "issued") return { ok: true, status: row.status };
    const e = await ds.status(row.envelopeId);
    if (e.status === "completed") {
      const [signed, cert] = [await ds.file(row.envelopeId, "signed"), await ds.file(row.envelopeId, "certificate")];
      const dir = `${v.tenantId}/${row.opportunityId}/${row.id}/`, signedPath = `${dir}${v.uuid()}.pdf`, certPath = `${dir}${v.uuid()}.pdf`;
      await store.putFile(signedPath, signed); await store.putFile(certPath, cert);
      const status = await store.apply(v.tenantId, v.signingId, { status: "completed", signedOn: (e.completedOn ?? new Date().toISOString()).slice(0, 10), signedPath, signedSha: await sha256Hex(signed), certPath, certSha: await sha256Hex(cert) }, v.actor);
      return { ok: true, status };
    }
    return { ok: true, status: await store.apply(v.tenantId, v.signingId, { status: e.status, reason: e.reason }, v.actor) };
  } catch (e) { return fail(e, "Nothing was changed. Try again."); }
}

export async function voidSignature(store: SigningStore, ds: Docusign, v: { tenantId: string; signingId: string; reason: string; actor: string }): Promise<SigningOutcome> {
  try {
    const row = await store.row(v.tenantId, v.signingId);
    if (!row || row.method !== "docusign" || !row.envelopeId || row.status !== "issued") return { ok: false, code: "SIGNING_STATE", message: "Only a copy that is out with DocuSign can be voided." };
    await ds.void(row.envelopeId, v.reason);
    return { ok: true, status: await store.apply(v.tenantId, v.signingId, { status: "voided", reason: v.reason }, v.actor) };
  } catch (e) { return fail(e, "It isn't known whether it was voided. Check its status."); }
}
