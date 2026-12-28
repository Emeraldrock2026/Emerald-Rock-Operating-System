import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ArrowRight, FileText, Plus, RotateCcw, Search, Trash2, Upload, UserPlus } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { friendlyError } from "@/lib/db-errors";
import { formatDateGB } from "@/lib/domain/dates";
import {
  ACTIVE_STAGES, STAGES, STAGE_LABEL, VACANCY_LABEL, VACANCY_STATUSES, canHandOver, checkApplication, checkCv, checkVacancy, dueState, eventLine, filterApplications, filterVacancies,
  forwardStage, isOpenStage, recruitmentCounts, retentionDue, salaryLabel, stageMoves, vacancyCounts, type Application, type Recruitment, type Stage, type Vacancy,
} from "@/lib/domain/recruitment";
import {
  archiveApplication, archiveVacancy, attachCv, handOver, moveApplication, openCv, recruitmentKey, recruitmentQuery, removeCv, saveApplication, saveVacancy,
  type ApplicationInput, type VacancyInput,
} from "@/lib/people-p103-data";
import { cn } from "@/lib/utils";

export const RECRUIT_TABS = ["vacancies", "applications", "due", "archive"] as const;
export type RecruitTab = (typeof RECRUIT_TABS)[number];
export interface RecruitSearch { tab?: string | undefined; vacancy?: string | undefined; stage?: string | undefined; q?: string | undefined }
const CARD = "rounded-lg border border-border bg-card p-4 shadow-card";
const CHIP = "inline-flex items-center rounded px-1.5 py-0.5 text-xs font-semibold";
const NONE = "none";
const stageTone = (s: Stage) => (s === "hired" || s === "accepted" ? "bg-success-surface text-primary" : s === "unsuccessful" || s === "withdrawn" ? "bg-muted text-muted-foreground" : "bg-accent text-accent-foreground");

function Choice({ id, label, value, onChange, options, className }: { id: string; label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; className?: string | undefined }) {
  return (
    <div className={cn("min-w-0 space-y-1.5", className)}>
      <Label htmlFor={id}>{label}</Label>
      <Select value={value || NONE} onValueChange={(v) => onChange(v === NONE ? "" : v)}>
        <SelectTrigger id={id} className="w-full"><SelectValue /></SelectTrigger>
        <SelectContent>{options.map((o) => <SelectItem key={o.value || NONE} value={o.value || NONE}>{o.label}</SelectItem>)}</SelectContent>
      </Select>
    </div>
  );
}
function Text({ id, label, value, onChange, type = "text", hint, className, required }: { id: string; label: string; value: string; onChange: (v: string) => void; type?: string; hint?: string | undefined; className?: string | undefined; required?: boolean | undefined }) {
  return (
    <div className={cn("min-w-0 space-y-1.5", className)}>
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} type={type} value={value} required={required} onChange={(e) => onChange(e.target.value)} />
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}
function Area({ id, label, value, onChange, hint, rows = 3 }: { id: string; label: string; value: string; onChange: (v: string) => void; hint?: string | undefined; rows?: number | undefined }) {
  return (
    <div className="min-w-0 space-y-1.5 sm:col-span-2">
      <Label htmlFor={id}>{label}</Label>
      <Textarea id={id} rows={rows} value={value} onChange={(e) => onChange(e.target.value)} />
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

/** Every change goes to the database, which decides; then the whole recruitment picture is read again. */
function useRecruitWrite(tenantId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (a: { run: () => Promise<unknown>; done: string; after?: (() => void) | undefined }) => { await a.run(); return a; },
    onSuccess: (a) => { toast.success(a.done); a.after?.(); },
    onError: (e) => toast.error(friendlyError(e)),
    onSettled: () => void qc.invalidateQueries({ queryKey: recruitmentKey(tenantId) }),
  });
}

