import { describe, expect, it } from "vitest";
import { activeTab, areaOf, areaTabs, backLink, canSeeApprovals, canSeeBusiness, canSeeOpportunities, canSeeTeam, mainNav, projectTools, settingsNav, timeNav, type Area, type TabFlags } from "./navigation";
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
  it("gives a director six areas and River, and nothing else", () => {
    expect(labels(ctx("owner_admin"))).toEqual(["Home", "Projects", "Resources", "River", "People", "My Space", "Business"]);
  });
  it("gives managers the same areas, with only their assigned projects; Business stays because My Business is already theirs", () => {
    expect(labels(ctx("resource_manager"))).toEqual(["Home", "My Projects", "Resources", "River", "People", "My Space", "Business"]);
  });
  it("gives an employee only their own areas", () => {
    expect(labels(ctx("employee"))).toEqual(["Home", "My Projects", "My Work", "River", "My Space"]);
    expect(canSeeBusiness(ctx("employee"))).toBe(false);
    expect(canSeeTeam(ctx("employee"))).toBe(false);
  });
  it("adds My Team for an employee only when the database says they manage someone", () => {
    expect(labels(ctx("employee"), true)).toEqual(["Home", "My Projects", "My Work", "River", "My Team", "My Space"]);
  });
  it("drops areas whose module is switched off", () => {
    expect(labels(ctx("owner_admin", ["clients_projects"]))).toEqual(["Home", "Projects", "River", "People", "My Space", "Business"]);
    expect(labels(ctx("employee", ["timesheets"]))).toEqual(["Home", "My Work", "My Space"]);
    expect(mainNav(ctx("employee", ["timesheets"])).find((i) => i.key === "resources")?.to).toBe("/t/$tenantId/time");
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
    expect(tools(ctx("owner_admin"))).toEqual(["Pipeline totals and follow-ups", "Clients", "Client onboarding", "Approval & signing", "Workload forecast", "Commission benchmark"]);
    expect(tools(ctx("resource_manager"))).toEqual(["Clients"]);
    // The pipeline is for Owner/Admins only, even when a manager has commercial access.
    expect(tools(ctx("resource_manager", ALL, true))).toEqual(["Clients"]);
    expect(canSeeOpportunities(ctx("resource_manager", ALL, true))).toBe(false);
    expect(canSeeOpportunities(ctx("owner_admin"))).toBe(true);
    expect(tools(ctx("employee"))).toEqual([]);
    expect(tools(ctx("owner_admin", ["clients_projects"]))).toEqual(["Clients"]);
    expect(projectTools(null)).toEqual([]);
    // Programme Integrity is no longer a project tool: it has its own menu item.
    const withProgrammes: ModuleId[] = [...ALL, "programmes"];
    for (const r of ["owner_admin", "resource_manager", "employee"] as const) expect(tools(ctx(r, withProgrammes))).not.toContain("Programme integrity check");
  });
  it("gives Programme Integrity its own menu item, following the Programmes module for every role", () => {
    const withProgrammes: ModuleId[] = [...ALL, "programmes"];
    const entry = (c: MembershipContext | null) => mainNav(c).find((i) => i.key === "integrity");
    for (const r of ["owner_admin", "resource_manager", "employee"] as const) {
      expect(entry(ctx(r, withProgrammes))).toEqual({ key: "integrity", label: "Programme Integrity", to: "/t/$tenantId/integrity" });
      expect(entry(ctx(r))).toBeUndefined();
      expect(entry(ctx(r, ["programmes"]))).toBeUndefined();
      expect(entry({ ...ctx(r, withProgrammes), status: "suspended" })).toBeUndefined();
      expect(entry({ ...ctx(r, withProgrammes), tenantActive: false })).toBeUndefined();
    }
    expect(entry(null)).toBeUndefined();
    const o = ctx("owner_admin", withProgrammes);
    expect(mainNav(o).map((i) => i.key)).toEqual(["home", "projects", "resources", "integrity", "river", "people", "space", "business"]);
    // It is its own area with no way "back" to the register: it does not depend on a project.
    expect(areaOf("/integrity", o)).toBe("integrity");
    expect(backLink("/integrity")).toBeNull();
  });
  it("groups planner, team workload and timesheets under Resources", () => {
    expect(tabs("resources", ctx("owner_admin"), { hasExports: true })).toEqual(["Planner", "Team workload", "Timesheets"]);
    expect(tabs("resources", ctx("employee"))).toEqual(["My plan", "Timesheets"]);
    expect(tabs("resources", ctx("employee"), { hasExports: true })).toEqual(["My plan", "Timesheets", "Exports"]);
  });
  it("shows team pages only when the database has something for this person", () => {
    expect(tabs("people", ctx("owner_admin"), { training: true, starters: true })).toEqual(["Directory", "Leave & absence", "Training", "Onboarding", "Performance", "Documents"]);
    expect(tabs("people", ctx("resource_manager"))).toEqual(["Directory", "Leave & absence"]);
    expect(tabs("people", ctx("employee"), { approver: true, training: true })).toEqual(["My record", "Leave & absence", "Training", "Performance"]);
    expect(tabs("people", ctx("employee"))).toEqual(["My record", "Leave & absence"]);
  });
  it("keeps finance and exports under Business, and settings out of the menu", () => {
    expect(tabs("business", ctx("owner_admin"), { hasExports: true })).toEqual(["Overview", "Finance", "Exports"]);
    expect(tabs("business", ctx("resource_manager"))).toEqual(["Overview"]);
    expect(tabs("business", ctx("employee"), { hasExports: true })).toEqual([]);
    expect(tabs("settings", ctx("employee"))).toEqual(["All settings", "My appearance"]);
    expect(tabs("home", ctx("owner_admin"))).toEqual([]);
    expect(tabs("projects", null)).toEqual([]);
  });
  it("finds the area and the tab from an address, so deep links highlight the right place", () => {
    const o = ctx("owner_admin");
    expect(areaOf("", o)).toBe("home");
    expect(["/projects/abc", "/opportunities", "/clients/1", "/onboarding", "/signing"].map((p) => areaOf(p, o))).toEqual(["projects", "projects", "projects", "projects", "projects"]);
    expect(["/planner", "/team", "/time"].map((p) => areaOf(p, o))).toEqual(["resources", "resources", "resources"]);
    expect([areaOf("/people/me", o), areaOf("/people/abc", o), areaOf("/people/absence", o)]).toEqual(["space", "people", "people"]);
    expect([areaOf("/exports", o), areaOf("/exports", ctx("employee")), areaOf("/approvals", o), areaOf("/settings/users", o)]).toEqual(["business", "resources", "notifications", "settings"]);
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
    expect(backLink("/opportunities/abc/proposal")).toMatchObject({ label: "the enquiry", enquiryId: "abc" });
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
    expect(settingsNav(ctx("owner_admin")).map((s) => s.label)).toEqual(["Users", "Business branding", "Project templates", "Dashboard", "Project numbering", "Working calendar", "Modules", "Commission settings", "Xero", "My appearance"]);
    expect(settingsNav(ctx("owner_admin", [])).map((s) => s.label)).toEqual(["Users", "Business branding", "Working calendar", "Modules", "My appearance"]);
    expect(settingsNav(ctx("resource_manager")).map((s) => s.label)).toEqual(["My appearance"]);
    expect(settingsNav(ctx("employee")).map((s) => s.label)).toEqual(["My appearance"]);
  });
  it("limits Time sections by role and the commercial grant", () => {
    expect(timeNav(ctx("owner_admin")).map((t) => t.label)).toEqual(["My week", "Expenses", "Approvals", "Client worklog", "Project hours", "Client approval"]);
    expect(timeNav(ctx("resource_manager")).map((t) => t.label)).toEqual(["My week", "Expenses", "Client worklog", "Client approval"]);
    expect(timeNav(ctx("resource_manager", ALL, true)).map((t) => t.label)).toEqual(["My week", "Expenses", "Client worklog", "Project hours", "Client approval"]);
    expect(timeNav(ctx("employee")).map((t) => t.label)).toEqual(["My week", "Expenses"]);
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
