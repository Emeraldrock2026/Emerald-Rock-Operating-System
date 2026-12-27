// Emerald Rock OS layer around the v0.1 engine: reading an uploaded file safely, running one assessment in the browser session and
// preparing downloads. Nothing here stores anything, calls a service or accepts scheduler evidence from the screen.
import { assessProgramme, ENGINE_VERSION, isScheduleDate } from "./integrity";
import { sourceDate } from "./dates";
import type { ContractReview } from "./contract-review";
import { riverPayload, type RiverPayload } from "./reports";
import { compareRevisions, type RevisionComparison } from "./revisions";
import type { Activity, ActivityKind, ActivityStatus, Capabilities, ContractMilestone, ProfileOverrides, Programme, Relationship, RelationshipType, Report } from "./types";
import { listXerProjects, parseXer, XER_PARSER_VERSION, type XerProject } from "./xer";
import { checkNativeAnswer, isNativeFormat, MAX_NATIVE_BYTES, nativeFileProblem, nativeParserVersion, nativeRefusal, READER_UNAVAILABLE, type NativeFormat } from "./native";

export const JSON_PARSER_VERSION = "normalised-json-0.1.0";
export const MAX_FILE_BYTES = 50 * 1024 * 1024;
/** False until the reviewed migration in docs/programme-integrity is approved and applied. While false, assessments exist only in the browser session. */
export const PERSISTENCE_AVAILABLE = false;
export const SUPPORTED_FORMATS = [{ ext: "xer", label: "Primavera P6 export (.xer)" }, { ext: "json", label: "Normalised programme (.json)" }] as const;
export { NATIVE_FORMATS } from "./native";
export const UNAVAILABLE_FORMATS = [{ ext: "xml", label: "Microsoft Project XML and P6 PMXML (.xml)" }] as const;
export const UNAVAILABLE_MESSAGE = "XML programme files (Microsoft Project XML and P6 PMXML) can't be read here. No reader for them has been built or checked against real files. Nothing was read or converted. To check this programme, export it from your planning tool as a Primavera P6 .xer file if it offers one, then choose that file here.";

