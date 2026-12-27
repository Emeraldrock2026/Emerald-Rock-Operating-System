import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
const m = vi.hoisted(() => ({ adminReads: 0, member: true, person: true, row: null as unknown, missing: false, broken: false, linked: true }));
vi.mock("@tanstack/react-start/server", () => ({ setResponseHeader: vi.fn(), getRequest: () => new Request("https://os.test/") }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: () => {
  m.adminReads++; const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: m.row, error: m.broken ? { code: "XX000", message: "Broken" } : m.missing ? { code: "PGRST205", message: "Missing" } : null }) }; return q;
} } }));
vi.mock("./connectionKeyCrypto.server", () => ({ decryptConnectionKey: () => "synthetic-user-handle" }));
vi.mock("@/integrations/lovable/appUserConnector", () => ({ appUserConnectorConfigured: () => m.linked }));
import { outlookContext, connectionStatus } from "./outlook-context.server";
const fake = () => ({ rpc: async () => ({ data: m.member, error: null }), from: () => {
 const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: m.person ? { id: "synthetic-person" } : null, error: null }) }; return q;
} }) as unknown as SupabaseClient<Database>;
beforeEach(() => { m.adminReads = 0; m.member = true; m.person = true; m.row = null; m.missing = false; m.broken = false; m.linked = true; });
describe("Outlook staff and tenant checks", () => {
  it("refuses another tenant before any privileged storage is read", async () => { m.member = false; await expect(outlookContext(fake(), "user-a", "tenant-b")).rejects.toThrow(/NOT_AUTHORISED/); expect(m.adminReads).toBe(0); });
  it("requires a linked active person, not just a membership", async () => { m.person = false; await expect(outlookContext(fake(), "user-a", "tenant-a")).rejects.toThrow(/NOT_AUTHORISED/); expect(m.adminReads).toBe(0); });
  it("degrades gracefully before storage approval", async () => { m.missing = true; const p = await outlookContext(fake(), "user-a", "tenant-a"); expect(p.available).toBe(false); expect(p.key).toBeNull(); });
  it("never reuses a connection made in another tenant", async () => { m.row = { tenant_id: "tenant-b", connection_key_ciphertext: "synthetic" }; const p = await outlookContext(fake(), "user-a", "tenant-a"); expect(p.key).toBeNull(); });
});
describe("Outlook status names the real cause", () => {
  it("is ready and not connected for linked active staff with everything in place", async () => { expect(await connectionStatus(fake(), "user-a", "tenant-a")).toEqual({ state: "ready", connected: false }); });
  it("is connected only for a connection made in this business", async () => {
    m.row = { tenant_id: "tenant-a" }; expect((await connectionStatus(fake(), "user-a", "tenant-a")).connected).toBe(true);
    m.row = { tenant_id: "tenant-b" }; expect((await connectionStatus(fake(), "user-a", "tenant-a")).connected).toBe(false);
  });
  it("reports membership and profile without any privileged read", async () => {
    m.member = false; expect((await connectionStatus(fake(), "user-a", "tenant-b")).state).toBe("member");
    m.member = true; m.person = false; expect((await connectionStatus(fake(), "user-a", "tenant-a")).state).toBe("profile");
    expect(m.adminReads).toBe(0);
  });
  it("blames the app's Outlook link, not storage, when the link is missing", async () => { m.linked = false; m.missing = true; expect((await connectionStatus(fake(), "user-a", "tenant-a")).state).toBe("connector"); expect(m.adminReads).toBe(0); });
  it("blames storage only when the store itself is missing", async () => { m.missing = true; expect((await connectionStatus(fake(), "user-a", "tenant-a")).state).toBe("storage"); });
  it("fails, rather than guessing a cause, when the store read breaks", async () => { m.broken = true; await expect(connectionStatus(fake(), "user-a", "tenant-a")).rejects.toThrow(/could not be checked/); });
});
