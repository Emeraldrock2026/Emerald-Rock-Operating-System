import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { FormDialog, TextField } from "@/components/finance/cash-parts";
import { AreaField, SelectField } from "@/components/opportunities/parts";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { friendlyError } from "@/lib/db-errors";
import { acknowledgeLaunchPack, addCloseoutAction, approvedOnboardingsQuery, linkOnboarding, benchmarkQuery, closeCommercial, deliveryQuery, closeoutQuery, issueLaunchPack, launchPackQuery, saveCloseout, setActionDone, type Closeout, type LaunchContent } from "@/lib/commission-data";
import { benchmarkRows, deliveryPosition } from "@/lib/domain/commission";
import { formatHundredths, parseHundredths } from "@/lib/domain/proposals";
import { formatGBP } from "@/lib/domain/commercial";
import { formatDateGB, formatTimestamp, isDateOnly } from "@/lib/domain/dates";

import { HandoverPanel } from "./handover-panel";

const CARD = "rounded-lg border border-border bg-card p-4";
const H3 = "font-display text-base font-bold text-foreground";
export interface TeamPerson { employee_id: string; name: string }
function useRun(tenantId: string) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (fn: () => Promise<void>) => fn(), onError: (e) => toast.error(friendlyError(e)), onSettled: () => qc.invalidateQueries({ queryKey: ["tenant", tenantId] }) });
}
const dmy = (d: string | null | undefined) => (d && isDateOnly(d) ? formatDateGB(d) : "Not set");

