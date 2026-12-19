import { describe, expect, it } from "vitest";
import { decisionProblem, reviewLink, reviewStatus, reviewTotals, selectable, TOKEN } from "./client-review";

describe("client review", () => {
  it("treats a link past its date as expired", () => {
    const now = new Date("2026-12-19T12:00:00Z");
    expect(reviewStatus("open", "2026-12-19T11:59:59Z", now)).toBe("expired");
    expect(reviewStatus("open", "2026-12-20T00:00:00Z", now)).toBe("open");
    expect(reviewStatus("approved", "2026-12-01T00:00:00Z", now)).toBe("approved");
  });
  it("offers only items not already with the client or approved", () => {
    expect(selectable([{ id: 1, state: "free" as const }, { id: 2, state: "in_review" as const }, { id: 3, state: "approved" as const }, { id: 4 }]).map((i) => i.id)).toEqual([1, 4]);
  });
  it("adds hours and pounds without drift", () => {
    expect(reviewTotals([{ hours: 0.1 }, { hours: 0.2 }], [{ amount: 0.1 }, { amount: 0.2 }])).toEqual({ hours: 0.3, expenses: 0.3 });
  });
  it("needs a name always and a reason to return", () => {
    expect(decisionProblem(true, "Chris Client", "")).toBeNull();
    expect(decisionProblem(true, " ", "")).toBe("Enter your name.");
    expect(decisionProblem(false, "Chris Client", "")).toBe("Say what needs correcting.");
  });
  it("builds a link only the token can open", () => {
    const t = "a".repeat(64);
    expect(reviewLink("https://example.test/", t)).toBe(`https://example.test/review/${t}`);
    expect(TOKEN.test(t)).toBe(true);
    expect(TOKEN.test("../x")).toBe(false);
  });
});
