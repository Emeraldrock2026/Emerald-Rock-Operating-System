import { useQuery } from "@tanstack/react-query";
import { Pencil, Plus } from "lucide-react";
import { useRef, useState } from "react";
import { CARD, Empty, Field, HINT, Load } from "@/components/my-space/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { formatDateGB } from "@/lib/domain/dates";
import { GOAL_STATUS, goalOverdue, goalProblems, linkedTrainingText, type Goal, type GoalForm, type GoalStatus, type PersonPerformance } from "@/lib/domain/performance";
import { performancePersonQuery, saveDevelopmentGoal, saveDevelopmentPlan, usePerfWrite, type Who } from "@/lib/performance-data";
import { SELECT, type PerfProps } from "./conversations";

/** The personal development plan: written by the person, read by their current line manager and Owner/Admins. */
export function DevelopmentPlanSection({ tenantId, employeeId, today }: PerfProps) {
  const q = useQuery(performancePersonQuery(tenantId, employeeId));
  return <Load q={q} what="The development plan">{(p) => <Plan p={p} w={{ tenantId, employeeId }} today={today} />}</Load>;
}

function Plan({ p, w, today }: { p: PersonPerformance; w: Who; today: string }) {
  const self = p.viewer === "self"; const name = p.employee.full_name;
  const save = usePerfWrite(w, (a: { direction: string; next_steps: string }) => saveDevelopmentPlan(w, { ...a, version: p.plan?.version ?? 0 }), "Development plan saved.");
  const [adding, setAdding] = useState(false);
  return (
    <div className="space-y-4">
      <p role="note" aria-label="Who can see this" className="rounded-md border border-border bg-muted/50 p-3 text-sm text-foreground">
        {self ? `This plan is yours: only you can change it. ${p.manager ? `${p.manager.full_name} (your current line manager) and Owner/Admins` : "Owner/Admins"} can read it, so write it for a conversation, not as a private note.`
          : `Only ${name} can change this plan. You can read it to support them.`}
      </p>
      {self ? (
        <form key={p.plan?.version ?? 0} aria-label="Career direction" className={`${CARD} space-y-3`} onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); save.mutate({ direction: String(f.get("direction") ?? "").trim(), next_steps: String(f.get("next_steps") ?? "").trim() }); }}>
          <Field id="dp-direction" label="Aspirational Role Or Career Direction" hint="Where you would like to go. It can change as often as you like."><Input id="dp-direction" name="direction" maxLength={500} defaultValue={p.plan?.direction ?? ""} /></Field>
          <Field id="dp-steps" label="Practical Next Steps"><Textarea id="dp-steps" name="next_steps" rows={3} maxLength={2000} defaultValue={p.plan?.next_steps ?? ""} /></Field>
          <Button type="submit" variant="outline" size="sm" disabled={save.isPending}>Save Plan</Button>
        </form>
      ) : (
        <section aria-label="Career direction" className={CARD}>
          <dl className="space-y-2 text-sm">
            <div><dt className={HINT}>Aspirational Role Or Career Direction</dt><dd className="text-foreground">{p.plan?.direction || "Not written yet."}</dd></div>
            <div><dt className={HINT}>Practical Next Steps</dt><dd className="whitespace-pre-wrap text-foreground">{p.plan?.next_steps || "Not written yet."}</dd></div>
          </dl>
        </section>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-display text-lg font-bold text-foreground">Objectives</h3>
        {self && !adding ? <Button type="button" size="sm" onClick={() => setAdding(true)}><Plus className="size-4" aria-hidden /> Add An Objective</Button> : null}
      </div>
      {self ? <p className={HINT}>A good objective says what you will do, how you will know it is achieved and by when. Linking a course or certificate shows its status here; it never marks training as done, which is updated in Training &amp; development.</p> : null}
      {adding ? <GoalEditor p={p} w={w} goal={null} onClose={() => setAdding(false)} /> : null}
      {p.goals.length === 0 ? <Empty>{self ? "No objectives yet." : `${name} has not added any objectives yet.`}</Empty>
        : <ul aria-label="Development objectives" className="space-y-3">{p.goals.map((g) => <GoalCard key={`${g.id}-${g.version}`} g={g} p={p} w={w} today={today} />)}</ul>}
    </div>
  );
}

const TONE: Record<GoalStatus, string> = { not_started: "bg-muted text-muted-foreground", in_progress: "bg-warning-surface text-warning-foreground", achieved: "bg-success-surface text-foreground", paused: "bg-muted text-muted-foreground", dropped: "bg-muted text-muted-foreground" };

