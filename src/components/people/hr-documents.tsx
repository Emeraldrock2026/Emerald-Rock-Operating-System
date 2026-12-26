import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Download, FilePlus2, FileText, UserPlus } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { AckBadge, openIssuedPdf } from "@/components/my-space/issued-documents";
import { CARD, Empty, Field, HINT, Load } from "@/components/my-space/shared";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { friendlyError } from "@/lib/db-errors";
import { formatDateGB } from "@/lib/domain/dates";
import {
  HR_DOC_KINDS, issueProblems, kindLabel, registerDocuments, registerReminders, registerTotals, stampGB,
  type HrDocKind, type RegisterDocument, type RegisterVersion,
} from "@/lib/domain/hr-documents";
import { pdfProblem } from "@/lib/domain/my-space";
import { addHrDocumentRecipients, hrRegisterKey, hrRegisterQuery, issueHrDocument } from "@/lib/hr-documents-data";
import { documentsQuery } from "@/lib/my-space-data";
import { employeesQuery } from "@/lib/people";

const LINK = "inline-flex items-center gap-1.5 rounded font-display text-sm font-semibold text-primary underline-offset-4 outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-ring";
const SELECT = "h-9 w-full rounded-md border border-input bg-background px-2 text-sm text-foreground disabled:opacity-70";
type Person = { id: string; full_name: string; active: boolean; user_id: string | null };

export function HrDocumentsLink({ tenantId, className }: { tenantId: string; className?: string }) {
  return <Link to="/t/$tenantId/people/documents" params={{ tenantId }} className={className ?? LINK}><FileText className="size-4" aria-hidden /> Documents &amp; policies</Link>;
}

function PeoplePicker({ id, people, picked, onChange }: { id: string; people: Person[]; picked: ReadonlySet<string>; onChange: (next: Set<string>) => void }) {
  if (people.length === 0) return <p className={HINT}>There is nobody else to choose.</p>;
  return (
    <ul aria-label="Choose people" className="grid gap-x-4 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
      {people.map((p) => (
        <li key={p.id} className="flex min-w-0 items-start gap-2">
          <Checkbox id={`${id}-${p.id}`} className="mt-0.5" checked={picked.has(p.id)} onCheckedChange={(c) => { const n = new Set(picked); if (c === true) n.add(p.id); else n.delete(p.id); onChange(n); }} />
          <Label htmlFor={`${id}-${p.id}`} className="min-w-0 text-sm font-normal leading-snug">{p.full_name}{p.user_id ? "" : " (No Login Yet)"}</Label>
        </li>
      ))}
    </ul>
  );
}

