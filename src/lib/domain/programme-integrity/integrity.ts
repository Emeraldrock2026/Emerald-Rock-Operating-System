// Emerald Rock Programme Integrity Engine: TypeScript port of v0.1 `src/integrity.mjs`. The checks, weights, thresholds and
// coverage rules are unchanged; the 16 regression tests of the source package run against this file (integrity.test.ts).
// Deterministic screening only: source dates and float are read as exported and never rescheduled.
import type { Activity, AssessOptions, CheckResult, CheckStatus, Finding, Profile, ProfileOverrides, Programme, Relationship, Report, Severity } from "./types";

export const ENGINE_VERSION = "0.1.0";
const num = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const str = (x: unknown): x is string => typeof x === "string" && x.trim().length > 0;
const date = (x: unknown): number | null => {
  if (!str(x) || !/^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)?$/.test(x)) return null;
  const iso = x.replace(" ", "T");
  const t = Date.parse(iso.length === 10 ? iso + "T00:00:00Z" : iso + "Z");
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === iso.slice(0, 10) ? t : null;
};
/** True when the engine can read this as a schedule-local date or date and time. */
export const isScheduleDate = (x: unknown): boolean => date(x) !== null;
const pct = (n: number, d: number) => (100 * n) / d;
const round = (x: number) => Math.round(x * 100) / 100;
const types = new Set<unknown>(["FS", "SS", "FF", "SF"]);
export const DEFAULT_PROFILE: Readonly<Profile> = Object.freeze({
  id: "erc-uk-construction-v1",
  missingLogic: 5, leads: 0, lags: 5, fs: 90, hardConstraints: 5,
  highFloat: 5, negativeFloat: 0, longDuration: 5, invalidDates: 0,
  missingResources: 5, missedTasks: 5, cpli: 0.95, bei: 0.95,
  highFloatDays: 44, longDurationDays: 44, hoursPerDay: 8,
  // Explicitly designate legitimate open ends; no implicit first/last exclusions.
  allowedOpenStarts: [] as string[], allowedOpenFinishes: [] as string[],
  requireResourceLoading: false,
  weights: Object.freeze({ logic: 12, leads: 4, lags: 4, relationshipTypes: 5,
    hardConstraints: 7, highFloat: 6, negativeFloat: 8, highDuration: 5,
    invalidDates: 8, resources: 4, missedTasks: 7, criticalPathTest: 8,
    cpli: 7, bei: 7, duplicateIds: 8, danglingLinks: 8, circularLogic: 12,
    duplicateCodes: 3, calendar: 4, wbs: 3, outOfSequence: 6,
    milestoneLogic: 4, milestoneVariance: 6, badDates: 6, unknownStatus: 6,
    nearCritical: 0, criticalContinuity: 0, predecessorLogic: 0, successorLogic: 0 }) as Record<string, number>,
});
export const PERCENT_THRESHOLDS = ["missingLogic", "leads", "lags", "fs", "hardConstraints", "highFloat", "negativeFloat", "longDuration", "invalidDates", "missingResources", "missedTasks"] as const;
export const OTHER_THRESHOLDS = ["cpli", "bei", "highFloatDays", "longDurationDays", "hoursPerDay"] as const;
export function makeProfile(overrides: ProfileOverrides = {}): Profile {
  const p: Profile = { ...DEFAULT_PROFILE, ...overrides, weights: { ...DEFAULT_PROFILE.weights, ...overrides.weights } };
  for (const k of PERCENT_THRESHOLDS)
    if (!num(p[k]) || p[k] < 0 || p[k] > 100) throw Error("Invalid percentage threshold: " + k);
  for (const k of OTHER_THRESHOLDS)
    if (!num(p[k]) || p[k] < 0 || (k === "hoursPerDay" && p[k] === 0)) throw Error("Invalid threshold: " + k);
  for (const k of ["allowedOpenStarts", "allowedOpenFinishes"] as const)
    if (!Array.isArray(p[k]) || p[k].some((x) => !str(x))) throw Error("Invalid activity UID exclusions");
  for (const [k, v] of Object.entries(p.weights)) if (!num(v) || v < 0) throw Error("Invalid weight: " + k);
  return p;
}
export function validateProgramme(p: Programme | null | undefined): Programme {
  if (!p || !Array.isArray(p.activities) || !Array.isArray(p.relationships) || !p.activities.length) throw Error("Programme must contain activities and relationships arrays and at least one activity.");
  if (p.activities.length > 100000 || p.relationships.length > 500000) throw Error("Programme exceeds configured limits.");
  for (const a of p.activities) if (!a || !str(a.uid)) throw Error("Every activity must have a source UID.");
  for (const r of p.relationships) if (!r || !str(r.from) || !str(r.to)) throw Error("Every relationship needs predecessor and successor UIDs.");
  return p;
}
const evidence = (a: Activity, reason: string, extra: Record<string, unknown> = {}): Finding => ({ uid: a.uid, code: a.code ?? a.uid, name: a.name ?? "", reason, ...extra });
const relEvidence = (r: Relationship, reason: string): Finding => ({ from: r.from, to: r.to, type: r.type ?? null, lagHours: r.lagHours ?? null, reason });
export const actionable = (a: Activity) => !["summary", "wbs", "loe", "hammock", "external"].includes(a.kind);
const knownStatus = (a: Activity) => ["complete", "inProgress", "notStarted"].includes(a.status);
const remaining = (a: Activity) => a.status === "notStarted" || a.status === "inProgress";
const actual = (a: Activity) => a.status === "complete";
const field = (a: Activity, name: string): unknown => (a as unknown as Record<string, unknown>)[name];
// Iterative Kosaraju identifies exactly the cycle members, not their downstream successors.
function cyclicNodes(ids: Set<string>, outgoing: Map<string, string[]>, incoming: Map<string, string[]>): string[][] {
  const visited = new Set<string>(), order: string[] = [];
  for (const id of ids) {
    if (visited.has(id)) continue;
    const stack: [string, boolean][] = [[id, false]];
    while (stack.length) {
      const [v, done] = stack.pop()!;
      if (done) { order.push(v); continue; }
      if (visited.has(v)) continue;
      visited.add(v); stack.push([v, true]);
      for (const w of outgoing.get(v) ?? []) if (!visited.has(w)) stack.push([w, false]);
    }
  }
  visited.clear();
  const cycles: string[][] = [];
  for (let i = order.length - 1; i >= 0; i--) {
    const root = order[i]!;
    if (visited.has(root)) continue;
    const group: string[] = [], stack = [root];
    visited.add(root);
    while (stack.length) { const v = stack.pop()!; group.push(v); for (const w of incoming.get(v) ?? []) if (!visited.has(w)) { visited.add(w); stack.push(w); } }
    if (group.length > 1 || (outgoing.get(root) ?? []).includes(root)) cycles.push(group);
  }
  return cycles;
}
interface AddOptions { status: CheckStatus; value?: number | null; numerator?: number | null; denominator?: number | null; unit?: string | null; threshold?: number | null; findings?: Finding[]; note?: string; severity?: Severity }
export function assessProgramme(programme: Programme, { profile = {}, baseline = null, contractMilestones = [], trustedScheduleEvidence = null }: AssessOptions = {}): Report {
  const pr = validateProgramme(programme), p = makeProfile(profile), results: CheckResult[] = [];
  const all = pr.activities, eligible = all.filter(actionable), rem = eligible.filter(remaining);
  const ids = new Map<string, Activity>(), duplicates: Finding[] = [], codes = new Map<string, Activity>(), duplicateCodes: Finding[] = [];
  for (const a of all) {
    if (ids.has(a.uid)) duplicates.push(evidence(a, "Duplicate source UID"));
    else ids.set(a.uid, a);
    if (actionable(a) && str(a.code)) { if (codes.has(a.code)) duplicateCodes.push(evidence(a, "Duplicate activity code")); else codes.set(a.code, a); }
  }
  const add = (id: string, label: string, { status, value = null, numerator = null, denominator = null, unit = null, threshold = null, findings = [], note = "", severity = "medium" }: AddOptions) => {
    results.push({ id, label, status, value, numerator, denominator, unit, threshold, weight: p.weights[id] ?? 0, severity, findings, note });
  };
  const metric = (id: string, label: string, items: unknown[], failures: Finding[], limit: number, dir: "max" | "min" = "max", note = "", severity: Severity = "medium", unit = "%") => {
    if (!items.length) { add(id, label, { status: "notApplicable", threshold: limit, unit, note: note || "No applicable records.", severity }); return; }
    const v = pct(failures.length, items.length);
    add(id, label, { status: (dir === "max" ? v <= limit : v >= limit) ? "pass" : "fail", value: round(v), numerator: failures.length, denominator: items.length, unit, threshold: limit, findings: failures, note, severity });
  };
  const unavailable = (id: string, label: string, note: string) => add(id, label, { status: "notAssessed", note });
  const count = (id: string, label: string, findings: Finding[], note = "", severity: Severity = "high") => add(id, label, { status: findings.length ? "fail" : "pass", value: findings.length, numerator: findings.length, unit: "count", threshold: 0, findings, note, severity });
  const hasUnknownStatus = eligible.some((a) => !knownStatus(a));
  count("unknownStatus", "Unclassified activity status", eligible.filter((a) => !knownStatus(a)).map((a) => evidence(a, "Source status could not be classified")), "Remaining-activity checks cannot safely assume missing status is unstarted.");
  count("duplicateIds", "Duplicate source UIDs", duplicates);
  count("duplicateCodes", "Duplicate activity codes", duplicateCodes, "Codes are used when matching separate baseline revisions.");
  const graphIds = new Set(eligible.map((a) => a.uid)), valid: Relationship[] = [], dangling: Finding[] = [], ignored: Finding[] = [];
  const outgoing = new Map<string, string[]>(), incoming = new Map<string, string[]>();
  for (const id of graphIds) { outgoing.set(id, []); incoming.set(id, []); }
  const out = (uid: string) => outgoing.get(uid) ?? [], inc = (uid: string) => incoming.get(uid) ?? [];
  for (const r of pr.relationships) {
    if (!ids.has(r.from) || !ids.has(r.to)) { dangling.push(relEvidence(r, "Missing endpoint or unresolved external relationship")); continue; }
    if (!graphIds.has(r.from) || !graphIds.has(r.to)) { ignored.push(relEvidence(r, "Excluded summary, level-of-effort, hammock or external task dependency")); continue; }
    valid.push(r); out(r.from).push(r.to); inc(r.to).push(r.from);
  }
  const relationshipData = pr.capabilities?.relationships !== false && !duplicates.length;
  if (!relationshipData) {
    for (const [id, label] of [["danglingLinks", "Unresolved relationships"], ["circularLogic", "Circular logic"], ["logic", "Missing logic"], ["predecessorLogic", "Missing predecessors"], ["successorLogic", "Missing successors"], ["leads", "Negative lags"], ["lags", "Positive lags"], ["relationshipTypes", "Finish-to-start relationships"], ["outOfSequence", "Out-of-sequence progress"], ["milestoneLogic", "Unlinked milestones"], ["criticalContinuity", "Critical-path continuity"]] as const) unavailable(id, label, "Relationships unavailable or activity UIDs ambiguous.");
  } else {
    count("danglingLinks", "Unresolved relationships", dangling, "External relationships must be resolved or reviewed.", "critical");
    count("circularLogic", "Circular logic", cyclicNodes(graphIds, outgoing, incoming).flatMap((g, i) => g.map((uid) => evidence(ids.get(uid)!, "Circular dependency", { cycleGroup: i + 1, cycleMembers: g }))), "Strongly connected components; source dates are not recalculated.", "critical");
    const missingPred = (a: Activity) => !inc(a.uid).length && !p.allowedOpenStarts.includes(a.uid);
    const missingSucc = (a: Activity) => !out(a.uid).length && !p.allowedOpenFinishes.includes(a.uid);
    if (hasUnknownStatus) {
      for (const [id, label] of [["logic", "Missing logic"], ["predecessorLogic", "Missing predecessors"], ["successorLogic", "Missing successors"], ["leads", "Negative lags"], ["lags", "Positive lags"], ["relationshipTypes", "Finish-to-start relationships"]] as const) unavailable(id, label, "Unknown activity status.");
    } else {
      metric("logic", "Missing logic", rem, rem.filter((a) => missingPred(a) || missingSucc(a)).map((a) => evidence(a, [missingPred(a) ? "No predecessor" : null, missingSucc(a) ? "No successor" : null].filter(Boolean).join("; "))), p.missingLogic, "max", "Incomplete eligible activities; explicit open-end exemptions.", "high");
      metric("predecessorLogic", "Missing predecessors", rem, rem.filter(missingPred).map((a) => evidence(a, "No predecessor")), p.missingLogic);
      metric("successorLogic", "Missing successors", rem, rem.filter(missingSucc).map((a) => evidence(a, "No successor")), p.missingLogic);
      const links = valid.filter((r) => remaining(ids.get(r.to)!));
      if (links.some((r) => !num(r.lagHours))) {
        unavailable("leads", "Negative lags", "Some relationship lags are missing.");
        unavailable("lags", "Positive lags", "Some relationship lags are missing.");
      } else {
        metric("leads", "Negative lags", links, links.filter((r) => (r.lagHours as number) < 0).map((r) => relEvidence(r, "Negative lag")), p.leads, "max", "Relationships into incomplete activities.", "high");
        metric("lags", "Positive lags", links, links.filter((r) => (r.lagHours as number) > 0).map((r) => relEvidence(r, "Positive lag")), p.lags);
      }
      if (links.some((r) => !types.has(r.type))) unavailable("relationshipTypes", "Finish-to-start relationships", "Unknown relationship type.");
      else if (!links.length) add("relationshipTypes", "Finish-to-start relationships", { status: "notApplicable" });
      else {
        const fs = links.filter((r) => r.type === "FS").length, v = pct(fs, links.length);
        add("relationshipTypes", "Finish-to-start relationships", { status: v >= p.fs ? "pass" : "fail", value: round(v), numerator: fs, denominator: links.length, unit: "%", threshold: p.fs, findings: links.filter((r) => r.type !== "FS").map((r) => relEvidence(r, "Non-FS relationship")) });
      }
    }
    count("milestoneLogic", "Unlinked milestones", eligible.filter((a) => a.kind === "milestone" && (missingPred(a) || missingSucc(a))).map((a) => evidence(a, "Milestone has an open end")));
    const oos: Finding[] = [];
    for (const r of valid) {
      const a = ids.get(r.from)!, b = ids.get(r.to)!;
      if (!r.type || !types.has(r.type)) continue;
      // Actual endpoint chronology only; intentional overlaps/lags need planner review.
      const from = r.type[0] === "F" ? a.actualFinish : a.actualStart;
      const to = r.type[1] === "F" ? b.actualFinish : b.actualStart;
      const dTo = date(to), dFrom = date(from);
      if (dTo !== null && (dFrom === null || dTo < dFrom) && num(r.lagHours) && r.lagHours >= 0) oos.push(relEvidence(r, "Successor actual endpoint precedes or lacks predecessor actual endpoint"));
    }
    if (pr.capabilities?.actualDates === false || valid.some((r) => !types.has(r.type) || !num(r.lagHours))) unavailable("outOfSequence", "Out-of-sequence progress", "Actual dates or relationship details unavailable.");
    else count("outOfSequence", "Out-of-sequence progress", oos, "Chronology flag for non-negative-lag links only; no calendar/lag rescheduling. Review retained logic and progress override.");
    const crit = rem.filter((a) => a.critical === true);
    if (!crit.length || hasUnknownStatus || rem.some((a) => typeof a.critical !== "boolean")) unavailable("criticalContinuity", "Critical-path continuity", "Source critical flags unavailable or incomplete.");
    else {
      const critIds = new Set(crit.map((a) => a.uid));
      const isolated = crit.filter((a) => !p.allowedOpenStarts.includes(a.uid) && !p.allowedOpenFinishes.includes(a.uid) && ![...inc(a.uid), ...out(a.uid)].some((id) => critIds.has(id)));
      count("criticalContinuity", "Critical-path continuity (diagnostic)", isolated.map((a) => evidence(a, "No adjacent remaining critical activity")), "Diagnostic only; not a critical-path test.");
    }
  }
  const remMetric = (id: string, label: string, has: (a: Activity) => boolean, find: (a: Activity) => boolean, limit: number, note = "", severity: Severity = "medium") => {
    if (hasUnknownStatus || rem.some((a) => !has(a))) unavailable(id, label, "Required remaining-activity values missing. " + note);
    else metric(id, label, rem, rem.filter(find).map((a) => evidence(a, label, { durationHours: a.durationHours, totalFloatHours: a.totalFloatHours, constraint: a.constraint })), limit, "max", note, severity);
  };
  remMetric("hardConstraints", "Hard constraints", (a) => typeof a.hardConstraint === "boolean", (a) => a.hardConstraint === true, p.hardConstraints, "Source-specific hard-constraint mapping; soft constraints are not counted.", "high");
  remMetric("highFloat", "High total float", (a) => num(a.totalFloatHours), (a) => (a.totalFloatHours as number) > p.highFloatDays * p.hoursPerDay, p.highFloat, "Threshold uses profile working hours/day.");
  remMetric("negativeFloat", "Negative total float", (a) => num(a.totalFloatHours), (a) => (a.totalFloatHours as number) < 0, p.negativeFloat, "As exported, not recomputed.", "high");
  const datedWork = rem.filter((a) => a.kind !== "milestone");
  if (hasUnknownStatus || datedWork.some((a) => !num(a.durationHours))) unavailable("highDuration", "Long activity durations", "Duration values missing.");
  else metric("highDuration", "Long activity durations", datedWork, datedWork.filter((a) => (a.durationHours as number) > p.longDurationDays * p.hoursPerDay).map((a) => evidence(a, "Duration exceeds profile", { durationHours: a.durationHours })), p.longDuration, "max", "Current original duration, not baseline rolling-wave duration.");
  const dd = date(pr.dataDate);
  const invalid: Finding[] = [];
  const malformed: Finding[] = [];
  for (const a of eligible) {
    for (const f of ["start", "finish", "actualStart", "actualFinish", "baselineStart", "baselineFinish"]) if (str(field(a, f)) && date(field(a, f)) === null) malformed.push(evidence(a, "Malformed " + f, { field: f, observed: field(a, f) }));
    const s = date(a.start), f = date(a.finish), as = date(a.actualStart), af = date(a.actualFinish);
    if (s !== null && f !== null && f < s) invalid.push(evidence(a, "Finish precedes start"));
    else if (as !== null && af !== null && af < as) invalid.push(evidence(a, "Actual finish precedes actual start"));
  }
  count("badDates", "Malformed or reversed dates", [...malformed, ...invalid], "Dates treated as timezone-naive schedule local times.");
  if (dd === null || hasUnknownStatus || pr.capabilities?.actualDates === false || eligible.some((a) => (remaining(a) && (date(a.finish) === null || (a.status === "notStarted" && date(a.start) === null))) || (a.status === "complete" && date(a.actualFinish) === null) || (a.status === "inProgress" && date(a.actualStart) === null))) unavailable("invalidDates", "Invalid status-date chronology", "Needs valid data date, forecast dates and source actual dates.");
  else {
    const after = (x: unknown) => { const d = date(x); return d !== null && d > dd; };
    const before = (x: unknown) => { const d = date(x); return d !== null && d < dd; };
    const bad = eligible.filter((a) => after(a.actualStart) || after(a.actualFinish) || (a.status === "notStarted" && before(a.start)) || (remaining(a) && before(a.finish)) || (a.status === "notStarted" && (date(a.actualStart) !== null || date(a.actualFinish) !== null)) || (a.status === "inProgress" && date(a.actualFinish) !== null));
    metric("invalidDates", "Invalid status-date chronology", eligible, bad.map((a) => evidence(a, "Actual date after data date, forecast before data date or status conflict")), p.invalidDates, "max", "Actual dates checked across all eligible activities.", "high");
  }
  if (pr.capabilities?.calendar === false || eligible.some((a) => a.calendarId === undefined)) unavailable("calendar", "Missing calendar", "Calendar field unavailable.");
  else count("calendar", "Missing or unresolved calendars", eligible.filter((a) => !str(a.calendarId) || (Array.isArray(pr.calendarIds) && !pr.calendarIds.includes(a.calendarId))).map((a) => evidence(a, "Calendar missing or unrecognised")));
  if (pr.capabilities?.wbs === false || eligible.some((a) => a.wbs === undefined)) unavailable("wbs", "Missing WBS allocation", "WBS field unavailable.");
  else count("wbs", "Missing WBS allocation", eligible.filter((a) => !str(a.wbs)).map((a) => evidence(a, "No WBS allocation")));
  if (!p.requireResourceLoading) add("resources", "Missing resources", { status: "notApplicable", note: "Resource loading not required in this profile." });
  else if (hasUnknownStatus || pr.capabilities?.resources === false || datedWork.some((a) => typeof a.hasResource !== "boolean")) unavailable("resources", "Missing resources", "Resource loading required but assignment evidence incomplete.");
  else metric("resources", "Missing resources", datedWork, datedWork.filter((a) => !a.hasResource).map((a) => evidence(a, "No resource assigned")), p.missingResources);
  // Match a separately submitted baseline by stable, unique activity code. Embedded baseline dates are allowed if no baseline file.
  interface Pair { code: string; baseFinish: string | null | undefined; current: Activity | undefined }
  let pairs: Pair[] = [], baselineIssue: string | null = null;
  if (baseline) {
    validateProgramme(baseline);
    const b = baseline.activities.filter(actionable), seen = new Map<unknown, Activity>();
    if (duplicateCodes.length || eligible.some((a) => !str(a.code)) || b.some((a) => !str(a.code))) baselineIssue = "Missing or duplicate stable activity code.";
    for (const a of b) { if (seen.has(a.code)) baselineIssue = "Duplicate baseline activity code."; seen.set(a.code, a); }
    if (!baselineIssue) pairs = b.filter((a) => a.kind !== "milestone").map((a) => ({ code: a.code as string, baseFinish: a.finish ?? a.baselineFinish, current: codes.get(a.code as string) }));
  } else if (eligible.some((a) => str(a.baselineFinish))) {
    pairs = eligible.filter((a) => a.kind !== "milestone" && str(a.baselineFinish)).map((a) => ({ code: a.code ?? a.uid, baseFinish: a.baselineFinish, current: a }));
  }
  if (baselineIssue || !pairs.length || dd === null || hasUnknownStatus || pairs.some((x) => date(x.baseFinish) === null)) {
    unavailable("missedTasks", "Missed baseline activities", baselineIssue ?? "Baseline finish dates and data date required.");
    unavailable("bei", "Baseline Execution Index", baselineIssue ?? "Baseline finish dates and data date required.");
  } else {
    const due = pairs.filter((x) => (date(x.baseFinish) as number) <= dd);
    const missingActual = pairs.some((x) => x.current && actual(x.current) && date(x.current.actualFinish) === null);
    if (missingActual) {
      unavailable("missedTasks", "Missed baseline activities", "Completed tasks lack actual finish.");
      unavailable("bei", "Baseline Execution Index", "Completed tasks lack actual finish.");
    } else {
      const missed = due.filter((x) => !x.current || !actual(x.current) || (date(x.current.actualFinish) as number) > (date(x.baseFinish) as number));
      metric("missedTasks", "Missed baseline activities", due, missed.map((x) => ({ code: x.code, baselineFinish: x.baseFinish, actualFinish: x.current?.actualFinish ?? null, reason: !x.current ? "Baseline activity absent from current programme" : "Not finished by baseline finish" })), p.missedTasks, "max", "Baseline non-milestone tasks due by data date; absent baseline activities retained.", "high");
      const completed = pairs.filter((x) => x.current && actual(x.current) && (date(x.current.actualFinish) as number) <= dd).length;
      if (!due.length) add("bei", "Baseline Execution Index", { status: "notApplicable", note: "No baseline tasks due." });
      else { const v = completed / due.length; add("bei", "Baseline Execution Index", { status: v >= p.bei ? "pass" : "fail", value: round(v), numerator: completed, denominator: due.length, unit: "ratio", threshold: p.bei, note: "Completed baselined tasks / baseline tasks due (early completions included).", severity: "high" }); }
    }
  }
  // Trusted external scheduler evidence only: no fake CPM recalc or CPLI inferred from critical flags.
  const s = trustedScheduleEvidence;
  if (s?.verified === true && str(s.source) && num(s.testDelayHours) && s.testDelayHours > 0 && num(s.projectFinishDelayHours)) {
    const matches = Math.abs(s.testDelayHours - s.projectFinishDelayHours) < 0.01;
    add("criticalPathTest", "Critical path test", { status: matches ? "pass" : "fail", value: s.projectFinishDelayHours, threshold: s.testDelayHours, unit: "hours", severity: "critical", note: "External scheduler perturbation, source: " + s.source });
  } else unavailable("criticalPathTest", "Critical path test", "Requires a verified delay perturbation and native calendar-aware reschedule.");
  if (s?.verified === true && str(s.source) && num(s.remainingCriticalPathHours) && s.remainingCriticalPathHours > 0 && num(s.projectTotalFloatHours)) {
    const v = (s.remainingCriticalPathHours + s.projectTotalFloatHours) / s.remainingCriticalPathHours;
    add("cpli", "Critical Path Length Index", { status: v >= p.cpli ? "pass" : "fail", value: round(v), threshold: p.cpli, unit: "ratio", severity: "high", note: "Verified scheduler inputs: " + s.source });
  } else unavailable("cpli", "Critical Path Length Index", "Requires verified remaining critical path length and project total float in consistent working hours.");
  if (!contractMilestones.length) add("milestoneVariance", "Contract milestone variance", { status: "notApplicable", note: "No contractual dates supplied." });
  else {
    const findings: Finding[] = [];
    for (const m of contractMilestones) {
      const a = ids.get(m.uid); const d = date(m.requiredFinish), f = date(a?.actualFinish ?? a?.finish);
      if (d === null || f === null || !a || a.kind !== "milestone") findings.push({ uid: m.uid, reason: "Missing milestone or date", requiredFinish: m.requiredFinish });
      else if (f > d) findings.push(evidence(a, "Forecast/actual finish later than contractual milestone", { requiredFinish: m.requiredFinish, finish: a.actualFinish ?? a.finish, calendarDaysLate: round((f - d) / 86400000) }));
    }
    count("milestoneVariance", "Contract milestone variance", findings, "User-supplied contract dates; variance in elapsed calendar days, not entitlement.");
  }
  const rated = results.filter((r) => ["pass", "fail"].includes(r.status) && r.weight > 0);
  const assessedWeight = rated.reduce((a, r) => a + r.weight, 0);
  const intendedWeight = results.filter((r) => r.weight > 0 && r.status !== "notApplicable").reduce((a, r) => a + r.weight, 0);
  const score = assessedWeight ? round((100 * rated.filter((r) => r.status === "pass").reduce((a, r) => a + r.weight, 0)) / assessedWeight) : null;
  const coverage = intendedWeight ? round((100 * assessedWeight) / intendedWeight) : null;
  const severe = results.some((r) => r.status === "fail" && r.severity === "critical");
  const blocked = severe || duplicates.length > 0 || hasUnknownStatus || dangling.length > 0 || pr.capabilities?.relationships === false || coverage === null || coverage < 80;
  const tally = (st: CheckStatus) => results.filter((r) => r.status === st).length;
  return {
    engineVersion: ENGINE_VERSION, profile: p,
    programme: { name: pr.name ?? "Untitled programme", sourceFormat: pr.sourceFormat ?? "normalized", dataDate: pr.dataDate ?? null, projectId: pr.projectId ?? null },
    summary: { activities: all.length, eligible: eligible.length, remaining: rem.length, relationships: pr.relationships.length, excludedActivities: all.length - eligible.length, excludedRelationships: ignored.length, score, coverage,
      provisional: blocked || (coverage ?? 0) < 100, requiresReview: blocked || results.some((r) => r.status === "fail"), passed: tally("pass"), failed: tally("fail"), notAssessed: tally("notAssessed"), notApplicable: tally("notApplicable") },
    checks: results, importWarnings: pr.warnings ?? [], excludedRelationships: ignored,
    disclaimer: "Engineering screening only, not programme acceptance or contractual/legal determination. Score uses assessed weights; coverage excludes not-applicable checks. Source dates are not recalculated.",
  };
}
