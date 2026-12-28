import { describe, expect, it } from "vitest";
import { activeTab, areaOf, areaTabs, backLink, canSeeApprovals, canSeeBusiness, canSeeOpportunities, canSeeTeam, mainNav, NAV_GROUPS, projectTools, settingsNav, timeNav, type Area, type TabFlags } from "./navigation";
import { can, type MembershipContext, type TenantRole } from "./permissions";
import type { ModuleId } from "./modules";

const ALL: ModuleId[] = ["clients_projects", "resource_planning", "commercial", "timesheets"];
const ctx = (role: TenantRole, modules: ModuleId[] = ALL, commercialAccess = role === "owner_admin"): MembershipContext =>
  ({ role, status: "active", commercialAccess, tenantActive: true, enabledModules: new Set(modules) });
const labels = (c: MembershipContext | null, approver = false) => mainNav(c, approver).map((i) => i.label);
const tabs = (area: Area, c: MembershipContext | null, flags: TabFlags = {}) => areaTabs(area, c, flags).map((t) => t.label);

describe("Primary menu", () => {
  it("always pins Home first, for every role and with nothing switched on", () => {
    for (const role of ["owner_admin", "resource_manager", "employee"] as const) {
      expect(labels(ctx(role))[0]).toBe("Home");
      expect(labels(ctx(role, []))[0]).toBe("Home");
    }
    expect(labels(null)).toEqual(["Home"]);
  });
  it("gives a director every area in lifecycle order, with Settings last", () => {
    expect(labels(ctx("owner_admin"))).toEqual(["Home", "Opportunities", "Projects", "Resources", "Plan", "Time", "Finance", "People", "Library", "My Space", "Settings"]);
    expect(labels(ctx("owner_admin", [...ALL, "programmes"]))).toEqual(["Home", "Opportunities", "Projects", "Resources", "Plan", "PlanSure", "Time", "Finance", "People", "Library", "My Space", "Settings"]);
    expect(mainNav(ctx("owner_admin")).find((i) => i.key === "business")?.to).toBe("/t/$tenantId/finance");
    // River is never a menu item: it floats beside the page for the people its own gate allows.
    expect(mainNav(ctx("owner_admin")).some((i) => i.label === "River")).toBe(false);
    expect(NAV_GROUPS.flat()).not.toContain("settings");
  });
  it("gives managers the same areas, with only their assigned projects; Business stays because My Business is already theirs", () => {
    expect(labels(ctx("resource_manager"))).toEqual(["Home", "My Projects", "Resources", "Plan", "Time", "Business", "People", "Library", "My Space", "Settings"]);
    // A title or commercial grant never adds the pipeline or Finance: only the database gates do.
    expect(labels(ctx("resource_manager", ALL, true))).toEqual(["Home", "My Projects", "Resources", "Plan", "Time", "Business", "People", "Library", "My Space", "Settings"]);
    expect(mainNav(ctx("resource_manager")).find((i) => i.key === "business")?.to).toBe("/t/$tenantId/overview");
  });
  it("gives an employee only their own areas", () => {
    expect(labels(ctx("employee"))).toEqual(["Home", "My Projects", "My Work", "Plan", "Time", "Library", "My Space", "Settings"]);
    expect(canSeeBusiness(ctx("employee"))).toBe(false);
    expect(canSeeTeam(ctx("employee"))).toBe(false);
  });
  it("adds My Team for an employee only when the database says they manage someone", () => {
    expect(labels(ctx("employee"), true)).toEqual(["Home", "My Projects", "My Work", "Plan", "Time", "My Team", "Library", "My Space", "Settings"]);
  });
  it("drops areas whose module is switched off", () => {
    expect(labels(ctx("owner_admin", ["clients_projects"]))).toEqual(["Home", "Projects", "Plan", "Business", "People", "Library", "My Space", "Settings"]);
    expect(labels(ctx("employee", ["timesheets"]))).toEqual(["Home", "Time", "Library", "My Space", "Settings"]);
    expect(mainNav(ctx("employee", ["timesheets"])).find((i) => i.key === "time")?.to).toBe("/t/$tenantId/time");
    expect(canSeeTeam(ctx("resource_manager", ["clients_projects", "timesheets"]))).toBe(false);
  });
  it("gives a suspended business or membership nothing beyond Home", () => {
    expect(labels({ ...ctx("owner_admin"), status: "suspended" })).toEqual(["Home"]);
    expect(labels({ ...ctx("owner_admin"), tenantActive: false })).toEqual(["Home"]);
    expect(canSeeBusiness({ ...ctx("owner_admin"), status: "suspended" })).toBe(false);
  });
});

