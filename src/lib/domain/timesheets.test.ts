import { describe, expect, it } from "vitest";
import { toCsv } from "./exports";
import { draftMessage } from "./timesheets";
import { can, type MembershipContext } from "./permissions";
import {
  approvalRoute, canRemoveLine, isEditable, isWeekStart, lineProblems, nextStatus, parseTimesheetHours,
  splitLine, submitProblems, weekTotals, worklogCsvRows, worklogTotals, WORKLOG_HEADERS, type TimesheetLine,
} from "./timesheets";

const WEEK = "2026-12-14"; // a Monday
const line = (over: Partial<TimesheetLine> = {}): TimesheetLine => ({
  id: "l1", work_date: WEEK, kind: "project_chargeable", project_id: "p1", internal_category: null,
  planned_hours: 7.5, actual_hours: 7.5, from_plan: true, private_note: "", client_narrative: "Programme update", activity: "", ...over,
});

describe("timesheet weeks and states", () => {
  it("weeks start on Monday", () => {
    expect(isWeekStart("2026-12-14")).toBe(true);
    expect(isWeekStart("2026-12-15")).toBe(false);
    expect(isWeekStart("14/12/2026")).toBe(false);
  });
  it("only drafts and returned sheets can be edited", () => {
    expect(isEditable("draft")).toBe(true);
    expect(isEditable("returned")).toBe(true);
    expect(isEditable("submitted")).toBe(false);
    expect(isEditable("approved")).toBe(false);
  });
  it("follows draft → submitted → approved or returned → resubmitted", () => {
    expect(nextStatus("draft", "submit")).toBe("submitted");
    expect(nextStatus("submitted", "approve")).toBe("approved");
    expect(nextStatus("submitted", "return")).toBe("returned");
    expect(nextStatus("returned", "submit")).toBe("submitted");
    expect(nextStatus("submitted", "recall")).toBe("draft");
  });
  it("locks approved sheets against every action", () => {
    for (const a of ["save", "submit", "recall", "approve", "return"] as const) expect(nextStatus("approved", a)).toBeNull();
  });
  it("refuses approval of a sheet that was never submitted", () => {
    expect(nextStatus("draft", "approve")).toBeNull();
    expect(nextStatus("submitted", "save")).toBeNull();
  });
});

describe("timesheet hours and lines", () => {
  it("parses hours and treats blank as zero", () => {
    expect(parseTimesheetHours("7.5")).toEqual({ ok: true, hours: 7.5 });
    expect(parseTimesheetHours("7,25")).toEqual({ ok: true, hours: 7.25 });
    expect(parseTimesheetHours("")).toEqual({ ok: true, hours: 0 });
    expect(parseTimesheetHours("25").ok).toBe(false);
    expect(parseTimesheetHours("-1").ok).toBe(false);
    expect(parseTimesheetHours("1.234").ok).toBe(false);
  });
  it("accepts valid project and internal lines", () => {
    expect(lineProblems([line(), line({ id: null, kind: "internal", project_id: null, internal_category: "admin", planned_hours: null, from_plan: false, actual_hours: 1 })], WEEK)).toEqual([]);
  });
  it("refuses dates outside the week, missing projects, unknown categories and over 24 hours in a day", () => {
    expect(lineProblems([line({ work_date: "2026-12-21" })], WEEK)).toHaveLength(1);
    expect(lineProblems([line({ project_id: null })], WEEK)).toEqual(["Choose a project for each project line."]);
    expect(lineProblems([line({ kind: "internal", project_id: null, internal_category: "golf" })], WEEK)).toEqual(["Choose a category for each internal line."]);
    expect(lineProblems([line({ actual_hours: 20 }), line({ id: "l2", actual_hours: 5 })], WEEK)).toEqual(["14/12/2026 has more than 24 hours."]);
  });
  it("needs hours and a narrative on chargeable time before submitting", () => {
    expect(submitProblems([line({ actual_hours: 0 })])).toEqual(["Record some hours before submitting."]);
    expect(submitProblems([line({ client_narrative: "  " })])).toEqual(["Add a client narrative to every chargeable line with hours."]);
    expect(submitProblems([line({ kind: "project_non_chargeable", client_narrative: "" })])).toEqual([]);
    expect(submitProblems([line()])).toEqual([]);
  });
  it("totals planned against actual by day and by type", () => {
    const t = weekTotals([
      line({ actual_hours: 6 }),
      line({ id: "l2", kind: "project_non_chargeable", planned_hours: null, actual_hours: 1.5, from_plan: false }),
      line({ id: "l3", work_date: "2026-12-15", kind: "internal", project_id: null, internal_category: "admin", planned_hours: null, actual_hours: 2, from_plan: false }),
    ], WEEK);
    expect(t.days[0]).toEqual({ date: "2026-12-14", planned: 7.5, actual: 7.5 });
    expect(t.days[1]).toEqual({ date: "2026-12-15", planned: 0, actual: 2 });
    expect(t).toMatchObject({ planned: 7.5, actual: 9.5, chargeable: 6, nonChargeable: 1.5, internal: 2 });
  });
  it("splits a line without duplicating planned hours or notes", () => {
    const s = splitLine(line({ private_note: "private" }));
    expect(s).toMatchObject({ id: null, work_date: WEEK, project_id: "p1", planned_hours: null, actual_hours: 0, from_plan: false, private_note: "", client_narrative: "" });
  });
  it("keeps planned lines and lets hand-added lines be removed", () => {
    expect(canRemoveLine(line())).toBe(false);
    expect(canRemoveLine(splitLine(line()))).toBe(true);
  });
});

