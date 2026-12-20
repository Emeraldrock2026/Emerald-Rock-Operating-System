import { describe, expect, it } from "vitest";
import { proposalChoices, type Stage } from "./opportunities";
import { checkActivity, checkAppointment, checkOpportunity, dueState, filterOpportunities, keyDates, missingInputs, myBdItems, outstandingFollowUps, pipelineOrder,
  pipelineSummary, weightedFee, type ClientActivity, type Opportunity, type OpportunityForm } from "./opportunities";

// Saturday 19/12/2026.
const TODAY = "2026-12-19";
const opp = (o: Partial<Opportunity> & Pick<Opportunity, "id">): Opportunity => ({
  client_id: "c1", contact_id: null, owner_employee_id: "e1", title: `Job ${o.id}`, scope: "", stage: "enquiry", submission_deadline: null, decision_date: null,
  delivery_start: null, delivery_end: null, fee: null, estimated_hours: null, win_probability: null, next_action: "", next_action_date: null, close_reason: "",
  closed_on: null, project_id: null, final_fee: null, final_budget_hours: null, version: 1, created_at: "2026-12-01T09:00:00Z", reference: null, ...o,
});
const act = (a: Partial<ClientActivity> & Pick<ClientActivity, "id">): ClientActivity => ({
  client_id: "c1", opportunity_id: null, contact_id: null, kind: "call", occurred_on: "2026-12-10", summary: "Spoke", follow_up_on: null, follow_up_action: "",
  follow_up_owner_id: null, follow_up_done_at: null, created_by: null, version: 1, ...a,
});
const form: OpportunityForm = { client_id: "c1", contact_id: "", owner_employee_id: "", title: "Tender", scope: "", stage: "enquiry", submission_deadline: "", decision_date: "",
  delivery_start: "", delivery_end: "", fee: "", estimated_hours: "", win_probability: "", next_action: "", next_action_date: "" };

describe("pipeline totals", () => {
  const list = [
    opp({ id: "a", fee: 10000, win_probability: 50, estimated_hours: 100 }),
    opp({ id: "b", stage: "pricing", fee: 4000 }),
    opp({ id: "c", stage: "submitted" }),
    opp({ id: "w", stage: "won", fee: 99999, win_probability: 100, project_id: "p" }),
    opp({ id: "l", stage: "lost", fee: 5000, win_probability: 80 }),
    opp({ id: "n", stage: "no_bid", fee: 7000 }),
  ];
  it("counts open work only and says how many inputs are missing", () => {
    const s = pipelineSummary(list, TODAY);
    expect(s.open).toBe(3);
    expect(s.gross).toBe(14000);
    expect(s.grossMissing).toBe(1);
    expect(s.weighted).toBe(5000);
    expect(s.weightedMissing).toBe(2);
    expect(s.hours).toBe(100);
    expect(s.hoursMissing).toBe(2);
    expect(s.byStage).toMatchObject({ enquiry: 1, pricing: 1, submitted: 1, won: 1, lost: 1, no_bid: 1, qualified: 0 });
  });
  it("never treats a missing fee or probability as zero", () => {
    expect(weightedFee({ fee: null, win_probability: 50 })).toBeNull();
    expect(weightedFee({ fee: 1000, win_probability: null })).toBeNull();
    expect(weightedFee({ fee: 1000, win_probability: 0 })).toBe(0);
    expect(weightedFee({ fee: 333.33, win_probability: 33 })).toBe(110);
  });
  it("lists missing inputs for open opportunities only", () => {
    expect(missingInputs(opp({ id: "x", owner_employee_id: null }))).toEqual(["Fee", "Estimated hours", "Win probability", "Responsible person", "Next action date"]);
    expect(missingInputs(opp({ id: "x", stage: "lost" }))).toEqual([]);
  });
});

describe("due dates", () => {
  it("separates overdue, this week and later", () => {
    expect(dueState("2026-12-18", TODAY)).toBe("overdue");
    expect(dueState(TODAY, TODAY)).toBe("week");
    expect(dueState("2026-12-25", TODAY)).toBe("week");
    expect(dueState("2026-12-26", TODAY)).toBe("later");
  });
  it("drops the tender deadline once submitted and every date once closed", () => {
    const o = opp({ id: "a", submission_deadline: "2026-12-22", next_action_date: "2026-12-30" });
    expect(keyDates(o).map((k) => k.kind)).toEqual(["submission", "action"]);
    expect(keyDates({ ...o, stage: "submitted" }).map((k) => k.kind)).toEqual(["action"]);
    expect(keyDates({ ...o, stage: "lost" })).toEqual([]);
  });
  it("counts an opportunity once as overdue or due this week", () => {
    const s = pipelineSummary([opp({ id: "a", next_action_date: "2026-12-01", submission_deadline: "2026-12-20" }), opp({ id: "b", next_action_date: "2026-12-21" }),
      opp({ id: "c", stage: "lost", next_action_date: "2026-12-01" })], TODAY);
    expect([s.overdue, s.dueThisWeek]).toEqual([1, 1]);
  });
});

