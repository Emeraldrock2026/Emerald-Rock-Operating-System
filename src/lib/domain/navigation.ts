import { can, type MembershipContext } from "./permissions";

/**
 * The single tenant navigation. Only areas that exist, are switched on and are permitted appear;
 * the database remains the source of truth for the data behind each one.
 */
export type NavKey = "home" | "approvals" | "team" | "overview" | "people" | "projects" | "planner" | "time" | "clients" | "exports" | "settings";
export type NavPath =
  | "/t/$tenantId" | "/t/$tenantId/approvals" | "/t/$tenantId/team" | "/t/$tenantId/overview" | "/t/$tenantId/people" | "/t/$tenantId/projects" | "/t/$tenantId/planner"
  | "/t/$tenantId/time" | "/t/$tenantId/clients" | "/t/$tenantId/exports" | "/t/$tenantId/settings/users" | "/t/$tenantId/settings/appearance";
export interface NavEntry { key: NavKey; label: string; to: NavPath }

/** My Business is for Owner/Admins and managers: the people who can see everyone in the business. */
export function canSeeBusiness(access: MembershipContext | null): boolean {
  return !!access && can(access, "employees.view_all");
}

/** My Team needs the team-wide plan: Resource Planning switched on and a role that sees everyone's allocations. */
export function canSeeTeam(access: MembershipContext | null): boolean {
  return !!access && can(access, "allocations.view_all") && can(access, "employees.view_all");
}

/**
 * Approvals is for Owner/Admins and for line managers. Being a line manager is not a role: the database says
 * whether the signed-in person currently has anyone to approve for (`approver`), and decides every item itself.
 */
export function canSeeApprovals(access: MembershipContext | null, approver: boolean): boolean {
  return !!access && access.status === "active" && access.tenantActive && (can(access, "hr.admin") || approver);
}

/** Home (My Day) is always first, then Notifications (named Approvals for people who decide them); My Team and My Business follow only for people allowed to open them. */
export function mainNav(access: MembershipContext | null, hasExports: boolean, approver = false): NavEntry[] {
  const items: NavEntry[] = [{ key: "home", label: "Home", to: "/t/$tenantId" }];
  // One destination for everyone: their own notifications, plus approvals for the people allowed to decide them.
  if (access && access.status === "active" && access.tenantActive) {
    items.push({ key: "approvals", label: canSeeApprovals(access, approver) ? "Approvals" : "Notifications", to: "/t/$tenantId/approvals" });
  }
  if (canSeeTeam(access)) items.push({ key: "team", label: "My Team", to: "/t/$tenantId/team" });
  if (canSeeBusiness(access)) items.push({ key: "overview", label: "My Business", to: "/t/$tenantId/overview" });
  if (!access) return items;
  const active = access.status === "active" && access.tenantActive;
  if (active) items.push({ key: "people", label: can(access, "employees.view_all") ? "People" : "My hours", to: "/t/$tenantId/people" });
  if (can(access, "projects.view_allocated")) items.push({ key: "projects", label: "Projects", to: "/t/$tenantId/projects" });
  if (can(access, "allocations.view_own")) items.push({ key: "planner", label: can(access, "allocations.view_all") ? "Planner" : "My work", to: "/t/$tenantId/planner" });
  if (can(access, "time.own")) items.push({ key: "time", label: "Time", to: "/t/$tenantId/time" });
  if (can(access, "clients.view")) items.push({ key: "clients", label: "Clients", to: "/t/$tenantId/clients" });
  if (hasExports) items.push({ key: "exports", label: "Exports", to: "/t/$tenantId/exports" });
  if (can(access, "tenant.users.manage")) items.push({ key: "settings", label: "Settings", to: "/t/$tenantId/settings/users" });
  else if (active) items.push({ key: "settings", label: "Settings", to: "/t/$tenantId/settings/appearance" });
  return items;
}

export type SettingsPath = "/t/$tenantId/settings/users" | "/t/$tenantId/settings/modules" | "/t/$tenantId/settings/calendar" | "/t/$tenantId/settings/branding" | "/t/$tenantId/settings/templates" | "/t/$tenantId/settings/dashboard" | "/t/$tenantId/settings/appearance";

/** Settings pages; each appears only to people allowed to use it. */
export function settingsNav(access: MembershipContext | null): { to: SettingsPath; label: string }[] {
  const admin = access ? can(access, "tenant.settings.manage") : false;
  const projects = admin && !!access?.enabledModules.has("clients_projects");
  return [
    ...(admin ? [{ to: "/t/$tenantId/settings/users" as const, label: "Users" }, { to: "/t/$tenantId/settings/branding" as const, label: "Business branding" }] : []),
    ...(projects ? [{ to: "/t/$tenantId/settings/templates" as const, label: "Project templates" }, { to: "/t/$tenantId/settings/dashboard" as const, label: "Dashboard" }] : []),
    ...(admin ? [{ to: "/t/$tenantId/settings/calendar" as const, label: "Working calendar" }, { to: "/t/$tenantId/settings/modules" as const, label: "Modules" }] : []),
    { to: "/t/$tenantId/settings/appearance", label: "My appearance" },
  ];
}

export type TimeView = "approvals" | "worklog" | "hours";

/** Time sections. The hours review mirrors the database: commercial access on top of the worklog. */
export function timeNav(access: MembershipContext | null): { view: TimeView | undefined; label: string }[] {
  if (!access || !can(access, "time.own")) return [];
  return [
    { view: undefined, label: "My week" },
    ...(can(access, "time.approve") ? [{ view: "approvals" as const, label: "Approvals" }] : []),
    ...(can(access, "time.worklog") ? [{ view: "worklog" as const, label: "Client worklog" }] : []),
    ...(can(access, "commercial.view") && can(access, "time.worklog") ? [{ view: "hours" as const, label: "Project hours" }] : []),
  ];
}
