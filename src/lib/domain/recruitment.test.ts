import { describe, expect, it } from "vitest";
import { canHandOver, checkApplication, checkCv, checkVacancy, dueState, eventLine, filterApplications, forwardStage, parseRecruitment, recruitmentCounts, retentionDue, salaryLabel, stageMoves, vacancyCounts, type Recruitment } from "./recruitment";

const app = (id: string, over: Record<string, unknown> = {}) => ({ id, vacancy_id: "v1", candidate_id: "c1", source: "Referral", applied_on: "2026-12-10", stage: "applied", outcome_reason: "", notes: "", interview_on: null,
  interview_feedback: "", next_action: "", next_action_due: null, owner_employee_id: null, cv_path: null, cv_name: null, retention_review_on: null, archived_at: null, hired_employee_id: null, handed_over_at: null, version: 1, ...over });
const data = (): Recruitment => parseRecruitment({
  vacancies: [{ id: "v1", reference: "VAC-0001", title: "Senior Planning Consultant", status: "open", version: 1 }, { id: "v2", reference: "VAC-0002", title: "Planner", status: "filled", archived_at: "2026-12-01T00:00:00Z", version: 3 }, { id: "bad", status: "invented" }],
  candidates: [{ id: "c1", full_name: "Cara Candidate", email: "cara@example.test", phone: "", version: 1 }, { id: "c2", full_name: "Dev Other", email: null, phone: "", version: 1 }],
  applications: [app("a1", { next_action: "Phone screen", next_action_due: "2026-12-20" }), app("a2", { candidate_id: "c2", stage: "interview", next_action_due: "2026-12-28" }), app("a3", { candidate_id: "c2", vacancy_id: "v2", stage: "unsuccessful", retention_review_on: "2026-12-28", outcome_reason: "Less experience" }),
    app("a4", { stage: "hired", hired_employee_id: "e9", archived_at: "2026-12-02T00:00:00Z" }), app("a5", { stage: "promoted" })],
  events: [{ id: "e1", vacancy_id: "v1", application_id: "a1", kind: "stage", from: "applied", to: "shortlisted", note: "", at: "2026-12-11T09:00:00Z", by: "Owner" }],
  people: [{ id: "p1", full_name: "Owner" }],
});
const TODAY = "2026-12-28";

