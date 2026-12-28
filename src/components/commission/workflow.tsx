import { Lightbulb } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { FormDialog, TextField } from "@/components/finance/cash-parts";
import { AreaField, SelectField } from "@/components/opportunities/parts";
import { StatusBadge } from "@/components/app/status-badge";
import { Button } from "@/components/ui/button";
import { friendlyError } from "@/lib/db-errors";
import { commissionStateQuery, guidanceQuery, moveStage, setHold, tickCheck, updateAction, type Target } from "@/lib/commission-data";
import { actionOverdue, currentAction, eventText, explainRefusal, lockReason, nextStep, outcomeNote, stagePosition, STAGES, STAGE_LABEL, stageNo, stageStatus, type CommissionState, type GuidanceContent, type Stage } from "@/lib/domain/commission";
import { formatDateGB, formatTimestamp, todayIn } from "@/lib/domain/dates";
import { employeesQuery } from "@/lib/people";
import { useTenant } from "@/lib/use-tenant";

type Doing = { kind: "action" } | { kind: "advance"; exception: boolean } | { kind: "back" } | { kind: "hold" };

/** Runs one workflow action, explains a refusal in plain words and re-reads the business's lists. */
export function useCommissionAction(tenantId: string, guidance?: GuidanceContent) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (fn: () => Promise<void>) => fn(),
    onError: (e) => { const m = e instanceof Error ? e.message : String((e as { message?: unknown })?.message ?? e); toast.error(explainRefusal(m, guidance) ?? friendlyError(e)); },
    onSettled: () => qc.invalidateQueries({ queryKey: ["tenant", tenantId] }),
  });
}

/** Collapsed crib card for one stage: guidance, an example, pitfalls and the checklist. Mandatory checks are ticked here on the current stage. */
export function CribCard({ stage, content, version, state, onTick, busy }: { stage: Stage; content: GuidanceContent; version: number; state?: CommissionState; onTick?: (key: string, done: boolean) => void; busy?: boolean }) {
  const current = state?.stage === stage;
  const ticked = new Set((state?.ticked ?? []).filter((t) => t.stage === stage).map((t) => t.key));
  return (
    <div className="mt-2 rounded-md border border-border bg-muted/40 p-3 text-sm" role="region" aria-label={`Guidance for ${STAGE_LABEL[stage]}`}>
      <p className="text-foreground">{content.guidance}</p>
      {content.example ? <p className="mt-2 text-muted-foreground"><span className="font-medium text-foreground">Example: </span>{content.example}</p> : null}
      {content.pitfalls.length ? <><p className="mt-2 font-medium text-foreground">Pitfalls</p><ul className="list-disc pl-5 text-muted-foreground">{content.pitfalls.map((p) => <li key={p}>{p}</li>)}</ul></> : null}
      {content.checklist.length ? (
        <><p className="mt-2 font-medium text-foreground">Checklist</p>
          <ul className="mt-1 space-y-1.5">
            {content.checklist.map((c) => (
              <li key={c.key} className="grid grid-cols-[1.25rem_minmax(0,1fr)] items-start gap-2">
                <input type="checkbox" id={`chk-${stage}-${c.key}`} className="mt-0.5 size-4 accent-primary" checked={ticked.has(c.key) || (!!state && stageNo(stage) < stageNo(state.stage))} disabled={!current || !state?.can_act || busy || !onTick}
                  onChange={(e) => onTick?.(c.key, e.target.checked)} />
                <label htmlFor={`chk-${stage}-${c.key}`} className="text-foreground">{c.text} <span className="text-xs text-muted-foreground">{c.mandatory ? "(mandatory)" : "(recommended)"}</span></label>
              </li>
            ))}
          </ul></>
      ) : null}
      <p className="mt-2 text-xs text-muted-foreground">{version === 0 ? "Starting guidance." : `Guidance version ${version}.`} An Owner/Admin edits it in Settings &gt; Commission settings.</p>
    </div>
  );
}

