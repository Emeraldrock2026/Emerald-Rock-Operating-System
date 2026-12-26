import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { StatusBadge } from "@/components/app/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { agreementQuery, agreementVersionsQuery, reviewAgreement, saveAgreement } from "@/lib/commission-data";
import { friendlyError } from "@/lib/db-errors";
import { closeGaps, draftProblem, numberingFindings, renumberNote, runs, type NumberingFindings } from "@/lib/domain/agreement-numbering";
import type { AgreementClause } from "@/lib/domain/commission-schedule";
import { formatTimestamp } from "@/lib/domain/dates";

const CARD = "rounded-lg border border-border bg-card p-4 sm:p-5";
const H2 = "font-display text-lg font-bold text-foreground";
const points = (f: NumberingFindings) => f.gaps.length + f.duplicates.length + f.crossRefs.filter((r) => r.issue).length;

/**
 * This business's consultancy agreement text: the stored versions, a check of the clause numbers and references, a corrected version a
 * director prepares and saves as a new version, and the director's confirmation. Stored versions never change and nothing is confirmed here automatically.
 */
export function AgreementCard({ tenantId, timezone }: { tenantId: string; timezone: string }) {
  const qc = useQueryClient();
  const q = useQuery(agreementQuery(tenantId));
  const versions = useQuery(agreementVersionsQuery(tenantId));
  const [ok, setOk] = useState(false);
  const [draft, setDraft] = useState<{ title: string; note: string; clauses: AgreementClause[] } | null>(null);
  const a = q.data;
  const found = useMemo(() => (a ? numberingFindings(a.clauses) : null), [a]);
  const closed = useMemo(() => (a && found && found.gaps.length > 0 ? numberingFindings(closeGaps(a.clauses).clauses) : null), [a, found]);
  const draftFound = useMemo(() => (draft ? numberingFindings(draft.clauses) : null), [draft]);
  const settle = () => qc.invalidateQueries({ queryKey: ["tenant", tenantId] });
  const review = useMutation({ mutationFn: async () => { if (a) await reviewAgreement(tenantId, a.version); }, onSuccess: () => { setOk(false); toast.success("Clause numbering confirmed. Proposals can now be finalised with this text."); }, onError: (e) => toast.error(friendlyError(e)), onSettled: settle });
  const save = useMutation({
    mutationFn: async () => { if (!a || !draft) throw new Error("Nothing to save."); return saveAgreement(tenantId, draft.title.trim(), draft.clauses.map((c) => ({ ref: c.ref.trim(), text: c.text.trim(), level: c.level })), draft.note.trim(), a.version); },
    onSuccess: (v) => { setDraft(null); setOk(false); toast.success(`Saved as version ${v}. A director still has to confirm its numbering before a proposal can be finalised with it.`); },
    onError: (e) => toast.error(friendlyError(e)), onSettled: settle,
  });
  const problem = a && draft ? draftProblem(draft.clauses, a.clauses, draft.title, draft.note) : null;
  const setClause = (i: number, patch: Partial<AgreementClause>) => setDraft((d) => (d ? { ...d, clauses: d.clauses.map((c, k) => (k === i ? { ...c, ...patch } : c)) } : d));
  const renumber = () => setDraft((d) => { if (!d) return d; const r = closeGaps(d.clauses); const n = renumberNote(r.changed); return { ...d, clauses: r.clauses, note: d.note.trim() ? d.note : n }; });

  return (
    <section className={CARD} aria-label="Agreement text">
      <h2 className={H2}>Agreement Text</h2>
      {q.error ? <p role="alert" className="mt-2 text-sm text-destructive">{friendlyError(q.error)}</p> : q.isPending ? <p className="mt-2 text-sm text-muted-foreground">Loading…</p> : !a || !found ? <p className="mt-2 text-sm text-muted-foreground">No agreement text is stored for this business. Proposals are made without one.</p> : (
        <>
          <div className="mt-1 flex flex-wrap items-center gap-2"><p className="text-sm text-foreground">{a.title} · version {a.version}</p>
            <StatusBadge tone={a.reviewed_at ? "ok" : "pending"}>{a.reviewed_at ? `Numbering confirmed ${formatTimestamp(a.reviewed_at, timezone)}` : "Clause numbering needs a director's review"}</StatusBadge></div>

          <div role="region" aria-label="Numbering check" className={`mt-3 rounded-md border p-3 text-sm ${points(found) > 0 ? "border-warning/50 bg-warning/10" : "border-border bg-muted/30"}`}>
            <p className="font-medium text-foreground">Numbering check for version {a.version}</p>
            {found.gaps.length > 0 ? (
              <>
                <p className="mt-1 text-foreground">Section numbers in this version skip {found.gaps.join(", ")}: they run {runs(found.sections.map((s) => s.no))}. A numbered list in the original document would not skip a number, so the sections after the gap are probably numbered one too high here.</p>
                <p className="mt-1 text-foreground">Numbered without a gap: {found.shifted.map((s) => `${s.heading} ${s.would} (shown here as ${s.now})`).join("; ")}.</p>
              </>
            ) : <p className="mt-1 text-foreground">Sections are numbered {runs(found.sections.map((s) => s.no)) || "without section numbers"}, with no number skipped.</p>}
            {found.duplicates.length > 0 ? <p className="mt-1 text-foreground">More than one clause is numbered {found.duplicates.join(", ")}.</p> : null}
            {found.crossRefs.length > 0 ? (
              <>
                <p className="mt-2 text-foreground">The wording refers to other clauses by number {found.crossRefs.length} {found.crossRefs.length === 1 ? "time" : "times"}. Each reference is listed with the clause that number points to{closed ? ", in this version and if the sections were numbered without a gap. Where the two differ, the references and the numbers cannot both be right" : ""}:</p>
                <ul className="mt-1 space-y-1" aria-label="References between clauses">
                  {found.crossRefs.map((r, i) => {
                    const alt = closed?.crossRefs[i];
                    const here = r.target ? `${r.target.section || "no section"} – “${r.target.excerpt}”` : "no clause has this number";
                    const there = alt ? (alt.target ? alt.target.section || "no section" : "no clause would have this number") : null;
                    return (
                      <li key={i} className="text-foreground"><span className="font-mono text-xs">{r.from || "unnumbered"}</span> ({r.fromSection || "before the first section"}) refers to clause <span className="font-mono text-xs">{r.cited}</span>: {here}
                        {r.issue === "self_mismatch" ? <span className="font-medium"> – it calls itself clause {r.cited} but is numbered {r.from}</span> : null}
                        {there && alt && (alt.target?.section ?? "") !== (r.target?.section ?? "") ? <span> · without a gap: {there}{alt.issue === "self_mismatch" ? `, and the clause would call itself ${alt.cited} while numbered ${alt.from}` : ""}</span> : null}</li>
                    );
                  })}
                </ul>
              </>
            ) : null}
            <p className="mt-2 text-muted-foreground">This compares numbers only. It does not say which is right and is not legal advice. Nothing is corrected or confirmed automatically: a director prepares a corrected version against the signed master document, and only a director confirms it. Versions already saved are kept exactly as they are.</p>
          </div>

          {a.source_note ? <p className="mt-2 rounded-md border border-border bg-muted/30 p-2 text-sm text-muted-foreground"><span className="font-medium text-foreground">Note saved with version {a.version}: </span>{a.source_note}</p> : null}
          <p className="mt-2 text-sm text-muted-foreground">Words in double braces, such as {"{{invoice_frequency}}"}, are filled in on each proposal from its own invoicing schedule, payment days, project number and client details. The wording itself is not editable on a proposal.</p>
          <details className="mt-2 text-sm"><summary className="cursor-pointer font-medium text-foreground">Read The {a.clauses.length} Clauses</summary>
            <ol className="mt-2 space-y-1.5" aria-label="Clauses">{a.clauses.map((c, i) => <li key={i} className={c.level === 0 ? "font-medium text-foreground" : c.level === 2 ? "pl-8 text-muted-foreground" : "pl-4 text-muted-foreground"}>{c.ref ? <span className="mr-2 font-mono text-xs text-foreground">{c.ref}</span> : null}{c.text}</li>)}</ol></details>

          {versions.data && versions.data.length > 1 ? (
            <div className="mt-3 text-sm"><p className="font-medium text-foreground">Saved versions</p>
              <ul className="mt-1 space-y-0.5 text-muted-foreground" aria-label="Saved versions">{versions.data.map((v) => <li key={v.version}>Version {v.version}, saved {formatTimestamp(v.created_at, timezone)} · {v.reviewed_at ? `numbering confirmed ${formatTimestamp(v.reviewed_at, timezone)}` : "numbering not confirmed"}{v.version === a.version ? " · used on new proposals" : " · kept unchanged"}</li>)}</ul></div>
          ) : null}

          {!draft ? (
            <div className="mt-3"><Button size="sm" variant="outline" onClick={() => setDraft({ title: a.title, note: "", clauses: a.clauses.map((c) => ({ ...c })) })}>Prepare A Corrected Version</Button>
              <p className="mt-1 text-sm text-muted-foreground">Saves version {a.version + 1}. Version {a.version} stays as it is, and so does every proposal already made final.</p></div>
          ) : (
            <div role="region" aria-label="Corrected version" className="mt-3 space-y-3 rounded-md border border-border p-3">
              <p className="text-sm font-medium text-foreground">Corrected version (will be saved as version {a.version + 1})</p>
              <p className="text-sm text-muted-foreground">Change a clause number, or a number written inside the wording, only where the signed master document differs from what is shown. Words in double braces must stay.</p>
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="outline" disabled={!draftFound || draftFound.shifted.length === 0} onClick={renumber}>Renumber Sections Without Gaps</Button>
                <p role="status" aria-label="Draft check" className="text-sm text-muted-foreground">{draftFound ? `${draftFound.gaps.length === 0 ? "No section number skipped" : `Skips ${draftFound.gaps.join(", ")}`}; sections ${runs(draftFound.sections.map((s) => s.no)) || "unnumbered"}; ${draftFound.crossRefs.filter((r) => r.issue).length} of ${draftFound.crossRefs.length} references point to no clause or to the wrong one.` : ""}</p>
              </div>
              <div><Label htmlFor="ag-title">Title</Label><Input id="ag-title" value={draft.title} maxLength={200} onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></div>
              <ol className="max-h-[32rem] space-y-2 overflow-y-auto pr-1" aria-label="Clauses to correct">
                {draft.clauses.map((c, i) => {
                  const refs = draftFound?.crossRefs.filter((r) => r.index === i) ?? [];
                  return (
                    <li key={i} className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-2">
                      <Input aria-label={`Clause ${i + 1} number`} className="font-mono text-xs" value={c.ref} maxLength={12} onChange={(e) => setClause(i, { ref: e.target.value })} />
                      <div className="min-w-0"><Textarea aria-label={`Clause ${i + 1} wording`} rows={c.level === 0 ? 1 : 2} className={c.level === 0 ? "min-h-9 font-medium" : ""} value={c.text} maxLength={6000} onChange={(e) => setClause(i, { text: e.target.value })} />
                        {refs.map((r, k) => <p key={k} className={`mt-0.5 text-xs ${r.issue ? "font-medium text-foreground" : "text-muted-foreground"}`}>Refers to {r.cited}: {r.target ? r.target.section || "no section" : "no clause has this number"}{r.issue === "self_mismatch" ? ` – calls itself ${r.cited} but is numbered ${r.from}` : ""}</p>)}</div>
                    </li>
                  );
                })}
              </ol>
              <div><Label htmlFor="ag-note">What was corrected, and what it was checked against</Label><Textarea id="ag-note" rows={3} maxLength={2000} value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} /></div>
              {problem ? <p role="status" aria-label="Before saving" className="text-sm text-muted-foreground">{problem}</p> : null}
              <div className="flex flex-wrap gap-2"><Button size="sm" disabled={Boolean(problem) || save.isPending} onClick={() => save.mutate()}>Save As Version {a.version + 1}</Button><Button size="sm" variant="ghost" disabled={save.isPending} onClick={() => setDraft(null)}>Discard</Button></div>
            </div>
          )}

          {!a.reviewed_at && !draft ? (
            <div className="mt-4 space-y-2 border-t border-border pt-3">
              {points(found) > 0 ? <p className="text-sm text-foreground">Version {a.version} still has the numbering points listed above. Confirm it only if it matches the signed master document as it stands.</p> : null}
              <label className="flex items-start gap-2 text-sm text-foreground"><input type="checkbox" className="mt-0.5 size-4 accent-primary" checked={ok} onChange={(e) => setOk(e.target.checked)} />I have checked every clause number and cross-reference in version {a.version} against the signed master document.</label>
              <Button size="sm" disabled={!ok || review.isPending} onClick={() => review.mutate()}>Confirm Clause Numbering</Button>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
