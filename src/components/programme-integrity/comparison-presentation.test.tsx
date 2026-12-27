import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { RevisionComparisonPanel } from "./integrity-extras";
import { mixedComparison } from "@/lib/domain/programme-integrity/comparison-presentation.fixture";
import { runSessionAssessment } from "@/lib/domain/programme-integrity/session";

afterEach(cleanup);
describe("comparison status presentation", () => {
  it("shows explicit status labels, red changes and green unchanged rows, with UK dates and distinct added/deleted labels", () => {
    const { old, current, labels } = mixedComparison();
    const meta = { fileName: "current.json", sizeBytes: 10, sha256: "a".repeat(64), format: "json" as const, parserVersion: "test" };
    const result = runSessionAssessment({ current: { programme: current, meta }, baseline: { programme: old, meta }, profile: {}, context: { tenantId: "tenant", projectId: null, userId: "user" }, now: new Date("2026-12-27T13:00Z") });
    render(<RevisionComparisonPanel result={result} labels={labels} hoursPerDay={8} />);
    const changed = within(screen.getByRole("region", { name: "Activities changed" }));
    expect(changed.getAllByText("Changed", { exact: true })).toHaveLength(2);
    expect(changed.getByText(/29\/02\/2028 → 01\/03\/2028/)).toBeInTheDocument();
    expect(changed.getByText(/8 h.*→ 16 h/)).toBeInTheDocument();
    for (const text of ["DATE", "DURATION"]) expect(changed.getByText(`${text} · ${text}`, { exact: true }).closest("li")).toHaveClass("border-l-destructive", "bg-destructive/5");
    const steady = within(screen.getByRole("region", { name: "Activities Unchanged" }));
    expect(steady.getByText("Unchanged", { exact: true })).toHaveClass("text-success");
    expect(steady.getByText(/STEADY/).closest("li")).toHaveClass("border-l-success", "bg-success-surface/50");
    for (const [region, label] of [["Activities added", "Added"], ["Activities removed", "Deleted"], ["Activities With Relationship Changes Only", "Changed"]]) {
      const area = within(screen.getByRole("region", { name: region! }));
      expect(area.getByText(label!, { exact: true })).toHaveClass("text-destructive");
      expect(area.queryByText("Unchanged", { exact: true })).not.toBeInTheDocument();
    }
  });
});
