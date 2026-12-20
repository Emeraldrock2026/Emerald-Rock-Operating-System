import { describe, expect, it } from "vitest";
import { DocusignError, createDocusign, docusignConfig, missingSettings, pemToPkcs8, sha256Hex } from "./docusign.server";

/** A stand-in DocuSign: no network, no real account. The key is generated for the test and thrown away. */
async function testKey(): Promise<{ pem: string; publicKey: CryptoKey }> {
  const pair = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
  const der = new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
  return { pem: `-----BEGIN PRIVATE KEY-----\n${Buffer.from(der).toString("base64").replace(/(.{64})/g, "$1\n")}\n-----END PRIVATE KEY-----`, publicKey: pair.publicKey };
}
const ENV = "11111111-2222-3333-4444-555555555555";
const PDF = new TextEncoder().encode("%PDF-1.7 exact frozen proposal bytes");
interface Call { url: string; method: string; headers: Record<string, string>; body: string }
function provider(routes: (c: Call) => Response | undefined) {
  const calls: Call[] = [];
  const fetchImpl = async (url: string, init?: RequestInit) => {
    const c: Call = { url, method: init?.method ?? "GET", headers: (init?.headers ?? {}) as Record<string, string>, body: typeof init?.body === "string" ? init.body : "" };
    calls.push(c);
    if (url.endsWith("/oauth/token")) return Response.json({ access_token: "test-access", expires_in: 3600 });
    return routes(c) ?? new Response("not found", { status: 404 });
  };
  return { calls, fetchImpl };
}
const cfgOf = (pem: string) => ({ integrationKey: "ik", userId: "user", accountId: "acct", privateKey: pem });

