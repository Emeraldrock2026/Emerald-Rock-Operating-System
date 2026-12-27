import { afterEach, describe, expect, it, vi } from "vitest";
const rpc = vi.hoisted(() => vi.fn(async () => ({ data: 1, error: null })));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
import { recordSignIn } from "./sign-in-record";
afterEach(() => { vi.restoreAllMocks(); rpc.mockClear(); });
describe("first OS sign-in client hint", () => {
  it("calls the trusted capture without a browser-supplied time or user and avoids repeats", async () => {
    vi.spyOn(Date, "now").mockReturnValue(1_800_000_000_000);
    await recordSignIn("synthetic-first", new Date(1_800_000_000_000).toISOString());
    await recordSignIn("synthetic-first", new Date(1_800_000_000_000).toISOString());
    expect(rpc).toHaveBeenCalledTimes(1); expect(rpc).toHaveBeenCalledWith("record_os_sign_in");
  });
  it("ignores a restored session older than two minutes and a missing time", async () => {
    vi.spyOn(Date, "now").mockReturnValue(1_800_000_000_000);
    await recordSignIn("synthetic-old", new Date(1_800_000_000_000 - 180_000).toISOString());
    await recordSignIn("synthetic-none", null); expect(rpc).not.toHaveBeenCalled();
  });
});
