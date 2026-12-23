import type { MembershipStatus, TenantRole } from "@/lib/domain/permissions";

export const ROLE_LABEL: Record<TenantRole, string> = {
  owner_admin: "Owner/Admin",
  resource_manager: "Resource Manager",
  employee: "Employee",
};

export const MEMBERSHIP_STATUS_LABEL: Record<MembershipStatus, string> = {
  invited: "Invitation pending",
  active: "Active",
  suspended: "Suspended",
  removed: "Removed",
};

/** Product branding, not a claim about deployment or data isolation. */
export const APP_NAME = "Emerald Rock OS";
