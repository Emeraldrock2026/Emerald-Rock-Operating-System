import { describe, expect, it } from "vitest";
import { actionNotifications, approvalNotifications, buildNotifications, managerSentence, notificationCount, parseMyManager, reminderRows, trainingNotifications } from "./notifications";

const TODAY = "2026-12-19";
const summary = (o: Partial<{ approver: boolean; timesheets: number; leave: number }>) => ({ approver: true, admin: false, timeOn: true, timesheets: 0, leave: 0, ...o });

describe("check-in action reminders", () => {
  const rows = [
    { id: "a", description: "Book CSCS test", owner: "employee", due_on: "2026-12-24", done: false },
    { id: "b", description: "Send CV", owner: "employee", due_on: "2026-12-10", done: false },
    { id: "c", description: "No date", owner: "employee", due_on: null, done: false },
    { id: "d", description: "Done one", owner: "employee", due_on: "2026-12-01", done: true },
    { id: "e", description: "Manager's job", owner: "manager", due_on: "2026-12-01", done: false },
    { id: "f", description: "Today", owner: "employee", due_on: TODAY, done: false },
  ];
  const list = actionNotifications(rows, TODAY);
  it("lists only the person's own open actions, overdue first and undated last", () => {
    expect(list.map((n) => n.key)).toEqual(["action:b", "action:f", "action:a", "action:c"]);
  });
  it("states the due date and how late or soon it is", () => {
    expect(list.map((n) => [n.detail, n.urgency])).toEqual([
      ["Overdue by 9 days · was due 10/12/2026", "overdue"], ["Due today · 19/12/2026", "soon"], ["Due in 5 days · 24/12/2026", "soon"], ["No due date set", "open"],
    ]);
  });
});

describe("training expiry reminders", () => {
  const rows = [
    { id: "x", title: "First aid", status: "completed", expires_on: "2026-12-01" },
    { id: "y", title: "SMSTS", status: "completed", expires_on: "2027-01-18" },
    { id: "z", title: "Too far off", status: "completed", expires_on: "2027-01-19" },
    { id: "n", title: "No expiry", status: "completed", expires_on: null },
    { id: "c", title: "Cancelled", status: "cancelled", expires_on: "2026-12-01" },
    { id: "t", title: "Today", status: "completed", expires_on: TODAY },
  ];
  it("covers expired and the next 30 days only, with days and date", () => {
    expect(trainingNotifications(rows, TODAY).map((n) => [n.key, n.detail, n.urgency])).toEqual([
      ["training:x", "Expired 18 days ago · 01/12/2026", "overdue"], ["training:t", "Expires today · 19/12/2026", "soon"], ["training:y", "Expires in 30 days · 18/01/2027", "soon"],
    ]);
  });

  it("drops an expired record once a later completed record of the same title exists, and keeps it otherwise", () => {
    const old = { id: "o", title: "First Aid", status: "completed", expires_on: "2026-11-01" };
    expect(trainingNotifications([old, { id: "r", title: " first aid ", status: "completed", expires_on: "2029-11-01" }], TODAY)).toEqual([]);
    expect(trainingNotifications([old, { id: "r", title: "First Aid", status: "completed", expires_on: null }], TODAY).map((n) => n.key)).toEqual(["training:o"]);
    expect(trainingNotifications([old, { id: "p", title: "First Aid", status: "planned", expires_on: null }], TODAY).map((n) => n.key)).toEqual(["training:o"]);
    expect(trainingNotifications([old, { id: "c", title: "First Aid", status: "cancelled", expires_on: "2029-11-01" }], TODAY).map((n) => n.key)).toEqual(["training:o"]);
    expect(trainingNotifications([old, { id: "d", title: "Fire Marshal", status: "completed", expires_on: "2029-11-01" }], TODAY).map((n) => n.key)).toEqual(["training:o"]);
  });
});

describe("approval alerts", () => {
  it("appear only for approvers with something waiting", () => {
    expect(approvalNotifications(summary({ timesheets: 1, leave: 2 })).map((n) => n.title)).toEqual(["1 timesheet is waiting for your decision", "2 leave requests are waiting for your decision"]);
    expect(approvalNotifications(summary({ approver: false, timesheets: 3 }))).toEqual([]);
    expect(approvalNotifications(summary({}))).toEqual([]);
    expect(approvalNotifications(null)).toEqual([]);
  });
});

