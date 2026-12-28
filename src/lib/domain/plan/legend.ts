import { isColour, PALETTE } from "./ops";
import type { PlanContent } from "./content";

/**
 * The legend printed under a programme. Automatic entries follow the colours the activities use; added items are kept
 * until someone removes them, used or not. Nothing here ever changes an activity: a legend item is a key, not a style.
 */
export interface LegendItem { colour: string; label: string }
export interface LegendEntry {
  colour: string;
  label: string;
  /** Someone added this item on purpose, so it stays even when no activity uses the colour. */
  manual: boolean;
  /** At least one task or milestone uses the colour. */
  used: boolean;
  /** What the legend would say with no label of its own; null when no activity uses the colour. */
  automatic: string | null;
  /** A used colour whose automatic wording has been replaced. */
  overridden: boolean;
}
export const MAX_LEGEND_ITEMS = 24;
export const MAX_LEGEND_LABEL = 40;
/** The printed sheet lists at most this many entries, then says how many more there are. */
export const MAX_LEGEND_PRINTED = 30;
export const UNLABELLED = "Unlabelled";

const key = (colour: string) => colour.toUpperCase();
const tidy = (label: string) => label.replace(/[\u0000-\u001f]/g, " ").slice(0, MAX_LEGEND_LABEL);

/** Reads stored added items: valid colours only, one per colour whatever its letter case, within the limit. */
export function readLegendItems(v: unknown): LegendItem[] {
  const out: LegendItem[] = [], seen = new Set<string>();
  for (const raw of Array.isArray(v) ? v.slice(0, 200) : []) {
    const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    if (!isColour(o["colour"]) || seen.has(key(o["colour"])) || out.length >= MAX_LEGEND_ITEMS) continue;
    seen.add(key(o["colour"]));
    out.push({ colour: key(o["colour"]), label: typeof o["label"] === "string" ? tidy(o["label"]) : "" });
  }
  return out;
}

function automatic(c: PlanContent): Map<string, string> {
  const who = new Map<string, Set<string>>();
  for (const a of c.activities) {
    if (a.kind === "summary") continue;
    const k = key(a.colour);
    if (!who.has(k)) who.set(k, new Set());
    if (a.responsibility.trim()) who.get(k)!.add(a.responsibility.trim());
  }
  return new Map([...who].map(([k, set]) => { const n = [...set]; return [k, n.length === 0 ? "Activity" : n.length <= 2 ? n.join(" / ") : "Various"]; }));
}

/**
 * One entry per colour: colours in use first, in the order they first appear, then added items nobody uses yet. A
 * colour that is both used and added appears once, with the added label. Labels kept for colours that are no longer
 * used and were never added on purpose are not shown.
 */
export function legendOf(c: PlanContent): LegendEntry[] {
  const auto = automatic(c), items = new Map(c.legendItems.map((i) => [key(i.colour), i]));
  const out: LegendEntry[] = [];
  for (const [colour, wording] of auto) {
    const item = items.get(colour), own = item ? item.label.trim() : (c.legend[colour] ?? "").trim();
    out.push({ colour, label: own || wording, manual: !!item, used: true, automatic: wording, overridden: !!own && own !== wording });
  }
  for (const [colour, item] of items) if (!auto.has(colour)) out.push({ colour, label: item.label.trim() || UNLABELLED, manual: true, used: false, automatic: null, overridden: false });
  return out;
}

/** Labels for colours nothing uses and nobody added are dropped when a programme is opened, so they cannot reappear later. */
export function pruneLegend(c: PlanContent): Record<string, string> {
  const keep = new Set(legendOf(c).filter((e) => !e.manual).map((e) => e.colour));
  return Object.fromEntries(Object.entries(c.legend).filter(([k]) => keep.has(key(k))));
}

/** Why an added item cannot be saved as given, in words for the person, or null. `except` is the item being edited. */
export function legendProblem(c: PlanContent, colour: string, label: string, except?: string): string | null {
  if (!isColour(colour)) return "Choose a colour, written like #08765E.";
  if (!label.trim()) return "Give the legend item a label.";
  if (label.trim().length > MAX_LEGEND_LABEL) return `Keep the label to ${MAX_LEGEND_LABEL} characters.`;
  if (c.legendItems.some((i) => key(i.colour) === key(colour) && key(i.colour) !== (except ? key(except) : ""))) return "That colour already has a legend item. Edit that one instead.";
  if (!except && c.legendItems.length >= MAX_LEGEND_ITEMS) return `A programme can hold up to ${MAX_LEGEND_ITEMS} added legend items. Remove one first.`;
  return null;
}

const without = (legend: Record<string, string>, colour: string) => Object.fromEntries(Object.entries(legend).filter(([k]) => key(k) !== key(colour)));

export function addLegendItem(c: PlanContent, colour: string, label: string): { content: PlanContent; problem: string | null } {
  const problem = legendProblem(c, colour, label);
  if (problem) return { content: c, problem };
  // The added label takes over from any earlier wording for this colour, so the two can never disagree.
  return { content: { ...c, legend: without(c.legend, colour), legendItems: [...c.legendItems, { colour: key(colour), label: tidy(label.trim()) }] }, problem: null };
}

/** Changes an added item's label or colour. Activities keep their own colours whatever happens here. */
export function editLegendItem(c: PlanContent, colour: string, patch: { colour?: string; label?: string }): { content: PlanContent; problem: string | null } {
  const at = c.legendItems.findIndex((i) => key(i.colour) === key(colour));
  if (at < 0) return { content: c, problem: null };
  const next = { colour: patch.colour === undefined ? c.legendItems[at]!.colour : patch.colour, label: patch.label === undefined ? c.legendItems[at]!.label : tidy(patch.label) };
  if (!isColour(next.colour)) return { content: c, problem: "Choose a colour, written like #08765E." };
  if (c.legendItems.some((i, j) => j !== at && key(i.colour) === key(next.colour))) return { content: c, problem: "That colour already has a legend item. Edit that one instead." };
  next.colour = key(next.colour);
  return { content: { ...c, legend: without(c.legend, next.colour), legendItems: c.legendItems.map((i, j) => (j === at ? next : i)) }, problem: null };
}

/** Removes an added item. A colour still used by activities goes back to its automatic wording. */
export function removeLegendItem(c: PlanContent, colour: string): PlanContent {
  return { ...c, legend: without(c.legend, colour), legendItems: c.legendItems.filter((i) => key(i.colour) !== key(colour)) };
}

/** Sets the wording for a colour: the added item's label when there is one, otherwise a label over the automatic wording. */
export function setLegendLabel(c: PlanContent, colour: string, label: string): PlanContent {
  if (!isColour(colour)) return c;
  if (c.legendItems.some((i) => key(i.colour) === key(colour))) return editLegendItem(c, colour, { label }).content;
  return { ...c, legend: { ...without(c.legend, colour), [key(colour)]: tidy(label) } };
}
/** Back to the automatic wording. */
export const resetLegendLabel = (c: PlanContent, colour: string): PlanContent => ({ ...c, legend: without(c.legend, colour) });

/** Colours offered for an activity bar: the legend first, then the standard palette, each once. */
export function colourChoices(c: PlanContent): string[] {
  return [...new Set([...legendOf(c).map((e) => e.colour), ...PALETTE.map(key)])];
}
