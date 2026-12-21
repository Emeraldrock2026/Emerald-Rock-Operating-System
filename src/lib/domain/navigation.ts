import { can, type MembershipContext } from "./permissions";

/**
 * The single tenant navigation. Only areas that exist, are switched on and are permitted appear;
 * the database remains the source of truth for the data behind each one.
 */
export type NavKey = "home" | "approvals" | "team" | "overview" | "space" | "diary" | "people" | "projects" | "planner" | "time" | "clients" | "exports" | "settings";
export type NavPath =
  | "/t/$tenantId" | "/t/$tenantId/approvals" | "/t/$tenantId/team" | "/t/$tenantId/overview" | "/t/$tenantId/people" | "/t/$tenantId/projects" | "/t/$tenantId/planner"
  | "/t/$tenantId/time" | "/t/$tenantId/finance" | "/t/$tenantId/opportunities" | "/t/$tenantId/clients" | "/t/$tenantId/exports" | "/t/$tenantId/settings" | "/t/$tenantId/people/me";
/** `section` opens one section of a page that keeps its sections in the address. */
export interface NavEntry { key: NavKey; label: string; to: NavPath; section?: string }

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
  // The employee dashboard: today, the week ahead, action items and the person's own records.
  if (access && can(access, "hr.own")) items.push({ key: "space", label: "My Space", to: "/t/$tenantId/people/me" });
  if (!access) return items;
  const active = access.status === "active" && access.tenantActive;
  // Day-to-day work, in the order people reach for it: own diary, projects, plan, time, then people and clients.
  if (can(access, "hr.own")) items.push({ key: "diary", label: "Diary", to: "/t/$tenantId/people/me", section: "diary" });
  if (can(access, "projects.view_allocated")) items.push({ key: "projects", label: "Projects", to: "/t/$tenantId/projects" });
  if (can(access, "allocations.view_own")) items.push({ key: "planner", label: can(access, "allocations.view_all") ? "Planner" : "My work", to: "/t/$tenantId/planner" });
  if (can(access, "time.own")) items.push({ key: "time", label: "Timesheets", to: "/t/$tenantId/time" });
  if (active) items.push({ key: "people", label: can(access, "employees.view_all") ? "People" : "My hours", to: "/t/$tenantId/people" });
  if (can(access, "clients.view")) items.push({ key: "clients", label: "Clients", to: "/t/$tenantId/clients" });
  if (hasExports) items.push({ key: "exports", label: "Exports", to: "/t/$tenantId/exports" });
  // Settings opens its own hub, which lists only the settings pages this person may use.
  if (active) items.push({ key: "settings", label: "Settings", to: "/t/$tenantId/settings" });
  return items;
}

export type SettingsPath = "/t/$tenantId/settings/users" | "/t/$tenantId/settings/modules" | "/t/$tenantId/settings/calendar" | "/t/$tenantId/settings/branding" | "/t/$tenantId/settings/templates" | "/t/$tenantId/settings/dashboard" | "/t/$tenantId/settings/numbering" | "/t/$tenantId/settings/xero" | "/t/$tenantId/settings/appearance";

/** Settings pages; each appears only to people allowed to use it. */
export function settingsNav(access: MembershipContext | null): { to: SettingsPath; label: string; about: string }[] {
  const admin = access ? can(access, "tenant.settings.manage") : false;
  const projects = admin && !!access?.enabledModules.has("clients_projects");
  return [
    ...(admin ? [{ to: "/t/$tenantId/settings/users" as const, label: "Users", about: "Invite people and set their role and access in this business." }, { to: "/t/$tenantId/settings/branding" as const, label: "Business branding", about: "Set the name, logos and colours people see in this business." }] : []),
    ...(projects ? [{ to: "/t/$tenantId/settings/templates" as const, label: "Project templates", about: "Choose which project modules new projects start with." }, { to: "/t/$tenantId/settings/dashboard" as const, label: "Dashboard", about: "Set how project dashboards count and show their figures." },
      { to: "/t/$tenantId/settings/numbering" as const, label: "Project numbering", about: "Review the number register and confirm the next project number." }] : []),
    ...(admin ? [{ to: "/t/$tenantId/settings/calendar" as const, label: "Working calendar", about: "Bank holidays and company shutdowns that close the business." }, { to: "/t/$tenantId/settings/modules" as const, label: "Modules", about: "See which modules are switched on for this business." }] : []),
    ...(canSeeFinance(access) ? [{ to: "/t/$tenantId/settings/xero" as const, label: "Xero", about: "Connect this business to its Xero organisation, read-only." }] : []),
    { to: "/t/$tenantId/settings/appearance", label: "My appearance", about: "Choose light or dark for yourself." },
  ];
}

export type TimeView = "approvals" | "worklog" | "hours" | "expenses" | "client";

/** Time sections. The hours review mirrors the database: commercial access on top of the worklog. */
export function timeNav(access: MembershipContext | null): { view: TimeView | undefined; label: string }[] {
  if (!access || !can(access, "time.own")) return [];
  return [
    { view: undefined, label: "My week" },
    { view: "expenses" as const, label: "Expenses" },
    ...(can(access, "time.approve") ? [{ view: "approvals" as const, label: "Approvals" }] : []),
    ...(can(access, "time.worklog") ? [{ view: "worklog" as const, label: "Client worklog" }] : []),
    ...(can(access, "commercial.view") && can(access, "time.worklog") ? [{ view: "hours" as const, label: "Project hours" }] : []),
    // Mirrors can_manage_project for managers; a project admin who is not a manager is still let in by the database.
    ...(can(access, "time.worklog") && can(access, "projects.manage") ? [{ view: "client" as const, label: "Client approval" }] : []),
  ];
}

export type FinanceView = "rates" | "utilisation" | "forecast" | "invoices" | "cash" | "xero" | "billing" | "profit" | "fees" | "dashboard";

/**
 * Finance sits under My Business. It mirrors the database gate `finance_admin()`: an active Owner/Admin with the
 * Commercial module on. A Resource Manager with commercial access keeps fees and budgets elsewhere but never Finance.
 */
export function canSeeFinance(access: MembershipContext | null): boolean {
  return !!access && can(access, "finance.manage");
}

export function financeNav(access: MembershipContext | null): { view: FinanceView | undefined; label: string }[] {
  if (!canSeeFinance(access)) return [];
  return [
    { view: undefined, label: "Project fee performance" },
    { view: "dashboard", label: "Project financials and WIP" },
    { view: "utilisation", label: "Utilisation" },
    { view: "forecast", label: "Forecast" },
    { view: "fees", label: "Fees and variations" },
    { view: "billing", label: "Billing and bulk invoices" },
    { view: "invoices", label: "Invoice preparation" },
    { view: "profit", label: "Project profitability" },
    { view: "cash", label: "Cash flow and payments" },
    { view: "xero", label: "Xero reconciliation" },
    { view: "rates", label: "Rates and costs" },
  ];
}

/**
 * Opportunities sit under My Business. Mirrors the database gate `bd_access()`: an active Owner/Admin, or a Resource
 * Manager granted commercial access, with both Clients & Projects and Commercial switched on.
 */
export function canSeeOpportunities(access: MembershipContext | null): boolean {
  return !!access && can(access, "commercial.edit") && can(access, "clients.view");
}