function GoalCard({ g, p, w, today }: { g: Goal; p: PersonPerformance; w: Who; today: string }) {
  const [editing, setEditing] = useState(false);
  if (editing) return <li><GoalEditor p={p} w={w} goal={g} onClose={() => setEditing(false)} /></li>;
  const late = goalOverdue(g, today);
  return (
    <li className={CARD}>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <p className="font-display text-base font-semibold text-foreground">{g.objective}</p>
        <span className={`inline-flex shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${TONE[g.status]}`}>{GOAL_STATUS[g.status]}</span>
      </div>
      <dl className="mt-2 grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
        <div><dt className={HINT}>Success Measure</dt><dd className="text-foreground">{g.success_measure || "Not set"}</dd></div>
        <div><dt className={HINT}>Target Date</dt><dd className={late ? "font-semibold text-destructive" : "text-foreground"}>{g.target_on ? <><span className="font-mono">{formatDateGB(g.target_on)}</span>{late ? " (passed)" : ""}</> : "Not set"}</dd></div>
        <div><dt className={HINT}>Support Needed</dt><dd className="text-foreground">{g.support_needed || "None recorded"}</dd></div>
        <div><dt className={HINT}>Progress</dt><dd className="whitespace-pre-wrap text-foreground">{g.progress_note || "None recorded"}</dd></div>
      </dl>
      {g.training ? <p className="mt-2 text-sm text-foreground">{linkedTrainingText(g.training, today)}</p> : null}
      {p.viewer === "self" ? <Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => setEditing(true)}><Pencil className="size-4" aria-hidden /> Update</Button> : null}
    </li>
  );
}

function GoalEditor({ p, w, goal, onClose }: { p: PersonPerformance; w: Who; goal: Goal | null; onClose: () => void }) {
  const id = useRef<string | null>(goal?.id ?? null);
  const [problems, setProblems] = useState<string[]>([]);
  const save = usePerfWrite(w, (a: GoalForm & { training: string | null }) => {
    id.current ??= crypto.randomUUID();
    return saveDevelopmentGoal(w, { id: id.current, objective: a.objective.trim(), success_measure: a.success_measure.trim(), target_on: a.target_on || null, support_needed: a.support_needed.trim(), progress_note: a.progress_note.trim(), status: a.status, training: a.training, version: goal?.version ?? 0 });
  }, goal ? "Objective updated." : "Objective added.", onClose);
  const k = goal?.id ?? "new";
  // A linked record that is no longer offered (for example cancelled) is dropped from the choice rather than guessed at.
  const options = p.training;
  return (
    <form aria-label={goal ? `Update objective: ${goal.objective}` : "Add an objective"} className={`${CARD} space-y-3 border-primary/60`} onSubmit={(e) => {
      e.preventDefault(); const f = new FormData(e.currentTarget); const t = (n: string) => String(f.get(n) ?? "");
      const form: GoalForm = { objective: t("objective"), success_measure: t("success_measure"), target_on: t("target_on"), support_needed: t("support_needed"), progress_note: t("progress_note"), status: t("status") };
      const found = goalProblems(form); setProblems(found);
      if (found.length === 0) save.mutate({ ...form, training: t("training") || null });
    }}>
      <Field id={`go-${k}`} label="Objective" hint="Specific and achievable: what you will do."><Input id={`go-${k}`} name="objective" maxLength={300} defaultValue={goal?.objective ?? ""} /></Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id={`gm-${k}`} label="Success Measure" hint="How you will know it has been achieved."><Input id={`gm-${k}`} name="success_measure" maxLength={500} defaultValue={goal?.success_measure ?? ""} /></Field>
        <Field id={`gt-${k}`} label="Target Date"><Input id={`gt-${k}`} name="target_on" type="date" defaultValue={goal?.target_on ?? ""} /></Field>
        <Field id={`gs-${k}`} label="Support Needed (Optional)" hint="Time, mentoring, a project or training."><Input id={`gs-${k}`} name="support_needed" maxLength={500} defaultValue={goal?.support_needed ?? ""} /></Field>
        <Field id={`gx-${k}`} label="Status"><select id={`gx-${k}`} name="status" className={SELECT} defaultValue={goal?.status ?? "not_started"}>{Object.entries(GOAL_STATUS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
      </div>
      <Field id={`gp-${k}`} label="Progress (Optional)"><Textarea id={`gp-${k}`} name="progress_note" rows={2} maxLength={1000} defaultValue={goal?.progress_note ?? ""} /></Field>
      <Field id={`gl-${k}`} label="Linked Course Or Certificate (Optional)" hint={options.length ? "From your Training & development records." : "Add the course or certificate under Training & development first."}>
        <select id={`gl-${k}`} name="training" className={SELECT} defaultValue={goal?.training && options.some((o) => o.id === goal.training?.id) ? goal.training.id : ""} disabled={options.length === 0}>
          <option value="">None</option>
          {options.map((o) => <option key={o.id} value={o.id}>{`${o.kind === "certification" ? "Certificate" : "Course"}: ${o.title}`}</option>)}
        </select>
      </Field>
      {problems.length ? <ul role="alert" className="list-disc space-y-0.5 pl-5 text-sm text-destructive">{problems.map((x) => <li key={x}>{x}</li>)}</ul> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={save.isPending}>{goal ? "Save Objective" : "Add Objective"}</Button>
        <Button type="button" variant="outline" size="sm" onClick={onClose}>Cancel</Button>
      </div>
    </form>
  );
}
