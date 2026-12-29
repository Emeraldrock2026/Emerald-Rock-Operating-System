import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent, type ReactNode } from "react";
import { AlertTriangle, ArrowLeft, ArrowRight, CalendarCheck, CalendarClock, CheckCircle2, ClipboardList, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { friendlyError } from "@/lib/db-errors";
import { PersonRateCard } from "@/components/finance/person-rate";
import { canSeeFinance } from "@/lib/domain/navigation";
import { useTenant } from "@/lib/use-tenant";
import { formatDateGB, formatTimestamp, isDateOnly, type DateOnly } from "@/lib/domain/dates";
import {
  byStage, canTick, CATEGORIES, CATEGORY_LABEL, checkDecision, checkHeld, checkReview, checkStart, checkTask, DEFAULT_WEEKS_TEXT, dueText, eventText, nextReview,
  OUTCOME_LABEL, OUTCOMES, OWNER_LABEL, OWNERS, parseReviewWeeks, planProgress, planStatus, probationSummary, reviewState, sortPlans, STAGE_LABEL, STAGES, STATUS_LABEL,
  startText, suggestReviewDates, taskState, type PlanStatus, type StarterPlan, type StarterReview, type StarterTask, type StartForm,
} from "@/lib/domain/starters";
import { employeesQuery } from "@/lib/people";
import { recordDecision, removeReview, removeTask, saveReview, saveTask, setProbation, setReviewHeld, setTaskDone, startersKey, startersQuery, startOnboarding } from "@/lib/starters-data";

const CARD = "rounded-lg border border-border bg-card p-5 shadow-card";
const LINK = "inline-flex items-center gap-1 rounded font-display text-sm font-semibold text-primary underline-offset-4 outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-ring";
const PILL = "inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold";
const TONE = { bad: "bg-destructive/10 text-destructive", ok: "bg-success-surface text-success", soft: "bg-muted text-muted-foreground", warn: "bg-warning-surface text-warning-foreground" } as const;
const STATUS_TONE: Record<PlanStatus, keyof typeof TONE> = { attention: "bad", open: "warn", complete: "ok" };
const andList = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/** One mutation for every change: says what went wrong in plain words and always re-reads the plans afterwards. */
function useAct(tenantId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { run: () => Promise<unknown>; done?: string }) => { await v.run(); return v.done; },
    onSuccess: (done) => { if (done) toast.success(done); },
    onError: (e) => toast.error(friendlyError(e)),
    onSettled: () => qc.invalidateQueries({ queryKey: startersKey(tenantId) }),
  });
}

export const newStartForm = (today: DateOnly): StartForm => ({ start: today, probation: true, weeksText: DEFAULT_WEEKS_TEXT });

/** Start date, whether probation applies, and the review weeks with the dates they give. Used when adding a person and when starting a plan later. */
export function StartFields({ id, value, onChange }: { id: string; value: StartForm; onChange: (v: StartForm) => void }) {
  const w = value.probation ? parseReviewWeeks(value.weeksText) : null;
  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-start`}>Start Date</Label>
        <Input id={`${id}-start`} type="date" value={value.start} onChange={(e) => onChange({ ...value, start: e.target.value })} className="w-44" />
        <p className="text-xs text-muted-foreground">Checklist due dates are worked out from this date and can be changed afterwards.</p>
      </div>
      <div className="flex items-center gap-2">
        <Checkbox id={`${id}-probation`} checked={value.probation} onCheckedChange={(c) => onChange({ ...value, probation: c === true })} />
        <Label htmlFor={`${id}-probation`}>Probation Applies</Label>
      </div>
      {value.probation ? (
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-weeks`}>Review Weeks After The Start Date</Label>
          <Input id={`${id}-weeks`} value={value.weeksText} onChange={(e) => onChange({ ...value, weeksText: e.target.value })} inputMode="numeric" className="w-44" />
          <p className={`text-xs ${w && "problem" in w ? "text-destructive" : "text-muted-foreground"}`} aria-live="polite">
            {w && "problem" in w ? w.problem : w && isDateOnly(value.start) ? `Reviews on ${andList(suggestReviewDates(value.start, w.weeks).map((x) => formatDateGB(x.date)))}. Weeks 4, 8 and 12 are a suggestion; change them to suit.` : "Weeks 4, 8 and 12 are a suggestion; change them to suit."}
          </p>
        </div>
      ) : <p className="text-xs text-muted-foreground">No probation: no review dates are created and no outcome can be recorded. It can be switched on later.</p>}
    </div>
  );
}