/** Where the commission stands, in one line each: stage, action, owner and due date. The same reading on the enquiry, the proposal and the project. */
export function WorkflowSummary({ target, children }: { target: Target; children?: ReactNode }) {
  const { tenantId, ctx } = useTenant();
  const q = useQuery(commissionStateQuery(tenantId, target));
  const s = q.data;
  const people = useQuery({ ...employeesQuery(tenantId), enabled: !!s?.action_owner_id });
  if (!s || !s.id) return null;
  const today = todayIn(ctx.tenant?.timezone ?? "Europe/London"), late = actionOverdue(s, today);
  const owner = people.data?.find((p) => p.id === s.action_owner_id)?.full_name ?? null;
  return (
    <section aria-label="Workflow summary" className="mb-4 grid gap-x-6 gap-y-2 rounded-lg border bg-card p-4 text-sm sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-center">
      <p className="font-display text-base font-bold text-foreground">{stagePosition(s.stage)}{s.on_hold ? " · on hold" : ""}</p>
      <p className="min-w-0 break-words text-foreground"><span className="text-muted-foreground">Next action: </span>{currentAction(s)}
        {s.stage !== "archive" ? <span className={late ? "font-semibold text-destructive" : "text-muted-foreground"}> · {owner ?? "no owner"}{s.action_due ? ` · ${late ? "overdue since" : "due"} ${formatDateGB(s.action_due)}` : " · no due date"}</span> : null}</p>
      {children ? <div className="flex flex-wrap gap-2">{children}</div> : null}
    </section>
  );
}

/**
 * The one connected workflow for a commission, shown on the enquiry and on its project. Later stages are locked with the reason,
 * and every change is written to the history by the database.
 */
