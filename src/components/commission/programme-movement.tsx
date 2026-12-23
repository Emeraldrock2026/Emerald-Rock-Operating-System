import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { StatusBadge } from "@/components/app/status-badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { programmeReviewsQuery, reviewProgramme } from "@/lib/commission-data";
import { friendlyError } from "@/lib/db-errors";
import { INTEGRITY_ITEMS } from "@/lib/domain/commission";
import { formatDateGB, formatTimestamp } from "@/lib/domain/dates";
import { KIND_LABEL, movements, programmeHealth, signedDays, toProgrammeRow, trend, type ProgrammeRow } from "@/lib/domain/programme-register";
import { readAllPages } from "@/lib/read-all-pages";

const TONE = { green: "ok", amber: "pending", red: "danger" } as const;
const TREND = { slipping: "Slipping", recovering: "Recovering", steady: "Steady" } as const;

/** Signed movement of planned completion for every registered programme revision, from the dates typed into the register. */
export function ProgrammeMovement({ tenantId, projectId }: { tenantId: string; projectId: string }) {
  const q = useQuery({
    queryKey: ["tenant", tenantId, "project", projectId, "register", "programmes", "movement"],
    queryFn: async (): Promise<ProgrammeRow[]> => {
      const data = await readAllPages((from, to) => supabase.from("project_records").select("id, reference, title, status, created_at, fields").eq("project_id", projectId).eq("module_id", "programmes").order("reference").order("id").range(from, to));
      return ((data ?? []) as unknown as Parameters<typeof toProgrammeRow>[0][]).map(toProgrammeRow);
    },
  });
  const rows = (q.data ?? []).filter((r) => r.kind && r.planned_completion);
  if (q.error) return <p role="alert" className="mb-3 text-sm text-destructive">{friendlyError(q.error)}</p>;
  if (!rows.length) return <p className="mb-3 rounded-md border border-dashed p-3 text-sm text-muted-foreground">Movement, float and trend appear here once a programme has a type and a planned completion date.</p>;
  const mv = movements(q.data ?? []);
  const sorted = [...rows].sort((a, b) => (b.data_date ?? "").localeCompare(a.data_date ?? "") || b.created_at.localeCompare(a.created_at));
  return (
    <section aria-label="Programme movement" className="mb-4 rounded-lg border bg-card p-4">
      <h3 className="font-display text-base font-bold text-foreground">Movement of planned completion</h3>
      <p className="mt-1 text-xs text-muted-foreground">Days later (+) or earlier (−) than the previous revision of the same type, the first accepted programme, the latest accepted programme and the current contractual date.</p>
      <ul className="mt-3 space-y-2 text-sm">
        {sorted.map((r) => { const m = mv.get(r.id)!, h = programmeHealth(r, m), t = r.kind ? trend(q.data ?? [], r.programme_id, r.kind) : null;
          return (
            <li key={r.id} className="rounded-md border border-border p-3">
              <div className="flex flex-wrap items-center gap-2"><span className="font-mono text-xs">{r.reference}</span><span className="font-medium text-foreground">{r.programme_id || "No ID"} · Rev {r.revision || "–"} · {r.kind ? KIND_LABEL[r.kind] : ""}</span>
                {h ? <StatusBadge tone={TONE[h.tone]}>{h.tone === "green" ? "On track" : h.tone === "amber" ? "Watch" : "Late"}</StatusBadge> : null}{t ? <span className="text-xs text-muted-foreground">Trend: {TREND[t]}</span> : null}</div>
              <dl className="mt-2 grid gap-x-6 gap-y-1 text-muted-foreground sm:grid-cols-2 lg:grid-cols-3">
                <div><dt className="inline text-foreground">Data date: </dt><dd className="inline">{r.data_date ? formatDateGB(r.data_date) : "Not set"}</dd></div>
                <div><dt className="inline text-foreground">Planned completion: </dt><dd className="inline">{formatDateGB(r.planned_completion!)}</dd></div>
                <div><dt className="inline text-foreground">Contractual completion: </dt><dd className="inline">{r.contract_completion ? formatDateGB(r.contract_completion) : "Not set"}{r.original_completion && r.original_completion !== r.contract_completion ? ` (originally ${formatDateGB(r.original_completion)})` : ""}</dd></div>
                <div><dt className="inline text-foreground">Against previous{m.previousRef ? ` (${m.previousRef})` : ""}: </dt><dd className="inline">{signedDays(m.previous)}</dd></div>
                <div><dt className="inline text-foreground">Against baseline: </dt><dd className="inline">{signedDays(m.baseline)}</dd></div>
                <div><dt className="inline text-foreground">Against accepted: </dt><dd className="inline">{signedDays(m.accepted)}</dd></div>
                <div><dt className="inline text-foreground">Against contract: </dt><dd className="inline">{signedDays(m.contract)}</dd></div>
                <div><dt className="inline text-foreground">Terminal float: </dt><dd className="inline">{r.float_days === null ? "Not set" : `${r.float_days} days`}</dd></div>
                <div><dt className="inline text-foreground">Buffer: </dt><dd className="inline">{r.buffer_days === null ? "Not set" : `${r.buffer_days} days`}</dd></div>
              </dl>
              {h && h.tone !== "green" ? <p className="mt-1 text-foreground">{h.reason}</p> : null}
            </li>
          ); })}
      </ul>
    </section>
  );
}