describe("timesheet approval", () => {
  it("lets an Owner/Admin approve someone else's time", () => {
    expect(approvalRoute(false, 0)).toBe("approve");
    expect(approvalRoute(false, 3)).toBe("approve");
  });
  it("allows explicit self-approval only for a solo founder", () => {
    expect(approvalRoute(true, 0)).toBe("self_approve");
    expect(approvalRoute(true, 1)).toBe("needs_other_admin");
  });
  const ctx = (role: MembershipContext["role"], modules: MembershipContext["enabledModules"]): MembershipContext =>
    ({ role, status: "active", commercialAccess: false, tenantActive: true, enabledModules: modules });
  const on = new Set(["clients_projects", "timesheets"] as const);
  it("gives everyone their own time, approval to Owner/Admin and the worklog to managers", () => {
    expect(can(ctx("employee", on), "time.own")).toBe(true);
    expect(can(ctx("employee", on), "time.approve")).toBe(false);
    expect(can(ctx("employee", on), "time.worklog")).toBe(false);
    expect(can(ctx("resource_manager", on), "time.approve")).toBe(false);
    expect(can(ctx("resource_manager", on), "time.worklog")).toBe(true);
    expect(can(ctx("owner_admin", on), "time.approve")).toBe(true);
  });
  it("removes Time when its module is switched off", () => {
    expect(can(ctx("owner_admin", new Set(["clients_projects"] as const)), "time.own")).toBe(false);
  });
});

describe("client worklog", () => {
  const rows = [
    { work_date: "2026-12-14", project_reference: "ERC-0001", project_name: "Tower", client_name: "Client Ltd", person: "Dan", chargeable: true, hours: 6, client_narrative: "=SUM(A1) review" },
    { work_date: "2026-12-15", project_reference: "ERC-0001", project_name: "Tower", client_name: null, person: "Dan", chargeable: false, hours: 1.5, client_narrative: "Travel" },
  ];
  it("has no private note or rate column", () => {
    expect(WORKLOG_HEADERS.join(" ").toLowerCase()).not.toMatch(/private|rate|fee|cost/);
    expect(worklogCsvRows(rows)[0]).toHaveLength(WORKLOG_HEADERS.length);
  });
  it("writes UK dates and neutralises spreadsheet formulas", () => {
    const csv = toCsv(WORKLOG_HEADERS, worklogCsvRows(rows));
    expect(csv).toContain("14/12/2026,ERC-0001,Tower,Client Ltd,Dan,Yes,6,'=SUM(A1) review");
  });
  it("totals hours by project", () => {
    expect(worklogTotals(rows)).toEqual([{ project_reference: "ERC-0001", project_name: "Tower", hours: 7.5, chargeable: 6 }]);
  });
});

describe("draft from planned work message", () => {
  it("reports what was brought in and what was left out", () => {
    expect(draftMessage({ planned_lines: 3, skipped_unavailable: 0 })).toBe("Draft created with 3 planned lines from your planned work.");
    expect(draftMessage({ planned_lines: 1, skipped_unavailable: 2 })).toContain("2 left out because you're on leave or the business is closed");
  });
  it("never claims planned work was brought in when there was none", () => {
    expect(draftMessage({ planned_lines: 0, skipped_unavailable: 0 })).toBe("Timesheet started. No work was planned for you this week, so there was nothing to bring in.");
    expect(draftMessage({ planned_lines: 0, skipped_unavailable: 2 })).toContain("falls on leave or closure days");
    expect(draftMessage(null)).toBe("Timesheet started.");
  });
});

import { copyLastWeek as copyWeek, nextOutstandingWeek as nextWeek, rowKey as gridRow } from "./timesheets";
describe("My Week helpers", () => {
  const base = { id: "x", planned_hours: null, from_plan: false, private_note: "secret", client_narrative: "Did the thing", activity: "" } as const;
  const proj = (date: string, project: string, hours: number, extra: Partial<TimesheetLine> = {}): TimesheetLine => ({ ...base, work_date: date, kind: "project_chargeable", project_id: project, internal_category: null, actual_hours: hours, ...extra });
  it("copies last week's work seven days on without notes", () => {
    const out = copyWeek([], [proj("2026-11-30", "p1", 4, { activity: "Review" }), proj("2026-12-01", "p1", 0)]);
    expect(out).toEqual([{ ...base, id: null, work_date: "2026-12-07", kind: "project_chargeable", project_id: "p1", internal_category: null, actual_hours: 4, activity: "Review", private_note: "", client_narrative: "" }]);
  });
  it("never doubles a planned row already on the day", () => {
    const current = [proj("2026-12-07", "p1", 6, { from_plan: true, planned_hours: 6 })];
    expect(copyWeek(current, [proj("2026-11-30", "p1", 4), proj("2026-11-30", "p2", 2)]).map((l) => l.project_id)).toEqual(["p2"]);
  });
  it("finds the earliest week that still needs the person", () => {
    expect(nextWeek([{ week_start: "2026-11-30", status: "approved" }, { week_start: "2026-12-07", status: "returned" }], "2026-12-14")).toBe("2026-12-07");
    expect(nextWeek([{ week_start: "2026-11-30", status: "approved" }, { week_start: "2026-12-14", status: "submitted" }], "2026-12-14")).toBe("2026-12-07");
    expect(nextWeek([{ week_start: "2026-12-14", status: "submitted" }], "2026-12-14")).toBeNull();
    expect(nextWeek([], "2026-12-14")).toBe("2026-12-14");
  });
  it("groups grid rows by work and activity", () => {
    expect(gridRow(proj("2026-12-07", "p1", 1, { activity: " Review " }))).toBe(gridRow(proj("2026-12-08", "p1", 2, { activity: "review" })));
    expect(gridRow(proj("2026-12-07", "p1", 1))).not.toBe(gridRow(proj("2026-12-07", "p1", 1, { kind: "project_non_chargeable" })));
  });
});
