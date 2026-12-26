import { can, type MembershipContext } from "../permissions";
import { canUseProgrammeIntegrity } from "../programme-integrity/access";

/**
 * Who may open River (Phase 1, read-only). An active member of an active business with Clients & Projects switched on.
 * River grants nothing: every fact it is given is re-read on the server as the signed-in person, so it never sees more than they do.
 */
export function canUseRiver(access: MembershipContext | null): boolean {
  return !!access && access.status === "active" && access.tenantActive && can(access, "projects.view_allocated");
}
/** Programme integrity findings may be attached only by someone who may use the checker itself. */
export function canAttachIntegrity(access: MembershipContext | null): boolean {
  return canUseRiver(access) && canUseProgrammeIntegrity(access);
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
  "Client contacts, enquiries, proposals and pipeline",
  "Stored files, drawings and the programme files you upload",
  "Settings, users and other administration",
] as const;
