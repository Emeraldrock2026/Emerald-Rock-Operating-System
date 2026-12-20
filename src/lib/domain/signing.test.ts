import { describe, expect, it } from "vitest";
import { appointmentHold, decidingSigning, formatPence, readyToStart, signatureLabel, signingFlags, signingSummary, type FinalCopy, type Signing, appointmentNotice } from "./signing";

const base: Signing = { demo: false, id: "s", opportunity_id: "o1", revision_id: "r1", revision_no: 1, revision_code: "A", revision_path: "p", reference: "ERC-26-0556-BUI-TND", title: "Tender", client_name: "Acme", total_pence: 660000,
  valid_until: "2027-01-03", status: "review", method: null, signer_name: "Pat Lee", signer_email: "pat@acme.test", review_note: "", issued_on: null, issue_note: "", reminder_on: null, signed_on: null, signed_name: null, verified: false,
  signed_pdf_path: null, certificate_path: null, close_reason: "", po_state: "unknown", po_number: "", envelope_status: null, envelope_synced_at: null, created_at: "2026-12-20T10:00:00Z", version: 1 };
const s = (p: Partial<Signing>): Signing => ({ ...base, ...p });

describe("Proposal signing", () => {
  it("never lets a hand-archived copy read as a verified e-signature", () => {
    expect(signatureLabel(s({ status: "signed", method: "manual", verified: false }))).toBe("Signed copy archived by hand – not a verified e-signature");
    expect(signatureLabel(s({ status: "signed", method: "docusign", verified: true }))).toBe("Signed – verified by DocuSign");
    expect(signatureLabel(s({ status: "issued", method: "manual" }))).toBe("Issued by hand, awaiting the signed copy");
    expect(signatureLabel(s({ status: "issued", method: "docusign" }))).toBe("With DocuSign, awaiting signature");
    expect(signatureLabel(s({ status: "approved", envelope_status: "sending" }))).toContain("not confirmed");
  });
  it("flags expiry only while a copy is outstanding, and a reminder only while it is out", () => {
    expect(signingFlags(s({ status: "issued", valid_until: "2026-12-19", reminder_on: "2026-12-20" }), "2026-12-20")).toEqual({ expired: true, reminderDue: true });
    expect(signingFlags(s({ status: "issued", valid_until: "2026-12-20", reminder_on: "2026-12-21" }), "2026-12-20")).toEqual({ expired: false, reminderDue: false });
    expect(signingFlags(s({ status: "signed", valid_until: "2026-12-01", reminder_on: "2026-12-01" }), "2026-12-20")).toEqual({ expired: false, reminderDue: false });
    expect(signingFlags(s({ status: "approved", valid_until: null, reminder_on: "2026-12-01" }), "2026-12-20")).toEqual({ expired: false, reminderDue: false });
  });
  it("totals outstanding copies in pence and counts a missing value as unvalued, not zero", () => {
    const sum = signingSummary([s({ status: "review" }), s({ id: "b", status: "approved", total_pence: null }), s({ id: "c", status: "issued", total_pence: 125050, po_state: "pending", reminder_on: "2026-12-20" }),
      s({ id: "d", status: "signed", po_state: "received" }), s({ id: "e", status: "withdrawn", po_state: "pending" }), s({ id: "f", status: "declined" })], "2026-12-20");
    expect(sum).toEqual({ outstanding: 3, outstandingPence: 785050, unvalued: 1, toReview: 1, toIssue: 1, out: 1, signed: 1, poAwaited: 3, remindersDue: 1, expired: 0 });
    expect(formatPence(785050)).toBe("£7,850.50");
    expect(formatPence(null)).toBe("Value not on the copy");
  });
  it("holds the appointment until the newest tracked copy is signed, but not for an untracked or withdrawn one, nor for a pending purchase order", () => {
    expect(appointmentHold([])).toBeNull();
    expect(appointmentHold([s({ status: "approved" })])).toBe("Proposal Rev A is being tracked for signature and is not signed yet.");
    expect(appointmentHold([s({ status: "signed", po_state: "pending" })])).toBeNull();
    expect(appointmentHold([s({ status: "signed" }), s({ id: "b", revision_no: 2, revision_code: "B", status: "review" })])).toContain("Rev B");
    expect(appointmentHold([s({ status: "signed" }), s({ id: "b", revision_no: 2, revision_code: "B", status: "withdrawn" })])).toBeNull();
    expect(appointmentHold([s({ status: "signed" }), s({ id: "b", revision_no: 2, revision_code: "B", status: "declined" })])).toContain("Rev B");
    expect(decidingSigning([s({ status: "superseded" }), s({ id: "b", revision_no: 2, status: "issued" })])?.id).toBe("b");
  });
  it("offers only the newest final copy of an open opportunity that is not already tracked", () => {
    const c = (p: Partial<FinalCopy>): FinalCopy => ({ id: "r1", opportunity_id: "o1", revision_no: 1, revision_code: "A", reference: null, title: "T", client_name: "C", total_pence: 1, finalised_at: "2026-12-19T10:00:00Z", ...p });
    const copies = [c({}), c({ id: "r2", revision_no: 2, revision_code: "B" }), c({ id: "r3", opportunity_id: "o2" }), c({ id: "r4", opportunity_id: "o3" })];
    const open = new Set(["o1", "o2"]);
    expect(readyToStart(copies, [], open).map((x) => x.id).sort()).toEqual(["r2", "r3"]);
    expect(readyToStart(copies, [{ revision_id: "r2", status: "review" }, { revision_id: "r3", status: "withdrawn" }], open).map((x) => x.id)).toEqual(["r3"]);
    expect(readyToStart(copies, [{ revision_id: "r1", status: "signed" }], open).map((x) => x.id).sort()).toEqual(["r2", "r3"]);
  });
  it("never lets a DocuSign demo signature count as a live one", () => {
    const demo = s({ status: "signed", method: "docusign", verified: true, demo: true, po_state: "pending" });
    expect(signatureLabel(demo)).toBe("Signed in DocuSign DEMO – test only, not a live signature");
    expect(signatureLabel(s({ status: "issued", method: "docusign", demo: true }))).toContain("DEMO");
    expect(appointmentHold([demo])).toContain("demo (test) environment only");
    expect(signingSummary([demo], "2026-12-20").signed).toBe(0);
    const manual = s({ status: "signed", method: "manual", po_state: "pending" });
    expect(appointmentHold([manual])).toBeNull();
    expect(appointmentNotice([manual])).toEqual({ hold: null, text: "Proposal Rev A: Signed copy archived by hand – not a verified e-signature. Purchase order awaited – needed before work starts." });
    expect(appointmentNotice([])).toBeNull();
  });
});
