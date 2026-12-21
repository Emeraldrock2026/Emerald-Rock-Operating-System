import { describe, expect, it } from "vitest";
import { ackState, issueProblems, myDocumentActions, parseMyDocuments, parseRegister, registerDocuments, registerReminders, registerTotals, reviewState, stampGB, type IssueForm } from "./hr-documents";

const today = "2026-12-21";
const ver = (id: string, doc: string, no: number, latest: boolean, extra: Record<string, unknown> = {}) => ({ version_id: id, document_id: doc, kind: "policy", title: doc === "d1" ? "Health and safety" : "Expenses", employee_id: null, version_no: no, version_label: `v${no}`, file_name: "f.pdf", size_bytes: 2048, acknowledge_by: null, review_on: null, issued_at: "2026-12-01T09:00:00Z", issued_by_name: "Owner", latest, bucket: "hr-documents", path: `t/${doc}/${id}.pdf`, ...extra });
const asg = (id: string, v: string, name: string, ack: string | null = null) => ({ id, version_id: v, employee_id: `e-${name}`, full_name: name, active: true, linked: true, assigned_at: "2026-12-01T09:00:00Z", acknowledged_at: ack });

describe("acknowledgement state", () => {
  it("is pending until the person acknowledges, and never assumed", () => {
    expect(ackState({ latest: true, acknowledge_by: null }, null, today)).toBe("pending");
    expect(ackState({ latest: true, acknowledge_by: today }, null, today)).toBe("pending");
    expect(ackState({ latest: true, acknowledge_by: "2026-12-20" }, null, today)).toBe("overdue");
    expect(ackState({ latest: true, acknowledge_by: "2026-12-20" }, "2026-12-21T10:00:00Z", today)).toBe("acknowledged");
  });
  it("an older version is superseded rather than outstanding, and a given acknowledgement is kept", () => {
    expect(ackState({ latest: false, acknowledge_by: "2026-01-01" }, null, today)).toBe("superseded");
    expect(ackState({ latest: false, acknowledge_by: null }, "2026-06-01T10:00:00Z", today)).toBe("acknowledged");
  });
});

describe("expiry and review dates", () => {
  it("keeps expired, due within 30 days, later and none apart", () => {
    expect(reviewState(null, today)).toBe("none");
    expect(reviewState("2026-12-20", today)).toBe("expired");
    expect(reviewState(today, today)).toBe("due");
    expect(reviewState("2027-01-20", today)).toBe("due");
    expect(reviewState("2027-01-21", today)).toBe("ok");
  });
});

describe("the register", () => {
  const reg = parseRegister({
    versions: [ver("v1", "d1", 1, false), ver("v2", "d1", 2, true, { acknowledge_by: "2026-12-10", review_on: "2027-01-05" }), ver("v3", "d2", 1, true, { review_on: "2026-11-30" }), { version_id: "", kind: "policy" }, { version_id: "x", document_id: "d", kind: "memo" }],
    assignments: [asg("a1", "v1", "Ann", "2026-06-01T10:00:00Z"), asg("a2", "v1", "Bob"), asg("a3", "v2", "Ann"), asg("a4", "v2", "Bob", "2026-12-05T10:00:00Z"), asg("a5", "v3", "Cy"), { id: "bad" }],
  });
  const docs = registerDocuments(reg, today);
  it("ignores rows it cannot read", () => { expect(reg.versions).toHaveLength(3); expect(reg.assignments).toHaveLength(5); });
  it("groups versions under their document with the newest as current", () => {
    expect(docs.map((d) => d.title)).toEqual(["Expenses", "Health and safety"]);
    const hs = docs[1]!;
    expect(hs.current.version.version_label).toBe("v2");
    expect(hs.earlier.map((e) => e.version.version_label)).toEqual(["v1"]);
    expect(hs.current.rows.map((r) => [r.assignment.full_name, r.state])).toEqual([["Ann", "overdue"], ["Bob", "acknowledged"]]);
    expect(hs.earlier[0]!.rows.map((r) => [r.assignment.full_name, r.state])).toEqual([["Bob", "superseded"], ["Ann", "acknowledged"]]);
  });
  it("a new version needs a fresh acknowledgement: the earlier one does not carry over", () => {
    expect(docs[1]!.current.counts).toEqual({ acknowledged: 1, overdue: 1, pending: 0, superseded: 0 });
  });
  it("totals count current versions only", () => {
    expect(registerTotals(docs)).toEqual({ pending: 1, overdue: 1, acknowledged: 1, expired: 1, due: 1 });
  });
  it("reminders list expired, due within 30 days and overdue people", () => {
    const r = registerReminders(docs);
    expect(r.map((x) => x.tone)).toEqual(["overdue", "soon", "overdue"]);
    expect(r[0]!.text).toContain("Expenses (v1) passed its expiry or review date on 30/11/2026");
    expect(r[1]!.text).toContain("Health and safety (v2) reaches its expiry or review date on 05/01/2027");
    expect(r[2]!.text).toContain("1 person has not acknowledged it by 10/12/2026 (Ann)");
  });
});

