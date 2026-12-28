import { describe, expect, it } from "vitest";
import { isBrowsable, libraryTabs, matches, parseSections, parseTags, registerCsv, reviewFlag, revLabel, stepsFor, submitProblem, waitingOn, type DocDetail, type DocRow, type Overview } from "./library";
import { EROP_0001 } from "./library-erc";

const row = (o: Partial<DocRow> = {}): DocRow => ({ id: "d1", reference: "ERPN-0001", title: "ZZ Policy", type_id: "t1", type_code: "PN", type_name: "Policies", classification: "internal", state: "active", review_due: null, retention_review_on: null,
  tags: [], version: 1, owner: "ZZ Owner", approver: "ZZ Approver", roles: [], insider: false, controller: false, current: { id: "r1", rev_no: 1, issued_on: "2026-12-01" }, working: null, must_acknowledge: false, ...o });
const view = (o: Partial<Overview> = {}): Overview => ({ today: "2026-12-28", admin: false, me: "u1", can_create: false, settings: { prefix: "ER", creators: "managers", allow_author_approval: false, reminder_days: 30, escalation_days: 14, version: 1 }, types: [], members: [], documents: [], ...o });
const detail = (o: Partial<DocDetail> = {}): DocDetail => ({ id: "d1", reference: "ERPN-0001", title: "ZZ", type_id: "t1", classification: "internal", state: "active", state_note: "", review_due: null, retention_review_on: null, tags: [], source: {}, version: 1,
  insider: true, controller: false, admin: false, me: "author", people: { owner_id: "owner", author_id: "author", reviewer_id: "reviewer", approver_id: "approver", owner: "", author: "", reviewer: "", approver: "" },
  current: null, working: { id: "r", rev_no: 1, status: "draft", title: "ZZ", content: [], file_path: null, file_name: null, file_size: null, change_description: "", issued_on: null, version: 1, content_hash: null, author: "", reviewed_by: "", approved_by: "", approved_at: null, published_at: null },
  acknowledged: false, must_acknowledge: false, revisions: [], events: [], access: [], distribution: [], ...o });

describe("Library tabs", () => {
  it("gives an employee Browse and Approvals only, and adds tabs as they gain something to do", () => {
    expect(libraryTabs(view({ documents: [row()] }))).toEqual(["browse", "approvals"]);
    expect(libraryTabs(view({ documents: [row({ roles: ["reviewer"], insider: true })] }))).toEqual(["browse", "mine", "approvals", "register"]);
    expect(libraryTabs(view({ can_create: true }))).toEqual(["browse", "create", "mine", "approvals"]);
    expect(libraryTabs(view({ admin: true, can_create: true }))).toEqual(["browse", "create", "mine", "approvals", "register", "archive", "settings"]);
  });
  it("browses only active documents with a released revision", () => {
    expect(isBrowsable(row())).toBe(true);
    expect(isBrowsable(row({ current: null }))).toBe(false);
    expect(isBrowsable(row({ state: "withdrawn" }))).toBe(false);
  });
});

describe("Library workflow mirror", () => {
  it("offers each step only to the person it belongs to", () => {
    const at = (status: "draft" | "review" | "approval" | "approved", me: string, extra: Partial<DocDetail> = {}) => stepsFor(detail({ me, working: { ...detail().working!, status }, ...extra }), false);
    expect(at("draft", "author")).toEqual(["submit"]);
    expect(at("draft", "reviewer")).toEqual([]);
    expect(at("review", "reviewer")).toEqual(["review_ok", "return"]);
    expect(at("review", "author")).toEqual([]);
    expect(at("approval", "approver")).toEqual(["approve", "return"]);
    expect(at("approved", "owner")).toEqual(["publish", "return"]);
    expect(at("approved", "author")).toEqual([]);
    expect(at("approved", "x", { admin: true })).toEqual(["publish", "return"]);
    expect(at("draft", "author", { state: "withdrawn" })).toEqual([]);
  });
  it("never offers approval to the author unless the business has allowed it", () => {
    const d = detail({ me: "author", people: { ...detail().people, approver_id: "author" }, working: { ...detail().working!, status: "approval" } });
    expect(stepsFor(d, false)).toEqual(["return"]);
    expect(stepsFor(d, true)).toEqual(["approve", "return"]);
  });
  it("explains what stops a draft being submitted", () => {
    expect(submitProblem(detail(), "", [{ heading: "A", body: "x" }], false)).toMatch(/Describe/);
    expect(submitProblem(detail({ people: { ...detail().people, approver_id: null } }), "First issue", [{ heading: "A", body: "x" }], false)).toMatch(/reviewer and an approver/);
    expect(submitProblem(detail(), "First issue", [{ heading: "A", body: " " }], false)).toMatch(/at least one section/);
    expect(submitProblem(detail(), "First issue", [], true)).toBeNull();
  });
  it("says what is waiting on a person", () => {
    expect(waitingOn(row({ roles: ["reviewer"], working: { id: "w", rev_no: 2, status: "review" } }), false)).toBe("Review");
    expect(waitingOn(row({ roles: ["author"], working: { id: "w", rev_no: 2, status: "review" } }), false)).toBeNull();
    expect(waitingOn(row({ working: { id: "w", rev_no: 2, status: "approved" } }), true)).toBe("Publish");
    expect(waitingOn(row({ roles: ["approver"], state: "archived", working: { id: "w", rev_no: 2, status: "approval" } }), false)).toBeNull();
  });
});

