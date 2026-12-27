import { compareRevisions } from "./revisions";
import type { Programme } from "./types";
import type { ActivityLabels } from "./presentation";

const task = (code: string) => ({ uid: code, code, name: code, kind: "task" as const, status: "notStarted" as const });
export function mixedComparison() {
  const old: Programme = { name: "Mixed", sourceFormat: "normalized", dataDate: "2026-12-27", activities: [task("DATE"), task("DURATION"), task("LOGIC"), task("STEADY"), task("DELETED")], relationships: [] };
  old.activities[0]!.finish = "2028-02-29"; old.activities[1]!.durationHours = 8;
  const current: Programme = structuredClone(old);
  current.activities[0]!.finish = "2028-03-01"; current.activities[1]!.durationHours = 16;
  current.activities = current.activities.filter((a) => a.code !== "DELETED"); current.activities.push(task("ADDED"));
  current.activities.push({ ...task("SUMMARY"), kind: "summary" });
  current.relationships = [{ from: "LOGIC", to: "ADDED", type: "SS", lagHours: 8 }];
  const comparison = compareRevisions(old, current);
  const labels: ActivityLabels = new Map(current.activities.map((a) => [a.uid, { code: a.code!, name: a.name!, comparisonEligible: a.kind !== "summary" }]));
  return { old, current, comparison, labels };
}
