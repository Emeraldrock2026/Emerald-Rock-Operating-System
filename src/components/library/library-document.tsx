import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, Download, FileText, Paperclip, Plus, Trash2 } from "lucide-react";
import markAsset from "@/assets/emerald-rock-mark.png.asset.json";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { RiverAssist } from "./river-assist";
import { useRiverGate } from "@/lib/river-access-data";
import { friendlyError } from "@/lib/db-errors";
import { CLASSIFICATIONS, classificationLabel, EVENT_LABEL, parseTags, revLabel, STATUS_LABEL, STEP_LABEL, stepsFor, submitProblem, tagsText, type DocDetail, type Overview, type Revision, type Section, type Step } from "@/lib/domain/library";
import { ERC_LIBRARY_TENANT } from "@/lib/domain/library-erc";
import { acknowledge, assign, attachFile, documentAction, downloadFile, fileProblem, libraryDocumentQuery, libraryKey, libraryOverviewQuery, libraryRevisionQuery, removeFile, saveBlob, saveDraft, transition } from "@/lib/library-data";
import { exportName, libraryDocx, libraryPdf, loadMarkPng, type ExportMeta } from "@/lib/library-export";
import { ROLE_LABEL } from "@/lib/labels";
import { ClassBadge } from "./library-home";

const uk = (d: string | null | undefined) => (d ? d.slice(0, 10).split("-").reverse().join("/") : "");
const NONE = "none";
const CARD = "rounded-lg border border-border bg-card p-5";

