import { createCipheriv, createDecipheriv, randomBytes, createHmac, timingSafeEqual } from "node:crypto";
/** Lovable provisions the encryption key when the per-person connector is linked. Never generate or expose another one. */
function key(): Buffer {
  const raw = process.env['APP_USER_CONNECTION_KEY_SECRET'];
  if (!raw) throw new Error("Outlook encryption is not configured");
  const k = Buffer.from(raw, "base64");
  if (k.length !== 32) throw new Error("Outlook encryption is not configured");
  return k;
}
export function encryptConnectionKey(plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ct]).toString("base64");
}
export function decryptConnectionKey(stored: string): string {
  const buf = Buffer.from(stored, "base64");
  const decipher = createDecipheriv("aes-256-gcm", key(), buf.subarray(0, 12));
  decipher.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString("utf8");
}
/** Signed, short-lived proof ties a popup's completion to the authenticated person and business that started it. */
export function outlookProof(userId: string, tenantId: string, now = Date.now()): string {
  const body = Buffer.from(JSON.stringify({ u: userId, t: tenantId, at: now, n: randomBytes(16).toString("hex") })).toString("base64url");
  return `${body}.${createHmac("sha256", key()).update(body).digest("base64url")}`;
}
export function verifyOutlookProof(proof: string, userId: string, tenantId: string, now = Date.now()): boolean {
  try {
    const [body, sig] = proof.split(".");
    if (!body || !sig) return false;
    const expected = createHmac("sha256", key()).update(body).digest();
    const got = Buffer.from(sig, "base64url");
    if (got.length !== expected.length || !timingSafeEqual(got, expected)) return false;
    const p = JSON.parse(Buffer.from(body, "base64url").toString()) as { u: string; t: string; at: number };
    return p.u === userId && p.t === tenantId && p.at <= now && now - p.at <= 10 * 60_000;
  } catch { return false; }
}
