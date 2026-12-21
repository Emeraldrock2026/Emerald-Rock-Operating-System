import { describe, expect, it } from "vitest";
import { flagProblem, flagRecipient, myFlagLine, openFlags, parseFlagInbox, parseMyFlags } from "./flags";

const row = { id: "f1", flag_date: "2026-12-21", message: "Site access problem", status: "open", raised_at: "2026-12-21T09:00:00Z", resolved_at: null, resolved_by_me: false, resolution_note: "", version: 1 };

describe("flags to a line manager", () => {
  it("refuses an empty, long or far-off flag and accepts a short dated one", () => {
    expect(flagProblem("  ", "2026-12-21", "2026-12-21")).toMatch(/short message/);
    expect(flagProblem("x".repeat(501), "2026-12-21", "2026-12-21")).toMatch(/500/);
    expect(flagProblem("Hello", "", "2026-12-21")).toMatch(/date/);
    expect(flagProblem("Hello", "2026-11-19", "2026-12-21")).toMatch(/within/);
    expect(flagProblem("Hello", "2027-12-23", "2026-12-21")).toMatch(/within/);
    expect(flagProblem("Hello", "2026-11-20", "2026-12-21")).toBeNull();
    expect(flagProblem("x".repeat(500), "2026-12-22", "2026-12-21")).toBeNull();
  });
  it("names the recipient only when there is an active line manager", () => {
    expect(flagRecipient(null)).toMatchObject({ ok: false });
    expect(flagRecipient({ name: "Sam Lee", approveLeave: false, approveTimesheets: false, active: false })).toMatchObject({ ok: false });
    expect(flagRecipient({ name: "Sam Lee", approveLeave: false, approveTimesheets: false, active: true })).toEqual({ ok: true, name: "Sam Lee" });
  });
  it("reads the person's own flags and drops malformed rows", () => {
    const list = parseMyFlags([{ ...row, recipient: "Sam Lee", recipient_current: true }, { ...row, id: "", recipient: "Sam Lee" }, { ...row, status: "lost", recipient: "Sam Lee" }, { ...row }, null, "x"]);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: "f1", recipient: "Sam Lee", recipientCurrent: true, status: "open" });
    expect(parseMyFlags({})).toEqual([]);
  });
  it("reads a manager's inbox with who raised each flag", () => {
    const list = parseFlagInbox([{ ...row, from: "Ana Ruiz" }, { ...row, id: "f2", status: "resolved", resolved_at: "2026-12-22T09:00:00Z", resolved_by_me: true, from: "Ana Ruiz" }, { ...row, id: "f3" }]);
    expect(list.map((f) => f.id)).toEqual(["f1", "f2"]);
    expect(openFlags(list)).toBe(1);
  });
  it("says where a flag went, who resolved it, and when the recipient has changed", () => {
    const f = parseMyFlags([{ ...row, recipient: "Sam Lee", recipient_current: true }])[0]!;
    expect(myFlagLine(f)).toBe("Sent to Sam Lee, your line manager");
    expect(myFlagLine({ ...f, recipientCurrent: false })).toMatch(/no longer your line manager/);
    expect(myFlagLine({ ...f, status: "resolved", resolutionNote: "Pass arranged" })).toBe("Resolved by Sam Lee: Pass arranged");
    expect(myFlagLine({ ...f, status: "resolved", resolvedByMe: true })).toBe("Resolved by you");
  });
});
