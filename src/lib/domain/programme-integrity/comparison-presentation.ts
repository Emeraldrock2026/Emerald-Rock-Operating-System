import type { ActivityLabels } from "./presentation";
import type { RevisionComparison } from "./revisions";

export type ComparisonStatus = "Changed" | "Unchanged" | "Added" | "Deleted";
/** Fixed status colours, never business branding. Text and icons carry the meaning without colour. */
export const COMPARISON_ROW_CLASS = {
  Changed: "border-l-4 border-l-destructive bg-destructive/5",
  Unchanged: "border-l-4 border-l-success bg-success-surface/50",
  Added: "border-l-4 border-l-destructive bg-destructive/5",
  Deleted: "border-l-4 border-l-destructive bg-destructive/5",
} satisfies Record<ComparisonStatus, string>;

/** Display only: the engine's field/relationship differences remain untouched, including all exported counts.
 * A changed relationship makes both its ends visibly Changed (not Unchanged), without inventing a field difference.
 * Labels come from the assessed file and survive the existing tab-only restoration; excluded kinds are never called unchanged.
 */
export function comparisonActivityRows(c: RevisionComparison, labels: ActivityLabels) {
  const added = new Set(c.added.map((a) => a.code));
  const removed = new Set(c.removed.map((a) => a.code));
  const changed = new Set(c.changed.map((a) => a.code));
  const logic = new Set([...c.addedRelationships, ...c.removedRelationships].flatMap((l) => [l[0], l[1]]));
  return [...labels.values()].filter((a) => a.comparisonEligible !== false && !added.has(a.code) && !removed.has(a.code) && !changed.has(a.code))
    .map((a) => ({ code: a.code, name: a.name, status: logic.has(a.code) ? "Changed" as const : "Unchanged" as const }));
}
