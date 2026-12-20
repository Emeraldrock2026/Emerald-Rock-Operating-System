import { describe, expect, it } from "vitest";
import { switchBlockedReason, type ModuleId } from "./modules";

const set = (...ids: ModuleId[]) => new Set<ModuleId>(ids);

describe("module switches", () => {
  it("blocks Resource Planning while Clients & Projects is off", () => {
    expect(switchBlockedReason("resource_planning", set())).toBe("Needs Clients & Projects switched on first.");
  });
  it("blocks Commercial while Clients & Projects is off", () => {
    expect(switchBlockedReason("commercial", set())).not.toBeNull();
  });
  it("blocks switching off Clients & Projects while dependants are on", () => {
    expect(switchBlockedReason("clients_projects", set("clients_projects", "resource_planning", "commercial"))).toBe(
      "Switch off Resource Planning and Commercial first.",
    );
  });
  it("allows switching on a module whose dependency is on", () => {
    expect(switchBlockedReason("commercial", set("clients_projects"))).toBeNull();
  });
});

describe("module catalogue matches what is built", () => {
  it("marks every module that has working pages as built", async () => {
    const { MODULES, PROJECT_MODULE_IDS } = await import("./modules");
    const { REGISTER_MODULES } = await import("./registers");
    const { REPORT_LABEL } = await import("./reports");
    const withPages = [...REGISTER_MODULES, ...Object.keys(REPORT_LABEL), "change_control", "photos", "documents", "drawings"];
    for (const id of withPages) expect(MODULES[id as keyof typeof MODULES].built, id).toBe(true);
    // Every project module in the catalogue has pages today, so none may claim otherwise.
    expect([...PROJECT_MODULE_IDS].sort()).toEqual([...new Set(withPages)].sort());
  });
});