/** Launch pack for the allocated team: scope, hours budget, dates, deliverables, risks and standards, with each person's own acknowledgement. No fee figures. */
export function LaunchPackPanel({ tenantId, projectId, canManage, readOnly, team, me, prefill, timezone }: { tenantId: string; projectId: string; canManage: boolean; readOnly: boolean; team: TeamPerson[]; me: string | null; prefill: Partial<LaunchContent>; timezone: string }) {
  const q = useQuery(launchPackQuery(tenantId, projectId));
  const run = useRun(tenantId);
  const [editing, setEditing] = useState(false);
  const pack = q.data ?? null;
  const acked = new Set(pack?.acks.map((a) => a.employee_id) ?? []);
  const onTeam = !!me && team.some((t) => t.employee_id === me);
  return (
    <section className={CARD} aria-label="Launch pack">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className={H3}>Launch Pack{pack ? ` · Version ${pack.version_no}` : ""}</h3>
        {canManage && !readOnly ? <Button size="sm" variant={pack ? "outline" : "default"} onClick={() => setEditing(true)}>{pack ? "Issue A New Version" : "Issue Launch Pack"}</Button> : null}
      </div>
      {q.error ? <p role="alert" className="mt-2 text-sm text-destructive">{friendlyError(q.error)}</p> : null}
      {q.isPending ? <p className="mt-2 text-sm text-muted-foreground">Loading…</p> : !pack ? <p className="mt-2 text-sm text-muted-foreground">No launch pack has been issued. The team should not start until it has been issued and acknowledged.</p> : (
        <>
          <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
            <div className="sm:col-span-2"><dt className="font-medium text-foreground">Scope</dt><dd className="whitespace-pre-wrap text-muted-foreground">{pack.content.scope}</dd></div>
            <div><dt className="font-medium text-foreground">Hours Budget</dt><dd className="text-muted-foreground">{pack.content.budget_qty === null ? "Not set" : `${formatHundredths(pack.content.budget_qty)} hours`}</dd></div>
            <div><dt className="font-medium text-foreground">Dates</dt><dd className="text-muted-foreground">{dmy(pack.content.start)} to {dmy(pack.content.finish)}</dd></div>
            <div className="sm:col-span-2"><dt className="font-medium text-foreground">Deliverables</dt><dd className="whitespace-pre-wrap text-muted-foreground">{pack.content.deliverables}</dd></div>
            {pack.content.risks ? <div><dt className="font-medium text-foreground">Risks</dt><dd className="whitespace-pre-wrap text-muted-foreground">{pack.content.risks}</dd></div> : null}
            {pack.content.standards ? <div><dt className="font-medium text-foreground">Standards</dt><dd className="whitespace-pre-wrap text-muted-foreground">{pack.content.standards}</dd></div> : null}
          </dl>
          <p className="mt-3 text-sm font-medium text-foreground">Acknowledgements ({team.filter((t) => acked.has(t.employee_id)).length} of {team.length})</p>
          <ul className="mt-1 space-y-1 text-sm" aria-label="Acknowledgements">
            {team.map((t) => { const a = pack.acks.find((x) => x.employee_id === t.employee_id);
              return <li key={t.employee_id} className="text-muted-foreground"><span className="text-foreground">{t.name}</span> · {a ? `acknowledged ${formatTimestamp(a.acknowledged_at, timezone)}` : "not yet acknowledged"}</li>; })}
            {!team.length ? <li className="text-muted-foreground">No one is allocated to the project team yet.</li> : null}
          </ul>
          {onTeam && !acked.has(me!) && !readOnly ? <Button size="sm" className="mt-3" disabled={run.isPending} onClick={() => run.mutate(() => acknowledgeLaunchPack(tenantId, pack.id), { onSuccess: () => toast.success("Acknowledged.") })}>I have read and understood this launch pack</Button> : null}
        </>
      )}
      {editing ? <LaunchDialog initial={{ scope: "", deliverables: "", risks: "", standards: "", budget_qty: null, start: "", finish: "", ...prefill, ...(pack?.content ?? {}) }} pending={run.isPending} onClose={() => setEditing(false)}
        onSave={(c) => run.mutate(() => issueLaunchPack(tenantId, projectId, c, pack?.version_no ?? 0), { onSuccess: () => { toast.success("Launch pack issued. Each team member acknowledges it themselves."); setEditing(false); } })} /> : null}
    </section>
  );
}
function LaunchDialog({ initial, pending, onClose, onSave }: { initial: LaunchContent; pending: boolean; onClose: () => void; onSave: (c: LaunchContent) => void }) {
  const [c, setC] = useState(initial); const [hours, setHours] = useState(initial.budget_qty === null ? "" : formatHundredths(initial.budget_qty)); const [errors, setErrors] = useState<Record<string, string>>({});
  const set = <K extends keyof LaunchContent>(k: K) => (v: LaunchContent[K]) => setC((p) => ({ ...p, [k]: v }));
  return (
    <FormDialog title="Issue The Launch Pack" description="A new version is issued to the allocated team, who each acknowledge it. Earlier versions are kept. Fees are never part of a launch pack." submit="Issue Launch Pack" pending={pending} onClose={onClose}
      onSubmit={() => {
        const e: Record<string, string> = {}; const qty = hours.trim() ? parseHundredths(hours) : null;
        if (!c.scope.trim()) e["scope"] = "Describe the scope."; if (!c.deliverables.trim()) e["deliverables"] = "List the deliverables."; if (hours.trim() && qty === null) e["hours"] = "Enter the hours as a number.";
        setErrors(e); if (Object.keys(e).length) return; onSave({ ...c, budget_qty: qty });
      }}>
      <AreaField id="lp-scope" label="Scope" value={c.scope} onChange={set("scope")} maxLength={6000} rows={4} error={errors["scope"]} />
      <TextField id="lp-hours" label="Hours Budget" value={hours} onChange={setHours} inputMode="decimal" error={errors["hours"]} />
      <div className="grid gap-3 sm:grid-cols-2"><TextField id="lp-start" label="Start" type="date" value={c.start} onChange={set("start")} /><TextField id="lp-finish" label="Finish" type="date" value={c.finish} onChange={set("finish")} /></div>
      <AreaField id="lp-deliverables" label="Deliverables" value={c.deliverables} onChange={set("deliverables")} maxLength={4000} error={errors["deliverables"]} />
      <AreaField id="lp-risks" label="Risks" value={c.risks} onChange={set("risks")} maxLength={4000} />
      <AreaField id="lp-standards" label="Standards To Follow" value={c.standards} onChange={set("standards")} maxLength={4000} />
    </FormDialog>
  );
}

