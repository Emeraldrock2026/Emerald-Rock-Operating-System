/**
 * DocuSign adapter, server only. It is off until the four DOCUSIGN_* settings exist, and it only ever talks to DocuSign's
 * demo (sandbox) hosts. It sends exactly the PDF bytes it is given, tags each envelope with the signing record's id so an
 * interrupted send can be found again instead of repeated, and reads status, the signed PDF and the certificate by
 * authenticated calls only. There is no callback address. Errors carry a short code and a status, never a key or token.
 */
export const DOCUSIGN_AUTH_HOST = "account-d.docusign.com";
export const DOCUSIGN_API_BASE = "https://demo.docusign.net/restapi/v2.1";
export const DOCUSIGN_SETTINGS = ["DOCUSIGN_INTEGRATION_KEY", "DOCUSIGN_USER_ID", "DOCUSIGN_ACCOUNT_ID", "DOCUSIGN_PRIVATE_KEY"] as const;
export const SIGNING_FIELD = "erc_signing_id";

export interface DocusignConfig { integrationKey: string; userId: string; accountId: string; privateKey: string }
export type Env = Record<string, string | undefined>;
export function docusignConfig(env: Env): DocusignConfig | null {
  const [integrationKey, userId, accountId, privateKey] = DOCUSIGN_SETTINGS.map((k) => (env[k] ?? "").trim());
  return integrationKey && userId && accountId && privateKey ? { integrationKey, userId, accountId, privateKey } : null;
}
export const missingSettings = (env: Env): string[] => DOCUSIGN_SETTINGS.filter((k) => !(env[k] ?? "").trim());

/** `definite` means DocuSign answered with a refusal, so nothing was created; otherwise the outcome is unknown and must be reconciled. */
export class DocusignError extends Error {
  constructor(public code: "AUTH" | "REFUSED" | "UNREACHABLE" | "BAD_REPLY" | "KEY", public status: number | null, public definite: boolean) { super(`DOCUSIGN_${code}`); }
}
export type EnvelopeStatus = "created" | "sent" | "delivered" | "completed" | "declined" | "voided" | "other";
export interface EnvelopeState { status: EnvelopeStatus; completedOn: string | null; reason: string }
type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

