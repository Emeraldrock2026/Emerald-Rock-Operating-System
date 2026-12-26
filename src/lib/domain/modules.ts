/** Central catalogue of implemented, switchable modules. Identifiers are stable. */
const CP = ["clients_projects"] as const;
/**
 * kind "business" modules work across the business; kind "project" modules are chosen per project
 * from those the platform admin has switched on. built=false marks a module whose pages aren't built yet; every module listed today is built.
 */
export const MODULES = {
  clients_projects: { name: "Clients & Projects", dependsOn: [], kind: "business", built: true },
  resource_planning: { name: "Resource Planning", dependsOn: CP, kind: "business", built: true },
  commercial: { name: "Commercial", dependsOn: CP, kind: "business", built: true },
  timesheets: { name: "Time", dependsOn: CP, kind: "business", built: true },
  progress_reports: { name: "Progress Reports", dependsOn: CP, kind: "project", built: true },
  photos: { name: "Photos", dependsOn: CP, kind: "project", built: true },
  delay_reports: { name: "Delay Reports", dependsOn: CP, kind: "project", built: true },
  qa: { name: "QA", dependsOn: CP, kind: "project", built: true },
  handover: { name: "Handover", dependsOn: CP, kind: "project", built: true },
  rams: { name: "RAMS And Risk Assessments", dependsOn: CP, kind: "project", built: true },
  deliveries: { name: "Deliveries", dependsOn: CP, kind: "project", built: true },
  programmes: { name: "Programmes", dependsOn: CP, kind: "project", built: true },
  documents: { name: "Documents", dependsOn: CP, kind: "project", built: true },
  early_warnings: { name: "Early Warnings", dependsOn: CP, kind: "project", built: true },
  rfis: { name: "RFIs", dependsOn: CP, kind: "project", built: true },
  procurement: { name: "Procurement", dependsOn: CP, kind: "project", built: true },
  assets_plant: { name: "Assets And Plant", dependsOn: CP, kind: "project", built: true },
  drawings: { name: "Drawings", dependsOn: CP, kind: "project", built: true },
  change_control: { name: "Change Control", dependsOn: CP, kind: "project", built: true },
} as const satisfies Record<string, { name: string; dependsOn: readonly string[]; kind: "business" | "project"; built: boolean }>;

export type ModuleId = keyof typeof MODULES;

export const MODULE_IDS = Object.keys(MODULES) as ModuleId[];

export const BUSINESS_MODULE_IDS = MODULE_IDS.filter((m) => MODULES[m].kind === "business");
export const PROJECT_MODULE_IDS = MODULE_IDS.filter((m) => MODULES[m].kind === "project") as ProjectModuleId[];
export type ProjectModuleId = { [K in ModuleId]: (typeof MODULES)[K]["kind"] extends "project" ? K : never }[ModuleId];

export function isProjectModuleId(value: string): value is ProjectModuleId {
  return isModuleId(value) && MODULES[value].kind === "project";
}

export function isModuleId(value: string): value is ModuleId {
  return value in MODULES;
}

/** Enabling is blocked while any dependency is disabled. */
export function checkEnable(
  id: ModuleId,
  enabled: ReadonlySet<ModuleId>,
): { ok: true } | { ok: false; missingDependencies: ModuleId[] } {
  const missing = (MODULES[id].dependsOn as readonly ModuleId[]).filter((d) => !enabled.has(d));
  return missing.length ? { ok: false, missingDependencies: missing } : { ok: true };
}

/** Disabling is blocked while any enabled module depends on this one. */
export function checkDisable(
  id: ModuleId,
  enabled: ReadonlySet<ModuleId>,
): { ok: true } | { ok: false; blockedBy: ModuleId[] } {
  const blockedBy = MODULE_IDS.filter(
    (m) => enabled.has(m) && (MODULES[m].dependsOn as readonly ModuleId[]).includes(id),
  );
  return blockedBy.length ? { ok: false, blockedBy } : { ok: true };
}

/** Plain-English reason a switch can't change right now, or null if it can. */
export function switchBlockedReason(id: ModuleId, enabled: ReadonlySet<ModuleId>): string | null {
  const names = (ids: readonly ModuleId[]) => ids.map((m) => MODULES[m].name).join(" and ");
  if (enabled.has(id)) {
    const r = checkDisable(id, enabled);
    return r.ok ? null : `Switch off ${names(r.blockedBy)} first.`;
  }
  const r = checkEnable(id, enabled);
  return r.ok ? null : `Needs ${names(r.missingDependencies)} switched on first.`;
}
