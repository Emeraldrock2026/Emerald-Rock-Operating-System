import { describe, expect, it, vi } from "vitest";
const fake = vi.hoisted(() => ({ calls: [] as unknown[][], answer: null as unknown, error: null as unknown }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (table: string) => {
  fake.calls.push(["from",table]);
  const q = { select: (s: string) => { fake.calls.push(["select",s]); return q; }, eq: (k: string, v: unknown) => { fake.calls.push(["eq",k,v]); return q; }, maybeSingle: async () => ({ data: fake.answer, error: fake.error }) }; return q;
} } }));
import { integrityProjectQuery, integrityProjectModuleQuery } from "./programme-integrity-data";
const run = async (q: ReturnType<typeof integrityProjectQuery> | ReturnType<typeof integrityProjectModuleQuery>) => {
  if (typeof q.queryFn !== "function") throw Error("Missing query"); return q.queryFn({} as never);
};
describe("Programme integrity project context: narrow restricted reads", () => {
  it("reads only display fields of the exact business/project, and returns no project when access refuses it", async () => {
    fake.calls=[]; fake.answer=null; fake.error=null;
    const q=integrityProjectQuery("synthetic-tenant", "synthetic-project");
    expect(q.queryKey).toEqual(["tenant","synthetic-tenant","project","synthetic-project","integrity-context"]);
    expect(await run(q)).toBeNull();
    expect(fake.calls).toEqual([["from","projects"],["select","id, reference, name"],["eq","tenant_id","synthetic-tenant"],["eq","id","synthetic-project"]]);
    fake.error=new Error("refused"); await expect(run(q)).rejects.toThrow("refused"); fake.error=null;
  });
  it("reads only Programmes for that business/project and refuses a missing or off switch", async () => {
    fake.calls=[]; fake.answer=null; fake.error=null;
    const q=integrityProjectModuleQuery("synthetic-tenant","synthetic-project");
    expect(await run(q)).toBe(false);
    expect(fake.calls).toEqual([["from","project_modules"],["select","module_id, enabled"],["eq","tenant_id","synthetic-tenant"],["eq","project_id","synthetic-project"],["eq","module_id","programmes"]]);
    fake.answer={enabled:false}; expect(await run(q)).toBe(false);
    fake.answer={enabled:true}; expect(await run(q)).toBe(true);
  });
});
