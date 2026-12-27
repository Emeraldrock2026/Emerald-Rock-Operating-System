import { describe, expect, it } from "vitest";
import { deleteBusinessFlow, type DeleteBusinessPorts } from "./platform.server";

const T = "00000000-0000-4000-8000-00000000d001";
/** In-memory stand-ins only. No database or storage service is contacted. */
function world(o: { refuse?: string; files?: { bucket: string; name: string }[]; listFails?: boolean; failBucket?: string; cap?: number } = {}) {
  const log: string[] = [];
  let stored = [...(o.files ?? [])];
  let privileged = 0;
  const ports: DeleteBusinessPorts = {
    remove: async (id, confirm) => { log.push(`delete:${id}:${confirm}`); return o.refuse ? { data: null, error: { message: o.refuse } } : { data: { rows: 42, files: o.files?.length ?? 0 }, error: null }; },
    privileged: async () => {
      privileged += 1;
      return {
        files: async () => (o.listFails ? { data: null, error: { message: "secret detail" } } : { data: stored.slice(0, o.cap ?? 1000), error: null }),
        removeFiles: async (bucket, names) => {
          log.push(`remove:${bucket}:${names.length}`);
          if (bucket === o.failBucket) return { error: { message: "secret detail" } };
          stored = stored.filter((f) => !(f.bucket === bucket && names.includes(f.name)));
          return { error: null };
        },
      };
    },
  };
  return { ports, log, privileged: () => privileged };
}
const input = { tenantId: T, confirm: "ZZ Made Up" };

describe("permanently deleting a business", () => {
  it("stops at the database's refusal and never creates the privileged side", async () => {
    for (const refuse of ["NOT_AUTHORISED: only a platform administrator can delete a business", "BUSINESS_NOT_SUSPENDED: suspend the business before deleting it", "CONFIRMATION_MISMATCH: type the business name exactly to confirm"]) {
      const w = world({ refuse });
      await expect(deleteBusinessFlow(w.ports, input)).rejects.toThrow(refuse);
      expect(w.privileged()).toBe(0);
      expect(w.log).toEqual([`delete:${T}:ZZ Made Up`]);
    }
  });
  it("removes the stored files only after the business is gone, bucket by bucket", async () => {
    const files = [{ bucket: "project-files", name: `${T}/a.pdf` }, { bucket: "project-files", name: `${T}/b.pdf` }, { bucket: "tenant-branding", name: `${T}/logo.png` }];
    const w = world({ files });
    expect(await deleteBusinessFlow(w.ports, input)).toEqual({ rows: 42, filesRemoved: 3, filesLeft: 0 });
    expect(w.log).toEqual([`delete:${T}:ZZ Made Up`, "remove:project-files:2", "remove:tenant-branding:1"]);
  });
  it("never removes a file outside the deleted business's own folder", async () => {
    const w = world({ files: [{ bucket: "project-files", name: "00000000-0000-4000-8000-00000000beef/x.pdf" }, { bucket: "project-files", name: `${T}x/y.pdf` }, { bucket: "project-files", name: `${T}/ok.pdf` }] });
    expect(await deleteBusinessFlow(w.ports, input)).toEqual({ rows: 42, filesRemoved: 1, filesLeft: 0 });
    expect(w.log.filter((l) => l.startsWith("remove:"))).toEqual(["remove:project-files:1"]);
  });
  it("removes large sets in batches of 100", async () => {
    const w = world({ files: Array.from({ length: 250 }, (_, i) => ({ bucket: "project-files", name: `${T}/${i}.pdf` })) });
    expect((await deleteBusinessFlow(w.ports, input)).filesRemoved).toBe(250);
    expect(w.log.slice(1)).toEqual(["remove:project-files:100", "remove:project-files:100", "remove:project-files:50"]);
  });
  it("keeps going when the listing is capped, until every file is gone", async () => {
    const w = world({ cap: 1000, files: Array.from({ length: 2350 }, (_, i) => ({ bucket: "project-files", name: `${T}/${i}.pdf` })) });
    expect(await deleteBusinessFlow(w.ports, input)).toEqual({ rows: 42, filesRemoved: 2350, filesLeft: 0 });
  });
  it("reports files it could not remove instead of failing, without leaking storage details", async () => {
    const some = world({ files: [{ bucket: "project-files", name: `${T}/a.pdf` }, { bucket: "tenant-branding", name: `${T}/logo.png` }], failBucket: "tenant-branding" });
    expect(await deleteBusinessFlow(some.ports, input)).toEqual({ rows: 42, filesRemoved: 1, filesLeft: 1 });
    expect(await deleteBusinessFlow(world({ listFails: true }).ports, input)).toEqual({ rows: 42, filesRemoved: 0, filesLeft: -1 });
  });
});
