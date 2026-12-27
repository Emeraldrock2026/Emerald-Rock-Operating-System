import { useEffect, useMemo, useRef, useState } from "react";
import { FileUp, Play, Plus, Trash2, X } from "lucide-react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { plansureReaderStatus, readNativeProgramme, type NativeReadResult } from "@/lib/plansure-reader.functions";
import { isNativeFormat, nativeFileProblem, nativeRefusal, NATIVE_FORMATS, READER_UNAVAILABLE, type NativeFormat, type ReaderState } from "@/lib/domain/programme-integrity/native";
import { useRiverGate } from "@/lib/river-access-data";
import { riverSession } from "@/lib/river-session";
import { integritySession } from "@/lib/integrity-session";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { DEFAULT_PROFILE, isScheduleDate } from "@/lib/domain/programme-integrity/integrity";
import { sourceDate } from "@/lib/domain/programme-integrity/dates";
import { buildProfile, emptyProfileForm, THRESHOLD_FIELDS, type ProfileForm } from "@/lib/domain/programme-integrity/presentation";
import { fileFormat, IntegrityInputError, MAX_NATIVE_BYTES, MAX_FILE_BYTES, riverContext, PERSISTENCE_AVAILABLE, SUPPORTED_FORMATS, UNAVAILABLE_FORMATS, type LoadedSource, type SessionAssessment } from "@/lib/domain/programme-integrity/session";
import { integrityJob } from "@/lib/programme-integrity-jobs";
import type { CheckStatus, ContractMilestone } from "@/lib/domain/programme-integrity/types";
import type { ReviewEntry } from "@/lib/domain/programme-integrity/contract-review";
import { ContractReviewPanel, RevisionComparisonPanel, RiverPanel } from "./integrity-extras";
import { IntegrityResults } from "./integrity-results";

