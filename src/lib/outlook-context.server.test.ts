import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
const m = vi.hoisted(() => ({ adminReads: 0, member: true, person: true, row: null as unknown, missing: false }));
vi.mock("@tanstack/react-start/server", () => ({ setResponseHeader: vi.fn(), getRequest: () => new Request("https://os.test/") }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: () => {
  m.adminReads++; const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: m.row, error: m.missing ? { code: "PGRST205", message: "Missing" } : null }) }; return q;
} } }));
vi.mock("./connectionKeyCrypto.server", () => ({ decryptConnectionKey: () => "synthetic-user-handle" }));
import { outlookContext } from "./outlook-context.server";
const fake = () => ({ rpc: async () => ({ data: m.member, error: null }), from: () => {
 const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: m.person ? { id: "synthetic-person" } : null, error: null }) }; return q;
} }) as unknown as SupabaseClient<Database>;
beforeEach(() => { m.adminReads = 0; m.member = true; m.person = true; m.row = null; m.missing = false; });
describe("Outlook staff and tenant checks", () => {
  it("refuses another tenant before any privileged storage is read", async () => { m.member = false; await expect(outlookContext(fake(), "user-a", "tenant-b")).rejects.toThrow(/NOT_AUTHORISED/); expect(m.adminReads).toBe(0); });
  it("requires a linked active person, not just a membership", async () => { m.person = false; await expect(outlookContext(fake(), "user-a", "tenant-a")).rejects.toThrow(/NOT_AUTHORISED/); expect(m.adminReads).toBe(0); });
  it("degrades gracefully before storage approval", async () => { m.missing = true; const p = await outlookContext(fake(), "user-a", "tenant-a"); expect(p.available).toBe(false); expect(p.key).toBeNull(); });
  it("never reuses a connection made in another tenant", async () => { m.row = { tenant_id: "tenant-b", connection_key_ciphertext: "synthetic" }; const p = await outlookContext(fake(), "user-a", "tenant-a"); expect(p.key).toBeNull(); });
});
