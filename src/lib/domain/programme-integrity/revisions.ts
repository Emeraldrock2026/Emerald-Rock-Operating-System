// Revision comparison: TypeScript port of v0.1 `src/revisions.mjs`. Exact stable activity-code matching only.
import { validateProgramme } from "./integrity";
import type { Activity, Programme } from "./types";

export const COMPARED_FIELDS = ["name", "kind", "start", "finish", "durationHours", "remainingDurationHours", "status", "actualStart", "actualFinish", "totalFloatHours", "constraint", "calendarId", "wbs"] as const;
export interface FieldChange { field: string; previous: unknown; current: unknown }
export type LinkChange = [from: string, to: string, type: string | null, lagHours: number | null];
export interface RevisionComparison {
  added: { code: string; name: string | null | undefined }[]; removed: { code: string; name: string | null | undefined }[];
  changed: { code: string; name: string | null | undefined; changes: FieldChange[] }[];
  addedRelationships: LinkChange[]; removedRelationships: LinkChange[]; note: string;
}
const get = (a: Activity, f: string): unknown => (a as unknown as Record<string, unknown>)[f] ?? null;
export function compareRevisions(previous: Programme, current: Programme): RevisionComparison {
  const keyMap = (p: Programme) => {
    validateProgramme(p);
    const m = new Map<string, Activity>();
    for (const a of p.activities.filter((a) => !["wbs", "summary", "loe", "hammock", "external"].includes(a.kind))) {
      if (!a.code || m.has(a.code)) throw Error("Revision matching requires unique, stable activity codes.");
      m.set(a.code, a);
    }
    return m;
  };
  const old = keyMap(previous), now = keyMap(current);
  const removed: RevisionComparison["removed"] = [], added: RevisionComparison["added"] = [], changed: RevisionComparison["changed"] = [];
  for (const [code, a] of old) {
    const b = now.get(code);
    if (!b) { removed.push({ code, name: a.name }); continue; }
    const changes = COMPARED_FIELDS.filter((f) => get(a, f) !== get(b, f)).map((f) => ({ field: f as string, previous: get(a, f), current: get(b, f) }));
    if (changes.length) changed.push({ code, name: b.name, changes });
  }
  for (const [code, b] of now) if (!old.has(code)) added.push({ code, name: b.name });
  const relKeys = (p: Programme) => {
    const u = new Map(p.activities.map((a) => [a.uid, a.code]));
    return new Set(p.relationships.filter((r) => u.get(r.from) && u.get(r.to)).map((r) => JSON.stringify([u.get(r.from), u.get(r.to), r.type, r.lagHours])));
  };
  const oldR = relKeys(previous), newR = relKeys(current);
  const addedRelationships = [...newR].filter((x) => !oldR.has(x)).map((x) => JSON.parse(x) as LinkChange);
  const removedRelationships = [...oldR].filter((x) => !newR.has(x)).map((x) => JSON.parse(x) as LinkChange);
  return { added, removed, changed, addedRelationships, removedRelationships, note: "Exact stable code matching only. External/unresolved links are excluded from relationship comparison; verify calendar definitions separately." };
}
