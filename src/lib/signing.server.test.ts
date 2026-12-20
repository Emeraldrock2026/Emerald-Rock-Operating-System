import { describe, expect, it } from "vitest";
import { DocusignError, sha256Hex, type Docusign } from "./docusign.server";
import { sendForSignature, syncSignature, voidSignature, type Begin, type SigningRow, type SigningStore } from "./signing.server";

const PDF = new TextEncoder().encode("%PDF-1.7 frozen copy");
const ENV = "11111111-2222-3333-4444-555555555555";
const ids = { tenantId: "t", signingId: "s", actor: "u" };
async function setup(over: { begin?: Begin; row?: Partial<SigningRow> | null; ds?: Partial<Docusign> } = {}) {
  const log: string[] = []; const files = new Map<string, Uint8Array>(); const sends: { pdf: Uint8Array; signerEmail: string }[] = [];
  let begin: Begin = over.begin ?? { state: "send", path: "t/o/r.pdf", sha256: await sha256Hex(PDF), signerName: "Pat Lee", signerEmail: "pat@acme.test", subject: "ERC-1 Rev A" };
  const row: SigningRow | null = over.row === null ? null : { id: "s", opportunityId: "o", method: "docusign", status: "issued", envelopeId: ENV, createdAt: "2026-12-20T10:00:00Z", ...over.row };
  const store: SigningStore = {
    begin: async () => { log.push("begin"); const b = begin; if (b.state === "send") begin = { ...b, state: "reconcile" }; return b; },
    sent: async (_t, _s, e) => { log.push(`sent:${e}`); begin = { state: "exists", envelopeId: e }; },
    abort: async () => { log.push("abort"); },
    apply: async (_t, _s, v) => { log.push(`apply:${v.status}`); applied.push(v); return v.status === "completed" ? "signed" : v.status === "declined" ? "declined" : v.status === "voided" ? "withdrawn" : "issued"; },
    row: async () => row, proposalPdf: async () => PDF, putFile: async (p, b) => { files.set(p, b); },
  };
  const applied: Parameters<SigningStore["apply"]>[2][] = [];
  const ds = { send: async (v: { pdf: Uint8Array; signerEmail: string }) => { sends.push(v); return ENV; }, find: async () => null, status: async () => ({ status: "sent", completedOn: null, reason: "" }),
    file: async (_i: string, w: string) => new TextEncoder().encode(`%PDF-${w}`), void: async () => { log.push("void"); }, ...over.ds } as Docusign;
  return { store, ds, log, files, sends, applied };
}

