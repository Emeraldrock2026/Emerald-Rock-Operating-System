import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { ArrowRight, BellRing, CheckCircle2, FileClock, GraduationCap, RotateCcw } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/app/page-header";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { categoryLabel, hrs } from "@/components/time/sheet-view";
import { approvalInboxQuery } from "@/lib/approvals-data";
import { ExpenseApprovals } from "@/components/expenses/expense-approvals";
import { FlagInbox } from "@/components/diary/flags";
import { myLineManagerQuery, useMyNotifications, type MyNotifications } from "@/lib/notifications-data";
import { managerSentence, type Notification } from "@/lib/domain/notifications";
import { friendlyError } from "@/lib/db-errors";
import { decisionProblem, sheetBreakdown, type InboxLeave, type InboxTimesheet } from "@/lib/domain/approvals";
import { addDays, formatDateGB, formatTimestamp } from "@/lib/domain/dates";
import { dayLabelGB } from "@/lib/domain/home";
import { canSeeApprovals } from "@/lib/domain/navigation";
import { KIND_LABEL } from "@/lib/domain/timesheets";
import { useTenant } from "@/lib/use-tenant";

export const Route = createFileRoute("/_authenticated/t/$tenantId/approvals")({
  head: () => ({
    meta: [
      { title: "Notifications and approvals — Emerald Rock OS" },
      { name: "description", content: "Your own reminders, and leave requests and timesheets waiting for your decision." },
      { property: "og:title", content: "Notifications and approvals — Emerald Rock OS" },
      { property: "og:description", content: "Your own reminders, and leave requests and timesheets waiting for your decision." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ApprovalsPage,
});

const CARD = "rounded-lg border border-border bg-card";

function ApprovalsPage() {
  const { ctx, tenantId, user } = useTenant();
  const usable = !!ctx.access && ctx.access.status === "active" && ctx.access.tenantActive;
  // The same read as the menu and My Day. Everyone sees their own notifications; approvals appear only for people
  // the database says may decide something, and it alone decides which items.
  const mine = useMyNotifications(ctx, tenantId, user.id);
  const allowed = canSeeApprovals(ctx.access, mine.summary?.approver ?? false);
  const inbox = useQuery({ ...approvalInboxQuery(tenantId), enabled: allowed });
  const admin = inbox.data?.admin ?? mine.summary?.admin ?? false;

  if (!usable) return <p className="max-w-lg rounded-lg border bg-card p-5 text-sm text-muted-foreground">Notifications aren't available because your access to this business isn't active.</p>;
  return (
    <div className="max-w-4xl">
      <PageHeader title={allowed ? "Notifications And Approvals" : "Notifications"}
        description={allowed
          ? (admin ? "Your own reminders, then leave requests and submitted timesheets across the business that are waiting for a decision."
            : "Your own reminders, then leave requests and submitted timesheets from the people you line manage. You see only what you have been asked to decide.")
          : "Reminders about your own work and records. They clear by themselves once the thing behind them is done; no emails are sent."} />
      <div className="space-y-8">
        <ForYou mine={mine} approvals={allowed} />
        {mine.employeeId ? <FlagInbox tenantId={tenantId} timezone={ctx.tenant?.timezone ?? "Europe/London"} /> : null}
        {allowed ? (
          <>
            {inbox.isPending ? <p className="text-sm text-muted-foreground">Loading what is waiting…</p> : null}
            {inbox.error ? (
              <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-4 text-sm text-destructive">
                <span>Approvals didn't load. {friendlyError(inbox.error)} Nothing has been changed.</span>
                <Button variant="outline" size="sm" onClick={() => void inbox.refetch()}><RotateCcw className="size-4" aria-hidden /> Try Again</Button>
              </div>
            ) : null}
            {inbox.data ? (
              <>
                <section aria-labelledby="leave-h" className="space-y-3">
                  <h2 id="leave-h" className="text-sm font-semibold text-foreground">Leave Requests To Decide ({inbox.data.leave.length})</h2>
                  {inbox.data.leave.length === 0 ? <p className="text-sm text-muted-foreground">No leave requests are waiting.</p>
                    : <ul className="space-y-3">{inbox.data.leave.map((r) => <li key={`${r.id}:${r.version}`}><LeaveItem tenantId={tenantId} r={r} /></li>)}</ul>}
                  <p className="text-xs text-muted-foreground">Approved leave makes the person unavailable in the planner on those days. Annual leave is checked in days; birthday and other leave never debit annual.{admin ? "" : " Cancelling leave that is already booked stays with an Owner/Admin."}</p>
                </section>
                <section aria-labelledby="sheets-h" className="space-y-3">
                  <h2 id="sheets-h" className="text-sm font-semibold text-foreground">Timesheets To Decide ({inbox.data.timesheets.length})</h2>
                  {!inbox.data.timeOn ? <p className="text-sm text-muted-foreground">Time is switched off for this business, so there are no timesheets to decide.</p>
                    : inbox.data.timesheets.length === 0 ? <p className="text-sm text-muted-foreground">No timesheets are waiting.</p>
                    : <ul className="space-y-3">{inbox.data.timesheets.map((s) => <li key={`${s.id}:${s.version}`}><SheetItem tenantId={tenantId} s={s} /></li>)}</ul>}
                  {inbox.data.timeOn ? <p className="text-xs text-muted-foreground">Approved time is locked and reaches the client worklog. A returned timesheet goes back to the person with your reason. A project you can't open is not named and its work description is left out.</p> : null}
                </section>
                {inbox.data.timeOn ? <ExpenseApprovals tenantId={tenantId} admin={admin} /> : null}
              </>
            ) : null}
          </>
        ) : null}
      </div>
    </div>
  );
}

const TONE: Record<Notification["urgency"], string> = { overdue: "text-destructive", soon: "text-warning-foreground", open: "text-muted-foreground" };
const URGENCY_LABEL: Record<Notification["urgency"], string> = { overdue: "Needs attention", soon: "Soon", open: "Open" };

/** The person's own reminders. Approval alerts are left out here because the items themselves are listed below. */
function ForYou({ mine, approvals }: { mine: MyNotifications; approvals: boolean }) {
  const { ctx, tenantId } = useTenant();
  const timeOn = ctx.enabledModules.includes("timesheets");
  const own = mine.list.filter((n) => n.kind !== "approve_leave" && n.kind !== "approve_time" && n.kind !== "flag");
  const manager = useQuery({ ...myLineManagerQuery(tenantId, mine.employeeId ?? ""), enabled: !!mine.employeeId, retry: false });
  const row = "grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 text-sm hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring";
  const body = (n: Notification) => (
    <>
      {n.kind === "training" ? <GraduationCap className="size-4 shrink-0 text-muted-foreground" aria-hidden /> : n.kind === "action" ? <BellRing className="size-4 shrink-0 text-muted-foreground" aria-hidden /> : <FileClock className="size-4 shrink-0 text-muted-foreground" aria-hidden />}
      <span className="min-w-0">
        <span className="block truncate font-medium text-foreground">{n.title}</span>
        <span className="block text-xs text-muted-foreground"><span className={`font-medium ${TONE[n.urgency]}`}>{URGENCY_LABEL[n.urgency]}</span> · {n.detail}</span>
      </span>
      <span className="flex shrink-0 items-center gap-1 font-medium text-primary">Open <ArrowRight className="size-4" aria-hidden /></span>
    </>
  );
  return (
    <section aria-labelledby="for-you-h" className="space-y-3">
      <h2 id="for-you-h" className="text-sm font-semibold text-foreground">For You{mine.loading ? "" : ` (${own.length})`}</h2>
      {mine.failed.length ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-4 text-sm text-destructive">
          <span>Some notifications didn't load ({mine.failed.join(", ")}), so this list may be incomplete. Nothing has been changed.</span>
          <Button variant="outline" size="sm" onClick={mine.retry}><RotateCcw className="size-4" aria-hidden /> Try Again</Button>
        </div>
      ) : null}
      {mine.loading && !mine.failed.length ? <p className="text-sm text-muted-foreground">Checking what needs you…</p> : null}
      {!mine.loading && mine.employeeId === null && !mine.failed.length ? (
        <p className={`${CARD} p-5 text-sm text-muted-foreground`}>{mine.inactive
          ? "Your person record in this business is marked inactive, so there are no personal reminders to show. Ask an Owner/Admin if this is wrong."
          : "Your login isn't linked to a person record in this business, so there are no personal reminders to show. Ask an Owner/Admin to link it in People."}</p>
      ) : null}
      {!mine.loading && mine.employeeId && own.length === 0 && !mine.failed.length ? (
        <p className={`${CARD} flex items-center gap-2 p-5 text-sm text-muted-foreground`}><CheckCircle2 className="size-4 shrink-0" aria-hidden /> You have no notifications.{approvals ? " Anything waiting for your decision is listed below." : ""}</p>
      ) : null}
      {own.length ? (
        <ul className={`${CARD} divide-y overflow-hidden`}>
          {own.map((n) => (
            <li key={n.key}>
              {n.link.to === "time"
                ? <Link to="/t/$tenantId/time" params={{ tenantId }} search={{ week: n.link.week }} className={row}>{body(n)}</Link>
                : n.link.to === "space"
                ? <Link to="/t/$tenantId/people/me" params={{ tenantId }} search={{ section: n.link.section }} className={row}>{body(n)}</Link>
                : n.link.to === "finance"
                ? <Link to="/t/$tenantId/finance" params={{ tenantId }} search={{ view: "dashboard", project: n.link.project }} className={row}>{body(n)}</Link>
                : n.link.to === "library"
                ? <Link to="/t/$tenantId/library" params={{ tenantId }} search={{ tab: "approvals" }} className={row}>{body(n)}</Link>
                : <Link to="/t/$tenantId/approvals" params={{ tenantId }} className={row}>{body(n)}</Link>}
            </li>
          ))}
        </ul>
      ) : null}
      {mine.employeeId ? (
        <p className="text-sm text-muted-foreground" aria-label="Your line manager">
          {manager.isPending ? "Checking who your line manager is…" : manager.error ? "Your line manager didn't load." : managerSentence(manager.data ?? null, timeOn)}
        </p>
      ) : null}
      <p className="text-xs text-muted-foreground">Reminders cover your returned and draft timesheets, your open check-in actions, and training that has expired or expires within 30 days. They clear by themselves when dealt with; no emails or phone alerts are sent.</p>
    </section>
  );
}

function useDecision<T>(tenantId: string, fn: (input: T) => PromiseLike<{ error: unknown }>, done: (input: T) => string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: T) => { const { error } = await fn(input); if (error) throw error; return input; },
    onSuccess: (input) => toast.success(done(input)),
    onError: (e) => toast.error(friendlyError(e)),
    // The decision changes the inbox and counts, the person's timesheet or leave, and who is available in the planner.
    onSettled: () => Promise.all(["approvals", "time", "space", "calendar", "leave-native", "leave-reports"].map((k) => qc.invalidateQueries({ queryKey: ["tenant", tenantId, k] }))),
  });
}

function Decide({ id, refuseLabel, busy, onDecide }: { id: string; refuseLabel: string; busy: boolean; onDecide: (approve: boolean, reason: string) => void }) {
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const go = (approve: boolean) => {
    const p = decisionProblem(approve ? "approve" : "refuse", reason);
    setProblem(p);
    if (!p) onDecide(approve, reason.trim());
  };
  return (
    <form className="space-y-2 border-t px-4 py-3" onSubmit={(e) => e.preventDefault()}>
      <div className="grid gap-1">
        <Label htmlFor={`reason-${id}`}>Reason (needed to {refuseLabel.toLowerCase()}; optional when approving)</Label>
        <Textarea id={`reason-${id}`} rows={2} maxLength={1000} value={reason} onChange={(e) => { setReason(e.target.value); setProblem(null); }}
          aria-invalid={problem ? true : undefined} aria-describedby={problem ? `problem-${id}` : undefined} />
        {problem ? <p id={`problem-${id}`} role="alert" className="text-xs text-destructive">{problem}</p> : null}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" disabled={busy} onClick={() => go(true)}>Approve</Button>
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => go(false)}>{refuseLabel}</Button>
      </div>
    </form>
  );
}

