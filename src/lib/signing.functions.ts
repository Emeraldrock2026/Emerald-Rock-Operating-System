import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/integrations/supabase/types";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { createDocusign, docusignConfig, missingSettings, type Env } from "@/lib/docusign.server";
import { sendForSignature, syncSignature, voidSignature, type Begin, type SigningOutcome, type SigningStore } from "@/lib/signing.server";

/**
 * DocuSign entry points. Each first asks the database, as the signed-in person, whether they may use Opportunities for
 * that business; only then does the server act. DocuSign stays off until its four settings exist and an Owner/Admin has
 * switched it on for the business. Replies carry a short code and plain words, never a key, a token or DocuSign's raw reply.
 */
const tenant = z.object({ tenantId: z.string().uuid() });
const one = tenant.extend({ signingId: z.string().uuid() });
const OFF: SigningOutcome = { ok: false, code: "DOCUSIGN_NOT_CONFIGURED", message: "DocuSign is not set up yet. Record the issue and the signed copy by hand instead." };
type Db = SupabaseClient<Database>;

async function allowed(supabase: Db, tenantId: string): Promise<boolean> {
  const r = await supabase.rpc("bd_access", { _tenant: tenantId });
  return !r.error && r.data === true;
}
const env = (): Env => process.env as Env;
const raise = (error: { message: string } | null) => { if (error) throw new Error(error.message); };
async function store(): Promise<SigningStore> {
  const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
  return {
    async begin(tenantId, signingId, requestId, actor) {
      const r = await db.rpc("signing_docusign_begin", { _tenant: tenantId, _signing: signingId, _request_id: requestId, _actor: actor });
      raise(r.error);
      const d = (r.data ?? {}) as Record<string, string | undefined>;
      return { state: d["state"] === "exists" ? "exists" : d["state"] === "reconcile" ? "reconcile" : "send", envelopeId: d["envelope_id"], path: d["path"], sha256: d["sha256"],
        signerName: d["signer_name"], signerEmail: d["signer_email"], subject: d["subject"] } as Begin;
    },
    async sent(tenantId, signingId, envelopeId, actor) { raise((await db.rpc("signing_docusign_sent", { _tenant: tenantId, _signing: signingId, _envelope_id: envelopeId, _actor: actor })).error); },
    async abort(tenantId, signingId, actor) { raise((await db.rpc("signing_docusign_abort", { _tenant: tenantId, _signing: signingId, _actor: actor })).error); },
    async apply(tenantId, signingId, v, actor) {
      const r = await db.rpc("signing_docusign_apply", { _tenant: tenantId, _signing: signingId, _status: v.status, _signed_on: v.signedOn ?? null, _signed_path: v.signedPath ?? null, _signed_sha: v.signedSha ?? null,
        _cert_path: v.certPath ?? null, _cert_sha: v.certSha ?? null, _reason: v.reason ?? null, _actor: actor } as never);
      raise(r.error);
      return String(r.data);
    },
    async row(tenantId, signingId) {
      const r = await db.from("proposal_signings").select("id, opportunity_id, method, status, envelope_id, created_at").eq("tenant_id", tenantId).eq("id", signingId).maybeSingle();
      raise(r.error);
      return r.data ? { id: r.data.id, opportunityId: r.data.opportunity_id, method: r.data.method, status: r.data.status, envelopeId: r.data.envelope_id, createdAt: r.data.created_at } : null;
    },
    async proposalPdf(path) {
      const r = await db.storage.from("proposals").download(path);
      if (r.error || !r.data) throw new Error("SIGNING_FILE: the approved final copy couldn't be read");
      return new Uint8Array(await r.data.arrayBuffer());
    },
    async putFile(path, bytes) {
      const r = await db.storage.from("signed-proposals").upload(path, new Blob([bytes as BlobPart], { type: "application/pdf" }), { contentType: "application/pdf", upsert: false });
      if (r.error) throw new Error("SIGNING_FILE: the signed PDF couldn't be stored");
    },
  };
}
const NOT_ALLOWED: SigningOutcome = { ok: false, code: "NOT_AUTHORISED", message: "You don't have permission to do that." };

/** Whether DocuSign can be used: the names of any settings still missing (never their values) and whether this business has switched it on. */
export const docusignState = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.input<typeof tenant>) => tenant.parse(d))
  .handler(async ({ data, context }): Promise<{ allowed: boolean; missing: string[]; enabled: boolean }> => {
    if (!(await allowed(context.supabase, data.tenantId))) return { allowed: false, missing: [], enabled: false };
    const s = await context.supabase.from("tenant_signing_settings").select("docusign_enabled").eq("tenant_id", data.tenantId).maybeSingle();
    return { allowed: true, missing: missingSettings(env()), enabled: s.data?.docusign_enabled === true };
  });

const send = one.extend({ requestId: z.string().uuid(), confirmed: z.literal(true) });
/** Sends the approved final copy to the named signer through DocuSign. DocuSign emails the signer, so this needs an explicit confirmation. */
export const sendWithDocusign = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.input<typeof send>) => send.parse(d))
  .handler(async ({ data, context }): Promise<SigningOutcome> => {
    if (!(await allowed(context.supabase, data.tenantId))) return NOT_ALLOWED;
    const cfg = docusignConfig(env());
    if (!cfg) return OFF;
    return sendForSignature(await store(), createDocusign(cfg), { tenantId: data.tenantId, signingId: data.signingId, requestId: data.requestId, actor: context.userId });
  });

export const checkDocusign = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.input<typeof one>) => one.parse(d))
  .handler(async ({ data, context }): Promise<SigningOutcome> => {
    if (!(await allowed(context.supabase, data.tenantId))) return NOT_ALLOWED;
    const cfg = docusignConfig(env());
    if (!cfg) return OFF;
    return syncSignature(await store(), createDocusign(cfg), { tenantId: data.tenantId, signingId: data.signingId, actor: context.userId, uuid: () => crypto.randomUUID() });
  });

const voided = one.extend({ reason: z.string().trim().min(3).max(200) });
export const voidDocusign = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.input<typeof voided>) => voided.parse(d))
  .handler(async ({ data, context }): Promise<SigningOutcome> => {
    if (!(await allowed(context.supabase, data.tenantId))) return NOT_ALLOWED;
    const cfg = docusignConfig(env());
    if (!cfg) return OFF;
    return voidSignature(await store(), createDocusign(cfg), { tenantId: data.tenantId, signingId: data.signingId, reason: data.reason, actor: context.userId });
  });