/** A problem with what was uploaded or entered, worded for the person at the screen. */
export class IntegrityInputError extends Error {}
export type SourceFormat = "xer" | "json" | NativeFormat;
export function fileFormat(fileName: string): SourceFormat | "unavailable" | "unsupported" {
  const ext = /\.([A-Za-z0-9]+)$/.exec(fileName.trim())?.[1]?.toLowerCase() ?? "";
  if (ext === "xer" || ext === "json" || isNativeFormat(ext)) return ext;
  return UNAVAILABLE_FORMATS.some((f) => f.ext === ext) ? "unavailable" : "unsupported";
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
const KINDS: readonly string[] = ["task", "milestone", "summary", "wbs", "loe", "hammock", "external"];
const STATUSES: readonly string[] = ["notStarted", "inProgress", "complete", "unknown"];
const LINKS: readonly string[] = ["FS", "SS", "FF", "SF"];
const TEXT = ["code", "name", "start", "finish", "actualStart", "actualFinish", "constraint", "calendarId", "wbs", "baselineStart", "baselineFinish"] as const;
const HOURS = ["durationHours", "remainingDurationHours", "totalFloatHours"] as const;
const MAX_TEXT = 1000;
const bad = (what: string): never => { throw new IntegrityInputError(`This normalised programme file can't be used: ${what}. Nothing was assessed.`); };
const text = (v: unknown, what: string): string => (typeof v === "string" && v.length <= MAX_TEXT ? v : bad(`${what} is not text of a sensible length`));

/**
 * Reads normalised JSON strictly. Every value is copied field by field into a fresh object, so nothing unexpected in the file
 * survives; wrong types are refused rather than guessed. A field that is absent stays absent, because the engine treats
 * "the source has no such field" differently from "empty".
 */
export function readNormalisedProgramme(raw: string): Programme {
  let j: unknown;
  try { j = JSON.parse(raw); } catch { return bad("it is not valid JSON, so it may be damaged or cut short"); }
  return copyProgramme(j, null);
}
/** `native` is set only by `loadNativeSource`, after the reader's answer has been tied to the chosen file. A .json file can never set it. */
function copyProgramme(j: unknown, native: NativeFormat | null): Programme {
  if (!isObj(j)) return bad("it does not describe a programme");
  const acts = j["activities"], rels = j["relationships"];
  if (!Array.isArray(acts) || !acts.length) return bad("it has no activities");
  if (!Array.isArray(rels)) return bad("it has no relationships list (an empty list is allowed)");
  if (acts.length > 100000 || rels.length > 500000) return bad("it is larger than 100,000 activities or 500,000 relationships");
  const activities: Activity[] = acts.map((a: unknown, i) => {
    const at = `activity ${i + 1}`;
    if (!isObj(a)) return bad(`${at} is not a record`);
    const uid = text(a["uid"], `the source UID of ${at}`);
    if (!uid.trim()) bad(`${at} has no source UID`);
    if (typeof a["kind"] !== "string" || !KINDS.includes(a["kind"])) bad(`${at} has an activity type that is not recognised`);
    if (typeof a["status"] !== "string" || !STATUSES.includes(a["status"])) bad(`${at} has a status that is not recognised`);
    const out: Record<string, unknown> = { uid, kind: a["kind"] as ActivityKind, status: a["status"] as ActivityStatus };
    for (const k of TEXT) if (Object.hasOwn(a, k)) out[k] = a[k] === null ? null : text(a[k], `${k} of ${at}`);
    for (const k of HOURS) if (Object.hasOwn(a, k)) { const v = a[k]; out[k] = v === null ? null : typeof v === "number" && Number.isFinite(v) ? v : bad(`${k} of ${at} is not a number`); }
    if (Object.hasOwn(a, "hardConstraint")) { const v = a["hardConstraint"]; out["hardConstraint"] = v === null || typeof v === "boolean" ? v : bad(`hardConstraint of ${at} is not yes or no`); }
    for (const k of ["hasResource", "critical"] as const) if (Object.hasOwn(a, k) && a[k] !== null) out[k] = typeof a[k] === "boolean" ? a[k] : bad(`${k} of ${at} is not yes or no`);
    return out as unknown as Activity;
  });
  const relationships: Relationship[] = rels.map((r: unknown, i) => {
    const at = `relationship ${i + 1}`;
    if (!isObj(r)) return bad(`${at} is not a record`);
    const from = text(r["from"], `the predecessor of ${at}`), to = text(r["to"], `the successor of ${at}`);
    if (!from.trim() || !to.trim()) bad(`${at} is missing its predecessor or successor`);
    const t = r["type"], lag = r["lagHours"];
    if (t !== null && t !== undefined && typeof t !== "string") bad(`the type of ${at} is not text`);
    if (lag !== null && lag !== undefined && !(typeof lag === "number" && Number.isFinite(lag))) bad(`the lag of ${at} is not a number`);
    // An unrecognised type or a missing lag stays unknown; it is never read as finish-to-start or zero.
    return { from, to, type: typeof t === "string" && LINKS.includes(t) ? (t as RelationshipType) : null, lagHours: typeof lag === "number" ? lag : null };
  });
  const warnings: string[] = [];
  if (Array.isArray(j["warnings"])) for (const w of j["warnings"].slice(0, 100)) if (typeof w === "string" && w.trim()) warnings.push(w.slice(0, 500));
  const declared = typeof j["sourceFormat"] === "string" ? j["sourceFormat"].slice(0, 40) : "";
  if (!native && declared && !["normalized", "normalised", "json"].includes(declared.toLowerCase())) warnings.push(`The file says it was converted from "${declared}" outside Emerald Rock OS. That conversion has not been checked here; confirm activity types, status, constraints and units against the original programme.`);
  const p: Programme = { name: typeof j["name"] === "string" && j["name"].trim() ? j["name"].slice(0, 300) : "Untitled programme", sourceFormat: native ?? "normalized", activities, relationships, warnings };
  if (typeof j["projectId"] === "string") p.projectId = j["projectId"].slice(0, 200);
  if (Object.hasOwn(j, "dataDate")) p.dataDate = j["dataDate"] === null ? null : text(j["dataDate"], "the data date");
  if (Object.hasOwn(j, "calendarIds")) { const c = j["calendarIds"]; p.calendarIds = Array.isArray(c) && c.length <= 10000 ? c.map((x) => text(x, "a calendar ID")) : bad("the calendar list is not a list"); }
  if (isObj(j["capabilities"])) {
    const caps: Capabilities = {};
    for (const k of ["relationships", "resources", "actualDates", "calendar", "wbs"] as const) { const v = j["capabilities"][k]; if (typeof v === "boolean") caps[k] = v; }
    p.capabilities = caps;
  }
  return p;
}

function decode(bytes: Uint8Array, format: SourceFormat): string {
  try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch {
    // P6 commonly exports Windows-1252; JSON must be UTF-8.
    if (format === "xer") return new TextDecoder("windows-1252").decode(bytes);
    throw new IntegrityInputError("This file isn't readable text, so it may be damaged. Nothing was assessed.");
  }
}
const XER_MESSAGES: [RegExp, string][] = [
  [/missing ERMHDR/, "This isn't a Primavera P6 XER export, or the start of the file is damaged."],
  [/missing %E/, "The XER file stops before its end marker, so it looks cut short or damaged. Export it again from P6."],
  [/^Malformed|^Repeated|missing PROJECT or TASK/, "The XER file is damaged or incomplete, so it can't be read reliably. Export it again from P6."],
  [/Requested XER project not found/, "That project isn't in the XER file. Choose one of the projects listed."],
  [/No activities in selected project/, "The chosen project has no activities in this XER file."],
  [/Unsupported activity type/, "The XER file contains an activity type this reader doesn't recognise, so activities can't be classified safely."],
  [/Missing activity type field/, "The XER file has no activity type column, so summaries and level-of-effort activities can't be told apart from real work."],
];
const explainXer = (e: unknown): IntegrityInputError => {
  const m = e instanceof Error ? e.message : "";
  return new IntegrityInputError(`${XER_MESSAGES.find(([re]) => re.test(m))?.[1] ?? "The XER file couldn't be read."} Nothing was assessed.`);
};

export interface SourceMeta { fileName: string; sizeBytes: number; sha256: string; format: SourceFormat; parserVersion: string }
export type LoadedSource =
  | { state: "ready"; programme: Programme; meta: SourceMeta }
  /** An XER holding more than one project: nothing is read until the person chooses one. Projects are never merged. */
  | { state: "chooseProject"; projects: XerProject[]; meta: SourceMeta };

/** Checks size and type, fingerprints the original bytes before reading them, then reads the file. Throws IntegrityInputError for anything unusable. */
export async function loadProgrammeSource(fileName: string, bytes: Uint8Array, xerProjectId?: string): Promise<LoadedSource> {
  const format = fileFormat(fileName);
  if (format === "unavailable") throw new IntegrityInputError(UNAVAILABLE_MESSAGE);
  if (format === "unsupported") throw new IntegrityInputError("Choose a Primavera P6 .xer export, an Asta .pp file, a Microsoft Project .mpp file or a normalised .json programme. Other file types can't be read.");
  // Binary layouts are never read here. They go through `loadNativeSource` with the reader's answer, or not at all.
  if (isNativeFormat(format)) throw new IntegrityInputError(READER_UNAVAILABLE.not_configured);
  if (!bytes.length) throw new IntegrityInputError("This file is empty.");
  if (bytes.length > MAX_FILE_BYTES) throw new IntegrityInputError("This file is larger than 50 MB, which is the limit for a programme check.");
  const meta: SourceMeta = { fileName: fileName.slice(0, 255), sizeBytes: bytes.length, sha256: await sha256Hex(bytes), format, parserVersion: format === "xer" ? XER_PARSER_VERSION : JSON_PARSER_VERSION };
  const raw = decode(bytes, format);
  if (format === "json") return { state: "ready", programme: readNormalisedProgramme(raw), meta };
  try {
    const projects = listXerProjects(raw);
    if (projects.length > 1 && !xerProjectId) return { state: "chooseProject", projects, meta };
    return { state: "ready", programme: parseXer(raw, { projectId: xerProjectId }), meta };
  } catch (e) { throw explainXer(e); }
}

/**
 * An Asta or Microsoft Project file, with the answer the PlanSure reader gave for it. The file's own bytes are fingerprinted here and
 * the answer is used only if it is for exactly this file, from the validated reader; the programme inside it is then copied field by
 * field like any other. Values the reader could not supply stay unknown, so the engine reports those checks as Not assessed.
 */
export async function loadNativeSource(fileName: string, bytes: Uint8Array, answerJson: string): Promise<LoadedSource> {
  const format = fileFormat(fileName);
  if (!isNativeFormat(format)) throw new IntegrityInputError("Choose an Asta .pp or Microsoft Project .mpp file.");
  const problem = nativeFileProblem(format, bytes);
  if (problem) throw new IntegrityInputError(problem);
  const sha256 = await sha256Hex(bytes);
  let raw: unknown;
  try { raw = JSON.parse(answerJson); } catch { throw new IntegrityInputError(nativeRefusal("bad_answer")); }
  const answer = checkNativeAnswer(raw, { format, sha256, sizeBytes: bytes.length });
  if (!answer) throw new IntegrityInputError(nativeRefusal("bad_answer"));
  let programme: Programme;
  try { programme = copyProgramme(answer.programme, format); } catch { throw new IntegrityInputError(nativeRefusal("bad_answer")); }
  return { state: "ready", programme, meta: { fileName: fileName.slice(0, 255), sizeBytes: bytes.length, sha256, format, parserVersion: nativeParserVersion } };
}
export { MAX_NATIVE_BYTES };

export interface SessionInput {
  current: { programme: Programme; meta: SourceMeta };
  /** Needed only when the file carries no readable data date; the person confirms it, including the time of day. */
  confirmedDataDate?: string | undefined;
  baseline?: { programme: Programme; meta: SourceMeta } | null;
  profile: ProfileOverrides;
  contractMilestones?: ContractMilestone[];
  /** From the signed-in session and the project page, never typed in. */
  context: { tenantId: string; projectId: string | null; userId: string };
  now: Date;
}
export interface SessionAudit {
  storage: "session-only"; persisted: false; tenantId: string; projectId: string | null; createdBy: string; createdAt: string;
  source: SourceMeta; baseline: SourceMeta | null; engineVersion: string; profileId: string; dataDateSource: "file" | "confirmed by the person running the check";
  schedulerEvidence: "none: critical path test and CPLI are not assessed";
}
export interface SessionAssessment { report: Report; audit: SessionAudit; comparison: RevisionComparison | null; comparisonIssue: string | null }

/**
 * One deterministic assessment, held only in the browser session. There is deliberately no way to pass scheduler evidence here:
 * the critical path test and CPLI stay "not assessed" until verified evidence can be supplied by trusted server code.
 */
export function runSessionAssessment(i: SessionInput): SessionAssessment {
  let programme = i.current.programme;
  const fromFile = isScheduleDate(programme.dataDate);
  if (!fromFile) {
    if (!isScheduleDate(i.confirmedDataDate)) throw new IntegrityInputError("This programme has no readable data date. Confirm the data date, including the time of day, before running the check.");
    programme = { ...programme, dataDate: i.confirmedDataDate, warnings: [...(programme.warnings ?? []), `The file carried no readable data date. ${sourceDate(i.confirmedDataDate)} was confirmed by the person running the check.`] };
  }
  if (!i.baseline && programme.activities.some((a) => typeof a.baselineFinish === "string" && a.baselineFinish.trim())) {
    programme = { ...programme, warnings: [...(programme.warnings ?? []), "Baseline figures use embedded baseline finish dates from this file. Their identity and completeness have not been verified. Supply a separate accepted baseline where possible; missing embedded dates can understate the baseline scope."] };
  }
  let report: Report;
  try { report = assessProgramme(programme, { profile: i.profile, baseline: i.baseline?.programme ?? null, contractMilestones: i.contractMilestones ?? [] }); }
  catch (e) { throw new IntegrityInputError(e instanceof Error ? `The check couldn't run: ${e.message}` : "The check couldn't run."); }
  let comparison: RevisionComparison | null = null, comparisonIssue: string | null = null;
  if (i.baseline) {
    try { comparison = compareRevisions(i.baseline.programme, programme); }
    catch { comparisonIssue = "The two files can't be compared activity by activity: every activity in both needs its own unique, unchanged activity ID."; }
  }
  return { report, comparison, comparisonIssue, audit: {
    storage: "session-only", persisted: false, tenantId: i.context.tenantId, projectId: i.context.projectId, createdBy: i.context.userId, createdAt: i.now.toISOString(),
    source: i.current.meta, baseline: i.baseline?.meta ?? null, engineVersion: ENGINE_VERSION, profileId: report.profile.id,
    dataDateSource: fromFile ? "file" : "confirmed by the person running the check", schedulerEvidence: "none: critical path test and CPLI are not assessed" } };
}

const clip = (v: unknown, depth = 0): unknown => {
  if (typeof v === "string") return v.length > 160 ? v.slice(0, 160) + "…" : v;
  if (Array.isArray(v)) return depth > 2 ? [] : v.slice(0, 25).map((x) => clip(x, depth + 1));
  if (isObj(v)) return depth > 2 ? {} : Object.fromEntries(Object.entries(v).slice(0, 20).map(([k, x]) => [k.slice(0, 60), clip(x, depth + 1)]));
  return typeof v === "number" || typeof v === "boolean" || v === null ? v : null;
};
export interface RiverContext { binding: { tenantId: string; projectId: string | null; sourceSha256: string; assessedAt: string }; scoreIsFinal: string; payload: RiverPayload }
/**
 * The only thing an assistant may ever be given: failed and unassessed checks with at most 15 examples each, every imported string
 * shortened, bound to the business, project and exact file. The score is in it for reference and cannot be changed by a reading of it.
 */
export function riverContext(a: SessionAssessment): RiverContext {
  const payload = riverPayload(a.report);
  return { binding: { tenantId: a.audit.tenantId, projectId: a.audit.projectId, sourceSha256: a.audit.source.sha256, assessedAt: a.audit.createdAt },
    scoreIsFinal: "The score, coverage and check results were calculated by the deterministic engine. A reading of these findings is commentary only and never changes them.",
    payload: { ...payload, programme: clip(payload.programme) as RiverPayload["programme"], findings: payload.findings.map((f) => ({ ...f, note: String(clip(f.note)), sample: clip(f.sample) as RiverPayload["findings"][number]["sample"] })) } };
}
/** The full report as downloadable JSON, with the session audit and a plain statement that it was not saved. */
export function assessmentJson(a: SessionAssessment, manualContractReview: ContractReview | null = null): string {
  return JSON.stringify({ notice: "PlanSure session-only programme integrity assessment from Emerald Rock OS. It was not saved and is not a record of programme acceptance.", audit: a.audit, report: a.report, revisionComparison: a.comparison, revisionComparisonIssue: a.comparisonIssue,
    ...(manualContractReview ? { manualContractReview: { separateFromScore: "A person's own review notes. They do not change the score and do not establish acceptance, liability or entitlement.", ...manualContractReview } } : {}) }, null, 2);
}
/** Plain words for each result state. */
export const STATUS_LABEL = { pass: "Pass", fail: "Fail", notAssessed: "Not assessed", notApplicable: "Not applicable" } as const;
