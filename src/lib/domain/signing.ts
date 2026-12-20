import type { DateOnly } from "./dates";

/**
 * Approval and signing of a final proposal copy. One record tracks one frozen revision: internal review, approval, issue,
 * and the signed copy. A signature is "verified" only when DocuSign confirmed it; a signed copy archived by hand is kept
 * and clearly labelled as not verified. Mirrors the database rules; the database decides.
 */
export type SigningStatus = "review" | "revise" | "approved" | "issued" | "signed" | "declined" | "withdrawn" | "superseded";
export type SigningMethod = "manual" | "docusign";
export type PoState = "unknown" | "not_required" | "pending" | "received";
export const STATUSES: SigningStatus[] = ["review", "revise", "approved", "issued", "signed", "declined", "withdrawn", "superseded"];
export const STATUS_LABEL: Record<SigningStatus, string> = {
  review: "Internal review", revise: "Needs a new revision", approved: "Approved to issue", issued: "Out for signature", signed: "Signed", declined: "Declined by the client", withdrawn: "Withdrawn", superseded: "Replaced by a newer copy",
};
export const PO_LABEL: Record<PoState, string> = { unknown: "Purchase order not yet known", not_required: "No purchase order needed", pending: "Purchase order awaited", received: "Purchase order received" };
export interface Signing {
  id: string; opportunity_id: string; revision_id: string; revision_no: number; revision_code: string; revision_path: string; reference: string | null; title: string; client_name: string;
  total_pence: number | null; valid_until: DateOnly | null; status: SigningStatus; method: SigningMethod | null; signer_name: string; signer_email: string; review_note: string;
  issued_on: DateOnly | null; issue_note: string; reminder_on: DateOnly | null; signed_on: DateOnly | null; signed_name: string | null; verified: boolean; demo: boolean;
  signed_pdf_path: string | null; certificate_path: string | null; close_reason: string; po_state: PoState; po_number: string; envelope_status: string | null; envelope_synced_at: string | null;
  created_at: string; version: number;
}
type S = Pick<Signing, "status" | "method" | "verified" | "envelope_status" | "demo">;
export const isLive = (s: Pick<Signing, "status">) => s.status === "review" || s.status === "approved" || s.status === "issued";
export const isClosed = (s: Pick<Signing, "status">) => s.status === "withdrawn" || s.status === "superseded";

/** How the signature stands, in words that never let a hand-archived copy pass for a verified e-signature. */
export function signatureLabel(s: S): string {
  if (s.status === "signed" && s.demo) return "Signed in DocuSign DEMO – test only, not a live signature";
  if (s.status === "issued" && s.demo) return "With DocuSign DEMO (test only), awaiting signature";
  if (s.status === "signed") return s.verified ? "Signed – verified by DocuSign" : "Signed copy archived by hand – not a verified e-signature";
  if (s.status === "issued") return s.method === "docusign" ? "With DocuSign, awaiting signature" : "Issued by hand, awaiting the signed copy";
  if (s.status === "approved") return s.envelope_status === "sending" ? "DocuSign send not confirmed – check before trying again" : "Approved internally, not yet issued";
  if (s.status === "review") return "Waiting for internal approval";
  return STATUS_LABEL[s.status];
}
export interface SigningFlags { expired: boolean; reminderDue: boolean }
export function signingFlags(s: Pick<Signing, "status" | "valid_until" | "reminder_on">, today: DateOnly): SigningFlags {
  return { expired: isLive(s) && s.valid_until !== null && s.valid_until < today, reminderDue: s.status === "issued" && s.reminder_on !== null && s.reminder_on <= today };
}

export interface SigningSummary { outstanding: number; outstandingPence: number; unvalued: number; toReview: number; toIssue: number; out: number; signed: number; poAwaited: number; remindersDue: number; expired: number }
/** Dashboard figures. Values are of copies still outstanding; a copy with no total is counted as unvalued, never as zero. */
export function signingSummary(list: readonly Signing[], today: DateOnly): SigningSummary {
  const live = list.filter(isLive);
  const flags = list.map((s) => signingFlags(s, today));
  return {
    outstanding: live.length, outstandingPence: live.reduce((n, s) => n + (s.total_pence ?? 0), 0), unvalued: live.filter((s) => s.total_pence === null).length,
    toReview: live.filter((s) => s.status === "review").length, toIssue: live.filter((s) => s.status === "approved").length, out: live.filter((s) => s.status === "issued").length,
    signed: list.filter((s) => s.status === "signed" && !s.demo).length, poAwaited: list.filter((s) => (isLive(s) || s.status === "signed") && (s.po_state === "pending" || s.po_state === "unknown")).length,
    remindersDue: flags.filter((f) => f.reminderDue).length, expired: flags.filter((f) => f.expired).length,
  };
}

/** The record that decides whether the appointment can be confirmed: the newest tracked copy that has not been withdrawn or replaced. */
export function decidingSigning<T extends Pick<Signing, "status" | "revision_no" | "created_at">>(forOpportunity: readonly T[]): T | null {
  return [...forOpportunity].filter((s) => !isClosed(s)).sort((a, b) => b.revision_no - a.revision_no || b.created_at.localeCompare(a.created_at))[0] ?? null;
}
/** Why the appointment can't be confirmed yet, or null. An opportunity that was never tracked is not held. A pending purchase order does not hold it either. */
export function appointmentHold(forOpportunity: readonly Pick<Signing, "status" | "revision_no" | "created_at" | "revision_code" | "demo">[]): string | null {
  const d = decidingSigning(forOpportunity);
  if (d && d.status === "signed" && d.demo) return `Proposal Rev ${d.revision_code} was signed in DocuSign's demo (test) environment only, which does not count. Withdraw it, put the copy forward again and archive the real signed copy.`;
  return d && d.status !== "signed" ? `Proposal Rev ${d.revision_code} is being tracked for signature and is not signed yet.` : null;
}

export interface FinalCopy { id: string; opportunity_id: string; revision_no: number; revision_code: string; reference: string | null; title: string; client_name: string; total_pence: number | null; finalised_at: string }
/** Final copies that can be put forward: the newest copy of each open opportunity, unless it is already tracked. */
export function readyToStart(copies: readonly FinalCopy[], signings: readonly Pick<Signing, "revision_id" | "status">[], openOpportunityIds: ReadonlySet<string>): FinalCopy[] {
  const newest = new Map<string, FinalCopy>();
  for (const c of copies) { const cur = newest.get(c.opportunity_id); if (!cur || c.revision_no > cur.revision_no) newest.set(c.opportunity_id, c); }
  const tracked = new Set(signings.filter((s) => isLive(s) || s.status === "signed").map((s) => s.revision_id));
  return [...newest.values()].filter((c) => openOpportunityIds.has(c.opportunity_id) && !tracked.has(c.id)).sort((a, b) => b.finalised_at.localeCompare(a.finalised_at));
}
export const formatPence = (p: number | null) => (p === null ? "Value not on the copy" : new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(p / 100));

/** What the appointment form shows about the proposal: the signature as it stands and the purchase order, or null when nothing is tracked. */
export function appointmentNotice(forOpportunity: readonly Signing[]): { hold: string | null; text: string } | null {
  const d = decidingSigning(forOpportunity);
  if (!d) return null;
  const hold = appointmentHold(forOpportunity);
  return { hold, text: `Proposal Rev ${d.revision_code}: ${signatureLabel(d)}. ${PO_LABEL[d.po_state]}${d.po_number ? ` (${d.po_number})` : ""}${d.po_state === "pending" || d.po_state === "unknown" ? " – needed before work starts" : ""}.` };
}