/** Estimated against actual hours and fee, for directors with commercial access only. Live until the commission is archived, then frozen. */
export function BenchmarkCard({ tenantId, projectId, title }: { tenantId: string; projectId: string; title: string }) {
  const q = useQuery(benchmarkQuery(tenantId, projectId));
  const b = q.data?.frozen ?? q.data?.live ?? null;
  const show = (n: number | null, money: boolean) => (n === null ? "Not recorded" : money ? formatGBP(n) : `${n} h`);
  return (
    <section className={CARD} aria-label={title}>
      <h3 className={H3}>{title}</h3>
      {q.error ? <p role="alert" className="mt-2 text-sm text-destructive">{friendlyError(q.error)}</p> : q.isPending || !b ? <p className="mt-2 text-sm text-muted-foreground">Loading…</p> : (
        <>
          <p className="mt-1 text-xs text-muted-foreground">{q.data?.frozen ? `Frozen at archive on ${dmy(b.frozen_on)}.` : "Live figures: approved timesheet hours, approved variation hours and issued invoices."}</p>
          <div className="mt-2 overflow-x-auto"><table className="w-full min-w-[26rem] text-sm">
            <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1 pr-3 font-medium">Measure</th><th className="py-1 pr-3 font-medium">Estimated</th><th className="py-1 pr-3 font-medium">Actual</th><th className="py-1 font-medium">Difference</th></tr></thead>
            <tbody>{benchmarkRows(b).map((r) => <tr key={r.label} className="border-t border-border"><td className="py-1.5 pr-3 text-foreground">{r.label}</td><td className="py-1.5 pr-3">{show(r.estimated, r.money)}</td><td className="py-1.5 pr-3">{show(r.actual, r.money)}</td>
              <td className={`py-1.5 ${r.variance !== null && r.variance > 0 && !r.money ? "font-medium text-destructive" : ""}`}>{r.variance === null ? "Not available" : `${r.variance > 0 ? "+" : ""}${r.money ? formatGBP(r.variance) : `${r.variance} h`}${r.pct !== null ? ` (${r.pct > 0 ? "+" : ""}${r.pct}%)` : ""}`}</td></tr>)}</tbody>
          </table></div>
        </>
      )}
    </section>
  );
}

function ClosingNote({ tenantId, projectId }: { tenantId: string; projectId: string }) {
  const q = useQuery(benchmarkQuery(tenantId, projectId));
  return q.data?.commercialNote ? <span> {q.data.commercialNote}</span> : null;
}