describe("Library reviews, search and export", () => {
  it("reminds the owner before the date and escalates overdue reviews to Owner/Admins", () => {
    expect(reviewFlag(row({ roles: ["owner"], review_due: "2027-01-20" }), view())).toBe("due");
    expect(reviewFlag(row({ roles: ["owner"], review_due: "2027-03-01" }), view())).toBeNull();
    expect(reviewFlag(row({ review_due: "2027-01-20" }), view({ admin: true }))).toBeNull();
    expect(reviewFlag(row({ review_due: "2026-12-20" }), view({ admin: true }))).toBe("overdue");
    expect(reviewFlag(row({ review_due: "2026-12-01" }), view({ admin: true }))).toBe("escalated");
    expect(reviewFlag(row({ review_due: "2026-12-01" }), view())).toBeNull();
  });
  it("searches reference, title, owner and tagged clauses", () => {
    const d = row({ tags: [{ standard: "ISO 9001:2015", clause: "7.5" }] });
    expect([matches(d, "erpn"), matches(d, "7.5"), matches(d, "zz owner"), matches(d, "nothing"), matches(d, "", "t2"), matches(d, "", "t1", "internal")]).toEqual([true, true, true, false, false, true]);
  });
  it("exports the register with standards and clauses, and never as a runnable formula", () => {
    const csv = registerCsv([row({ title: '=HYPERLINK("x"), ZZ', tags: [{ standard: "ISO 9001:2015", clause: "7.5" }, { standard: "ISO 14001", clause: "" }], working: { id: "w", rev_no: 2, status: "review" } })]);
    const [head, line] = csv.split("\r\n");
    expect(head).toBe("Reference,Title,Type,Classification,State,Current Revision,Issue Date,Review Due,Revision In Progress,Owner,Approver,Standards And Clauses");
    expect(line).toBe(`ERPN-0001,"'=HYPERLINK(""x""), ZZ",Policies,Internal,Active,01,01/12/2026,,02 In Review,ZZ Owner,ZZ Approver,ISO 9001:2015 7.5; ISO 14001`);
  });
  it("reads tags and section templates typed one per line", () => {
    expect(parseTags("ISO 9001:2015 | 7.5\n\n ISO 14001 ")).toEqual([{ standard: "ISO 9001:2015", clause: "7.5" }, { standard: "ISO 14001", clause: "" }]);
    expect(parseSections("Purpose | Why it exists\nScope")).toEqual([{ heading: "Purpose", hint: "Why it exists" }, { heading: "Scope", hint: "" }]);
    expect([revLabel(1), revLabel(12), revLabel(null)]).toEqual(["01", "12", "—"]);
  });
  it("ships the first ERC procedure complete and without a certification claim", () => {
    expect(EROP_0001.length).toBeGreaterThanOrEqual(7);
    expect(EROP_0001.every((s) => (s.body ?? "").trim().length > 80)).toBe(true);
    expect(EROP_0001.map((s) => s.body).join(" ")).not.toMatch(/certified|accredited/i);
  });
});