/** Explicit start for someone already in People. Nothing is created for existing people unless this is used. */
export function StartPlanDialog({ tenantId, employee, today, variant }: { tenantId: string; employee: { id: string; full_name: string }; today: DateOnly; variant?: "outline" | "default" }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<StartForm>(() => newStartForm(today));
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const act = useAct(tenantId);
  const submit = (ev: FormEvent) => {
    ev.preventDefault();
    const v = checkStart(form, today);
    if ("problem" in v) { toast.error(v.problem); return; }
    act.mutate({ run: async () => {
      const r = await startOnboarding(tenantId, employee.id, { ...v, requestId });
      toast.success(r.existing ? `${employee.full_name} already has an onboarding plan, so nothing was added.` : `Onboarding plan started for ${employee.full_name} from ${formatDateGB(v.start)}.`);
      setOpen(false); setRequestId(crypto.randomUUID());
    } });
  };
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button type="button" variant={variant ?? "outline"}><ClipboardList className="size-4" aria-hidden /> Start Onboarding Plan</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Start Onboarding For {employee.full_name}</DialogTitle>
          <DialogDescription>Creates the standard checklist and, with probation, the review dates. Each person has one plan; nothing is ticked or decided for you.</DialogDescription>
        </DialogHeader>
        <form id={`start-${employee.id}`} onSubmit={submit}><StartFields id={`sp-${employee.id}`} value={form} onChange={setForm} /></form>
        <DialogFooter><Button type="submit" form={`start-${employee.id}`} disabled={act.isPending}>{act.isPending ? "Starting…" : "Start Plan"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Choice<T extends string>({ id, label, value, options, labels, onChange }: { id: string; label: string; value: T; options: readonly T[]; labels: Record<T, string>; onChange: (v: T) => void }) {
  return (
    <div className="min-w-0 space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Select value={value} onValueChange={(v) => onChange(v as T)}>
        <SelectTrigger id={id}><SelectValue /></SelectTrigger>
        <SelectContent>{options.map((o) => <SelectItem key={o} value={o}>{labels[o]}</SelectItem>)}</SelectContent>
      </Select>
    </div>
  );
}

function TaskDialog({ tenantId, plan, task, children }: { tenantId: string; plan: StarterPlan; task: StarterTask | null; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const blank = () => ({ stage: task?.stage ?? "first_week", category: task?.category ?? "other", owner: task?.owner ?? "hr", title: task?.title ?? "", due: task?.due_on ?? plan.start_date });
  const [f, setF] = useState(blank);
  const act = useAct(tenantId);
  const submit = (ev: FormEvent) => {
    ev.preventDefault();
    const problem = checkTask(f, plan.start_date);
    if (problem) { toast.error(problem); return; }
    act.mutate({ run: async () => { await saveTask(tenantId, plan.id, task ? { id: task.id, version: task.version } : null, { ...f, title: f.title.trim() }); setOpen(false); }, done: task ? "Task saved." : "Task added." });
  };
  const fid = `task-${task?.id ?? `new-${plan.id}`}`;
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (o) setF(blank()); }}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>{task ? "Change Task" : "Add Task"}</DialogTitle><DialogDescription>For {plan.full_name}. Keep it to what needs doing; no personal notes.</DialogDescription></DialogHeader>
        <form id={fid} onSubmit={submit} className="space-y-3">
          <div className="space-y-1.5"><Label htmlFor={`${fid}-title`}>Task</Label><Input id={`${fid}-title`} value={f.title} maxLength={160} onChange={(e) => setF({ ...f, title: e.target.value })} /></div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Choice id={`${fid}-stage`} label="Stage" value={f.stage} options={STAGES} labels={STAGE_LABEL} onChange={(stage) => setF({ ...f, stage })} />
            <Choice id={`${fid}-owner`} label="Responsible" value={f.owner} options={OWNERS} labels={OWNER_LABEL} onChange={(owner) => setF({ ...f, owner })} />
            <Choice id={`${fid}-cat`} label="Topic" value={f.category} options={CATEGORIES} labels={CATEGORY_LABEL} onChange={(category) => setF({ ...f, category })} />
            <div className="space-y-1.5"><Label htmlFor={`${fid}-due`}>Due Date</Label><Input id={`${fid}-due`} type="date" value={f.due} onChange={(e) => setF({ ...f, due: e.target.value })} /></div>
          </div>
        </form>
        <DialogFooter><Button type="submit" form={fid} disabled={act.isPending}>{act.isPending ? "Saving…" : task ? "Save Task" : "Add Task"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ReviewDialog({ tenantId, plan, review, children }: { tenantId: string; plan: StarterPlan; review: StarterReview | null; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const blank = () => ({ label: review?.label ?? "Probation review", due: review?.due_on ?? "" });
  const [f, setF] = useState(blank);
  const act = useAct(tenantId);
  const fid = `review-${review?.id ?? `new-${plan.id}`}`;
  const submit = (ev: FormEvent) => {
    ev.preventDefault();
    const problem = checkReview(f, plan.start_date);
    if (problem) { toast.error(problem); return; }
    act.mutate({ run: async () => { await saveReview(tenantId, plan.id, review ? { id: review.id, version: review.version } : null, { label: f.label.trim(), due: f.due }); setOpen(false); }, done: review ? "Review date saved." : "Review date added." });
  };
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (o) setF(blank()); }}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>{review ? "Change Review Date" : "Add Review Date"}</DialogTitle><DialogDescription>For {plan.full_name}, start date {formatDateGB(plan.start_date)}.</DialogDescription></DialogHeader>
        <form id={fid} onSubmit={submit} className="space-y-3">
          <div className="space-y-1.5"><Label htmlFor={`${fid}-label`}>Review</Label><Input id={`${fid}-label`} value={f.label} maxLength={80} onChange={(e) => setF({ ...f, label: e.target.value })} /></div>
          <div className="space-y-1.5"><Label htmlFor={`${fid}-due`}>Review Date</Label><Input id={`${fid}-due`} type="date" value={f.due} onChange={(e) => setF({ ...f, due: e.target.value })} className="w-44" /></div>
        </form>
        <DialogFooter><Button type="submit" form={fid} disabled={act.isPending}>{act.isPending ? "Saving…" : "Save Review Date"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function HeldDialog({ tenantId, plan, review, today }: { tenantId: string; plan: StarterPlan; review: StarterReview; today: DateOnly }) {
  const [open, setOpen] = useState(false);
  const [on, setOn] = useState(today);
  const act = useAct(tenantId);
  const fid = `held-${review.id}`;
  const submit = (ev: FormEvent) => {
    ev.preventDefault();
    const problem = checkHeld(on, plan.start_date, today);
    if (problem) { toast.error(problem); return; }
    act.mutate({ run: async () => { await setReviewHeld(tenantId, review.id, on, review.version); setOpen(false); }, done: "Review recorded as held." });
  };
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (o) setOn(today); }}>
      <DialogTrigger asChild><Button type="button" variant="outline" size="sm" aria-label={`Record as held: ${review.label}`}><CalendarCheck className="size-4" aria-hidden /> Record As Held</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Record Review As Held</DialogTitle><DialogDescription>{review.label} for {plan.full_name}. This records only the date the review took place, not what was said or any outcome.</DialogDescription></DialogHeader>
        <form id={fid} onSubmit={submit} className="space-y-1.5"><Label htmlFor={`${fid}-on`}>Date Held</Label><Input id={`${fid}-on`} type="date" value={on} max={today} onChange={(e) => setOn(e.target.value)} className="w-44" /></form>
        <DialogFooter><Button type="submit" form={fid} disabled={act.isPending}>{act.isPending ? "Saving…" : "Save"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DecisionDialog({ tenantId, plan, today }: { tenantId: string; plan: StarterPlan; today: DateOnly }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ outcome: "", decidedOn: today, next: "" });
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const act = useAct(tenantId);
  const fid = `decision-${plan.id}`;
  const submit = (ev: FormEvent) => {
    ev.preventDefault();
    const problem = checkDecision(f, plan.start_date, today);
    if (problem) { toast.error(problem); return; }
    act.mutate({ run: async () => {
      await recordDecision(tenantId, plan.id, { outcome: f.outcome, decidedOn: f.decidedOn, next: f.outcome === "extended" ? f.next : null, version: plan.version, requestId });
      setOpen(false); setRequestId(crypto.randomUUID());
    }, done: "Probation outcome recorded." });
  };
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (o) setF({ outcome: "", decidedOn: today, next: "" }); }}>
      <DialogTrigger asChild><Button type="button">Record Outcome</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Record Probation Outcome</DialogTitle>
          <DialogDescription>For {plan.full_name}. This is your decision to record: nothing is decided automatically, and recording it doesn't change this person's status, login or access. It is kept as history and shown to Owner/Admins only.</DialogDescription>
        </DialogHeader>
        <form id={fid} onSubmit={submit} className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor={`${fid}-outcome`}>Outcome</Label>
            <Select value={f.outcome} onValueChange={(outcome) => setF({ ...f, outcome })}>
              <SelectTrigger id={`${fid}-outcome`}><SelectValue placeholder="Choose the outcome" /></SelectTrigger>
              <SelectContent>{OUTCOMES.map((o) => <SelectItem key={o} value={o}>{OUTCOME_LABEL[o]}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5"><Label htmlFor={`${fid}-on`}>Decision Date</Label><Input id={`${fid}-on`} type="date" value={f.decidedOn} max={today} onChange={(e) => setF({ ...f, decidedOn: e.target.value })} className="w-44" /></div>
          {f.outcome === "extended" ? <div className="space-y-1.5"><Label htmlFor={`${fid}-next`}>Next Review Date</Label><Input id={`${fid}-next`} type="date" value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} className="w-44" /><p className="text-xs text-muted-foreground">Added to the plan as a new review date.</p></div> : null}
          {f.outcome === "passed" || f.outcome === "unsuccessful" ? <p className="text-xs text-muted-foreground">Review dates not yet held are closed. Reviews already held are kept.</p> : null}
        </form>
        <DialogFooter><Button type="submit" form={fid} disabled={act.isPending}>{act.isPending ? "Saving…" : "Record Outcome"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DuePill({ state, due, today }: { state: "done" | "overdue" | "open" | "held" | "upcoming"; due: DateOnly; today: DateOnly }) {
  if (state === "done" || state === "held") return <span className={`${PILL} ${TONE.ok}`}><CheckCircle2 className="size-3" aria-hidden /> {state === "done" ? "Done" : "Held"}</span>;
  if (state === "overdue") return <span className={`${PILL} ${TONE.bad}`}><AlertTriangle className="size-3" aria-hidden /> {dueText(due, today)}</span>;
  return <span className={`${PILL} ${TONE.soft}`}><CalendarClock className="size-3" aria-hidden /> {dueText(due, today)}</span>;
}

/** One task. The tick box is live only for whoever is responsible; the database checks again on every change. */
function TaskRow({ tenantId, t, as, today, tz, admin }: { tenantId: string; t: StarterTask; as: "admin" | "manager" | "starter"; today: DateOnly; tz: string; admin?: ReactNode }) {
  const act = useAct(tenantId);
  const done = !!t.completed_at;
  const mine = canTick(t, as);
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-1 py-2.5 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
      <Checkbox className="mt-0.5 size-5" checked={done} disabled={!mine || act.isPending} aria-label={`${done ? "Reopen" : "Mark done"}: ${t.title}`}
        onCheckedChange={(c) => act.mutate({ run: () => setTaskDone(tenantId, t.id, c === true, t.version), done: c === true ? "Marked done." : "Reopened." })} />
      <div className="min-w-0">
        <p className={`text-sm font-medium ${done ? "text-muted-foreground line-through" : "text-foreground"}`}>{t.title}</p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          <span className="font-semibold text-foreground">{OWNER_LABEL[t.owner]}</span><span>{CATEGORY_LABEL[t.category]}</span><span>Due {formatDateGB(t.due_on)}</span>
          <DuePill state={taskState(t, today)} due={t.due_on} today={today} />
        </p>
        {done ? <p className="mt-0.5 text-xs text-muted-foreground">Completed by {t.completed_by_name} on {formatTimestamp(t.completed_at!, tz)}</p> : !mine ? <p className="mt-0.5 text-xs text-muted-foreground">For {OWNER_LABEL[t.owner]} to complete.</p> : null}
      </div>
      {admin ? <div className="col-start-2 flex gap-1 sm:col-start-3">{admin}</div> : null}
    </li>
  );
}

function Progress({ tasks, today }: { tasks: readonly StarterTask[]; today: DateOnly }) {
  const p = planProgress(tasks, today);
  return (
    <div>
      <div className="h-2.5 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${p.done} of ${p.total} tasks done`}><div className="h-full rounded-full bg-primary" style={{ width: `${p.percent}%` }} /></div>
      <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
        <span className="font-medium text-foreground">{p.done} of {p.total} tasks done</span>
        {p.overdue > 0 ? <span className={`${PILL} ${TONE.bad}`}><AlertTriangle className="size-3" aria-hidden /> {p.overdue} overdue</span> : null}
        {p.next ? <span className="min-w-0">Next: {p.next.title} · {dueText(p.next.due_on, today).toLowerCase()}</span> : p.total > 0 ? <span>Nothing outstanding</span> : null}
      </p>
    </div>
  );
}

/** The whole plan for an Owner/Admin or the person's current line manager. Outcomes and history exist only in what an Owner/Admin is sent. */
function PlanDetail({ tenantId, plan, role, today, tz }: { tenantId: string; plan: StarterPlan; role: "admin" | "manager"; today: DateOnly; tz: string }) {
  const act = useAct(tenantId);
  const admin = role === "admin";
  // Rates show only to an Owner/Admin with Commercial on; the database refuses them to every other HR admin and manager.
  const finance = canSeeFinance(useTenant().ctx.access);
  const used = (plan.decisions?.length ?? 0) > 0 || plan.reviews.some((r) => r.held_on);
  return (
    <div className="space-y-5">
      <section aria-label="Plan summary" className={CARD}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="truncate font-display text-2xl font-bold text-foreground">{plan.full_name}</h2>
            <p className="text-sm text-muted-foreground">{plan.job_title || "No job title set"} · {startText(plan.start_date, today)}{plan.active ? "" : " · marked inactive"}</p>
          </div>
          <span className={`${PILL} ${TONE[STATUS_TONE[planStatus(plan, today)]]}`}>{STATUS_LABEL[planStatus(plan, today)]}</span>
        </div>
        <div className="mt-4"><Progress tasks={plan.tasks} today={today} /></div>
        {admin && finance ? <div className="mt-4"><PersonRateCard tenantId={tenantId} employee={{ id: plan.employee_id, full_name: plan.full_name, job_title: plan.job_title, active: plan.active }} today={today} /></div> : null}
        {admin ? <p className="mt-3"><Link to="/t/$tenantId/people/$employeeId" params={{ tenantId, employeeId: plan.employee_id }} className={LINK}>Open {plan.full_name}'s Record <ArrowRight className="size-4" aria-hidden /></Link></p>
          : <p className="mt-3 text-xs text-muted-foreground">You can tick manager tasks and record that a review was held. HR/admin and starter tasks are ticked by them.</p>}
      </section>

      <section aria-labelledby={`tasks-${plan.id}`} className={CARD}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 id={`tasks-${plan.id}`} className="font-display text-xl font-bold text-foreground">Checklist</h3>
          {admin ? <TaskDialog tenantId={tenantId} plan={plan} task={null}><Button type="button" variant="outline" size="sm"><Plus className="size-4" aria-hidden /> Add Task</Button></TaskDialog> : null}
        </div>
        <p className="mt-1 text-xs text-muted-foreground">Ticking "training review" records that the conversation happened. It never adds a training record or certificate; those are entered in Training.</p>
        {plan.tasks.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">No tasks on this plan.</p> : byStage(plan.tasks).map((g) => (
          <div key={g.stage} className="mt-4">
            <h4 className="border-b border-border pb-1 text-sm font-semibold text-foreground">{g.label} <span className="font-normal text-muted-foreground">· {g.tasks.filter((t) => t.completed_at).length} of {g.tasks.length} done</span></h4>
            <ul className="divide-y divide-border" aria-label={`${g.label} tasks`}>
              {g.tasks.map((t) => <TaskRow key={t.id} tenantId={tenantId} t={t} as={role} today={today} tz={tz} admin={admin ? <>
                <TaskDialog tenantId={tenantId} plan={plan} task={t}><Button type="button" variant="ghost" size="sm" aria-label={`Change task: ${t.title}`}><Pencil className="size-4" aria-hidden /></Button></TaskDialog>
                <Button type="button" variant="ghost" size="sm" aria-label={`Remove task: ${t.title}`} disabled={act.isPending}
                  onClick={() => window.confirm(`Remove "${t.title}" from this plan? It stays in the plan's history.`) && act.mutate({ run: () => removeTask(tenantId, t.id, t.version), done: "Task removed." })}><Trash2 className="size-4" aria-hidden /></Button>
              </> : undefined} />)}
            </ul>
          </div>
        ))}
      </section>

      <section aria-labelledby={`prob-${plan.id}`} className={CARD}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 id={`prob-${plan.id}`} className="font-display text-xl font-bold text-foreground">Probation Reviews</h3>
          {admin && plan.probation ? <div className="flex flex-wrap gap-2">
            <ReviewDialog tenantId={tenantId} plan={plan} review={null}><Button type="button" variant="outline" size="sm"><Plus className="size-4" aria-hidden /> Add Review Date</Button></ReviewDialog>
            <DecisionDialog tenantId={tenantId} plan={plan} today={today} />
          </div> : null}
        </div>
        {admin ? <p className="mt-1 text-sm font-medium text-foreground" aria-label="Probation status">{probationSummary(plan)}</p> : null}
        {!plan.probation ? (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
            <span>No probation applies to this plan, so there are no review dates.</span>
            {admin ? <Button type="button" variant="outline" size="sm" disabled={act.isPending} onClick={() => act.mutate({ run: () => setProbation(tenantId, plan.id, true, plan.version), done: "Probation switched on. Add the review dates." })}>Switch Probation On</Button> : null}
          </div>
        ) : (
          <>
            {plan.reviews.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">No review dates are outstanding.</p> : (
              <ul className="mt-2 divide-y divide-border" aria-label="Review dates">
                {plan.reviews.map((r) => { const st = reviewState(r, today); return (
                  <li key={r.id} className="grid grid-cols-[minmax(0,1fr)] items-center gap-2 py-2.5 sm:grid-cols-[minmax(0,1fr)_auto]">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-foreground">{r.label}</p>
                      <p className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground"><span>{formatDateGB(r.due_on)}</span><DuePill state={st} due={r.due_on} today={today} />{r.held_on ? <span>Held on {formatDateGB(r.held_on)}</span> : null}</p>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {!r.held_on ? <HeldDialog tenantId={tenantId} plan={plan} review={r} today={today} /> : null}
                      {admin && !r.held_on ? <>
                        <ReviewDialog tenantId={tenantId} plan={plan} review={r}><Button type="button" variant="ghost" size="sm" aria-label={`Change review date: ${r.label}`}><Pencil className="size-4" aria-hidden /></Button></ReviewDialog>
                        <Button type="button" variant="ghost" size="sm" aria-label={`Remove review date: ${r.label}`} disabled={act.isPending}
                          onClick={() => window.confirm(`Remove the review date "${r.label}"?`) && act.mutate({ run: () => removeReview(tenantId, r.id, r.version), done: "Review date removed." })}><Trash2 className="size-4" aria-hidden /></Button>
                      </> : null}
                      {admin && r.held_on ? <Button type="button" variant="ghost" size="sm" disabled={act.isPending} aria-label={`Clear held date: ${r.label}`}
                        onClick={() => window.confirm("Clear the date this review was held?") && act.mutate({ run: () => setReviewHeld(tenantId, r.id, null, r.version), done: "Held date cleared." })}>Clear Held Date</Button> : null}
                    </div>
                  </li>); })}
              </ul>
            )}
            {admin ? (
              <div className="mt-4 border-t border-border pt-3">
                <h4 className="text-sm font-semibold text-foreground">Recorded Outcomes</h4>
                {(plan.decisions ?? []).length === 0 ? <p className="mt-1 text-sm text-muted-foreground">No outcome has been recorded. Nothing is decided automatically, whatever the dates say.</p> : (
                  <ol className="mt-1 divide-y divide-border" aria-label="Recorded outcomes">
                    {(plan.decisions ?? []).map((d) => (
                      <li key={d.id} className="py-2 text-sm">
                        <span className="font-semibold text-foreground">{OUTCOME_LABEL[d.outcome]}</span> · decided {formatDateGB(d.decided_on)}{d.next_review_on ? ` · next review ${formatDateGB(d.next_review_on)}` : ""}
                        <span className="block text-xs text-muted-foreground">Recorded by {d.recorded_by_name}{d.created_at ? ` on ${formatTimestamp(d.created_at, tz)}` : ""}</span>
                      </li>
                    ))}
                  </ol>
                )}
                <p className="mt-2 text-xs text-muted-foreground">Outcomes are shown to Owner/Admins only, never to the line manager or the person here. Recording one doesn't change their status, login or access.</p>
                {!used ? <Button type="button" variant="link" className="mt-1 px-0" disabled={act.isPending}
                  onClick={() => window.confirm("Switch probation off for this plan? Its review dates will be closed.") && act.mutate({ run: () => setProbation(tenantId, plan.id, false, plan.version), done: "Probation switched off." })}>No Probation For This Person</Button> : null}
              </div>
            ) : <p className="mt-3 text-xs text-muted-foreground">Probation outcomes are recorded by an Owner/Admin and aren't shown here.</p>}
          </>
        )}
      </section>

      {admin && plan.events?.length ? (
        <details className={CARD}>
          <summary className="cursor-pointer font-display text-base font-semibold text-foreground">History (Latest {plan.events.length})</summary>
          <ol className="mt-2 divide-y divide-border text-sm" aria-label="Plan history">
            {plan.events.map((e, i) => <li key={i} className="py-1.5"><span className="text-foreground">{eventText(e)}</span><span className="block text-xs text-muted-foreground">{e.actor_name}{e.created_at ? ` · ${formatTimestamp(e.created_at, tz)}` : ""}</span></li>)}
          </ol>
        </details>
      ) : null}
    </div>
  );
}