/** Delivery changes for directors: every variation with its reason, and the approved hours and fee against the hours actually worked. */
export function DeliveryChanges({ tenantId, projectId }: { tenantId: string; projectId: string }) {
  const q = useQuery(deliveryQuery(tenantId, projectId));
  const hours = (n: number | null) => (n === null ? "Not recorded" : `${n} h`), money = (n: number | null) => (n === null ? "Not recorded" : formatGBP(n));
  if (q.error) return <p role="alert" className="text-sm text-destructive">{friendlyError(q.error)}</p>;
  if (!q.data) return <p className="text-sm text-muted-foreground">Loading delivery changes…</p>;
  const d = q.data, p = deliveryPosition(d);
  return (
    <section className={CARD} aria-label="Delivery changes">
      <h3 className={H3}>Changes, approved budget and hours worked</h3>
      <p className="mt-1 text-xs text-muted-foreground">Only approved variations change the budget. Hours worked are approved timesheet hours. A figure that was never entered is shown as not recorded, and nothing is worked out from it.</p>
      <dl className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-4" aria-label="Delivery position">
        <div><dt className="text-muted-foreground">Agreed Hours</dt><dd className="font-medium text-foreground">{hours(d.original_hours)}</dd></div>
        <div><dt className="text-muted-foreground">Approved Variation Hours</dt><dd className="font-medium text-foreground">{p.approvedHours > 0 ? "+" : ""}{p.approvedHours} h</dd></div>
        <div><dt className="text-muted-foreground">Approved Hours Budget</dt><dd className="font-medium text-foreground">{hours(p.budgetHours)}</dd></div>
        <div><dt className="text-muted-foreground">Hours Worked</dt><dd className={`font-medium ${p.over ? "text-destructive" : "text-foreground"}`}>{d.actual_hours} h{p.usedPct !== null ? ` (${p.usedPct}%)` : ""}</dd></div>
        <div><dt className="text-muted-foreground">Agreed Fee Excluding VAT</dt><dd className="font-medium text-foreground">{money(d.original_fee)}</dd></div>
        <div><dt className="text-muted-foreground">Approved Variation Fee</dt><dd className="font-medium text-foreground">{formatGBP(p.approvedFee)}</dd></div>
        <div><dt className="text-muted-foreground">Approved Fee</dt><dd className="font-medium text-foreground">{money(p.budgetFee)}</dd></div>
        <div><dt className="text-muted-foreground">Hours Remaining</dt><dd className={`font-medium ${p.over ? "text-destructive" : "text-foreground"}`}>{p.remainingHours === null ? "Not available" : p.over ? `Over by ${-p.remainingHours} h` : `${p.remainingHours} h`}</dd></div>
      </dl>
      {p.over ? <p role="alert" className="mt-2 text-sm text-destructive">Hours worked are above the approved budget. Raise a variation with its reason before more work is done.</p> : null}
      {p.pending ? <p className="mt-2 text-sm text-foreground">{p.pending} {p.pending === 1 ? "variation is" : "variations are"} not decided yet and {p.pending === 1 ? "is" : "are"} not in the budget.</p> : null}
      <ul className="mt-3 space-y-2 text-sm" aria-label="Variations">
        {d.changes.map((c) => (
          <li key={c.id} className="rounded-md border border-border p-3">
            <p className="flex flex-wrap items-center gap-2"><span className="font-mono text-xs">{c.reference}</span><span className="font-medium text-foreground">{c.title}</span><span className="rounded-full border border-border px-2 py-0.5 text-xs capitalize text-foreground">{c.status.replace(/_/g, " ")}</span></p>
            <p className="mt-1 whitespace-pre-wrap text-foreground"><span className="text-muted-foreground">Reason: </span>{c.reason || "No reason recorded"}</p>
            <p className="mt-1 text-muted-foreground">{c.requested_by ? `Requested by ${c.requested_by}` : "Requester not recorded"}{c.requested_on ? ` on ${dmy(c.requested_on)}` : ""} · asked {hours(c.hours)} and {money(c.price)}
              {c.status === "approved" ? ` · approved ${hours(c.approved_hours)} and ${money(c.approved_price)}${c.decided_on ? ` on ${dmy(c.decided_on)}` : ""}` : ""}{c.programme_days ? ` · programme ${c.programme_days > 0 ? "+" : ""}${c.programme_days} days` : ""}</p>
            {c.decision_note ? <p className="mt-1 text-muted-foreground">Decision: {c.decision_note}</p> : null}
          </li>
        ))}
        {!d.changes.length ? <li className="text-muted-foreground">No variations have been raised on this project.</li> : null}
      </ul>
    </section>
  );
}

