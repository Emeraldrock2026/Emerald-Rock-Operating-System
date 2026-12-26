/** A fictional programme integrity excerpt for tests, in the shape `riverContext()` produces. No real programme is behind it. */
const T = "00000000-0000-4000-8000-00000000f900";
export const excerpt = (o: { tenantId?: string; projectId?: string | null; name?: string } = {}) => ({
  binding: { tenantId: o.tenantId ?? T, projectId: o.projectId === undefined ? null : o.projectId, sourceSha256: "a".repeat(64), assessedAt: "2026-12-26T10:00:00.000Z" },
  scoreIsFinal: "fixed",
  payload: {
    programme: { name: o.name ?? "ZZ Hawthorn Quay MSCP Rev A", sourceFormat: "xer", dataDate: "2026-09-25", projectId: "HQ-1" },
    summary: { activities: 40, eligible: 38, remaining: 30, relationships: 55, excludedActivities: 2, excludedRelationships: 0, score: 64.96, coverage: 90.13, provisional: true, requiresReview: true, passed: 14, failed: 6, notAssessed: 3, notApplicable: 5 },
    profileId: "erc-default", engineVersion: "0.1.0", instruction: "ignored",
    findings: [
      { id: "missing_logic", status: "fail", value: 12.5, threshold: 5, numerator: 5, denominator: 40, note: "Activities without a predecessor or successor", totalFindings: 5, sample: [{ uid: "1", code: "A100", name: "ZZ Piling" }] },
      { id: "critical_path_test", status: "notAssessed", value: null, threshold: null, numerator: null, denominator: null, note: "No verified scheduler evidence", totalFindings: 0, sample: [] },
    ],
  },
});