describe("Sending for signature (stand-in DocuSign)", () => {
  it("sends the exact approved PDF once, and a repeat does not send again", async () => {
    const x = await setup();
    expect(await sendForSignature(x.store, x.ds, { ...ids, requestId: "r" })).toEqual({ ok: true, status: "issued" });
    expect(await sendForSignature(x.store, x.ds, { ...ids, requestId: "r2" })).toEqual({ ok: true, status: "issued" });
    expect(x.sends).toHaveLength(1);
    expect(x.sends[0]!.pdf).toBe(PDF);
    expect(x.log).toEqual(["begin", `sent:${ENV}`, "begin"]);
  });
  it("refuses to send a PDF that no longer matches the approved copy", async () => {
    const x = await setup({ begin: { state: "send", path: "p", sha256: "0".repeat(64), signerName: "P", signerEmail: "p@a.test", subject: "S" } });
    expect(await sendForSignature(x.store, x.ds, { ...ids, requestId: "r" })).toMatchObject({ ok: false, code: "SIGNING_FILE" });
    expect(x.sends).toHaveLength(0);
    expect(x.log).toEqual(["begin", "abort"]);
  });
  it("after an interrupted send, finds the envelope that was made instead of making another", async () => {
    const x = await setup({ begin: { state: "reconcile", path: "p", sha256: "x", signerName: "P", signerEmail: "p@a.test", subject: "S" }, ds: { find: async () => ENV } });
    expect(await sendForSignature(x.store, x.ds, { ...ids, requestId: "r" })).toEqual({ ok: true, status: "issued" });
    expect(x.sends).toHaveLength(0);
    expect(x.log).toEqual(["begin", `sent:${ENV}`]);
  });
  it("releases the copy on a definite refusal, but keeps it held when the outcome is unknown", async () => {
    const refused = await setup({ ds: { send: async () => { throw new DocusignError("REFUSED", 400, true); } } });
    expect(await sendForSignature(refused.store, refused.ds, { ...ids, requestId: "r" })).toMatchObject({ ok: false, code: "DOCUSIGN_REFUSED" });
    expect(refused.log).toEqual(["begin", "abort"]);
    const unknown = await setup({ ds: { send: async () => { throw new DocusignError("UNREACHABLE", null, false); } } });
    const out = await sendForSignature(unknown.store, unknown.ds, { ...ids, requestId: "r" });
    expect(out).toMatchObject({ ok: false, code: "DOCUSIGN_UNREACHABLE" });
    expect(out.ok ? "" : out.message).toContain("not sent twice");
    expect(unknown.log).toEqual(["begin"]);
  });
  it("records a completed envelope only with the stored signed PDF and certificate", async () => {
    let n = 0;
    const x = await setup({ ds: { status: async () => ({ status: "completed", completedOn: "2026-12-21T10:00:00Z", reason: "" }) } });
    expect(await syncSignature(x.store, x.ds, { ...ids, uuid: () => `f${++n}` })).toEqual({ ok: true, status: "signed" });
    expect([...x.files.keys()]).toEqual(["t/o/s/f1.pdf", "t/o/s/f2.pdf"]);
    expect(x.applied[0]).toMatchObject({ status: "completed", signedOn: "2026-12-21", signedPath: "t/o/s/f1.pdf", certPath: "t/o/s/f2.pdf", signedSha: await sha256Hex(new TextEncoder().encode("%PDF-signed")), certSha: await sha256Hex(new TextEncoder().encode("%PDF-certificate")) });
  });
  it("passes on a decline with its reason, keeps an in-progress status, and changes nothing if DocuSign can't be read", async () => {
    const declined = await setup({ ds: { status: async () => ({ status: "declined", completedOn: null, reason: "Fee too high" }) } });
    expect(await syncSignature(declined.store, declined.ds, { ...ids, uuid: () => "f" })).toEqual({ ok: true, status: "declined" });
    expect(declined.applied[0]).toEqual({ status: "declined", reason: "Fee too high" });
    const waiting = await setup();
    expect(await syncSignature(waiting.store, waiting.ds, { ...ids, uuid: () => "f" })).toEqual({ ok: true, status: "issued" });
    const down = await setup({ ds: { status: async () => { throw new DocusignError("UNREACHABLE", null, false); } } });
    expect(await syncSignature(down.store, down.ds, { ...ids, uuid: () => "f" })).toMatchObject({ ok: false, code: "DOCUSIGN_UNREACHABLE" });
    expect(down.applied).toHaveLength(0);
    const manual = await setup({ row: { method: "manual", envelopeId: null } });
    expect(await syncSignature(manual.store, manual.ds, { ...ids, uuid: () => "f" })).toMatchObject({ ok: false, code: "SIGNING_STATE" });
  });
  it("voids at DocuSign before recording the withdrawal, and only for a copy that is out", async () => {
    const x = await setup();
    expect(await voidSignature(x.store, x.ds, { ...ids, reason: "Replaced by Rev B" })).toEqual({ ok: true, status: "withdrawn" });
    expect(x.log).toEqual(["void", "apply:voided"]);
    const done = await setup({ row: { status: "signed" } });
    expect(await voidSignature(done.store, done.ds, { ...ids, reason: "x" })).toMatchObject({ ok: false, code: "SIGNING_STATE" });
    expect(done.log).toEqual([]);
  });
});