type View = "assessment" | "comparison" | "contract" | "river";
interface Slot { loaded: LoadedSource | null; error: string | null; busy: boolean; bytes: Uint8Array | null; name: string; pending: NativeFormat | null; sending: boolean }
const EMPTY: Slot = { loaded: null, error: null, busy: false, bytes: null, name: "", pending: null, sending: false };
/** What the page knows about the PlanSure reader for Asta and Microsoft Project files, and how to ask it for one file. */
export interface NativeReader { state: ReaderState | "no_access" | "checking"; read: (format: NativeFormat, name: string, bytes: Uint8Array, signal: AbortSignal) => Promise<NativeReadResult> }
const size = (n: number) => (n < 1024 ? `${n} bytes` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
const message = (e: unknown) => (e instanceof IntegrityInputError ? e.message : "This file couldn't be read. Nothing was assessed.");

/** One file slot. The file is read in the browser only; a newer choice always wins over a slower earlier one. */
function useSlot(onChange: () => void, reader: NativeReader) {
  const [slot, setSlot] = useState<Slot>(EMPTY);
  const run = useRef(0);
  const active = useRef<(() => void) | null>(null);
  useEffect(() => () => { run.current++; active.current?.(); }, []);
  const load = async (name: string, bytes: Uint8Array, projectId?: string) => {
    active.current?.();
    const mine = ++run.current;
    setSlot({ ...EMPTY, busy: true, bytes, name }); onChange();
    try { const job = integrityJob<LoadedSource>({ type: "load", fileName: name, bytes, ...(projectId ? { projectId } : {}) }); active.current = job.cancel; const loaded = await job.result; if (mine === run.current) setSlot({ ...EMPTY, loaded, bytes, name }); }
    catch (e) { if (mine === run.current) setSlot({ ...EMPTY, error: message(e) }); }
  };
  const fail = (error: string) => { setSlot({ ...EMPTY, error }); onChange(); };
  /** Asta and Microsoft Project files are checked here first; nothing is sent until the person confirms it below. */
  const offer = (name: string, bytes: Uint8Array, format: NativeFormat) => {
    if (reader.state === "checking") return fail("Still checking whether Asta and Microsoft Project files can be read. Choose the file again in a moment. Nothing was sent or read.");
    if (reader.state === "no_access") return fail(nativeRefusal("no_access"));
    if (reader.state !== "ready") return fail(READER_UNAVAILABLE[reader.state]);
    const problem = nativeFileProblem(format, bytes);
    if (problem) return fail(problem);
    setSlot({ ...EMPTY, bytes, name, pending: format }); onChange();
  };
  const send = async () => {
    const { bytes, name, pending: format } = slot;
    if (!bytes || !format || slot.sending) return;
    active.current?.();
    const mine = ++run.current, stop = new AbortController();
    active.current = () => stop.abort();
    setSlot({ ...EMPTY, bytes, name, pending: format, sending: true });
    try {
      const r = await reader.read(format, name, bytes, stop.signal);
      if (mine !== run.current) return;
      if (!r.ok) return setSlot({ ...EMPTY, error: nativeRefusal(r.code) });
      const job = integrityJob<LoadedSource>({ type: "native", fileName: name, bytes, answer: r.answer }); active.current = job.cancel;
      const loaded = await job.result;
      if (mine === run.current) setSlot({ ...EMPTY, loaded, bytes, name });
    } catch (e) { if (mine === run.current) setSlot({ ...EMPTY, error: stop.signal.aborted ? nativeRefusal("cancelled") : e instanceof IntegrityInputError ? e.message : nativeRefusal("unreachable") }); }
  };
  return {
    slot,
    nativeReady: reader.state === "ready",
    pick: async (file: File | undefined) => {
      if (!file) { run.current++; active.current?.(); setSlot(EMPTY); onChange(); return; }
      // Size is checked before the file is read into memory.
      if (file.size > MAX_FILE_BYTES) { run.current++; active.current?.(); setSlot({ ...EMPTY, error: "This file is larger than 50 MB, which is the limit for a programme check." }); onChange(); return; }
      if (isNativeFormat(fileFormat(file.name)) && file.size > MAX_NATIVE_BYTES) { run.current++; active.current?.(); fail("This file is larger than 20 MB, which is the limit for Asta and Microsoft Project files. Nothing was sent or read."); return; }
      const mine = ++run.current; active.current?.();
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (mine !== run.current) return;
        const format = fileFormat(file.name);
        if (isNativeFormat(format)) offer(file.name, bytes, format); else await load(file.name, bytes);
      }
      catch { if (mine === run.current) { setSlot({ ...EMPTY, error: "This file could not be opened. Choose it again." }); onChange(); } }
    },
    choose: (projectId: string) => { if (slot.bytes) void load(slot.name, slot.bytes, projectId); },
    send: () => void send(),
    cancel: () => { run.current++; active.current?.(); setSlot({ ...EMPTY, error: nativeRefusal("cancelled") }); onChange(); },
  };
}

