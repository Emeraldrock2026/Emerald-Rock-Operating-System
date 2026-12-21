import { useQuery } from "@tanstack/react-query";
import { CARD, Empty, Field, HINT, Load } from "@/components/my-space/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { formatDateGB } from "@/lib/domain/dates";
import { quarterOf } from "@/lib/domain/my-space";
import { AGENDAS, activeGoals, GOAL_STATUS, recordSharingText, reviewEditing, reviewLabel, sharingText, type PersonPerformance, type Review } from "@/lib/domain/performance";
import { performancePersonQuery, saveReviewFeedback, saveReviewReflection, startReview, usePerfWrite, type Who } from "@/lib/performance-data";
import { SELECT, type PerfProps } from "./conversations";

/** Quarterly reviews: the person's reflection first, then the manager's feedback with examples, and what each will commit to. No ratings. */
export function ReviewsSection({ tenantId, employeeId, today }: PerfProps) {
  const q = useQuery(performancePersonQuery(tenantId, employeeId));
  return <Load q={q} what="Reviews">{(p) => <Reviews p={p} w={{ tenantId, employeeId }} today={today} />}</Load>;
}

function Reviews({ p, w, today }: { p: PersonPerformance; w: Who; today: string }) {
  const now = quarterOf(today);
  const start = usePerfWrite(w, (a: { year: number; quarter: number }) => startReview(w, a.year, a.quarter), "Review started.");
  const name = p.employee.full_name; const agenda = AGENDAS.quarterly_review; const goals = activeGoals(p.goals);
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">One review per quarter, with no scores or ratings. {p.viewer === "self" ? "You write" : `${name} writes`} the reflection first; feedback and commitments are written by {p.viewer === "self" ? "your" : "their"} line manager or another Owner/Admin.</p>
      <p role="note" aria-label="Who can see this" className="rounded-md border border-border bg-muted/50 p-3 text-sm text-foreground">{sharingText(p)}</p>
      <details className={CARD}>
        <summary className="cursor-pointer font-display text-base font-semibold text-foreground">Suggested {agenda.minutes}-minute agenda</summary>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-foreground">{agenda.steps.map((s) => <li key={s.title}>{s.title} <span className="text-xs text-muted-foreground">· {s.minutes} min · {s.prompts.join(" ")}</span></li>)}</ol>
      </details>
      <form aria-label="Start a review" className={`${CARD} flex flex-wrap items-end gap-3`} onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); start.mutate({ year: Number(f.get("year")), quarter: Number(f.get("quarter")) }); }}>
        <Field id="rv-year" label="Year"><Input id="rv-year" name="year" type="number" min={2000} max={2100} defaultValue={now.year} required className="w-28 font-mono" /></Field>
        <Field id="rv-q" label="Quarter"><select id="rv-q" name="quarter" className={`${SELECT} w-28`} defaultValue={String(now.quarter)}>{[1, 2, 3, 4].map((n) => <option key={n} value={n}>Q{n}</option>)}</select></Field>
        <Button type="submit" disabled={start.isPending}>Start review</Button>
      </form>
      {goals.length ? (
        <section aria-label="Objectives to discuss" className={CARD}>
          <h3 className="font-display text-base font-semibold text-foreground">Development objectives to talk through</h3>
          <ul className="mt-1 space-y-1 text-sm">{goals.map((g) => <li key={g.id}>{g.objective} <span className="text-xs text-muted-foreground">· {GOAL_STATUS[g.status]}{g.target_on ? ` · target ${formatDateGB(g.target_on)}` : ""}</span></li>)}</ul>
        </section>
      ) : null}
      {p.reviews.length === 0 ? <Empty>No reviews yet.</Empty> : <ul aria-label="Quarterly reviews" className="space-y-3">{p.reviews.map((r) => <ReviewCard key={`${r.id}-${r.version}`} r={r} p={p} w={w} />)}</ul>}
    </div>
  );
}

