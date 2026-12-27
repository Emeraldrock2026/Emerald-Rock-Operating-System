// How results are grouped and worded on screen, and how the profile form becomes an engine profile. Wording only: every number
// shown comes from the engine's report and nothing here changes a result.
import { DEFAULT_PROFILE, OTHER_THRESHOLDS, PERCENT_THRESHOLDS } from "./integrity";
import type { CheckResult, Finding, ProfileOverrides, Programme } from "./types";
import { SOURCE_DATE_FIELDS, sourceDate } from "./dates";

export const CHECK_GROUPS: { title: string; ids: string[] }[] = [
  { title: "Logic and relationships", ids: ["logic", "predecessorLogic", "successorLogic", "leads", "lags", "relationshipTypes", "danglingLinks", "circularLogic", "milestoneLogic", "outOfSequence"] },
  { title: "Float, durations and constraints", ids: ["hardConstraints", "highFloat", "negativeFloat", "highDuration"] },
  { title: "Dates and progress", ids: ["invalidDates", "badDates", "unknownStatus"] },
  { title: "Baseline and contract dates", ids: ["missedTasks", "bei", "milestoneVariance"] },
  { title: "Critical path", ids: ["criticalPathTest", "cpli", "criticalContinuity"] },
  { title: "Structure and data quality", ids: ["duplicateIds", "duplicateCodes", "calendar", "wbs", "resources"] },
];
export const CHECK_HELP: Record<string, string> = {
  logic: "Unfinished activities with no predecessor or no successor. Without both, a delay to or from the activity doesn't flow through the programme.",
  predecessorLogic: "Unfinished activities with nothing driving their start. Shown for information; it is part of the missing logic check.",
  successorLogic: "Unfinished activities that drive nothing. Shown for information; it is part of the missing logic check.",
  leads: "Links with a negative lag (a lead), which let a successor start before its predecessor's link point and can hide the real sequence.",
  lags: "Links with a positive lag. A lag is unexplained waiting time; an activity that describes the wait is usually clearer.",
  relationshipTypes: "The share of links that are finish-to-start, the simplest and most transparent type.",
  danglingLinks: "Links pointing at an activity that isn't in this file, such as a link to another project. They must be resolved or reviewed.",
  circularLogic: "Activities that depend on each other in a loop, which no programme can calculate through.",
  milestoneLogic: "Milestones with no predecessor or no successor, other than the open ends you declared legitimate.",
  outOfSequence: "Progress recorded on a successor before its predecessor reached the linked point. Based on actual dates only, with no rescheduling.",
  hardConstraints: "Unfinished activities fixed to a date by a hard constraint, which overrides the logic and can mask delay.",
  highFloat: "Unfinished activities with more total float than the profile allows, often a sign of missing successors.",
  negativeFloat: "Unfinished activities with negative total float, as exported: they cannot meet a required date as the programme stands.",
  highDuration: "Unfinished activities longer than the profile allows, which are hard to measure progress against.",
  invalidDates: "Actual dates after the data date, forecast dates before it, or dates that disagree with the activity's status.",
  badDates: "Dates that can't be read, or a finish that falls before its start.",
  unknownStatus: "Activities whose status couldn't be classified as not started, in progress or complete.",
  missedTasks: "Baseline activities due by the data date that finished late, have not finished, or are missing from this programme.",
  bei: "Baseline Execution Index: activities completed, divided by baseline activities that were due by the data date.",
  milestoneVariance: "Forecast or actual milestone dates compared with the contract dates you entered, in calendar days. Not a statement of entitlement.",
  criticalPathTest: "Whether a deliberate delay to a critical activity moves completion by the same amount. It needs a reschedule in the planning software and independently verified evidence, which this check does not have.",
  cpli: "Critical Path Length Index. It needs verified critical path length and project float from the planning software, which this check does not have.",
  criticalContinuity: "Critical activities with no critical neighbour, from the critical flags in the file. A diagnostic only, never a critical path test.",
  duplicateIds: "Activities sharing the same internal identifier, which makes the logic ambiguous.",
  duplicateCodes: "Activities sharing the same activity ID. Unique IDs are needed to compare revisions and baselines.",
  calendar: "Activities with no calendar, or a calendar that isn't defined in the file.",
  wbs: "Activities not allocated to the work breakdown structure.",
  resources: "Unfinished work with no resource assigned. Only assessed when the profile requires resource loading; it shows presence, not adequacy.",
};
const MINIMUM = new Set(["relationshipTypes", "bei", "cpli"]);
export function describeResult(c: CheckResult): string {
  if (c.status === "notAssessed") return "Not assessed";
  if (c.status === "notApplicable") return "Not applicable";
  if (c.value === null) return "—";
  const of = c.numerator !== null && c.denominator !== null ? ` (${c.numerator} of ${c.denominator})` : "";
  if (c.unit === "%") return `${c.value}%${of}`;
  if (c.unit === "count") return c.value === 0 ? "None found" : `${c.value} found`;
  if (c.unit === "hours") return `${c.value} h`;
  return `${c.value}${of}`;
}
export function describeLimit(c: CheckResult): string {
  if (c.threshold === null) return "—";
  if (c.unit === "count") return "None allowed";
  if (c.unit === "hours") return `Should equal the ${c.threshold} h test delay`;
  const t = `${c.threshold}${c.unit === "%" ? "%" : ""}`;
  return MINIMUM.has(c.id) ? `At least ${t}` : `No more than ${t}`;
}
export const describeWeight = (c: CheckResult) => (c.weight > 0 ? `Weight ${c.weight}` : "Not scored (information only)");

