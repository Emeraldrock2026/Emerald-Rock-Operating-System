import { afterEach, describe, expect, it } from "vitest";
import { encryptConnectionKey, decryptConnectionKey, outlookProof, verifyOutlookProof } from "./connectionKeyCrypto.server";
const old = process.env['APP_USER_CONNECTION_KEY_SECRET'];
afterEach(() => { if (old === undefined) delete process.env['APP_USER_CONNECTION_KEY_SECRET']; else process.env['APP_USER_CONNECTION_KEY_SECRET'] = old; });
function syntheticKey() { process.env['APP_USER_CONNECTION_KEY_SECRET'] = Buffer.alloc(32, 7).toString("base64"); }
describe("private Outlook handles", () => {
  it("encrypts, decrypts and detects tampering", () => { syntheticKey(); const c = encryptConnectionKey("synthetic-handle"); expect(c).not.toContain("synthetic"); expect(decryptConnectionKey(c)).toBe("synthetic-handle"); const b = Buffer.from(c, "base64"); b[20] = (b[20] ?? 0) ^ 1; expect(() => decryptConnectionKey(b.toString("base64"))).toThrow(); });
  it("refuses without the provisioned key", () => { delete process.env['APP_USER_CONNECTION_KEY_SECRET']; expect(() => encryptConnectionKey("x")).toThrow(); });
  it("binds popup completion to the person, tenant and a ten-minute window", () => { syntheticKey(); const p = outlookProof("user-a", "tenant-a", 1000); expect(verifyOutlookProof(p, "user-a", "tenant-a", 2000)).toBe(true); expect(verifyOutlookProof(p, "user-b", "tenant-a", 2000)).toBe(false); expect(verifyOutlookProof(p, "user-a", "tenant-b", 2000)).toBe(false); expect(verifyOutlookProof(p, "user-a", "tenant-a", 602_000)).toBe(false); expect(verifyOutlookProof(p + "x", "user-a", "tenant-a", 2000)).toBe(false); });
});
