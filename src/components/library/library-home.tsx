import { Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Download, FilePlus2, Search } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { friendlyError } from "@/lib/db-errors";
import { CLASSIFICATIONS, classificationLabel, isBrowsable, isMine, libraryTabs, matches, parseSections, registerCsv, reviewFlag, revLabel, sectionsText, STATUS_LABEL, TAB_LABEL, waitingOn, type DocRow, type LibraryTab, type LibraryType, type Overview } from "@/lib/domain/library";
import { ERC_LIBRARY_TENANT, EROP_0001, EROP_0001_TITLE } from "@/lib/domain/library-erc";
import { createDocument, libraryKey, libraryOverviewQuery, libraryRpc, saveBlob } from "@/lib/library-data";
import { cn } from "@/lib/utils";

const uk = (d: string | null | undefined) => (d ? d.split("-").reverse().join("/") : "—");
const ALL = "all";
const CLASS_TONE: Record<string, string> = { public: "border-border", internal: "border-primary/40 text-primary", confidential: "border-warning/60 text-warning-foreground", restricted: "border-destructive/50 text-destructive" };
export function ClassBadge({ value }: { value: string }) { return <Badge variant="outline" className={cn("shrink-0", CLASS_TONE[value])}>{classificationLabel(value)}</Badge>; }

export function LibraryHome({ tenantId, tab, onTab }: { tenantId: string; tab: string | undefined; onTab: (t: LibraryTab) => void }) {
  const overview = useQuery(libraryOverviewQuery(tenantId));
  if (overview.isPending) return <p className="text-sm text-muted-foreground">Opening The Library…</p>;
  if (overview.isError) return (
    <div role="alert" className="max-w-xl rounded-lg border border-border bg-card p-5">
      <h1 className="font-display text-lg font-bold text-foreground">The Library Didn't Load</h1>
      <p className="mt-1.5 text-sm text-muted-foreground">{friendlyError(overview.error)}</p>
      <Button variant="outline" className="mt-4 h-11" onClick={() => void overview.refetch()}>Try Again</Button>
    </div>
  );
  const o = overview.data, tabs = libraryTabs(o), on = tabs.includes(tab as LibraryTab) ? (tab as LibraryTab) : "browse";
  const waiting = o.documents.filter((d) => (waitingOn(d, o.admin) && waitingOn(d, o.admin) !== "Finish Draft") || d.must_acknowledge || reviewFlag(d, o)).length;
  return (
    <>
      <PageHeader title="Library" description="Controlled documents for this business. You see current approved documents you are permitted to read, plus anything you are working on." />
      <div role="tablist" aria-label="Library sections" className="mb-5 flex gap-1 overflow-x-auto border-b border-border">
        {tabs.map((t) => (
          <button key={t} role="tab" type="button" aria-selected={on === t} onClick={() => onTab(t)}
            className={cn("inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 border-transparent px-3 font-display text-sm font-semibold text-muted-foreground outline-hidden hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring", on === t && "border-primary text-foreground")}>
            {TAB_LABEL[t]}{t === "approvals" && waiting > 0 ? <span className="rounded-full bg-primary px-1.5 text-[11px] font-bold leading-[18px] text-primary-foreground">{waiting}</span> : null}
          </button>
        ))}
      </div>
      <div role="tabpanel" aria-label={TAB_LABEL[on]}>
        {on === "browse" ? <Browse tenantId={tenantId} o={o} /> : null}
        {on === "create" ? <Create tenantId={tenantId} o={o} /> : null}
        {on === "mine" ? <DocTable tenantId={tenantId} o={o} docs={o.documents.filter(isMine)} empty="You are not the owner, author, reviewer or approver of any active document." mode="mine" /> : null}
        {on === "approvals" ? <Approvals tenantId={tenantId} o={o} /> : null}
        {on === "register" ? <Register tenantId={tenantId} o={o} /> : null}
        {on === "archive" ? <DocTable tenantId={tenantId} o={o} docs={o.documents.filter((d) => d.state !== "active")} empty="Nothing has been withdrawn or archived." mode="archive" /> : null}
        {on === "settings" && o.admin ? <Settings tenantId={tenantId} o={o} /> : null}
      </div>
    </>
  );
}