describe("the person's own actions", () => {
  const items = parseMyDocuments({ items: [
    { ...ver("v1", "d1", 1, false), assignment_id: "a1", assigned_at: "", acknowledged_at: null },
    { ...ver("v2", "d1", 2, true), assignment_id: "a2", assigned_at: "", acknowledged_at: null },
    { ...ver("v3", "d2", 1, true, { acknowledge_by: "2026-12-01" }), assignment_id: "a3", assigned_at: "", acknowledged_at: null },
    { ...ver("v4", "d3", 1, true), assignment_id: "a4", assigned_at: "", acknowledged_at: "2026-12-02T10:00:00Z" },
    { ...ver("v5", "d4", 1, true, { path: null }), assignment_id: "a5", assigned_at: "", acknowledged_at: null },
    { ...ver("v6", "d5", 1, true) },
  ] });
  it("lists only current, unacknowledged versions that can be opened, overdue first", () => {
    expect(items).toHaveLength(5);
    expect(myDocumentActions(items, today).map((a) => [a.item.assignment_id, a.state])).toEqual([["a3", "overdue"], ["a2", "pending"]]);
  });
});

describe("checks before issuing", () => {
  const base: IssueForm = { kind: "policy", title: "Expenses", versionLabel: "v2", hasFile: true, storedContractId: null, acknowledgeBy: "", reviewOn: "", recipients: ["e1", "e2"], existingLabels: ["v1"] };
  it("passes a complete policy with optional dates left blank", () => { expect(issueProblems(base, today)).toEqual([]); });
  it("needs a title, a version, a file and at least one chosen person", () => {
    expect(issueProblems({ ...base, title: " ", versionLabel: "", hasFile: false, recipients: [] }, today)).toEqual(["Give the document a title.", "Give the version, for example v1.0 or 2026.", "Choose the PDF file.", "Choose at least one person."]);
  });
  it("refuses a version already issued, whatever its case or spacing", () => {
    expect(issueProblems({ ...base, versionLabel: " V1 " }, today)[0]).toContain("Version V1 has already been issued");
  });
  it("refuses dates in the past and accepts today", () => {
    expect(issueProblems({ ...base, acknowledgeBy: "2026-12-20", reviewOn: "nope" }, today)).toEqual(["The acknowledge-by date must be today or later.", "The expiry or review date isn't a valid date."]);
    expect(issueProblems({ ...base, acknowledgeBy: today, reviewOn: today }, today)).toEqual([]);
  });
  it("a contract goes to exactly one person and uses their stored contract, never a bulk issue", () => {
    const c: IssueForm = { ...base, kind: "contract", hasFile: false, existingLabels: [] };
    expect(issueProblems(c, today)[0]).toContain("never issued in bulk");
    expect(issueProblems({ ...c, recipients: ["e1"] }, today)[0]).toContain("Choose the contract already stored");
    expect(issueProblems({ ...c, recipients: ["e1"], storedContractId: "f1" }, today)).toEqual([]);
  });
});

describe("timestamps", () => {
  it("are shown in UK form in London time", () => {
    expect(stampGB("2026-12-21T10:05:00Z")).toBe("21/12/2026 10:05");
    expect(stampGB("2026-07-01T23:30:00Z")).toBe("02/07/2026 00:30");
    expect(stampGB(null)).toBe(""); expect(stampGB("nope")).toBe("");
  });
});
