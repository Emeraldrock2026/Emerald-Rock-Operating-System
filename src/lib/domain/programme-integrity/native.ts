// PlanSure native files: Asta Powerproject .pp and Microsoft Project .mpp. These are binary layouts that cannot be read in the browser
// or in the app's own server runtime, so they are read by the separate PlanSure reader service (tools/programme-integrity-worker).
// Everything here is pure: recognising a file from its own bytes, deciding whether the reader may be offered, and re-checking the
// reader's answer before any of it reaches the engine. Nothing here calls anything.
import type { MembershipContext } from "../permissions";
import { canUseProgrammeIntegrity } from "./access";

export type NativeFormat = "pp" | "mpp";
export const NATIVE_FORMATS = [{ ext: "pp", label: "Asta Powerproject (.pp)" }, { ext: "mpp", label: "Microsoft Project (.mpp)" }] as const;
export const MAX_NATIVE_BYTES = 20 * 1024 * 1024;
export const NATIVE_SCHEMA = "plansure-native-1";
/** The only reader versions whose output has been checked against genuine files (tools/programme-integrity-worker/tests/run.py). */
export const VALIDATED_READER = { adapter: "plansure-mpxj-adapter-1.0.0", mpxj: "16.10.0" } as const;
export const nativeParserVersion = `mpxj-${VALIDATED_READER.mpxj}+${VALIDATED_READER.adapter}`;
/** How a source format is named in reports. */
export const sourceFormatLabel = (f: string): string => (f === "pp" ? "Asta Powerproject .pp, read by the PlanSure reader" : f === "mpp" ? "Microsoft Project .mpp, read by the PlanSure reader" : f);
export const isNativeFormat = (x: unknown): x is NativeFormat => x === "pp" || x === "mpp";

const OLE2 = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const SQLITE = [...new TextEncoder().encode("SQLite format 3"), 0];
const starts = (b: Uint8Array, sig: number[]) => b.length >= sig.length && sig.every((v, i) => b[i] === v);
/** What the file's own first bytes say it is. The name is never trusted on its own. */
export function sniffNativeFormat(bytes: Uint8Array): NativeFormat | null {
  if (starts(bytes, OLE2)) return "mpp";
  if (starts(bytes, SQLITE)) return "pp";
  return null;
}
const NAME = { pp: "Asta Powerproject", mpp: "Microsoft Project" } as const;
/** Checked in the browser before anything is sent, and again on the server before the reader is called. Null means it may go. */
export function nativeFileProblem(format: NativeFormat, bytes: Uint8Array): string | null {
  if (!bytes.length) return "This file is empty.";
  if (bytes.length > MAX_NATIVE_BYTES) return `This file is larger than 20 MB, which is the limit for ${NAME[format]} files. Nothing was sent or read.`;
  const actual = sniffNativeFormat(bytes);
  if (actual === format) return null;
  if (actual) return `This file is named .${format} but its contents are a ${NAME[actual]} file. Rename it or choose the right file. Nothing was sent or read.`;
  return format === "pp"
    ? "This isn't a Powerproject file PlanSure can read. It may be password-protected, damaged, or saved in the older Powerproject layout, which has not been validated yet. Nothing was sent or read."
    : "This isn't a Microsoft Project .mpp file, or the start of it is damaged. Nothing was sent or read.";
}

export type ReaderState = "ready" | "not_configured" | "unreachable" | "unverified" | "not_released";
const PREVIEW_SUFFIX = [".lovable.app", ".gpt-eng.com", ".gptengineer.run"];
/** Whether a host name is one of this project's previews (or this machine), as opposed to the published site or a custom domain. */
export function isPreviewHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (h === "localhost" || h === "127.0.0.1") return true;
  if (/^[a-z0-9-]+\.lovableproject(?:-dev)?\.com$/.test(h)) return true;
  const suffix = PREVIEW_SUFFIX.find((x) => h.endsWith(x));
  if (!suffix) return false;
  const labels = h.slice(0, -suffix.length).split(".");
  const first = labels[0] ?? "";
  if (labels.length === 1 && /^project--[0-9a-f-]{36}-dev$/.test(first)) return true;
  if (labels.length <= 2 && /^(?:id-preview|preview)(?:-[a-z0-9]+)?--.+$/.test(first)) return true;
  return labels.length === 2 && /^live--[0-9a-f-]{36}(?:-thr[_-][a-z0-9]+)?$/.test(first);
}
/**
 * Native files are offered on the published site only once the release has been approved and recorded in the server's own
 * PLANSURE_NATIVE_RELEASE setting. Before that they work in previews only, so entering the reader's address and token can never
 * switch them on for the published site by itself. This chooses behaviour; it never grants anyone access.
 */
export const nativeReleased = (hostname: string, releaseSetting: string | undefined): boolean => releaseSetting === "approved" || isPreviewHost(hostname);
export interface ReaderStatus { state: ReaderState }
const isObj = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
/**
 * Whether a reader's own health answer is good enough to offer native files. It must be exactly the validated versions, read both
 * formats, keep nothing and cut the reading process off from the network; anything else is "unverified" and the formats stay refused.
 */
