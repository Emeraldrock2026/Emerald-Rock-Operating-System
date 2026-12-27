import { describe, expect, it } from "vitest";
import { comparisonActivityRows } from "./comparison-presentation";
import { mixedComparison } from "./comparison-presentation.fixture";

describe("comparison display, not matching", () => {
  it("uses the existing date, duration and logic differences and never calls added, deleted or summary rows unchanged", () => {
    const { comparison, labels } = mixedComparison(), before = JSON.stringify(comparison);
    expect(comparison.changed.map((a) => a.code)).toEqual(["DATE", "DURATION"]);
    expect(comparisonActivityRows(comparison, labels)).toEqual([{ code: "LOGIC", name: "LOGIC", status: "Changed" }, { code: "STEADY", name: "STEADY", status: "Unchanged" }]);
    expect(JSON.stringify(comparison)).toBe(before);
    expect(comparison.added.map((a) => a.code)).toEqual(["ADDED"]); expect(comparison.removed.map((a) => a.code)).toEqual(["DELETED"]);
  });
  it("flags both ends of deleted relationships as changed without changing activity-field counts", () => {
    const { comparison, labels } = mixedComparison();
    comparison.addedRelationships = []; comparison.removedRelationships = [["LOGIC", "STEADY", "FS", 0]];
    expect(comparisonActivityRows(comparison, labels).map((a) => a.status)).toEqual(["Changed", "Changed"]);
    expect(comparison.changed).toHaveLength(2);
  });
});