function ReviewCard({ r, p, w }: { r: Review; p: PersonPerformance; w: Who }) {
  const rights = reviewEditing(r.status, p.viewer); const label = reviewLabel(r); const name = p.employee.full_name; const self = p.viewer === "self";
  const reflect = usePerfWrite(w, (a: { reflection: string; upward: string }) => saveReviewReflection(w, { id: r.id, ...a, version: r.version }), "Reflection saved.");
  const feedback = usePerfWrite(w, (a: { feedback: string; goals: string; status: string }) => saveReviewFeedback(w, { id: r.id, ...a, version: r.version }), "Review saved.");
  const none = "Not written yet.";
  return (
    <li className={`${CARD} space-y-4`}>
      <div>
        <p className="font-display text-base font-semibold text-foreground">{label} · {r.status === "completed" ? "Completed" : "Open"}</p>
        <p className={HINT}>{recordSharingText(r, name, p.viewer)}</p>
      </div>
      <form aria-label={`Reflection ${label}`} className="space-y-2" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); reflect.mutate({ reflection: String(f.get("reflection") ?? "").trim(), upward: String(f.get("upward") ?? "").trim() }); }}>
        <Field id={`rf-${r.id}`} label={self ? "My reflection" : `${name}'s reflection`} {...(rights.reflection ? { hint: "How the quarter went in your own words, and what you are proud of." } : {})}>
          <Textarea id={`rf-${r.id}`} name="reflection" rows={4} maxLength={10000} defaultValue={r.employee_reflection} readOnly={!rights.reflection} placeholder={rights.reflection ? "" : none} />
        </Field>
        <Field id={`up-${r.id}`} label={self ? "Feedback for my manager (optional)" : `${name}'s feedback for their manager`} {...(rights.reflection ? { hint: "What should they keep doing, and what could they do differently?" } : {})}>
          <Textarea id={`up-${r.id}`} name="upward" rows={2} maxLength={5000} defaultValue={r.upward_feedback} readOnly={!rights.reflection} placeholder={rights.reflection ? "" : none} />
        </Field>
        {rights.reflection ? <Button type="submit" variant="outline" size="sm" disabled={reflect.isPending}>Save reflection</Button> : self ? <p className={HINT}>This review is completed. Ask for it to be reopened to change your reflection.</p> : null}
      </form>
      <form aria-label={`Feedback ${label}`} className="space-y-2 border-t border-border pt-3" onSubmit={(e) => {
        e.preventDefault(); const f = new FormData(e.currentTarget); const how = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
        feedback.mutate({ feedback: String(f.get("feedback") ?? "").trim(), goals: String(f.get("goals") ?? "").trim(), status: how === "complete" ? "completed" : how === "reopen" ? "open" : r.status });
      }}>
        <Field id={`fb-${r.id}`} label="Manager feedback" {...(rights.feedback ? { hint: "Recognise impact with examples: which work made a difference, and to whom." } : {})}>
          <Textarea id={`fb-${r.id}`} name="feedback" rows={4} maxLength={10000} defaultValue={r.manager_feedback} readOnly={!rights.feedback} placeholder={rights.feedback ? "" : none} />
        </Field>
        <Field id={`gl-${r.id}`} label="Growth and commitments" {...(rights.feedback ? { hint: "What each of you will do next quarter, including the support you will give." } : {})}>
          <Textarea id={`gl-${r.id}`} name="goals" rows={3} maxLength={10000} defaultValue={r.agreed_goals} readOnly={!rights.feedback} placeholder={rights.feedback ? "" : none} />
        </Field>
        {rights.feedback ? (
          <div className="flex flex-wrap gap-2">
            <Button type="submit" value="save" variant="outline" size="sm" disabled={feedback.isPending}>Save feedback</Button>
            {r.status === "open" ? <Button type="submit" value="complete" size="sm" disabled={feedback.isPending}>Save and complete</Button> : <Button type="submit" value="reopen" variant="outline" size="sm" disabled={feedback.isPending}>Reopen</Button>}
          </div>
        ) : <p className={HINT}>Feedback and commitments are written by your line manager or another Owner/Admin, never by you.</p>}
      </form>
    </li>
  );
}
