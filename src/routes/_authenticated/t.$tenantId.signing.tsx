import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { NotPermitted } from "@/components/app/not-permitted";
import { PageHeader } from "@/components/app/page-header";
import { RequireModule } from "@/components/app/require-module";
import { StatusBadge } from "@/components/app/status-badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { friendlyError } from "@/lib/db-errors";
import { formatDateGB, formatTimestamp, todayIn } from "@/lib/domain/dates";
import { canSeeOpportunities } from "@/lib/domain/navigation";
import { isOpenStage } from "@/lib/domain/opportunities";
import { can } from "@/lib/domain/permissions";
import {
  PO_LABEL, STATUS_LABEL, appointmentHold, formatPence, readyToStart, signatureLabel, signingFlags, signingSummary, type FinalCopy, type PoState, type Signing, type SigningStatus,
} from "@/lib/domain/signing";
import { onboardingsQuery } from "@/lib/onboarding-data";
import { opportunitiesQuery } from "@/lib/opportunities-data";
import {
  EVENT_LABEL, SIGNED_BUCKET, archiveSignedCopy, closeSigning, decideSigning, finalCopiesQuery, recordIssue, setDocusignEnabled, setPo, setReminder, signedFileUrl, signingEventsQuery, signingKey,
  signingsQuery, startSigning,
} from "@/lib/signing-data";
import { checkDocusign, docusignState, sendWithDocusign, voidDocusign } from "@/lib/signing.functions";
import { useTenant } from "@/lib/use-tenant";