function FileSlot({ id, label, hint, s }: { id: string; label: string; hint: string; s: ReturnType<typeof useSlot> }) {
  const { slot } = s, l = slot.loaded;
  return (
    <div className="min-w-0 space-y-2">
      <Label htmlFor={id} className="font-semibold">{label}</Label>
      <p className="text-xs text-muted-foreground">{hint}</p>
      <Input id={id} type="file" accept={s.nativeReady ? ".xer,.json,.pp,.mpp" : ".xer,.json"} className="h-11 cursor-pointer" aria-describedby={`${id}-state`} onChange={(e) => void s.pick(e.target.files?.[0])} />
      <div id={`${id}-state`} aria-live="polite" className="space-y-2 text-sm">
        {slot.busy ? <p className="text-muted-foreground">Reading the file…</p> : null}
        {slot.pending ? (
          <div className="space-y-3 rounded-md border border-border bg-muted/40 p-3" role="group" aria-label={`Send ${slot.name} To The PlanSure Reader`}>
            <p className="font-semibold text-foreground">{slot.sending ? "Reading the file…" : "This file has to leave your browser to be read"}</p>
            <p className="text-xs text-muted-foreground">{NATIVE_FORMATS.find((f) => f.ext === slot.pending)?.label} files can't be read in the browser. {slot.name} ({size(slot.bytes?.length ?? 0)}) will be sent over an encrypted connection to Emerald Rock's own PlanSure reader, read once and deleted straight away. Its name is not sent, nothing is saved, no AI is used and it goes to no one else. Your access to this business{slot.sending ? " was" : " is"} checked first.</p>
            <div className="flex flex-wrap gap-2">
              {slot.sending ? null : <Button type="button" className="h-11" onClick={s.send}>Send And Read</Button>}
              <Button type="button" variant="outline" className="h-11" onClick={s.cancel}>{slot.sending ? "Cancel Reading" : "Don't Send"}</Button>
            </div>
          </div>
        ) : null}
        {slot.error ? <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-destructive">{slot.error}</p> : null}
        {l?.state === "chooseProject" ? (
          <div className="rounded-md border border-border bg-muted/40 p-3">
            <Label htmlFor={`${id}-project`}>This XER holds {l.projects.length} projects. Which one should be checked?</Label>
            <p className="mb-2 mt-1 text-xs text-muted-foreground">Projects are never merged. Nothing is read until you choose.</p>
            <Select onValueChange={s.choose}>
              <SelectTrigger id={`${id}-project`} className="h-11 w-full"><SelectValue placeholder="Choose a project" /></SelectTrigger>
              <SelectContent>{l.projects.filter((p) => p.id).map((p) => <SelectItem key={p.id} value={p.id}>{p.name} (project ID {p.id})</SelectItem>)}</SelectContent>
            </Select>
          </div>
        ) : null}
        {l?.state === "ready" ? (
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 rounded-md border border-border bg-muted/40 p-3 text-xs">
            <dt className="text-muted-foreground">File</dt><dd className="break-all text-foreground">{l.meta.fileName} · {size(l.meta.sizeBytes)}</dd>
            <dt className="text-muted-foreground">Programme</dt><dd className="break-words text-foreground">{l.programme.name}{l.programme.projectId ? ` (project ID ${l.programme.projectId})` : ""}</dd>
            <dt className="text-muted-foreground">Contents</dt><dd className="text-foreground">{l.programme.activities.length} activities · {l.programme.relationships.length} relationships</dd>
            <dt className="text-muted-foreground">Data Date In File</dt><dd className="text-foreground">{isScheduleDate(l.programme.dataDate) ? sourceDate(l.programme.dataDate) : "None readable"}</dd>
            <dt className="text-muted-foreground">Fingerprint</dt><dd className="break-all font-mono text-[11px] text-foreground" title="SHA-256 of the original file">{l.meta.sha256}</dd>
          </dl>
        ) : null}
      </div>
    </div>
  );
}

export function IntegrityChecker({ view, query, filter, onQuery, onFilter, tenantId, userId, reviewer, businessName, brand, project }: { brand: { colour: string; logoPath: string | null; timezone: string }; view: View; query: string; filter: CheckStatus | "all"; onQuery: (q: string) => void; onFilter: (s: CheckStatus | "all") => void; tenantId: string; userId: string; reviewer: string; businessName: string; project: { id: string; reference: string; name: string } | null }) {
  const projectId = project?.id ?? null;
  // A check finished earlier in this tab, for this same person, business and project. The page that renders this has just rechecked access.
  const [kept] = useState(() => integritySession.read(tenantId, userId, projectId));
  const [result, setResult] = useState<SessionAssessment | null>(kept?.result ?? null);
  const [restored, setRestored] = useState(!!kept);
  const [stale, setStale] = useState(false);
  const touched = () => setStale(true);
  const [sameProgramme, setSameProgramme] = useState(false);
  const status = useServerFn(plansureReaderStatus), readNative = useServerFn(readNativeProgramme);
  // Asked once per visit, as the signed-in person. Until it says "ready", Asta and Microsoft Project files are refused, not sent.
  const readerQuery = useQuery({ queryKey: ["tenant", tenantId, "plansure-reader", projectId], queryFn: () => status({ data: { tenantId, projectId } }), staleTime: 60_000, retry: false });
  const readerState: NativeReader["state"] = readerQuery.isPending ? "checking" : readerQuery.data?.state ?? "unreachable";
  const reader: NativeReader = { state: readerState, read: (format, name, bytes, signal) => {
    const body = new FormData();
    body.set("tenantId", tenantId); body.set("projectId", projectId ?? ""); body.set("format", format); body.set("consent", "yes");
    // The file's own name stays in the browser; the reader is given only the bytes and the format.
    body.set("file", new File([bytes as BlobPart], `programme.${format}`, { type: "application/octet-stream" }));
    void name;
    return readNative({ data: body, signal });
  } };
  const nativeReady = readerState === "ready";
  const current = useSlot(() => { setResult(null); setRestored(false); setStale(false); }, reader), baseline = useSlot(() => { setSameProgramme(false); touched(); }, reader);
  const [form, setFormState] = useState<ProfileForm>(emptyProfileForm);
  const setForm = (patch: Partial<ProfileForm>) => { setFormState((f) => ({ ...f, ...patch })); touched(); };
  const [dataDate, setDataDate] = useState("");
  const [revision, setRevision] = useState(kept?.revision ?? "");
  const [milestones, setMilestones] = useState<{ id: string; date: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const activeCheck = useRef<(() => void) | null>(null);
  useEffect(() => () => activeCheck.current?.(), []);
  const [contractForm, setContractForm] = useState(kept?.contractForm ?? "NEC4");
  const [review, setReview] = useState<Record<string, ReviewEntry>>(kept?.review ?? {});
  const ready = current.slot.loaded?.state === "ready" ? current.slot.loaded : null;
  const base = baseline.slot.loaded?.state === "ready" ? baseline.slot.loaded : null;
  const needsDate = !!ready && !isScheduleDate(ready.programme.dataDate);
  const fileLabels = useMemo(() => new Map((ready?.programme.activities ?? []).map((a) => [a.uid, { code: a.code ?? a.uid, name: a.name ?? "", comparisonEligible: !["wbs", "summary", "loe", "hammock", "external"].includes(a.kind) }])), [ready]);
  const labels = restored && kept ? kept.labels : fileLabels;
  // Memory only, and only the result and what the report prints: never the chosen file. Cleared when there is no result.
  useEffect(() => {
    if (result) integritySession.hold(tenantId, userId, projectId, { result, labels, revision, contractForm, review });
    else integritySession.drop(tenantId, userId, projectId);
  }, [result, labels, revision, contractForm, review, tenantId, userId, projectId]);
  const clearResult = () => { setResult(null); setRestored(false); setStale(false); setError(null); };

  const run = async () => {
    if (running) return;
    setError(null);
    if (!ready) return setError(restored ? "Choose the current programme file again to run a new check. The file itself is not kept, only the result below." : "Choose the current programme file first.");
    if (baseline.slot.pending) return setError("Read the chosen baseline or select Don't Send and clear it before running the check.");
    if (baseline.slot.error) return setError("The baseline file couldn't be read. Choose a valid baseline or clear that file before running the check.");
    if (baseline.slot.loaded && !base) return setError("Choose which project in the baseline file to use, or remove the baseline.");
    if (base && !sameProgramme) return setError("Confirm that the baseline file is the accepted baseline for this same programme, or remove it.");
    const profile = buildProfile(form, ready.programme);
    if (!profile.ok) return setError(profile.error);
    const contractMilestones: ContractMilestone[] = [];
    for (const m of milestones) {
      if (!m.id.trim() && !m.date) continue;
      const a = ready.programme.activities.filter((x) => x.code === m.id.trim() || x.uid === m.id.trim());
      if (a.length !== 1 || a[0]?.kind !== "milestone") return setError(`Contract date: "${m.id.trim() || "blank"}" isn't the activity ID of exactly one milestone in this programme.`);
      if (!isScheduleDate(m.date)) return setError(`Contract date for ${m.id.trim()}: enter the required date and time.`);
      contractMilestones.push({ uid: a[0].uid, requiredFinish: m.date });
    }
    try {
      setRunning(true);
      const job = integrityJob<SessionAssessment>({ type: "run", input: { current: ready, baseline: base, confirmedDataDate: needsDate ? dataDate : undefined, profile: profile.profile, contractMilestones, context: { tenantId, projectId: project?.id ?? null, userId }, now: new Date() } });
      activeCheck.current = job.cancel;
      setResult(await job.result); setRestored(false); setStale(false);
    } catch (e) { setError(e instanceof IntegrityInputError ? e.message : "The check couldn't run."); }
    finally { setRunning(false); activeCheck.current = null; }
  };

  const navigate = useNavigate();
  const riverGate = useRiverGate(tenantId, userId);
  const riverAllowed = riverGate.data?.allowed === true && riverGate.data.scopes.includes("integrity");
  // Only at the person's request: the bounded findings are placed beside River's conversation, and shared there only once confirmed.
  const askRiver = () => {
    if (!result || !riverAllowed) return;
    riverSession.attach(tenantId, userId, riverContext(result));
    void navigate({ to: "/t/$tenantId/river", params: { tenantId }, search: result.audit.projectId ? { project: result.audit.projectId } : {} });
  };
  const sessionNote = (
    <p className="mb-5 rounded-md border border-border bg-muted/40 p-3 text-sm text-foreground print:hidden" role="note">
      <strong>Session only{PERSISTENCE_AVAILABLE ? "" : " — nothing is saved"}.</strong> A Primavera .xer or normalised .json file is read in your browser and never leaves it. An Asta or Microsoft Project file is sent to Emerald Rock's PlanSure reader only after you agree, read once and deleted; it is never stored. The latest result is kept in this browser tab's memory only, so you can go to River and come back; it is cleared when you reload, sign out, switch business, choose another file or clear it. Download the report if you need to keep it.
      {project ? <> It will be labelled {project.reference} {project.name}, but it is not added to that project's Programmes register.</> : null}
    </p>
  );
  if (view === "comparison") return <>{sessionNote}<RevisionComparisonPanel result={result} labels={labels} hoursPerDay={result?.report.profile.hoursPerDay ?? DEFAULT_PROFILE.hoursPerDay} /></>;
  if (view === "contract") return <>{sessionNote}<ContractReviewPanel form={contractForm} onForm={setContractForm} entries={review} onEntries={setReview} reviewer={reviewer} /></>;
  if (view === "river") return <>{sessionNote}<RiverPanel result={result} {...(result && riverAllowed ? { onAskRiver: askRiver } : {})} /></>;

  return (
    <>
      {sessionNote}
      <section aria-label="Programme files and profile" className="mb-6 rounded-lg border border-border bg-card p-4 print:hidden sm:p-5">
        <fieldset disabled={running} className="grid gap-6 lg:grid-cols-2">
          <FileSlot id="pic-current" label="Current Programme" hint="The revision you want to check." s={current} />
          <div className="min-w-0 space-y-2">
            <FileSlot id="pic-baseline" label="Accepted Baseline (Optional)" hint="A separate file of the accepted programme, for missed activities, the Baseline Execution Index and the revision comparison." s={baseline} />
            {base ? (
              <label className="flex items-start gap-2 text-sm text-foreground">
                <Checkbox checked={sameProgramme} onCheckedChange={(v) => { setSameProgramme(v === true); touched(); }} className="mt-0.5" />
                <span>I confirm this is the accepted baseline for the same programme. Emerald Rock OS cannot verify that from the file.</span>
              </label>
            ) : null}
          </div>
        </fieldset>
        <div className="mt-4 grid gap-x-6 gap-y-1 text-xs text-muted-foreground sm:grid-cols-2">
          <p><span className="font-semibold text-foreground">Can be read:</span> {SUPPORTED_FORMATS.map((f) => f.label).join("; ")}, in your browser, up to 50 MB.{nativeReady ? <> {NATIVE_FORMATS.map((f) => f.label).join("; ")}, up to 20 MB, by Emerald Rock's PlanSure reader: you are asked before the file is sent. Password-protected files and the older Powerproject layout can't be read.</> : null}</p>
          <p><span className="font-semibold text-foreground">Not available{nativeReady ? "" : " yet"}:</span> {[...(nativeReady ? [] : NATIVE_FORMATS), ...UNAVAILABLE_FORMATS].map((f) => f.label).join("; ")}. {nativeReady ? "XML files are refused rather than converted." : readerState === "checking" ? "Checking whether the PlanSure reader for Asta and Microsoft Project files is available…" : "The PlanSure reader for Asta and Microsoft Project files is built and checked against sample files, but it is not available here yet, so those files are refused rather than sent or converted. Export a Primavera P6 .xer file from your planning tool if it offers one, and choose that file."}</p>
        </div>

        <div className="mt-5 max-w-sm space-y-1.5">
          <Label htmlFor="pic-revision" className="font-semibold">Revision (Optional)</Label>
          <p className="text-xs text-muted-foreground">A label for the PDF report, such as Rev B. The file itself carries no revision, so this is printed exactly as you type it.</p>
          <Input disabled={running} id="pic-revision" className="h-11" maxLength={40} value={revision} onChange={(e) => setRevision(e.target.value)} />
        </div>

        {needsDate ? (
          <div className="mt-5 max-w-sm space-y-1.5">
            <Label htmlFor="pic-data-date" className="font-semibold">Confirm The Data Date</Label>
            <p className="text-xs text-muted-foreground">This file has no readable data date. Enter the date and time the programme was statused to; it will be recorded as confirmed by you.</p>
            <Input disabled={running} id="pic-data-date" type="datetime-local" className="h-11" value={dataDate} onChange={(e) => { setDataDate(e.target.value); touched(); }} />
          </div>
        ) : null}

        <fieldset disabled={running} className="mt-6 border-t border-border pt-5">
          <legend className="float-left mb-3 w-full font-display text-base font-bold text-foreground">Emerald Rock Profile</legend>
          <div className="clear-both grid gap-5 lg:grid-cols-2">
            <div className="space-y-4">
              <div className="max-w-[14rem] space-y-1.5">
                <Label htmlFor="pic-hours">Working Hours Per Day</Label>
                <Input id="pic-hours" inputMode="decimal" className="h-11" value={form.hoursPerDay} onChange={(e) => setForm({ hoursPerDay: e.target.value })} />
                <p className="text-xs text-muted-foreground">Used only to turn day limits into hours. The file's own hours are never changed.</p>
              </div>
              <label className="flex items-center gap-3 text-sm text-foreground">
                <Switch checked={form.requireResourceLoading} onCheckedChange={(v) => setForm({ requireResourceLoading: v })} aria-label="Resource loading is required" />
                <span>Resource loading is required for this programme</span>
              </label>
            </div>
            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="pic-open-starts">Legitimate Open Starts</Label>
                <Input id="pic-open-starts" className="h-11" placeholder="Activity IDs, separated by commas" value={form.openStarts} onChange={(e) => setForm({ openStarts: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pic-open-finishes">Legitimate Open Finishes</Label>
                <Input id="pic-open-finishes" className="h-11" placeholder="Activity IDs, separated by commas" value={form.openFinishes} onChange={(e) => setForm({ openFinishes: e.target.value })} />
              </div>
              <p className="text-xs text-muted-foreground">Only activities named here may have no predecessor or no successor, such as the start and completion milestones. Nothing is exempted automatically.</p>
            </div>
          </div>
          <Collapsible className="mt-4">
            <CollapsibleTrigger asChild><Button type="button" variant="outline" className="h-11">Thresholds</Button></CollapsibleTrigger>
            <CollapsibleContent className="mt-3">
              <p className="mb-3 text-xs text-muted-foreground">Leave a box empty to use the Emerald Rock default shown in it. The profile is inspired by the DCMA 14-point assessment; it is not a DCMA certification.</p>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {THRESHOLD_FIELDS.map((f) => (
                  <div key={f.key} className="space-y-1">
                    <Label htmlFor={`pic-t-${f.key}`} className="text-xs">{f.label} ({f.unit})</Label>
                    <Input id={`pic-t-${f.key}`} inputMode="decimal" className="h-10" placeholder={String(DEFAULT_PROFILE[f.key])} value={form.thresholds[f.key] ?? ""} onChange={(e) => setForm({ thresholds: { ...form.thresholds, [f.key]: e.target.value } })} />
                  </div>
                ))}
              </div>
            </CollapsibleContent>
          </Collapsible>
        </fieldset>

        <fieldset disabled={running} className="mt-6 border-t border-border pt-5">
          <legend className="float-left mb-1 w-full font-display text-base font-bold text-foreground">Contract Dates (Optional)</legend>
          <p className="clear-both mb-3 text-xs text-muted-foreground">Compare milestones in the file with dates from the contract. You supply the dates; the result is a difference in calendar days, not a view on entitlement.</p>
          <ul className="space-y-2">
            {milestones.map((m, i) => (
              <li key={i} className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2 sm:grid-cols-[minmax(0,14rem)_minmax(0,16rem)_auto]">
                <div className="space-y-1"><Label htmlFor={`pic-m-id-${i}`} className="text-xs">Milestone Activity ID</Label><Input id={`pic-m-id-${i}`} className="h-11" value={m.id} onChange={(e) => { setMilestones((ms) => ms.map((x, j) => (j === i ? { ...x, id: e.target.value } : x))); touched(); }} /></div>
                <div className="col-start-1 space-y-1 sm:col-start-auto"><Label htmlFor={`pic-m-date-${i}`} className="text-xs">Required By</Label><Input id={`pic-m-date-${i}`} type="datetime-local" className="h-11" value={m.date} onChange={(e) => { setMilestones((ms) => ms.map((x, j) => (j === i ? { ...x, date: e.target.value } : x))); touched(); }} /></div>
                <Button type="button" variant="outline" size="icon" className="row-start-1 col-start-2 size-11 sm:col-start-auto sm:row-start-auto" aria-label={`Remove contract date ${i + 1}`} onClick={() => { setMilestones((ms) => ms.filter((_, j) => j !== i)); touched(); }}><Trash2 aria-hidden /></Button>
              </li>
            ))}
          </ul>
          {milestones.length < 20 ? <Button type="button" variant="outline" className="mt-2 h-11" onClick={() => setMilestones((ms) => [...ms, { id: "", date: "" }])}><Plus aria-hidden /> Add A Contract Date</Button> : null}
        </fieldset>

        <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-border pt-5">
          <Button type="button" className="h-11 px-5" onClick={() => void run()} disabled={running || current.slot.busy || baseline.slot.busy || current.slot.sending || baseline.slot.sending}><Play aria-hidden /> {running ? "Checking…" : result ? "Run Check Again" : "Run Check"}</Button>
          {running ? <Button type="button" variant="outline" className="h-11" onClick={() => activeCheck.current?.()}>Cancel Check</Button> : null}
          {result && !running ? <Button type="button" variant="outline" className="h-11" onClick={clearResult}><X aria-hidden /> Clear Result</Button> : null}
          <p className="min-w-0 flex-1 text-xs text-muted-foreground">The same file and profile always give the same result. No AI is used and the programme is not rescheduled.</p>
        </div>
        {error ? <p role="alert" className="mt-3 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">{error}</p> : null}
      </section>

      {result && restored ? <p role="status" className="mb-3 rounded-md border border-border bg-muted/40 p-3 text-sm text-foreground print:hidden"><strong>Result kept from earlier in this session.</strong> It is exactly the check you ran on {result.audit.source.fileName}; nothing was recalculated. The file itself is not kept, so choose it again to run a new check.</p> : null}
      {result ? <IntegrityResults {...(riverAllowed ? { onAskRiver: askRiver } : {})} result={result} query={query} filter={filter} onQuery={onQuery} onFilter={onFilter} stale={stale} labels={labels} businessName={businessName} brand={brand} revision={revision} project={project} contractForm={contractForm} review={review} /> : (
        <div className="rounded-lg border border-dashed border-border p-6 text-center print:hidden">
          <FileUp className="mx-auto size-8 text-muted-foreground" aria-hidden />
          <h2 className="mt-2 font-display text-base font-bold text-foreground">No check has been run in this session</h2>
          <p className="mx-auto mt-1 max-w-xl text-sm text-muted-foreground">Choose a programme file above and run the check. {PERSISTENCE_AVAILABLE ? "" : "Earlier checks are not kept, so there is no history to show here."}</p>
        </div>
      )}
    </>
  );
}