export function LibraryDocument({ tenantId, docId, revId, businessName, onRevision }: { tenantId: string; docId: string; revId: string | undefined; businessName: string; onRevision: (id: string | undefined) => void }) {
  const qc = useQueryClient();
  const doc = useQuery(libraryDocumentQuery(tenantId, docId)), overview = useQuery(libraryOverviewQuery(tenantId));
  const old = useQuery({ ...libraryRevisionQuery(tenantId, revId ?? ""), enabled: !!revId });
  const refresh = () => qc.invalidateQueries({ queryKey: libraryKey(tenantId) });
  const back = <Link to="/t/$tenantId/library" params={{ tenantId }} className="mb-4 inline-flex min-h-9 items-center gap-1.5 text-sm font-medium text-primary underline-offset-4 outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-ring"><ArrowLeft className="size-4" aria-hidden /> Back To Library</Link>;
  if (doc.isPending || overview.isPending) return <>{back}<p className="text-sm text-muted-foreground">Opening The Document…</p></>;
  if (doc.isError || !overview.data) return (
    <>{back}<div role="alert" className="max-w-xl rounded-lg border border-border bg-card p-5">
      <h1 className="font-display text-lg font-bold text-foreground">This Document Isn't Available To You</h1>
      <p className="mt-1.5 text-sm text-muted-foreground">It may not exist, may not be published yet, or may be limited to other people.</p></div></>
  );
  const d = doc.data, o = overview.data, type = o.types.find((t) => t.id === d.type_id);
  const shown: Revision | null = revId ? (old.data ?? null) : d.current;
  const meta = (r: Revision, logo: Uint8Array | null): ExportMeta => ({
    business: businessName, reference: d.reference, revision: revLabel(r.rev_no), title: r.title, typeName: type?.name ?? "Document", classification: classificationLabel(d.classification), status: STATUS_LABEL[r.status],
    owner: d.people.owner, author: r.author || d.people.author, approver: r.approved_by || d.people.approver, issued: uk(r.issued_on), reviewDue: r.status === "published" ? uk(d.review_due) : "",
    changeDescription: r.change_description, fileName: r.file_name, pillars: tenantId === ERC_LIBRARY_TENANT, logo, released: r.status === "published" || r.status === "superseded",
  });
  return (
    <>
      {back}
      <header className="mb-5">
        <p className="font-mono text-sm font-semibold text-primary">{d.reference}</p>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-2">
          <h1 className="min-w-0 break-words font-display text-[1.75rem] font-bold leading-tight tracking-tight text-foreground sm:text-4xl">{d.title}</h1>
          <ClassBadge value={d.classification} />
          {d.state !== "active" ? <Badge variant="secondary">{d.state === "withdrawn" ? "Withdrawn" : "Archived"}</Badge> : null}
        </div>
        <dl className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
          {([["Type", type?.name ?? ""], ["Current Revision", d.current ? `${revLabel(d.current.rev_no)}, issued ${uk(d.current.issued_on)}` : "Not yet released"], ["Review Due", uk(d.review_due) || "Not set"], ["Owner", d.people.owner],
            ["Author", d.people.author], ["Reviewer", d.people.reviewer || "Not assigned"], ["Approver", d.people.approver || "Not assigned"], ...(d.insider && d.retention_review_on ? [["Retention Review", uk(d.retention_review_on)]] : [])] as [string, string][])
            .map(([k, v]) => <div key={k}><dt className="text-xs text-muted-foreground">{k}</dt><dd className="break-words text-foreground">{v}</dd></div>)}
        </dl>
        {d.state !== "active" && d.state_note ? <p className="mt-3 rounded-md border border-border bg-muted/40 p-3 text-sm text-foreground">{d.state === "withdrawn" ? "Withdrawn" : "Archived"}: {d.state_note}</p> : null}
        {d.tags.length ? <p className="mt-3 text-xs text-muted-foreground">Tagged to: {d.tags.map((t) => (t.clause ? `${t.standard} ${t.clause}` : t.standard)).join("; ")}</p> : null}
      </header>

      <div className="space-y-5">
        {d.must_acknowledge && d.current && d.state === "active" && !revId ? <Acknowledge tenantId={tenantId} rev={d.current} done={d.acknowledged} onDone={refresh} /> : null}
        {revId ? (
          <div className="flex flex-wrap items-center gap-3 rounded-md border border-warning/40 bg-warning/10 p-3 text-sm text-foreground">
            <span>You are viewing an earlier revision kept for the record. It is not for use.</span><Button variant="outline" className="h-10" onClick={() => onRevision(undefined)}>Show The Current Revision</Button>
          </div>
        ) : null}
        {revId && old.isError ? <p role="alert" className="text-sm text-destructive">That revision isn't available to you.</p> : null}
        {shown ? <RevisionView key={shown.id} r={shown} meta={meta} title={revId ? `Revision ${revLabel(shown.rev_no)} (${STATUS_LABEL[shown.status]})` : `Current Revision ${revLabel(shown.rev_no)}`} /> : !revId ? <p className={`${CARD} text-sm text-muted-foreground`}>Nothing has been published yet. {d.insider ? "The draft is below." : ""}</p> : null}
        {d.working && !revId ? <Working key={`${d.working.id}:${d.working.version}`} tenantId={tenantId} d={d} o={o} r={d.working} meta={meta} onDone={refresh} hints={type?.sections ?? []} /> : null}
        {d.controller && !revId ? <Control key={`c:${d.version}`} tenantId={tenantId} d={d} o={o} external={!!type?.external} onDone={refresh} /> : null}
        {d.insider && !revId ? <Lifecycle tenantId={tenantId} d={d} onDone={refresh} /> : null}
        <section aria-label="Revision Register" className={CARD}>
          <h2 className="font-display text-lg font-bold text-foreground">Revision Register</h2>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[34rem] text-left text-sm">
              <thead className="text-xs text-muted-foreground"><tr><th className="py-1.5 pr-3 font-medium">Revision</th><th className="py-1.5 pr-3 font-medium">Status</th><th className="py-1.5 pr-3 font-medium">Issued</th><th className="py-1.5 pr-3 font-medium">Approved By</th><th className="py-1.5 font-medium">Change</th><th /></tr></thead>
              <tbody className="divide-y divide-border">
                {d.revisions.map((r) => (
                  <tr key={r.id}><td className="py-2 pr-3 font-mono">{revLabel(r.rev_no)}</td><td className="py-2 pr-3">{STATUS_LABEL[r.status]}</td><td className="py-2 pr-3">{uk(r.issued_on) || "—"}</td><td className="py-2 pr-3">{r.approved_by || "—"}</td>
                    <td className="py-2 pr-3 break-words">{r.change_description || "—"}</td>
                    <td className="py-2 text-right">{r.status === "superseded" && d.insider ? <Button variant="ghost" className="h-9" onClick={() => onRevision(r.id)}>View<span className="sr-only"> Revision {revLabel(r.rev_no)}</span></Button> : null}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          {!d.insider ? <p className="mt-2 text-xs text-muted-foreground">Earlier revisions are kept and can be seen by the document's owner, author, reviewer, approver and Owner/Admins.</p> : null}
        </section>
        {d.insider ? (
          <section aria-label="Audit Trail" className={CARD}>
            <h2 className="font-display text-lg font-bold text-foreground">Audit Trail</h2>
            <p className="mt-1 text-xs text-muted-foreground">Every step is recorded and cannot be edited or deleted.</p>
            <ol className="mt-3 space-y-2 text-sm">
              {d.events.map((e, i) => (
                <li key={i} className="grid gap-x-3 sm:grid-cols-[10rem_minmax(0,1fr)]"><span className="font-mono text-xs text-muted-foreground">{new Date(e.at).toLocaleString("en-GB", { timeZone: "Europe/London", dateStyle: "short", timeStyle: "short" })}</span>
                  <span className="break-words text-foreground">{EVENT_LABEL[e.action] ?? e.action}{e.detail["rev_no"] ? ` (Rev ${revLabel(Number(e.detail["rev_no"]))})` : ""} · {e.actor || "Unknown"}{typeof e.detail["note"] === "string" && e.detail["note"] ? ` · “${e.detail["note"]}”` : ""}</span></li>
              ))}
            </ol>
          </section>
        ) : null}
      </div>
    </>
  );
}

function Exports({ r, meta }: { r: Revision; meta: (r: Revision, logo: Uint8Array | null) => ExportMeta }) {
  const run = useMutation({
    mutationFn: async (kind: "pdf" | "docx") => {
      const m = meta(r, null); const logo = m.pillars ? await loadMarkPng(markAsset.url) : null; const full = { ...m, logo };
      if (kind === "pdf") saveBlob(new Blob([(await libraryPdf(full, r.content)) as BlobPart], { type: "application/pdf" }), exportName(full, "pdf"));
      else saveBlob(new Blob([(await libraryDocx(full, r.content)) as BlobPart], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }), exportName(full, "docx"));
    },
    onError: (e) => toast.error(friendlyError(e)),
  });
  const file = useMutation({ mutationFn: () => downloadFile(r.file_path!, r.file_name ?? "attachment"), onError: () => toast.error("The file couldn't be downloaded. You may no longer have access to it.") });
  return (
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" className="h-10" disabled={run.isPending} onClick={() => run.mutate("pdf")}><Download aria-hidden /> Download PDF</Button>
      <Button variant="outline" className="h-10" disabled={run.isPending} onClick={() => run.mutate("docx")}><FileText aria-hidden /> Download Word</Button>
      {r.file_path ? <Button variant="outline" className="h-10" disabled={file.isPending} onClick={() => file.mutate()}><Paperclip aria-hidden /> Download {r.file_name}</Button> : null}
    </div>
  );
}

function RevisionView({ r, meta, title }: { r: Revision; meta: (r: Revision, logo: Uint8Array | null) => ExportMeta; title: string }) {
  return (
    <section aria-label={title} className={CARD}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h2 className="font-display text-lg font-bold text-foreground">{title}</h2>
          <p className="text-xs text-muted-foreground">{r.issued_on ? `Issued ${uk(r.issued_on)}` : "Not issued"}{r.approved_by ? ` · Approved by ${r.approved_by}` : ""}{r.change_description ? ` · ${r.change_description}` : ""}</p></div>
        <Exports r={r} meta={meta} />
      </div>
      <div className="mt-4 space-y-5">
        {r.content.map((s, i) => (
          <div key={i}><h3 className="font-display text-base font-bold text-foreground">{i + 1}. {s.heading}</h3>
            <p className="mt-1 max-w-prose whitespace-pre-wrap break-words text-[15px] leading-relaxed text-foreground">{(s.body ?? "").trim() || <span className="text-muted-foreground">Not completed.</span>}</p></div>
        ))}
        {!r.content.length && r.file_name ? <p className="text-sm text-muted-foreground">This revision is the attached file: {r.file_name}.</p> : null}
      </div>
    </section>
  );
}

function Acknowledge({ tenantId, rev, done, onDone }: { tenantId: string; rev: Revision; done: boolean; onDone: () => void }) {
  const ack = useMutation({ mutationFn: () => acknowledge(tenantId, rev.id), onSuccess: () => { toast.success("Acknowledgement recorded"); onDone(); }, onError: (e) => toast.error(friendlyError(e)) });
  return (
    <section aria-label="Read And Acknowledge" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary/30 bg-primary/5 p-4">
      <p className="text-sm text-foreground">{done ? `You have acknowledged revision ${revLabel(rev.rev_no)}.` : `You have been asked to read revision ${revLabel(rev.rev_no)} and confirm you have understood it.`}</p>
      {done ? null : <Button className="h-11" disabled={ack.isPending} onClick={() => ack.mutate()}>I Have Read And Understood This</Button>}
    </section>
  );
}

function Working({ tenantId, d, o, r, meta, onDone, hints }: { tenantId: string; d: DocDetail; o: Overview; r: Revision; meta: (r: Revision, logo: Uint8Array | null) => ExportMeta; onDone: () => void; hints: Section[] }) {
  const editable = r.status === "draft" && d.state === "active" && (d.admin || d.me === d.people.owner_id || d.me === d.people.author_id);
  const [title, setTitle] = useState(r.title), [content, setContent] = useState<Section[]>(r.content), [change, setChange] = useState(r.change_description), [note, setNote] = useState("");
  const dirty = title !== r.title || change !== r.change_description || JSON.stringify(content) !== JSON.stringify(r.content);
  const input = useRef<HTMLInputElement>(null);
  const gate = useRiverGate(tenantId, d.me);
  const riverOn = editable && gate.data?.allowed === true && gate.data.scopes.includes("library");
  // Leaving with unsaved wording asks first, so a draft is not lost by accident.
  useEffect(() => { if (!dirty) return; const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); }; window.addEventListener("beforeunload", warn); return () => window.removeEventListener("beforeunload", warn); }, [dirty]);
  const ok = (msg: string) => () => { toast.success(msg); onDone(); }, bad = (e: unknown) => toast.error(friendlyError(e));
  const save = useMutation({ mutationFn: () => saveDraft(tenantId, r.id, r.version, title.trim(), content, change), onSuccess: ok("Draft saved"), onError: bad });
  const step = useMutation({ mutationFn: (s: Step) => transition(tenantId, r.id, r.version, s, note), onSuccess: () => { setNote(""); ok("Done")(); }, onError: bad });
  const upload = useMutation({ mutationFn: (f: File) => attachFile(tenantId, d.id, r.id, r.version, f), onSuccess: ok("File attached"), onError: bad });
  const detach = useMutation({ mutationFn: () => removeFile(tenantId, r.id, r.version), onSuccess: ok("File removed"), onError: bad });
  const steps = stepsFor(d, o.settings.allow_author_approval), problem = submitProblem(d, change, content, !!r.file_path);
  const hint = (h: string) => hints.find((x) => x.heading === h)?.hint;
  return (
    <section aria-label="Revision In Progress" className={CARD}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h2 className="font-display text-lg font-bold text-foreground">Revision {revLabel(r.rev_no)} In Progress</h2><p className="text-sm text-muted-foreground"><Badge variant="secondary">{STATUS_LABEL[r.status]}</Badge> {d.current ? "The current revision above stays in use until this one is published." : "Visible only to the people working on it."}</p></div>
        {!editable ? <Exports r={r} meta={meta} /> : null}
      </div>
      {editable ? (
        <div className="mt-4 space-y-4">
          <div className="space-y-1.5"><Label htmlFor="rev-title">Title</Label><Input id="rev-title" className="h-11" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} /></div>
          {content.map((s, i) => (
            <div key={i} className="rounded-md border border-border p-3">
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
                <div className="space-y-1.5"><Label htmlFor={`sec-h-${i}`}>Section {i + 1} Heading</Label><Input id={`sec-h-${i}`} className="h-11" value={s.heading} maxLength={200} onChange={(e) => setContent(content.map((x, j) => (j === i ? { ...x, heading: e.target.value } : x)))} /></div>
                <Button type="button" variant="ghost" size="icon" className="size-11" aria-label={`Remove Section ${i + 1}`} onClick={() => setContent(content.filter((_, j) => j !== i))}><Trash2 aria-hidden /></Button>
              </div>
              {hint(s.heading) ?? s.hint ? <p className="mt-1.5 text-xs text-muted-foreground">{hint(s.heading) ?? s.hint}</p> : null}
              <Label htmlFor={`sec-b-${i}`} className="sr-only">Section {i + 1} Text</Label>
              <Textarea id={`sec-b-${i}`} className="mt-2" rows={Math.min(16, Math.max(4, (s.body ?? "").split("\n").length + 1))} value={s.body ?? ""} maxLength={30000} onChange={(e) => setContent(content.map((x, j) => (j === i ? { ...x, body: e.target.value } : x)))} />
              {/* Offered only when the owner has switched River's Library access on for this person; the server rechecks on every request. */}
              {riverOn ? <RiverAssist tenantId={tenantId} docId={d.id} index={i} heading={s.heading} body={s.body ?? ""} textMayBeSent={d.classification === "public" || d.classification === "internal"}
                onUse={(text, mode) => setContent(content.map((x, j) => (j === i ? { ...x, body: (mode === "replace" || !(x.body ?? "").trim() ? text : `${x.body}\n\n${text}`).slice(0, 30000) } : x)))} /> : null}
            </div>
          ))}
          <Button type="button" variant="outline" className="h-10" disabled={content.length >= 60} onClick={() => setContent([...content, { heading: "New Section", body: "" }])}><Plus aria-hidden /> Add Section</Button>
          <div className="space-y-1.5"><Label htmlFor="rev-change">What Has Changed In This Revision</Label><Textarea id="rev-change" rows={2} value={change} maxLength={2000} onChange={(e) => setChange(e.target.value)} placeholder={r.rev_no === 1 ? "First issue" : "Describe the change for the revision register"} />
            <p className="text-xs text-muted-foreground">Required before submitting. It is kept in the revision register.</p></div>
          <div className="rounded-md border border-border p-3">
            <p className="text-sm font-medium text-foreground">Attached File</p>
            <p className="text-xs text-muted-foreground">Optional. Attach an existing document (PDF, Word, Excel, PowerPoint, image, text or CSV, up to 25 MB). It is stored privately and released with this revision.</p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {r.file_name ? <span className="min-w-0 break-all text-sm text-foreground">{r.file_name}</span> : <span className="text-sm text-muted-foreground">No file attached.</span>}
              <input ref={input} type="file" className="sr-only" aria-label="Choose A File To Attach" accept=".pdf,.docx,.xlsx,.pptx,.png,.jpg,.jpeg,.txt,.csv"
                onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (!f) return; const p = fileProblem(f.name, f.size); if (p) toast.error(p); else if (dirty) toast.error("Save the draft first, then attach the file."); else upload.mutate(f); }} />
              <Button type="button" variant="outline" className="h-10" disabled={upload.isPending} onClick={() => input.current?.click()}><Paperclip aria-hidden /> {r.file_name ? "Replace File" : "Attach File"}</Button>
              {r.file_name ? <Button type="button" variant="outline" className="h-10" disabled={detach.isPending || dirty} onClick={() => detach.mutate()}>Remove File</Button> : null}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button className="h-11" disabled={save.isPending || !dirty || title.trim().length < 3} onClick={() => save.mutate()}>Save Draft</Button>
            <span role="status" className="text-sm text-muted-foreground">{dirty ? "Unsaved changes" : "All changes saved"}</span>
          </div>
        </div>
      ) : (
        <div className="mt-4 space-y-4">
          {r.content.map((s, i) => <div key={i}><h3 className="font-display text-base font-bold text-foreground">{i + 1}. {s.heading}</h3><p className="mt-1 max-w-prose whitespace-pre-wrap break-words text-[15px] leading-relaxed text-foreground">{(s.body ?? "").trim() || "Not completed."}</p></div>)}
          {r.change_description ? <p className="text-sm text-muted-foreground">Change: {r.change_description}</p> : null}
        </div>
      )}
      {steps.length ? (
        <div className="mt-5 border-t border-border pt-4">
          {steps.includes("return") ? <div className="mb-3 max-w-xl space-y-1.5"><Label htmlFor="step-note">Reason (Needed To Return For Changes)</Label><Textarea id="step-note" rows={2} value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} /></div> : null}
          <div className="flex flex-wrap gap-2">
            {steps.map((s) => (
              <Button key={s} variant={s === "return" ? "outline" : "default"} className="h-11" disabled={step.isPending || (s === "submit" && (dirty || !!problem)) || (s === "return" && note.trim().length < 5)} onClick={() => step.mutate(s)}>{STEP_LABEL[s]}</Button>
            ))}
          </div>
          {steps.includes("submit") && (dirty || problem) ? <p className="mt-2 text-sm text-muted-foreground">{dirty ? "Save the draft before submitting." : problem}</p> : null}
        </div>
      ) : r.status !== "draft" ? <p className="mt-4 border-t border-border pt-3 text-sm text-muted-foreground">{r.status === "review" ? `Waiting for ${d.people.reviewer || "the reviewer"} to review.` : r.status === "approval" ? `Waiting for ${d.people.approver || "the approver"} to approve.` : `Approved. Waiting for ${d.people.owner || "the owner"} or an Owner/Admin to publish.`}</p> : null}
    </section>
  );
}