export const Route = createFileRoute("/_authenticated/t/$tenantId/signing")({
  // Opened from one enquiry, the page shows that enquiry's copies only and leads back to it.
  validateSearch: (search: Record<string, unknown>): { for?: string } => (typeof search["for"] === "string" && /^[0-9a-f-]{36}$/i.test(search["for"]) ? { for: search["for"] } : {}),
  head: () => ({
    meta: [
      { title: "Proposal approval and signing — Emerald Rock OS" },
      { name: "description", content: "Approve final proposal copies internally, record their issue, archive signed copies and see what is outstanding before an appointment is confirmed." },
      { property: "og:title", content: "Proposal approval and signing — Emerald Rock OS" },
      { property: "og:description", content: "Approve final proposal copies internally, record their issue, archive signed copies and see what is outstanding before an appointment is confirmed." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: () => (
    <RequireModule module="commercial">
      <SigningPage />
    </RequireModule>
  ),
});

const TONE: Record<SigningStatus, "ok" | "pending" | "paused" | "off"> = { review: "paused", revise: "off", approved: "pending", issued: "pending", signed: "ok", declined: "off", withdrawn: "off", superseded: "off" };
type Mode = "approve" | "revise" | "issue" | "reminder" | "po" | "declined" | "withdrawn" | "archive" | "send" | "void" | "history";
type Doing = { mode: "start"; copy: FinalCopy } | { mode: Mode; signing: Signing };
const day = (d: string | null) => (d ? formatDateGB(d) : "");

function SigningPage() {
  const { ctx, tenantId } = useTenant();
  const allowed = canSeeOpportunities(ctx.access);
  const only = Route.useSearch().for;
  const qc = useQueryClient();
  const signings = useQuery({ ...signingsQuery(tenantId), enabled: allowed });
  const copies = useQuery({ ...finalCopiesQuery(tenantId), enabled: allowed });
  const opps = useQuery({ ...opportunitiesQuery(tenantId), enabled: allowed });
  const stateFn = useServerFn(docusignState);
  const ds = useQuery({ queryKey: [...signingKey(tenantId), "docusign"], queryFn: () => stateFn({ data: { tenantId } }), enabled: allowed, staleTime: 0, gcTime: 0 });
  const check = useServerFn(checkDocusign);
  const [doing, setDoing] = useState<Doing | null>(null);
  const timezone = ctx.tenant?.timezone ?? "Europe/London";
  const today = todayIn(timezone);
  const isAdmin = ctx.access ? can(ctx.access, "tenant.settings.manage") : false;
  const refresh = () => qc.invalidateQueries({ queryKey: ["tenant", tenantId] });
  const every = signings.data ?? [];
  const list = only ? every.filter((x) => x.opportunity_id === only) : every;
  const enquiry = only ? (opps.data ?? []).find((x) => x.id === only) ?? null : null;
  const summary = useMemo(() => signingSummary(list, today), [list, today]);
  const open = useMemo(() => new Set((opps.data ?? []).filter((o) => isOpenStage(o.stage)).map((o) => o.id)), [opps.data]);
  const ready = useMemo(() => readyToStart(copies.data ?? [], every, open).filter((c) => !only || c.opportunity_id === only), [copies.data, every, open, only]);
  const docusignOn = !!ds.data && ds.data.missing.length === 0 && ds.data.enabled;
  const toggle = useMutation({ mutationFn: (on: boolean) => setDocusignEnabled(tenantId, on), onSuccess: () => void refresh(), onError: (e) => toast.error(friendlyError(e)) });
  const sync = useMutation({
    mutationFn: (s: Signing) => check({ data: { tenantId, signingId: s.id } }),
    onSuccess: (r) => { if (r.ok) toast.success(r.status === "signed" ? "Signed in DocuSign DEMO. The files are stored, labelled as a test." : r.status === "issued" ? "Still waiting for the signature." : "Status updated."); else toast.error(r.message); void refresh(); },
    onError: () => toast.error("DocuSign couldn't be checked. Try again."),
  });
  const openFile = async (bucket: "proposals" | typeof SIGNED_BUCKET, path: string, name: string) => { try { window.location.assign(await signedFileUrl(bucket, path, name)); } catch (e) { toast.error(friendlyError(e)); } };

  if (!allowed) {
    return <NotPermitted title="Proposal Signing Is For Owner/Admins">Proposals show fees, so approval and signing are only available to an Owner/Admin, while Clients &amp; Projects is switched on.</NotPermitted>;
  }
  const error = signings.error ?? copies.error ?? opps.error;
  const stats: [string, string, string][] = [
    ["Outstanding", String(summary.outstanding), summary.outstanding ? `${formatPence(summary.outstandingPence)}${summary.unvalued ? `, ${summary.unvalued} without a value` : ""}` : "Nothing waiting"],
    ["Internal review", String(summary.toReview), `${summary.toIssue} approved, not yet issued`],
    ["Out for signature", String(summary.out), `${summary.remindersDue} reminder${summary.remindersDue === 1 ? "" : "s"} due, ${summary.expired} past validity`],
    ["Signed", String(summary.signed), `${summary.poAwaited} with a purchase order awaited or unknown`],
  ];
  return (
    <div className="max-w-5xl">
      <PageHeader title="Proposal Approval And Signing" breadcrumb={only ? <Link to="/t/$tenantId/opportunities/$opportunityId" params={{ tenantId, opportunityId: only }} className="hover:underline">← Back To The Enquiry</Link> : <Link to="/t/$tenantId/projects" params={{ tenantId }} className="hover:underline">Project Register</Link>}
        description="Each final proposal copy is approved internally, issued to the client's authorised signer and kept with its signed copy. Nothing here sends anything unless you explicitly send through DocuSign, and nothing activates a project." />
      {error ? <p role="alert" className="mb-3 text-sm text-destructive">{friendlyError(error)}</p> : null}
      {only ? <p role="status" className="mb-3 rounded-md border bg-card px-3 py-2 text-sm text-foreground">Showing {enquiry ? <span className="font-medium">{enquiry.reference ? `${enquiry.reference} · ` : ""}{enquiry.title}</span> : "one enquiry"} only. <Link to="/t/$tenantId/signing" params={{ tenantId }} className="font-medium underline underline-offset-4">Show every proposal</Link></p> : null}
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Signing summary">
        {stats.map(([label, value, note]) => (
          <div key={label} className="rounded-lg border bg-card p-3"><dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</dt><dd className="mt-1 font-display text-2xl font-bold tabular-nums text-foreground">{value}</dd><dd className="text-xs text-muted-foreground">{note}</dd></div>
        ))}
      </dl>

      <section aria-labelledby="sg-ready" className="mt-6">
        <h2 id="sg-ready" className="text-base font-semibold text-foreground">Final Copies Ready To Put Forward</h2>
        {copies.isPending || opps.isPending ? <p className="mt-2 text-sm text-muted-foreground">Loading final copies…</p> : ready.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">None. Only the newest final copy of an open opportunity can be put forward, and only once.</p> : (
          <ul className="mt-2 space-y-2">
            {ready.map((c) => (
              <li key={c.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-lg border bg-card p-3">
                <div className="min-w-0"><p className="truncate font-medium text-foreground">{c.reference ?? "No reference"} · Rev {c.revision_code}</p><p className="truncate text-sm text-muted-foreground">{c.client_name} · {c.title} · {formatPence(c.total_pence)}</p></div>
                <Button size="sm" onClick={() => setDoing({ mode: "start", copy: c })}>Start Approval</Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="sg-tracker" className="mt-6">
        <h2 id="sg-tracker" className="text-base font-semibold text-foreground">Tracker</h2>
        {signings.isPending ? <p className="mt-2 text-sm text-muted-foreground">Loading the tracker…</p> : list.length === 0 ? <p className="mt-2 rounded-lg border bg-card p-5 text-sm text-muted-foreground">No proposal has been put forward yet.</p> : null}
        <ul className="mt-2 space-y-3" aria-label="Signing tracker">
          {list.map((s) => {
            const f = signingFlags(s, today);
            const hold = appointmentHold(list.filter((x) => x.opportunity_id === s.opportunity_id));
            const name = `${s.reference ?? "Proposal"} Rev ${s.revision_code}`;
            const act = (mode: Mode) => setDoing({ mode, signing: s });
            return (
              <li key={s.id} className="rounded-lg border bg-card p-4">
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                  <div className="min-w-0"><p className="truncate font-semibold text-foreground">{s.reference ?? "No reference"} · Rev {s.revision_code}</p><p className="break-words text-sm text-muted-foreground">{s.client_name} · {s.title} · {formatPence(s.total_pence)}</p></div>
                  <StatusBadge tone={s.demo && s.status === "signed" ? "paused" : TONE[s.status]}>{s.demo ? `DEMO · ${STATUS_LABEL[s.status]}` : STATUS_LABEL[s.status]}</StatusBadge>
                </div>
                <dl className="mt-2 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
                  <div><dt className="inline text-muted-foreground">Signature: </dt><dd className="inline text-foreground">{signatureLabel(s)}{s.signed_on ? `, ${day(s.signed_on)}${s.signed_name ? ` by ${s.signed_name}` : ""}` : ""}</dd></div>
                  <div><dt className="inline text-muted-foreground">Signer: </dt><dd className="inline break-words text-foreground">{s.signer_name} · {s.signer_email}</dd></div>
                  <div><dt className="inline text-muted-foreground">Purchase Order: </dt><dd className="inline text-foreground">{PO_LABEL[s.po_state]}{s.po_number ? ` (${s.po_number})` : ""}</dd></div>
                  <div><dt className="inline text-muted-foreground">Valid Until: </dt><dd className="inline text-foreground">{s.valid_until ? day(s.valid_until) : "Not on the copy"}{f.expired ? " – validity has passed" : ""}</dd></div>
                  {s.issued_on ? <div><dt className="inline text-muted-foreground">Issued: </dt><dd className="inline text-foreground">{day(s.issued_on)}{s.reminder_on ? `, reminder ${day(s.reminder_on)}${f.reminderDue ? " – due" : ""}` : ""}</dd></div> : null}
                  {s.envelope_status && s.method === "docusign" ? <div><dt className="inline text-muted-foreground">DocuSign: </dt><dd className="inline text-foreground">{s.envelope_status}{s.envelope_synced_at ? `, checked ${formatTimestamp(s.envelope_synced_at, timezone)}` : ""}</dd></div> : null}
                </dl>
                {(s.status === "revise" && s.review_note) || s.close_reason ? <p className="mt-1 text-sm text-foreground">{s.status === "revise" ? `To revise: ${s.review_note}` : `Reason: ${s.close_reason}`}</p> : null}
                {s.status === "signed" ? <p className="mt-1 text-sm text-muted-foreground">{hold ?? `The appointment can now be confirmed on the opportunity; nothing is confirmed automatically.${s.po_state === "pending" || s.po_state === "unknown" ? " The purchase order is still outstanding and is needed before work starts." : ""}`}</p> : null}
                <div className="mt-3 flex flex-wrap gap-2">
                  {s.status === "review" ? <><Button size="sm" onClick={() => act("approve")}>Approve To Issue</Button><Button size="sm" variant="outline" onClick={() => act("revise")}>Needs A New Revision</Button></> : null}
                  {s.status === "approved" && s.envelope_status !== "sending" ? <Button size="sm" onClick={() => act("issue")}>Record Issue By Hand</Button> : null}
                  {s.status === "approved" && docusignOn ? <Button size="sm" variant="outline" onClick={() => act("send")}>{s.envelope_status === "sending" ? "Check Or Resend With DocuSign DEMO" : "Send With DocuSign DEMO"}</Button> : null}
                  {s.status === "issued" && s.method === "manual" ? <><Button size="sm" onClick={() => act("archive")}>Archive Signed Copy</Button><Button size="sm" variant="outline" onClick={() => act("reminder")}>Reminder Date</Button><Button size="sm" variant="outline" onClick={() => act("declined")}>Record Declined</Button></> : null}
                  {s.status === "issued" && s.method === "docusign" ? <><Button size="sm" disabled={sync.isPending} onClick={() => sync.mutate(s)}>Check DocuSign Status</Button><Button size="sm" variant="outline" onClick={() => act("void")}>Void In DocuSign</Button></> : null}
                  {s.status !== "withdrawn" && s.status !== "superseded" ? <Button size="sm" variant="outline" onClick={() => act("po")}>Purchase Order</Button> : null}
                  {s.revision_path ? <Button size="sm" variant="outline" onClick={() => void openFile("proposals", s.revision_path, `${name}.pdf`)}>Original PDF</Button> : null}
                  {s.signed_pdf_path ? <Button size="sm" variant="outline" onClick={() => void openFile(SIGNED_BUCKET, s.signed_pdf_path!, `${name} signed.pdf`)}>Signed PDF</Button> : null}
                  {s.certificate_path ? <Button size="sm" variant="outline" onClick={() => void openFile(SIGNED_BUCKET, s.certificate_path!, `${name} certificate.pdf`)}>Certificate</Button> : null}
                  {s.status === "signed" && !hold && open.has(s.opportunity_id) ? <Button asChild size="sm"><Link to="/t/$tenantId/opportunities/$opportunityId" params={{ tenantId, opportunityId: s.opportunity_id }} search={{ act: "appoint" }}>Confirm Appointment…</Link></Button> : null}
                  {["review", "revise", "approved", "declined"].includes(s.status) && s.envelope_status !== "sending" || (s.status === "issued" && s.method === "manual") || (s.status === "signed" && s.demo) ? <Button size="sm" variant="outline" onClick={() => act("withdrawn")}>Withdraw</Button> : null}
                  {!only ? <Button asChild size="sm" variant="ghost"><Link to="/t/$tenantId/opportunities/$opportunityId" params={{ tenantId, opportunityId: s.opportunity_id }}>Open The Enquiry</Link></Button> : null}
                  <Button size="sm" variant="ghost" onClick={() => act("history")}>History</Button>
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      <section aria-labelledby="sg-docusign" className="mt-6 rounded-lg border bg-card p-4">
        <h2 id="sg-docusign" className="text-base font-semibold text-foreground">DocuSign (Demo Only)</h2>
        <p className="mt-1 text-sm text-muted-foreground">This connects to DocuSign's demo (test) environment only. Anything signed there is labelled DEMO and never allows an appointment to be confirmed; for real work, issue by hand and archive the signed copy.</p>
        {ds.isPending ? <p className="mt-1 text-sm text-muted-foreground">Checking the DocuSign set-up…</p> : ds.isError || !ds.data ? <p className="mt-1 text-sm text-muted-foreground">The DocuSign set-up couldn't be checked. Recording by hand still works.</p> : ds.data.missing.length ? (
          <div className="mt-1 space-y-2 text-sm text-muted-foreground">
            <p><span className="font-medium text-foreground">Not set up.</span> Until it is, issue proposals yourself and use "Record issue by hand" and "Archive signed copy"; those are complete on their own.</p>
            <p>To set it up, create an app in a DocuSign developer (demo) account with JWT grant and an RSA key, grant consent for the sending user, then add these in Project Settings → Secrets (never in chat):</p>
            <ul className="list-disc pl-5 font-mono text-xs text-foreground">{ds.data.missing.map((m) => <li key={m}>{m}</li>)}</ul>
            <p>This build connects to DocuSign's demo environment only. There is no callback address: status is read when you press "Check DocuSign status".</p>
          </div>
        ) : (
          <div className="mt-2 space-y-2 text-sm">
            <div className="flex items-center gap-3"><Switch id="sg-ds-on" checked={ds.data.enabled} disabled={!isAdmin || toggle.isPending} onCheckedChange={(on) => toggle.mutate(on)} /><Label htmlFor="sg-ds-on">Allow sending through DocuSign (demo environment) for this business</Label></div>
            <p className="text-muted-foreground">{isAdmin ? "Sending emails the named signer from DocuSign, and each send still needs its own confirmation." : "Only an Owner/Admin can change this."}</p>
          </div>
        )}
      </section>

      {doing ? <ActionDialog tenantId={tenantId} doing={doing} today={today} timezone={timezone} onClose={() => setDoing(null)} onDone={() => { setDoing(null); void refresh(); }} /> : null}
    </div>
  );
}

const TITLE: Record<Mode | "start", string> = { start: "Start approval", approve: "Approve to issue", revise: "Needs a new revision", issue: "Record issue by hand", reminder: "Reminder date", po: "Purchase order", declined: "Record declined",
  withdrawn: "Withdraw", archive: "Archive signed copy", send: "Send with DocuSign DEMO", void: "Void in DocuSign", history: "History" };
const ABOUT: Record<Mode | "start", string> = {
  start: "Puts this final copy forward for internal review. Name the client's authorised signer. Nothing is sent.",
  approve: "Confirms this exact final copy may be issued for signature. Older copies still waiting are retired.",
  revise: "Marks this copy as not to be issued. Make a new final copy in the proposal, then put that forward.",
  issue: "Records that you issued this copy yourself, for example by email. The system sends nothing.",
  reminder: "The date you want to chase the signed copy. It is shown here when due; nothing is sent.",
  po: "The purchase order can stay pending after signature, but is needed before work starts.",
  declined: "Records that the client declined this copy.", withdrawn: "Stops tracking this copy. The record and its history are kept.",
  archive: "Stores the signed PDF you received privately against this exact final copy. It is recorded as archived by hand, not as a verified e-signature.",
  send: "DocuSign's demo (test) environment will email this exact final copy to the signer below. The email reaches a real person, but a demo signature is a test only and will not allow the appointment to be confirmed.",
  void: "Cancels the envelope in DocuSign so it can no longer be signed, then withdraws this record.", history: "Every step, as recorded.",
};

function ActionDialog({ tenantId, doing, today, timezone, onClose, onDone }: { tenantId: string; doing: Doing; today: string; timezone: string; onClose: () => void; onDone: () => void }) {
  const mode = doing.mode;
  const s = doing.mode === "start" ? null : doing.signing;
  const onboardings = useQuery({ ...onboardingsQuery(tenantId), enabled: mode === "start" });
  const events = useQuery({ ...signingEventsQuery(tenantId, s?.id ?? ""), enabled: mode === "history" && !!s });
  const send = useServerFn(sendWithDocusign), voidFn = useServerFn(voidDocusign);
  const [name, setName] = useState(mode === "archive" ? s?.signer_name ?? "" : "");
  const [email, setEmail] = useState("");
  const [text, setText] = useState("");
  const [date1, setDate1] = useState(mode === "reminder" ? s?.reminder_on ?? "" : today);
  const [date2, setDate2] = useState("");
  const [po, setPoState] = useState<PoState>(s?.po_state ?? "unknown");
  const [poNumber, setPoNumber] = useState(s?.po_number ?? "");
  const [signed, setSigned] = useState<File | null>(null);
  const [cert, setCert] = useState<File | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [requestId] = useState(() => crypto.randomUUID());
  const [problem, setProblem] = useState<string | null>(null);
  const signers = useMemo(() => (doing.mode !== "start" ? [] : (onboardings.data ?? []).filter((o) => o.status === "approved" && o.result_opportunity_id === doing.copy.opportunity_id && o.form)
    .flatMap((o) => o.form!.contacts.filter((c) => c.roles.includes("signer")).map((c) => ({ name: c.name, email: c.email })))), [doing, onboardings.data]);
  // One authorised signer on the approved onboarding form: their name and email are filled in, and can still be changed.
  useEffect(() => { if (signers.length === 1 && !name && !email) { setName(signers[0]!.name); setEmail(signers[0]!.email); } }, [signers]); // eslint-disable-line react-hooks/exhaustive-deps
  const run = useMutation({
    mutationFn: async (): Promise<void> => {
      if (doing.mode === "start") return startSigning(tenantId, doing.copy.id, name.trim(), email.trim(), requestId);
      const g = doing.signing;
      if (mode === "approve" || mode === "revise") return decideSigning(tenantId, g, mode === "approve", text.trim());
      if (mode === "issue") return recordIssue(tenantId, g, date1, date2 || null, text.trim());
      if (mode === "reminder") return setReminder(tenantId, g, date1 || null);
      if (mode === "po") return setPo(tenantId, g, po, poNumber.trim());
      if (mode === "declined" || mode === "withdrawn") return closeSigning(tenantId, g, mode, text.trim());
      if (mode === "archive") return archiveSignedCopy(tenantId, g, { signedOn: date1, signedName: name.trim(), signed: signed!, certificate: cert });
      const r = mode === "send" ? await send({ data: { tenantId, signingId: g.id, requestId, confirmed: true } }) : await voidFn({ data: { tenantId, signingId: g.id, reason: text.trim() } });
      if (!r.ok) throw new Error(r.message);
    },
    onSuccess: onDone,
    onError: (e) => setProblem(friendlyError(e)),
  });
  const go = () => {
    const needText = mode === "revise" || mode === "declined" || mode === "withdrawn" || mode === "void";
    if (mode === "start" && (name.trim().length < 2 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim()))) return setProblem("Enter the authorised signer's name and a complete email address.");
    if (needText && text.trim().length < 3) return setProblem(mode === "revise" ? "Say what needs revising." : "Give a reason.");
    if ((mode === "issue" || mode === "archive") && !date1) return setProblem("Enter the date.");
    if (mode === "archive" && name.trim().length < 2) return setProblem("Enter who signed.");
    if (mode === "archive" && !signed) return setProblem("Choose the signed PDF.");
    if (mode === "po" && po === "received" && !poNumber.trim()) return setProblem("Enter the purchase order number.");
    if (mode === "send" && !confirmed) return setProblem("Tick the box to confirm the send.");
    setProblem(null); run.mutate();
  };
  const heading = doing.mode === "start" ? `${doing.copy.reference ?? "Proposal"} Rev ${doing.copy.revision_code}` : `${s!.reference ?? "Proposal"} Rev ${s!.revision_code}`;
  const clear = () => setProblem(null);
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader><DialogTitle>{TITLE[mode]}</DialogTitle><DialogDescription>{heading}. {ABOUT[mode]}</DialogDescription></DialogHeader>
        {mode === "history" ? (
          <>
            {events.error ? <p role="alert" className="text-sm text-destructive">{friendlyError(events.error)}</p> : null}
            <ul className="space-y-1 text-sm text-foreground">{(events.data ?? []).map((e) => <li key={e.id}><span className="text-muted-foreground">{formatTimestamp(e.occurred_at, timezone)}</span> · {EVENT_LABEL[e.action] ?? e.action}</li>)}</ul>
            <DialogFooter><Button variant="outline" onClick={onClose}>Close</Button></DialogFooter>
          </>
        ) : (
          <form className="grid gap-4" noValidate onSubmit={(e) => { e.preventDefault(); go(); }}>
            {mode === "start" ? (
              <>
                {signers.length ? <div className="grid gap-1.5"><p className="text-sm text-muted-foreground">{signers.length === 1 ? "Filled from the authorised signer named on the client's onboarding form. Change it if someone else will sign." : "Authorised signers named on the client's onboarding form:"}</p>
                  <div className="flex flex-wrap gap-2">{signers.map((g) => <Button key={g.email} type="button" size="sm" variant="outline" onClick={() => { setName(g.name); setEmail(g.email); clear(); }}>Use {g.name}</Button>)}</div></div>
                  : <p className="text-sm text-muted-foreground">No onboarding form names an authorised signer for this opportunity, so enter them here.</p>}
                <div className="grid gap-1"><Label htmlFor="sg-name">Authorised Signer</Label><Input id="sg-name" maxLength={120} value={name} onChange={(e) => { setName(e.target.value); clear(); }} /></div>
                <div className="grid gap-1"><Label htmlFor="sg-email">Signer's Email</Label><Input id="sg-email" type="email" inputMode="email" maxLength={254} value={email} onChange={(e) => { setEmail(e.target.value); clear(); }} /></div>
              </>
            ) : null}
            {mode === "issue" || mode === "archive" ? <div className="grid gap-1"><Label htmlFor="sg-date1">{mode === "issue" ? "Date Issued" : "Date Signed"}</Label><Input id="sg-date1" type="date" max={today} value={date1} onChange={(e) => { setDate1(e.target.value); clear(); }} /></div> : null}
            {mode === "issue" ? <div className="grid gap-1"><Label htmlFor="sg-date2">Reminder Date (Optional)</Label><Input id="sg-date2" type="date" min={date1} value={date2} onChange={(e) => { setDate2(e.target.value); clear(); }} /></div> : null}
            {mode === "reminder" ? <div className="grid gap-1"><Label htmlFor="sg-date1">Reminder Date (Leave Empty For None)</Label><Input id="sg-date1" type="date" value={date1} onChange={(e) => { setDate1(e.target.value); clear(); }} /></div> : null}
            {mode === "archive" ? (
              <>
                <div className="grid gap-1"><Label htmlFor="sg-name">Signed By</Label><Input id="sg-name" maxLength={120} value={name} onChange={(e) => { setName(e.target.value); clear(); }} /></div>
                <div className="grid gap-1"><Label htmlFor="sg-signed">Signed PDF</Label><Input id="sg-signed" type="file" accept="application/pdf" onChange={(e) => { setSigned(e.target.files?.[0] ?? null); clear(); }} /></div>
                <div className="grid gap-1"><Label htmlFor="sg-cert">Signing certificate or audit trail PDF (optional)</Label><Input id="sg-cert" type="file" accept="application/pdf" onChange={(e) => { setCert(e.target.files?.[0] ?? null); clear(); }} /></div>
              </>
            ) : null}
            {mode === "po" ? (
              <>
                <div className="grid gap-1"><Label htmlFor="sg-po">Purchase Order Status</Label>
                  <Select value={po} onValueChange={(v) => { setPoState(v as PoState); clear(); }}><SelectTrigger id="sg-po"><SelectValue /></SelectTrigger>
                    <SelectContent>{(Object.keys(PO_LABEL) as PoState[]).map((k) => <SelectItem key={k} value={k}>{PO_LABEL[k]}</SelectItem>)}</SelectContent></Select></div>
                {po === "received" ? <div className="grid gap-1"><Label htmlFor="sg-po-no">Purchase Order Number</Label><Input id="sg-po-no" maxLength={80} value={poNumber} onChange={(e) => { setPoNumber(e.target.value); clear(); }} /></div> : null}
              </>
            ) : null}
            {["approve", "revise", "issue", "declined", "withdrawn", "void"].includes(mode) ? <div className="grid gap-1"><Label htmlFor="sg-text">{mode === "approve" || mode === "issue" ? "Note (Optional)" : mode === "revise" ? "What needs revising?" : "Reason"}</Label>
              <Textarea id="sg-text" rows={3} maxLength={mode === "void" ? 200 : 500} value={text} onChange={(e) => { setText(e.target.value); clear(); }} /></div> : null}
            {mode === "send" && s ? (
              <>
                <p className="rounded-md border bg-muted/40 p-3 text-sm text-foreground">To: {s.signer_name} · {s.signer_email}</p>
                <div className="flex items-start gap-2.5"><Checkbox id="sg-confirm" checked={confirmed} onCheckedChange={(c) => { setConfirmed(c === true); clear(); }} className="mt-0.5" /><Label htmlFor="sg-confirm" className="text-sm font-normal leading-snug">I confirm DocuSign DEMO should email this final copy to the signer now, as a test.</Label></div>
              </>
            ) : null}
            {problem ? <p role="alert" className="text-sm text-destructive">{problem}</p> : null}
            <DialogFooter><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={run.isPending}>{run.isPending ? "Working…" : TITLE[mode]}</Button></DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
