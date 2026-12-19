import { describe, expect, it } from "vitest";
import { mainNav, settingsNav, timeNav } from "./navigation";
import type { MembershipContext, TenantRole } from "./permissions";
import type { ModuleId } from "./modules";

const ALL: ModuleId[] = ["clients_projects", "resource_planning", "commercial", "timesheets"];
const ctx = (role: TenantRole, modules: ModuleId[] = ALL, commercialAccess = role === "owner_admin"): MembershipContext =>
  ({ role, status: "active", commercialAccess, tenantActive: true, enabledModules: new Set(modules) });
const labels = (c: MembershipContext | null, exportsOn = true) => mainNav(c, exportsOn).map((i) => i.label);

describe("Main navigation", () => {
  it("always pins Home first and keeps Overview for everyone", () => {
    for (const role of ["owner_admin", "resource_manager", "employee"] as const) {
      expect(labels(ctx(role)).slice(0, 2)).toEqual(["Home", "Overview"]);
      expect(labels(ctx(role, [])).slice(0, 2)).toEqual(["Home", "Overview"]);
    }
    expect(labels(null, false)).toEqual(["Home", "Overview"]);
  });
  it("keeps every previous destination for an Owner/Admin", () => {
    expect(labels(ctx("owner_admin"))).toEqual(["Home", "Overview", "People", "Projects", "Planner", "Time", "Clients", "Exports", "Settings"]);
    expect(mainNav(ctx("owner_admin"), true).at(-1)?.to).toBe("/t/$tenantId/settings/users");
  });
  it("shows an employee only their own areas", () => {
    expect(labels(ctx("employee"))).toEqual(["Home", "Overview", "My hours", "Projects", "My work", "Time", "Exports", "Settings"]);
    expect(mainNav(ctx("employee"), true).at(-1)?.to).toBe("/t/$tenantId/settings/appearance");
  });
  it("drops areas whose module is switched off", () => {
    expect(labels(ctx("owner_admin", ["clients_projects"]), false)).toEqual(["Home", "Overview", "People", "Projects", "Clients", "Settings"]);
  });
});

describe("Settings and Time submenus", () => {
  it("gives admins every settings page and everyone else only their appearance", () => {
    expect(settingsNav(ctx("owner_admin")).map((s) => s.label)).toEqual(["Users", "Business branding", "Project templates", "Dashboard", "My appearance"]);
    expect(settingsNav(ctx("owner_admin", [])).map((s) => s.label)).toEqual(["Users", "Business branding", "My appearance"]);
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
