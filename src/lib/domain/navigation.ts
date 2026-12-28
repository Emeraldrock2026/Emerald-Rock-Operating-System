import { can, type MembershipContext } from "./permissions";
import { canUsePlan } from "./plan/access";
import { canUseProgrammeIntegrity } from "./programme-integrity/access";
import type { RiverGate } from "./river/controls";
import { canUseRiver } from "./river/access";

/**
 * The single tenant navigation. Only areas that exist, are switched on and are permitted appear;
 * the database remains the source of truth for the data behind each one.
 */
export type NavKey = "home" | "projects" | "resources" | "plan" | "integrity" | "river" | "people" | "space" | "business";
export type NavPath =
  | "/t/$tenantId" | "/t/$tenantId/approvals" | "/t/$tenantId/team" | "/t/$tenantId/overview" | "/t/$tenantId/people" | "/t/$tenantId/projects" | "/t/$tenantId/planner"
  | "/t/$tenantId/time" | "/t/$tenantId/plan" | "/t/$tenantId/integrity" | "/t/$tenantId/river" | "/t/$tenantId/finance" | "/t/$tenantId/opportunities" | "/t/$tenantId/clients" | "/t/$tenantId/exports" | "/t/$tenantId/settings" | "/t/$tenantId/people/me";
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

/**
 * The short primary menu. Home is always first; each further area appears only when the person may open something in it.
 * Notifications and approvals live behind the bell, Settings in the account menu, and everything else is a tab inside its area.
 * `approver` comes from the database: being a line manager is not a role.
 */
export function mainNav(access: MembershipContext | null, approver = false, river?: RiverGate | null): NavEntry[] {
  const items: NavEntry[] = [{ key: "home", label: "Home", to: "/t/$tenantId" }];
  if (!access) return items;
  const everyone = can(access, "employees.view_all");
  if (can(access, "projects.view_allocated")) items.push({ key: "projects", label: can(access, "projects.view_all") ? "Projects" : "My Projects", to: "/t/$tenantId/projects" });
  if (can(access, "allocations.view_own")) items.push({ key: "resources", label: can(access, "allocations.view_all") ? "Resources" : "My Work", to: "/t/$tenantId/planner" });
  else if (can(access, "time.own")) items.push({ key: "resources", label: everyone ? "Resources" : "My Work", to: "/t/$tenantId/time" });
  // Plan: programmes for proposals and consultancy work, for every active member with Clients & Projects on.
  if (canUsePlan(access)) items.push({ key: "plan", label: "Plan", to: "/t/$tenantId/plan" });
  // Its own place in the menu: a standalone check of a programme file, following the Programmes module for every role.
  if (canUseProgrammeIntegrity(access)) items.push({ key: "integrity", label: "PlanSure", to: "/t/$tenantId/integrity" });
  // River, the read-only assistant: its own place in the menu for every active member with Projects on.
  if (canUseRiver(access, river)) items.push({ key: "river", label: "River", to: "/t/$tenantId/river" });
  const active = access.status === "active" && access.tenantActive;
  if (active && (everyone || approver)) items.push({ key: "people", label: everyone ? "People" : "My Team", to: "/t/$tenantId/people" });
  if (can(access, "hr.own")) items.push({ key: "space", label: "My Space", to: "/t/$tenantId/people/me" });
  if (canSeeBusiness(access)) items.push({ key: "business", label: "Business", to: "/t/$tenantId/overview" });
  return items;
}

/** The part of the app a page belongs to; it decides the highlighted menu item and the tabs above the page. */
export type Area = NavKey | "settings" | "notifications";
/** `path` is the address after the business, e.g. "/projects/123". */
export function areaOf(path: string, access: MembershipContext | null): Area {
  const first = path.split("/").filter(Boolean)[0] ?? "";
  const second = path.split("/").filter(Boolean)[1] ?? "";
  switch (first) {
    case "": return "home";
    case "projects": case "opportunities": case "clients": case "onboarding": case "signing": return "projects";
    case "planner": case "team": case "time": return "resources";
    case "plan": return "plan";
    case "integrity": return "integrity";
    case "river": return "river";
    case "people": return second === "me" ? "space" : "people";
    case "overview": case "finance": return "business";
    // Exports follow whoever may use them: a business tool for managers, part of their own work for everyone else.
    case "exports": return canSeeBusiness(access) ? "business" : "resources";
    case "settings": return "settings";
    case "approvals": return "notifications";
    default: return "home";
  }
}

export type TabPath = NavPath | SettingsPath | "/t/$tenantId/forums" | "/t/$tenantId/onboarding" | "/t/$tenantId/signing" | "/t/$tenantId/opportunities/forecast" | "/t/$tenantId/benchmark"
  | "/t/$tenantId/people/absence" | "/t/$tenantId/people/training" | "/t/$tenantId/people/onboarding" | "/t/$tenantId/people/performance" | "/t/$tenantId/people/documents";
