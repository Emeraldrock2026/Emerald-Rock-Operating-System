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
    expect(labels(ctx("owner_admin"))).toEqual(["Home", "Approvals", "My Team", "My Business", "People", "Projects", "Planner", "Time", "Clients", "Exports", "Settings"]);
    expect(mainNav(ctx("owner_admin"), true).at(-1)?.to).toBe("/t/$tenantId/settings/users");
    expect(mainNav(ctx("owner_admin"), true).find((i) => i.key === "overview")?.to).toBe("/t/$tenantId/overview");
  });
  it("gives managers My Team and My Business", () => {
    expect(labels(ctx("resource_manager")).slice(0, 3)).toEqual(["Home", "My Team", "My Business"]);
  });
  it("shows an employee only their own areas: no My Team, no My Business", () => {
    expect(labels(ctx("employee"))).toEqual(["Home", "My hours", "Projects", "My work", "Time", "Exports", "Settings"]);
    expect(mainNav(ctx("employee"), true).at(-1)?.to).toBe("/t/$tenantId/settings/appearance");
    expect(canSeeBusiness(ctx("employee"))).toBe(false);
    expect(canSeeTeam(ctx("employee"))).toBe(false);
  });
  it("drops areas whose module is switched off, My Team included", () => {
    expect(labels(ctx("owner_admin", ["clients_projects"]), false)).toEqual(["Home", "Approvals", "My Business", "People", "Projects", "Clients", "Settings"]);
    expect(canSeeTeam(ctx("resource_manager", ["clients_projects", "timesheets"]))).toBe(false);
  });
  it("gives nobody My Team or My Business in a suspended business or membership", () => {
    const suspended: MembershipContext = { ...ctx("owner_admin"), status: "suspended" };
    expect(canSeeBusiness(suspended)).toBe(false);
    expect(canSeeTeam({ ...ctx("owner_admin"), tenantActive: false })).toBe(false);
  });
});

describe("Settings and Time submenus", () => {
  it("gives admins every settings page and everyone else only their appearance", () => {
    expect(settingsNav(ctx("owner_admin")).map((s) => s.label)).toEqual(["Users", "Business branding", "Project templates", "Dashboard", "Working calendar", "Modules", "My appearance"]);
    expect(settingsNav(ctx("owner_admin", [])).map((s) => s.label)).toEqual(["Users", "Business branding", "Working calendar", "Modules", "My appearance"]);
    expect(settingsNav(ctx("resource_manager")).map((s) => s.label)).toEqual(["My appearance"]);
    expect(settingsNav(ctx("employee")).map((s) => s.label)).toEqual(["My appearance"]);
  });
  it("limits Time sections by role and the commercial grant", () => {
    expect(timeNav(ctx("owner_admin")).map((t) => t.label)).toEqual(["My week", "Approvals", "Client worklog", "Project hours"]);
    expect(timeNav(ctx("resource_manager")).map((t) => t.label)).toEqual(["My week", "Client worklog"]);
    expect(timeNav(ctx("resource_manager", ALL, true)).map((t) => t.label)).toEqual(["My week", "Client worklog", "Project hours"]);
    expect(timeNav(ctx("employee")).map((t) => t.label)).toEqual(["My week"]);
    expect(timeNav(ctx("owner_admin", ["clients_projects", "commercial"]))).toEqual([]);
  });
});

describe("approvals in the menu", () => {
  it("shows for Owner/Admins and for line managers only, straight after Home", () => {
    expect(mainNav(ctx("owner_admin"), true)[1]?.key).toBe("approvals");
    expect(mainNav(ctx("employee"), true).some((i) => i.key === "approvals")).toBe(false);
    expect(mainNav(ctx("resource_manager"), true).some((i) => i.key === "approvals")).toBe(false);
    expect(mainNav(ctx("employee"), true, true)[1]).toEqual({ key: "approvals", label: "Approvals", to: "/t/$tenantId/approvals" });
    expect(canSeeApprovals(null, true)).toBe(false);
  });
});
