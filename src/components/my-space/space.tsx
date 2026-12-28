import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, BadgeCheck, BarChart3, CalendarDays, ChevronRight, FileSignature, FileText, GraduationCap, NotebookPen, ScrollText, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ReactNode } from "react";
import { formatDateGB } from "@/lib/domain/dates";
import { quarterOf, type SpaceSection } from "@/lib/domain/my-space";
import { checkInsQuery, reviewsQuery, trainingQuery } from "@/lib/my-space-data";
import { CareerSection } from "./career";
import { CvSection } from "./cv";
import { DocumentsSection } from "./documents";
import { DocumentActionsCard, IssuedDocumentsSection } from "./issued-documents";
import { LeaveSection } from "./leave";
import { ConversationsSection } from "@/components/performance/conversations";
import { DevelopmentPlanSection } from "@/components/performance/development-plan";
import { PerformanceLink } from "@/components/performance/overview";
import { ReviewsSection } from "@/components/performance/reviews";
import { DiarySection, ProfileSection, TrainingSection } from "./sections";
import { CARD, type Viewer } from "./shared";
import { EmployeeDashboard } from "./dashboard";
import { TodoSection, TodoShortcut } from "./todo";
import { useTenant } from "@/lib/use-tenant";
import { leaveOverviewQuery } from "@/lib/leave-native-data";

/** One person's space. Which sections exist depends only on whether the viewer is that person. */
export function EmployeeSpace({ v, section, onSelect }: { v: Viewer; section: SpaceSection; onSelect: (s: SpaceSection) => void }) {
  const { user } = useTenant();
  switch (section) {
    case "todo": return v.isSelf ? <TodoSection tenantId={v.tenantId} userId={user.id} today={v.today} /> : null;
    case "diary": return v.isSelf ? <DiarySection v={v} /> : null;
    case "check-ins": return <ConversationsSection tenantId={v.tenantId} employeeId={v.employee.id} today={v.today} />;
    case "reviews": return <ReviewsSection tenantId={v.tenantId} employeeId={v.employee.id} today={v.today} />;
    case "development": return <DevelopmentPlanSection tenantId={v.tenantId} employeeId={v.employee.id} today={v.today} />;
    case "training": return <TrainingSection v={v} />;
    case "leave": return <LeaveSection v={v} />;
    case "profile": return <ProfileSection v={v} />;
    case "payslips": return <DocumentsSection v={v} kind="payslip" />;
    case "contracts": return <DocumentsSection v={v} kind="contract" />;
    case "documents": return <IssuedDocumentsSection v={v} />;
    case "cv": return <CvSection v={v} />;
    case "career": return <CareerSection v={v} onSelect={onSelect} />;
    default: return <Summary v={v} onSelect={onSelect} />;
  }
}

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
const TILE = "group inline-flex min-h-16 w-full items-center justify-center gap-3 rounded-lg border-2 border-primary/70 bg-card px-4 py-3 font-display text-base font-semibold text-foreground outline-hidden transition-colors hover:border-primary hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring";