export function CommissionWorkflow({ target, stageActions, children }: { target: Target; stageActions?: Partial<Record<Stage, ReactNode>>; children?: (s: CommissionState) => ReactNode }) {
  const { tenantId, ctx } = useTenant();
  const q = useQuery(commissionStateQuery(tenantId, target));
  const guidance = useQuery(guidanceQuery(tenantId));
  const s = q.data;
  const people = useQuery({ ...employeesQuery(tenantId), enabled: !!s?.can_act });
  const [open, setOpen] = useState<Stage | null>(null);
  const [doing, setDoing] = useState<Doing | null>(null);
  const g = s ? guidance.data?.[s.stage]?.content : undefined;
  const act = useCommissionAction(tenantId, g);
  if (q.isPending) return <p className="text-sm text-muted-foreground">Loading the workflow…</p>;
  if (q.error || !s) return <p role="alert" className="text-sm text-destructive">{friendlyError(q.error)}</p>;
  const today = todayIn(ctx.tenant?.timezone ?? "Europe/London");
  const n = nextStep(s, g);
  const owner = people.data?.find((p) => p.id === s.action_owner_id)?.full_name ?? null;
  const outcome = outcomeNote(s.facts);
  const t: Target = s.opportunity_id ? { opportunityId: s.opportunity_id } : { projectId: s.project_id };
  return (
    <section aria-label="Workflow" className="mb-6 rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-display text-base font-bold text-foreground">Workflow</h2>
        <StatusBadge tone={s.stage === "archive" ? "off" : "ok"}>{STAGE_LABEL[s.stage]}</StatusBadge>
        {s.on_hold ? <StatusBadge tone="paused">On hold</StatusBadge> : null}
        {outcome ? <StatusBadge tone="off">{outcome}</StatusBadge> : null}
      </div>
      {s.on_hold ? <p className="mt-2 text-sm text-foreground">On hold: {s.hold_reason}</p> : null}
      <div className="mt-3 rounded-md border border-border p-3 text-sm" role="group" aria-label="Current action">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Now · {stagePosition(s.stage)}</p>
        <p className={`mt-1 font-medium ${actionOverdue(s, today) ? "text-destructive" : "text-foreground"}`}>{currentAction(s)}{actionOverdue(s, today) ? " · overdue" : ""}</p>
        {s.stage !== "archive" ? <p className="mt-0.5 text-muted-foreground">Owner: <span className="text-foreground">{owner ?? "not set"}</span> · Due: <span className="text-foreground">{s.action_due ? formatDateGB(s.action_due) : "not set"}</span></p> : null}
        {s.evidence ? <p className="mt-1 text-muted-foreground">Evidence: {s.evidence}</p> : null}
        {stageActions?.[s.stage] ? <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Continue">{stageActions[s.stage]}</div> : null}
        {n.next && n.blockers.length ? <><p className="mt-3 font-medium text-foreground">Before {STAGE_LABEL[n.next]}</p><ul className="list-disc pl-5 text-muted-foreground" aria-label="Before the next stage">{n.blockers.map((b) => <li key={b}>{b}</li>)}</ul></> : null}
        {s.stage === "archive" ? <p className="mt-2 text-muted-foreground">This commission is archived and read-only.</p> : null}
        {s.can_act && s.stage !== "archive" ? (
          <div className="mt-3 flex flex-wrap gap-2">
            {n.next ? <Button size="sm" variant={n.ready ? "default" : "outline"} disabled={!n.ready || act.isPending} onClick={() => setDoing({ kind: "advance", exception: false })}>Move To {STAGE_LABEL[n.next]}</Button> : null}
            <Button size="sm" variant="outline" onClick={() => setDoing({ kind: "action" })}>Update Action</Button>
            <Button size="sm" variant="outline" aria-expanded={open === s.stage} onClick={() => setOpen(open === s.stage ? null : s.stage)}><Lightbulb className="size-4 text-primary" aria-hidden /> Guidance And Checks</Button>
            {n.next && n.exception ? <Button size="sm" variant="outline" onClick={() => setDoing({ kind: "advance", exception: true })}>Record Director's Exception</Button> : null}
            {stageNo(s.stage) > 0 ? <Button size="sm" variant="outline" onClick={() => setDoing({ kind: "back" })}>Send Back</Button> : null}
            <Button size="sm" variant="outline" onClick={() => setDoing({ kind: "hold" })}>{s.on_hold ? "Take Off Hold" : "Put On Hold"}</Button>
          </div>
        ) : null}
        {open === s.stage && guidance.data?.[s.stage] ? <CribCard stage={s.stage} content={guidance.data[s.stage].content} version={guidance.data[s.stage].version} state={s} busy={act.isPending} onTick={(key, done) => act.mutate(() => tickCheck(tenantId, t, key, done))} /> : null}
      </div>
      <ol className="mt-3 space-y-2 text-sm" aria-label="Stages">
        {STAGES.map((stage, i) => {
          const st = stageStatus(s, stage), lock = lockReason(s, stage), gd = guidance.data?.[stage];
          const hidden = !s.pipeline && i < 4;
          if (hidden) return null;
          return (
            <li key={stage} className="rounded-md border border-border p-2.5" aria-current={st === "current" ? "step" : undefined}>
              <div className="grid grid-cols-[1.5rem_minmax(0,1fr)_auto] items-start gap-x-2">
                <span aria-hidden className={st === "done" ? "font-semibold text-success" : st === "current" ? "font-semibold text-primary" : "text-muted-foreground"}>{st === "done" ? "✓" : i + 1}</span>
                <span className="min-w-0"><span className={`font-medium ${st === "locked" || st === "next" ? "text-muted-foreground" : "text-foreground"}`}>{STAGE_LABEL[stage]}</span>
                  <span className="block text-xs text-muted-foreground">{st === "done" ? "Complete" : st === "current" ? "Current stage" : lock}</span></span>
                <Button type="button" size="sm" variant="ghost" className="shrink-0 px-2" aria-expanded={open === stage} aria-label={`Guidance for ${STAGE_LABEL[stage]}`} onClick={() => setOpen(open === stage ? null : stage)}><Lightbulb className="size-4 text-primary" aria-hidden /></Button>
              </div>
              {stageActions?.[stage] && st === "done" ? <div className="mt-2 flex flex-wrap gap-2 pl-8">{stageActions[stage]}</div> : null}
              {open === stage && gd && stage !== s.stage ? <CribCard stage={stage} content={gd.content} version={gd.version} state={s} busy={act.isPending} onTick={(key, done) => act.mutate(() => tickCheck(tenantId, t, key, done))} /> : null}
            </li>
          );
        })}
      </ol>
      {children ? children(s) : null}
      {s.events.length ? (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer font-medium text-foreground">History ({s.events.length})</summary>
          <ul className="mt-2 space-y-1 text-muted-foreground">{s.events.map((e, i) => <li key={`${e.at}-${i}`}><span className="text-foreground">{formatTimestamp(e.at, ctx.tenant?.timezone ?? "Europe/London")}</span> · {e.by ?? "Recorded user"} · {eventText(e)}</li>)}</ul>
        </details>
      ) : null}
      {doing?.kind === "action" ? <ActionDialog state={s} people={(people.data ?? []).filter((p) => p.active)} pending={act.isPending} onClose={() => setDoing(null)}
        onSave={(v) => act.mutate(() => updateAction(tenantId, t, s.version, v), { onSuccess: () => { toast.success("Action saved."); setDoing(null); } })} /> : null}
      {doing?.kind === "advance" && n.next ? <ReasonDialog title={doing.exception ? "Record A Director's Exception" : `Move to ${STAGE_LABEL[n.next]}?`} pending={act.isPending} submit={doing.exception ? "Record Exception And Move On" : `Move to ${STAGE_LABEL[n.next]}`}
        description={doing.exception ? `This moves the commission to ${STAGE_LABEL[n.next]} without: ${n.blockers.join(" ")} Your reason is kept in the history with your name.` : "The stage change is recorded in the history. Nothing is sent to anyone."}
        label={doing.exception ? "Why Work May Proceed Without These" : null} min={doing.exception ? 20 : 0} onClose={() => setDoing(null)}
        onSave={(reason) => act.mutate(() => moveStage(tenantId, t, s.version, n.next!, "", doing.exception ? reason : ""), { onSuccess: () => { toast.success(`Moved to ${STAGE_LABEL[n.next!]}.`); setDoing(null); } })} /> : null}
      {doing?.kind === "back" ? <BackDialog state={s} pending={act.isPending} onClose={() => setDoing(null)}
        onSave={(to, reason) => act.mutate(() => moveStage(tenantId, t, s.version, to, reason, ""), { onSuccess: () => { toast.success(`Sent back to ${STAGE_LABEL[to]}.`); setDoing(null); } })} /> : null}
      {doing?.kind === "hold" ? <ReasonDialog title={s.on_hold ? "Take off hold?" : "Put On Hold"} description={s.on_hold ? "The commission can move on again. This is recorded in the history." : "Nothing moves on while a commission is on hold. The reason is kept in the history."} submit={s.on_hold ? "Take Off Hold" : "Put On Hold"}
        label={s.on_hold ? null : "Reason"} min={s.on_hold ? 0 : 5} pending={act.isPending} onClose={() => setDoing(null)}
        onSave={(reason) => act.mutate(() => setHold(tenantId, t, s.version, !s.on_hold, reason), { onSuccess: () => { toast.success(s.on_hold ? "Taken off hold." : "Put on hold."); setDoing(null); } })} /> : null}
    </section>
  );
}

function ReasonDialog({ title, description, submit, label, min, pending, onClose, onSave }: { title: string; description: string; submit: string; label: string | null; min: number; pending: boolean; onClose: () => void; onSave: (reason: string) => void }) {
  const [reason, setReason] = useState(""); const [error, setError] = useState<string>();
  return (
    <FormDialog title={title} description={description} submit={submit} pending={pending} onClose={onClose}
      onSubmit={() => { if (label && reason.trim().length < min) { setError(`Write at least ${min} characters.`); return; } onSave(reason.trim()); }}>
      {label ? <AreaField id="wf-reason" label={label} value={reason} onChange={setReason} maxLength={1000} error={error} /> : null}
    </FormDialog>
  );
}
function BackDialog({ state, pending, onClose, onSave }: { state: CommissionState; pending: boolean; onClose: () => void; onSave: (to: Stage, reason: string) => void }) {
  const earlier = STAGES.slice(0, stageNo(state.stage)).filter((x) => state.pipeline || stageNo(x) >= 4);
  const [to, setTo] = useState<Stage>(earlier.at(-1) ?? "enquiry"); const [reason, setReason] = useState(""); const [error, setError] = useState<string>();
  return (
    <FormDialog title="Send Back To An Earlier Stage" description="Use this when something is rejected or has to be revised. The checks of the stages being redone are cleared, and the reason is kept in the history." submit="Send Back" pending={pending} onClose={onClose}
      onSubmit={() => { if (reason.trim().length < 5) { setError("Say why it is going back."); return; } onSave(to, reason.trim()); }}>
      <SelectField id="wf-back-to" label="Back To" value={to} onChange={(v) => setTo(v as Stage)}>{earlier.map((x) => <option key={x} value={x}>{STAGE_LABEL[x]}</option>)}</SelectField>
      <AreaField id="wf-back-reason" label="Reason" value={reason} onChange={setReason} maxLength={1000} error={error} />
    </FormDialog>
  );
}
function ActionDialog({ state, people, pending, onClose, onSave }: { state: CommissionState; people: { id: string; full_name: string }[]; pending: boolean; onClose: () => void; onSave: (v: { action: string; owner: string | null; due: string | null; evidence: string }) => void }) {
  const [action, setAction] = useState(state.action); const [owner, setOwner] = useState(state.action_owner_id ?? ""); const [due, setDue] = useState<string>(state.action_due ?? ""); const [evidence, setEvidence] = useState(state.evidence);
  const [error, setError] = useState<string>();
  return (
    <FormDialog title="Current Action" description="What happens next on this commission, who owns it, when it is due and the evidence it rests on." submit="Save Action" pending={pending} onClose={onClose}
      onSubmit={() => { if (action.trim() && (!owner || !due)) { setError("An action needs an owner and a due date."); return; } onSave({ action: action.trim(), owner: owner || null, due: due || null, evidence: evidence.trim() }); }}>
      <TextField id="wf-action" label="Action" value={action} onChange={setAction} maxLength={300} error={error} />
      <SelectField id="wf-owner" label="Owner" value={owner} onChange={setOwner}><option value="">No owner</option>{people.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}</SelectField>
      <TextField id="wf-due" label="Due Date" type="date" value={due} onChange={setDue} />
      <AreaField id="wf-evidence" label="Evidence (email, minute, document reference)" value={evidence} onChange={setEvidence} maxLength={1000} />
    </FormDialog>
  );
}
