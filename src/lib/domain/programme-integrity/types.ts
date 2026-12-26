/** Canonical programme model of the Emerald Rock Programme Integrity engine (v0.1). Field presence matters: `undefined` means the source has no such field, `null` means it is empty. */
export type ActivityKind = "task" | "milestone" | "summary" | "wbs" | "loe" | "hammock" | "external";
export type ActivityStatus = "notStarted" | "inProgress" | "complete" | "unknown";
export type RelationshipType = "FS" | "SS" | "FF" | "SF";
export interface Activity {
  uid: string;
  code?: string | null | undefined;
  name?: string | null | undefined;
  kind: ActivityKind;
  status: ActivityStatus;
  /** Exported schedule-local values, never recalculated. */
  start?: string | null | undefined; finish?: string | null | undefined;
  actualStart?: string | null | undefined; actualFinish?: string | null | undefined;
  /** Source working hours. */
  durationHours?: number | null | undefined; remainingDurationHours?: number | null | undefined; totalFloatHours?: number | null | undefined;
  hardConstraint?: boolean | null | undefined; constraint?: string | null | undefined;
  calendarId?: string | null | undefined; wbs?: string | null | undefined;
  hasResource?: boolean | undefined; critical?: boolean | undefined;
  baselineStart?: string | null | undefined; baselineFinish?: string | null | undefined;
}
export interface Relationship { from: string; to: string; type: RelationshipType | null; lagHours: number | null }
export interface Capabilities { relationships?: boolean; resources?: boolean; actualDates?: boolean; calendar?: boolean; wbs?: boolean }
export interface Programme {
  name: string; sourceFormat: string; projectId?: string | undefined; dataDate?: string | null | undefined;
  activities: Activity[]; relationships: Relationship[]; calendarIds?: string[] | undefined; capabilities?: Capabilities | undefined; warnings?: string[] | undefined;
}
export type CheckStatus = "pass" | "fail" | "notAssessed" | "notApplicable";
export type Severity = "medium" | "high" | "critical";
/** Evidence for one activity or relationship. Every value comes from the imported file and is untrusted text. */
export type Finding = Record<string, unknown> & { uid?: string; code?: string | null; name?: string; reason?: string; from?: string; to?: string };
export interface CheckResult {
  id: string; label: string; status: CheckStatus; value: number | null; numerator: number | null; denominator: number | null;
  unit: string | null; threshold: number | null; weight: number; severity: Severity; findings: Finding[]; note: string;
}
export interface Profile {
  id: string;
  missingLogic: number; leads: number; lags: number; fs: number; hardConstraints: number; highFloat: number; negativeFloat: number; longDuration: number;
  invalidDates: number; missingResources: number; missedTasks: number; cpli: number; bei: number; highFloatDays: number; longDurationDays: number; hoursPerDay: number;
  allowedOpenStarts: string[]; allowedOpenFinishes: string[]; requireResourceLoading: boolean; weights: Record<string, number>;
}
export type ProfileOverrides = Partial<Omit<Profile, "weights">> & { weights?: Record<string, number> };
export interface ContractMilestone { uid: string; requiredFinish: string }
/** Only ever supplied by trusted server code holding independently generated scheduler output. No screen in the OS can set it. */
export interface TrustedScheduleEvidence { verified: boolean; source: string; testDelayHours?: number; projectFinishDelayHours?: number; remainingCriticalPathHours?: number; projectTotalFloatHours?: number }
export interface AssessOptions { profile?: ProfileOverrides; baseline?: Programme | null; contractMilestones?: ContractMilestone[]; trustedScheduleEvidence?: TrustedScheduleEvidence | null }
export interface Summary {
  activities: number; eligible: number; remaining: number; relationships: number; excludedActivities: number; excludedRelationships: number;
  score: number | null; coverage: number | null; provisional: boolean; requiresReview: boolean; passed: number; failed: number; notAssessed: number; notApplicable: number;
}
export interface Report {
  engineVersion: string; profile: Profile;
  programme: { name: string; sourceFormat: string; dataDate: string | null; projectId: string | null };
  summary: Summary; checks: CheckResult[]; importWarnings: string[]; excludedRelationships: Finding[]; disclaimer: string;
}
