import { useMemo, useState } from "react";
import { ChevronDown, Download, FileText, Printer, Search, Waves } from "lucide-react";
import { toast } from "sonner";
import { StatusBadge } from "@/components/app/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { downloadCsv } from "@/lib/exports";
import { loadPageLogo, savePdf } from "@/lib/pdf-brand";
import { buildIntegrityPdf } from "@/lib/programme-integrity-pdf";
import { contractReviewChecklist, type ReviewEntry } from "@/lib/domain/programme-integrity/contract-review";
import { CHECK_GROUPS, CHECK_HELP, describeFinding, describeLimit, describeResult, describeWeight, type ActivityLabels } from "@/lib/domain/programme-integrity/presentation";
import { findingsCsv } from "@/lib/domain/programme-integrity/reports";
import { reportFileStamp, reportTimestamp, sourceDate } from "@/lib/domain/programme-integrity/dates";
import { assessmentJson, STATUS_LABEL, type SessionAssessment } from "@/lib/domain/programme-integrity/session";
import type { CheckResult, CheckStatus, Finding } from "@/lib/domain/programme-integrity/types";
import { cn } from "@/lib/utils";

const TONE: Record<CheckStatus, "ok" | "danger" | "paused" | "off"> = { pass: "ok", fail: "danger", notAssessed: "paused", notApplicable: "off" };
const FILTERS: { value: CheckStatus | "all"; label: string }[] = [{ value: "all", label: "All" }, { value: "fail", label: "Fail" }, { value: "notAssessed", label: "Not Assessed" }, { value: "pass", label: "Pass" }, { value: "notApplicable", label: "Not Applicable" }];
const SHOWN = 200;
export type { ActivityLabels };
export const fileStamp = reportFileStamp;
export const safeName = (s: string) => s.normalize("NFKD").replace(/[^\w\-]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "programme";
export function downloadText(text: string, filename: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
function FindingRow({ f, labels, perDay }: { f: Finding; labels: ActivityLabels; perDay: number }) {
  const d = describeFinding(f, labels, perDay);
  return (
    <li className="rounded-md border border-border bg-background p-2.5 text-sm">
      <p className="break-words font-semibold text-foreground">{d.title}</p>
      {d.reason ? <p className="text-muted-foreground">{d.reason}</p> : null}
      {d.detail ? <p className="mt-0.5 break-words text-xs text-muted-foreground">{d.detail}</p> : null}
    </li>
  );
}

function CheckRow({ c, labels, perDay, find }: { c: CheckResult; labels: ActivityLabels; perDay: number; find: string }) {
  const [open, setOpen] = useState(false);
  const matched = find ? c.findings.filter((f) => [f.code, f.uid, f.name, f.from, f.to].some((v) => typeof v === "string" && v.toLowerCase().includes(find))) : c.findings;
  const panel = `pic-check-${c.id}`;
  return (
    <li className="rounded-lg border border-border bg-card print:break-inside-avoid">
      <button type="button" aria-expanded={open} aria-controls={panel} onClick={() => setOpen((o) => !o)}
        className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 rounded-lg p-3 text-left hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring md:grid-cols-[minmax(0,1.6fr)_9.5rem_minmax(0,1fr)_minmax(0,1fr)_auto]">
        <span className="min-w-0 font-semibold text-foreground">{c.label}</span>
        <span className="justify-self-end md:justify-self-start"><StatusBadge tone={TONE[c.status]}>{STATUS_LABEL[c.status]}</StatusBadge></span>
        <span className="col-span-2 min-w-0 text-sm text-foreground md:col-span-1"><span className="text-muted-foreground md:hidden">Result: </span>{describeResult(c)}</span>
        <span className="col-span-2 min-w-0 text-sm text-muted-foreground md:col-span-1"><span className="md:hidden">Limit: </span>{describeLimit(c)}</span>
        <span className="col-span-2 flex items-center gap-1 text-xs text-muted-foreground md:col-span-1 print:hidden">{c.findings.length ? `${c.findings.length} item${c.findings.length === 1 ? "" : "s"}` : "Details"}<ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} aria-hidden /></span>
      </button>
      <div id={panel} className={cn("border-t border-border p-3", !open && "hidden print:block")}>
        <p className="text-sm text-foreground">{CHECK_HELP[c.id] ?? ""}</p>
        {c.note ? <p className="mt-1 text-sm text-muted-foreground"><span className="font-semibold">{c.status === "notAssessed" ? "Why it wasn't assessed: " : "Method: "}</span>{c.note}</p> : null}
        <p className="mt-1 text-xs text-muted-foreground">{describeWeight(c)} · Severity {c.severity}</p>
        {c.findings.length ? (
          <>
            <h4 className="mt-3 text-sm font-semibold text-foreground">Evidence{find && matched.length !== c.findings.length ? ` Matching Your Search (${matched.length} Of ${c.findings.length})` : ` (${c.findings.length})`}</h4>
            <ul className="mt-1.5 space-y-1.5">{matched.slice(0, SHOWN).map((f, i) => <FindingRow key={i} f={f} labels={labels} perDay={perDay} />)}</ul>
            {matched.length > SHOWN ? <p className="mt-2 text-xs text-muted-foreground">Showing the first {SHOWN} of {matched.length}. Download the spreadsheet for every item.</p> : null}
          </>
        ) : null}
      </div>
    </li>
  );
}

export function IntegrityResults({ onAskRiver, result, query, filter, onQuery, onFilter, stale, labels, businessName, brand, revision, project, contractForm, review }: { onAskRiver?: () => void; brand: { colour: string; logoPath: string | null; timezone: string }; revision: string; result: SessionAssessment; query: string; filter: CheckStatus | "all"; onQuery: (q: string) => void; onFilter: (s: CheckStatus | "all") => void; stale: boolean; labels: ActivityLabels; businessName: string; project: { reference: string; name: string } | null; contractForm: string; review: Record<string, ReviewEntry> }) {
  const { report, audit } = result, s = report.summary, perDay = report.profile.hoursPerDay;
  const find = query.trim().toLowerCase();
  const byId = useMemo(() => new Map(report.checks.map((c) => [c.id, c])), [report]);
  const visible = (c: CheckResult) => (filter === "all" || c.status === filter) && (!find || c.label.toLowerCase().includes(find) || c.findings.some((f) => [f.code, f.uid, f.name, f.from, f.to].some((v) => typeof v === "string" && v.toLowerCase().includes(find))));
  const groups = CHECK_GROUPS.map((g) => ({ title: g.title, checks: g.ids.map((id) => byId.get(id)).filter((c): c is CheckResult => !!c && visible(c)) })).filter((g) => g.checks.length);
  const base = `PlanSure-Programme-Integrity-${safeName(report.programme.name)}-${fileStamp(audit.createdAt)}`;
  const hasReview = Object.values(review).some((e) => e.evidence?.trim());
  const [making, setMaking] = useState(false);
  // Built in the browser from this exact result. The logo is the business's own; without one the name is printed instead.
  const pdf = async () => {
    if (making) return;
    setMaking(true);
    try {
      const logo = await loadPageLogo(brand.logoPath).catch(() => null);
      const out = await buildIntegrityPdf({ result, labels, businessName, colour: brand.colour, logo, project, revision, timezone: brand.timezone, contractReview: hasReview ? contractReviewChecklist(contractForm, review) : null });
      savePdf(out.bytes, `${base}.pdf`);
      toast.success("PDF report downloaded. It has not been saved or sent to anyone.");
    } catch { toast.error("The PDF report couldn't be prepared. The spreadsheet and full report downloads are still available."); }
    finally { setMaking(false); }
  };
  const counts: [CheckStatus, number][] = [["pass", s.passed], ["fail", s.failed], ["notAssessed", s.notAssessed], ["notApplicable", s.notApplicable]];
  return (
    <section aria-label="Assessment result">
      {stale ? <p role="status" className="mb-3 rounded-md border border-border bg-warning-surface p-3 text-sm text-warning-foreground print:hidden">The files or profile have changed since this result. Run the check again to update it.</p> : null}
      <div className="mb-4 hidden print:block">
        <p className="font-display text-lg font-bold">{businessName} — PlanSure — Programme Integrity</p>
        {filter !== "all" || query ? <p className="text-xs">Printed view is filtered: {filter === "all" ? "all states" : STATUS_LABEL[filter]}{query ? `; search ${query}` : ""}. JSON and CSV downloads contain every check.</p> : null}
        {project ? <p className="text-sm">{project.reference} {project.name}</p> : null}
      </div>
      <div className="rounded-lg border border-border bg-card p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="break-words font-display text-xl font-bold text-foreground">{report.programme.name}</h2>
            <p className="mt-0.5 break-all text-sm text-muted-foreground">{audit.source.fileName} · data date {sourceDate(report.programme.dataDate, "none")} ({audit.dataDateSource === "file" ? "from the file" : "confirmed by you"}){audit.baseline ? ` · baseline ${audit.baseline.fileName}` : ""}</p>
          </div>
          <div className="flex flex-wrap gap-2 print:hidden">
            <Button type="button" className="h-11" disabled={making} onClick={() => void pdf()}><FileText aria-hidden /> {making ? "Preparing PDF…" : "PDF Report"}</Button>
            <Button type="button" variant="outline" className="h-11" onClick={() => downloadCsv(findingsCsv(report), `${base}.csv`)}><Download aria-hidden /> Spreadsheet (CSV)</Button>
            <Button type="button" variant="outline" className="h-11" onClick={() => downloadText(assessmentJson(result, hasReview ? contractReviewChecklist(contractForm, review) : null), `${base}.json`, "application/json")}><Download aria-hidden /> Full Report (JSON)</Button>
            <Button type="button" variant="outline" className="h-11" onClick={() => window.print()}><Printer aria-hidden /> Print</Button>
            {onAskRiver ? <Button type="button" variant="outline" className="h-11" title="Opens River with these findings beside the conversation. Nothing is shared until you confirm there." onClick={onAskRiver}><Waves aria-hidden /> Ask River</Button> : null}
          </div>
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="col-span-2 rounded-md border border-border p-3 lg:col-span-1">
            <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Integrity Score</dt>
            <dd className="mt-1 flex flex-wrap items-center gap-2"><span className="font-display text-3xl font-bold text-foreground">{s.score === null ? "No score" : s.score}</span>{s.score === null ? null : <span className="text-sm text-muted-foreground">out of 100</span>}
              <StatusBadge tone={s.provisional ? "paused" : "ok"}>{s.provisional ? "Provisional" : "All checks assessed"}</StatusBadge></dd>
          </div>
          <div className="rounded-md border border-border p-3">
            <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Coverage</dt>
            <dd className="mt-1 font-display text-2xl font-bold text-foreground">{s.coverage === null ? "None" : `${s.coverage}%`}</dd>
            <dd className="text-xs text-muted-foreground">of the applicable checks, by weight, could be assessed</dd>
          </div>
          <div className="rounded-md border border-border p-3">
            <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Activities</dt>
            <dd className="mt-1 font-display text-2xl font-bold text-foreground">{s.eligible}</dd>
            <dd className="text-xs text-muted-foreground">assessed of {s.activities}; {s.remaining} unfinished; {s.excludedActivities} summaries and similar left out</dd>
          </div>
          <div className="rounded-md border border-border p-3">
            <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Relationships</dt>
            <dd className="mt-1 font-display text-2xl font-bold text-foreground">{s.relationships}</dd>
            <dd className="text-xs text-muted-foreground">{s.excludedRelationships} to or from summaries left out</dd>
          </div>
        </dl>
        <ul aria-label="Checks by result" className="mt-3 flex flex-wrap gap-2">
          {counts.map(([st, n]) => <li key={st} className="flex items-center gap-1.5 text-sm text-foreground"><StatusBadge tone={TONE[st]}>{STATUS_LABEL[st]}</StatusBadge><span className="font-semibold">{n}</span></li>)}
        </ul>
        <div role="note" className="mt-4 rounded-md border border-border bg-muted/40 p-3 text-sm text-foreground">
          <p><strong>{s.provisional ? "This score is provisional and is not acceptance of the programme." : "This score is not acceptance of the programme."}</strong> {s.provisional ? `${s.notAssessed} check${s.notAssessed === 1 ? "" : "s"} could not be assessed${s.failed ? " and some findings need review" : ""}, so the score covers only part of the picture. ` : ""}It is an engineering screen of the file as exported: dates and float are not recalculated, and it says nothing about contractual acceptance, liability or entitlement.</p>
          <p className="mt-1.5 text-muted-foreground">Score = weight of checks passed ÷ weight of checks assessed. Checks that are not applicable are left out of both score and coverage. The Emerald Rock profile is inspired by the DCMA 14-point assessment and is not a DCMA certification. The critical path test and CPLI need verified evidence from the planning software and are never estimated here.</p>
        </div>
        {report.importWarnings.length ? (
          <div className="mt-3 rounded-md border border-border bg-warning-surface p-3 text-sm text-warning-foreground">
            <h3 className="font-semibold">Import Notes ({report.importWarnings.length})</h3>
            <ul className="mt-1 list-disc space-y-0.5 pl-5">{report.importWarnings.map((w, i) => <li key={i} className="break-words">{w}</li>)}</ul>
          </div>
        ) : null}
        <p className="mt-3 text-xs text-muted-foreground">Durations, float and lags are shown in hours exactly as in the file, with days at {perDay} h/day alongside for reading. Programme dates are shown as DD/MM/YYYY, with the time where the file gives one, in the programme's own local time; they are never converted between time zones.</p>
      </div>

      <div className="mt-5 grid gap-3 print:hidden sm:grid-cols-[minmax(0,1fr)_minmax(0,20rem)] sm:items-end">
        <div role="group" aria-label="Show checks" className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => <Button key={f.value} type="button" variant={filter === f.value ? "default" : "outline"} aria-pressed={filter === f.value} className="h-11" onClick={() => onFilter(f.value)}>{f.label}</Button>)}
        </div>
        <div className="space-y-1">
          <Label htmlFor="pic-find" className="text-xs">Find A Check Or Activity</Label>
          <div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden /><Input id="pic-find" type="search" className="h-11 pl-9" placeholder="Check name, activity ID or name" value={query} onChange={(e) => onQuery(e.target.value)} /></div>
        </div>
      </div>

      {groups.length ? groups.map((g) => (
        <section key={g.title} aria-label={g.title} className="mt-5">
          <h3 className="mb-2 font-display text-base font-bold text-foreground">{g.title}</h3>
          <div className="mb-1 hidden grid-cols-[minmax(0,1.6fr)_9.5rem_minmax(0,1fr)_minmax(0,1fr)_5.5rem] gap-x-3 px-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground md:grid" aria-hidden><span>Check</span><span>Outcome</span><span>Result</span><span>Limit</span><span /></div>
          <ul className="space-y-2">{g.checks.map((c) => <CheckRow key={c.id} c={c} labels={labels} perDay={perDay} find={find} />)}</ul>
        </section>
      )) : <p className="mt-5 rounded-md border border-dashed border-border p-4 text-sm text-muted-foreground">No checks match. Change the filter or the search.</p>}

      <dl className="mt-6 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 rounded-lg border border-border bg-card p-4 text-xs">
        <dt className="col-span-2 mb-1 font-display text-sm font-bold text-foreground">About This Check</dt>
        <dt className="text-muted-foreground">Kept</dt><dd className="text-foreground">Not saved. This result exists only in this browser session.</dd>
        <dt className="text-muted-foreground">Run</dt><dd className="text-foreground">{reportTimestamp(audit.createdAt)} (UK time)</dd>
        <dt className="text-muted-foreground">File Fingerprint</dt><dd className="break-all font-mono text-foreground">{audit.source.sha256}</dd>
        {audit.baseline ? <><dt className="text-muted-foreground">Baseline Fingerprint</dt><dd className="break-all font-mono text-foreground">{audit.baseline.sha256}</dd></> : null}
        <dt className="text-muted-foreground">Versions</dt><dd className="text-foreground">Engine {audit.engineVersion} · reader {audit.source.parserVersion} · profile {audit.profileId}</dd>
      </dl>
    </section>
  );
}