/** Vacancies and applicants in one place, for Owner/Admins only. Internal tracking: nothing is published, scored or sent. */
export function RecruitmentBoard({ tenantId, today, search, onSearch }: { tenantId: string; today: string; search: RecruitSearch; onSearch: (patch: RecruitSearch) => void }) {
  const q = useQuery(recruitmentQuery(tenantId));
  const write = useRecruitWrite(tenantId);
  const [vacancyForm, setVacancyForm] = useState<Vacancy | "new" | null>(null);
  const [appForm, setAppForm] = useState<string | "new" | null>(null);
  const tab: RecruitTab = (RECRUIT_TABS as readonly string[]).includes(search.tab ?? "") ? (search.tab as RecruitTab) : "vacancies";

  if (q.error) return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 text-sm text-destructive">
      <span>Recruitment didn't load. Nothing has been changed.</span>
      <Button type="button" variant="outline" size="sm" onClick={() => void q.refetch()}><RotateCcw className="size-4" aria-hidden /> Try Again</Button>
    </div>
  );
  if (!q.data) return <p className="text-sm text-muted-foreground">Loading recruitment…</p>;
  const d = q.data;
  const n = recruitmentCounts(d, today);
  const text = search.q ?? "";
  const candidate = (id: string) => d.candidates.find((c) => c.id === id);
  const vacancy = (id: string) => d.vacancies.find((v) => v.id === id);
  const person = (id: string | null) => d.people.find((p) => p.id === id)?.full_name ?? "Not assigned";
  const tabs: { key: RecruitTab; label: string; count: number }[] = [
    { key: "vacancies", label: "Vacancies", count: n.vacancies }, { key: "applications", label: "Applications", count: n.applications },
    { key: "due", label: "Due", count: n.due }, { key: "archive", label: "Archive", count: n.archive },
  ];
  const open = appForm && appForm !== "new" ? d.applications.find((a) => a.id === appForm) ?? null : null;

  const row = (a: Application) => {
    const c = candidate(a.candidate_id), v = vacancy(a.vacancy_id), due = dueState(a, today);
    return (
      <li key={a.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2"><span className="truncate font-display text-base font-semibold text-foreground">{c?.full_name ?? "Candidate"}</span><span className={cn(CHIP, stageTone(a.stage))}>{STAGE_LABEL[a.stage]}</span>
            {due === "overdue" ? <span className={cn(CHIP, "bg-destructive/10 text-destructive")}>Overdue</span> : due === "today" ? <span className={cn(CHIP, "bg-warning-surface text-warning-foreground")}>Due Today</span> : null}
            {retentionDue(a, today) ? <span className={cn(CHIP, "bg-warning-surface text-warning-foreground")}>Retention Review Due</span> : null}</p>
          <p className="truncate text-sm text-muted-foreground">{v ? `${v.reference} · ${v.title}` : "Vacancy"} · applied {formatDateGB(a.applied_on)}{a.source ? ` · ${a.source}` : ""}</p>
          {isOpenStage(a.stage) && a.next_action ? <p className="truncate text-sm">{a.next_action}{a.next_action_due ? ` · by ${formatDateGB(a.next_action_due)}` : ""} · {person(a.owner_employee_id)}</p> : null}
        </div>
        <Button type="button" variant="outline" size="sm" aria-label={`Open ${c?.full_name ?? "application"}`} onClick={() => setAppForm(a.id)}>Open</Button>
      </li>
    );
  };
  const none = (children: ReactNode) => <p className="rounded-md border border-dashed border-border p-4 text-sm text-muted-foreground">{children}</p>;

  return (
    <div className="space-y-4">
      <div role="tablist" aria-label="Recruitment" className="flex flex-wrap gap-1 border-b border-border">
        {tabs.map((t) => (
          <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => onSearch({ tab: t.key === "vacancies" ? undefined : t.key, vacancy: undefined, stage: undefined, q: undefined })}
            className={cn("-mb-px rounded-t-md border-b-2 px-3 py-2 font-display text-sm font-semibold outline-hidden focus-visible:ring-2 focus-visible:ring-ring", tab === t.key ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground")}>
            {t.label} <span className="ml-1 rounded-full bg-muted px-1.5 py-0.5 text-xs font-semibold text-foreground">{t.count}</span>
          </button>
        ))}
      </div>

      {tab === "vacancies" || tab === "applications" ? (
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="relative min-w-0 space-y-1.5 sm:col-span-1">
              <Label htmlFor="rec-q">Search</Label>
              <Search className="pointer-events-none absolute bottom-2.5 left-2.5 size-4 text-muted-foreground" aria-hidden />
              <Input id="rec-q" className="pl-8" value={text} placeholder={tab === "vacancies" ? "Role or reference" : "Candidate, role or source"} onChange={(e) => onSearch({ ...search, q: e.target.value || undefined })} />
            </div>
            {tab === "applications" ? <>
              <Choice id="rec-vac" label="Vacancy" value={search.vacancy ?? ""} onChange={(v) => onSearch({ ...search, vacancy: v || undefined })} options={[{ value: "", label: "All Vacancies" }, ...d.vacancies.filter((v) => !v.archived_at).map((v) => ({ value: v.id, label: `${v.reference} · ${v.title}` }))]} />
              <Choice id="rec-stage" label="Stage" value={search.stage ?? ""} onChange={(v) => onSearch({ ...search, stage: v || undefined })} options={[{ value: "", label: "All Stages" }, { value: "active", label: "In Progress" }, ...STAGES.map((s) => ({ value: s, label: STAGE_LABEL[s] }))]} />
            </> : null}
          </div>
          {tab === "vacancies" ? <Button type="button" onClick={() => setVacancyForm("new")}><Plus className="size-4" aria-hidden /> New Vacancy</Button>
            : <Button type="button" disabled={!d.vacancies.some((v) => !v.archived_at && !["closed", "filled"].includes(v.status))} onClick={() => setAppForm("new")}><UserPlus className="size-4" aria-hidden /> Record Application</Button>}
        </div>
      ) : null}

      {tab === "vacancies" ? (() => {
        const rows = filterVacancies(d, text, false);
        return rows.length === 0 ? none(d.vacancies.length ? "No vacancy matches that search." : "No vacancies yet. Add the first role you are recruiting for.") : (
          <ul className="grid gap-3 lg:grid-cols-2" aria-label="Vacancies">
            {rows.map((v) => { const c = vacancyCounts(d, v.id); return (
              <li key={v.id} className={CARD}>
                <p className="flex flex-wrap items-center gap-2"><span className="font-mono text-xs font-semibold text-muted-foreground">{v.reference}</span><span className={cn(CHIP, v.status === "open" ? "bg-success-surface text-primary" : "bg-muted text-muted-foreground")}>{VACANCY_LABEL[v.status]}</span></p>
                <h3 className="mt-1 font-display text-lg font-bold text-foreground">{v.title}</h3>
                <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                  <div><dt className="text-xs text-muted-foreground">Owner</dt><dd>{person(v.owner_employee_id)}</dd></div>
                  <div><dt className="text-xs text-muted-foreground">Salary Range</dt><dd>{salaryLabel(v.salary_min, v.salary_max)}</dd></div>
                  <div><dt className="text-xs text-muted-foreground">Opens</dt><dd>{v.opens_on ? formatDateGB(v.opens_on) : "Not set"}</dd></div>
                  <div><dt className="text-xs text-muted-foreground">Closes</dt><dd>{v.closes_on ? formatDateGB(v.closes_on) : "Not set"}</dd></div>
                </dl>
                <p className="mt-2 text-sm text-muted-foreground">{c.active} in progress · {c.total} {c.total === 1 ? "application" : "applications"}{c.hired ? ` · ${c.hired} hired` : ""}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={() => onSearch({ tab: "applications", vacancy: v.id })}>View Applications <ArrowRight className="size-4" aria-hidden /></Button>
                  <Button type="button" variant="ghost" size="sm" aria-label={`Edit ${v.reference}`} onClick={() => setVacancyForm(v)}>Edit</Button>
                  {["closed", "filled"].includes(v.status) ? <Button type="button" variant="ghost" size="sm" disabled={write.isPending} aria-label={`Archive ${v.reference}`}
                    onClick={() => write.mutate({ run: () => archiveVacancy(tenantId, v.id, v.version, true), done: "Vacancy archived." })}><Archive className="size-4" aria-hidden /> Archive</Button> : null}
                </div>
              </li>); })}
          </ul>);
      })() : null}

      {tab === "applications" ? (() => {
        const rows = filterApplications(d, { vacancy: search.vacancy, stage: search.stage, q: text, archived: false });
        return rows.length === 0 ? none(d.applications.length ? "No application matches those filters." : "No applications recorded yet.") : <ul className="divide-y divide-border" aria-label="Applications">{rows.map(row)}</ul>;
      })() : null}

      {tab === "due" ? (() => {
        const due = d.applications.filter((a) => ["overdue", "today"].includes(dueState(a, today))).sort((a, b) => (a.next_action_due ?? "").localeCompare(b.next_action_due ?? "") || a.id.localeCompare(b.id));
        const review = d.applications.filter((a) => retentionDue(a, today));
        return due.length + review.length === 0 ? none("Nothing is due or overdue.") : (
          <div className="space-y-4">
            {due.length ? <section aria-label="Next actions due"><h3 className="font-display text-base font-bold">Next Actions Due</h3><ul className="divide-y divide-border">{due.map(row)}</ul></section> : null}
            {review.length ? <section aria-label="Retention reviews due"><h3 className="font-display text-base font-bold">Retention Reviews Due</h3><p className="text-xs text-muted-foreground">Decide whether each record is still needed. Nothing is deleted automatically.</p><ul className="divide-y divide-border">{review.map(row)}</ul></section> : null}
          </div>);
      })() : null}

      {tab === "archive" ? (() => {
        const vs = d.vacancies.filter((v) => v.archived_at), as = d.applications.filter((a) => a.archived_at);
        return vs.length + as.length === 0 ? none("Nothing has been archived.") : (
          <div className="space-y-4">
            {vs.length ? <ul className="divide-y divide-border" aria-label="Archived vacancies">{vs.map((v) => (
              <li key={v.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3"><span className="min-w-0 truncate"><span className="font-mono text-xs text-muted-foreground">{v.reference}</span> {v.title} · {VACANCY_LABEL[v.status]}</span>
                <Button type="button" variant="outline" size="sm" disabled={write.isPending} aria-label={`Restore ${v.reference}`} onClick={() => write.mutate({ run: () => archiveVacancy(tenantId, v.id, v.version, false), done: "Vacancy restored." })}>Restore</Button></li>))}</ul> : null}
            {as.length ? <ul className="divide-y divide-border" aria-label="Archived applications">{as.map(row)}</ul> : null}
          </div>);
      })() : null}

      {vacancyForm ? <VacancyDialog tenantId={tenantId} d={d} vacancy={vacancyForm === "new" ? null : vacancyForm} onClose={() => setVacancyForm(null)} /> : null}
      {appForm === "new" ? <ApplicationDialog tenantId={tenantId} today={today} d={d} app={null} preset={search.vacancy} onClose={() => setAppForm(null)} /> : null}
      {open ? <ApplicationDialog key={open.id} tenantId={tenantId} today={today} d={d} app={open} onClose={() => setAppForm(null)} /> : null}
    </div>
  );
}

function VacancyDialog({ tenantId, d, vacancy, onClose }: { tenantId: string; d: Recruitment; vacancy: Vacancy | null; onClose: () => void }) {
  const write = useRecruitWrite(tenantId);
  const [f, setF] = useState<VacancyInput>({ title: vacancy?.title ?? "", reference: vacancy?.reference ?? "", owner_employee_id: vacancy?.owner_employee_id ?? "", opens_on: vacancy?.opens_on ?? "", closes_on: vacancy?.closes_on ?? "",
    status: vacancy?.status ?? "open", salary_min: vacancy?.salary_min?.toString() ?? "", salary_max: vacancy?.salary_max?.toString() ?? "", notes: vacancy?.notes ?? "" });
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof VacancyInput) => (v: string) => { setF((x) => ({ ...x, [k]: v })); setError(null); };
  const submit = () => {
    const problem = checkVacancy(f);
    if (problem) return setError(problem);
    write.mutate({ run: () => saveVacancy(tenantId, vacancy?.id ?? null, vacancy?.version ?? null, f), done: vacancy ? "Vacancy saved." : "Vacancy added.", after: onClose });
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>{vacancy ? `Edit ${vacancy.reference}` : "New Vacancy"}</DialogTitle><DialogDescription>Internal tracking only. Nothing is advertised or sent from here.</DialogDescription></DialogHeader>
        <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <Text id="vac-title" label="Role" value={f.title} onChange={set("title")} required className="sm:col-span-2" />
          <Text id="vac-ref" label="Reference" value={f.reference} onChange={set("reference")} hint={vacancy ? undefined : "Leave blank for the next automatic reference."} />
          <Choice id="vac-status" label="Status" value={f.status} onChange={set("status")} options={VACANCY_STATUSES.map((s) => ({ value: s, label: VACANCY_LABEL[s] }))} />
          <Choice id="vac-owner" label="Owner" value={f.owner_employee_id} onChange={set("owner_employee_id")} options={[{ value: "", label: "Not Assigned" }, ...d.people.map((p) => ({ value: p.id, label: p.full_name }))]} className="sm:col-span-2" />
          <Text id="vac-opens" label="Opening Date" type="date" value={f.opens_on} onChange={set("opens_on")} />
          <Text id="vac-closes" label="Closing Date" type="date" value={f.closes_on} onChange={set("closes_on")} />
          <Text id="vac-min" label="Salary From (£, Optional)" value={f.salary_min} onChange={set("salary_min")} />
          <Text id="vac-max" label="Salary To (£, Optional)" value={f.salary_max} onChange={set("salary_max")} />
          <Area id="vac-notes" label="Notes" value={f.notes} onChange={set("notes")} />
          {error ? <p role="alert" className="text-sm text-destructive sm:col-span-2">{error}</p> : null}
          <DialogFooter className="sm:col-span-2"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={write.isPending}>{write.isPending ? "Saving…" : vacancy ? "Save Vacancy" : "Add Vacancy"}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ApplicationDialog({ tenantId, today, d, app, preset, onClose }: { tenantId: string; today: string; d: Recruitment; app: Application | null; preset?: string | undefined; onClose: () => void }) {
  const write = useRecruitWrite(tenantId);
  const cand = app ? d.candidates.find((c) => c.id === app.candidate_id) : undefined;
  const openVacancies = d.vacancies.filter((v) => !v.archived_at && !["closed", "filled"].includes(v.status));
  const [vacancyId, setVacancyId] = useState(app?.vacancy_id ?? (openVacancies.some((v) => v.id === preset) ? preset! : openVacancies[0]?.id ?? ""));
  const [candidateId, setCandidateId] = useState("");
  const [f, setF] = useState<ApplicationInput>({ full_name: cand?.full_name ?? "", email: cand?.email ?? "", phone: cand?.phone ?? "", source: app?.source ?? "", applied_on: app?.applied_on ?? today, notes: app?.notes ?? "",
    interview_on: app?.interview_on ?? "", interview_feedback: app?.interview_feedback ?? "", next_action: app?.next_action ?? "", next_action_due: app?.next_action_due ?? "", owner_employee_id: app?.owner_employee_id ?? "", retention_review_on: app?.retention_review_on ?? "" });
  const [error, setError] = useState<string | null>(null);
  const [move, setMove] = useState<{ to: Stage; reason: string } | null>(null);
  const [handing, setHanding] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const set = (k: keyof ApplicationInput) => (v: string) => { setF((x) => ({ ...x, [k]: v })); setError(null); };
  const vacancy = d.vacancies.find((v) => v.id === (app?.vacancy_id ?? vacancyId));
  const locked = !!app?.archived_at;
  const pick = (id: string) => { setCandidateId(id); const c = d.candidates.find((x) => x.id === id); if (c) setF((x) => ({ ...x, full_name: c.full_name, email: c.email ?? "", phone: c.phone })); };
  const submit = () => {
    const problem = !app && !vacancyId ? "Choose the vacancy." : checkApplication(f, today);
    if (problem) return setError(problem);
    write.mutate({ run: () => saveApplication(tenantId, app ? { id: app.id, version: app.version } : { vacancy: vacancyId, candidate: candidateId || null }, f), done: app ? "Application saved." : "Application recorded.", after: app ? undefined : onClose });
  };
  const doMove = (to: Stage, reason: string) => app && write.mutate({ run: () => moveApplication(tenantId, app.id, app.version, to, reason), done: `Moved to ${STAGE_LABEL[to]}.`, after: () => setMove(null) });
  const upload = (file: File | undefined) => {
    if (!app || !file) return;
    const ok = checkCv(file.name, file.size);
    if ("error" in ok) return void toast.error(ok.error);
    write.mutate({ run: () => attachCv(tenantId, app, file, ok.ext), done: "CV stored privately." });
  };
  const view = async () => {
    if (!app?.cv_path) return;
    try { const url = URL.createObjectURL(await openCv(app.cv_path)); const a = document.createElement("a"); a.href = url; a.download = app.cv_name ?? "cv"; a.click(); setTimeout(() => URL.revokeObjectURL(url), 30_000); }
    catch (e) { toast.error(friendlyError(e)); }
  };
  const next = app ? forwardStage(app.stage) : null;
  const moves = app ? stageMoves(app.stage) : [];
  const history = app ? d.events.filter((e) => e.application_id === app.id) : [];

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{app ? cand?.full_name ?? "Application" : "Record Application"}</DialogTitle>
          <DialogDescription>{app && vacancy ? `${vacancy.reference} · ${vacancy.title}` : "A real application received for a vacancy. Private to Owner/Admins."}</DialogDescription>
        </DialogHeader>

        {app ? (
          <section aria-label="Stage" className="space-y-3 rounded-md border border-border p-3">
            <p className="flex flex-wrap items-center gap-2 text-sm"><span className="font-medium">Stage</span><span className={cn(CHIP, stageTone(app.stage))}>{STAGE_LABEL[app.stage]}</span>
              {app.outcome_reason ? <span className="text-muted-foreground">Reason: {app.outcome_reason}</span> : null}{locked ? <span className="text-muted-foreground">Archived</span> : null}</p>
            <ol className="flex flex-wrap gap-1 text-xs" aria-label="Stages">{[...ACTIVE_STAGES, "hired" as const].map((s) => <li key={s} className={cn("rounded px-1.5 py-0.5", s === app.stage ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")}>{STAGE_LABEL[s]}</li>)}</ol>
            {!locked && app.stage !== "hired" ? (
              <div className="flex flex-wrap items-end gap-2">
                {next ? <Button type="button" size="sm" disabled={write.isPending} onClick={() => doMove(next, "")}>Move To {STAGE_LABEL[next]}</Button> : null}
                {canHandOver(app) ? <Button type="button" size="sm" onClick={() => setHanding(true)}><UserPlus className="size-4" aria-hidden /> Hand Over To Onboarding</Button> : null}
                <Choice id="app-move" label="Other Move" value={move?.to ?? ""} onChange={(v) => setMove(v ? { to: v as Stage, reason: "" } : null)} options={[{ value: "", label: "Choose…" }, ...moves.filter((m) => m.to !== next).map((m) => ({ value: m.to, label: STAGE_LABEL[m.to] }))]} className="w-44" />
              </div>
            ) : null}
            {move ? (
              <form className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end" onSubmit={(e) => { e.preventDefault(); doMove(move.to, move.reason); }}>
                <Text id="app-reason" label={moves.find((m) => m.to === move.to)?.needsReason ? "Reason (Required)" : "Note (Optional)"} value={move.reason} onChange={(v) => setMove({ ...move, reason: v })} />
                <Button type="submit" size="sm" disabled={write.isPending || (!!moves.find((m) => m.to === move.to)?.needsReason && move.reason.trim().length < 3)}>Confirm Move To {STAGE_LABEL[move.to]}</Button>
              </form>
            ) : null}
            {app.stage === "hired" && app.hired_employee_id ? <p className="text-sm">Handed over to onboarding{app.handed_over_at ? ` on ${formatDateGB(app.handed_over_at.slice(0, 10))}` : ""}. <Link to="/t/$tenantId/people/onboarding" params={{ tenantId }} search={{ person: app.hired_employee_id }} className="font-medium text-primary underline-offset-4 hover:underline">Open Their Onboarding</Link></p> : null}
          </section>
        ) : null}

        <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); submit(); }}>
          {!app ? <>
            <Choice id="app-vacancy" label="Vacancy" value={vacancyId} onChange={setVacancyId} options={openVacancies.map((v) => ({ value: v.id, label: `${v.reference} · ${v.title}` }))} />
            <Choice id="app-existing" label="Candidate" value={candidateId} onChange={pick} options={[{ value: "", label: "New Candidate" }, ...d.candidates.map((c) => ({ value: c.id, label: c.email ? `${c.full_name} (${c.email})` : c.full_name }))]} />
          </> : null}
          <fieldset disabled={locked || (!app && !!candidateId)} className="contents">
            <Text id="app-name" label="Candidate Name" value={f.full_name} onChange={set("full_name")} required />
            <Text id="app-email" label="Email" type="email" value={f.email} onChange={set("email")} />
            <Text id="app-phone" label="Phone" value={f.phone} onChange={set("phone")} />
          </fieldset>
          <fieldset disabled={locked} className="contents">
            <Text id="app-source" label="Source" value={f.source} onChange={set("source")} hint="For example referral, agency or LinkedIn." />
            <Text id="app-applied" label="Application Date" type="date" value={f.applied_on} onChange={set("applied_on")} required />
            <Choice id="app-owner" label="Responsible Owner" value={f.owner_employee_id} onChange={set("owner_employee_id")} options={[{ value: "", label: "Not Assigned" }, ...d.people.map((p) => ({ value: p.id, label: p.full_name }))]} />
            <Text id="app-next" label="Next Action" value={f.next_action} onChange={set("next_action")} />
            <Text id="app-due" label="Next Action Due" type="date" value={f.next_action_due} onChange={set("next_action_due")} />
            {app ? <>
              <Text id="app-interview" label="Interview Date" type="date" value={f.interview_on} onChange={set("interview_on")} />
              <Text id="app-retention" label="Retention Review Date" type="date" value={f.retention_review_on} onChange={set("retention_review_on")} hint="A prompt to review whether the record is still needed. Nothing is deleted automatically." />
              <Area id="app-feedback" label="Interview Feedback" value={f.interview_feedback} onChange={set("interview_feedback")} hint="Stays in recruitment. Never copied to the person's record." />
            </> : null}
            <Area id="app-notes" label="Notes" value={f.notes} onChange={set("notes")} hint="Stays in recruitment. Never copied to the person's record." />
          </fieldset>
          {error ? <p role="alert" className="text-sm text-destructive sm:col-span-2">{error}</p> : null}
          <DialogFooter className="sm:col-span-2">
            {app && !isOpenStage(app.stage) ? <Button type="button" variant="ghost" disabled={write.isPending} onClick={() => write.mutate({ run: () => archiveApplication(tenantId, app.id, app.version, !locked), done: locked ? "Application restored." : "Application archived.", after: onClose })}><Archive className="size-4" aria-hidden /> {locked ? "Restore From Archive" : "Archive"}</Button> : null}
            <Button type="button" variant="outline" onClick={onClose}>Close</Button>
            {!locked ? <Button type="submit" disabled={write.isPending}>{write.isPending ? "Saving…" : app ? "Save Application" : "Record Application"}</Button> : null}
          </DialogFooter>
        </form>

        {app ? (
          <section aria-label="CV" className="space-y-2 rounded-md border border-border p-3">
            <h3 className="text-sm font-semibold">CV</h3>
            {app.cv_path ? (
              <p className="flex flex-wrap items-center gap-2 text-sm"><FileText className="size-4 text-muted-foreground" aria-hidden /><span className="min-w-0 truncate">{app.cv_name}</span>
                <Button type="button" variant="outline" size="sm" onClick={() => void view()}>Download CV</Button>
                {!locked ? <Button type="button" variant="ghost" size="sm" disabled={write.isPending} onClick={() => window.confirm("Remove this CV permanently? This can't be undone.") && write.mutate({ run: () => removeCv(tenantId, app), done: "CV removed." })}><Trash2 className="size-4" aria-hidden /> Remove</Button> : null}</p>
            ) : <p className="text-sm text-muted-foreground">No CV stored.</p>}
            {!locked ? <>
              <input ref={fileRef} type="file" className="sr-only" aria-label="CV file" accept=".pdf,.doc,.docx,application/pdf" onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ""; }} />
              <Button type="button" variant="outline" size="sm" disabled={write.isPending} onClick={() => fileRef.current?.click()}><Upload className="size-4" aria-hidden /> {app.cv_path ? "Replace CV" : "Upload CV"}</Button>
              <p className="text-xs text-muted-foreground">PDF or Word, up to 10 MB. Stored privately; only Owner/Admins can open it.</p>
            </> : null}
          </section>
        ) : null}

        {app ? (
          <section aria-label="History" className="space-y-1">
            <h3 className="text-sm font-semibold">History</h3>
            <ol className="space-y-1 text-sm">{history.map((e) => <li key={e.id} className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-2"><span className="text-xs text-muted-foreground">{formatDateGB(e.at.slice(0, 10))}</span><span>{eventLine(e)} <span className="text-xs text-muted-foreground">· {e.by}</span></span></li>)}</ol>
          </section>
        ) : null}
        {app && handing && vacancy ? <HandoverDialog tenantId={tenantId} today={today} app={app} name={cand?.full_name ?? ""} email={cand?.email ?? null} role={vacancy.title} onClose={() => setHanding(false)} /> : null}
      </DialogContent>
    </Dialog>
  );
}

/** The one-time, confirmed handover: name, role and email only. No login or invitation; notes, feedback and the CV stay here. */
function HandoverDialog({ tenantId, today, app, name, email, role, onClose }: { tenantId: string; today: string; app: Application; name: string; email: string | null; role: string; onClose: () => void }) {
  const write = useRecruitWrite(tenantId);
  const qc = useQueryClient();
  const [start, setStart] = useState("");
  const [probation, setProbation] = useState(true);
  const [weeks, setWeeks] = useState("4, 8, 12");
  const [sure, setSure] = useState(false);
  const list = weeks.split(/[\s,]+/).filter(Boolean).map(Number);
  const weeksOk = !probation || (list.length >= 1 && list.length <= 6 && list.every((w) => Number.isInteger(w) && w >= 1 && w <= 104) && new Set(list).size === list.length);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle>Hand Over To Onboarding</DialogTitle><DialogDescription>This can be done once. It adds a person record and starts their onboarding plan.</DialogDescription></DialogHeader>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); write.mutate({ run: () => handOver(tenantId, app.id, app.version, start, probation, list), done: `${name} was handed over to onboarding.`,
          after: () => { void qc.invalidateQueries({ queryKey: ["tenant", tenantId, "employees"] }); void qc.invalidateQueries({ queryKey: ["tenant", tenantId, "starters"] }); onClose(); } }); }}>
          <dl className="grid grid-cols-[6rem_minmax(0,1fr)] gap-x-3 gap-y-1 rounded-md border border-border p-3 text-sm" aria-label="What goes across">
            <dt className="text-muted-foreground">Name</dt><dd className="truncate">{name}</dd><dt className="text-muted-foreground">Role</dt><dd className="truncate">{role}</dd><dt className="text-muted-foreground">Email</dt><dd className="truncate">{email ?? "None recorded"}</dd>
          </dl>
          <p className="text-sm text-muted-foreground">Only these three details go across. Notes, interview feedback and the CV stay in recruitment. No sign-in is created and no invitation is sent.</p>
          <Text id="ho-start" label="Start Date" type="date" value={start} onChange={setStart} required />
          <div className="flex items-center gap-2"><Checkbox id="ho-prob" checked={probation} onCheckedChange={(c) => setProbation(c === true)} /><Label htmlFor="ho-prob">Include Probation Reviews</Label></div>
          {probation ? <Text id="ho-weeks" label="Review Weeks" value={weeks} onChange={setWeeks} hint="Weeks after the start date, separated by commas." /> : null}
          <div className="flex items-start gap-2"><Checkbox id="ho-sure" checked={sure} onCheckedChange={(c) => setSure(c === true)} className="mt-0.5" /><Label htmlFor="ho-sure" className="leading-snug">I confirm the offer was accepted and this person should be added to People.</Label></div>
          <DialogFooter><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={!sure || !start || start < "2000-01-01" || !weeksOk || write.isPending}>{write.isPending ? "Handing Over…" : "Confirm Handover"}</Button></DialogFooter>
          {start && start < today ? <p className="text-xs text-muted-foreground">That start date is in the past.</p> : null}
        </form>
      </DialogContent>
    </Dialog>
  );
}