describe("the whole list", () => {
  const input = {
    today: TODAY,
    sheets: [{ week_start: "2026-12-14", status: "draft", return_reason: null }, { week_start: "2026-12-07", status: "returned", return_reason: " Add narrative " }, { week_start: "2026-12-07", status: "returned", return_reason: "dup" }],
    actions: [{ id: "b", description: "Send CV", owner: "employee", due_on: "2026-12-10", done: false }, { id: "c", description: "Later", owner: "employee", due_on: "2027-02-01", done: false }],
    training: [{ id: "x", title: "First aid", status: "completed", expires_on: "2026-12-01" }, { id: "y", title: "SMSTS", status: "completed", expires_on: "2027-01-10" }],
    summary: summary({ timesheets: 2, leave: 1 }),
  };
  const list = buildNotifications(input);
  it("orders timesheets, approvals, actions then training and never repeats a record", () => {
    expect(list.map((n) => n.key)).toEqual(["timesheet:2026-12-07", "timesheet:2026-12-14", "approve_time", "approve_leave", "action:b", "action:c", "training:x", "training:y"]);
    expect(list[0]?.detail).toBe("Week of 07/12/2026 · Add narrative");
  });
  it("counts each approval once rather than one per alert", () => {
    expect(notificationCount(list, input.summary)).toBe(6 + 3);
    expect(notificationCount(list, null)).toBe(6);
  });
  it("clears as soon as the records behind it are resolved", () => {
    const after = buildNotifications({ today: TODAY, sheets: [], actions: input.actions.map((a) => ({ ...a, done: true })), training: [], summary: summary({}) });
    expect(after).toEqual([]);
    expect(notificationCount(after, summary({}))).toBe(0);
  });
  it("gives My Day one line per reminder kind with the most pressing item", () => {
    expect(reminderRows(list)).toEqual([
      { kind: "action", count: 2, section: "check-ins", urgency: "overdue", text: "2 open check-in actions · 1 overdue", detail: "Next: Send CV · Overdue by 9 days · was due 10/12/2026" },
      { kind: "training", count: 2, section: "training", urgency: "overdue", text: "1 training record has expired · 1 more expires within 30 days", detail: "First: First aid · Expired 18 days ago · 01/12/2026" },
    ]);
    expect(reminderRows([])).toEqual([]);
  });
});

describe("own line manager", () => {
  it("keeps the name and grants only", () => {
    expect(parseMyManager({ name: " Bea Marsh ", approve_leave: true, approve_timesheets: false, active: true, email: "x@y" })).toEqual({ name: "Bea Marsh", approveLeave: true, approveTimesheets: false, active: true });
    expect(parseMyManager(null)).toBeNull();
    expect(parseMyManager({ name: "" })).toBeNull();
  });
  it("says who decides, mentioning timesheets only while Time is on", () => {
    const m = { name: "Bea Marsh", approveLeave: true, approveTimesheets: true, active: true };
    expect(managerSentence(m, true)).toBe("Your line manager is Bea Marsh. They can decide your leave and timesheets; an Owner/Admin can too.");
    expect(managerSentence(m, false)).toBe("Your line manager is Bea Marsh. They can decide your leave; an Owner/Admin can too.");
    expect(managerSentence({ ...m, approveLeave: false, approveTimesheets: false }, true)).toMatch(/An Owner\/Admin decides/);
    expect(managerSentence({ ...m, active: false }, true)).toMatch(/currently inactive/);
    expect(managerSentence(null, true)).toMatch(/No line manager/);
  });
});

describe("flags raised to a line manager", () => {
  it("adds one alert and counts each open flag once", async () => {
    const { buildNotifications, notificationCount } = await import("./notifications");
    const list = buildNotifications({ today: "2026-12-21", flagsOpen: 2 });
    expect(list.map((n) => n.kind)).toEqual(["flag"]);
    expect(list[0]!.title).toBe("2 issues flagged to you by your team");
    expect(notificationCount(list, null, 2)).toBe(2);
    expect(buildNotifications({ today: "2026-12-21", flagsOpen: 0 })).toEqual([]);
    expect(notificationCount([], null)).toBe(0);
  });
});

describe("an undated certificate is never a renewal", () => {
  const rows = (other: string | null) => [
    { id: "1", title: "Site card", status: "completed", expires_on: "2026-12-18" },
    { id: "2", title: "Site card", status: "completed", expires_on: other },
  ];
  it("keeps the expired reminder when the same-title record has no expiry date", () => {
    const list = trainingNotifications(rows(null), TODAY);
    expect(list.map((n) => n.key)).toEqual(["training:1"]);
    expect(list[0]!.urgency).toBe("overdue");
    expect(reminderRows(list)[0]!.text).toMatch(/1 training record has expired/);
  });
  it("keeps a due-soon reminder beside an undated record", () => {
    expect(trainingNotifications([{ id: "1", title: "Site card", status: "completed", expires_on: "2026-12-30" }, { id: "2", title: "Site card", status: "completed", expires_on: null }], TODAY).map((n) => n.urgency)).toEqual(["soon"]);
  });
  it("drops it only for a later known expiry", () => {
    expect(trainingNotifications(rows("2029-01-01"), TODAY)).toEqual([]);
  });
});
