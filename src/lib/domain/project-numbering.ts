/**
 * Project numbering standard (ERMS 01 Naming Convention Standards, ERG-STD-ADM-001 P01): COMPANY-YY-NNNN-SECTOR-SERVICE.
 * The database issues and guards every number; this file only mirrors the rules for forms, previews and the launch review.
 * A business without numbering settings keeps its simple sequential references and none of this applies to it.
 */
export interface Code { code: string; label: string }

/** Labels are exactly those in ERG-STD-ADM-001 P01 section 5. BUI is not in the standard: it is a legacy code on issued proposals, kept selectable with no expansion. */
export const LEGACY_LABEL = "Legacy code in use";
export const SECTORS: readonly Code[] = [
  { code: "LOG", label: "Industrial & Logistics" }, { code: "COM", label: "Commercial" }, { code: "RES", label: "Residential" },
  { code: "DAT", label: "Data Centres" }, { code: "EDU", label: "Education" }, { code: "HLT", label: "Healthcare" },
  { code: "CUS", label: "Custodial" }, { code: "DEF", label: "Defence" }, { code: "RAI", label: "Rail" },
  { code: "AVI", label: "Aviation" }, { code: "INF", label: "Infrastructure" }, { code: "ENE", label: "Energy" },
  { code: "RET", label: "Retail" }, { code: "MIX", label: "Mixed Use" }, { code: "FAC", label: "Facades" },
  { code: "ROF", label: "Roofing" }, { code: "DEV", label: "Development" }, { code: "BUI", label: LEGACY_LABEL },
];

/** Labels are exactly those in ERG-STD-ADM-001 P01 section 6. REM is a legacy code in use, kept selectable with no expansion. */
export const SERVICES: readonly Code[] = [
  { code: "TND", label: "Tender Planning" }, { code: "PRE", label: "Pre-construction Planning" }, { code: "BAS", label: "Baseline Programme" },
  { code: "PM", label: "Programme Management" }, { code: "PC", label: "Project Controls" }, { code: "FPL", label: "Forensic Planning" },
  { code: "CLM", label: "Claims Support" }, { code: "RES", label: "Resource Planning" }, { code: "AUD", label: "Programme Audit" },
  { code: "ADV", label: "Advisory" }, { code: "PMO", label: "PMO Support" }, { code: "TRN", label: "Training" },
  { code: "INT", label: "Internal Project" }, { code: "REM", label: LEGACY_LABEL },
];

export const isSector = (c: string) => SECTORS.some((s) => s.code === c);
export const isService = (c: string) => SERVICES.some((s) => s.code === c);
export const codeLabel = (list: readonly Code[], code: string | null | undefined) => list.find((c) => c.code === code)?.label ?? null;
export const optionLabel = (c: Code) => `${c.code} · ${c.label}`;

const pad = (n: number, width: number) => String(n).padStart(width, "0");

export function formatProjectReference(company: string, year2: number, number: number, sector: string, service: string): string {
  return `${company}-${pad(year2, 2)}-${pad(number, 4)}-${sector}-${service}`;
}

export interface ParsedReference { company: string; year2: number; number: number; sector: string; service: string }

/** Reads a standard reference; null for anything else, including the old PREFIX-0001 style. */
export function parseProjectReference(reference: string): ParsedReference | null {
  const m = /^([A-Z0-9]{2,6})-(\d{2})-(\d{4})-([A-Z]{3})-([A-Z]{2,3})$/.exec(reference.trim());
  if (!m) return null;
  const [, company, yy, nnnn, sector, service] = m as unknown as [string, string, string, string, string, string];
  if (!isSector(sector) || !isService(service) || Number(nnnn) < 1) return null;
  return { company, year2: Number(yy), number: Number(nnnn), sector, service };
}

export interface NumberingSettings { reserved_through: number; next_number: number | null; confirmed_at: string | null; version: number }
export interface RegisterEntry {
  id: string; number: number; year2: number; sector: string; service: string; reference: string; source: "issued" | "historic";
  title: string; note: string; project_id: string | null; opportunity_id: string | null; created_at: string;
}

export type NumberingState = "off" | "awaiting" | "live";
/** off: the business keeps simple references. awaiting: the standard applies but nothing is issued until the next number is confirmed. */
export const numberingState = (s: NumberingSettings | null | undefined): NumberingState => (!s ? "off" : s.next_number === null ? "awaiting" : "live");

/** The highest number known to be used: the reserved range or anything in the register, whichever is higher. */
export function highestKnown(s: NumberingSettings, register: readonly Pick<RegisterEntry, "number">[]): number {
  return register.reduce((m, r) => Math.max(m, r.number), s.reserved_through);
}

export type Checked<T, K extends string> = { ok: true; value: T } | { ok: false; errors: Partial<Record<K, string>> };

