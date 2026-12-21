import { describe, expect, it } from "vitest";
import { expiryHeadline, trainingExpiry, type ExpiryRow } from "./training-expiry";

const today = "2026-12-21";
const r = (id: string, o: Partial<ExpiryRow>): ExpiryRow => ({ id, employee_id: "a", kind: "certification", title: "CSCS card", status: "completed", expires_on: null, ...o });

describe("training expiry reminders", () => {
  it("keeps expired, due soon and missing dates apart", () => {
    const s = trainingExpiry([
      r("1", { title: "First aid", expires_on: "2026-12-01" }),
      r("2", { title: "SMSTS", expires_on: "2027-01-20" }),
      r("3", { title: "CSCS card" }),
      r("4", { title: "IPAF", expires_on: "2027-01-21" }),
    ], today);
    expect(s.expired.map((i) => i.id)).toEqual(["1"]);
    expect(s.dueSoon.map((i) => i.id)).toEqual(["2"]);
    expect(s.noDate.map((i) => i.id)).toEqual(["3"]);
    expect(s.expired[0]!.detail).toBe("Expired 20 days ago · 01/12/2026");
    expect(s.dueSoon[0]!.detail).toBe("Expires in 30 days · 20/01/2027");
    expect(s.noDate[0]!.detail).toMatch(/No expiry date recorded/);
    expect(expiryHeadline(s)).toBe("1 expired · 1 due within 30 days · 1 with no expiry date");
  });
  it("treats today as due, not expired", () => {
    const s = trainingExpiry([r("1", { expires_on: today })], today);
    expect(s.dueSoon[0]!.detail).toBe("Expires today · 21/12/2026");
    expect(s.expired).toEqual([]);
  });
  it("leaves out cancelled and renewed records, per person", () => {
    const s = trainingExpiry([
      r("1", { expires_on: "2026-11-01" }), r("2", { expires_on: "2029-11-01" }),
      r("3", { employee_id: "b", expires_on: "2026-11-01" }),
      r("4", { title: "Old", status: "cancelled", expires_on: "2026-01-01" }),
    ], today);
    expect(s.all.map((i) => i.id)).toEqual(["3"]);
  });
  it("only a completed certification can be missing its date", () => {
    const s = trainingExpiry([
      r("1", { kind: "course", title: "Excel" }), r("2", { kind: "goal", title: "Chartership", status: "in_progress" }),
      r("3", { title: "NEBOSH", status: "planned" }), r("4", { title: "PRINCE2" }),
      r("5", { title: "CSCS card" }), r("6", { title: "cscs card ", expires_on: "2029-01-01" }),
    ], today);
    expect(s.noDate.map((i) => i.id)).toEqual(["4"]);
  });
  it("says so plainly when nothing needs attention", () => {
    expect(expiryHeadline(trainingExpiry([r("1", { expires_on: "2028-01-01" })], today))).toBe("Nothing expired or due within 30 days");
  });
});

describe("an undated certificate is never a renewal", () => {
  it("keeps the expired warning when a same-title record has no expiry date, and lists the undated one too", () => {
    const s = trainingExpiry([r("1", { title: "Site card", expires_on: "2026-12-20" }), r("2", { title: "Site card" })], today);
    expect(s.expired.map((i) => i.id)).toEqual(["1"]);
    expect(s.noDate.map((i) => i.id)).toEqual(["2"]);
  });
  it("keeps a due-soon warning beside an undated record", () => {
    const s = trainingExpiry([r("1", { title: "Site card", expires_on: "2026-12-30" }), r("2", { title: "Site card" })], today);
    expect(s.dueSoon.map((i) => i.id)).toEqual(["1"]);
  });
  it("only a later known expiry supersedes a dated warning", () => {
    expect(trainingExpiry([r("1", { title: "Site card", expires_on: "2026-12-20" }), r("2", { title: "Site card", expires_on: "2029-12-20" })], today).all).toEqual([]);
    expect(trainingExpiry([r("1", { title: "Site card", expires_on: "2026-12-20" }), r("2", { title: "Site card", expires_on: "2026-12-10" })], today).expired.map((i) => i.id)).toEqual(["1"]);
  });
});
