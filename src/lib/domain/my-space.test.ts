import { describe, expect, it } from "vitest";
import type { WorkingPattern } from "./capacity";
import { documentPath, isSpaceSection, leaveActions, leaveBalance, leaveDays, leaveRequestCheck, pdfProblem, quarterOf, reviewRights, spaceSections } from "./my-space";

const fullTime: WorkingPattern = { effectiveFrom: "2026-01-01", hours: [8, 8, 8, 8, 8, 0, 0] };
const partTime: WorkingPattern = { effectiveFrom: "2026-12-21", hours: [8, 4, 0, 0, 0, 0, 0] };
const period = { id: "p", starts_on: "2026-01-01", ends_on: "2026-12-31", entitlement_hours: 40 };
const req = (starts_on: string, ends_on: string, hours: number, status: string) => ({ id: starts_on + status, period_id: "p", starts_on, ends_on, hours, status });
const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]);

describe("My space sections", () => {
  it("offers all eight sections, issued documents, the CV and a summary to the person themselves", () => {
    expect(spaceSections(true).map((s) => s.label)).toEqual(["Summary", "My Diary", "To Do List", "Check-ins", "Quarterly Reviews", "Training & Development", "Development Plan", "Professional Profile", "Leave", "Personal Profile", "Payslips", "Employment Contracts", "Documents & Policies", "CV"]);
  });
  it("never offers someone else's diary", () => {
    expect(spaceSections(false).some((s) => s.value === "diary")).toBe(false);
    expect(isSpaceSection("diary", false)).toBe(false);
    expect(isSpaceSection("leave", false)).toBe(true);
  });
  it("puts dates in the right quarter", () => {
    expect([quarterOf("2026-01-01"), quarterOf("2026-03-31"), quarterOf("2026-04-01"), quarterOf("2026-12-19")].map((q) => q.quarter)).toEqual([1, 1, 2, 4]);
    expect(quarterOf("2026-12-19").year).toBe(2026);
  });
});

describe("Annual leave in hours", () => {
  it("counts hours from the working pattern in force each day, skipping non-working days", () => {
    expect(leaveDays([fullTime], "2026-12-11", "2026-12-15")).toMatchObject({ total: 24, missing: [] });
    expect(leaveDays([fullTime, partTime], "2026-12-18", "2026-12-23").days).toEqual([{ date: "2026-12-18", hours: 8 }, { date: "2026-12-21", hours: 8 }, { date: "2026-12-22", hours: 4 }]);
  });
  it("treats dates before any working pattern as unknown, not zero and not a default", () => {
    expect(leaveDays([partTime], "2026-12-18", "2026-12-21")).toMatchObject({ total: 8, missing: ["2026-12-18", "2026-12-19", "2026-12-20"] });
    expect(leaveDays([], "2026-12-14", "2026-12-14").missing).toEqual(["2026-12-14"]);
  });
  it("remaining = entitlement − booked − pending; declined, withdrawn and cancelled use nothing", () => {
    const b = leaveBalance(period, [req("2026-12-14", "2026-12-15", 16, "approved"), req("2026-12-16", "2026-12-16", 8, "pending"), req("2026-11-02", "2026-11-03", 16, "declined"), req("2026-10-01", "2026-10-01", 8, "withdrawn"), req("2026-09-01", "2026-09-01", 8, "cancelled")]);
    expect(b).toEqual({ entitlement: 40, booked: 16, pending: 8, remaining: 16 });
  });
  it("refuses invalid, outside-period, unknown-hours, non-working, overlapping and overbooked requests", () => {
    const base = { periods: [period], requests: [req("2026-12-14", "2026-12-15", 16, "approved")], patterns: [fullTime] };
    const problem = (from: string, to: string, extra = {}) => leaveRequestCheck({ ...base, ...extra, from, to }).problem;
    expect(problem("2026-12-17", "2026-12-16")).toBe("bad_dates");
    expect(problem("", "2026-12-16")).toBe("bad_dates");
    expect(problem("2026-12-30", "2027-01-04")).toBe("outside_period");
    expect(problem("2026-12-16", "2026-12-16", { periods: [] })).toBe("outside_period");
    expect(problem("2026-12-16", "2026-12-16", { patterns: [] })).toBe("no_pattern");
    expect(problem("2026-12-19", "2026-12-20")).toBe("no_hours");
    expect(problem("2026-12-15", "2026-12-16")).toBe("overlap");
    expect(problem("2026-12-21", "2026-12-24")).toBe("overbooked");
    expect(leaveRequestCheck({ ...base, from: "2026-12-21", to: "2026-12-23" })).toMatchObject({ problem: null, hours: 24, remainingAfter: 0 });
  });
  it("lets nobody decide their own leave", () => {
    expect(leaveActions("pending", { isSelf: true, isAdmin: true })).toEqual({ withdraw: true, decide: false, cancel: false });
    expect(leaveActions("pending", { isSelf: false, isAdmin: true })).toEqual({ withdraw: false, decide: true, cancel: false });
    expect(leaveActions("approved", { isSelf: false, isAdmin: true })).toEqual({ withdraw: false, decide: false, cancel: true });
    expect(leaveActions("approved", { isSelf: true, isAdmin: false })).toEqual({ withdraw: false, decide: false, cancel: false });
  });
});