export function readerVerified(health: unknown): boolean {
  if (!isObj(health) || health["ok"] !== true || health["service"] !== "plansure-native-reader" || health["schema"] !== NATIVE_SCHEMA) return false;
  if (health["adapter"] !== VALIDATED_READER.adapter || health["mpxj"] !== VALIDATED_READER.mpxj || health["storesFiles"] !== false) return false;
  if (health["networkIsolation"] !== "namespace" && health["networkIsolation"] !== "platform") return false;
  const f = health["formats"];
  return Array.isArray(f) && f.includes("pp") && f.includes("mpp") && health["maxBytes"] === MAX_NATIVE_BYTES;
}
export const READER_UNAVAILABLE: Record<Exclude<ReaderState, "ready">, string> = {
  not_configured: "Asta .pp and Microsoft Project .mpp files can't be read here yet. The PlanSure reader for them is built and checked against sample files, but it has not been deployed. Nothing was sent or read. To check this programme now, export it from your planning tool as a Primavera P6 .xer file if it offers one.",
  unreachable: "The PlanSure reader for Asta and Microsoft Project files isn't responding at the moment. Nothing was sent or read. Try again shortly, or use a Primavera P6 .xer export.",
  unverified: "The PlanSure reader for Asta and Microsoft Project files is not the validated version, so it is not being used. Nothing was sent or read.",
  not_released: "Asta .pp and Microsoft Project .mpp files can't be read here yet. Reading them is still being checked before release. Nothing was sent or read. To check this programme now, export it from your planning tool as a Primavera P6 .xer file if it offers one.",
};

/** Plain words for each refusal the reader or the server can give. Codes not listed fall back to a general message. */
const REFUSALS: Record<string, string> = {
  encrypted: "This file is password-protected, so it can't be read. Save a copy without the password and choose that.",
  encrypted_or_unsupported: "This Powerproject file couldn't be opened. It may be saved with a user name and password, which encrypts it. Save a copy without them and choose that.",
  damaged: "This file is damaged or cut short, so it can't be read reliably. Save it again from your planning tool.",
  mismatch: "The contents of this file don't match its file type.",
  unrecognised: "This isn't a Microsoft Project .mpp file.",
  unrecognised_pp: "This isn't a Powerproject file PlanSure can read. It may be password-protected or saved in the older Powerproject layout, which has not been validated yet.",
  not_asta: "This file is a database, but not an Asta Powerproject programme.",
  multiple_projects: "This file holds more than one project. Projects are never merged; save the one you want to check as its own file.",
  no_activities: "No activities could be read from this file.",
  too_many: "This programme is larger than 100,000 activities or 500,000 relationships.",
  too_large: "This file is larger than 20 MB, which is the limit for Asta and Microsoft Project files.",
  timeout: "This file took too long to read and was stopped.",
  busy: "The reader is busy with other files. Try again in a moment.",
  no_access: "You can't use PlanSure for this business or project, so the file was not sent.",
  consent: "The file was not sent because sending it was not confirmed.",
  cancelled: "Reading was cancelled.",
  not_configured: READER_UNAVAILABLE.not_configured, unreachable: READER_UNAVAILABLE.unreachable, unverified: READER_UNAVAILABLE.unverified, not_released: READER_UNAVAILABLE.not_released,
  bad_answer: "The reader's answer did not pass PlanSure's checks, so it was discarded.",
};
export const nativeRefusal = (code: string): string => `${REFUSALS[code] ?? "This file couldn't be read."} Nothing was assessed.`;

export interface NativeInventory { activities: number; relationships: number; calendars: number; fileTotals: { tasks: number; milestones: number; summaries: number; links: number } | null }
export interface NativeAnswer { programme: unknown; inventory: NativeInventory }
const count = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null);
/**
 * Re-checks what the reader returned against the file the person chose: the right schema and validated versions, the same format,
 * size and SHA-256 as the bytes in hand, and counts that agree with the programme it carries. Returns null for anything else, and
 * the caller discards the answer. The programme itself is still read field by field by the normalised reader afterwards.
 */
export function checkNativeAnswer(raw: unknown, expect: { format: NativeFormat; sha256: string; sizeBytes: number }): NativeAnswer | null {
  if (!isObj(raw) || raw["schema"] !== NATIVE_SCHEMA) return null;
  const parser = raw["parser"], source = raw["source"], inv = raw["inventory"], programme = raw["programme"];
  if (!isObj(parser) || parser["adapter"] !== VALIDATED_READER.adapter || parser["mpxj"] !== VALIDATED_READER.mpxj) return null;
  if (!isObj(source) || source["format"] !== expect.format || source["sha256"] !== expect.sha256 || source["sizeBytes"] !== expect.sizeBytes) return null;
  if (!isObj(programme) || programme["sourceFormat"] !== expect.format || !Array.isArray(programme["activities"]) || !Array.isArray(programme["relationships"])) return null;
  const read = isObj(inv) ? inv["read"] : null;
  if (!isObj(read)) return null;
  const activities = count(read["activities"]), relationships = count(read["relationships"]), calendars = count(read["calendars"]);
  if (activities === null || relationships === null || calendars === null) return null;
  if (activities !== programme["activities"].length || relationships !== programme["relationships"].length) return null;
  const file = isObj(inv) ? inv["file"] : null;
  let fileTotals: NativeInventory["fileTotals"] = null;
  if (expect.format === "pp") {
    if (!isObj(file)) return null;
    const tasks = count(file["tasks"]), milestones = count(file["milestones"]), summaries = count(file["summaries"]), links = count(file["links"]);
    if (tasks === null || milestones === null || summaries === null || links === null) return null;
    fileTotals = { tasks, milestones, summaries, links };
  }
  return { programme, inventory: { activities, relationships, calendars, fileTotals } };
}

/** Server-side gate, from reads made as the signed-in person. The same rule as the page, plus the project when one is named. */
export function nativeReadAllowed(i: { access: MembershipContext | null; activeMember: boolean; project: null | { viewable: boolean; programmesOn: boolean } }): boolean {
  if (!i.activeMember || !canUseProgrammeIntegrity(i.access)) return false;
  return i.project === null || (i.project.viewable && i.project.programmesOn);
}
