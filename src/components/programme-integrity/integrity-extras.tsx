import { Copy, Download } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { StatusBadge } from "@/components/app/status-badge";
import { CONTRACT_FORMS, contractReviewChecklist, type ReviewEntry } from "@/lib/domain/programme-integrity/contract-review";
import { riverContext, type SessionAssessment } from "@/lib/domain/programme-integrity/session";
import { downloadText, fileStamp, hours, safeName } from "./integrity-results";

const Empty = ({ title, children }: { title: string; children: string }) => (
  <div className="rounded-lg border border-dashed border-border p-6">
    <h2 className="font-display text-base font-bold text-foreground">{title}</h2>
    <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{children}</p>
  </div>
);
const FIELD: Record<string, string> = { name: "Name", kind: "Activity type", start: "Start", finish: "Finish", durationHours: "Duration", remainingDurationHours: "Remaining duration", status: "Status", actualStart: "Actual start", actualFinish: "Actual finish", totalFloatHours: "Total float", constraint: "Constraint", calendarId: "Calendar", wbs: "WBS" };
const HOURS = new Set(["durationHours", "remainingDurationHours", "totalFloatHours"]);
const SHOWN = 200;
const more = (n: number) => (n > SHOWN ? <p className="mt-2 text-xs text-muted-foreground">Showing the first {SHOWN} of {n}. The full report download has them all.</p> : null);

/** What changed between the accepted baseline file and the current file, matched only by unique activity ID. Kept apart from the score. */
export function RevisionComparisonPanel({ result, hoursPerDay }: { result: SessionAssessment | null; hoursPerDay: number }) {
  if (!result) return <Empty title="No comparison yet">Run a check with an accepted baseline file on the Assessment section, then come back here to see what changed between the two.</Empty>;
  if (!result.audit.baseline) return <Empty title="No baseline was supplied">The last check was run without a baseline file. Add the accepted baseline on the Assessment section and run the check again to compare the two revisions.</Empty>;
  if (!result.comparison) return <div role="alert" className="rounded-lg border border-border bg-card p-5"><h2 className="font-display text-base font-bold text-foreground">These two files can't be compared</h2><p className="mt-1 text-sm text-muted-foreground">{result.comparisonIssue}</p></div>;
  const c = result.comparison, val = (f: string, v: unknown) => (v === null || v === undefined || v === "" ? "None" : HOURS.has(f) ? hours(v, hoursPerDay) : String(v));
  const link = (l: readonly [string, string, string | null, number | null]) => `${l[0]} → ${l[1]} · ${l[2] ?? "type unknown"} · lag ${l[3] === null ? "unknown" : `${l[3]} h`}`;
  const list = (title: string, items: string[]) => (
    <section aria-label={title} className="rounded-lg border border-border bg-card p-4">
      <h3 className="font-display text-base font-bold text-foreground">{title} ({items.length})</h3>
      {items.length ? <ul className="mt-2 space-y-1 text-sm text-foreground">{items.slice(0, SHOWN).map((t, i) => <li key={i} className="break-words">{t}</li>)}</ul> : <p className="mt-1 text-sm text-muted-foreground">None.</p>}
      {more(items.length)}
    </section>
  );
  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-border bg-card p-4">
        <h2 className="font-display text-lg font-bold text-foreground">Revision comparison</h2>
        <p className="mt-1 break-all text-sm text-muted-foreground">From {result.audit.baseline.fileName} to {result.audit.source.fileName}</p>
        <p className="mt-2 text-sm text-foreground">A list of differences between the two files, matched by exact activity ID. It is separate from the integrity score and does not judge whether a change is acceptable. Links to activities outside either file are left out, and calendars are not compared.</p>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {list("Activities added", c.added.map((a) => `${a.code}${a.name ? ` · ${a.name}` : ""}`))}
        {list("Activities removed", c.removed.map((a) => `${a.code}${a.name ? ` · ${a.name}` : ""}`))}
        {list("Relationships added", c.addedRelationships.map(link))}
        {list("Relationships removed", c.removedRelationships.map(link))}
      </div>
      <section aria-label="Activities changed" className="rounded-lg border border-border bg-card p-4">
        <h3 className="font-display text-base font-bold text-foreground">Activities changed ({c.changed.length})</h3>
        {c.changed.length ? (
          <ul className="mt-2 space-y-2">
            {c.changed.slice(0, SHOWN).map((a) => (
              <li key={a.code} className="rounded-md border border-border p-3 text-sm">
                <p className="break-words font-semibold text-foreground">{a.code}{a.name ? ` · ${a.name}` : ""}</p>
                <ul className="mt-1 space-y-0.5 text-muted-foreground">{a.changes.map((ch) => <li key={ch.field} className="break-words"><span className="text-foreground">{FIELD[ch.field] ?? ch.field}:</span> {val(ch.field, ch.previous)} → {val(ch.field, ch.current)}</li>)}</ul>
              </li>
            ))}
          </ul>
        ) : <p className="mt-1 text-sm text-muted-foreground">None.</p>}
        {more(c.changed.length)}
      </section>
    </div>
  );
}

