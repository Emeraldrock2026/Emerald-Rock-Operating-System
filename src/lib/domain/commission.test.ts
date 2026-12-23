import { describe, expect, it } from "vitest";
import { benchmarkRows, benchmarkTotals, deliveryPosition, filterBenchmarks, readBenchmarkList, readDelivery, eventText, explainRefusal, lockReason, nextStep, outcomeNote, readState, stageStatus, STAGES, STAGE_LABEL, type CommissionState, type Delivery, type DeliveryChange } from "./commission";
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

describe("delivery changes and the cross-project benchmark", () => {
  const change = (over: Partial<DeliveryChange>): DeliveryChange => ({ id: "v", reference: "FV-1", title: "Extra workshop", reason: "Client asked for a second option.", requested_by: "A Client", requested_on: "2027-01-20", status: "approved", price: 600, hours: 8,
    approved_price: 600, approved_hours: 8, decided_on: "2027-01-22", decision_note: "", programme_days: null, ...over });
  it("adds only approved variations to the budget and compares it with hours worked", () => {
    const d: Delivery = { original_hours: 88, original_fee: 6600, actual_hours: 91.5, changes: [change({}), change({ id: "w", status: "submitted", approved_hours: null, approved_price: null }), change({ id: "x", status: "rejected", approved_hours: null, approved_price: null })] };
    expect(deliveryPosition(d)).toEqual({ approvedHours: 8, approvedFee: 600, budgetHours: 96, budgetFee: 7200, remainingHours: 4.5, usedPct: 95.3, over: false, pending: 1 });
    expect(deliveryPosition({ ...d, actual_hours: 100 })).toMatchObject({ remainingHours: -4, over: true });
  });
  it("works nothing out from an agreed figure that was never entered", () => {
    expect(deliveryPosition({ original_hours: null, original_fee: null, actual_hours: 12, changes: [change({})] })).toMatchObject({ budgetHours: null, budgetFee: null, remainingHours: null, usedPct: null, over: false, approvedHours: 8 });
    expect(readDelivery(null)).toBeNull();
    expect(readDelivery({ original_hours: "88", actual_hours: 3, changes: [{ id: "v", status: "approved", approved_hours: "8" }] })).toMatchObject({ original_hours: 88, original_fee: null, changes: [{ approved_hours: 8, reason: "" }] });
  });
  it("filters archived commissions and totals only those with both figures", () => {
    const b = (estimated_hours: number | null, actual_hours: number | null) => ({ estimated_hours, estimated_fee: 1000, actual_hours, invoiced_net: null, approved_variation_hours: 2, outcome: "won", frozen_on: "2027-03-01" });
    const rows = readBenchmarkList([{ project_id: "p1", reference: "ERC-26-0601-BUI-TND", name: "School", client: "Acme", sector: "BUI", service: "TND", archived_at: "2027-03-01T10:00:00Z", benchmark: b(88, 95) },
      { project_id: "p2", reference: "ERC-26-0602-INF-BAS", name: "Bridge", client: "Beta", sector: "INF", service: "BAS", archived_at: "2027-03-02T10:00:00Z", benchmark: b(null, 40) }, { name: "no id", benchmark: b(1, 1) }, { project_id: "p3", benchmark: null }]);
    expect(rows.map((r) => r.project_id)).toEqual(["p1", "p2"]);
    expect(filterBenchmarks(rows, { sector: "BUI" }).map((r) => r.project_id)).toEqual(["p1"]);
    expect(filterBenchmarks(rows, { service: "BAS", q: "beta" }).map((r) => r.project_id)).toEqual(["p2"]);
    expect(filterBenchmarks(rows, { q: "0601" })).toHaveLength(1);
    expect(benchmarkTotals(rows)).toEqual({ hours: { estimated: 90, actual: 95, counted: 1 }, fee: { estimated: 0, actual: 0, counted: 0 }, of: 2 });
  });
});

import { agreementBlock, currentAction, DEFAULT_ACTION, newRevisionFields, nextRevision, readOverview, myWorkflowActions } from "./commission";
describe("walkthrough rules", () => {
  it("blocks an unconfirmed or superseded agreement, but not the reviewed newest one", () => {
    const clauses = [{ ref: "1", text: "Sample", level: 0 }], old = { version: 1, clauses };
    expect(agreementBlock(old, { ...old, reviewed_at: null })?.kind).toBe("unconfirmed");
    expect(agreementBlock(old, { version: 2, clauses, reviewed_at: "2026-12-23" })?.kind).toBe("superseded");
    expect(agreementBlock(old, { ...old, reviewed_at: "2026-12-23" })).toBeNull();
    expect(agreementBlock(old, { version: 1, clauses: [{ text: "Sample", level: 0, ref: "1" }], reviewed_at: "2026-12-23" })).toBeNull();
    expect(agreementBlock(null, null)).toBeNull();
  });
  it("uses the stage default when no action was recorded and never prompts for work after archive", () => {
    expect(currentAction({ stage: "onboarding", action: "" })).toBe(DEFAULT_ACTION.onboarding);
    expect(currentAction({ stage: "archive", action: "Stale work" })).toBe("Archived: no further action");
  });
  it("carries only programme identity and contractual dates into an independent revision", () => {
    expect(newRevisionFields({ programme_id: "HQ-TP", kind: "working", revision: "A", contract_type: "NEC4 31", original_completion: "2027-09-30", contract_completion: "2027-09-30", planned_completion: "2027-09-25", data_date: "2027-09-01", issued_on: "2027-09-01", pdf_doc: "old", reason: "Old reason" }, "FAKE-PRG-0001"))
      .toEqual({ programme_id: "HQ-TP", kind: "working", revision: "B", contract_type: "NEC4 31", original_completion: "2027-09-30", contract_completion: "2027-09-30", previous_ref: "FAKE-PRG-0001" });
    expect(nextRevision("Z")).toBe("AA");
  });
  it("personal actions omit other owners, held and archived commissions", () => {
    const rows = readOverview([{ opportunity_id: "o", stage: "proposal", action: "Draft", owner_id: "me", due: "2026-12-24" }, { project_id: "p", stage: "archive", owner_id: "me" }, { project_id: "p2", stage: "delivery", owner_id: "other" }, { project_id: "p3", stage: "delivery", owner_id: "me", on_hold: true }]);
    expect(myWorkflowActions(rows, "me").map((r) => r.opportunity_id)).toEqual(["o"]);
  });
});