function LeaveItem({ tenantId, r }: { tenantId: string; r: InboxLeave }) {
  const { ctx } = useTenant();
  const tz = ctx.tenant?.timezone ?? "Europe/London";
  const decide = useDecision(tenantId,
    (d: { approve: boolean; reason: string }) => supabase.rpc("decide_leave", { _tenant: tenantId, _request: r.id, _approve: d.approve, _note: d.reason, _version: r.version }),
    (d) => (d.approve ? "Leave approved." : "Leave declined."));
  return (
    <article className={CARD} aria-label={`Leave request from ${r.person}`}>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 px-4 py-3 text-sm">
        <div className="min-w-0">
          <h3 className="truncate font-medium text-foreground">{r.person}</h3>
          <p className="text-muted-foreground">
            <span className="font-mono">{formatDateGB(r.starts_on)}</span>{r.ends_on !== r.starts_on ? <> to <span className="font-mono">{formatDateGB(r.ends_on)}</span></> : null}
            {r.requested_at ? ` · asked ${formatTimestamp(r.requested_at, tz)}` : ""}
          </p>
        </div>
        <span className="shrink-0 font-medium tabular-nums text-foreground">{r.chargeDays ?? r.days.reduce((n, d) => n + (d.part === "am" || d.part === "pm" ? 0.5 : 1), 0)} days · {r.leaveType === "birthday" ? "Birthday" : "Annual"}</span>
      </div>
      {r.days.length ? (
        <ul className="flex flex-wrap gap-1.5 px-4 pb-3 text-xs" aria-label="Leave days used each day">
          {r.days.map((d) => <li key={d.date} className="rounded-md border px-2 py-1 tabular-nums text-muted-foreground">{dayLabelGB(d.date)}{d.part === "am" ? " · Morning" : d.part === "pm" ? " · Afternoon" : ""} · {d.part === "am" || d.part === "pm" ? "0.5 day" : "1 day"}</li>)}
        </ul>
      ) : null}
      {r.moved ? <p className="px-4 pb-3 text-sm">Changed dates: a new approval is required.</p> : null}
      {r.note ? <p className="px-4 pb-3 text-sm text-foreground"><span className="text-muted-foreground">Note from {r.person}: </span>{r.note}</p> : null}
      <Decide id={r.id} refuseLabel="Decline" busy={decide.isPending} onDecide={(approve, reason) => decide.mutate({ approve, reason })} />
    </article>
  );
}