export interface TabEntry { label: string; to: TabPath }
/** What only the database knows about this person: line-manager duties and which team pages have anything for them. */
export interface TabFlags { teamReports?: boolean; hasExports?: boolean; approver?: boolean; training?: boolean; starters?: boolean }

/** The tabs of an area: only pages that exist, are switched on and are permitted. Never a placeholder. */
export function areaTabs(area: Area, access: MembershipContext | null, flags: TabFlags = {}): TabEntry[] {
  if (!access) return [];
  const active = access.status === "active" && access.tenantActive;
  const everyone = can(access, "employees.view_all");
  const out: TabEntry[] = [];
  if (area === "projects") {
    // Projects is one register with no competing tabs; its other tools sit in the register's More menu (projectTools).
  } else if (area === "resources") {
    if (can(access, "allocations.view_own")) out.push({ label: can(access, "allocations.view_all") ? "Planner" : "My Plan", to: "/t/$tenantId/planner" });
    if (canSeeTeam(access)) out.push({ label: "Team Workload", to: "/t/$tenantId/team" });
    // A line manager who does not manage the plan gets the read-only view of their own reports only.
    else if (flags.teamReports && active) out.push({ label: "My Team", to: "/t/$tenantId/team" });
    if (can(access, "time.own")) out.push({ label: "Timesheets", to: "/t/$tenantId/time" });
    if (flags.hasExports && !canSeeBusiness(access)) out.push({ label: "Exports", to: "/t/$tenantId/exports" });
  } else if (area === "people" && active) {
    out.push({ label: everyone ? "Directory" : "My Record", to: "/t/$tenantId/people" });
    if (can(access, "hr.own") || can(access, "hr.admin")) out.push({ label: "Leave & Absence", to: "/t/$tenantId/people/absence" });
    if (flags.training) out.push({ label: "Training", to: "/t/$tenantId/people/training" });
    if (flags.starters) out.push({ label: "Onboarding", to: "/t/$tenantId/people/onboarding" });
    if (can(access, "hr.admin") || flags.approver) out.push({ label: "Performance", to: "/t/$tenantId/people/performance" });
    if (can(access, "hr.admin")) out.push({ label: "Documents", to: "/t/$tenantId/people/documents" });
  } else if (area === "business" && canSeeBusiness(access)) {
    out.push({ label: "Overview", to: "/t/$tenantId/overview" });
    if (canSeeFinance(access)) out.push({ label: "Finance", to: "/t/$tenantId/finance" });
    if (flags.hasExports) out.push({ label: "Exports", to: "/t/$tenantId/exports" });
  } else if (area === "settings" && active) {
    out.push({ label: "All Settings", to: "/t/$tenantId/settings" }, ...settingsNav(access).map((s) => ({ label: s.label, to: s.to })));
  }
  return out;
}

/**
 * The tools behind the Project Register's More menu: existing pages only, each shown only to people who may use it.
 * The pipeline tools mirror the database gate (Owner/Admin with Commercial on); clients follow the client directory right.
 */
export function projectTools(access: MembershipContext | null): TabEntry[] {
  if (!access) return [];
  const bd = canSeeOpportunities(access);
  return [
    ...(bd ? [{ label: "Pipeline Totals And Follow-ups", to: "/t/$tenantId/opportunities" as const }] : []),
    ...(can(access, "clients.view") ? [{ label: "Clients", to: "/t/$tenantId/clients" as const }] : []),
    ...(bd ? [{ label: "Client Onboarding", to: "/t/$tenantId/onboarding" as const }, { label: "Approval & Signing", to: "/t/$tenantId/signing" as const }, { label: "Workload Forecast", to: "/t/$tenantId/opportunities/forecast" as const }, { label: "Commission Benchmark", to: "/t/$tenantId/benchmark" as const }] : []),
  ];
}

const suffix = (to: string) => to.replace("/t/$tenantId", "");
/** The tab a page sits under: the longest tab address the page address starts with, so a project stays under the register. */
export function activeTab(tabs: readonly TabEntry[], path: string): TabEntry | null {
  let best: TabEntry | null = null;
  for (const t of tabs) {
    const s = suffix(t.to);
    if ((path === s || path.startsWith(`${s}/`)) && (!best || s.length > suffix(best.to).length)) best = t;
  }
  return best;
}

export interface BackEntry extends TabEntry { /** Set when "back" is the enquiry a proposal belongs to. */ enquiryId?: string }
/** Where "back" goes from a page opened out of the register or a list. Null on the register and other landing pages. */
export function backLink(path: string): BackEntry | null {
  const [first, second, third] = path.split("/").filter(Boolean);
  // Our Space pages lead back to Home; a discussion leads back to the forums.
  if (first === "forums") return second ? { label: "Knowledge Forums", to: "/t/$tenantId/forums" } : { label: "Our Space", to: "/t/$tenantId" };
  if (first === "day" || first === "news" || first === "events") return { label: "Our Space", to: "/t/$tenantId" };
  const register: BackEntry = { label: "Project Register", to: "/t/$tenantId/projects" };
  if (first === "projects" && second) return register;
  if (first === "clients") return second ? { label: "Clients", to: "/t/$tenantId/clients" } : register;
  if (first === "onboarding" || first === "signing" || first === "benchmark") return register;
  if (first === "opportunities") return second && second !== "forecast" && third === "proposal" ? { label: "The Enquiry", to: "/t/$tenantId/opportunities", enquiryId: second } : register;
  if (first === "people" && second && !["me", "absence", "training", "onboarding", "performance", "documents"].includes(second)) return { label: "People", to: "/t/$tenantId/people" };
  return null;
}

