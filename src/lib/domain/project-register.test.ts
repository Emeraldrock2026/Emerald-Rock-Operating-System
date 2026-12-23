import { describe, expect, it } from "vitest";
import type { Opportunity, Stage } from "./opportunities";
import { buildRegister, filterRegister, projectNext, registerCounts, winRate, type RegisterProject } from "./project-register";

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
    expect(rows[2]).toMatchObject({ nextStep: "Add next step", nextDate: null, overdue: false, needsNext: true });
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
  it("filters by the exact stage, lead, sector, work type and missing reference", () => {
    const rows = buildRegister(
      [project("p1", "active", { reference: "ERC-26-0601-RES-PM", number_id: "n1", sector_code: "RES", service_code: "PM" }), project("p2", "on_hold", { reference: "ERC-0007", project_manager_id: null })],
      [opp("o1", "pricing", { reference: "ERC-26-0602-COM-TND" }), opp("o2", "submitted", { owner_employee_id: "e9" }), opp("o3", "no_bid")], TODAY, names, { standard: true });
    expect(filterRegister(rows, { show: "e:pricing" }).map((r) => r.key)).toEqual(["o1"]);
    expect(filterRegister(rows, { show: "p:on_hold" }).map((r) => r.key)).toEqual(["p2"]);
    expect(filterRegister(rows, { show: "enquiry" }).map((r) => r.key).sort()).toEqual(["o1", "o2"]);
    expect(filterRegister(rows, { lead: "e9" }).map((r) => r.key)).toEqual(["o2"]);
    expect(filterRegister(rows, { lead: "none" }).map((r) => r.key)).toEqual(["p2"]);
    // The work type of an enquiry is read from its official reference; a project's from its own codes.
    expect(filterRegister(rows, { sector: "COM" }).map((r) => r.key)).toEqual(["o1"]);
    expect(filterRegister(rows, { service: "PM" }).map((r) => r.key)).toEqual(["p1"]);
    // Legacy gaps are flagged, never filled in: an enquiry with no reference and a project from before the standard.
    expect(filterRegister(rows, { ref: "missing" }).map((r) => [r.key, r.refGap]).sort()).toEqual([["o2", "none"], ["o3", "none"], ["p2", "legacy"]]);
    expect(rows.find((r) => r.key === "o2")?.reference).toBeNull();
    // Without the numbering standard nothing is flagged.
    expect(buildRegister([project("p2", "active", { reference: "ZZ-0007" })], [opp("o2", "enquiry")], TODAY, names).every((r) => r.refGap === null)).toBe(true);
  });
  it("works out the win rate as Won / (Won + Lost), once per real enquiry", () => {
    const rows = buildRegister(
      // p1 came from a won enquiry and is now archived; p2 never was an enquiry; p3 came from a won enquiry and is live.
      [project("p1", "archived"), project("p2", "active"), project("p3", "active", { client_id: "c2" })],
      [opp("o1", "won", { project_id: "p1" }), opp("o3", "won", { project_id: "p3", client_id: "c2" }), opp("o4", "won"), opp("o5", "lost"), opp("o6", "no_bid"), opp("o7", "pricing"), opp("o8", "lost", { client_id: "c2" })], TODAY, names);
    expect(rows).toHaveLength(8);
    // Won stays won after conversion and archive; no bid, undecided and the legacy project are left out.
    expect(winRate(rows)).toEqual({ won: 3, lost: 2, rate: 60 });
    expect(winRate(filterRegister(rows, { client: "c2" }))).toEqual({ won: 1, lost: 1, rate: 50 });
    expect(winRate(filterRegister(rows, { show: "closed" }))).toEqual({ won: 1, lost: 0, rate: 100 });
    // Nothing decided in view: no percentage is invented.
    expect(winRate(filterRegister(rows, { show: "enquiry" }))).toEqual({ won: 0, lost: 0, rate: null });
    expect(winRate(buildRegister([project("p2", "active")], null, TODAY, names))).toEqual({ won: 0, lost: 0, rate: null });
  });
  it("gives a live project a real next step from its earliest outstanding key date", () => {
    const dates = [{ label: "Baseline issue", due_on: "2027-01-10" }, { label: "Kick-off", due_on: "2026-12-18" }];
    expect(projectNext("active", dates, TODAY)).toEqual({ nextStep: "Kick-off", nextDate: "2026-12-18", overdue: true, needsNext: false });
    expect(projectNext("active", dates.slice(0, 1), TODAY)).toMatchObject({ nextStep: "Baseline issue", overdue: false });
    expect(projectNext("on_hold", dates.slice(0, 1), TODAY)).toMatchObject({ nextStep: "On hold: Baseline issue", nextDate: "2027-01-10" });
    // No outstanding date: ask for one rather than claim delivery is under way.
    expect(projectNext("active", [], TODAY)).toEqual({ nextStep: "Add next step", nextDate: null, overdue: false, needsNext: true });
    expect(projectNext("draft", [], TODAY)).toMatchObject({ nextStep: "Finish set-up and make the project active", needsNext: false });
    expect(projectNext("archived", dates, TODAY)).toMatchObject({ nextStep: "Archived: no further action", nextDate: null });
    const rows = buildRegister([project("p1", "active"), project("p2", "active")], null, TODAY, names, { keyDates: [{ project_id: "p2", label: "Kick-off", due_on: "2026-12-30" }] });
    expect(rows.map((r) => [r.key, r.nextStep, r.nextDate])).toEqual([["p2", "Kick-off", "2026-12-30"], ["p1", "Add next step", null]]);
  });
});

