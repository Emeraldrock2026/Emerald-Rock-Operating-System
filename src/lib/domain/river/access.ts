import { can, type MembershipContext } from "../permissions";
import type { RiverGate } from "./controls";
import { canUseProgrammeIntegrity } from "../programme-integrity/access";

/**
 * Who may open River: a verified owner, or a person explicitly granted a read-only scope by that owner. No capability means no access.
 * River grants nothing: every fact it is given is re-read on the server as the signed-in person, so it never sees more than they do.
 */
export function canUseRiver(access: MembershipContext | null, gate?: RiverGate | null): boolean {
  return !!gate?.ready && gate.allowed && !gate.emergencyOff && !!access && access.status === "active" && access.tenantActive && can(access, "projects.view_allocated");
}
/** Programme integrity findings may be attached only by someone who may use the checker itself. */
export function canAttachIntegrity(access: MembershipContext | null, gate?: RiverGate | null): boolean {
  return canUseRiver(access, gate) && gate!.scopes.includes("integrity") && canUseProgrammeIntegrity(access);
}

/**
 * Future permission tiers, documented in docs/river/README.md. Only "read" exists; nothing in the OS grants or checks the others yet,
 * and an action tier will always need a person's approval of the exact change before anything is written.
 */
export const RIVER_TIERS = ["read", "draft", "propose_action", "approved_action"] as const;
export type RiverTier = (typeof RIVER_TIERS)[number];
export const RIVER_ACTIVE_TIER: RiverTier = "read";

/** What River is never given in Phase 1, for anyone, including Owner/Admins. Shown to the person and sent to the model as a fact. */
export const RIVER_NEVER_SEES = [
  "Pay, rates, payslips and other payroll details",
  "HR, absence, medical and performance records",
  "Fees, costs, invoices, cash and other finance figures",
  "Anything read from Xero, and cash figures that include it",
  "Client contacts, enquiries, proposals and pipeline",
  "Stored files, drawings and the programme files you upload",
  "Library drafts, superseded, withdrawn and archived documents, attached files, and any document you may not read yourself",
  "Settings, users and other administration",
] as const;

/**
 * The only places River's server code may read from, by exact name. Anything else is refused before the request is
 * made, so a later change cannot quietly add a finance source. Nothing read from Xero, and no cash or invoice figure
 * (which can include Xero balances), is on this list or may be added to it.
 */
export const RIVER_READABLE_TABLES = ["tenants", "tenant_memberships", "tenant_modules", "projects"] as const;
export const RIVER_CALLABLE_FUNCTIONS = [
  "river_access", "river_call_controls", "river_reserve_call", "river_close_call",
  "is_active_member", "can_view_project", "project_module_active", "commission_overview",
  "river_library_search", "river_library_current", "river_library_draft",
] as const;
/** Sources that must never reach an AI feature, directly or through a total worked out from them. */
export const AI_FORBIDDEN_SOURCE = /^(xero_|select_xero_|set_xero_|remove_xero_|cash_|issued_invoice|invoice_|final_invoice|finance_|project_financial|director_)/;
export function riverSourceAllowed(kind: "table" | "function", name: string): boolean {
  if (AI_FORBIDDEN_SOURCE.test(name)) return false;
  return kind === "table" ? (RIVER_READABLE_TABLES as readonly string[]).includes(name) : (RIVER_CALLABLE_FUNCTIONS as readonly string[]).includes(name);
}