describe("Area tabs", () => {
  it("gives Projects no competing tab strip: the register stands alone and the other tools sit behind More", () => {
    for (const c of [ctx("owner_admin"), ctx("resource_manager"), ctx("employee")]) expect(tabs("projects", c)).toEqual([]);
    const tools = (c: MembershipContext) => projectTools(c).map((t) => t.label);
    expect(tools(ctx("owner_admin"))).toEqual(["Pipeline Totals And Follow-ups", "Clients", "Client Onboarding", "Approval & Signing", "Workload Forecast", "Commission Benchmark"]);
    expect(tools(ctx("resource_manager"))).toEqual(["Clients"]);
    // The pipeline is for Owner/Admins only, even when a manager has commercial access.
    expect(tools(ctx("resource_manager", ALL, true))).toEqual(["Clients"]);
    expect(canSeeOpportunities(ctx("resource_manager", ALL, true))).toBe(false);
    expect(canSeeOpportunities(ctx("owner_admin"))).toBe(true);
    expect(tools(ctx("employee"))).toEqual([]);
    expect(tools(ctx("owner_admin", ["clients_projects"]))).toEqual(["Clients"]);
    expect(projectTools(null)).toEqual([]);
    // PlanSure (programme integrity) is no longer a project tool: it has its own menu item.
    const withProgrammes: ModuleId[] = [...ALL, "programmes"];
    for (const r of ["owner_admin", "resource_manager", "employee"] as const) expect(tools(ctx(r, withProgrammes))).not.toContain("Programme integrity check");
  });
  it("gives PlanSure its own menu item, following the Programmes module for every role", () => {
    const withProgrammes: ModuleId[] = [...ALL, "programmes"];
    const entry = (c: MembershipContext | null) => mainNav(c).find((i) => i.key === "integrity");
    for (const r of ["owner_admin", "resource_manager", "employee"] as const) {
      expect(entry(ctx(r, withProgrammes))).toEqual({ key: "integrity", label: "PlanSure", to: "/t/$tenantId/integrity" });
      expect(entry(ctx(r))).toBeUndefined();
      expect(entry(ctx(r, ["programmes"]))).toBeUndefined();
      expect(entry({ ...ctx(r, withProgrammes), status: "suspended" })).toBeUndefined();
      expect(entry({ ...ctx(r, withProgrammes), tenantActive: false })).toBeUndefined();
    }
    expect(entry(null)).toBeUndefined();
    const o = ctx("owner_admin", withProgrammes);
    expect(mainNav(o).map((i) => i.key)).toEqual(["home", "opportunities", "projects", "resources", "plan", "integrity", "time", "business", "people", "library", "space", "settings"]);
    // It is its own area with no way "back" to the register: it does not depend on a project.
    expect(areaOf("/integrity", o)).toBe("integrity");
    expect(backLink("/integrity")).toBeNull();
  });
  it("groups planner and team workload under Resources, and timesheets with a person's own exports under Time", () => {
    expect(tabs("resources", ctx("owner_admin"), { hasExports: true })).toEqual(["Planner", "Team Workload"]);
    expect(tabs("resources", ctx("employee"))).toEqual(["My Plan"]);
    expect(tabs("time", ctx("owner_admin"), { hasExports: true })).toEqual(["Timesheets"]);
    expect(tabs("time", ctx("employee"), { hasExports: true })).toEqual(["Timesheets", "Exports"]);
    expect(tabs("time", ctx("owner_admin", ["clients_projects"]))).toEqual([]);
  });
  it("gives the pipeline its own tabs only to the people the database lets into it", () => {
    expect(tabs("opportunities", ctx("owner_admin"))).toEqual(["Pipeline", "Client Onboarding", "Approval & Signing", "Workload Forecast", "Commission Benchmark"]);
    expect(tabs("opportunities", ctx("resource_manager", ALL, true))).toEqual([]);
    expect(tabs("opportunities", ctx("employee"))).toEqual([]);
    expect(activeTab(areaTabs("opportunities", ctx("owner_admin")), "/opportunities/forecast")?.label).toBe("Workload Forecast");
  });
  it("gives a current line manager the scoped My Team link without changing approval permissions", () => {
    expect(tabs("resources", ctx("employee"), { teamReports: true })).toEqual(["My Plan", "My Team"]);
    expect(tabs("resources", ctx("employee"), { approver: true })).toEqual(["My Plan"]);
  });
  it("shows team pages only when the database has something for this person", () => {
    expect(tabs("people", ctx("owner_admin"), { training: true, starters: true })).toEqual(["Directory", "Leave & Absence", "Training", "Recruitment", "Onboarding", "Performance", "Documents"]);
    expect(tabs("people", ctx("resource_manager"))).toEqual(["Directory", "Leave & Absence"]);
    expect(tabs("people", ctx("employee"), { approver: true, training: true })).toEqual(["My Record", "Leave & Absence", "Training", "Performance"]);
    expect(tabs("people", ctx("employee"))).toEqual(["My Record", "Leave & Absence"]);
  });
  it("keeps finance and exports under Business, and settings out of the menu", () => {
    expect(tabs("business", ctx("owner_admin"), { hasExports: true })).toEqual(["Overview", "Finance", "Exports"]);
    expect(tabs("business", ctx("resource_manager"))).toEqual(["Overview"]);
    expect(tabs("business", ctx("employee"), { hasExports: true })).toEqual([]);
    expect(tabs("settings", ctx("employee"))).toEqual(["All Settings", "My Appearance"]);
    expect(tabs("home", ctx("owner_admin"))).toEqual([]);
    expect(tabs("projects", null)).toEqual([]);
  });
  it("finds the area and the tab from an address, so deep links highlight the right place", () => {
    const o = ctx("owner_admin");
    expect(areaOf("", o)).toBe("home");
    expect(["/projects/abc", "/opportunities", "/clients/1", "/onboarding", "/signing"].map((p) => areaOf(p, o))).toEqual(["projects", "opportunities", "projects", "opportunities", "opportunities"]);
    expect(["/opportunities", "/onboarding", "/benchmark"].map((p) => areaOf(p, ctx("resource_manager", ALL, true)))).toEqual(["projects", "projects", "projects"]);
    expect(["/planner", "/team", "/time"].map((p) => areaOf(p, o))).toEqual(["resources", "resources", "time"]);
    expect([areaOf("/people/me", o), areaOf("/people/abc", o), areaOf("/people/absence", o)]).toEqual(["space", "people", "people"]);
    expect([areaOf("/exports", o), areaOf("/exports", ctx("employee")), areaOf("/approvals", o), areaOf("/settings/users", o)]).toEqual(["business", "time", "notifications", "settings"]);
    const t = areaTabs("projects", o);
    expect(activeTab(t, "/projects/abc")).toBeNull();
    expect(activeTab(areaTabs("people", o), "/people/abc")?.label).toBe("Directory");
    expect(activeTab(t, "/planner")).toBeNull();
  });
  it("offers a way back only from a record opened out of a list", () => {
    expect(backLink("/projects/abc")?.label).toBe("Project Register");
    expect(backLink("/clients/abc")?.to).toBe("/t/$tenantId/clients");
    // Every tool opened from the register, and every enquiry, leads back to the register; a proposal leads back to its enquiry.
    expect(["/opportunities", "/opportunities/forecast", "/opportunities/abc", "/clients", "/onboarding", "/signing"].map((p) => backLink(p)?.label)).toEqual(Array(6).fill("Project Register"));
    expect(backLink("/opportunities/abc/proposal")).toMatchObject({ label: "The Enquiry", enquiryId: "abc" });
    expect(backLink("/people/abc")?.label).toBe("People");
    expect(["/projects", "/people/me", "/people/absence", ""].map(backLink)).toEqual([null, null, null, null]);
  });
});