describe("filters and order", () => {
  const list = [opp({ id: "a", title: "Rail programme", next_action_date: "2026-12-01" }), opp({ id: "b", client_id: "c2", owner_employee_id: null, stage: "pricing", next_action: "Send fee letter" }),
    opp({ id: "c", stage: "lost", closed_on: "2026-12-05", next_action_date: "2026-12-01" }), opp({ id: "d", stage: "won", closed_on: "2026-12-10", project_id: "p" })];
  const name = (id: string) => (id === "c2" ? "Harbour Homes" : "Acme");
  const ids = (f: Parameters<typeof filterOpportunities>[1]) => filterOpportunities(list, f, TODAY, name).map((o) => o.id);
  it("filters by stage group, client, owner, due and text", () => {
    expect(ids({ stage: "open" })).toEqual(["a", "b"]);
    expect(ids({ stage: "closed" })).toEqual(["c", "d"]);
    expect(ids({ stage: "pricing" })).toEqual(["b"]);
    expect(ids({ stage: "all", client: "c2" })).toEqual(["b"]);
    expect(ids({ stage: "all", owner: "none" })).toEqual(["b"]);
    expect(ids({ stage: "all", owner: "e1" })).toEqual(["a", "c", "d"]);
    expect(ids({ stage: "all", due: "overdue" })).toEqual(["a"]);
    expect(ids({ stage: "all", due: "undated" })).toEqual(["b"]);
    expect(ids({ stage: "all", q: "harbour" })).toEqual(["b"]);
    expect(ids({ stage: "all", q: "FEE LETTER" })).toEqual(["b"]);
  });
  it("orders open by nearest date, undated last, then closed newest first", () => {
    expect(pipelineOrder(list).map((o) => o.id)).toEqual(["a", "b", "d", "c"]);
  });
});

describe("My Day items", () => {
  it("shows only the person's own open actions, deadlines and follow-ups, overdue or within 14 days", () => {
    const items = myBdItems(
      [opp({ id: "a", next_action: "Call client", next_action_date: "2026-12-10", submission_deadline: "2026-12-30" }), opp({ id: "b", owner_employee_id: "e2", next_action_date: "2026-12-20" }),
        opp({ id: "c", next_action_date: "2027-01-03" }), opp({ id: "d", stage: "lost", next_action_date: "2026-12-20" }), opp({ id: "e", owner_employee_id: null, next_action_date: "2026-12-20" })],
      [act({ id: "f1", follow_up_on: "2026-12-21", follow_up_action: "Send CVs", follow_up_owner_id: "e1" }), act({ id: "f2", follow_up_on: "2026-12-21", follow_up_action: "x", follow_up_owner_id: "e2" }),
        act({ id: "f3", follow_up_on: "2026-12-21", follow_up_action: "x", follow_up_owner_id: "e1", follow_up_done_at: "2026-12-19T10:00:00Z" })],
      "e1", TODAY);
    expect(items.map((i) => [i.key, i.overdue])).toEqual([["a:action", true], ["f:f1", false], ["a:submission", false]]);
    expect(items[0]?.text).toBe("Call client: Job a");
  });
  it("lists outstanding follow-ups oldest first", () => {
    expect(outstandingFollowUps([act({ id: "x" }), act({ id: "b", follow_up_on: "2026-12-22", follow_up_action: "b" }), act({ id: "a", follow_up_on: "2026-12-01", follow_up_action: "a" })]).map((a) => a.id)).toEqual(["a", "b"]);
  });
});

