import { todayIn, type DateOnly } from "./dates";
/** Rules for project photos and documents. Mirrors database checks for the UI. */
export type FileModuleId = "photos" | "documents" | "drawings";

export interface FileModuleAccessInput {
  businessOn: boolean;
  projectOn: boolean;
  canView: boolean;
  canContribute: boolean;
  canManage: boolean;
}

export interface FileModuleAccess {
  visible: boolean;
  canUpload: boolean;
  /** Visible only because a project admin may still look at historic files. */
  historicOnly: boolean;
}

export function fileModuleAccess(i: FileModuleAccessInput): FileModuleAccess {
  const active = i.businessOn && i.projectOn;
  if (!i.canView) return { visible: false, canUpload: false, historicOnly: false };
  if (active) return { visible: true, canUpload: i.canContribute, historicOnly: false };
  if (i.canManage) return { visible: true, canUpload: false, historicOnly: true };
  return { visible: false, canUpload: false, historicOnly: false };
}

/**
 * A project feature appears in the project's menu, tabs, dashboard cards and shortcuts only while it is switched on for the
 * business and for the project (Dan, 26/12/2026). Switched off, it is hidden from everyone there, project admins included;
 * it stays listed under Setup → Project Modules, where it can be switched back on, and its records are kept.
 */
export const inProjectMenus = (a: FileModuleAccess): boolean => a.visible && !a.historicOnly;

/** Keeps letters, digits, dot, dash and underscore; never empty; max 120 chars keeping the extension. */
export function safeFileName(name: string): string {
  const cleaned = name.normalize("NFKD").replace(/[^\w.\-]+/g, "_").replace(/_+/g, "_").replace(/^[._]+/, "");
  const base = cleaned || "file";
  if (base.length <= 120) return base;
  const dot = base.lastIndexOf(".");
  const ext = dot > 0 && base.length - dot <= 10 ? base.slice(dot) : "";
  return base.slice(0, 120 - ext.length) + ext;
}

export function fileStoragePath(p: { tenantId: string; projectId: string; module: FileModuleId; fileId: string; uploadId: string; fileName: string }): string {
  return `${p.tenantId}/${p.projectId}/${p.module}/${p.fileId}/${p.uploadId}-${safeFileName(p.fileName)}`;
}

/** Comma-separated tags: trimmed, lower case, unique, 1–40 chars. */
export function parseTags(input: string): string[] {
  const out: string[] = [];
  for (const raw of input.split(",")) {
    const t = raw.trim().toLowerCase();
    if (t.length >= 1 && t.length <= 40 && !out.includes(t)) out.push(t);
  }
  return out;
}

export function titleFromFileName(name: string): string {
  const dot = name.lastIndexOf(".");
  return (dot > 0 ? name.slice(0, dot) : name).trim() || name;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export const MAX_FILE_BYTES = 50 * 1024 * 1024;

export function isImageMime(mime: string): boolean {
  return /^image\/(png|jpe?g|webp|gif|heic|heif|avif)$/i.test(mime);
}

export function photoRejection(file: { type: string; size: number }, module: FileModuleId): string | null {
  if (file.size > MAX_FILE_BYTES) return "Larger than 50 MB";
  if (file.size === 0) return "File is empty";
  if (module === "photos" && !file.type.startsWith("image/")) return "Not an image";
  return null;
}

/**
 * Photos in date order with one group per day. The day is when the photo was first added (its first version), in the
 * business's time zone, so a later replacement never moves it. Newest first by default; `newestFirst: false` reverses it.
 */
export function photosByDay<T extends { id: string; versions: readonly { version_no: number; uploaded_at: string }[] }>(photos: readonly T[], timeZone: string, newestFirst = true): { day: DateOnly | null; photos: T[] }[] {
  const firstAt = (p: T) => [...p.versions].sort((a, b) => a.version_no - b.version_no)[0]?.uploaded_at ?? null;
  const dir = newestFirst ? -1 : 1;
  const sorted = photos.map((p) => ({ p, at: firstAt(p) })).sort((a, b) => (a.at === null ? 1 : b.at === null ? -1 : dir * a.at.localeCompare(b.at)) || a.p.id.localeCompare(b.p.id));
  const out: { day: DateOnly | null; photos: T[] }[] = [];
  for (const { p, at } of sorted) {
    const day = at ? todayIn(timeZone, new Date(at)) : null;
    const last = out[out.length - 1];
    if (last && last.day === day) last.photos.push(p); else out.push({ day, photos: [p] });
  }
  return out;
}