/** The next number must be stated and confirmed by the owner; it is never assumed to be the one after the highest known. */
export function checkNextNumber(f: { next: string; confirmed: boolean }, s: NumberingSettings, register: readonly Pick<RegisterEntry, "number">[]): Checked<number, "next" | "confirmed"> {
  const errors: Partial<Record<"next" | "confirmed", string>> = {};
  const raw = f.next.trim();
  const n = /^\d{1,4}$/.test(raw) ? Number(raw) : NaN;
  const floor = Math.max(highestKnown(s, register), (s.next_number ?? 1) - 1);
  if (Number.isNaN(n)) errors.next = "Enter the next number as up to four digits.";
  else if (n <= floor) errors.next = `It must be above ${pad(floor, 4)}, the highest number known or already issued.`;
  if (!f.confirmed) errors.confirmed = "Tick to confirm you have reviewed the register.";
  if (Object.keys(errors).length || Number.isNaN(n)) return { ok: false, errors };
  return { ok: true, value: n };
}

export interface HistoricForm { year2: string; number: string; sector: string; service: string; title: string; note: string; project_id: string }
export interface HistoricPayload { year2: number; number: number; sector: string; service: string; title: string; note: string; project_id: string | null }

/** A historic reference is typed exactly as it was issued. It never moves the automatic sequence, and it can never be a number not yet reached. */
export function checkHistoric(f: HistoricForm, s: NumberingSettings, register: readonly Pick<RegisterEntry, "number">[]): Checked<HistoricPayload, keyof HistoricForm> {
  const errors: Partial<Record<keyof HistoricForm, string>> = {};
  const yy = /^\d{2}$/.test(f.year2.trim()) ? Number(f.year2) : NaN;
  const n = /^\d{1,4}$/.test(f.number.trim()) ? Number(f.number) : NaN;
  if (Number.isNaN(yy)) errors.year2 = "Enter the two-digit year on the reference.";
  if (Number.isNaN(n) || n < 1) errors.number = "Enter the four-digit number, 0001 to 9999.";
  else if (register.some((r) => r.number === n)) errors.number = `${pad(n, 4)} is already in the register.`;
  else if (s.next_number !== null && n >= s.next_number) errors.number = `${pad(n, 4)} hasn't been reached yet. Only earlier numbers can be registered as historic.`;
  if (!isSector(f.sector)) errors.sector = "Choose the sector on the reference.";
  if (!isService(f.service)) errors.service = "Choose the service on the reference.";
  const title = f.title.trim(), note = f.note.trim();
  if (title.length > 200 || (!f.project_id && !title)) errors.title = "Say what this number was used for, up to 200 characters.";
  if (note.length > 500) errors.note = "Keep the note to 500 characters.";
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, value: { year2: yy, number: n, sector: f.sector, service: f.service, title, note, project_id: f.project_id || null } };
}

/** What would be issued if a number were taken now. A preview only: nothing is reserved by showing it, and someone else may take it first. */
export function previewNextReference(s: NumberingSettings | null | undefined, company: string, today: string, sector: string, service: string): string | null {
  if (!s || s.next_number === null || s.next_number > 9999 || !isSector(sector) || !isService(service)) return null;
  return formatProjectReference(company, Number(today.slice(2, 4)), s.next_number, sector, service);
}

export interface ReviewItem { kind: "unnumbered" | "unconfirmed" | "beyond_reserved"; text: string }

/** The launch review: what an owner should look at before confirming the next number. */
export function reviewItems(s: NumberingSettings, register: readonly RegisterEntry[], projects: readonly { id: string; reference: string; number_id: string | null }[]): ReviewItem[] {
  const out: ReviewItem[] = [];
  const bare = projects.filter((p) => !p.number_id);
  if (bare.length) out.push({ kind: "unnumbered", text: `${bare.length} ${bare.length === 1 ? "project has" : "projects have"} no reference under the standard yet: ${bare.map((p) => p.reference).join(", ")}.` });
  const beyond = register.filter((r) => r.number > s.reserved_through && r.source === "historic");
  if (beyond.length && s.next_number === null) out.push({ kind: "beyond_reserved", text: `Registered above ${pad(s.reserved_through, 4)}: ${beyond.map((r) => pad(r.number, 4)).join(", ")}. The next number must be above ${pad(highestKnown(s, register), 4)}.` });
  if (s.next_number === null) out.push({ kind: "unconfirmed", text: "The next number has not been confirmed, so no new number can be issued." });
  return out;
}

/** Search text for a project: its reference and every former reference. */
export const referenceMatches = (q: string, reference: string, aliases: readonly string[] = []) => {
  const needle = q.trim().toLowerCase();
  return !needle || reference.toLowerCase().includes(needle) || aliases.some((a) => a.toLowerCase().includes(needle));
};
export const fourDigits = (n: number) => pad(n, 4);