describe("form checks", () => {
  it("keeps empty fee, hours and probability as not entered", () => {
    const r = checkOpportunity(form);
    expect(r.ok && [r.value.fee, r.value.estimated_hours, r.value.win_probability, r.value.contact_id]).toEqual([null, null, null, null]);
  });
  it("accepts typed figures and refuses invalid ones", () => {
    const ok = checkOpportunity({ ...form, fee: "£12,500.50", estimated_hours: "150", win_probability: "40", delivery_start: "2027-02-01", delivery_end: "2027-03-01" });
    expect(ok.ok && [ok.value.fee, ok.value.estimated_hours, ok.value.win_probability]).toEqual([12500.5, 150, 40]);
    const bad = checkOpportunity({ ...form, client_id: "", title: " ", fee: "-5", estimated_hours: "ten", win_probability: "101", delivery_start: "2027-03-01", delivery_end: "2027-02-01", decision_date: "31/12/2026" });
    expect(!bad.ok && Object.keys(bad.errors).sort()).toEqual(["client_id", "decision_date", "delivery_end", "estimated_hours", "fee", "title", "win_probability"]);
  });
  it("never lets a form start an opportunity as closed", () => {
    const r = checkOpportunity({ ...form, stage: "won" });
    expect(r.ok && r.value.stage).toBe("enquiry");
  });
  it("needs a confirmed appointment with a final fee and budget hours above 0", () => {
    const base = { project_name: "Rail programme", start_date: "2027-01-04", finish_date: "2027-06-30", final_fee: "9000", budget_hours: "120", confirmed: true };
    const ok = checkAppointment(base);
    expect(ok.ok && ok.value).toEqual({ project_name: "Rail programme", start_date: "2027-01-04", finish_date: "2027-06-30", final_fee: 9000, budget_hours: 120 });
    for (const [patch, key] of [[{ confirmed: false }, "confirmed"], [{ final_fee: "" }, "final_fee"], [{ final_fee: "0" }, "final_fee"], [{ budget_hours: "0" }, "budget_hours"],
      [{ finish_date: "2027-01-01" }, "finish_date"], [{ project_name: "" }, "project_name"]] as const) {
      const r = checkAppointment({ ...base, ...patch });
      expect(!r.ok && Object.keys(r.errors)).toEqual([key]);
    }
  });
  it("checks activity dates and follow-ups", () => {
    const base = { kind: "call", occurred_on: "2026-12-18", summary: "Spoke about the tender", opportunity_id: "", contact_id: "", follow_up_on: "", follow_up_action: "", follow_up_owner_id: "" };
    const ok = checkActivity(base, TODAY);
    expect(ok.ok && ok.value.follow_up_on).toBeNull();
    expect(checkActivity({ ...base, occurred_on: "2026-12-20" }, TODAY).ok).toBe(false);
    expect(checkActivity({ ...base, follow_up_action: "Ring back" }, TODAY).ok).toBe(false);
    expect(checkActivity({ ...base, follow_up_on: "2026-12-22" }, TODAY).ok).toBe(false);
    expect(checkActivity({ ...base, follow_up_on: "2026-12-17", follow_up_action: "Ring back" }, TODAY).ok).toBe(false);
    const withFollow = checkActivity({ ...base, follow_up_on: "2026-12-22", follow_up_action: " Ring back ", follow_up_owner_id: "e1" }, TODAY);
    expect(withFollow.ok && [withFollow.value.follow_up_action, withFollow.value.follow_up_owner_id]).toEqual(["Ring back", "e1"]);
  });
});

describe("Create proposal shortcut choices", () => {
  const mk = (id: string, stage: Stage, created_at: string): Opportunity => ({ id, client_id: "c", contact_id: null, owner_employee_id: null, title: id, scope: "", stage, submission_deadline: null, decision_date: null,
    delivery_start: null, delivery_end: null, fee: null, estimated_hours: null, win_probability: null, next_action: "", next_action_date: null, close_reason: "", closed_on: null, project_id: null,
    final_fee: null, final_budget_hours: null, version: 1, created_at, reference: null });
  it("offers only open opportunities, saved drafts first, then newest", () => {
    const list = [mk("old", "enquiry", "2026-01-01"), mk("new", "pricing", "2026-03-01"), mk("drafted", "submitted", "2026-02-01"), mk("won", "won", "2026-04-01"), mk("lost", "lost", "2026-04-02"), mk("nobid", "no_bid", "2026-04-03")];
    expect(proposalChoices(list, new Set(["drafted", "won"])).map((c) => [c.opportunity.id, c.hasDraft])).toEqual([["drafted", true], ["new", false], ["old", false]]);
  });
  it("from a client's profile offers only that client's open opportunities", () => {
    const list = [opp({ id: "a", client_id: "c1" }), opp({ id: "b", client_id: "c2" }), opp({ id: "c", client_id: "c2", stage: "lost" })];
    expect(proposalChoices(list, new Set(["b"]), "c2").map((c) => [c.opportunity.id, c.hasDraft])).toEqual([["b", true]]);
    expect(proposalChoices(list, new Set(), "c3")).toEqual([]);
  });
  it("offers nothing when there are no open opportunities", () => {
    expect(proposalChoices([], new Set())).toEqual([]);
    expect(proposalChoices([mk("won", "won", "2026-04-01")], new Set(["won"]))).toEqual([]);
  });
});
