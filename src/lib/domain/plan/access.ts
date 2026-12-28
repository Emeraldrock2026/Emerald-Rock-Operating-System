import { can, type MembershipContext } from "../permissions";

/**
 * Who may open Plan: an active member of an active business with Clients & Projects on, mirroring plan_access() in the
 * database. What each person can then see and change is decided by the database for every programme.
 */
export function canUsePlan(access: MembershipContext | null): boolean {
  return !!access && access.status === "active" && access.tenantActive && can(access, "projects.view_allocated");
}
