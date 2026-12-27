import { addDays, type DateOnly } from "./dates";

/**
 * Diary whereabouts: where a person says they are working on a day. One optional choice per day, set only by that
 * person. It is never a booking and uses up no hours. Mirrors the check constraint on diary_whereabouts.
 */
export const PLACES = [
  { code: "on_site", label: "On site", short: "Site" },
  { code: "remote", label: "Remote", short: "Rem" },
  { code: "office", label: "Office", short: "Off" },
  { code: "client_office", label: "Client's office", short: "Cli" },
  { code: "training_centre", label: "Training centre", short: "Trn" },
  { code: "other", label: "Other", short: "Oth" },
] as const;
export type PlaceCode = (typeof PLACES)[number]["code"];
export const isPlaceCode = (v: unknown): v is PlaceCode => PLACES.some((p) => p.code === v);
export const DETAIL_MAX = 80;

export interface Whereabouts { employee_id: string; day: DateOnly; place: PlaceCode; detail: string }

/** "On site", or "Other: Leeds depot" when a short detail was added. An unknown code is never shown as a place. */
export function placeLabel(place: string, detail = ""): string | null {
  const p = PLACES.find((x) => x.code === place);
  if (!p) return null;
  const d = detail.trim();
  return d ? `${p.label}: ${d}` : p.label;
}

export const whereKey = (employeeId: string, day: DateOnly) => `${employeeId}|${day}`;
export function indexWhereabouts(rows: readonly Whereabouts[]): Map<string, Whereabouts> {
  return new Map(rows.map((r) => [whereKey(r.employee_id, r.day), r]));
}

/** What saving a choice does: nothing when unchanged, a clear when emptied, otherwise a set. The detail is trimmed and capped. */
export type WhereChange = { do: "none" } | { do: "clear" } | { do: "set"; place: PlaceCode; detail: string };
export function whereChange(current: Pick<Whereabouts, "place" | "detail"> | undefined, place: string, detail = ""): WhereChange {
  if (!isPlaceCode(place)) return current ? { do: "clear" } : { do: "none" };
  const d = detail.trim().slice(0, DETAIL_MAX);
  return current && current.place === place && current.detail === d ? { do: "none" } : { do: "set", place, detail: d };
}

/** Today and the six days after it: the "week ahead" on the employee dashboard. */
export const weekAhead = (today: DateOnly): DateOnly[] => Array.from({ length: 7 }, (_, i) => addDays(today, i));
