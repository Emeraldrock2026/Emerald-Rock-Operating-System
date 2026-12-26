// Direct Primavera P6 XER reader: TypeScript port of v0.1 `src/xer.mjs`. No spreadsheet import, conversion service or remote call.
// One deliberate hardening over the source: codes from the file are looked up in Maps, so a value such as "constructor" can never
// resolve to anything but "not recognised".
import type { Activity, ActivityKind, ActivityStatus, Programme, Relationship, RelationshipType } from "./types";

export const XER_PARSER_VERSION = "xer-0.1.0";
type Row = Record<string, string | undefined>;
interface Table { fields: string[]; rows: Row[] }
const val = (x: unknown): string | null => (typeof x === "string" && x.trim() !== "" ? x.trim() : null);
const n = (x: unknown): number | null => (val(x) !== null && Number.isFinite(Number(x)) ? Number(x) : null);
const dt = (x: unknown): string | null => val(x)?.replace(" ", "T") ?? null;
const statusMap = new Map<string, ActivityStatus>([["TK_NotStart", "notStarted"], ["TK_Active", "inProgress"], ["TK_Complete", "complete"]]);
const kindMap = new Map<string, ActivityKind>([["TT_Task", "task"], ["TT_Rsrc", "task"], ["TT_Mile", "milestone"], ["TT_FinMile", "milestone"], ["TT_LOE", "loe"], ["TT_WBS", "wbs"]]);
const hardTypes = new Set(["CS_MSO", "CS_MEO", "CS_MANDSTART", "CS_MANDFIN"]);
const softTypes = new Set(["CS_ALAP", "CS_ASAP", "CS_SNET", "CS_SNLT", "CS_FNET", "CS_FNLT", "CS_MSOFT", "CS_MEOFT"]);
const relTypes = new Map<string, RelationshipType>([["PR_FS", "FS"], ["PR_SS", "SS"], ["PR_FF", "FF"], ["PR_SF", "SF"]]);
export function readXerTables(raw: unknown): Map<string, Table> {
  if (typeof raw !== "string" || !raw.replace(/^\uFEFF/, "").startsWith("ERMHDR")) throw Error("Not an XER export (missing ERMHDR).");
  const tables = new Map<string, Table>(); let name: string | null = null, fields: string[] | null = null, ended = false;
  for (const line of raw.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const [record, ...cells] = line.split("\t");
    if (record === "%T") { name = cells[0] ?? null; if (!name) throw Error("Malformed XER table."); if (tables.has(name)) throw Error("Repeated XER table: " + name); tables.set(name, { fields: [], rows: [] }); fields = null; }
    if (record === "%F") { if (!name || !cells.length || new Set(cells).size !== cells.length) throw Error("Malformed XER fields."); fields = cells; tables.get(name)!.fields = fields; }
    if (record === "%R") { if (!name || !fields || cells.length !== fields.length) throw Error("Malformed or truncated XER row in " + name); tables.get(name)!.rows.push(Object.fromEntries(fields.map((f, i) => [f, cells[i]]))); }
    if (record === "%E") { ended = true; break; }
  }
  if (!ended) throw Error("Incomplete XER export (missing %E).");
  if (!tables.has("TASK") || !tables.has("PROJECT")) throw Error("XER missing PROJECT or TASK table.");
  return tables;
}
export interface XerProject { id: string; name: string; dataDate: string | null }
export function listXerProjects(raw: unknown): XerProject[] {
  return readXerTables(raw).get("PROJECT")!.rows.map((p) => ({ id: p["proj_id"] ?? "", name: p["proj_short_name"] ?? p["proj_id"] ?? "", dataDate: dt(p["last_recalc_date"]) }));
}
export function parseXer(raw: unknown, { projectId }: { projectId?: string | undefined } = {}): Programme {
  const tables = readXerTables(raw), warnings: string[] = [], projects = tables.get("PROJECT")!.rows;
  if (projects.length > 1 && !projectId) throw Error("Multi-project XER. Select projectId from listXerProjects().");
  const p = projects.find((x) => x["proj_id"] === (projectId ?? projects[0]?.["proj_id"]));
  if (!p) throw Error("Requested XER project not found.");
  const projId = p["proj_id"];
  const fields = tables.get("TASK")!.fields, has = (x: string) => fields.includes(x);
  const actualDates = has("act_start_date") && has("act_end_date");
  const taskRows = tables.get("TASK")!.rows.filter((t) => t["proj_id"] === projId);
  if (!taskRows.length) throw Error("No activities in selected project.");
  if (!has("task_type")) throw Error("Missing activity type field; cannot distinguish WBS/LOE.");
  const resourceTable = tables.get("TASKRSRC");
  const assigned = new Set((resourceTable?.rows ?? []).filter((r) => !r["proj_id"] || r["proj_id"] === projId).filter((r) => val(r["rsrc_id"]) || val(r["role_id"])).map((r) => r["task_id"]));
  const ids = new Set(taskRows.map((t) => t["task_id"]));
  const calendars = tables.get("CALENDAR");
  const wbs = tables.get("PROJWBS");
  const wbsSet = new Set((wbs?.rows ?? []).filter((r) => !r["proj_id"] || r["proj_id"] === projId).map((r) => r["wbs_id"]));
  const activities: Activity[] = taskRows.map((t) => {
    const kind = kindMap.get(t["task_type"] ?? ""); if (!kind) throw Error("Unsupported activity type: " + t["task_type"]);
    const s = statusMap.get(t["status_code"] ?? "") ?? "unknown";
    const constraintTypes = [val(t["cstr_type"]), val(t["cstr_type2"])].filter((x): x is string => !!x);
    const constraint = constraintTypes.join(" / ");
    let hard: boolean | undefined = has("cstr_type") ? constraintTypes.some((x) => hardTypes.has(x)) : undefined;
    if (constraintTypes.some((x) => !hardTypes.has(x) && !softTypes.has(x))) hard = undefined;
    const float = n(t["total_float_hr_cnt"]);
    return { uid: t["task_id"] as string, code: val(t["task_code"]), name: val(t["task_name"]), kind, status: s,
      start: dt(s === "notStarted" ? (t["early_start_date"] || t["restart_date"]) : t["act_start_date"] || t["restart_date"] || t["early_start_date"]),
      finish: dt(s === "complete" ? t["act_end_date"] : t["reend_date"] || t["early_end_date"]),
      actualStart: dt(t["act_start_date"]), actualFinish: dt(t["act_end_date"]), durationHours: n(t["target_drtn_hr_cnt"]),
      remainingDurationHours: n(t["remain_drtn_hr_cnt"]), totalFloatHours: float,
      constraint, hardConstraint: hard, calendarId: has("clndr_id") ? val(t["clndr_id"]) : undefined,
      wbs: has("wbs_id") ? (wbs && !wbsSet.has(t["wbs_id"]) ? null : val(t["wbs_id"])) : undefined,
      hasResource: resourceTable ? assigned.has(t["task_id"]) : undefined,
      // P6 driving/longest-path flags may be configuration-dependent; do not infer from float.
      critical: undefined };
  });
  const linkTable = tables.get("TASKPRED");
  const relationships: Relationship[] = (linkTable?.rows ?? []).filter((r) => ids.has(r["pred_task_id"]) || ids.has(r["task_id"])).map((r) => ({
    from: r["pred_task_id"] as string, to: r["task_id"] as string, type: relTypes.get(r["pred_type"] ?? "") ?? null, lagHours: n(r["lag_hr_cnt"]),
  }));
  if (!linkTable) warnings.push("TASKPRED absent; logic checks not assessed (an empty table is distinct from a missing table).");
  if (!resourceTable) warnings.push("TASKRSRC absent; resource loading unknown.");
  if (!actualDates) warnings.push("Actual dates unavailable.");
  if (!calendars) warnings.push("CALENDAR absent; calendar references cannot be verified.");
  if (!wbs) warnings.push("PROJWBS absent; WBS references cannot be verified.");
  if (!val(p["last_recalc_date"])) warnings.push("PROJECT.last_recalc_date absent; provide confirmed status date.");
  warnings.push("XER current planned dates are not treated as accepted baseline dates. Use a separate baseline revision.");
  warnings.push("Source critical flags not mapped in the direct XER adapter; use native scheduler evidence.");
  return { name: p["proj_short_name"] ?? projId ?? "", projectId: projId, sourceFormat: "xer", dataDate: dt(p["last_recalc_date"]),
    activities, relationships, calendarIds: calendars?.rows.map((c) => c["clndr_id"] as string),
    capabilities: { relationships: !!linkTable, resources: !!resourceTable, actualDates, calendar: has("clndr_id"), wbs: has("wbs_id") }, warnings };
}