function Filters({ o, q, setQ, type, setType, cls, setCls }: { o: Overview; q: string; setQ: (v: string) => void; type: string; setType: (v: string) => void; cls?: string; setCls?: (v: string) => void }) {
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2">
      <div className="relative min-w-0 flex-1 sm:max-w-md"><Search className="absolute left-3 top-3.5 size-4 text-muted-foreground" aria-hidden />
        <Input className="h-11 pl-9" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search The Library" placeholder="Search reference, title, owner or clause…" /></div>
      <Select value={type || ALL} onValueChange={(v) => setType(v === ALL ? "" : v)}>
        <SelectTrigger className="h-11 w-full sm:w-64" aria-label="Document Type"><SelectValue /></SelectTrigger>
        <SelectContent><SelectItem value={ALL}>All Document Types</SelectItem>{o.types.filter((t) => t.active).map((t) => <SelectItem key={t.id} value={t.id}>{o.settings.prefix}{t.code} {t.name}</SelectItem>)}</SelectContent>
      </Select>
      {setCls ? (
        <Select value={cls || ALL} onValueChange={(v) => setCls(v === ALL ? "" : v)}>
          <SelectTrigger className="h-11 w-full sm:w-48" aria-label="Classification"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value={ALL}>All Classifications</SelectItem>{CLASSIFICATIONS.map((c) => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}</SelectContent>
        </Select>
      ) : null}
    </div>
  );
}