describe("DocuSign adapter (mock provider)", () => {
  it("is off until all four settings exist, and names what is missing without values", () => {
    expect(docusignConfig({})).toBeNull();
    expect(docusignConfig({ DOCUSIGN_INTEGRATION_KEY: "a", DOCUSIGN_USER_ID: "b", DOCUSIGN_ACCOUNT_ID: "c", DOCUSIGN_PRIVATE_KEY: " " })).toBeNull();
    expect(missingSettings({ DOCUSIGN_USER_ID: "b" })).toEqual(["DOCUSIGN_INTEGRATION_KEY", "DOCUSIGN_ACCOUNT_ID", "DOCUSIGN_PRIVATE_KEY"]);
    expect(docusignConfig({ DOCUSIGN_INTEGRATION_KEY: "a", DOCUSIGN_USER_ID: "b", DOCUSIGN_ACCOUNT_ID: "c", DOCUSIGN_PRIVATE_KEY: "k" })).not.toBeNull();
  });
  it("signs in with a signed assertion and sends exactly the approved PDF to one signer, on the demo hosts only", async () => {
    const { pem, publicKey } = await testKey();
    const p = provider((c) => (c.method === "POST" && c.url.endsWith("/accounts/acct/envelopes") ? Response.json({ envelopeId: ENV.toUpperCase(), status: "sent" }) : undefined));
    const ds = createDocusign(cfgOf(pem), p.fetchImpl, () => 1_800_000_000_000);
    const id = await ds.send({ signingId: "sig-1", pdf: PDF, fileName: "ERC-26-0556 Rev A.pdf", subject: "ERC-26-0556 Rev A", signerName: "Pat Lee", signerEmail: "pat@acme.test" });
    expect(id).toBe(ENV);
    expect(p.calls.map((c) => new URL(c.url).host)).toEqual(["account-d.docusign.com", "demo.docusign.net"]);
    const assertion = new URLSearchParams(p.calls[0]!.body).get("assertion")!;
    const [h, cl, sg] = assertion.split(".") as [string, string, string];
    const claims = JSON.parse(Buffer.from(cl, "base64url").toString()) as Record<string, unknown>;
    expect(claims).toMatchObject({ iss: "ik", sub: "user", aud: "account-d.docusign.com", scope: "signature impersonation" });
    expect(await crypto.subtle.verify("RSASSA-PKCS1-v1_5", publicKey, Buffer.from(sg, "base64url"), new TextEncoder().encode(`${h}.${cl}`))).toBe(true);
    const sent = JSON.parse(p.calls[1]!.body) as { status: string; documents: { documentBase64: string }[]; recipients: { signers: { name: string; email: string }[] }; customFields: { textCustomFields: { name: string; value: string }[] } };
    expect(p.calls[1]!.headers["Authorization"]).toBe("Bearer test-access");
    expect(Buffer.from(sent.documents[0]!.documentBase64, "base64").equals(Buffer.from(PDF))).toBe(true);
    expect(sent.documents).toHaveLength(1);
    expect(sent.recipients.signers).toEqual([{ recipientId: "1", routingOrder: "1", name: "Pat Lee", email: "pat@acme.test" }]);
    expect(sent.customFields.textCustomFields[0]).toMatchObject({ name: "erc_signing_id", value: "sig-1" });
    expect(JSON.stringify(p.calls)).not.toContain(pem.slice(40, 80));
  });
  it("finds an envelope already made for a signing record instead of sending again", async () => {
    const { pem } = await testKey();
    const p = provider((c) => (c.url.includes("/envelopes?") ? Response.json(c.url.includes(encodeURIComponent("erc_signing_id=sig-1")) ? { envelopes: [{ envelopeId: ENV }] } : { envelopes: [] }) : undefined));
    const ds = createDocusign(cfgOf(pem), p.fetchImpl);
    expect(await ds.find("sig-1", "2026-12-20T00:00:00Z")).toBe(ENV);
    expect(await ds.find("sig-2", "2026-12-20T00:00:00Z")).toBeNull();
    expect(p.calls.filter((c) => c.url.endsWith("/oauth/token"))).toHaveLength(1);
  });
  it("reads completed, declined and voided states and fetches the signed PDF and certificate", async () => {
    const { pem } = await testKey();
    let state: Record<string, unknown> = { status: "completed", completedDateTime: "2026-12-21T10:00:00Z" };
    const p = provider((c) => {
      if (c.url.endsWith(`/envelopes/${ENV}`) && c.method === "GET") return Response.json(state);
      if (c.url.endsWith("/recipients")) return Response.json({ signers: [{ declinedReason: "Fee too high" }] });
      if (c.url.endsWith("/documents/1")) return new Response("%PDF-1.7 signed", { headers: { "content-type": "application/pdf" } });
      if (c.url.endsWith("/documents/certificate")) return new Response("%PDF-1.7 certificate", { headers: { "content-type": "application/pdf" } });
      if (c.url.endsWith(`/envelopes/${ENV}`) && c.method === "PUT") return Response.json({});
      return undefined;
    });
    const ds = createDocusign(cfgOf(pem), p.fetchImpl);
    expect(await ds.status(ENV)).toEqual({ status: "completed", completedOn: "2026-12-21T10:00:00Z", reason: "" });
    expect(new TextDecoder().decode(await ds.file(ENV, "signed"))).toBe("%PDF-1.7 signed");
    expect(new TextDecoder().decode(await ds.file(ENV, "certificate"))).toBe("%PDF-1.7 certificate");
    state = { status: "declined" };
    expect(await ds.status(ENV)).toEqual({ status: "declined", completedOn: null, reason: "Fee too high" });
    state = { status: "voided", voidedReason: "Superseded" };
    expect(await ds.status(ENV)).toMatchObject({ status: "voided", reason: "Superseded" });
    state = { status: "something-new" };
    expect((await ds.status(ENV)).status).toBe("other");
    await ds.void(ENV, "Superseded by Rev B");
    expect(JSON.parse(p.calls.at(-1)!.body)).toEqual({ status: "voided", voidedReason: "Superseded by Rev B" });
  });
  it("separates a definite refusal from an unknown outcome and never leaks secrets", async () => {
    const { pem } = await testKey();
    const refused = createDocusign(cfgOf(pem), provider(() => Response.json({ errorCode: "INVALID_EMAIL", message: "secret detail" }, { status: 400 })).fetchImpl);
    const e1 = await refused.send({ signingId: "s", pdf: PDF, fileName: "a.pdf", subject: "s", signerName: "P", signerEmail: "x" }).catch((e: unknown) => e);
    expect(e1).toBeInstanceOf(DocusignError);
    expect(e1).toMatchObject({ code: "REFUSED", status: 400, definite: true, message: "DOCUSIGN_REFUSED" });
    const down = createDocusign(cfgOf(pem), provider(() => new Response("oops", { status: 503 })).fetchImpl);
    expect(await down.send({ signingId: "s", pdf: PDF, fileName: "a.pdf", subject: "s", signerName: "P", signerEmail: "x" }).catch((e: unknown) => e)).toMatchObject({ definite: false });
    const offline = createDocusign(cfgOf(pem), async () => { throw new Error("socket"); });
    expect(await offline.status(ENV).catch((e: unknown) => e)).toMatchObject({ code: "UNREACHABLE", definite: false });
    const badKey = createDocusign(cfgOf("-----BEGIN PRIVATE KEY-----\nnot a key\n-----END PRIVATE KEY-----"), provider(() => undefined).fetchImpl);
    expect(await badKey.status(ENV).catch((e: unknown) => e)).toMatchObject({ code: "KEY" });
    const notPdf = createDocusign(cfgOf(pem), provider(() => new Response("<html>")).fetchImpl);
    expect(await notPdf.file(ENV, "signed").catch((e: unknown) => e)).toMatchObject({ code: "BAD_REPLY" });
  });
  it("wraps a DocuSign-style RSA key without changing it, and fingerprints bytes", async () => {
    const inner = Uint8Array.from({ length: 300 }, (_, i) => i % 251);
    const pem = `-----BEGIN RSA PRIVATE KEY-----\n${Buffer.from(inner).toString("base64")}\n-----END RSA PRIVATE KEY-----`;
    const out = pemToPkcs8(pem);
    expect(out[0]).toBe(0x30);
    expect(Buffer.from(out.subarray(out.length - 300)).equals(Buffer.from(inner))).toBe(true);
    expect(out.length).toBe(300 + 4 + 3 + 15 + 4);
    expect(await sha256Hex(new TextEncoder().encode("abc"))).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
});