function Control({ tenantId, d, o, external, onDone }: { tenantId: string; d: DocDetail; o: Overview; external: boolean; onDone: () => void }) {
  const p = d.people, people = o.members;
  const [owner, setOwner] = useState(p.owner_id), [author, setAuthor] = useState(p.author_id), [reviewer, setReviewer] = useState(p.reviewer_id ?? NONE), [approver, setApprover] = useState(p.approver_id ?? NONE);
  const [cls, setCls] = useState<string>(d.classification), [roles, setRoles] = useState<string[]>(d.access.filter((a) => a.role).map((a) => a.role!)), [users, setUsers] = useState<string[]>(d.access.filter((a) => a.user_id).map((a) => a.user_id!));
  const [dist, setDist] = useState<string[]>(d.distribution.map((x) => x.user_id)), [tags, setTags] = useState(tagsText(d.tags));
  const [source, setSource] = useState(d.source["source"] ?? ""), [edition, setEdition] = useState(d.source["edition"] ?? ""), [checked, setChecked] = useState(d.source["checked"] ?? "");
  const toggle = (list: string[], set: (v: string[]) => void, v: string) => set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const save = useMutation({
    mutationFn: () => assign(tenantId, d.id, d.version, { owner_id: owner, author_id: author, reviewer_id: reviewer === NONE ? null : reviewer, approver_id: approver === NONE ? null : approver, classification: cls,
      access: cls === "confidential" ? [...roles.map((role) => ({ role })), ...users.map((user_id) => ({ user_id }))] : cls === "restricted" ? users.map((user_id) => ({ user_id })) : [],
      distribution: dist, tags: parseTags(tags), source: external ? { source: source.trim(), edition: edition.trim(), checked: checked.trim() } : {} }),
    onSuccess: () => { toast.success("Document control details saved"); onDone(); }, onError: (e) => toast.error(friendlyError(e)),
  });
  const pick = (id: string, label: string, value: string, set: (v: string) => void, optional: boolean, disabled = false) => (
    <div className="space-y-1.5"><Label htmlFor={id}>{label}</Label>
      <Select value={value} onValueChange={set} disabled={disabled}><SelectTrigger id={id} className="h-11"><SelectValue /></SelectTrigger>
        <SelectContent>{optional ? <SelectItem value={NONE}>Not Assigned</SelectItem> : null}{people.map((m) => <SelectItem key={m.user_id} value={m.user_id}>{m.name}</SelectItem>)}</SelectContent></Select></div>
  );
  const checks = (legend: string, list: string[], set: (v: string[]) => void) => (
    <fieldset><legend className="text-sm font-medium text-foreground">{legend}</legend>
      <div className="mt-1.5 grid gap-1.5 sm:grid-cols-2">{people.map((m) => <label key={m.user_id} className="flex min-h-9 items-center gap-2 text-sm text-foreground"><Checkbox checked={list.includes(m.user_id)} onCheckedChange={() => toggle(list, set, m.user_id)} /> {m.name}</label>)}</div></fieldset>
  );
  return (
    <section aria-label="Document Control" className={CARD}>
      <h2 className="font-display text-lg font-bold text-foreground">Document Control</h2>
      <p className="mt-1 text-sm text-muted-foreground">People, classification, who may read it, who must acknowledge it and the standards it supports. Every change is recorded.</p>
      {!people.length ? <p className="mt-3 rounded-md border border-border bg-muted/40 p-3 text-sm text-foreground">Ask an Owner/Admin to assign people to this document; you can't see the list of colleagues.</p> : (
        <form className="mt-4 space-y-5" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{pick("dc-owner", "Owner", owner, setOwner, false, !d.admin)}{pick("dc-author", "Author", author, setAuthor, false)}{pick("dc-reviewer", "Reviewer", reviewer, setReviewer, true)}{pick("dc-approver", "Approver", approver, setApprover, true)}</div>
          <div className="space-y-1.5 sm:max-w-sm"><Label htmlFor="dc-class">Classification</Label>
            <Select value={cls} onValueChange={setCls}><SelectTrigger id="dc-class" className="h-11"><SelectValue /></SelectTrigger><SelectContent>{CLASSIFICATIONS.map((c) => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}</SelectContent></Select>
            <p className="text-xs text-muted-foreground">{CLASSIFICATIONS.find((c) => c.value === cls)?.about}</p></div>
          {cls === "confidential" ? (
            <fieldset><legend className="text-sm font-medium text-foreground">Roles Who May Read It</legend>
              <div className="mt-1.5 flex flex-wrap gap-x-5 gap-y-1.5">{(["owner_admin", "resource_manager", "employee"] as const).map((role) => <label key={role} className="flex min-h-9 items-center gap-2 text-sm text-foreground"><Checkbox checked={roles.includes(role)} onCheckedChange={() => toggle(roles, setRoles, role)} /> {ROLE_LABEL[role]}</label>)}</div></fieldset>
          ) : null}
          {cls === "confidential" || cls === "restricted" ? checks(cls === "restricted" ? "Individuals Who May Read It" : "People Who May Read It", users, setUsers) : null}
          {checks("Must Read And Acknowledge Each Revision", dist, setDist)}
          {d.distribution.length ? <p className="text-xs text-muted-foreground">Current revision acknowledged by {d.distribution.filter((x) => x.acknowledged_at).length} of {d.distribution.length}: {d.distribution.map((x) => `${x.name} (${x.acknowledged_at ? uk(x.acknowledged_at) : "not yet"})`).join(", ")}.</p> : null}
          <div className="space-y-1.5"><Label htmlFor="dc-tags">Standards And Clauses</Label><Textarea id="dc-tags" rows={3} value={tags} onChange={(e) => setTags(e.target.value)} placeholder="ISO 9001:2026 | 7.5" />
            <p className="text-xs text-muted-foreground">One per line: Standard | Clause. They appear in the register export. Tagging a clause is a cross-reference, not a claim of certification.</p></div>
          {external ? (
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5"><Label htmlFor="dc-source">Source</Label><Input id="dc-source" className="h-11" value={source} maxLength={300} onChange={(e) => setSource(e.target.value)} /></div>
              <div className="space-y-1.5"><Label htmlFor="dc-edition">Edition</Label><Input id="dc-edition" className="h-11" value={edition} maxLength={120} onChange={(e) => setEdition(e.target.value)} /></div>
              <div className="space-y-1.5"><Label htmlFor="dc-checked">Currency Last Checked</Label><Input id="dc-checked" className="h-11" value={checked} maxLength={60} placeholder="DD/MM/YYYY" onChange={(e) => setChecked(e.target.value)} /></div>
            </div>
          ) : null}
          <Button type="submit" className="h-11" disabled={save.isPending}>Save Document Control</Button>
        </form>
      )}
    </section>
  );
}

