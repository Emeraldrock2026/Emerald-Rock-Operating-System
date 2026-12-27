// The server's dealings with the PlanSure reader, with a stand-in for the network. No real service is called here; the reader itself is
// exercised against genuine files by tools/programme-integrity-worker/tests/run.py.
import { describe, expect, it } from "vitest";
import answer from "./domain/programme-integrity/fixtures/reader-mpp14relations.json";
import { MAX_NATIVE_BYTES, VALIDATED_READER } from "./domain/programme-integrity/native";
import { mayReadNative, readerConfig, readerState, readNativeFile, type ReaderGateReads } from "./plansure-reader.server";

const token = "t".repeat(40), cfg = { base: "https://reader.example", token };
const health = { ok: true, service: "plansure-native-reader", schema: "plansure-native-1", adapter: VALIDATED_READER.adapter, mpxj: VALIDATED_READER.mpxj, formats: ["pp", "mpp"], maxBytes: MAX_NATIVE_BYTES, networkIsolation: "namespace", storesFiles: false };
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
type Call = { url: string; init: RequestInit };
const net = (reply: (c: Call) => Response | Promise<Response>) => { const calls: Call[] = []; return { calls, fetch: async (url: string, init: RequestInit) => { calls.push({ url, init }); return reply({ url, init }); } }; };
const bytes = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 1, 2, 3]);

describe("PlanSure reader: where it is and whether it may be used", () => {
  it("takes its address only from server settings: https, no credentials or query, and a long token", () => {
    expect(readerConfig({ PLANSURE_READER_URL: "https://reader.example/", PLANSURE_READER_TOKEN: token })).toEqual(cfg);
    expect(readerConfig({ PLANSURE_READER_URL: "http://127.0.0.1:8099", PLANSURE_READER_TOKEN: token })).toEqual({ base: "http://127.0.0.1:8099", token });
    for (const env of [{}, { PLANSURE_READER_URL: "https://reader.example" }, { PLANSURE_READER_URL: "https://reader.example", PLANSURE_READER_TOKEN: "short" },
      { PLANSURE_READER_URL: "http://reader.example", PLANSURE_READER_TOKEN: token }, { PLANSURE_READER_URL: "https://user:pw@reader.example", PLANSURE_READER_TOKEN: token },
      { PLANSURE_READER_URL: "https://reader.example/?next=x", PLANSURE_READER_TOKEN: token }, { PLANSURE_READER_URL: "file:///etc/passwd", PLANSURE_READER_TOKEN: token }, { PLANSURE_READER_URL: "not a url", PLANSURE_READER_TOKEN: token }])
      expect(readerConfig(env)).toBeNull();
  });
  it("is ready only when the reader itself reports the validated versions; everything else keeps native files refused", async () => {
    expect(await readerState(null)).toBe("not_configured");
    const ok = net(() => json(health));
    expect(await readerState(cfg, ok.fetch)).toBe("ready");
    expect(ok.calls[0]?.url).toBe("https://reader.example/v1/health");
    expect((ok.calls[0]?.init.headers as Record<string, string>)["Authorization"]).toBe(`Bearer ${token}`);
    expect(ok.calls[0]?.init.redirect).toBe("manual");
    expect(await readerState(cfg, net(() => json({ ...health, mpxj: "17.0.0" })).fetch)).toBe("unverified");
    expect(await readerState(cfg, net(() => json({ ...health, networkIsolation: "none" })).fetch)).toBe("unverified");
    expect(await readerState(cfg, net(() => json({}, 401)).fetch)).toBe("unreachable");
    expect(await readerState(cfg, net(() => new Response(null, { status: 302, headers: { location: "https://elsewhere.example" } })).fetch)).toBe("unreachable");
    expect(await readerState(cfg, net(() => new Response("<html>", { status: 200 })).fetch)).toBe("unreachable");
    expect(await readerState(cfg, net(() => { throw new Error("offline"); }).fetch)).toBe("unreachable");
  });
});