describe("Reviews and documents", () => {
  it("keeps each part of a review with its author", () => {
    expect(reviewRights("open", { isSelf: true, isAdmin: true })).toEqual({ reflection: true, feedback: false });
    expect(reviewRights("open", { isSelf: false, isAdmin: true })).toEqual({ reflection: false, feedback: true });
    expect(reviewRights("completed", { isSelf: true, isAdmin: false })).toEqual({ reflection: false, feedback: false });
  });
  it("accepts only real PDFs of 10 MB or less", () => {
    expect(pdfProblem({ name: "nov.pdf", type: "application/pdf", size: 2048 }, pdf)).toBeNull();
    expect(pdfProblem({ name: "nov.pdf", type: "application/pdf", size: 10 * 1024 * 1024 + 1 }, pdf)).toMatch(/10 MB/);
    expect(pdfProblem({ name: "nov.docx", type: "application/pdf", size: 10 }, pdf)).toMatch(/PDF/);
    expect(pdfProblem({ name: "nov.pdf", type: "image/png", size: 10 }, pdf)).toMatch(/PDF/);
    expect(pdfProblem({ name: "nov.pdf", type: "application/pdf", size: 10 }, new Uint8Array([0x4d, 0x5a, 0, 0, 0]))).toMatch(/real PDF/);
    expect(pdfProblem({ name: "nov.pdf", type: "application/pdf", size: 0 }, pdf)).toMatch(/empty/);
  });
  it("builds the storage path the database checks", () => {
    expect(documentPath("t", "e", "payslip", "d")).toBe("t/e/payslip/d.pdf");
  });
});

describe("Leave and closure days", () => {
  const closed = new Map([["2026-12-25", "Christmas Day"], ["2026-12-26", "Christmas shutdown"], ["2026-12-28", "Boxing Day (substitute)"]]);
  it("leaves closure days out of the hours and names them, without double counting weekends", () => {
    const d = leaveDays([fullTime], "2026-12-24", "2026-12-29", closed);
    expect(d.days).toEqual([{ date: "2026-12-24", hours: 8 }, { date: "2026-12-29", hours: 8 }]);
    expect(d.total).toBe(16);
    expect(d.closed).toEqual([{ date: "2026-12-25", name: "Christmas Day" }, { date: "2026-12-28", name: "Boxing Day (substitute)" }]);
  });
  it("refuses a request made only of closure days", () => {
    expect(leaveRequestCheck({ from: "2026-12-25", to: "2026-12-28", periods: [period], requests: [], patterns: [fullTime], closed }).problem).toBe("no_hours");
  });
});