function Lifecycle({ tenantId, d, onDone }: { tenantId: string; d: DocDetail; onDone: () => void }) {
  const [note, setNote] = useState("");
  const act = useMutation({ mutationFn: (a: string) => documentAction(tenantId, d.id, d.version, a, note), onSuccess: () => { setNote(""); toast.success("Recorded"); onDone(); }, onError: (e) => toast.error(friendlyError(e)) });
  const canStart = d.state === "active" && !!d.current && !d.working && (d.controller || d.me === d.people.author_id);
  const noted = note.trim().length >= 5;
  const options: { key: string; label: string; show: boolean; needsNote: boolean }[] = [
    { key: "new_revision", label: "Start A New Revision", show: canStart, needsNote: false },
    { key: "discard_draft", label: "Discard The Draft Revision", show: !!d.current && d.working?.status === "draft" && (d.controller || d.me === d.people.author_id), needsNote: true },
    { key: "review_confirm", label: "Record Periodic Review (No Change Needed)", show: d.controller && d.state === "active" && !!d.current, needsNote: true },
    { key: "withdraw", label: "Withdraw", show: d.controller && d.state === "active", needsNote: true },
    { key: "archive", label: "Archive", show: d.admin && d.state !== "archived", needsNote: true },
    { key: "reinstate", label: "Reinstate", show: d.admin && d.state !== "active", needsNote: true },
    { key: "disposal_review", label: "Record Retention Review", show: d.admin && d.state !== "active", needsNote: true },
  ].filter((x) => x.show);
  if (!options.length) return null;
  return (
    <section aria-label="Review, Revise Or Withdraw" className={CARD}>
      <h2 className="font-display text-lg font-bold text-foreground">Review, Revise Or Withdraw</h2>
      <p className="mt-1 text-sm text-muted-foreground">Nothing here deletes a released revision or its history. A retention review records your decision only.</p>
      {options.some((x) => x.needsNote) ? <div className="mt-3 max-w-xl space-y-1.5"><Label htmlFor="life-note">Reason Or Outcome</Label><Textarea id="life-note" rows={2} value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} /></div> : null}
      <div className="mt-3 flex flex-wrap gap-2">{options.map((x) => <Button key={x.key} variant={x.key === "new_revision" ? "default" : "outline"} className="h-11" disabled={act.isPending || (x.needsNote && !noted)} onClick={() => act.mutate(x.key)}>{x.label}</Button>)}</div>
    </section>
  );
}