describe("recruitment rules", () => {
  it("drops rows with an unknown stage or status instead of guessing", () => {
    const d = data();
    expect(d.vacancies.map((v) => v.id)).toEqual(["v1", "v2"]);
    expect(d.applications.map((a) => a.id)).toEqual(["a1", "a2", "a3", "a4"]);
    expect(parseRecruitment(null).vacancies).toEqual([]);
  });
  it("moves forward one stage at a time and never offers Hired as a plain move", () => {
    expect(["applied", "shortlisted", "interview", "offer", "accepted"].map((s) => forwardStage(s as never))).toEqual(["shortlisted", "interview", "offer", "accepted", null]);
    for (const s of ["applied", "offer", "accepted", "unsuccessful", "withdrawn"] as const) expect(stageMoves(s).map((m) => m.to)).not.toContain("hired");
    expect(stageMoves("hired")).toEqual([]);
  });
  it("needs a reason for an outcome and for reopening one", () => {
    expect(stageMoves("interview").filter((m) => m.needsReason).map((m) => m.to)).toEqual(["unsuccessful", "withdrawn"]);
    expect(stageMoves("unsuccessful").every((m) => m.needsReason)).toBe(true);
  });
  it("hands over only an accepted, unarchived application that has not been handed over", () => {
    expect(canHandOver({ stage: "accepted", archived_at: null, hired_employee_id: null })).toBe(true);
    expect(canHandOver({ stage: "offer", archived_at: null, hired_employee_id: null })).toBe(false);
    expect(canHandOver({ stage: "accepted", archived_at: "x", hired_employee_id: null })).toBe(false);
    expect(canHandOver({ stage: "hired", archived_at: null, hired_employee_id: "e" })).toBe(false);
  });
  it("marks only live applications with a dated action as due", () => {
    const [a1, a2, a3] = data().applications;
    expect([dueState(a1!, TODAY), dueState(a2!, TODAY), dueState(a3!, TODAY)]).toEqual(["overdue", "today", "none"]);
    expect(dueState({ stage: "applied", archived_at: null, next_action_due: "2026-12-29" }, TODAY)).toBe("upcoming");
    expect(retentionDue(a3!, TODAY)).toBe(true);
    expect(retentionDue({ stage: "applied", retention_review_on: "2026-01-01" }, TODAY)).toBe(false);
  });
  it("counts tabs from real rows", () => {
    expect(recruitmentCounts(data(), TODAY)).toEqual({ openVacancies: 1, vacancies: 1, applications: 2, due: 3, overdue: 1, archive: 2 });
    expect(vacancyCounts(data(), "v1")).toEqual({ total: 3, active: 2, hired: 1 });
  });
  it("filters by vacancy, stage, archive and search text", () => {
    const d = data();
    expect(filterApplications(d, {}).map((a) => a.id)).toEqual(["a1", "a2", "a3"]);
    expect(filterApplications(d, { stage: "active" }).map((a) => a.id)).toEqual(["a1", "a2"]);
    expect(filterApplications(d, { vacancy: "v2" }).map((a) => a.id)).toEqual(["a3"]);
    expect(filterApplications(d, { q: "cara" }).map((a) => a.id)).toEqual(["a1"]);
    expect(filterApplications(d, { archived: true }).map((a) => a.id)).toEqual(["a4"]);
  });
  it("checks forms the way the database does", () => {
    const v = { title: "Planner", opens_on: "", closes_on: "", salary_min: "", salary_max: "" };
    expect(checkVacancy(v)).toBeNull();
    expect(checkVacancy({ ...v, title: " " })).toMatch(/role/);
    expect(checkVacancy({ ...v, opens_on: "2027-02-01", closes_on: "2027-01-01" })).toMatch(/closing date/);
    expect(checkVacancy({ ...v, salary_min: "50000", salary_max: "40000" })).toMatch(/salary/);
    expect(checkVacancy({ ...v, salary_min: "45k" })).toMatch(/whole pounds/);
    expect(checkApplication({ full_name: "Cara", email: "", applied_on: TODAY }, TODAY)).toBeNull();
    expect(checkApplication({ full_name: "Cara", email: "nope", applied_on: TODAY }, TODAY)).toMatch(/email/);
    expect(checkApplication({ full_name: "Cara", email: "", applied_on: "2026-12-29" }, TODAY)).toMatch(/future/);
  });
  it("accepts only PDF or Word CVs of up to 10 MB", () => {
    expect(checkCv("Cara CV.PDF", 1000)).toEqual({ ext: "pdf" });
    expect(checkCv("cv.docx", 1000)).toEqual({ ext: "docx" });
    expect(checkCv("cv.exe", 1000)).toHaveProperty("error");
    expect(checkCv("cv.pdf", 10 * 1024 * 1024 + 1)).toHaveProperty("error");
  });
  it("shows salary in pounds without inventing a figure", () => {
    expect([salaryLabel(null, null), salaryLabel(45000, 60000), salaryLabel(45000, null), salaryLabel(null, 60000)]).toEqual(["Not stated", "£45,000 to £60,000", "From £45,000", "Up to £60,000"]);
  });
  it("describes history in plain words", () => {
    expect(eventLine(data().events[0]!)).toBe("Stage changed: Applied to Shortlisted");
    expect(eventLine({ id: "x", vacancy_id: "v", application_id: "a", kind: "stage", from: "offer", to: "withdrawn", note: "Took another role", at: "", by: "" })).toBe("Stage changed: Offer to Withdrawn (Took another role)");
  });
});