describe("PlanSure reader: sending one file", () => {
  it("sends only the bytes, the format and the token to the fixed address, and returns the reader's result", async () => {
    const n = net(() => json({ ok: true, result: answer }));
    const r = await readNativeFile(cfg, "mpp", bytes, n.fetch);
    expect(r.ok && JSON.parse(r.json)).toEqual(answer);
    const c = n.calls[0]!;
    expect(c.url).toBe("https://reader.example/v1/read");
    expect(c.init.headers).toEqual({ Authorization: `Bearer ${token}`, "Content-Type": "application/octet-stream", "X-PlanSure-Format": "mpp" });
    expect(c.init.body).toBe(bytes); expect(c.init.redirect).toBe("manual"); expect(c.init.method).toBe("POST");
  });
  it("turns every other outcome into a refusal code and never follows a redirect", async () => {
    const code = async (reply: () => Response) => { const r = await readNativeFile(cfg, "pp", bytes, net(reply).fetch); return r.ok ? "ok" : r.code; };
    expect(await code(() => json({ ok: false, code: "encrypted" }, 422))).toBe("encrypted");
    expect(await code(() => json({ ok: false, code: "busy" }, 429))).toBe("busy");
    expect(await code(() => json({ ok: false, code: "<script>" }, 422))).toBe("bad_answer");
    expect(await code(() => json({ ok: true }, 200))).toBe("bad_answer");
    expect(await code(() => new Response("oops", { status: 502 }))).toBe("bad_answer");
    expect(await code(() => json({ ok: false, code: "unauthorised" }, 401))).toBe("unreachable");
    expect(await code(() => new Response(null, { status: 307, headers: { location: "https://elsewhere.example/v1/read" } }))).toBe("unreachable");
    expect(await code(() => json({ ok: true, result: {} }, 200, { "content-length": String(64 * 1024 * 1024) }))).toBe("too_many");
    expect(await code(() => { throw new Error("offline"); })).toBe("unreachable");
  });
  it("sends nothing when the file is empty or over 20 MB, and reports a cancelled read as cancelled", async () => {
    const n = net(() => json({ ok: true, result: answer }));
    expect(await readNativeFile(cfg, "mpp", new Uint8Array(), n.fetch)).toEqual({ ok: false, code: "too_large" });
    expect(await readNativeFile(cfg, "mpp", new Uint8Array(MAX_NATIVE_BYTES + 1), n.fetch)).toEqual({ ok: false, code: "too_large" });
    expect(n.calls).toHaveLength(0);
    const stop = new AbortController();
    const waiting = net(({ init }) => new Promise<Response>((_, reject) => { init.signal?.addEventListener("abort", () => reject(new Error("aborted"))); }));
    const pending = readNativeFile(cfg, "mpp", bytes, waiting.fetch, stop.signal);
    stop.abort();
    expect(await pending).toEqual({ ok: false, code: "cancelled" });
  });
});

describe("PlanSure reader: who may send a file, decided from reads made as that person", () => {
  const T = "00000000-0000-4000-8000-00000000f900", P = "00000000-0000-4000-8000-00000000f901";
  const reads = (o: Partial<Record<keyof ReaderGateReads, unknown>> = {}): ReaderGateReads => ({
    isActiveMember: async () => (o.isActiveMember ?? true) as boolean, tenantStatus: async () => (o.tenantStatus === undefined ? "active" : o.tenantStatus) as string | null,
    membership: async () => (o.membership === undefined ? { role: "employee", status: "active", commercial_access: false } : o.membership) as { role: string; status: string; commercial_access: boolean } | null,
    modulesOn: async () => (o.modulesOn ?? ["clients_projects", "programmes"]) as string[],
    canViewProject: async () => (o.canViewProject ?? true) as boolean, programmesOn: async () => (o.programmesOn ?? true) as boolean,
  });
  it("allows an active member with Projects and Programmes on, with or without a project they can open", async () => {
    expect(await mayReadNative(reads(), T, null)).toBe(true);
    expect(await mayReadNative(reads(), T, P)).toBe(true);
    for (const role of ["owner_admin", "resource_manager"]) expect(await mayReadNative(reads({ membership: { role, status: "active", commercial_access: false } }), T, null)).toBe(true);
  });
  it("refuses another business's member, a suspended person, an unknown role, a paused business, a switched-off module and a project they can't open", async () => {
    for (const o of [{ membership: null }, { isActiveMember: false }, { membership: { role: "employee", status: "suspended", commercial_access: false } }, { membership: { role: "client", status: "active", commercial_access: true } },
      { tenantStatus: "suspended" }, { tenantStatus: null }, { modulesOn: ["clients_projects"] }, { modulesOn: ["programmes"] }, { modulesOn: [] }]) expect(await mayReadNative(reads(o), T, null)).toBe(false);
    expect(await mayReadNative(reads({ canViewProject: false }), T, P)).toBe(false);
    expect(await mayReadNative(reads({ programmesOn: false }), T, P)).toBe(false);
  });
});
