import { can, type MembershipContext } from "../permissions";

/**
 * Who may open the programme integrity checker. It follows the Programmes module: an active member of an active business with
 * Clients & Projects and Programmes switched on. The checker reads no stored records, so it grants nothing beyond what the person already has.
 */
export function canUseProgrammeIntegrity(access: MembershipContext | null): boolean {
  return !!access && access.status === "active" && access.tenantActive && can(access, "projects.view_allocated") && access.enabledModules.has("programmes");
}

export type ProjectBinding = "allowed" | "no_access" | "project_unavailable" | "module_off";
/**
 * Whether an assessment may be labelled with a project. `projectReadable` and `programmesOnForProject` come from reads the database
 * already restricts to the person's own projects; an address naming another business's or an unassigned project is simply not readable.
 */
export function projectBinding(i: { canUse: boolean; projectReadable: boolean; programmesOnForProject: boolean }): ProjectBinding {
  if (!i.canUse) return "no_access";
  if (!i.projectReadable) return "project_unavailable";
  return i.programmesOnForProject ? "allowed" : "module_off";
}
