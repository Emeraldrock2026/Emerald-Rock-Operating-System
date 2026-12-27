// The only code that talks to the PlanSure reader service (tools/programme-integrity-worker). The address and token come from the
// server's own settings, never from a request, so a caller cannot point this at another host. The file's name is never sent, nothing
// is logged about a file except an outcome code, and nothing is stored on either side.
import { MAX_NATIVE_BYTES, nativeReadAllowed, readerVerified, type NativeFormat, type ReaderState } from "./domain/programme-integrity/native";
import type { MembershipContext, MembershipStatus, TenantRole } from "./domain/permissions";
import type { ModuleId } from "./domain/modules";

export interface ReaderConfig { base: string; token: string }
type Env = Record<string, string | undefined>;
/** Https only (plain http is accepted for this machine alone, for local checks), no credentials, query or fragment, and a long token. */
export function readerConfig(env: Env): ReaderConfig | null {
  const raw = env["PLANSURE_READER_URL"], token = env["PLANSURE_READER_TOKEN"];
  if (!raw || !token || token.length < 32) return null;
  let u: URL;
  try { u = new URL(raw); } catch { return null; }
  const local = u.hostname === "127.0.0.1" || u.hostname === "localhost";
  if (!(u.protocol === "https:" || (u.protocol === "http:" && local)) || u.username || u.password || u.search || u.hash) return null;
  return { base: u.origin + u.pathname.replace(/\/+$/, ""), token };
}

type Fetch = (input: string, init: RequestInit) => Promise<Response>;
const MAX_ANSWER_BYTES = 8 * 1024 * 1024;
const both = (a: AbortSignal, b?: AbortSignal): AbortSignal => (b ? AbortSignal.any([a, b]) : a);

/** Asks the reader what it is. Anything but the validated versions with isolation in place leaves native files refused. */
export async function readerState(cfg: ReaderConfig | null, fetchImpl: Fetch = fetch): Promise<ReaderState> {
  if (!cfg) return "not_configured";
  try {
    const r = await fetchImpl(`${cfg.base}/v1/health`, { method: "GET", headers: { Authorization: `Bearer ${cfg.token}` }, redirect: "manual", signal: AbortSignal.timeout(5000) });
    if (r.status !== 200) return "unreachable";
    return readerVerified(await r.json()) ? "ready" : "unverified";
  } catch { return "unreachable"; }
}

export type ReaderAnswer = { ok: true; json: string } | { ok: false; code: string };
const CODE = /^[a-z_]{1,40}$/;
/** Sends one file's bytes and its format. A redirect, an over-long answer, a time-out or anything unparseable is a refusal. */
export async function readNativeFile(cfg: ReaderConfig, format: NativeFormat, bytes: Uint8Array, fetchImpl: Fetch = fetch, signal?: AbortSignal): Promise<ReaderAnswer> {
  if (!bytes.length || bytes.length > MAX_NATIVE_BYTES) return { ok: false, code: "too_large" };
  let r: Response;
  try {
    r = await fetchImpl(`${cfg.base}/v1/read`, {
      method: "POST", redirect: "manual", signal: both(AbortSignal.timeout(75_000), signal), body: bytes as BodyInit,
      headers: { Authorization: `Bearer ${cfg.token}`, "Content-Type": "application/octet-stream", "X-PlanSure-Format": format },
    });
  } catch { return { ok: false, code: signal?.aborted ? "cancelled" : "unreachable" }; }
  try {
    if (r.status >= 300 && r.status < 400) return { ok: false, code: "unreachable" };
    const declared = Number(r.headers.get("content-length") ?? "0");
    if (declared > MAX_ANSWER_BYTES) return { ok: false, code: "too_many" };
    if (!r.body) return { ok: false, code: "bad_answer" };
    const stream = r.body.getReader(), decoder = new TextDecoder();
    let received = 0, text = "";
    try {
      for (;;) {
        const chunk = await stream.read();
        if (chunk.done) break;
        received += chunk.value.byteLength;
        if (received > MAX_ANSWER_BYTES) { await stream.cancel(); return { ok: false, code: "too_many" }; }
        text += decoder.decode(chunk.value, { stream: true });
      }
      text += decoder.decode();
    } finally { stream.releaseLock(); }
    const j: unknown = JSON.parse(text);
    if (typeof j !== "object" || j === null) return { ok: false, code: "bad_answer" };
    const o = j as Record<string, unknown>;
    if (r.status === 200 && o["ok"] === true && typeof o["result"] === "object" && o["result"] !== null) return { ok: true, json: JSON.stringify(o["result"]) };
    if (r.status === 401 || r.status === 404) return { ok: false, code: "unreachable" };
    const code = o["code"];
    return { ok: false, code: typeof code === "string" && CODE.test(code) ? code : "bad_answer" };
  } catch { return { ok: false, code: "bad_answer" }; }
}

/** What the server needs to know about the caller, each read made as the signed-in person so row-level access decides the answer. */
export interface ReaderGateReads {
  isActiveMember(tenantId: string): Promise<boolean>;
  tenantStatus(tenantId: string): Promise<string | null>;
  membership(tenantId: string): Promise<{ role: string; status: string; commercial_access: boolean } | null>;
  modulesOn(tenantId: string): Promise<string[]>;
  canViewProject(tenantId: string, projectId: string): Promise<boolean>;
  programmesOn(tenantId: string, projectId: string): Promise<boolean>;
}
const ROLES: readonly string[] = ["owner_admin", "resource_manager", "employee"];
/** The page's rule, decided again on the server for this business and, when named, this project. */
export async function mayReadNative(r: ReaderGateReads, tenantId: string, projectId: string | null): Promise<boolean> {
  const [activeMember, tenantStatus, membership, modules] = await Promise.all([r.isActiveMember(tenantId), r.tenantStatus(tenantId), r.membership(tenantId), r.modulesOn(tenantId)]);
  const access: MembershipContext | null = membership && ROLES.includes(membership.role) ? { role: membership.role as TenantRole, status: membership.status as MembershipStatus, commercialAccess: membership.commercial_access, tenantActive: tenantStatus === "active", enabledModules: new Set(modules as ModuleId[]) } : null;
  const project = projectId ? { viewable: await r.canViewProject(tenantId, projectId), programmesOn: await r.programmesOn(tenantId, projectId) } : null;
  return nativeReadAllowed({ access, activeMember, project });
}

