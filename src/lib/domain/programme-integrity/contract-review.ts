// Manual contract review prompts: TypeScript port of v0.1 `src/contract-review.mjs`.
// Review prompts only: do not interpret any contract or automatically certify compliance.
export const CONTRACT_FORMS = ["Generic", "NEC3", "NEC4", "JCT"] as const;
export type ContractForm = (typeof CONTRACT_FORMS)[number];
type Prompt = readonly [id: string, label: string];
const generic: Prompt[] = [["scope", "Scope and programme inclusions"], ["milestones", "Contractual dates and sectional milestones"], ["access", "Access and interfaces"], ["approvals", "Design, submissions, approvals and procurement"], ["sequence", "Construction sequence and dependencies"], ["resources", "Resources and methodology"], ["risk", "Risk, allowances and assumptions"], ["progress", "Progress and revision narrative"]];
const nec: Prompt[] = [["completion", "Planned completion vs contractual Completion"], ["float", "Float and time-risk allowances"], ["acceptance", "Submission and acceptance record"], ["events", "Instructions and compensation-event effects"]];
const forms: Partial<Record<ContractForm, Prompt[]>> = { NEC3: nec, NEC4: nec, JCT: [["completion", "Completion and sectional dates"], ["information", "Information release schedule"], ["instructions", "Instructions, variations and extension-of-time record"]] };
export type ReviewStatus = "pending" | "reviewed" | "issue";
export interface ReviewEntry { status?: string; evidence?: string | null; reviewer?: string | null }
export interface ReviewItem { id: string; label: string; status: ReviewStatus; evidence: string | null; reviewer: string | null }
export interface ContractReview { form: ContractForm; items: ReviewItem[]; note: string }
export function contractReviewChecklist(form: string = "Generic", reviewerEvidence: Record<string, ReviewEntry | undefined> = {}): ContractReview {
  if (!(CONTRACT_FORMS as readonly string[]).includes(form)) throw Error("Unknown contract review profile");
  const f = form as ContractForm;
  return { form: f, items: [...generic, ...(forms[f] ?? [])].map(([id, label]) => {
    const entry = Object.hasOwn(reviewerEvidence, id) ? reviewerEvidence[id] : undefined;
    return { id, label, status: entry?.evidence && (entry.status === "reviewed" || entry.status === "issue") ? entry.status : "pending", evidence: entry?.evidence ?? null, reviewer: entry?.reviewer ?? null };
  }), note: "Review prompts only. Check signed contract, amendments, particulars, accepted programme and actual evidence; technical results do not establish acceptance, liability or entitlement." };
}