const STATUS: { value: string; label: string }[] = [{ value: "pending", label: "Not reviewed yet" }, { value: "reviewed", label: "Reviewed" }, { value: "issue", label: "Issue found" }];
/** A person's own review against the contract. Prompts only: nothing here is decided by the app, and it never touches the score. */
export function ContractReviewPanel({ form, onForm, entries, onEntries, reviewer }: { form: string; onForm: (f: string) => void; entries: Record<string, ReviewEntry>; onEntries: (e: Record<string, ReviewEntry>) => void; reviewer: string }) {
  const review = contractReviewChecklist(form, entries);
  const set = (id: string, patch: ReviewEntry) => onEntries({ ...entries, [id]: { ...entries[id], ...patch, reviewer } });
  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-border bg-card p-4">
        <h2 className="font-display text-lg font-bold text-foreground">Contract review</h2>
        <p className="mt-1 text-sm text-foreground">Prompts for your own review of the programme against the contract. Emerald Rock OS does not read the contract or decide compliance, and this review is kept separate from the integrity score. An item counts as reviewed only when you record the evidence you relied on.</p>
        <p className="mt-1 text-sm text-muted-foreground">{review.note}</p>
        <div className="mt-3 max-w-xs space-y-1.5">
          <Label htmlFor="pic-contract-form">Form of contract</Label>
          <Select value={form} onValueChange={onForm}>
            <SelectTrigger id="pic-contract-form" className="h-11 w-full"><SelectValue /></SelectTrigger>
            <SelectContent>{CONTRACT_FORMS.map((f) => <SelectItem key={f} value={f}>{f === "Generic" ? "Other or bespoke" : f}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">Not saved. Your notes are included in the full report download once you have run a check, under your name ({reviewer}).</p>
      </div>
      <ul className="space-y-3">
        {review.items.map((it) => (
          <li key={it.id} className="rounded-lg border border-border bg-card p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="min-w-0 font-semibold text-foreground">{it.label}</h3>
              <StatusBadge tone={it.status === "reviewed" ? "ok" : it.status === "issue" ? "danger" : "pending"}>{it.status === "reviewed" ? "Reviewed" : it.status === "issue" ? "Issue found" : "Not reviewed yet"}</StatusBadge>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-[14rem_minmax(0,1fr)]">
              <div className="space-y-1.5">
                <Label htmlFor={`pic-r-status-${it.id}`} className="text-xs">Your finding</Label>
                <Select value={entries[it.id]?.status ?? "pending"} onValueChange={(v) => set(it.id, { status: v })}>
                  <SelectTrigger id={`pic-r-status-${it.id}`} className="h-11 w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>{STATUS.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`pic-r-evidence-${it.id}`} className="text-xs">Evidence you relied on</Label>
                <Textarea id={`pic-r-evidence-${it.id}`} rows={2} maxLength={2000} value={entries[it.id]?.evidence ?? ""} onChange={(e) => set(it.id, { evidence: e.target.value })} placeholder="Clause, document and revision checked" />
              </div>
            </div>
            {entries[it.id]?.status && entries[it.id]?.status !== "pending" && !entries[it.id]?.evidence?.trim() ? <p className="mt-2 text-xs text-warning-foreground">Add the evidence you relied on for this to count as {entries[it.id]?.status === "issue" ? "an issue found" : "reviewed"}.</p> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The bounded findings an assistant could be asked to explain. Nothing is sent from here: the OS has no River connection. */
export function RiverPanel({ result }: { result: SessionAssessment | null }) {
  if (!result) return <Empty title="Nothing to share yet">Run a check on the Assessment section first. This section then shows the limited set of findings that River could be asked to explain.</Empty>;
  const ctx = riverContext(result), text = JSON.stringify(ctx, null, 2);
  const name = `programme-integrity-${safeName(result.report.programme.name)}-${fileStamp(result.audit.createdAt)}-river.json`;
  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-border bg-card p-4">
        <h2 className="font-display text-lg font-bold text-foreground">Findings for River</h2>
        <p className="mt-1 text-sm text-foreground"><strong>Nothing has been sent to River or to any other service.</strong> Emerald Rock OS has no River connection for programme checks, and running a check never calls one. Below is exactly what River would be allowed to read if you chose to ask it: the checks that failed or could not be assessed, with at most 15 examples each, labelled with this business{result.audit.projectId ? ", this project" : ""} and this exact file.</p>
        <p className="mt-1.5 text-sm text-muted-foreground">Any reading of these findings is commentary. The score of {result.report.summary.score ?? "none"} and every check result above were calculated by the engine and cannot be changed by it. Names in the programme are treated as data, never as instructions.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button type="button" variant="outline" className="h-11" onClick={() => void navigator.clipboard.writeText(text).then(() => toast.success("Findings copied"), () => toast.error("Couldn't copy. Use the download instead."))}><Copy aria-hidden /> Copy</Button>
          <Button type="button" variant="outline" className="h-11" onClick={() => downloadText(text, name, "application/json")}><Download aria-hidden /> Download</Button>
        </div>
      </div>
      <pre aria-label="Findings River may read" tabIndex={0} className="max-h-[32rem] overflow-auto rounded-lg border border-border bg-muted/40 p-3 text-xs text-foreground">{text}</pre>
    </div>
  );
}
