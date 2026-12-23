import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildSnapshot, prefill } from "./domain/proposals";
import { finaliseProposal } from "./proposals-data";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), upload: vi.fn(), remove: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: mocks.rpc, storage: { from: () => ({ upload: mocks.upload, remove: mocks.remove }) } } }));
const content = prefill({ title: "Fictional Hawthorn Quay", fee: null, delivery_start: null, delivery_end: null }, { attention: "Jo Fictional", authorName: "Alex Fictional", today: "2026-12-23" });
const snapshot = buildSnapshot({ reference: "ZZT-26-9001-COM-TND", revision: "A", clientName: "Example Structures", consultancy: "Fictional consultancy", content });
const input = { version: 1, snapshot, pdf: new Uint8Array([1, 2, 3]), sha256: "synthetic-hash", requestId: "synthetic-request" };

beforeEach(() => { vi.resetAllMocks(); mocks.upload.mockResolvedValue({ error: null }); mocks.remove.mockResolvedValue({ error: null }); });
describe("final-copy preflight and private upload cleanup", () => {
  it.each(["PROPOSAL_TERMS_REVIEW", "PROPOSAL_TERMS_SUPERSEDED", "STALE_RECORD"])("%s refuses a direct caller before storage", async (code) => {
    const error = { message: `${code}: refused` };
    mocks.rpc.mockResolvedValue({ error });
    await expect(finaliseProposal("fictional-tenant", "fictional-enquiry", input)).rejects.toEqual(error);
    expect(mocks.rpc).toHaveBeenCalledWith("proposal_final_check", { _tenant: "fictional-tenant", _opportunity: "fictional-enquiry", _expected_version: 1 });
    expect(mocks.upload).not.toHaveBeenCalled();
    expect(mocks.remove).not.toHaveBeenCalled();
  });
  it("a refusal after upload removes just that attempt's private PDF", async () => {
    const error = { message: "STALE_RECORD: changed during upload" };
    mocks.rpc.mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({ error });
    await expect(finaliseProposal("fictional-tenant", "fictional-enquiry", input)).rejects.toEqual(error);
    const path = mocks.upload.mock.calls[0]?.[0];
    expect(path).toMatch(/^fictional-tenant\/fictional-enquiry\/.+\.pdf$/);
    expect(mocks.remove).toHaveBeenCalledExactlyOnceWith([path]);
  });
  it("a registered issued copy is never removed", async () => {
    mocks.rpc.mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({ error: null, data: "fictional-revision" });
    await expect(finaliseProposal("fictional-tenant", "fictional-enquiry", input)).resolves.toBe("fictional-revision");
    expect(mocks.remove).not.toHaveBeenCalled();
  });
  it("a failed cleanup is reported rather than silently claiming that the file was removed", async () => {
    mocks.rpc.mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({ error: { message: "STALE_RECORD" } });
    mocks.remove.mockResolvedValue({ error: { message: "storage unavailable" } });
    await expect(finaliseProposal("fictional-tenant", "fictional-enquiry", input)).rejects.toThrow("PROPOSAL_CLEANUP");
  });
});