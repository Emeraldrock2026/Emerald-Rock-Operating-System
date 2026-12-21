import { describe, expect, it } from "vitest";
import { canSeeApprovals, canSeeBusiness, canSeeTeam, mainNav, settingsNav, timeNav } from "./navigation";
import type { MembershipContext, TenantRole } from "./permissions";
import type { ModuleId } from "./modules";

const ALL: ModuleId[] = ["clients_projects", "resource_planning", "commercial", "timesheets"];
const ctx = (role: TenantRole, modules: ModuleId[] = ALL, commercialAccess = role === "owner_admin"): MembershipContext =>
  ({ role, status: "active", commercialAccess, tenantActive: true, enabledModules: new Set(modules) });
const labels = (c: MembershipContext | null, exportsOn = true) => mainNav(c, exportsOn).map((i) => i.label);

describe("Main navigation", () => {
  it("always pins Home first, for every role and with nothing switched on", () => {
    for (const role of ["owner_admin", "resource_manager", "employee"] as const) {
      expect(labels(ctx(role))[0]).toBe("Home");
      expect(labels(ctx(role, []))[0]).toBe("Home");
    }
    expect(labels(null, false)).toEqual(["Home"]);
  });
  it("keeps every destination for an Owner/Admin", () => {
    expect(labels(ctx("owner_admin"))).toEqual(["Home", "Approvals", "My Team", "My Business", "My Space", "Diary", "Projects", "Planner", "Timesheets", "People", "Clients", "Exports", "Settings"]);
    expect(mainNav(ctx("owner_admin"), true).at(-1)?.to).toBe("/t/$tenantId/settings");
    expect(mainNav(ctx("owner_admin"), true).find((i) => i.key === "overview")?.to).toBe("/t/$tenantId/overview");
  });
  it("gives managers My Team and My Business", () => {
    expect(labels(ctx("resource_manager")).slice(0, 4)).toEqual(["Home", "Notifications", "My Team", "My Business"]);
  });
  it("shows an employee only their own areas: no My Team, no My Business", () => {
    expect(labels(ctx("employee"))).toEqual(["Home", "Notifications", "My Space", "Diary", "Projects", "My work", "Timesheets", "My hours", "Exports", "Settings"]);
    expect(mainNav(ctx("employee"), true).at(-1)?.to).toBe("/t/$tenantId/settings");
    expect(canSeeBusiness(ctx("employee"))).toBe(false);
    expect(canSeeTeam(ctx("employee"))).toBe(false);
  });
  it("drops areas whose module is switched off, My Team included", () => {
    expect(labels(ctx("owner_admin", ["clients_projects"]), false)).toEqual(["Home", "Approvals", "My Business", "My Space", "Diary", "Projects", "People", "Clients", "Settings"]);
    expect(canSeeTeam(ctx("resource_manager", ["clients_projects", "timesheets"]))).toBe(false);
  });
  it("gives nobody My Team or My Business in a suspended business or membership", () => {
    const suspended: MembershipContext = { ...ctx("owner_admin"), status: "suspended" };
    expect(canSeeBusiness(suspended)).toBe(false);
    expect(canSeeTeam({ ...ctx("owner_admin"), tenantActive: false })).toBe(false);
  });
});

describe("Diary shortcut and Settings hub", () => {
  it("opens the person's own diary section, only for people with their own space", () => {
    expect(mainNav(ctx("employee"), true).find((i) => i.key === "diary")).toEqual({ key: "diary", label: "Diary", to: "/t/$tenantId/people/me", section: "diary" });
    expect(mainNav({ ...ctx("employee"), status: "suspended" }, true).some((i) => i.key === "diary" || i.key === "settings")).toBe(false);
  });
  it("describes every settings page it lists", () => {
    expect(settingsNav(ctx("owner_admin")).every((s) => s.about.length > 10)).toBe(true);
  });
});

describe("Settings and Time submenus", () => {
  it("gives admins every settings page and everyone else only their appearance", () => {
    expect(settingsNav(ctx("owner_admin")).map((s) => s.label)).toEqual(["Users", "Business branding", "Project templates", "Dashboard", "Project numbering", "Working calendar", "Modules", "Xero", "My appearance"]);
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

describe("notifications and approvals in the menu", () => {
  it("is one destination straight after Home, named Approvals only for people who decide them", () => {
    expect(mainNav(ctx("owner_admin"), true)[1]).toEqual({ key: "approvals", label: "Approvals", to: "/t/$tenantId/approvals" });
    expect(mainNav(ctx("employee"), true)[1]).toEqual({ key: "approvals", label: "Notifications", to: "/t/$tenantId/approvals" });
    expect(mainNav(ctx("resource_manager"), true)[1]?.label).toBe("Notifications");
    expect(mainNav(ctx("employee"), true, true)[1]?.label).toBe("Approvals");
    expect(mainNav(ctx("employee"), true).filter((i) => i.key === "approvals")).toHaveLength(1);
    expect(mainNav({ ...ctx("employee"), status: "suspended" }, true).some((i) => i.key === "approvals")).toBe(false);
    expect(canSeeApprovals(ctx("employee"), false)).toBe(false);
    expect(canSeeApprovals(null, true)).toBe(false);
  });
});
