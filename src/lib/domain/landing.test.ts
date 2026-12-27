import { describe, expect, it } from "vitest";
import { landing } from "./landing";

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const go = (over: Partial<Parameters<typeof landing>[0]>) => landing({ platformAdmin: false, choose: false, usableTenantIds: [], lastTenantId: null, ...over });

describe("landing after sign-in", () => {
  it("always sends the platform administrator to Platform Administration, whatever businesses or remembered business exist", () => {
    for (const usableTenantIds of [[], [A], [A, B]]) {
      for (const lastTenantId of [null, A, "gone"]) {
        expect(go({ platformAdmin: true, usableTenantIds, lastTenantId })).toEqual({ to: "admin" });
      }
    }
  });
  it("never redirects an explicit request to choose a business, for anyone", () => {
    expect(go({ platformAdmin: true, choose: true, usableTenantIds: [A], lastTenantId: A })).toEqual({ to: "choose" });
    expect(go({ choose: true, usableTenantIds: [A], lastTenantId: A })).toEqual({ to: "choose" });
  });
  it("keeps the normal landing for everyone else", () => {
    expect(go({ usableTenantIds: [A] })).toEqual({ to: "business", tenantId: A });
    expect(go({ usableTenantIds: [A, B], lastTenantId: B })).toEqual({ to: "business", tenantId: B });
    expect(go({ usableTenantIds: [A, B] })).toEqual({ to: "choose" });
    expect(go({})).toEqual({ to: "choose" });
  });
  it("ignores a remembered business that is stale, removed or not theirs", () => {
    expect(go({ usableTenantIds: [A, B], lastTenantId: "gone" })).toEqual({ to: "choose" });
    expect(go({ usableTenantIds: [A], lastTenantId: "gone" })).toEqual({ to: "business", tenantId: A });
    expect(go({ usableTenantIds: [], lastTenantId: A })).toEqual({ to: "choose" });
  });
});
