import { describe, expect, it } from "vitest";
import type { Opportunity, Stage } from "./opportunities";
import { buildRegister, filterRegister, registerCounts, type RegisterProject } from "./project-register";

const TODAY = "2026-12-21";
const opp = (id: string, stage: Stage, over: Partial<Opportunity> = {}): Opportunity => ({
  id, client_id: "c1", contact_id: null, owner_employee_id: "e1", title: `Enquiry ${id}`, scope: "", stage, submission_deadline: null, decision_date: null, delivery_start: null, delivery_end: null,
  fee: null, estimated_hours: null, win_probability: null, next_action: "", next_action_date: null, close_reason: "", closed_on: null, project_id: null, final_fee: null, final_budget_hours: null,
  version: 1, created_at: "2026-12-01T09:00:00Z", reference: null, ...over,
});
const project = (id: string, status: RegisterProject["status"], over: Partial<RegisterProject> = {}): RegisterProject =>
  ({ id, reference: `ERC-26-${id}`, name: `Project ${id}`, client_id: "c1", client_name: "ZZ Client", project_manager_id: "e2", status, aliases: [], ...over });
const names = (id: string) => (id === "c1" ? "ZZ Client" : null);

describe("Project Register", () => {
  it("shows an enquiry and the project it became as one row, joined by the real link only", () => {
    const rows = buildRegister([project("p1", "active"), project("p2", "active", { name: "Enquiry o2" })], [opp("o1", "won", { project_id: "p1", reference: "ERC-26-p1" }), opp("o2", "pricing")], TODAY, names);
    expect(rows).toHaveLength(3);
    const linked = rows.find((r) => r.projectId === "p1")!;
    expect(linked).toMatchObject({ key: "p1", opportunityId: "o1", reference: "ERC-26-p1", stage: "Active", group: "live", origin: "From enquiry: won", ownerId: "e2" });
    // Same name, no link: two separate records.
    expect(rows.find((r) => r.projectId === "p2")?.opportunityId).toBeNull();
    expect(rows.find((r) => r.opportunityId === "o2")?.projectId).toBeNull();
  });
  it("keeps independent legacy projects and lost, no-bid and archived work on the register", () => {
    const rows = buildRegister([project("p1", "archived"), project("p2", "completed"), project("p3", "draft")], [opp("o1", "lost", { close_reason: "Price", closed_on: "2026-11-30" }), opp("o2", "no_bid")], TODAY, names);
    expect(registerCounts(rows)).toEqual({ enquiry: 0, won: 0, live: 1, closed: 2, unsuccessful: 2 });
    expect(rows.find((r) => r.opportunityId === "o1")).toMatchObject({ stage: "Lost", nextStep: "Closed: Price", nextDate: "2026-11-30", overdue: false });
    expect(rows.find((r) => r.opportunityId === "o2")).toMatchObject({ stage: "No bid", nextStep: "Closed: no reason recorded" });
    expect(rows.find((r) => r.projectId === "p1")?.origin).toBeNull();
  });
  it("uses only the existing stages and statuses", () => {
    const rows = buildRegister([project("p1", "on_hold")], [opp("o1", "enquiry"), opp("o2", "negotiation"), opp("o3", "won")], TODAY, names);
    expect(rows.map((r) => r.stage).sort()).toEqual(["Enquiry", "Negotiation", "On Hold", "Won"]);
    expect(rows.find((r) => r.opportunityId === "o3")).toMatchObject({ group: "won", nextStep: "Won, but no project is linked: check the appointment" });
  });
  it("states the owner and the next step, and flags an overdue one", () => {
    const rows = buildRegister([], [
      opp("o1", "qualified", { next_action: "Call the client", next_action_date: "2026-12-18" }),
      opp("o2", "pricing", { submission_deadline: "2026-12-23", owner_employee_id: null }),
      opp("o3", "submitted", { submission_deadline: "2026-12-01" }),
    ], TODAY, names);
    expect(rows.map((r) => r.opportunityId)).toEqual(["o1", "o2", "o3"]);
    expect(rows[0]).toMatchObject({ nextStep: "Call the client", nextDate: "2026-12-18", overdue: true, ownerId: "e1" });
    expect(rows[1]).toMatchObject({ nextStep: "Submit the tender", nextDate: "2026-12-23", overdue: false, ownerId: null });
    // A tender already submitted has no deadline left to chase.
    expect(rows[2]).toMatchObject({ nextStep: "No next step set", nextDate: null, overdue: false });
  });
  it("never shows enquiries to someone without pipeline access", () => {
    const rows = buildRegister([project("p1", "active")], null, TODAY, names);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ opportunityId: null, origin: null });
  });
  it("keeps an enquiry's own row when its project is not one the viewer can see", () => {
    const rows = buildRegister([], [opp("o1", "won", { project_id: "hidden" })], TODAY, names);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ projectId: null, opportunityId: "o1", group: "won" });
  });
  it("filters by stage group, client and text, former references included", () => {
    const rows = buildRegister([project("p1", "active", { aliases: ["OLD-77"] }), project("p2", "archived", { client_id: "c2", client_name: "ZZ Other" })], [opp("o1", "enquiry"), opp("o2", "lost")], TODAY, names);
    expect(filterRegister(rows, {})).toHaveLength(4);
    expect(filterRegister(rows, { show: "all" })).toHaveLength(4);
    expect(filterRegister(rows, { show: "unsuccessful" }).map((r) => r.key)).toEqual(["o2"]);
    expect(filterRegister(rows, { show: "closed" }).map((r) => r.key)).toEqual(["p2"]);
    expect(filterRegister(rows, { client: "c2" }).map((r) => r.key)).toEqual(["p2"]);
    expect(filterRegister(rows, { q: "old-77" }).map((r) => r.key)).toEqual(["p1"]);
    expect(filterRegister(rows, { q: "zz other" }).map((r) => r.key)).toEqual(["p2"]);
  });
});
