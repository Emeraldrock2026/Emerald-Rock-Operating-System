import { describe, expect, it } from "vitest";
import { decisionProblem, managerCandidates, managerWarning, NO_APPROVALS, parseInbox, parseSummary, sheetBreakdown } from "./approvals";

describe("approvals summary", () => {
  it("reads the database answer and treats anything else as no approvals", () => {
    expect(parseSummary({ approver: true, admin: false, time_on: true, timesheets: 2, leave: "1" })).toEqual({ approver: true, admin: false, timeOn: true, timesheets: 2, leave: 1 });
    expect(parseSummary(null)).toEqual(NO_APPROVALS);
    expect(parseSummary({ approver: "yes", timesheets: -3 })).toEqual(NO_APPROVALS);
  });
});

describe("approvals inbox", () => {
  const raw = {
    admin: false, time_on: true,
    timesheets: [{
      id: "s1", version: 2, employee_id: "e1", person: "Ann Report", own: false, week_start: "2026-12-07", submitted_at: "2026-12-12T09:00:00Z", hours: "8.00",
      private_note: "never shown", fee: 100,
      lines: [
        { work_date: "2026-12-07", kind: "project_chargeable", project: "ERC-0001 Quarry", planned_hours: 7.5, actual_hours: 6, client_narrative: "Programme", private_note: "secret" },
        { work_date: "2026-12-08", kind: "internal", internal_category: "leave", planned_hours: null, actual_hours: 2, client_narrative: "" },
        { work_date: "2026-12-08", kind: "made_up", actual_hours: 99 },
      ],
    }, { person: "No id" }],
    leave: [{ id: "l1", version: 1, employee_id: "e1", person: "Ann Report", starts_on: "2027-01-11", ends_on: "2027-01-12", hours: 16, day_hours: [{ date: "2027-01-11", hours: 8 }, { date: "2027-01-12", hours: 8 }, { date: "", hours: 8 }], note: " Family visit ", requested_at: null, entitlement_hours: 200 }],
  };
  const inbox = parseInbox(raw);

  it("keeps only the fields a decision needs", () => {
    expect(inbox.timesheets).toHaveLength(1);
    expect(inbox.timesheets[0]?.lines).toHaveLength(2);
    expect(JSON.stringify(inbox)).not.toMatch(/secret|never shown|private_note|fee|entitlement/);
    expect(inbox.leave[0]).toMatchObject({ hours: 16, note: "Family visit", days: [{ date: "2027-01-11", hours: 8 }, { date: "2027-01-12", hours: 8 }] });
  });
  it("splits a timesheet and never counts leave as work", () => {
    expect(sheetBreakdown(inbox.timesheets[0]?.lines ?? [])).toEqual({ planned: 7.5, chargeable: 6, nonChargeable: 0, internal: 0, leave: 2, worked: 6 });
  });
  it("gives an empty inbox for a malformed answer", () => {
    expect(parseInbox("nope")).toEqual({ admin: false, timeOn: false, timesheets: [], leave: [] });
  });
});

describe("decisions", () => {
  it("needs a reason to return or decline, not to approve", () => {
    expect(decisionProblem("refuse", "  ")).toMatch(/reason/);
    expect(decisionProblem("refuse", "Split Monday")).toBeNull();
    expect(decisionProblem("approve", "")).toBeNull();
  });
});

describe("choosing a line manager", () => {
  const people = [
    { id: "a", full_name: "Zed", active: true, user_id: "u1" },
    { id: "b", full_name: "Amy", active: true, user_id: null },
    { id: "c", full_name: "Gone", active: false, user_id: "u3" },
    { id: "d", full_name: "Self", active: true, user_id: "u4" },
  ];
  it("offers active people other than the person, by name", () => {
    expect(managerCandidates(people, "d").map((p) => p.id)).toEqual(["b", "a"]);
  });
  it("warns when the manager could not actually approve", () => {
    const on = { leave: true, timesheets: true };
    expect(managerWarning(people[2], on, true)).toMatch(/inactive/);
    expect(managerWarning(people[1], on, true)).toMatch(/no login/);
    expect(managerWarning(people[0], { leave: false, timesheets: false }, true)).toMatch(/No approvals/);
    expect(managerWarning(people[0], on, false)).toMatch(/Time is switched off/);
    expect(managerWarning(people[0], on, true)).toBeNull();
    expect(managerWarning(undefined, on, true)).toBeNull();
  });
});
