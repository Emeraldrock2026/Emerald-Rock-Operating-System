import { describe, expect, it } from "vitest";
import { benchmarkRows, eventText, explainRefusal, lockReason, nextStep, outcomeNote, readState, stageStatus, STAGES, STAGE_LABEL, type CommissionState } from "./commission";
import { dayDiff, movements, programmeHealth, signedDays, toProgrammeRow, trend } from "./programme-register";

const state = (over: Partial<CommissionState> = {}): CommissionState => ({ id: "c", version: 1, stage: "appointment", opportunity_id: "o", project_id: null, onboarding_id: null, on_hold: false, hold_reason: "", action: "", action_owner_id: null, action_due: null, evidence: "",
  facts: {}, missing: [], checks_missing: [], ticked: [], events: [], can_act: true, director: true, pipeline: true, ...over });
const g = { guidance: "", example: "", pitfalls: [], checklist: [{ key: "po_reconciled", text: "PO reconciled to the proposal.", mandatory: true }] };

describe("commission workflow", () => {
  it("has the eight named stages in order", () => {
    expect(STAGES.map((s) => STAGE_LABEL[s])).toEqual(["Enquiry", "Onboarding", "Proposal", "Appointment & PO", "Mobilisation", "Delivery", "Close-out", "Archive & benchmark"]);
  });
  it("shows later stages locked with the reason", () => {
    const s = state();
    expect(stageStatus(s, "proposal")).toBe("done"); expect(stageStatus(s, "mobilisation")).toBe("next"); expect(stageStatus(s, "delivery")).toBe("locked");
    expect(lockReason(s, "mobilisation")).toBe("Opens when Appointment & PO is complete.");
    expect(lockReason(s, "closeout")).toBe("Locked until Delivery is complete. Stages are completed in order.");
    expect(lockReason(s, "enquiry")).toBeNull();
  });
  it("needs a signed copy and a verified order before mobilisation, or a director's exception", () => {
    const s = state({ missing: ["signed", "purchase_order"], checks_missing: ["check:po_reconciled"] });
    const n = nextStep(s, g);
    expect(n.next).toBe("mobilisation"); expect(n.ready).toBe(false); expect(n.exception).toBe(true);
    expect(n.blockers).toContain("Mandatory check not ticked: PO reconciled to the proposal.");
    expect(nextStep(state({ missing: ["signed", "project"] }), g).exception).toBe(false);
    expect(nextStep(state({ missing: ["signed"], director: false }), g).exception).toBe(false);
    expect(nextStep(state(), g).ready).toBe(true);
    expect(nextStep(state({ on_hold: true, hold_reason: "Funding" }), g)).toMatchObject({ ready: false, blockers: ["On hold: Funding"] });
    expect(nextStep(state({ stage: "archive" })).next).toBeNull();
  });
  it("explains a refusal and keeps lost and no-bid reasons", () => {
    expect(explainRefusal("COMMISSION_LOCKED: signed, check:po_reconciled", g)).toContain("demo signature does not count");
    expect(explainRefusal("STALE_RECORD: x")).toBeNull();
    expect(outcomeNote({ opp_stage: "lost", close_reason: "Price" })).toBe("Lost: Price");
    expect(outcomeNote({ opp_stage: "no_bid", close_reason: "Capacity" })).toBe("No bid: Capacity"); expect(outcomeNote({ opp_stage: "won" })).toBeNull();
    expect(eventText({ action: "exception", from: "appointment", to: "mobilisation", reason: "Start agreed by the client's director", detail: { waived: ["purchase_order"] }, at: "", by: null })).toContain("In place of: The purchase order has not been recorded");
  });
  it("reads what the database returns and refuses an unknown stage", () => {
    expect(readState({ stage: "delivery", version: 3, missing: ["x"], can_act: true })).toMatchObject({ stage: "delivery", version: 3, missing: ["x"], can_act: true, director: false });
    expect(readState({ stage: "stage0" })).toBeNull();
  });
  it("benchmarks estimated against actual without inventing figures", () => {
    const rows = benchmarkRows({ estimated_hours: 88, estimated_fee: 6600, actual_hours: 94, invoiced_net: null, approved_variation_hours: null, outcome: "won", frozen_on: null });
    expect(rows[0]).toMatchObject({ estimated: 88, actual: 94, variance: 6, pct: 6.8 });
    expect(rows[1]).toMatchObject({ estimated: 6600, actual: null, variance: null, pct: null });
  });
});

describe("programme register", () => {
  const row = (id: string, kind: string, data: string, planned: string, extra: Record<string, unknown> = {}) => toProgrammeRow({ id, reference: `P-${id}`, title: id, status: "current", created_at: `2027-01-0${id.length}T00:00:00Z`, fields: { kind, programme_id: "PRG-1", data_date: data, planned_completion: planned, ...extra } });
  const rows = [row("a", "accepted", "2027-01-01", "2027-06-30", { contract_completion: "2027-06-30" }), row("b", "working", "2027-02-01", "2027-07-05"), row("c", "working", "2027-03-01", "2027-07-12", { contract_completion: "2027-06-30", float_days: "-12" }),
    row("t", "target", "2027-03-01", "2027-06-01"), row("d", "accepted", "2027-04-01", "2027-07-10", { contract_completion: "2027-07-14", float_days: "4", buffer_days: "10" })];
  it("gives signed movement against the previous comparable, the baseline, the accepted and the contract date", () => {
    const m = movements(rows);
    expect(dayDiff("2027-06-30", "2027-07-12")).toBe(12);
    expect(m.get("c")).toEqual({ previous: 7, previousRef: "P-b", baseline: 12, accepted: 12, contract: 12 });
    expect(m.get("b")).toMatchObject({ previous: null, baseline: 5, contract: null });
    expect(m.get("d")).toMatchObject({ previous: 10, baseline: 10, accepted: 10, contract: -4 });
    expect(m.get("a")).toMatchObject({ previous: null, baseline: null, accepted: null, contract: 0 });
    expect(signedDays(12)).toBe("+12 days later"); expect(signedDays(-4)).toBe("−4 days earlier"); expect(signedDays(null)).toBe("Nothing to compare"); expect(signedDays(0)).toBe("No movement");
  });
  it("keeps target programmes independent of working and accepted ones", () => {
    const m = movements(rows);
    expect(m.get("t")!.previous).toBeNull();
    expect(m.get("d")!.previousRef).toBe("P-a");
  });
  it("flags health and trend only from entered dates", () => {
    const m = movements(rows);
    expect(programmeHealth(rows[2]!, m.get("c"))?.tone).toBe("red");
    expect(programmeHealth(rows[4]!, m.get("d"))).toMatchObject({ tone: "amber" });
    expect(programmeHealth(rows[0]!, m.get("a"))?.tone).toBe("green");
    expect(programmeHealth(rows[3]!, m.get("t"))).toBeNull();
    expect(trend(rows, "PRG-1", "working")).toBeNull();
    expect(trend([...rows, row("eeee", "working", "2027-04-01", "2027-07-20")], "PRG-1", "working")).toBe("slipping");
  });
});