/** Close-out: selected handover files, feedback request, testimonial consent, Hot Debrief with actions and owners, and the commercial close. Nothing is sent to the client. */
export function CloseoutPanel({ tenantId, projectId, canManage, pipeline, people, me }: { tenantId: string; projectId: string; canManage: boolean; pipeline: boolean; people: { id: string; full_name: string; active?: boolean }[]; me: string | null }) {
  const q = useQuery({ ...closeoutQuery(tenantId, projectId), enabled: canManage });
  const run = useRun(tenantId);
  const [c, setC] = useState<Closeout | null>(null);
  const [adding, setAdding] = useState(false); const [closing, setClosing] = useState(false);
  useEffect(() => { if (q.data) setC(q.data.closeout); }, [q.data]);
  if (!canManage) return null;
  if (q.error) return <p role="alert" className="text-sm text-destructive">{friendlyError(q.error)}</p>;
  if (!c || !q.data) return <p className="text-sm text-muted-foreground">Loading close-out…</p>;
  const locked = !!c.archived_at;
  const picked = (id: string) => c.handover.some((h) => h.file_id === id);
  const name = (id: string) => people.find((p) => p.id === id)?.full_name ?? "Team member";
  const download = async (fileId: string, versionNo: number) => {
    const { data: v } = await supabase.from("project_file_versions").select("storage_path").eq("file_id", fileId).eq("version_no", versionNo).maybeSingle();
    const signed = v ? await supabase.storage.from("project-files").createSignedUrl(v.storage_path, 300) : null;
    if (signed?.data) window.open(signed.data.signedUrl, "_blank", "noopener"); else toast.error("That file isn't available to you.");
  };
  return (
    <div className="space-y-4">
      <section className={CARD} aria-label="Handover">
        <h3 className={H3}>Handover Deliverables</h3>
        <p className="mt-1 text-sm text-muted-foreground">Tick the stored files that are the agreed deliverables. Only ticked files appear in the handover list; nothing is sent from here.</p>
        <ul className="mt-2 space-y-1.5 text-sm" aria-label="Project files">
          {q.data.files.map((f) => (
            <li key={f.file_id} className="grid grid-cols-[1.25rem_minmax(0,1fr)_auto] items-center gap-2">
              <input type="checkbox" id={`ho-${f.file_id}`} className="size-4 accent-primary" checked={picked(f.file_id)} disabled={locked}
                onChange={(e) => setC({ ...c, handover: e.target.checked ? [...c.handover, { file_id: f.file_id, version_no: f.version_no }] : c.handover.filter((h) => h.file_id !== f.file_id) })} />
              <label htmlFor={`ho-${f.file_id}`} className="min-w-0 truncate text-foreground">{f.title} <span className="text-muted-foreground">· {f.file_name} · version {f.version_no}</span></label>
              {picked(f.file_id) ? <Button size="sm" variant="outline" onClick={() => void download(f.file_id, c.handover.find((h) => h.file_id === f.file_id)!.version_no)} aria-label={`Download ${f.title}`}>Download</Button> : <span />}
            </li>
          ))}
          {!q.data.files.length ? <li className="text-muted-foreground">No files are stored on this project yet.</li> : null}
        </ul>
      </section>
      <HandoverPanel tenantId={tenantId} projectId={projectId} saved={q.data.closeout.handover.length} dirty={JSON.stringify(c.handover) !== JSON.stringify(q.data.closeout.handover)} />
      <section className={CARD} aria-label="Feedback and testimonial">
        <h3 className={H3}>Feedback And Testimonial</h3>
        <fieldset disabled={locked} className="mt-2 grid gap-3 sm:grid-cols-2">
          <TextField id="co-feedback-on" label="Feedback Requested On" type="date" value={c.feedback_requested_on ?? ""} onChange={(v) => setC({ ...c, feedback_requested_on: v || null })} />
          <SelectField id="co-testimonial" label="Testimonial Consent" value={c.testimonial} onChange={(v) => setC({ ...c, testimonial: v as Closeout["testimonial"] })}>
            <option value="not_asked">Not asked</option><option value="consented">Client consented</option><option value="declined">Client declined</option></SelectField>
          <AreaField id="co-feedback-note" label="Feedback received or why it was not requested" value={c.feedback_note} onChange={(v) => setC({ ...c, feedback_note: v })} maxLength={1000} />
          <AreaField id="co-testimonial-note" label="Who consented, how and to what" value={c.testimonial_note} onChange={(v) => setC({ ...c, testimonial_note: v })} maxLength={1000} />
        </fieldset>
      </section>
      <section className={CARD} aria-label="Hot Debrief">
        <h3 className={H3}>Hot Debrief</h3>
        <fieldset disabled={locked} className="mt-2 grid gap-3 sm:grid-cols-2">
          <TextField id="co-held" label="Held On" type="date" value={c.debrief.held_on} onChange={(v) => setC({ ...c, debrief: { ...c.debrief, held_on: v } })} />
          <span />
          <AreaField id="co-well" label="What Went Well" value={c.debrief.went_well} onChange={(v) => setC({ ...c, debrief: { ...c.debrief, went_well: v } })} maxLength={3000} />
          <AreaField id="co-improve" label="What To Improve" value={c.debrief.improve} onChange={(v) => setC({ ...c, debrief: { ...c.debrief, improve: v } })} maxLength={3000} />
          <div className="sm:col-span-2"><AreaField id="co-lessons" label="Lessons For Future Commissions" value={c.debrief.lessons} onChange={(v) => setC({ ...c, debrief: { ...c.debrief, lessons: v } })} maxLength={3000} /></div>
        </fieldset>
        <p className="mt-3 text-sm font-medium text-foreground">Actions</p>
        <ul className="mt-1 space-y-1.5 text-sm" aria-label="Debrief actions">
          {q.data.actions.map((a) => (
            <li key={a.id} className="grid grid-cols-[1.25rem_minmax(0,1fr)] items-start gap-2">
              <input type="checkbox" id={`act-${a.id}`} className="mt-0.5 size-4 accent-primary" checked={!!a.done_at} disabled={run.isPending || locked} onChange={(e) => { const done = e.target.checked; run.mutate(() => setActionDone(tenantId, a.id, done)); }} />
              <label htmlFor={`act-${a.id}`} className="text-foreground">{a.text} <span className="text-muted-foreground">· {name(a.owner_employee_id)}{a.owner_employee_id === me ? " (you)" : ""} · {a.due_on ? `due ${dmy(a.due_on)}` : "no due date"}</span></label>
            </li>
          ))}
          {!q.data.actions.length ? <li className="text-muted-foreground">No actions recorded.</li> : null}
        </ul>
        {!locked ? <Button size="sm" variant="outline" className="mt-2" onClick={() => setAdding(true)}>Add Action</Button> : null}
      </section>
      {!locked ? <Button disabled={run.isPending} onClick={() => run.mutate(() => saveCloseout(tenantId, projectId, c.version, c), { onSuccess: () => toast.success("Close-out saved. Nothing has been sent.") })}>Save Close-out</Button> : <p className="text-sm text-muted-foreground">Archived: this close-out is read-only.</p>}
      <section className={CARD} aria-label="Commercial close">
        <h3 className={H3}>Commercial Close</h3>
        {c.commercial_closed_at ? <p className="mt-1 text-sm text-foreground">Closed.{pipeline ? <ClosingNote tenantId={tenantId} projectId={projectId} /> : " The closing position is recorded for Owner/Admins with commercial access."}</p> : <p className="mt-1 text-sm text-muted-foreground">Not closed. An Owner/Admin with commercial access confirms the final hours, fee and invoicing position.</p>}
        {pipeline && !c.commercial_closed_at && !locked ? <Button size="sm" className="mt-2" onClick={() => setClosing(true)}>Close Commercial Position</Button> : null}
      </section>
      {pipeline ? <BenchmarkCard tenantId={tenantId} projectId={projectId} title="Benchmark: estimated against actual" /> : null}
      {adding ? <ActionDialog people={people.filter((p) => p.active !== false)} pending={run.isPending} onClose={() => setAdding(false)}
        onSave={(text, owner, due) => run.mutate(() => addCloseoutAction(tenantId, projectId, text, owner, due), { onSuccess: () => { toast.success("Action added."); setAdding(false); } })} /> : null}
      {closing ? <CloseDialog pending={run.isPending} onClose={() => setClosing(false)} onSave={(note) => run.mutate(() => closeCommercial(tenantId, projectId, q.data.closeout.version, note), { onSuccess: () => { toast.success("Commercial position closed."); setClosing(false); } })} /> : null}
    </div>
  );
}
function ActionDialog({ people, pending, onClose, onSave }: { people: { id: string; full_name: string }[]; pending: boolean; onClose: () => void; onSave: (text: string, owner: string, due: string | null) => void }) {
  const [text, setText] = useState(""); const [owner, setOwner] = useState(""); const [due, setDue] = useState(""); const [error, setError] = useState<string>();
  return (
    <FormDialog title="Add A Debrief Action" description="Every action has an owner. The owner can mark it done." submit="Add Action" pending={pending} onClose={onClose}
      onSubmit={() => { if (!text.trim() || !owner) { setError("Describe the action and choose its owner."); return; } onSave(text.trim(), owner, due || null); }}>
      <TextField id="da-text" label="Action" value={text} onChange={setText} maxLength={500} error={error} />
      <SelectField id="da-owner" label="Owner" value={owner} onChange={setOwner}><option value="">Choose a person</option>{people.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}</SelectField>
      <TextField id="da-due" label="Due Date" type="date" value={due} onChange={setDue} />
    </FormDialog>
  );
}
function CloseDialog({ pending, onClose, onSave }: { pending: boolean; onClose: () => void; onSave: (note: string) => void }) {
  const [note, setNote] = useState(""); const [ok, setOk] = useState(false); const [error, setError] = useState<string>();
  return (
    <FormDialog title="Close The Commercial Position" description="Confirm the final hours, fee and invoicing position have been checked. This records the close; it does not change any invoice or financial record." submit="Close Commercial Position" pending={pending} onClose={onClose}
      onSubmit={() => { if (note.trim().length < 5 || !ok) { setError("Summarise the position and tick the confirmation."); return; } onSave(note.trim()); }}>
      <AreaField id="cc-note" label="Closing Position" value={note} onChange={setNote} maxLength={1000} error={error} />
      <label className="flex items-start gap-2 text-sm text-foreground"><input type="checkbox" className="mt-0.5 size-4 accent-primary" checked={ok} onChange={(e) => setOk(e.target.checked)} />I have checked the final hours, fee and invoicing position.</label>
    </FormDialog>
  );
}