/** A link to the page, shown only to people the database gives plans to. */
export function StartersLink({ tenantId, className }: { tenantId: string; className?: string }) {
  const q = useQuery(startersQuery(tenantId));
  if (!q.data || q.data.role === "none") return null;
  return <Link to="/t/$tenantId/people/onboarding" params={{ tenantId }} className={className ?? LINK}><ClipboardList className="size-4" aria-hidden /> Onboarding &amp; probation</Link>;
}

/** Owner/Admins start a plan for someone already in People. Only people without a plan are offered. */
function StartForExisting({ tenantId, today, have }: { tenantId: string; today: DateOnly; have: Set<string> }) {
  const people = useQuery(employeesQuery(tenantId));
  const [id, setId] = useState("");
  const without = (people.data ?? []).filter((e) => e.active && !have.has(e.id));
  const chosen = without.find((e) => e.id === id);
  return (
    <section aria-labelledby="start-existing" className={CARD}>
      <h2 id="start-existing" className="font-display text-lg font-bold text-foreground">Start a plan for someone already in People</h2>
      <p className="mt-1 text-sm text-muted-foreground">Nothing is created for existing people unless you start it here or on their record. New people get a plan when they are added, unless you untick it.</p>
      {people.error ? <p role="alert" className="mt-2 text-sm text-destructive">The people list didn't load.</p> : !people.data ? <p className="mt-2 text-sm text-muted-foreground">Loading people…</p>
        : without.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">Every active person already has a plan.</p> : (
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor="start-existing-person">Person</Label>
              <Select value={id} onValueChange={setId}>
                <SelectTrigger id="start-existing-person" className="w-64 max-w-full"><SelectValue placeholder="Choose a person" /></SelectTrigger>
                <SelectContent>{without.map((e) => <SelectItem key={e.id} value={e.id}>{e.full_name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            {chosen ? <StartPlanDialog key={chosen.id} tenantId={tenantId} employee={chosen} today={today} variant="default" /> : <Button type="button" disabled>Start Onboarding Plan</Button>}
          </div>
        )}
    </section>
  );
}

export function StartersOverview({ tenantId, today, tz, person, onPerson }: { tenantId: string; today: DateOnly; tz: string; person: string | undefined; onPerson: (id: string | undefined) => void }) {
  const q = useQuery(startersQuery(tenantId));
  if (q.error) {
    return (
      <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-5 text-sm text-destructive">
        <span>Onboarding plans didn't load. Nothing has been changed.</span>
        <Button type="button" variant="outline" size="sm" onClick={() => void q.refetch()}><RotateCcw className="size-4" aria-hidden /> Try Again</Button>
      </div>
    );
  }
  if (!q.data) return <p role="status" className="text-sm text-muted-foreground">Loading onboarding plans…</p>;
  const data = q.data;
  if (data.role === "none") {
    return (
      <div className="max-w-xl rounded-lg border border-border bg-card p-5 text-sm text-muted-foreground">
        <p className="font-display text-lg font-bold text-foreground">Nobody to show here</p>
        <p className="mt-1">Owner/Admins see every onboarding plan, and line managers see their current direct reports. Nobody with a plan reports to you at the moment, so nothing was requested about anyone else.</p>
        <p className="mt-3"><Link to="/t/$tenantId/people/me" params={{ tenantId }} className={LINK}>{data.mine ? "Open your own onboarding in My Space" : "Open My Space"} <ArrowRight className="size-4" aria-hidden /></Link></p>
      </div>
    );
  }
  const role = data.role;
  const open = person ? data.plans.find((p) => p.employee_id === person) : undefined;
  if (person && open) {
    return (
      <div className="space-y-4">
        <button type="button" onClick={() => onPerson(undefined)} className={LINK}><ArrowLeft className="size-4" aria-hidden /> All Plans</button>
        <PlanDetail tenantId={tenantId} plan={open} role={role} today={today} tz={tz} />
      </div>
    );
  }
  const plans = sortPlans(data.plans, today);
  const attention = plans.filter((p) => planStatus(p, today) === "attention").length;
  const overdue = plans.reduce((s, p) => s + planProgress(p.tasks, today).overdue, 0);
  const soon = plans.reduce((s, p) => s + p.reviews.filter((r) => !r.held_on && r.due_on >= today && r.due_on <= addTwoWeeks(today)).length, 0);
  return (
    <div className="space-y-5">
      <p className="text-sm text-muted-foreground">
        {role === "admin" ? "Every onboarding plan in this business." : "Onboarding plans for your current direct reports."} As at {formatDateGB(today)}.
        {role === "manager" ? " You can tick manager tasks and record reviews as held; probation outcomes aren't shown to you." : ""}
      </p>
      {person && !open ? <p role="status" className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">That person has no onboarding plan you can see.</p> : null}
      <ul className="grid gap-3 sm:grid-cols-4" aria-label="Summary">
        {[["Plans", plans.length], ["Need attention", attention], ["Overdue tasks", overdue], ["Reviews in 14 days", soon]].map(([label, n]) => (
          <li key={label} className="rounded-lg border border-border bg-card p-4 shadow-card"><span className="block font-display text-2xl font-bold tabular-nums text-foreground">{n}</span><span className="text-sm text-muted-foreground">{label}</span></li>
        ))}
      </ul>
      {plans.length === 0 ? <p className="rounded-md border border-dashed p-6 text-sm text-muted-foreground">No onboarding plans yet. Add a person in People to start one, or start one below for someone already here.</p> : (
        <ul className="space-y-3" aria-label="Onboarding plans">
          {plans.map((p) => { const st = planStatus(p, today); const nr = nextReview(p.reviews); return (
            <li key={p.id} className={CARD}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <button type="button" onClick={() => onPerson(p.employee_id)} className="max-w-full truncate rounded text-left font-display text-lg font-bold text-primary underline-offset-4 outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-ring" aria-label={`Open ${p.full_name}'s plan`}>{p.full_name}</button>
                  <p className="text-sm text-muted-foreground">{p.job_title || "No job title set"} · {startText(p.start_date, today)}{p.active ? "" : " · marked inactive"}</p>
                </div>
                <span className={`${PILL} ${TONE[STATUS_TONE[st]]}`}>{STATUS_LABEL[st]}</span>
              </div>
              <div className="mt-3"><Progress tasks={p.tasks} today={today} /></div>
              <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
                <span>{!p.probation ? "No probation" : nr ? <>Next review: {nr.label}, {formatDateGB(nr.due_on)} <DuePill state={reviewState(nr, today)} due={nr.due_on} today={today} /></> : "No review dates outstanding"}</span>
                {role === "admin" && p.probation ? <span>{probationSummary(p)}</span> : null}
              </p>
            </li>); })}
        </ul>
      )}
      {role === "admin" ? <StartForExisting tenantId={tenantId} today={today} have={new Set(data.plans.map((p) => p.employee_id))} /> : null}
    </div>
  );
}
const addTwoWeeks = (d: DateOnly): DateOnly => new Date(Date.parse(`${d}T00:00:00Z`) + 14 * 86_400_000).toISOString().slice(0, 10);

/** My Space: the person's own starter actions and review dates. Hidden when they have no plan or nothing is left. */
export function MyStarterCard({ tenantId, today, tz }: { tenantId: string; today: DateOnly; tz: string }) {
  const q = useQuery(startersQuery(tenantId));
  const mine = q.data?.mine;
  if (!mine || (mine.tasks.every((t) => t.completed_at) && !mine.reviews.some((r) => !r.held_on))) return null;
  return (
    <section aria-labelledby="my-onboarding" className={CARD}>
      <h3 id="my-onboarding" className="font-display text-xl font-bold text-foreground">My Onboarding</h3>
      <p className="text-sm text-muted-foreground">{startText(mine.start_date, today, true)}. These are the actions for you; your manager and HR/admin have their own.</p>
      {mine.tasks.length ? <>
        <div className="mt-3"><Progress tasks={mine.tasks} today={today} /></div>
        <ul className="mt-2 divide-y divide-border" aria-label="My starter actions">{mine.tasks.map((t) => <TaskRow key={t.id} tenantId={tenantId} t={t} as="starter" today={today} tz={tz} />)}</ul>
      </> : <p className="mt-3 text-sm text-muted-foreground">There are no actions for you on your plan.</p>}
      {mine.reviews.length ? <>
        <h4 className="mt-4 text-sm font-semibold text-foreground">Review Dates</h4>
        <ul className="mt-1 divide-y divide-border" aria-label="My review dates">
          {mine.reviews.map((r) => <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"><span className="min-w-0 font-medium text-foreground">{r.label}</span><span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">{formatDateGB(r.due_on)} {r.held_on ? <span className={`${PILL} ${TONE.ok}`}><CheckCircle2 className="size-3" aria-hidden /> Held {formatDateGB(r.held_on)}</span> : <span className={`${PILL} ${TONE.soft}`}><CalendarClock className="size-3" aria-hidden /> {r.due_on < today ? "To be arranged" : dueText(r.due_on, today)}</span>}</span></li>)}
        </ul>
        <p className="mt-2 text-xs text-muted-foreground">Dates are set by HR/admin and may move. Your manager or HR/admin will arrange each review with you.</p>
      </> : null}
    </section>
  );
}

/** On a person's record, for Owner/Admins: where their plan stands, or the explicit start when there is none. */
export function PersonOnboardingCard({ tenantId, employee, today }: { tenantId: string; employee: { id: string; full_name: string; active: boolean }; today: DateOnly }) {
  const q = useQuery(startersQuery(tenantId));
  const plan = q.data?.plans.find((p) => p.employee_id === employee.id);
  return (
    <div className="space-y-2 border-t pt-4" aria-label="Onboarding and probation">
      <h3 className="text-sm font-semibold text-foreground">Onboarding &amp; probation</h3>
      {q.error ? <p role="alert" className="text-sm text-destructive">Onboarding didn't load.</p> : !q.data ? <p className="text-sm text-muted-foreground">Loading…</p> : plan ? (
        <>
          <p className="text-sm text-muted-foreground">{startText(plan.start_date, today, true)} · {planProgress(plan.tasks, today).done} of {plan.tasks.length} tasks done · {probationSummary(plan)}</p>
          <Link to="/t/$tenantId/people/onboarding" params={{ tenantId }} search={{ person: employee.id }} className={LINK}>Open Onboarding Plan <ArrowRight className="size-4" aria-hidden /></Link>
        </>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">No onboarding plan. Nothing is created for existing people unless you start one.</p>
          {employee.active ? <StartPlanDialog tenantId={tenantId} employee={employee} today={today} /> : <p className="text-xs text-muted-foreground">Reactivate this person to start a plan.</p>}
        </>
      )}
    </div>
  );
}
