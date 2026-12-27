import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { checkNativeAnswer, isNativeFormat, MAX_NATIVE_BYTES, nativeFileProblem, nativeReleased, type NativeFormat, type ReaderState } from "./domain/programme-integrity/native";
import { mayReadNative, readerConfig, readerState, readNativeFile, type ReaderGateReads } from "./plansure-reader.server";

interface CallerClient {
  rpc(fn: never, args: never): PromiseLike<{ data: unknown; error: { message: string } | null }>;
  from(table: never): { select(columns: string): Filter };
}
interface Filter extends PromiseLike<{ data: unknown; error: { message: string } | null }> {
  eq(column: string, value: string): Filter;
  maybeSingle(): PromiseLike<{ data: unknown; error: { message: string } | null }>;
}
const obj = (v: unknown): Record<string, unknown> | null => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const str = (v: unknown) => (typeof v === "string" ? v : "");
/** A failed access read is "no", never "yes". */
function reads(sb: CallerClient, userId: string): ReaderGateReads {
  const flag = async (fn: string, args: Record<string, string>) => { const r = await sb.rpc(fn as never, args as never); return !r.error && r.data === true; };
  return {
    isActiveMember: (t) => flag("is_active_member", { _tenant: t }),
    canViewProject: (t, p) => flag("can_view_project", { _tenant: t, _project: p }),
    programmesOn: (t, p) => flag("project_module_active", { _tenant: t, _project: p, _module: "programmes" }),
    tenantStatus: async (t) => { const r = await sb.from("tenants" as never).select("status").eq("id", t).maybeSingle(); return r.error ? null : str(obj(r.data)?.["status"]) || null; },
    membership: async (t) => { const r = await sb.from("tenant_memberships" as never).select("role, status, commercial_access").eq("tenant_id", t).eq("user_id", userId).maybeSingle(); const m = r.error ? null : obj(r.data); return m ? { role: str(m["role"]), status: str(m["status"]), commercial_access: m["commercial_access"] === true } : null; },
    modulesOn: async (t) => { const r = await sb.from("tenant_modules" as never).select("module_id, enabled").eq("tenant_id", t); return r.error || !Array.isArray(r.data) ? [] : r.data.flatMap((x) => { const m = obj(x); return m && m["enabled"] === true ? [str(m["module_id"])] : []; }); },
  };
}
/** The host this request really arrived on; if it cannot be read, native files stay off. */
function released(): boolean {
  try { return nativeReleased(new URL(getRequest().url).hostname, process.env["PLANSURE_NATIVE_RELEASE"]); } catch { return false; }
}
const uuid = z.string().uuid();
const scope = z.object({ tenantId: uuid, projectId: uuid.nullable().default(null) });
/** Whether Asta and Microsoft Project files can be offered to this person right now. It reveals nothing about the service to anyone else. */
export const plansureReaderStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof scope>) => scope.parse(input))
  .handler(async ({ data, context }): Promise<{ state: ReaderState | "no_access" }> => {
    if (!(await mayReadNative(reads(context.supabase as unknown as CallerClient, context.userId), data.tenantId, data.projectId))) return { state: "no_access" };
    if (!released()) return { state: "not_released" };
    return { state: await readerState(readerConfig(process.env)) };
  });

export type NativeReadResult = { ok: true; answer: string } | { ok: false; code: string };
interface NativeUpload { tenantId: string; projectId: string | null; format: NativeFormat; consent: boolean; file: File }
function upload(input: unknown): NativeUpload {
  if (!(input instanceof FormData)) throw new Error("Invalid request");
  const file = input.get("file"), format = input.get("format"), project = input.get("projectId");
  if (!(file instanceof File) || !isNativeFormat(format)) throw new Error("Invalid request");
  if (file.size <= 0 || file.size > MAX_NATIVE_BYTES) throw new Error("Invalid request");
  return { ...scope.parse({ tenantId: input.get("tenantId"), projectId: typeof project === "string" && project ? project : null }), format, consent: input.get("consent") === "yes", file };
}
const sha256Hex = async (bytes: Uint8Array) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as BufferSource))].map((b) => b.toString(16).padStart(2, "0")).join("");

/**
 * Reads one Asta or Microsoft Project file through the PlanSure reader. In order: the person's access to this business and project,
 * their confirmation that the file may be sent, the file's own bytes, and only then the reader. The answer is used only if it is for
 * exactly these bytes from the validated reader. Nothing is saved, and nothing about the file is logged.
 */
export const readNativeProgramme = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(upload)
  .handler(async ({ data, context }): Promise<NativeReadResult> => {
    if (!(await mayReadNative(reads(context.supabase as unknown as CallerClient, context.userId), data.tenantId, data.projectId))) return { ok: false, code: "no_access" };
    if (!data.consent) return { ok: false, code: "consent" };
    if (!released()) return { ok: false, code: "not_released" };
    const cfg = readerConfig(process.env), state = await readerState(cfg);
    if (!cfg || state !== "ready") return { ok: false, code: state === "ready" ? "not_configured" : state };
    const bytes = new Uint8Array(await data.file.arrayBuffer());
    if (nativeFileProblem(data.format, bytes)) return { ok: false, code: "mismatch" };
    let signal: AbortSignal | undefined;
    try { signal = getRequest().signal; } catch { signal = undefined; }
    const r = await readNativeFile(cfg, data.format, bytes, fetch, signal);
    if (!r.ok) return r;
    let raw: unknown;
    try { raw = JSON.parse(r.json); } catch { return { ok: false, code: "bad_answer" }; }
    if (!checkNativeAnswer(raw, { format: data.format, sha256: await sha256Hex(bytes), sizeBytes: bytes.length })) return { ok: false, code: "bad_answer" };
    // Permission can be revoked while a file is being read. Discard the answer if access changed in the meantime.
    if (signal?.aborted) return { ok: false, code: "cancelled" };
    if (!(await mayReadNative(reads(context.supabase as unknown as CallerClient, context.userId), data.tenantId, data.projectId))) return { ok: false, code: "no_access" };
    return { ok: true, answer: r.json };
  });