export type SettingsPath = "/t/$tenantId/settings/users" | "/t/$tenantId/settings/modules" | "/t/$tenantId/settings/calendar" | "/t/$tenantId/settings/pathway" | "/t/$tenantId/settings/branding" | "/t/$tenantId/settings/templates" | "/t/$tenantId/settings/dashboard" | "/t/$tenantId/settings/numbering" | "/t/$tenantId/settings/xero" | "/t/$tenantId/settings/appearance" | "/t/$tenantId/settings/commission";

/** Settings pages; each appears only to people allowed to use it. */
export function settingsNav(access: MembershipContext | null): { to: SettingsPath; label: string; about: string }[] {
  const admin = access ? can(access, "tenant.settings.manage") : false;
  const projects = admin && !!access?.enabledModules.has("clients_projects");
  return [
    ...(admin ? [{ to: "/t/$tenantId/settings/users" as const, label: "Users", about: "Invite people and set their role and access in this business." }, { to: "/t/$tenantId/settings/branding" as const, label: "Business Branding", about: "Set the name, logos and colours people see in this business." }] : []),
    ...(projects ? [{ to: "/t/$tenantId/settings/templates" as const, label: "Project Templates", about: "Choose which project modules new projects start with." }, { to: "/t/$tenantId/settings/dashboard" as const, label: "Dashboard", about: "Set how project dashboards count and show their figures." },
      { to: "/t/$tenantId/settings/numbering" as const, label: "Project Numbering", about: "Review the number register and confirm the next project number." }] : []),
    ...(admin ? [{ to: "/t/$tenantId/settings/calendar" as const, label: "Working Calendar", about: "Bank holidays and company shutdowns that close the business." }, { to: "/t/$tenantId/settings/pathway" as const, label: "Development Pathway", about: "Define career levels, their role and responsibilities, and each person's current level." }, { to: "/t/$tenantId/settings/modules" as const, label: "Modules", about: "See which modules are switched on for this business." }] : []),
    ...(canSeeOpportunities(access) ? [{ to: "/t/$tenantId/settings/commission" as const, label: "Commission Settings", about: "Rate card, commercial defaults, contract profiles, stage guidance and agreement text." }] : []),
    ...(canSeeFinance(access) ? [{ to: "/t/$tenantId/settings/xero" as const, label: "Xero", about: "Connect this business to its Xero organisation, read-only." }] : []),
    { to: "/t/$tenantId/settings/appearance", label: "My Appearance", about: "Choose light or dark for yourself." },
  ];
}

export type TimeView = "approvals" | "worklog" | "hours" | "expenses" | "client";

/** Time sections. The hours review mirrors the database: commercial access on top of the worklog. */
export function timeNav(access: MembershipContext | null): { view: TimeView | undefined; label: string }[] {
  if (!access || !can(access, "time.own")) return [];
  return [
    { view: undefined, label: "My Week" },
    { view: "expenses" as const, label: "Expenses" },
    ...(can(access, "time.approve") ? [{ view: "approvals" as const, label: "Approvals" }] : []),
    ...(can(access, "time.worklog") ? [{ view: "worklog" as const, label: "Client Worklog" }] : []),
    ...(can(access, "commercial.view") && can(access, "time.worklog") ? [{ view: "hours" as const, label: "Project Hours" }] : []),
    // Mirrors can_manage_project for managers; a project admin who is not a manager is still let in by the database.
    ...(can(access, "time.worklog") && can(access, "projects.manage") ? [{ view: "client" as const, label: "Client Approval" }] : []),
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
    { view: undefined, label: "Project Fee Performance" },
    { view: "dashboard", label: "Project Financials And WIP" },
    { view: "utilisation", label: "Utilisation" },
    { view: "forecast", label: "Forecast" },
    { view: "fees", label: "Fees And Variations" },
    { view: "billing", label: "Billing And Bulk Invoices" },
    { view: "invoices", label: "Invoice Preparation" },
    { view: "profit", label: "Project Profitability" },
    { view: "cash", label: "Cash Flow And Payments" },
    { view: "xero", label: "Xero Reconciliation" },
    { view: "rates", label: "Rates And Costs" },
  ];
}

/**
 * The pipeline, proposals, signing and workload forecast. Mirrors the database gate `bd_access()`: an active Owner/Admin
 * with both Clients & Projects and Commercial switched on. Never a manager, even with commercial access.
 */
export function canSeeOpportunities(access: MembershipContext | null): boolean {
  return !!access && access.role === "owner_admin" && can(access, "commercial.edit") && can(access, "clients.view");
}
