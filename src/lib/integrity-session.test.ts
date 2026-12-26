import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { integritySession, type HeldCheck } from "./integrity-session";
import type { SessionAssessment } from "./domain/programme-integrity/session";

const T = "00000000-0000-4000-8000-00000000f900", T2 = "00000000-0000-4000-8000-00000000f901", P = "00000000-0000-4000-8000-00000000f9a1", P2 = "00000000-0000-4000-8000-00000000f9a2";
const check = (tenantId = T, createdBy = "u1", projectId: string | null = P): HeldCheck => ({
  result: { report: { programme: { name: "ZZ Hawthorn Quay MSCP Rev A" } }, audit: { tenantId, createdBy, projectId }, comparison: null, comparisonIssue: null } as unknown as SessionAssessment,
  labels: new Map(), revision: "Rev A", contractForm: "NEC4", review: {},
});
afterEach(() => integritySession.reset());

describe("the kept programme check", () => {
  it("is never written to browser storage and never holds the file's bytes", () => {
    const src = readFileSync("src/lib/integrity-session.ts", "utf8");
    expect(src).not.toMatch(/localStorage|sessionStorage|indexedDB|document\.cookie|Uint8Array|ArrayBuffer|\bFile\b|Blob/);
  });
  it("comes back only for the same person, business and project", () => {
    integritySession.hold(T, "u1", P, check());
    expect(integritySession.read(T, "u1", P)?.revision).toBe("Rev A");
    expect(integritySession.where(T, "u1")).toEqual({ projectId: P, name: "ZZ Hawthorn Quay MSCP Rev A" });
    expect(integritySession.read(T, "u1", P2)).toBeNull();
    expect(integritySession.read(T, "u1", null)).toBeNull();
    expect(integritySession.read(T, "u2", P)).toBeNull();
    expect(integritySession.read(T2, "u1", P)).toBeNull();
    expect(integritySession.where(T, "u2")).toBeNull();
    expect(integritySession.where(T2, "u1")).toBeNull();
  });
  it("refuses a result that was run under another business, person or project", () => {
    integritySession.hold(T2, "u1", P, check(T));
    integritySession.hold(T, "u2", P, check());
    integritySession.hold(T, "u1", null, check());
    expect(integritySession.where(T, "u1")).toBeNull();
    expect(integritySession.where(T2, "u1")).toBeNull();
    expect(integritySession.where(T, "u2")).toBeNull();
  });
  it("is dropped when another person or business arrives, and kept for the same one", () => {
    integritySession.hold(T, "u1", P, check());
    integritySession.keepOnly(T, "u1");
    expect(integritySession.read(T, "u1", P)).not.toBeNull();
    integritySession.keepOnly(T2, "u1");
    expect(integritySession.read(T, "u1", P)).toBeNull();
    integritySession.hold(T, "u1", P, check());
    integritySession.keepOnly(T, "u2");
    expect(integritySession.read(T, "u1", P)).toBeNull();
  });
  it("is dropped on sign-out, on Clear result and when its project stops being available, but not for a different project", () => {
    integritySession.hold(T, "u1", P, check());
    integritySession.drop(T, "u1", P2);
    integritySession.drop(T, "u1", null);
    expect(integritySession.read(T, "u1", P)).not.toBeNull();
    integritySession.drop(T, "u1", P);
    expect(integritySession.read(T, "u1", P)).toBeNull();
    integritySession.hold(T, "u1", null, check(T, "u1", null));
    integritySession.reset();
    expect(integritySession.where(T, "u1")).toBeNull();
  });
  it("is cleared wherever River's conversation is cleared", () => {
    for (const f of ["src/components/app/sign-out.ts", "src/routes/__root.tsx"]) expect(readFileSync(f, "utf8")).toMatch(/integritySession\.reset\(\)/);
    expect(readFileSync("src/components/app/app-shell.tsx", "utf8")).toMatch(/integritySession\.keepOnly\(tenant\.id, user\.id\)/);
  });
});
