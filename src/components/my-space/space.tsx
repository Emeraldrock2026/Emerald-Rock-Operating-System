import { useQuery } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";
import type { ReactNode } from "react";
import { formatDateGB } from "@/lib/domain/dates";
import { leaveBalance, quarterOf, spaceSections, type SpaceSection } from "@/lib/domain/my-space";
import { checkInsQuery, leaveQuery, reviewsQuery, trainingQuery } from "@/lib/my-space-data";
import { CvSection } from "./cv";
import { DocumentsSection } from "./documents";
import { LeaveSection } from "./leave";
import { CheckInsSection, DiarySection, ProfileSection, ReviewsSection, TrainingSection } from "./sections";
import { CARD, type Viewer } from "./shared";

/** One person's space. Which sections exist depends only on whether the viewer is that person. */
export function EmployeeSpace({ v, section, onSelect }: { v: Viewer; section: SpaceSection; onSelect: (s: SpaceSection) => void }) {
  switch (section) {
    case "diary": return v.isSelf ? <DiarySection v={v} /> : null;
    case "check-ins": return <CheckInsSection v={v} />;
    case "reviews": return <ReviewsSection v={v} />;
    case "training": return <TrainingSection v={v} />;
    case "leave": return <LeaveSection v={v} />;
    case "profile": return <ProfileSection v={v} />;
    case "payslips": return <DocumentsSection v={v} kind="payslip" />;
    case "contracts": return <DocumentsSection v={v} kind="contract" />;
    case "cv": return <CvSection v={v} />;
    default: return <Summary v={v} onSelect={onSelect} />;
  }
}

function Summary({ v, onSelect }: { v: Viewer; onSelect: (s: SpaceSection) => void }) {
  const leave = useQuery(leaveQuery(v.tenantId, v.employee.id));
  const checkIns = useQuery(checkInsQuery(v.tenantId, v.employee.id));
  const reviews = useQuery(reviewsQuery(v.tenantId, v.employee.id));
  const training = useQuery(trainingQuery(v.tenantId, v.employee.id));
  const state = (q: { error: unknown; data: unknown }, line: () => ReactNode) => q.error ? <span className="text-destructive">Didn't load.</span> : q.data === undefined ? "Loading…" : line();
  const now = quarterOf(v.today);
  const lines: Partial<Record<SpaceSection, ReactNode>> = {
    diary: "Private to you.",
    "check-ins": state(checkIns, () => {
      const next = checkIns.data!.checkIns.filter((c) => c.status === "scheduled" && c.scheduled_for >= v.today).sort((a, b) => a.scheduled_for.localeCompare(b.scheduled_for))[0];
      const open = checkIns.data!.actions.filter((a) => !a.done).length;
      return `${next ? `Next on ${formatDateGB(next.scheduled_for)}` : "None scheduled"} · ${open} open ${open === 1 ? "action" : "actions"}`;
    }),
    reviews: state(reviews, () => {
      const r = reviews.data!.find((x) => x.review_year === now.year && x.review_quarter === now.quarter);
      return `Q${now.quarter} ${now.year}: ${r ? (r.status === "completed" ? "completed" : "open") : "not started"}`;
    }),
    training: state(training, () => {
      const live = training.data!.filter((t) => t.status === "planned" || t.status === "in_progress").length;
      const expired = training.data!.filter((t) => t.expires_on && t.expires_on < v.today).length;
      return `${live} planned or in progress${expired ? ` · ${expired} expired` : ""}`;
    }),
    leave: state(leave, () => {
      const p = leave.data!.periods.find((x) => x.starts_on <= v.today && x.ends_on >= v.today);
      if (!p) return "No leave period is set for today; no allowance is assumed.";
      const b = leaveBalance(p, leave.data!.requests);
      return `${b.remaining} h remaining of ${b.entitlement} h (${b.booked} h booked, ${b.pending} h pending)`;
    }),
    profile: "Directory details and private contact details.",
    payslips: "By pay period.",
    contracts: "By effective date.",
    cv: "Branded PDF from real project history and completed training.",
  };
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {spaceSections(v.isSelf).filter((s) => s.value !== "summary").map((s) => (
        <li key={s.value}>
          <button type="button" onClick={() => onSelect(s.value)} className={`${CARD} group grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 text-left outline-hidden hover:border-primary focus-visible:ring-2 focus-visible:ring-ring`}>
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-foreground">{s.label}</span>
              <span className="block text-sm text-muted-foreground">{lines[s.value]}</span>
            </span>
            <ArrowRight className="size-4 shrink-0 text-muted-foreground group-hover:text-primary" aria-hidden />
          </button>
        </li>
      ))}
    </ul>
  );
}