const b64url = (bytes: Uint8Array) => { let s = ""; for (const b of bytes) s += String.fromCharCode(b); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
const b64 = (bytes: Uint8Array) => { let s = ""; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };
const derLen = (n: number) => (n < 128 ? [n] : n < 256 ? [0x81, n] : n < 65536 ? [0x82, n >> 8, n & 255] : [0x83, n >> 16, (n >> 8) & 255, n & 255]);
/** DocuSign issues "RSA PRIVATE KEY" (PKCS#1) keys; the platform's crypto wants PKCS#8, so the key is wrapped without changing it. */
export function pemToPkcs8(pem: string): Uint8Array {
  const pkcs1 = /BEGIN RSA PRIVATE KEY/.test(pem);
  const body = pem.replace(/\\n/g, "\n").replace(/-----[A-Z ]+-----/g, "").replace(/\s+/g, "");
  let raw: Uint8Array;
  try { raw = Uint8Array.from(atob(body), (c) => c.charCodeAt(0)); } catch { throw new DocusignError("KEY", null, true); }
  if (!raw.length) throw new DocusignError("KEY", null, true);
  if (!pkcs1) return raw;
  const algorithm = [0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00];
  const octet = [0x04, ...derLen(raw.length)];
  const inner = [0x02, 0x01, 0x00, ...algorithm, ...octet];
  return Uint8Array.from([0x30, ...derLen(inner.length + raw.length), ...inner, ...raw]);
}

export function createDocusign(cfg: DocusignConfig, fetchImpl: Fetch = fetch, now: () => number = Date.now) {
  let token: { value: string; expires: number } | null = null;
  const call = async (url: string, init?: RequestInit): Promise<Response> => {
    try { return await fetchImpl(url, init); } catch { throw new DocusignError("UNREACHABLE", null, false); }
  };
  async function accessToken(): Promise<string> {
    if (token && token.expires > now() + 60_000) return token.value;
    let key: CryptoKey;
    try { key = await crypto.subtle.importKey("pkcs8", pemToPkcs8(cfg.privateKey) as BufferSource, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]); }
    catch (e) { if (e instanceof DocusignError) throw e; throw new DocusignError("KEY", null, true); }
    const enc = new TextEncoder(), iat = Math.floor(now() / 1000);
    const head = b64url(enc.encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
    const claims = b64url(enc.encode(JSON.stringify({ iss: cfg.integrationKey, sub: cfg.userId, aud: DOCUSIGN_AUTH_HOST, iat, exp: iat + 3600, scope: "signature impersonation" })));
    const sig = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, enc.encode(`${head}.${claims}`)));
    const r = await call(`https://${DOCUSIGN_AUTH_HOST}/oauth/token`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${head}.${claims}.${b64url(sig)}` }).toString() });
    if (!r.ok) throw new DocusignError("AUTH", r.status, r.status < 500);
    const j = (await r.json().catch(() => null)) as { access_token?: unknown; expires_in?: unknown } | null;
    if (!j || typeof j.access_token !== "string") throw new DocusignError("BAD_REPLY", r.status, false);
    token = { value: j.access_token, expires: now() + (typeof j.expires_in === "number" ? j.expires_in : 3600) * 1000 };
    return token.value;
  }
  const api = async (path: string, init: { method?: string; json?: unknown; accept?: string } = {}): Promise<Response> => {
    const t = await accessToken();
    const r = await call(`${DOCUSIGN_API_BASE}/accounts/${encodeURIComponent(cfg.accountId)}${path}`, { method: init.method ?? "GET",
      headers: { Authorization: `Bearer ${t}`, Accept: init.accept ?? "application/json", ...(init.json === undefined ? {} : { "Content-Type": "application/json" }) },
      ...(init.json === undefined ? {} : { body: JSON.stringify(init.json) }) });
    if (!r.ok) throw new DocusignError(r.status === 401 ? "AUTH" : "REFUSED", r.status, r.status < 500);
    return r;
  };
  const json = async (r: Response): Promise<Record<string, unknown>> => { const j = await r.json().catch(() => null); if (!j || typeof j !== "object") throw new DocusignError("BAD_REPLY", r.status, false); return j as Record<string, unknown>; };
  const envelopeId = (v: unknown) => { if (typeof v !== "string" || !/^[0-9a-f-]{36}$/i.test(v)) throw new DocusignError("BAD_REPLY", 200, false); return v.toLowerCase(); };

  return {
    /** Creates and sends one envelope holding exactly `pdf`, for one signer. DocuSign emails the signer: call only on an explicit, confirmed send. */
    async send(v: { signingId: string; pdf: Uint8Array; fileName: string; subject: string; signerName: string; signerEmail: string }): Promise<string> {
      const r = await api("/envelopes", { method: "POST", json: {
        emailSubject: v.subject.slice(0, 100), status: "sent",
        documents: [{ documentId: "1", name: v.fileName, fileExtension: "pdf", documentBase64: b64(v.pdf) }],
        recipients: { signers: [{ recipientId: "1", routingOrder: "1", name: v.signerName, email: v.signerEmail }] },
        customFields: { textCustomFields: [{ name: SIGNING_FIELD, value: v.signingId, show: "false", required: "false" }] },
      } });
      return envelopeId((await json(r))["envelopeId"]);
    },
    /** Finds an envelope already created for this signing record, so a send whose answer was lost is not repeated. */
    async find(signingId: string, since: string): Promise<string | null> {
      const r = await api(`/envelopes?from_date=${encodeURIComponent(since)}&custom_field=${encodeURIComponent(`${SIGNING_FIELD}=${signingId}`)}`);
      const list = (await json(r))["envelopes"];
      const first = Array.isArray(list) ? (list[0] as Record<string, unknown> | undefined) : undefined;
      return first ? envelopeId(first["envelopeId"]) : null;
    },
    async status(id: string): Promise<EnvelopeState> {
      const e = await json(await api(`/envelopes/${encodeURIComponent(id)}`));
      const raw = typeof e["status"] === "string" ? e["status"].toLowerCase() : "";
      const status: EnvelopeStatus = raw === "created" || raw === "sent" || raw === "delivered" || raw === "completed" || raw === "declined" || raw === "voided" ? raw : "other";
      let reason = typeof e["voidedReason"] === "string" ? e["voidedReason"] : "";
      if (status === "declined") {
        const rec = await json(await api(`/envelopes/${encodeURIComponent(id)}/recipients`));
        const signer = Array.isArray(rec["signers"]) ? (rec["signers"][0] as Record<string, unknown> | undefined) : undefined;
        reason = typeof signer?.["declinedReason"] === "string" ? signer["declinedReason"] : "";
      }
      const done = typeof e["completedDateTime"] === "string" ? e["completedDateTime"] : null;
      return { status, completedOn: done, reason: reason.slice(0, 500) };
    },
    /** The signed document, or DocuSign's certificate of completion, as PDF bytes. */
    async file(id: string, which: "signed" | "certificate"): Promise<Uint8Array> {
      const r = await api(`/envelopes/${encodeURIComponent(id)}/documents/${which === "signed" ? "1" : "certificate"}`, { accept: "application/pdf" });
      const bytes = new Uint8Array(await r.arrayBuffer());
      if (bytes.length < 5 || String.fromCharCode(...bytes.subarray(0, 5)) !== "%PDF-") throw new DocusignError("BAD_REPLY", r.status, false);
      return bytes;
    },
    async void(id: string, reason: string): Promise<void> {
      await api(`/envelopes/${encodeURIComponent(id)}`, { method: "PUT", json: { status: "voided", voidedReason: reason.slice(0, 200) } });
    },
  };
}
export type Docusign = ReturnType<typeof createDocusign>;
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as BufferSource))).map((b) => b.toString(16).padStart(2, "0")).join("");
}