/** The person at a glance: who they are, their leave, their development and their documents. Every figure is read, none assumed. */
function Summary({ v, onSelect }: { v: Viewer; onSelect: (s: SpaceSection) => void }) {
  const { user } = useTenant();
  const leave = useQuery(leaveOverviewQuery(v.tenantId, v.employee.id, v.today));
  const checkIns = useQuery(checkInsQuery(v.tenantId, v.employee.id));
  const reviews = useQuery(reviewsQuery(v.tenantId, v.employee.id));
  const training = useQuery(trainingQuery(v.tenantId, v.employee.id));
  const state = (q: { error: unknown; data: unknown }, line: () => ReactNode) => q.error ? <span className="text-destructive">Didn't load</span> : q.data === undefined ? "Loading…" : line();
  const now = quarterOf(v.today);
  const entitlement = leave.data?.entitlement.days;
  const balance = entitlement === null || entitlement === undefined ? null : { entitlement: Number(entitlement), booked: Number(leave.data?.approved ?? 0), pending: Number(leave.data?.pending ?? 0), remaining: Number(entitlement) - Number(leave.data?.approved ?? 0) - Number(leave.data?.pending ?? 0) };
  const used = balance && balance.entitlement > 0 ? Math.min(100, Math.max(0, ((balance.booked + balance.pending) / balance.entitlement) * 100)) : 0;
  const development: { section: SpaceSection; icon: typeof CalendarDays; label: string; line: ReactNode }[] = [
    { section: "check-ins", icon: CalendarDays, label: "Next Check-in", line: state(checkIns, () => {
      const next = checkIns.data!.checkIns.filter((c) => c.status === "scheduled" && c.scheduled_for >= v.today).sort((a, b) => a.scheduled_for.localeCompare(b.scheduled_for))[0];
      const open = checkIns.data!.actions.filter((a) => !a.done).length;
      return `${next ? formatDateGB(next.scheduled_for) : "None scheduled"} · ${open} open ${open === 1 ? "action" : "actions"}`;
    }) },
    { section: "reviews", icon: BarChart3, label: "Quarterly Review", line: state(reviews, () => {
      const r = reviews.data!.find((x) => x.review_year === now.year && x.review_quarter === now.quarter);
      return `Q${now.quarter} ${now.year}: ${r ? (r.status === "completed" ? "completed" : "open") : "not started"}`;
    }) },
    { section: "training", icon: GraduationCap, label: "Training", line: state(training, () => {
      const live = training.data!.filter((t) => t.status === "planned" || t.status === "in_progress").length;
      const expired = training.data!.filter((t) => t.expires_on && t.expires_on < v.today).length;
      return `${live} planned or in progress${expired ? ` · ${expired} expired` : ""}`;
    }) },
  ];
  const shortcuts: { section: SpaceSection; icon: typeof CalendarDays; label: string }[] = [
    { section: "payslips", icon: FileText, label: "Payslips" },
    { section: "contracts", icon: FileSignature, label: v.isSelf ? "My Contract" : "Contracts" },
    { section: "development", icon: BarChart3, label: "Development Plan" },
    { section: "career", icon: BadgeCheck, label: "Professional Profile" },
    { section: "documents", icon: FileText, label: "Documents & Policies" },
    { section: "profile", icon: UserRound, label: "Personal Details" },
    ...(v.isSelf ? [{ section: "diary" as const, icon: NotebookPen, label: "My Diary" }] : []),
    { section: "cv", icon: ScrollText, label: "CV" },
  ];
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[15px] text-muted-foreground">{v.isSelf ? "Your dashboard: today, the week ahead, what needs you, then your records." : "Shared records for this person. Their diary stays private to them."}</p>
        <Button type="button" className="h-11 px-5 text-[15px]" onClick={() => onSelect("leave")}><CalendarDays aria-hidden /> {v.isSelf ? "Book Leave" : "Leave"}</Button>
      </div>
      {v.isSelf ? <DocumentActionsCard v={v} onSelect={onSelect} /> : null}
      {v.isSelf ? <TodoShortcut tenantId={v.tenantId} userId={user.id} today={v.today} onOpen={() => onSelect("todo")} /> : null}
      {v.isSelf ? <EmployeeDashboard v={v} onSelect={onSelect} /> : null}
      <div className="grid gap-5 lg:grid-cols-2">
        <section aria-label="Profile and annual leave" className={CARD}>
          <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-5 border-b border-border pb-5">
            <span aria-hidden className="grid size-20 place-items-center rounded-full border-[3px] border-primary font-display text-2xl font-bold text-foreground">{initials(v.employee.full_name)}</span>
            <span className="min-w-0">
              <span className="block truncate font-display text-2xl font-bold text-foreground">{v.employee.full_name}</span>
              <span className="block truncate text-base text-muted-foreground">{v.employee.job_title || "No job title set"}</span>
            </span>
          </div>
          <div className="pt-5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h3 className="font-display text-xl font-bold text-foreground">Annual Leave</h3>
              {balance ? <p className="font-display text-base font-semibold text-primary">{balance.remaining} days remaining</p> : null}
            </div>
            {leave.error ? <p className="mt-2 text-sm text-destructive">Leave didn't load.</p>
              : leave.data === undefined ? <p className="mt-2 text-sm text-muted-foreground">Loading…</p>
              : !balance ? <p className="mt-2 text-sm text-muted-foreground">No leave period is set for today; no allowance is assumed.</p> : (
                <>
                  <div className="mt-3 h-3 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${balance.booked + balance.pending} of ${balance.entitlement} days booked or pending`}>
                    <div className="h-full rounded-full bg-primary" style={{ width: `${used}%` }} />
                  </div>
                  <p className="mt-2 text-sm text-muted-foreground">{balance.remaining} days remaining of {balance.entitlement} days ({balance.booked} days booked, {balance.pending} days pending)</p>
                </>
              )}
            <button type="button" onClick={() => onSelect("leave")} className="mt-3 inline-flex items-center gap-1.5 rounded font-display text-base font-semibold text-primary underline-offset-4 outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-ring">View Bookings <ArrowUpRight className="size-4" aria-hidden /></button>
          </div>
        </section>
        <section aria-labelledby="space-development" className={CARD}>
          <h3 id="space-development" className="font-display text-2xl font-bold text-foreground">{v.isSelf ? "My Development" : "Development"}</h3>
          <ul className="mt-3 divide-y divide-border border-t border-border">
            {development.map((d) => (
              <li key={d.section}>
                <button type="button" onClick={() => onSelect(d.section)} className="group grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-4 py-3 text-left outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
                  <span aria-hidden className="grid size-12 place-items-center rounded-lg bg-success-surface text-primary"><d.icon className="size-6" strokeWidth={1.6} /></span>
                  <span className="min-w-0"><span className="block font-display text-[17px] font-semibold text-foreground">{d.label}</span><span className="block text-sm text-muted-foreground">{d.line}</span></span>
                  <ChevronRight className="size-5 shrink-0 text-primary transition-transform group-hover:translate-x-0.5" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>
      {v.isSelf ? <p><PerformanceLink tenantId={v.tenantId} /></p> : null}
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-label="Documents and details">
        {shortcuts.map((s) => (
          <li key={s.section}><button type="button" onClick={() => onSelect(s.section)} className={TILE}><s.icon className="size-7 shrink-0 text-primary" strokeWidth={1.6} aria-hidden /> {s.label}</button></li>
        ))}
      </ul>
    </div>
  );
}