describe("register return state", () => {
  it("round-trips real filters and nothing else", async () => {
    const { encodeReturn, parseReturn, returnSearch } = await import("./project-register");
    const f = { show: "e:pricing" as const, client: "11111111-1111-4111-8111-111111111111", lead: "none", sector: "RES", service: "TND", ref: "missing" as const, q: "dock road" };
    expect(parseReturn(encodeReturn(f))).toEqual(f);
    expect(encodeReturn({})).toBeUndefined();
    expect(encodeReturn({ show: "all" })).toBeUndefined();
    expect(returnSearch(undefined)).toEqual({});
  });
  it("drops anything that is not a register filter", async () => {
    const { parseReturn, returnSearch } = await import("./project-register");
    expect(parseReturn("https://example.com/elsewhere")).toEqual({});
    expect(parseReturn("show=e:pricing&to=//evil.example&client=not-an-id&sector=res&lead=<script>")).toEqual({ show: "e:pricing" });
    expect(parseReturn(42)).toEqual({});
    expect(parseReturn("q=" + "x".repeat(500))).toEqual({});
    expect(returnSearch("to=/t/other/settings&show=live")).toEqual({ from: "show=live" });
  });
});

describe("stored workflow overlays", () => {
  it("uses the same stored stage, action, owner and due in the register and both stage filters", () => {
    const rows = buildRegister([project("p1", "active")], [opp("o1", "won", { project_id: "p1" })], TODAY, names, { workflow: [{ project_id: "p1", opportunity_id: "o1", stage: "delivery", action: "Review Rev B", owner_id: "e3", due: "2026-12-20", on_hold: false }] });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ stage: "Delivery", stageKey: "c:delivery", nextStep: "Review Rev B", ownerId: "e3", nextDate: "2026-12-20", overdue: true, outcome: "won" });
    expect(filterRegister(rows, { show: "c:delivery", wf: "delivery" })).toHaveLength(1);
    expect(filterRegister(rows, { show: "c:closeout" })).toHaveLength(0);
    expect(filterRegister(rows, { show: "p:active" })).toHaveLength(0);
  });
  it("archive has no action owner or due and is still a won commercial outcome", () => {
    const rows = buildRegister([project("p1", "archived")], [opp("o1", "won", { project_id: "p1" })], TODAY, names, { workflow: [{ project_id: "p1", opportunity_id: "o1", stage: "archive", action: "", owner_id: null, due: null, on_hold: false }] });
    expect(rows[0]).toMatchObject({ stage: "Archive & benchmark", stageKey: "c:archive", nextStep: "No further workflow action", ownerId: null, nextDate: null, overdue: false, outcome: "won" });
    expect(filterRegister(rows, { show: "closed" })).toHaveLength(1);
  });
});