describe("Director-controlled project access", () => {
  it("lets only an Owner/Admin see every project, create projects and decide project teams", () => {
    for (const p of ["projects.view_all", "projects.assign"] as const) {
      expect(can(ctx("owner_admin"), p)).toBe(true);
      expect(can(ctx("resource_manager", ALL, true), p)).toBe(false);
      expect(can(ctx("employee"), p)).toBe(false);
    }
    // A manager keeps their duties on the projects they are given.
    expect(can(ctx("resource_manager"), "projects.manage")).toBe(true);
    expect(can({ ...ctx("owner_admin"), status: "suspended" }, "projects.assign")).toBe(false);
  });
});

describe("Settings hub", () => {
  it("describes every settings page it lists", () => {
    expect(settingsNav(ctx("owner_admin")).every((s) => s.about.length > 10)).toBe(true);
  });
});

describe("Settings and Time submenus", () => {
  it("gives admins every settings page and everyone else only their appearance", () => {
    expect(settingsNav(ctx("owner_admin")).map((s) => s.label)).toEqual(["Users", "Business Branding", "Project Templates", "Dashboard", "Project Numbering", "Working Calendar", "Development Pathway", "Modules", "Commission Settings", "Xero", "My Appearance"]);
    expect(settingsNav(ctx("owner_admin", [])).map((s) => s.label)).toEqual(["Users", "Business Branding", "Working Calendar", "Development Pathway", "Modules", "My Appearance"]);
    expect(settingsNav(ctx("resource_manager")).map((s) => s.label)).toEqual(["My Appearance"]);
    expect(settingsNav(ctx("employee")).map((s) => s.label)).toEqual(["My Appearance"]);
  });
  it("limits Time sections by role and the commercial grant", () => {
    expect(timeNav(ctx("owner_admin")).map((t) => t.label)).toEqual(["My Week", "Expenses", "Approvals", "Client Worklog", "Project Hours", "Client Approval"]);
    expect(timeNav(ctx("resource_manager")).map((t) => t.label)).toEqual(["My Week", "Expenses", "Client Worklog", "Client Approval"]);
    expect(timeNav(ctx("resource_manager", ALL, true)).map((t) => t.label)).toEqual(["My Week", "Expenses", "Client Worklog", "Project Hours", "Client Approval"]);
    expect(timeNav(ctx("employee")).map((t) => t.label)).toEqual(["My Week", "Expenses"]);
    expect(timeNav(ctx("owner_admin", ["clients_projects", "commercial"]))).toEqual([]);
  });
});

describe("notifications and approvals", () => {
  it("live behind the bell, never in the menu, and are named Approvals only for people who decide them", () => {
    expect(labels(ctx("owner_admin"), true).some((l) => l === "Approvals" || l === "Notifications")).toBe(false);
    expect(canSeeApprovals(ctx("owner_admin"), false)).toBe(true);
    expect(canSeeApprovals(ctx("employee"), true)).toBe(true);
    expect(canSeeApprovals(ctx("employee"), false)).toBe(false);
    expect(canSeeApprovals(null, true)).toBe(false);
  });
});

describe("Our Space pages", () => {
  it("lead back to Home, and a discussion leads back to the forums", async () => {
    const { backLink } = await import("./navigation");
    expect(backLink("/day")).toEqual({ label: "Our Space", to: "/t/$tenantId" });
    expect(backLink("/news")?.label).toBe("Our Space");
    expect(backLink("/events")?.label).toBe("Our Space");
    expect(backLink("/forums")?.label).toBe("Our Space");
    expect(backLink("/forums/abc")).toEqual({ label: "Knowledge Forums", to: "/t/$tenantId/forums" });
    expect(backLink("")).toBeNull();
  });
});