function DocTable({ tenantId, o, docs, empty, mode }: { tenantId: string; o: Overview; docs: DocRow[]; empty: string; mode: "browse" | "mine" | "register" | "archive" }) {
  if (!docs.length) return <p className="rounded-lg border border-dashed border-border p-6 text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul aria-label="Documents" className="divide-y divide-border rounded-lg border border-border bg-card">
      {docs.map((d) => {
        const wait = waitingOn(d, o.admin), flag = reviewFlag(d, o);
        return (
          <li key={d.id}>
            <Link to="/t/$tenantId/library" params={{ tenantId }} search={{ doc: d.id }} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 outline-hidden hover:bg-muted/50 focus-visible:bg-muted/50">
              <span className="min-w-0">
                <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1"><span className="font-mono text-xs font-semibold text-primary">{d.reference}</span><span className="min-w-0 break-words font-medium text-foreground">{d.title}</span></span>
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  {d.type_name} · {d.current ? `Rev ${revLabel(d.current.rev_no)} issued ${uk(d.current.issued_on)}` : "Not yet released"}
                  {mode !== "browse" && d.working ? ` · Rev ${revLabel(d.working.rev_no)} ${STATUS_LABEL[d.working.status]}` : ""}
                  {mode !== "browse" && d.review_due ? ` · Review ${uk(d.review_due)}` : ""}
                  {mode === "archive" ? ` · ${d.state === "withdrawn" ? "Withdrawn" : "Archived"}${d.retention_review_on ? ` · Retention review ${uk(d.retention_review_on)}` : ""}` : ""}
                  {mode === "mine" && d.roles.length ? ` · You: ${d.roles.join(", ")}` : ""}
                </span>
              </span>
              <span className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center">
                {d.must_acknowledge ? <Badge>Read And Acknowledge</Badge> : null}
                {mode !== "browse" && wait ? <Badge variant="secondary">{wait}</Badge> : null}
                {mode !== "browse" && flag ? <Badge variant="outline" className="border-warning/60 text-warning-foreground">{flag === "due" ? "Review Due Soon" : flag === "overdue" ? "Review Overdue" : "Review Overdue, Escalated"}</Badge> : null}
                <ClassBadge value={d.classification} />
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function Browse({ tenantId, o }: { tenantId: string; o: Overview }) {
  const [q, setQ] = useState(""), [type, setType] = useState("");
  const docs = o.documents.filter(isBrowsable).filter((d) => matches(d, q, type));
  return (
    <>
      <Filters o={o} q={q} setQ={setQ} type={type} setType={setType} />
      <DocTable tenantId={tenantId} o={o} docs={docs} mode="browse" empty={o.documents.some(isBrowsable) ? "No current document matches that search." : "No documents have been published yet."} />
      <section aria-label="Kept In Their Own Place" className="mt-6 rounded-lg border border-border bg-card p-4">
        <h2 className="font-display text-base font-bold text-foreground">Kept In Their Own Place</h2>
        <p className="mt-1 text-sm text-muted-foreground">These stay in the part of the OS that protects them. The Library links to them and never copies them.</p>
        <ul className="mt-3 grid gap-2 sm:grid-cols-3">
          <li><Link to="/t/$tenantId/people/absence" params={{ tenantId }} className="block rounded-md border border-border p-3 text-sm outline-hidden hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring"><span className="font-medium text-primary">Leave Policy</span><span className="mt-0.5 block text-xs text-muted-foreground">The single released policy, under Leave &amp; Absence.</span></Link></li>
          <li><Link to="/t/$tenantId/people/me" params={{ tenantId }} className="block rounded-md border border-border p-3 text-sm outline-hidden hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring"><span className="font-medium text-primary">Your HR Documents</span><span className="mt-0.5 block text-xs text-muted-foreground">Issued documents and acknowledgements, in My Space.</span></Link></li>
          <li><Link to="/t/$tenantId/projects" params={{ tenantId }} className="block rounded-md border border-border p-3 text-sm outline-hidden hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring"><span className="font-medium text-primary">Project Records</span><span className="mt-0.5 block text-xs text-muted-foreground">Registers, files and SharePoint folder links, with each project.</span></Link></li>
        </ul>
      </section>
    </>
  );
}

function Create({ tenantId, o }: { tenantId: string; o: Overview }) {
  const navigate = useNavigate(), qc = useQueryClient();
  const types = o.types.filter((t) => t.active);
  const [type, setType] = useState(types[0]?.id ?? ""), [title, setTitle] = useState(""), [cls, setCls] = useState("internal");
  const [request] = useState(() => crypto.randomUUID()), [seedRequest] = useState(() => crypto.randomUUID());
  const chosen = types.find((t) => t.id === type);
  const done = async (id: string) => { await qc.invalidateQueries({ queryKey: libraryKey(tenantId) }); void navigate({ to: "/t/$tenantId/library", params: { tenantId }, search: { doc: id } }); };
  const create = useMutation({ mutationFn: () => createDocument(tenantId, type, title.trim(), cls, null, request), onSuccess: (r) => { toast.success(`${r.reference} created as a draft`); void done(r.id); }, onError: (e) => toast.error(friendlyError(e)) });
  const op = types.find((t) => t.code === "OP");
  const seed = useMutation({ mutationFn: () => createDocument(tenantId, op!.id, EROP_0001_TITLE, "internal", EROP_0001, seedRequest), onSuccess: (r) => { toast.success(`${r.reference} created as a draft for your review`); void done(r.id); }, onError: (e) => toast.error(friendlyError(e)) });
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <form className="rounded-lg border border-border bg-card p-5" onSubmit={(e) => { e.preventDefault(); if (title.trim().length >= 3 && type) create.mutate(); }}>
        <h2 className="font-display text-lg font-bold text-foreground">New Controlled Document</h2>
        <p className="mt-1 text-sm text-muted-foreground">It starts as a private draft at revision 01 with the next reference for its type. Nothing is visible to others until it is approved and published.</p>
        <div className="mt-4 space-y-4">
          <div className="space-y-1.5"><Label htmlFor="lib-type">Document Type</Label>
            <Select value={type} onValueChange={setType}><SelectTrigger id="lib-type" className="h-11"><SelectValue /></SelectTrigger>
              <SelectContent>{types.map((t) => <SelectItem key={t.id} value={t.id}>{o.settings.prefix}{t.code} {t.name}</SelectItem>)}</SelectContent></Select></div>
          <div className="space-y-1.5"><Label htmlFor="lib-title">Title</Label><Input id="lib-title" className="h-11" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} /></div>
          <div className="space-y-1.5"><Label htmlFor="lib-class">Classification</Label>
            <Select value={cls} onValueChange={setCls}><SelectTrigger id="lib-class" className="h-11"><SelectValue /></SelectTrigger>
              <SelectContent>{CLASSIFICATIONS.map((c) => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}</SelectContent></Select>
            <p className="text-xs text-muted-foreground">{CLASSIFICATIONS.find((c) => c.value === cls)?.about}</p></div>
        </div>
        <Button type="submit" className="mt-5 h-11" disabled={create.isPending || title.trim().length < 3 || !type}><FilePlus2 aria-hidden /> Create Draft</Button>
      </form>
      <aside className="space-y-4">
        {chosen ? (
          <div className="rounded-lg border border-border bg-card p-4">
            <h3 className="font-display text-sm font-bold text-foreground">{chosen.name} Template</h3>
            <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-foreground">{chosen.sections.map((s) => <li key={s.heading}>{s.heading}{s.hint ? <span className="block text-xs text-muted-foreground">{s.hint}</span> : null}</li>)}</ol>
          </div>
        ) : null}
        {o.admin && tenantId === ERC_LIBRARY_TENANT && op && !op.used ? (
          <div className="rounded-lg border border-primary/30 bg-primary/5 p-4">
            <h3 className="font-display text-sm font-bold text-foreground">{o.settings.prefix}OP-0001 Document Control Procedure</h3>
            <p className="mt-1 text-sm text-muted-foreground">A prewritten procedure for how this Library is run. It is created as a draft for you to review and edit; it is not published.</p>
            <Button type="button" variant="outline" className="mt-3 h-11" disabled={seed.isPending} onClick={() => seed.mutate()}>Create The Draft Procedure</Button>
          </div>
        ) : null}
      </aside>
    </div>
  );
}

function Approvals({ tenantId, o }: { tenantId: string; o: Overview }) {
  const steps = o.documents.filter((d) => { const w = waitingOn(d, o.admin); return w && w !== "Finish Draft"; });
  const acks = o.documents.filter((d) => d.must_acknowledge), reviews = o.documents.filter((d) => reviewFlag(d, o));
  const block = (title: string, docs: DocRow[], empty: string) => (
    <section aria-label={title} className="mb-6"><h2 className="mb-2 font-display text-base font-bold text-foreground">{title}</h2><DocTable tenantId={tenantId} o={o} docs={docs} empty={empty} mode="mine" /></section>
  );
  return (
    <>
      {block("Waiting For Your Decision", steps, "Nothing is waiting for your review, approval or publication.")}
      {block("To Read And Acknowledge", acks, "You have nothing to acknowledge.")}
      {block("Periodic Reviews", reviews, "No reviews are due.")}
    </>
  );
}

function Register({ tenantId, o }: { tenantId: string; o: Overview }) {
  const [q, setQ] = useState(""), [type, setType] = useState(""), [cls, setCls] = useState("");
  const docs = o.documents.filter((d) => matches(d, q, type, cls));
  return (
    <>
      <Filters o={o} q={q} setQ={setQ} type={type} setType={setType} cls={cls} setCls={setCls} />
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">Showing {docs.length} of {o.documents.length} documents you can see.</p>
        <Button type="button" variant="outline" className="h-11" disabled={!docs.length} onClick={() => saveBlob(new Blob(["\ufeff", registerCsv(docs)], { type: "text/csv;charset=utf-8" }), `document-register-${o.today}.csv`)}><Download aria-hidden /> Export Register (CSV)</Button>
      </div>
      <DocTable tenantId={tenantId} o={o} docs={docs} mode="register" empty="No document matches those filters." />
    </>
  );
}

function Settings({ tenantId, o }: { tenantId: string; o: Overview }) {
  const qc = useQueryClient(), s = o.settings;
  const [prefix, setPrefix] = useState(s.prefix), [creators, setCreators] = useState<string>(s.creators), [allow, setAllow] = useState(s.allow_author_approval);
  const [remind, setRemind] = useState(String(s.reminder_days)), [escalate, setEscalate] = useState(String(s.escalation_days));
  const [editing, setEditing] = useState<LibraryType | "new" | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: libraryKey(tenantId) });
  const save = useMutation({
    mutationFn: () => libraryRpc("library_settings_save", { _tenant: tenantId, _version: s.version, _prefix: prefix.trim().toUpperCase(), _creators: creators, _allow: allow, _reminder: Number(remind), _escalation: Number(escalate) }),
    onSuccess: () => { toast.success("Library settings saved"); void refresh(); }, onError: (e) => toast.error(friendlyError(e)),
  });
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <form className="rounded-lg border border-border bg-card p-5" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <h2 className="font-display text-lg font-bold text-foreground">Library Settings</h2>
        <div className="mt-4 space-y-4">
          <div className="space-y-1.5"><Label htmlFor="lib-prefix">Reference Prefix</Label><Input id="lib-prefix" className="h-11 w-32 font-mono uppercase" value={prefix} maxLength={4} onChange={(e) => setPrefix(e.target.value)} />
            <p className="text-xs text-muted-foreground">Two to four capital letters. New documents use it, for example {prefix.toUpperCase() || "ER"}PN-0001. References already given never change.</p></div>
          <div className="space-y-1.5"><Label htmlFor="lib-creators">Who May Create Documents</Label>
            <Select value={creators} onValueChange={setCreators}><SelectTrigger id="lib-creators" className="h-11"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="admins">Owner/Admins Only</SelectItem><SelectItem value="managers">Owner/Admins And Resource Managers</SelectItem><SelectItem value="everyone">Every Active Member</SelectItem></SelectContent></Select></div>
          <div className="flex items-start gap-3"><Switch id="lib-allow" checked={allow} onCheckedChange={setAllow} /><div><Label htmlFor="lib-allow">Allow An Author To Approve Their Own Document</Label><p className="text-xs text-muted-foreground">Off by default so approval is independent. Changing it is recorded in the audit trail.</p></div></div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label htmlFor="lib-remind">Remind Owner (Days Before Review)</Label><Input id="lib-remind" className="h-11" inputMode="numeric" value={remind} onChange={(e) => setRemind(e.target.value)} /></div>
            <div className="space-y-1.5"><Label htmlFor="lib-escalate">Escalate To Owner/Admins (Days Overdue)</Label><Input id="lib-escalate" className="h-11" inputMode="numeric" value={escalate} onChange={(e) => setEscalate(e.target.value)} /></div>
          </div>
        </div>
        <Button type="submit" className="mt-5 h-11" disabled={save.isPending}>Save Library Settings</Button>
      </form>
      <section aria-label="Document Types" className="rounded-lg border border-border bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-display text-lg font-bold text-foreground">Document Types</h2><Button type="button" variant="outline" className="h-10" onClick={() => setEditing("new")}>Add Type</Button></div>
        <ul className="mt-3 divide-y divide-border">
          {o.types.map((t) => (
            <li key={t.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 py-2 text-sm">
              <span className="min-w-0"><span className="font-mono text-xs font-semibold text-primary">{s.prefix}{t.code}</span> <span className="text-foreground">{t.name}</span>
                <span className="block text-xs text-muted-foreground">{t.sections.length} sections · review every {t.review_months} months · retention review after {t.retention_years} years{t.active ? "" : " · not in use"}</span></span>
              <Button type="button" variant="ghost" className="h-10" onClick={() => setEditing(t)}>Edit<span className="sr-only"> {t.name}</span></Button>
            </li>
          ))}
        </ul>
        {editing ? <TypeForm key={editing === "new" ? "new" : editing.id} tenantId={tenantId} type={editing === "new" ? null : editing} onDone={() => { setEditing(null); void refresh(); }} /> : null}
      </section>
    </div>
  );
}

function TypeForm({ tenantId, type, onDone }: { tenantId: string; type: LibraryType | null; onDone: () => void }) {
  const [code, setCode] = useState(type?.code ?? ""), [name, setName] = useState(type?.name ?? ""), [sections, setSections] = useState(type ? sectionsText(type.sections) : "Purpose | Why this document exists\nScope | What it applies to\nContent | The detail");
  const [months, setMonths] = useState(String(type?.review_months ?? 12)), [years, setYears] = useState(String(type?.retention_years ?? 7)), [active, setActive] = useState(type?.active ?? true);
  const save = useMutation({
    mutationFn: () => libraryRpc("library_type_save", { _tenant: tenantId, _id: type?.id ?? null, _code: code.trim().toUpperCase(), _name: name.trim(), _sections: parseSections(sections), _review_months: Number(months), _retention_years: Number(years), _active: active, _external: type?.external ?? false }),
    onSuccess: () => { toast.success("Document type saved"); onDone(); }, onError: (e) => toast.error(friendlyError(e)),
  });
  return (
    <form aria-label={type ? `Edit ${type.name}` : "Add Document Type"} className="mt-4 space-y-3 rounded-md border border-border bg-muted/30 p-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <div className="grid grid-cols-[6rem_minmax(0,1fr)] gap-3">
        <div className="space-y-1.5"><Label htmlFor="type-code">Code</Label><Input id="type-code" className="h-11 font-mono uppercase" value={code} maxLength={3} disabled={!!type?.used} onChange={(e) => setCode(e.target.value)} /></div>
        <div className="space-y-1.5"><Label htmlFor="type-name">Name</Label><Input id="type-name" className="h-11" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></div>
      </div>
      {type?.used ? <p className="text-xs text-muted-foreground">The code is fixed because documents already use it.</p> : null}
      <div className="space-y-1.5"><Label htmlFor="type-sections">Section Template</Label><Textarea id="type-sections" rows={7} value={sections} onChange={(e) => setSections(e.target.value)} /><p className="text-xs text-muted-foreground">One section per line: Heading | guidance for the author. New documents of this type start from it.</p></div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5"><Label htmlFor="type-months">Review Every (Months)</Label><Input id="type-months" className="h-11" inputMode="numeric" value={months} onChange={(e) => setMonths(e.target.value)} /></div>
        <div className="space-y-1.5"><Label htmlFor="type-years">Retention Review After (Years)</Label><Input id="type-years" className="h-11" inputMode="numeric" value={years} onChange={(e) => setYears(e.target.value)} /></div>
      </div>
      <div className="flex items-center gap-3"><Switch id="type-active" checked={active} onCheckedChange={setActive} /><Label htmlFor="type-active">In Use For New Documents</Label></div>
      <div className="flex gap-2"><Button type="submit" className="h-11" disabled={save.isPending}>Save Type</Button><Button type="button" variant="outline" className="h-11" onClick={onDone}>Cancel</Button></div>
    </form>
  );
}