/** The client's approved onboarding form, linked once to the commission and reused for the proposal, agreement and later stages. */
export function RegistrationLink({ tenantId, opportunityId, clientId, linkedId, version, canAct }: { tenantId: string; opportunityId: string; clientId: string; linkedId: string | null; version: number; canAct: boolean }) {
  const forms = useQuery({ ...approvedOnboardingsQuery(tenantId, clientId), enabled: canAct && !linkedId });
  const run = useRun(tenantId);
  const [pick, setPick] = useState("");
  if (linkedId) return <p className="text-sm text-foreground">An approved onboarding form is linked. Its details fill the proposal and agreement.</p>;
  if (!canAct) return null;
  const options = forms.data ?? [];
  return options.length ? (
    <div className="flex flex-wrap items-end gap-2">
      <SelectField id="reg-form" label="Approved Onboarding Form" value={pick} onChange={setPick}><option value="">Choose a form</option>{options.map((f) => <option key={f.id} value={f.id}>{f.invitee_company} · {f.invitee_name}{f.approved_at ? ` · approved ${formatDateGB(f.approved_at.slice(0, 10) as never)}` : ""}</option>)}</SelectField>
      <Button size="sm" disabled={!pick || run.isPending} onClick={() => run.mutate(() => linkOnboarding(tenantId, opportunityId, pick, version), { onSuccess: () => toast.success("Onboarding form linked.") })}>Link Form</Button>
    </div>
  ) : <p className="text-sm text-muted-foreground">{forms.isPending ? "Looking for approved forms…" : "This client has no approved onboarding form yet."}</p>;
}