/** Issue a first version or the next version. Nothing is uploaded or saved until the review step is confirmed. */
function IssuePanel({ tenantId, today, doc, people, onClose }: { tenantId: string; today: string; doc: RegisterDocument | null; people: Person[]; onClose: () => void }) {
  const qc = useQueryClient();
  const [docId] = useState(() => doc?.document_id ?? crypto.randomUUID());
  const [kind, setKind] = useState<HrDocKind>(doc?.kind ?? "policy");
  const [title, setTitle] = useState(doc?.title ?? "");
  const [label, setLabel] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [person, setPerson] = useState(doc?.employee_id ?? "");
  const [stored, setStored] = useState("");
  const [ackBy, setAckBy] = useState("");
  const [reviewOn, setReviewOn] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [shown, setShown] = useState(false);
  const [review, setReview] = useState<{ requestId: string; versionId: string } | null>(null);
  const uploaded = useRef({ done: false });
  const contract = kind === "contract";
  const contracts = useQuery({ ...documentsQuery(tenantId, person, "contract"), enabled: contract && !!person });
  const storedList = (contracts.data ?? []).filter((c) => !c.voided_at);
  const recipients = contract ? (person ? [person] : []) : people.filter((p) => picked.has(p.id)).map((p) => p.id);
  const versions = doc ? [doc.current, ...doc.earlier] : [];
  const filePdf = !contract && file ? pdfProblem(file, null) : null;
  const problems = [
    ...issueProblems({ kind, title, versionLabel: label, hasFile: !!file, storedContractId: stored || null, acknowledgeBy: ackBy, reviewOn, recipients, existingLabels: versions.map((v) => v.version.version_label) }, today),
    ...(filePdf ? [filePdf] : []),
  ];
  const names = recipients.map((id) => people.find((p) => p.id === id)?.full_name ?? "Unknown person");
  const issue = useMutation({
    mutationFn: async () => {
      if (!review) return;
      if (file && !contract) {
        const p = pdfProblem(file, new Uint8Array(await file.slice(0, 5).arrayBuffer()));
        if (p) throw new Error(p);
      }
      await issueHrDocument({
        tenantId, requestId: review.requestId, documentId: docId, versionId: review.versionId, kind, title: title.trim(), versionLabel: label.trim(),
        file: contract ? null : file, storedContractId: contract ? stored : null, acknowledgeBy: ackBy || null, reviewOn: reviewOn || null, recipients, expectedVersions: versions.length,
      }, uploaded.current);
    },
    onSuccess: () => { toast.success(`Issued to ${recipients.length} ${recipients.length === 1 ? "person" : "people"}. Nothing was emailed; it is waiting in My Space.`); onClose(); },
    onError: (e) => toast.error(friendlyError(e)),
    onSettled: () => { void qc.invalidateQueries({ queryKey: hrRegisterKey(tenantId) }); void qc.invalidateQueries({ queryKey: ["tenant", tenantId, "space"] }); },
  });
  const heading = doc ? `Issue a new version of ${doc.title}` : "Issue a document";

  if (review) {
    return (
      <section aria-label="Review before issuing" className={`${CARD} space-y-3 border-primary/60`}>
        <h2 className="font-display text-xl font-bold text-foreground">Review Before Issuing</h2>
        <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
          <div><dt className={HINT}>Document</dt><dd className="font-medium text-foreground">{title.trim()} · {kindLabel(kind)}</dd></div>
          <div><dt className={HINT}>Version</dt><dd className="font-medium text-foreground">{label.trim()}</dd></div>
          <div><dt className={HINT}>File</dt><dd className="break-words font-medium text-foreground">{contract ? (storedList.find((c) => c.id === stored)?.file_name ?? "Stored contract") : file?.name}</dd></div>
          <div><dt className={HINT}>Acknowledge By</dt><dd className="font-medium text-foreground">{ackBy ? formatDateGB(ackBy) : "No date set"}</dd></div>
          <div><dt className={HINT}>Expiry Or Review Date</dt><dd className="font-medium text-foreground">{reviewOn ? formatDateGB(reviewOn) : "No date set"}</dd></div>
        </dl>
        <div>
          <p className="text-sm font-semibold text-foreground">Going to {names.length} {names.length === 1 ? "person" : "people"}</p>
          <ul aria-label="People who will receive this" className="mt-1 flex flex-wrap gap-1.5">{names.map((n, i) => <li key={recipients[i]} className="rounded-full bg-muted px-2.5 py-0.5 text-sm text-foreground">{n}</li>)}</ul>
        </div>
        <p className="text-sm text-muted-foreground">Nothing is emailed. Each person sees it in My Space and must acknowledge it themselves. Once issued, the version and its file can't be changed; a correction is a new version.</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" disabled={issue.isPending} onClick={() => issue.mutate()}>{issue.isPending ? "Issuing…" : `Issue To ${names.length === 1 ? names[0] : `${names.length} people`}`}</Button>
          <Button type="button" variant="outline" disabled={issue.isPending} onClick={() => setReview(null)}>Back</Button>
        </div>
      </section>
    );
  }
  return (
    <form aria-label={heading} className={`${CARD} space-y-4 border-primary/60`} onSubmit={(e) => {
      e.preventDefault(); setShown(true);
      if (problems.length === 0) { uploaded.current = { done: false }; setReview({ requestId: crypto.randomUUID(), versionId: crypto.randomUUID() }); }
    }}>
      <h2 className="font-display text-xl font-bold text-foreground">{heading}</h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Field id="hd-kind" label="Type">
          <select id="hd-kind" className={SELECT} value={kind} disabled={!!doc} onChange={(e) => { setKind(e.target.value as HrDocKind); setStored(""); }}>
            {HR_DOC_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
          </select>
        </Field>
        <Field id="hd-title" label="Title"><Input id="hd-title" value={title} maxLength={200} disabled={!!doc} onChange={(e) => setTitle(e.target.value)} /></Field>
        <Field id="hd-version" label="Version" hint={doc ? `Current version: ${doc.current.version.version_label}` : "For example v1.0 or 2026."}><Input id="hd-version" value={label} maxLength={40} onChange={(e) => setLabel(e.target.value)} /></Field>
        {contract ? (
          <>
            <Field id="hd-person" label="Person" hint="One person only. Contracts are never issued in bulk.">
              <select id="hd-person" className={SELECT} value={person} disabled={!!doc} onChange={(e) => { setPerson(e.target.value); setStored(""); }}>
                <option value="">Choose a person</option>
                {people.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
              </select>
            </Field>
            <Field id="hd-stored" label="Stored Contract" hint="Uses the contract already kept for this person; no second copy is made.">
              <select id="hd-stored" className={SELECT} value={stored} disabled={!person} onChange={(e) => setStored(e.target.value)}>
                <option value="">{!person ? "Choose a person first" : contracts.isLoading ? "Loading…" : storedList.length ? "Choose a contract" : "No contract stored for this person"}</option>
                {storedList.map((c) => <option key={c.id} value={c.id}>{`From ${formatDateGB(c.effective_on ?? "")} · ${c.file_name}`}</option>)}
              </select>
            </Field>
          </>
        ) : (
          <Field id="hd-file" label="PDF File" hint="PDF only, up to 10 MB."><Input id="hd-file" type="file" accept="application/pdf,.pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Field>
        )}
        <Field id="hd-ack" label="Acknowledge By (Optional)"><Input id="hd-ack" type="date" value={ackBy} min={today} onChange={(e) => setAckBy(e.target.value)} /></Field>
        <Field id="hd-review" label="Expiry Or Review Date (Optional)"><Input id="hd-review" type="date" value={reviewOn} min={today} onChange={(e) => setReviewOn(e.target.value)} /></Field>
      </div>
      {!contract ? (
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold text-foreground">Who Receives It ({picked.size} Chosen)</legend>
          <p className={HINT}>Active people only. Nobody is chosen for you.{doc ? " People on the current version are not carried over unless you choose them." : ""}</p>
          {doc && doc.current.rows.length ? <Button type="button" variant="outline" size="sm" onClick={() => setPicked(new Set(doc.current.rows.map((r) => r.assignment.employee_id).filter((id) => people.some((p) => p.id === id))))}>Choose The People On Version {doc.current.version.version_label}</Button> : null}
          <PeoplePicker id="hd-p" people={people} picked={picked} onChange={setPicked} />
        </fieldset>
      ) : null}
      {shown && problems.length ? <ul role="alert" className="list-disc space-y-0.5 pl-5 text-sm text-destructive">{problems.map((p) => <li key={p}>{p}</li>)}</ul> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit">Review Before Issuing</Button>
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
      </div>
    </form>
  );
}

function AddPeoplePanel({ tenantId, doc, people, onClose }: { tenantId: string; doc: RegisterDocument; people: Person[]; onClose: () => void }) {
  const qc = useQueryClient();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const have = new Set(doc.current.rows.map((r) => r.assignment.employee_id));
  const rest = people.filter((p) => !have.has(p.id));
  const add = useMutation({
    mutationFn: () => addHrDocumentRecipients(tenantId, doc.current.version.version_id, [...picked]),
    onSuccess: () => { toast.success("Added. It is waiting for them in My Space."); onClose(); },
    onError: (e) => toast.error(friendlyError(e)),
    onSettled: () => { void qc.invalidateQueries({ queryKey: hrRegisterKey(tenantId) }); void qc.invalidateQueries({ queryKey: ["tenant", tenantId, "space"] }); },
  });
  return (
    <div role="group" aria-label={`Add people to ${doc.title}`} className="mt-3 space-y-3 rounded-md border border-border p-3">
      <p className="text-sm font-semibold text-foreground">Add people to version {doc.current.version.version_label}</p>
      <PeoplePicker id={`add-${doc.document_id}`} people={rest} picked={picked} onChange={setPicked} />
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" disabled={picked.size === 0 || add.isPending} onClick={() => add.mutate()}>{add.isPending ? "Adding…" : `Add ${picked.size} ${picked.size === 1 ? "person" : "people"}`}</Button>
        <Button type="button" size="sm" variant="outline" onClick={onClose}>Cancel</Button>
      </div>
    </div>
  );
}

function VersionPeople({ title, rv }: { title: string; rv: RegisterVersion }) {
  if (rv.rows.length === 0) return <p className={HINT}>Nobody was assigned this version.</p>;
  return (
    <ul aria-label={`${title} version ${rv.version.version_label}`} className="divide-y divide-border">
      {rv.rows.map(({ assignment: a, state }) => (
        <li key={a.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 py-2 text-sm">
          <span className="min-w-0 truncate font-medium text-foreground">{a.full_name}{!a.active ? <span className="font-normal text-muted-foreground"> · inactive</span> : !a.linked ? <span className="font-normal text-muted-foreground"> · no login yet</span> : null}</span>
          <AckBadge state={state} />
          <span className={`col-span-2 ${HINT}`}>{a.acknowledged_at ? <>Acknowledged <span className="font-mono">{stampGB(a.acknowledged_at)}</span></> : <>Assigned <span className="font-mono">{stampGB(a.assigned_at)}</span>, not acknowledged</>}</span>
        </li>
      ))}
    </ul>
  );
}

const REVIEW_TEXT = { expired: "Expiry or review date passed", due: "Expiry or review within 30 days" } as const;

/** The HR register for Owner/Admins: who has and has not acknowledged each version, with in-app reminders. No emails are sent. */
export function HrDocumentsRegister({ tenantId, today }: { tenantId: string; today: string }) {
  const reg = useQuery(hrRegisterQuery(tenantId));
  const employees = useQuery(employeesQuery(tenantId));
  const [issuing, setIssuing] = useState<{ doc: RegisterDocument | null; n: number } | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const people: Person[] = (employees.data ?? []).filter((e) => e.active);
  return (
    <div className="space-y-5">
      {issuing ? <IssuePanel key={issuing.n} tenantId={tenantId} today={today} doc={issuing.doc} people={people} onClose={() => setIssuing(null)} />
        : <Button type="button" disabled={employees.data === undefined} onClick={() => setIssuing({ doc: null, n: Date.now() })}><FilePlus2 className="size-4" aria-hidden /> Issue A Document</Button>}
      <Load q={reg} what="The documents register">{(data) => {
        const docs = registerDocuments(data, today);
        const totals = registerTotals(docs);
        const reminders = registerReminders(docs);
        const figures: [string, number][] = [["Pending", totals.pending], ["Overdue", totals.overdue], ["Acknowledged", totals.acknowledged], ["Expired", totals.expired], ["Due in 30 days", totals.due]];
        return (
          <>
            <section aria-label="Acknowledgement totals" className={CARD}>
              <dl className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                {figures.map(([l, n]) => <div key={l}><dt className={HINT}>{l}</dt><dd className="font-display text-2xl font-bold text-foreground">{n}</dd></div>)}
              </dl>
              <p className={`mt-2 ${HINT}`}>Current versions only. Pending, overdue and acknowledged count people; expired and due in 30 days count documents by their expiry or review date.</p>
            </section>
            <section aria-label="Needs attention" className={CARD}>
              <h2 className="font-display text-xl font-bold text-foreground">Needs Attention</h2>
              {reminders.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">Nothing is overdue, expired or due within 30 days.</p> : (
                <ul className="mt-2 space-y-1.5">
                  {reminders.map((r) => <li key={r.key} className={`grid grid-cols-[auto_minmax(0,1fr)] gap-2 text-sm ${r.tone === "overdue" ? "text-destructive" : "text-warning-foreground"}`}><AlertTriangle className="mt-0.5 size-4" aria-hidden /> <span>{r.text}</span></li>)}
                </ul>
              )}
              <p className={`mt-2 ${HINT}`}>These reminders appear here only. No emails or messages are sent.</p>
            </section>
            {docs.length === 0 ? <Empty>No documents have been issued yet.</Empty> : docs.map((d) => {
              const v = d.current.version; const c = d.current.counts;
              return (
                <article key={d.document_id} aria-label={d.title} className={CARD}>
                  <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
                    <div className="min-w-0">
                      <h2 className="break-words font-display text-xl font-bold text-foreground">{d.title}</h2>
                      <p className="text-sm text-muted-foreground">{kindLabel(d.kind)} · current version {v.version_label} · issued <span className="font-mono">{stampGB(v.issued_at)}</span>{v.issued_by_name ? ` by ${v.issued_by_name}` : ""}</p>
                      <p className="text-sm text-muted-foreground">
                        {v.acknowledge_by ? <>Acknowledge by <span className="font-mono">{formatDateGB(v.acknowledge_by)}</span></> : "No acknowledge-by date"} · {v.review_on ? <>expiry or review <span className="font-mono">{formatDateGB(v.review_on)}</span></> : "no expiry or review date"}
                        {d.review === "expired" || d.review === "due" ? <span className={`ml-2 rounded-full px-2 py-0.5 text-xs font-semibold ${d.review === "expired" ? "bg-destructive/10 text-destructive" : "bg-warning-surface text-warning-foreground"}`}>{REVIEW_TEXT[d.review]}</span> : null}
                      </p>
                      <p className="mt-1 text-sm font-medium text-foreground">{c.acknowledged} acknowledged · {c.pending} pending · {c.overdue} overdue</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button type="button" variant="outline" size="sm" disabled={!v.path} onClick={() => void openIssuedPdf(v)}><Download className="size-4" aria-hidden /> Open PDF</Button>
                      {d.kind !== "contract" ? <Button type="button" variant="outline" size="sm" onClick={() => setAdding(adding === d.document_id ? null : d.document_id)}><UserPlus className="size-4" aria-hidden /> Add People</Button> : null}
                      <Button type="button" variant="outline" size="sm" onClick={() => { setIssuing({ doc: d, n: Date.now() }); window.scrollTo({ top: 0 }); }}>Issue New Version</Button>
                    </div>
                  </div>
                  {adding === d.document_id ? <AddPeoplePanel tenantId={tenantId} doc={d} people={people} onClose={() => setAdding(null)} /> : null}
                  <div className="mt-3"><VersionPeople title={d.title} rv={d.current} /></div>
                  {d.earlier.length ? (
                    <details className="mt-3 rounded-md border border-border p-3">
                      <summary className="cursor-pointer text-sm font-semibold text-foreground">Earlier Versions ({d.earlier.length})</summary>
                      {d.earlier.map((e) => (
                        <div key={e.version.version_id} className="mt-3">
                          <p className="text-sm font-medium text-foreground">Version {e.version.version_label} · issued <span className="font-mono">{stampGB(e.version.issued_at)}</span> <button type="button" className={`${LINK} ml-2`} disabled={!e.version.path} onClick={() => void openIssuedPdf(e.version)}>Open PDF</button></p>
                          <VersionPeople title={d.title} rv={e} />
                        </div>
                      ))}
                    </details>
                  ) : null}
                </article>
              );
            })}
          </>
        );
      }}</Load>
    </div>
  );
}
