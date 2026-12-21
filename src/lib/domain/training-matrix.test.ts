import { describe, expect, it } from "vitest";
import { buildMatrix, cellAt, cellFor, countStates, daysText, parseMatrix, priorityList, searchMatrix, withStatus, type MatrixRecord } from "./training-matrix";
import { trainingExpiry } from "./training-expiry";

const today = "2026-12-21";
let n = 0;
const rec = (o: Partial<MatrixRecord>): MatrixRecord => ({ id: `r${++n}`, employee_id: "a", kind: "certification", title: "Site card", status: "completed", completed_on: "2025-01-01", expires_on: null, ...o });
const people = [{ id: "a", full_name: "Alex", job_title: "" }, { id: "b", full_name: "Bea", job_title: "" }];

describe("one cell", () => {
  it("tells the six states apart", () => {
    expect(cellFor([rec({ expires_on: "2026-12-20" })], today)).toMatchObject({ state: "expired", days: -1, detail: "Expired 1 day ago · 20/12/2026" });
    expect(cellFor([rec({ expires_on: "2026-12-21" })], today)).toMatchObject({ state: "due_soon", days: 0, detail: "Expires today · 21/12/2026" });
    expect(cellFor([rec({ expires_on: "2027-01-20" })], today)).toMatchObject({ state: "due_soon", days: 30 });
    expect(cellFor([rec({ expires_on: "2027-01-21" })], today)).toMatchObject({ state: "current", days: 31, detail: "Expires in 31 days · 21/01/2027" });
    expect(cellFor([rec({})], today)).toMatchObject({ state: "undated", date: null, days: null });
    expect(cellFor([rec({ status: "in_progress", completed_on: null })], today)).toMatchObject({ state: "in_progress", detail: "In progress, not completed" });
    expect(cellFor([rec({ status: "planned", completed_on: null })], today)).toMatchObject({ state: "in_progress", detail: "Planned, not started" });
    expect(cellFor([], today).state).toBe("none");
    expect(cellFor([rec({ status: "cancelled", completed_on: null })], today).state).toBe("none");
  });
  it("an undated duplicate never hides an expired or due record, and is mentioned", () => {
    const c = cellFor([rec({ expires_on: "2026-12-20" }), rec({})], today);
    expect(c.state).toBe("expired");
    expect(c.also).toContain("Another record of this title has no expiry date");
    expect(cellFor([rec({}), rec({ expires_on: "2026-12-30" })], today).state).toBe("due_soon");
  });
  it("only a later known expiry supersedes a dated one", () => {
    expect(cellFor([rec({ expires_on: "2026-12-20" }), rec({ expires_on: "2029-01-01" })], today).state).toBe("current");
    expect(cellFor([rec({ expires_on: "2026-12-20" }), rec({ expires_on: "2026-12-01" })], today)).toMatchObject({ state: "expired", date: "2026-12-20" });
  });
  it("a renewal under way is noted but does not clear the warning", () => {
    expect(cellFor([rec({ expires_on: "2026-12-20" }), rec({ status: "in_progress", completed_on: null })], today)).toMatchObject({ state: "expired", also: ["Renewal in progress"] });
    expect(cellFor([rec({ expires_on: "2026-12-30" }), rec({ status: "planned", completed_on: null })], today)).toMatchObject({ state: "due_soon", also: ["Renewal planned"] });
  });
  it("agrees with the reminders for the same records", () => {
    const rows = [rec({ expires_on: "2026-12-20" }), rec({})];
    const s = trainingExpiry(rows, today);
    expect(s.expired).toHaveLength(1);
    expect(cellFor(rows, today).state).toBe("expired");
  });
});

describe("the grid", () => {
  const records = [
    rec({ expires_on: "2026-12-01" }), rec({ title: " site CARD " }),
    rec({ title: "First aid", expires_on: "2026-12-30" }),
    rec({ employee_id: "b", title: "First aid", expires_on: "2028-01-01" }),
    rec({ employee_id: "b", title: "Excel", kind: "course", status: "planned", completed_on: null }),
    rec({ employee_id: "b", title: "IPAF", expires_on: "2026-11-01" }),
  ];
  const m = buildMatrix({ people: [...people].reverse(), records }, today);
  it("sorts people and titles and joins titles that differ only by case or spacing", () => {
    expect(m.rows.map((r) => r.person.full_name)).toEqual(["Alex", "Bea"]);
    expect(m.columns.map((c) => c.title)).toEqual(["Excel", "First aid", "IPAF", "Site card"]);
  });
  it("shows no record where nothing is recorded", () => {
    expect(cellAt(m.rows[0]!, "excel").state).toBe("none");
    expect(cellAt(m.rows[1]!, "site card").state).toBe("none");
    expect(cellAt(m.rows[0]!, "site card").state).toBe("expired");
  });
  it("counts every pair once", () => {
    expect(countStates(m)).toEqual({ expired: 2, due_soon: 1, current: 1, undated: 0, in_progress: 1, none: 3 });
  });
  it("lists expired first, longest overdue first, then due soon", () => {
    expect(priorityList(m).map((p) => `${p.name} ${p.title} ${daysText(p.days)}`)).toEqual(["Bea IPAF 50 days overdue", "Alex Site card 20 days overdue", "Alex First aid 9 days left"]);
    expect(daysText(0)).toBe("due today");
    expect(daysText(-1)).toBe("1 day overdue");
  });
  it("searches by person and by qualification", () => {
    expect(searchMatrix(m, { person: " be " }).rows.map((r) => r.person.id)).toEqual(["b"]);
    expect(searchMatrix(m, { qualification: "AID" }).columns.map((c) => c.key)).toEqual(["first aid"]);
    expect(countStates(searchMatrix(m, { person: "alex", qualification: "aid" }))).toMatchObject({ due_soon: 1, expired: 0, none: 0 });
    expect(searchMatrix(m, { person: "nobody" }).rows).toEqual([]);
  });
  it("filters by status to the people and titles that have one", () => {
    const f = withStatus(m, "expired");
    expect(f.rows.map((r) => r.person.id)).toEqual(["a", "b"]);
    expect(f.columns.map((c) => c.key)).toEqual(["ipaf", "site card"]);
    expect(withStatus(m, "undated").rows).toEqual([]);
    expect(withStatus(m, undefined)).toBe(m);
  });
});

describe("reading what the database returned", () => {
  it("keeps only listed people's well-formed records and never trusts odd shapes", () => {
    const d = parseMatrix({ scope: "reports", can_edit: false, me: "m", people: [{ id: "a", full_name: "Alex", job_title: null }, { nope: 1 }],
      records: [{ id: "1", employee_id: "a", kind: "course", title: " Excel ", status: "completed", completed_on: "2026-01-01", expires_on: "bad", notes: "x" }, { id: "2", employee_id: "zz", title: "Other", status: "completed" }, { id: "3", employee_id: "a", title: " " }] });
    expect(d.scope).toBe("reports");
    expect(d.people).toEqual([{ id: "a", full_name: "Alex", job_title: "" }]);
    expect(d.records).toEqual([{ id: "1", employee_id: "a", kind: "course", title: "Excel", status: "completed", completed_on: "2026-01-01", expires_on: null }]);
    expect(parseMatrix(null)).toMatchObject({ scope: "none", canEdit: false, people: [] });
    expect(parseMatrix({ scope: "reports", people: [] }).scope).toBe("none");
    expect(parseMatrix({ scope: "all", can_edit: true, people: [] })).toMatchObject({ scope: "all", canEdit: true });
    expect(parseMatrix({ scope: "everything", people: [{ id: "a" }] }).scope).toBe("none");
  });
});