/** Integrity checklist and reviewer approval for one programme revision. A typed programme is issued only after an approved review of exactly that version. */
export function ProgrammeReviewBox({ tenantId, projectId, recordId, version, status, typed, dirty, canManage, timezone }: { tenantId: string; projectId: string; recordId: string; version: number; status: string; typed: boolean; dirty: boolean; canManage: boolean; timezone: string }) {
  const qc = useQueryClient();
  const q = useQuery(programmeReviewsQuery(tenantId, projectId));
  const [answers, setAnswers] = useState<Record<string, boolean>>({}); const [note, setNote] = useState("");
  const reviews = (q.data ?? []).filter((r) => r.record_id === recordId);
  const latest = reviews[0] ?? null;
  const run = useMutation({
    mutationFn: (approve: boolean) => reviewProgramme(tenantId, recordId, version, Object.fromEntries(INTEGRITY_ITEMS.map((i) => [i.key, answers[i.key] === true])), approve, note.trim()),
    onSuccess: (_d, approve) => { toast.success(approve ? "Review approved. The programme can now be issued." : "Returned for changes."); setNote(""); },
    onError: (e) => toast.error(friendlyError(e)), onSettled: () => qc.invalidateQueries({ queryKey: ["tenant", tenantId, "project", projectId] }),
  });
  const all = INTEGRITY_ITEMS.every((i) => answers[i.key] === true);
  const current = latest && latest.record_version === version;
  return (
    <section aria-label="Integrity review" className="space-y-2 rounded-lg border p-3">
      <h3 className="text-sm font-semibold">Integrity checklist and review</h3>
      {!typed ? <p className="text-xs text-muted-foreground">Choose a programme type and save to bring this revision under review. Records without a type behave as before.</p> : null}
      {latest ? <p className="text-sm text-foreground">{latest.outcome === "approved" ? "Approved" : "Returned"} {formatTimestamp(latest.reviewed_at, timezone)}{latest.self_review ? " · reviewed by its author (Owner/Admin)" : ""}{latest.note ? ` · ${latest.note}` : ""}
        {status === "draft" && !current ? <span className="block text-muted-foreground">The record has changed since that review, so it needs reviewing again before it is issued.</span> : null}</p>
        : typed ? <p className="text-sm text-muted-foreground">Not reviewed yet. It cannot be marked submitted or current until the checklist is approved.</p> : null}
      {typed && canManage && status === "draft" ? (
        <>
          <ul className="space-y-1.5 text-sm" aria-label="Integrity checklist">
            {INTEGRITY_ITEMS.map((i) => <li key={i.key} className="grid grid-cols-[1.25rem_minmax(0,1fr)] items-start gap-2"><input type="checkbox" id={`pi-${i.key}`} className="mt-0.5 size-4 accent-primary" checked={answers[i.key] === true} onChange={(e) => setAnswers({ ...answers, [i.key]: e.target.checked })} /><label htmlFor={`pi-${i.key}`}>{i.text}</label></li>)}
          </ul>
          <div><Label htmlFor="pi-note">Reviewer's note (needed when returning it)</Label><Textarea id="pi-note" rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} /></div>
          {dirty ? <p className="text-xs text-muted-foreground">Save your changes before reviewing.</p> : null}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={!all || dirty || run.isPending} onClick={() => run.mutate(true)}>Approve review</Button>
            <Button size="sm" variant="outline" disabled={dirty || run.isPending || note.trim().length < 5} onClick={() => run.mutate(false)}>Return for changes</Button>
          </div>
        </>
      ) : null}
    </section>
  );
}