export const THRESHOLD_FIELDS: { key: (typeof PERCENT_THRESHOLDS)[number] | "bei" | "highFloatDays" | "longDurationDays"; label: string; unit: string }[] = [
  { key: "missingLogic", label: "Missing logic, at most", unit: "%" }, { key: "leads", label: "Negative lags, at most", unit: "%" }, { key: "lags", label: "Positive lags, at most", unit: "%" },
  { key: "fs", label: "Finish-to-start links, at least", unit: "%" }, { key: "hardConstraints", label: "Hard constraints, at most", unit: "%" },
  { key: "highFloat", label: "High float activities, at most", unit: "%" }, { key: "highFloatDays", label: "High float means more than", unit: "working days" },
  { key: "negativeFloat", label: "Negative float activities, at most", unit: "%" },
  { key: "longDuration", label: "Long activities, at most", unit: "%" }, { key: "longDurationDays", label: "Long means more than", unit: "working days" },
  { key: "invalidDates", label: "Invalid dates, at most", unit: "%" }, { key: "missingResources", label: "Unresourced work, at most", unit: "%" },
  { key: "missedTasks", label: "Missed baseline activities, at most", unit: "%" }, { key: "bei", label: "Baseline Execution Index, at least", unit: "ratio" },
];
export interface ProfileForm { hoursPerDay: string; requireResourceLoading: boolean; openStarts: string; openFinishes: string; thresholds: Record<string, string> }
export const emptyProfileForm = (): ProfileForm => ({ hoursPerDay: String(DEFAULT_PROFILE.hoursPerDay), requireResourceLoading: false, openStarts: "", openFinishes: "", thresholds: {} });
const number = (v: string): number | null => (/^\d{1,5}(\.\d{1,2})?$/.test(v.trim()) ? Number(v) : null);