function SheetItem({ tenantId, s }: { tenantId: string; s: InboxTimesheet }) {
  const { ctx } = useTenant();
  const tz = ctx.tenant?.timezone ?? "Europe/London";
  const b = sheetBreakdown(s.lines);
  const decide = useDecision(tenantId,
    (d: { approve: boolean; reason: string }) => supabase.rpc("decide_timesheet", { _timesheet: s.id, _version: s.version, _decision: d.approve ? "approve" : "return", _reason: d.reason }),
    (d) => (d.approve ? "Timesheet approved and locked." : "Timesheet returned for changes."));
  const dates = [...new Set(s.lines.map((l) => l.work_date))].sort();
  const split: [string, number][] = [["Chargeable", b.chargeable], ["Non-chargeable", b.nonChargeable], ["Internal", b.internal], ["Leave", b.leave], ["Planned", b.planned]];
  return (
    <article className={CARD} aria-label={`Timesheet from ${s.person}`}>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 px-4 py-3 text-sm">
        <div className="min-w-0">
          <h3 className="truncate font-medium text-foreground">{s.person}{s.own ? " (You)" : ""}</h3>
          <p className="text-muted-foreground">
            Week of <span className="font-mono">{formatDateGB(s.week_start)}</span> to <span className="font-mono">{formatDateGB(addDays(s.week_start, 6))}</span>
            {s.submitted_at ? ` · submitted ${formatTimestamp(s.submitted_at, tz)}` : ""}
          </p>
        </div>
        <span className="shrink-0 font-medium tabular-nums text-foreground">{hrs(s.hours)}</span>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 border-t px-4 py-3 text-sm sm:grid-cols-5" aria-label="Hours by type">
        {split.map(([label, value]) => (
          <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="font-medium tabular-nums text-foreground">{hrs(value)}</dd></div>
        ))}
      </dl>
      <details className="border-t px-4 py-3 text-sm">
        <summary className="cursor-pointer font-medium text-foreground">Work By Day ({s.lines.length} {s.lines.length === 1 ? "Line" : "Lines"})</summary>
        <div className="mt-3 space-y-3">
          {dates.map((date) => (
            <div key={date}>
              <p className="text-xs font-medium text-muted-foreground">{dayLabelGB(date)}</p>
              <ul className="mt-1 divide-y rounded-md border">
                {s.lines.filter((l) => l.work_date === date).map((l, i) => (
                  <li key={i} className="px-3 py-2">
                    <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-foreground">{l.kind === "internal" ? categoryLabel(l.internal_category) : l.project ?? "Project"}</p>
                        <p className="text-xs text-muted-foreground">{KIND_LABEL[l.kind]}{l.planned_hours != null ? ` · planned ${hrs(l.planned_hours)}` : ""}</p>
                      </div>
                      <span className="shrink-0 tabular-nums text-foreground">{hrs(l.actual_hours)}</span>
                    </div>
                    {l.client_narrative ? <p className="mt-1 whitespace-pre-wrap text-foreground"><span className="text-muted-foreground">Client narrative: </span>{l.client_narrative}</p> : null}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </details>
      {s.own ? (
        <p className="border-t px-4 py-3 text-sm text-muted-foreground">
          This is your own time. It can't be decided here; <Link to="/t/$tenantId/time" params={{ tenantId }} search={{ view: "approvals" }} className="font-medium text-primary underline-offset-2 hover:underline">open Time → Approvals</Link> to see who may approve it.
        </p>
      ) : <Decide id={s.id} refuseLabel="Return For Changes" busy={decide.isPending} onDecide={(approve, reason) => decide.mutate({ approve, reason })} />}
    </article>
  );
}