/** The engine profile for what was entered, or the first problem in plain words. Open ends are entered as activity IDs and matched exactly. */
export function buildProfile(form: ProfileForm, programme: Programme): { ok: true; profile: ProfileOverrides } | { ok: false; error: string } {
  const hours = number(form.hoursPerDay);
  if (hours === null || hours <= 0 || hours > 24) return { ok: false, error: "Working hours per day must be a number above 0 and no more than 24." };
  const profile: ProfileOverrides & Record<string, unknown> = { id: DEFAULT_PROFILE.id, hoursPerDay: hours, requireResourceLoading: form.requireResourceLoading };
  let adjusted = hours !== DEFAULT_PROFILE.hoursPerDay;
  for (const f of THRESHOLD_FIELDS) {
    const raw = form.thresholds[f.key];
    if (raw === undefined || raw.trim() === "") continue;
    const v = number(raw), percent = (PERCENT_THRESHOLDS as readonly string[]).includes(f.key);
    if (v === null || (percent && v > 100) || (f.key === "bei" && v > 5)) return { ok: false, error: `"${f.label}" must be a number${percent ? " from 0 to 100" : ""}.` };
    if (!percent && !(OTHER_THRESHOLDS as readonly string[]).includes(f.key)) continue;
    profile[f.key] = v;
    if (v !== DEFAULT_PROFILE[f.key]) adjusted = true;
  }
  for (const [field, key, what] of [[form.openStarts, "allowedOpenStarts", "starts"], [form.openFinishes, "allowedOpenFinishes", "finishes"]] as const) {
    const uids: string[] = [];
    for (const id of field.split(/[,\n;]+/).map((s) => s.trim()).filter(Boolean)) {
      const matches = programme.activities.filter((a) => a.code === id || a.uid === id);
      if (!matches.length) return { ok: false, error: `Activity ${id} isn't in this programme. Check the activity IDs listed as legitimate open ${what}.` };
      if (new Set(matches.map((a) => a.uid)).size > 1) return { ok: false, error: `Activity ID ${id} belongs to more than one activity in this programme, so it can't be used as a legitimate open ${what.slice(0, -1)}.` };
      uids.push(matches[0]!.uid);
    }
    profile[key] = uids;
  }
  if (adjusted) profile.id = `${DEFAULT_PROFILE.id}-adjusted`;
  return { ok: true, profile };
}

export type ActivityLabels = Map<string, { code: string; name: string; comparisonEligible?: boolean }>;
const HOUR_KEYS = new Set(["durationHours", "totalFloatHours", "lagHours"]);
const HIDDEN = new Set(["uid", "code", "name", "reason", "from", "to", "cycleMembers"]);
const KEY_LABEL: Record<string, string> = { durationHours: "Duration", totalFloatHours: "Total float", lagHours: "Lag", constraint: "Constraint", type: "Link type", field: "Field", observed: "Value in file", cycleGroup: "Loop", baselineFinish: "Baseline finish", actualFinish: "Actual finish", requiredFinish: "Required by", finish: "Finish in file", calendarDaysLate: "Calendar days late" };
/** Hours exactly as in the file, with the profile's day conversion alongside for reading. */
export const hours = (v: unknown, perDay: number) => (typeof v === "number" ? `${v} h (${Math.round((v / perDay) * 100) / 100} days at ${perDay} h/day)` : "Not in file");
const plain = (v: unknown): string => (v === null || v === undefined || v === "" ? "None" : typeof v === "string" || typeof v === "number" || typeof v === "boolean" ? String(v) : JSON.stringify(v));
/** One piece of evidence in words, the same on screen and in the PDF report. Values are the file's own. */
export function describeFinding(f: Finding, labels: ActivityLabels, perDay: number): { title: string; reason: string; detail: string } {
  const act = (uid: string) => { const a = labels.get(uid); return a ? `${a.code}${a.name ? ` ${a.name}` : ""}` : `${uid} (not in this file)`; };
  const link = typeof f.from === "string" && typeof f.to === "string";
  const title = link ? `${act(f.from as string)} → ${act(f.to as string)}` : `${f.code ?? f.uid ?? "Unknown activity"}${f.name ? ` · ${f.name}` : ""}`;
  const detail = Object.entries(f).filter(([k, v]) => !HIDDEN.has(k) && v !== undefined).map(([k, v]) => `${KEY_LABEL[k] ?? k}: ${HOUR_KEYS.has(k) ? hours(v, perDay) : SOURCE_DATE_FIELDS.has(k) ? sourceDate(v) : plain(v)}`).join(" · ");
  return { title, reason: typeof f.reason === "string" ? f.reason : "", detail };
}
export const COMPARED_FIELD_LABEL: Record<string, string> = { name: "Name", kind: "Activity type", start: "Start", finish: "Finish", durationHours: "Duration", remainingDurationHours: "Remaining duration", status: "Status", actualStart: "Actual start", actualFinish: "Actual finish", totalFloatHours: "Total float", constraint: "Constraint", calendarId: "Calendar", wbs: "WBS" };
const COMPARED_HOURS = new Set(["durationHours", "remainingDurationHours", "totalFloatHours"]);
/** A compared value in words. */
export const comparedValue = (field: string, v: unknown, perDay: number) => (v === null || v === undefined || v === "" ? "None" : COMPARED_HOURS.has(field) ? hours(v, perDay) : SOURCE_DATE_FIELDS.has(field) ? sourceDate(v) : String(v));
