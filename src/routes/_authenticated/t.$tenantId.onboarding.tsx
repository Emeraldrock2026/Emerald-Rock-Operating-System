import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { opportunitiesQuery } from "@/lib/opportunities-data";
import { clientContactsQuery } from "@/lib/client-profile-data";
import { isOpenStage, type Opportunity } from "@/lib/domain/opportunities";
import { Copy, Download, Mail, UserPlus } from "lucide-react";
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
import { Textarea } from "@/components/ui/textarea";
import { friendlyError } from "@/lib/db-errors";
import { formatDateGB, formatTimestamp, isDateOnly, todayIn } from "@/lib/domain/dates";
import { numberingState, previewNextReference } from "@/lib/domain/project-numbering";
import { numberingQuery, registerQuery } from "@/lib/numbering-data";
import { CodeFields, ReferencePreview } from "@/components/numbering/code-fields";
import { canSeeOpportunities } from "@/lib/domain/navigation";
import {
  KIND_LABEL, ONBOARD_DAYS, STATUS_LABEL, emailDraft, formSections, onboardingLink, onboardingStatus, profileDifferences, type OnboardingKind, type OnboardingStatus,
} from "@/lib/domain/onboarding";
import {
  EVENT_LABEL, MATCH_REASON, approveOnboarding, createEnquiryOnboarding, createOnboarding, issueOnboardingLink, matchesQuery, onboardingClientsQuery, onboardingEventsQuery, onboardingsQuery, returnOnboarding,
  revokeOnboarding, type ClientLite, type Decision, type IssuedLink, type Onboarding,
} from "@/lib/onboarding-data";
import { buildOnboardingPdf, onboardingFileName } from "@/lib/onboarding-pdf";
import { useTenant } from "@/lib/use-tenant";

export const Route = createFileRoute("/_authenticated/t/$tenantId/onboarding")({
  validateSearch: (search: Record<string, unknown>): { for?: string } => (typeof search["for"] === "string" && /^[0-9a-f-]{36}$/i.test(search["for"]) ? { for: search["for"] } : {}),
  head: () => ({
    meta: [
      { title: "Client onboarding — Emerald Rock OS" },
      { name: "description", content: "Invite a client to complete the onboarding form, review what they send and approve it into clients, contacts and opportunities." },
      { property: "og:title", content: "Client onboarding — Emerald Rock OS" },
      { property: "og:description", content: "Invite a client to complete the onboarding form, review what they send and approve it into clients, contacts and opportunities." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: () => (
    <RequireModule module="commercial">
      <OnboardingPage />
    </RequireModule>
  ),
});

const TONE: Record<OnboardingStatus, "ok" | "pending" | "paused" | "off"> = { invited: "pending", submitted: "paused", corrections: "pending", approved: "ok", revoked: "off", expired: "off" };
const day = (iso: string | null) => (iso && isDateOnly(iso.slice(0, 10)) ? formatDateGB(iso.slice(0, 10)) : "");
interface Shown { link: IssuedLink; to: string; name: string }

function OnboardingPage() {
  const { ctx, tenantId } = useTenant();
  const allowed = canSeeOpportunities(ctx.access);
  const only = Route.useSearch().for;
  const opps = useQuery({ ...opportunitiesQuery(tenantId), enabled: allowed });
  const enquiry = only ? opps.data?.find((x) => x.id === only) ?? null : null;
  const list = useQuery({ ...onboardingsQuery(tenantId), enabled: allowed });
  const clients = useQuery({ ...onboardingClientsQuery(tenantId), enabled: allowed });
  const qc = useQueryClient();
  const [starting, setStarting] = useState(false);
  const [shown, setShown] = useState<Shown | null>(null);
  const [review, setReview] = useState<string | null>(null);
  const [withdraw, setWithdraw] = useState<Onboarding | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ["tenant", tenantId] });
  const fresh = useMutation({
    mutationFn: (o: Onboarding) => issueOnboardingLink(tenantId, o.id, ONBOARD_DAYS).then((link) => ({ link, to: o.invitee_email, name: o.invitee_name })),
    onSuccess: (s) => { setShown(s); void refresh(); },
    onError: (e) => toast.error(friendlyError(e)),
  });
  const business = ctx.tenant?.displayName || ctx.tenant?.businessName || "Our consultancy";
  const timezone = ctx.tenant?.timezone ?? "Europe/London";
  const clientName = (id: string | null) => clients.data?.find((c) => c.id === id)?.name ?? "Client";
  const reviewing = list.data?.find((o) => o.id === review) ?? null;

  if (!allowed) {
    return <NotPermitted title="Client Onboarding Is For Owner/Admins">Onboarding creates clients and opportunities, so it is only available to an Owner/Admin, while Clients &amp; Projects is switched on.</NotPermitted>;
  }
  const rows = (list.data ?? []).filter((o) => !only || o.for_opportunity_id === only || o.result_opportunity_id === only);
  const waiting = rows.filter((o) => o.status === "submitted").length;
  return (
    <div className="max-w-4xl">
      <PageHeader title="Client Onboarding" breadcrumb={only ? <Link to="/t/$tenantId/opportunities/$opportunityId" params={{ tenantId, opportunityId: only }} className="hover:underline">← Back To The Enquiry</Link> : <Link to="/t/$tenantId/projects" params={{ tenantId }} className="hover:underline">Project Register</Link>}
        description="Invite a client to complete the onboarding form by a personal link. What they send is held here until you review and approve it; nothing reaches clients, contacts or opportunities before that, and nothing is emailed by the system."
        actions={(!only || (!!enquiry && !rows.some((o) => !["revoked", "expired"].includes(o.status)))) ? <Button onClick={() => setStarting(true)}><UserPlus className="size-4" aria-hidden />{only ? "Start Onboarding For This Enquiry" : "Start Onboarding"}</Button> : undefined} />
      {only ? <p className="mb-3 text-sm text-foreground">This form is for <span className="font-medium">{enquiry?.title ?? "this enquiry"}</span>. Approval links it to the original enquiry and client; no second enquiry or reference is created.</p> : null}
      {list.error ? <p role="alert" className="text-sm text-destructive">{friendlyError(list.error)}</p> : null}
      {list.isPending ? <p className="text-sm text-muted-foreground">Loading onboarding…</p> : null}
      {list.data && rows.length === 0 ? <p className="rounded-lg border bg-card p-5 text-sm text-muted-foreground">No onboarding has been started yet. Use "Start onboarding" to invite a prospect or an existing client.</p> : null}
      {waiting ? <p className="mb-3 text-sm font-medium text-foreground">{waiting} {waiting === 1 ? "form is" : "forms are"} waiting for your review.</p> : null}
      <ul className="space-y-3" aria-label="Onboarding tracker">
        {rows.map((o) => {
          const status = onboardingStatus(o.status, o.expires_at);
          return (
            <li key={o.id} className="rounded-lg border bg-card p-4">
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                <div className="min-w-0">
                  <p className="truncate font-semibold text-foreground">{o.invitee_company}</p>
                  <p className="break-words text-sm text-muted-foreground">{o.invitee_name} · {o.invitee_email}</p>
                </div>
                <StatusBadge tone={TONE[status]}>{STATUS_LABEL[status]}</StatusBadge>
              </div>
              <p className="mt-2 text-sm text-muted-foreground">
                {KIND_LABEL[o.kind]}{o.client_id ? ` · ${clientName(o.client_id)}` : ""} · started {day(o.created_at)}
                {status === "invited" || status === "corrections" ? ` · link expires ${day(o.expires_at)}` : ""}
                {o.submitted_at ? ` · submitted ${formatTimestamp(o.submitted_at, timezone)}${o.submission_no > 1 ? ` (submission ${o.submission_no})` : ""}` : ""}
                {o.approved_at ? ` · approved ${day(o.approved_at)}` : ""}
              </p>
              {status === "corrections" && o.correction_note ? <p className="mt-1 text-sm text-foreground">Asked to correct: {o.correction_note}</p> : null}
              {status === "revoked" && o.revoke_reason ? <p className="mt-1 text-sm text-foreground">Withdrawn: {o.revoke_reason}</p> : null}
              <div className="mt-3 flex flex-wrap gap-2">
                {status === "submitted" ? <Button size="sm" onClick={() => setReview(o.id)}>Review Form</Button> : null}
                {o.form && status !== "submitted" ? <Button size="sm" variant="outline" onClick={() => setReview(o.id)}>View Form</Button> : null}
                {status === "invited" || status === "corrections" || status === "expired" ? <Button size="sm" variant="outline" disabled={fresh.isPending} onClick={() => fresh.mutate(o)}>Make A New Link</Button> : null}
                {status === "invited" || status === "corrections" || status === "expired" || status === "submitted" ? <Button size="sm" variant="outline" onClick={() => setWithdraw(o)}>Withdraw</Button> : null}
                {o.result_client_id ? <Button asChild size="sm" variant="outline"><Link to="/t/$tenantId/clients/$clientId" params={{ tenantId, clientId: o.result_client_id }}>Open Client</Link></Button> : null}
                {o.result_opportunity_id ? <Button asChild size="sm"><Link to="/t/$tenantId/opportunities/$opportunityId" params={{ tenantId, opportunityId: o.result_opportunity_id }}>Continue The Enquiry</Link></Button> : null}
              </div>
            </li>
          );
        })}
      </ul>
      {starting ? <StartDialog tenantId={tenantId} clients={clients.data ?? []} enquiry={enquiry} onClose={() => setStarting(false)} onCreated={(s) => { setStarting(false); setShown(s); void refresh(); }} /> : null}
      {shown ? <LinkDialog shown={shown} business={business} onClose={() => setShown(null)} /> : null}
      {reviewing ? <ReviewDialog tenantId={tenantId} o={reviewing} clients={clients.data ?? []} opportunities={opps.data ?? []} business={business} colour={ctx.tenant?.brandColour ?? ""} timezone={timezone}
        onClose={() => setReview(null)} onChanged={() => void refresh()} onLink={(link) => { setReview(null); setShown({ link, to: reviewing.invitee_email, name: reviewing.invitee_name }); void refresh(); }} /> : null}
      {withdraw ? <WithdrawDialog tenantId={tenantId} o={withdraw} onClose={() => setWithdraw(null)} onDone={() => { setWithdraw(null); void refresh(); }} /> : null}
    </div>
  );
}

function StartDialog({ tenantId, clients, enquiry, onClose, onCreated }: { tenantId: string; clients: ClientLite[]; enquiry: Opportunity | null; onClose: () => void; onCreated: (s: Shown) => void }) {
  const [kind, setKind] = useState<OnboardingKind>(enquiry ? "commission" : "prospect");
  const [clientId, setClientId] = useState(enquiry?.client_id ?? "");
  const [name, setName] = useState(""); const [company, setCompany] = useState(enquiry ? clients.find((c) => c.id === enquiry.client_id)?.name ?? "" : ""); const [email, setEmail] = useState("");
  const contacts = useQuery({ ...clientContactsQuery(tenantId, enquiry?.client_id), enabled: !!enquiry });
  useEffect(() => { const c = contacts.data?.find((x) => x.id === enquiry?.contact_id); if (c && !name && !email) { setName(c.name); setEmail(c.email ?? ""); } }, [contacts.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const [problem, setProblem] = useState<string | null>(null);
  const active = clients.filter((c) => c.active);
  const create = useMutation({
    mutationFn: () => enquiry ? createEnquiryOnboarding(tenantId, enquiry.id, { name: name.trim(), company: company.trim(), email: email.trim(), days: ONBOARD_DAYS }) : createOnboarding(tenantId, { kind, clientId: kind === "prospect" ? null : clientId, name: name.trim(), company: company.trim(), email: email.trim(), days: ONBOARD_DAYS }),
    onSuccess: (link) => onCreated({ link, to: email.trim(), name: name.trim() }),
    onError: (e) => setProblem(friendlyError(e)),
  });
  const go = () => {
    if (kind !== "prospect" && !clientId) return setProblem("Choose the client this is for.");
    if (name.trim().length < 2) return setProblem("Enter the person's name.");
    if (kind === "prospect" && !company.trim()) return setProblem("Enter their company.");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) return setProblem("Enter a complete email address, such as name@company.co.uk.");
    setProblem(null); create.mutate();
  };
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader><DialogTitle>Start Onboarding</DialogTitle>
          <DialogDescription>This makes a personal link to the onboarding form, valid for {ONBOARD_DAYS} days. You share the link yourself; nothing is sent by the system and no client is created yet.</DialogDescription></DialogHeader>
        <form className="grid gap-4" noValidate onSubmit={(e) => { e.preventDefault(); go(); }}>
          <div className="grid gap-1"><Label htmlFor="so-kind">What is this for?</Label>
            <Select disabled={!!enquiry} value={kind} onValueChange={(v) => { setKind(v as OnboardingKind); setProblem(null); }}>
              <SelectTrigger id="so-kind"><SelectValue /></SelectTrigger>
              <SelectContent>{(Object.keys(KIND_LABEL) as OnboardingKind[]).map((k) => <SelectItem key={k} value={k}>{KIND_LABEL[k]}</SelectItem>)}</SelectContent>
            </Select></div>
          {kind !== "prospect" ? <div className="grid gap-1"><Label htmlFor="so-client">Client</Label>
            <Select disabled={!!enquiry} value={clientId} onValueChange={(v) => { setClientId(v); setProblem(null); if (!company.trim()) setCompany(active.find((c) => c.id === v)?.name ?? ""); }}>
              <SelectTrigger id="so-client"><SelectValue placeholder={active.length ? "Choose a client" : "No active clients yet"} /></SelectTrigger>
              <SelectContent>{active.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
            </Select></div> : null}
          <div className="grid gap-1"><Label htmlFor="so-name">Person's Name</Label><Input id="so-name" maxLength={120} value={name} onChange={(e) => { setName(e.target.value); setProblem(null); }} /></div>
          <div className="grid gap-1"><Label htmlFor="so-company">Company</Label><Input id="so-company" maxLength={200} value={company} onChange={(e) => { setCompany(e.target.value); setProblem(null); }} /></div>
          <div className="grid gap-1"><Label htmlFor="so-email">Email</Label><Input id="so-email" type="email" inputMode="email" maxLength={254} value={email} onChange={(e) => { setEmail(e.target.value); setProblem(null); }} /></div>
          {problem ? <p role="alert" className="text-sm text-destructive">{problem}</p> : null}
          <DialogFooter><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={create.isPending}>{create.isPending ? "Making The Link…" : "Make The Link"}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Shows a new link once. Only its fingerprint is stored, so closing this dialog means making a new link to see one again. */
function LinkDialog({ shown, business, onClose }: { shown: Shown; business: string; onClose: () => void }) {
  const link = onboardingLink(window.location.origin, shown.link.token);
  const expiresOn = day(shown.link.expiresAt);
  const copy = async () => { try { await navigator.clipboard.writeText(link); toast.success("Link copied."); } catch { toast.error("Couldn't copy. Select the link and copy it yourself."); } };
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader><DialogTitle>Share This Link With {shown.name}</DialogTitle>
          <DialogDescription>Copy it now: for security it is shown only once and can't be retrieved later. It works once and expires on {expiresOn}. If it is lost, make a new link, which cancels this one.</DialogDescription></DialogHeader>
        <div className="grid gap-1"><Label htmlFor="ol-link">Personal Onboarding Link</Label><Input id="ol-link" readOnly value={link} onFocus={(e) => e.currentTarget.select()} className="font-mono text-xs" /></div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void copy()}><Copy className="size-4" aria-hidden />Copy Link</Button>
          <Button asChild variant="outline"><a href={emailDraft({ to: shown.to, name: shown.name, business, link, expiresOn })}><Mail className="size-4" aria-hidden />Open An Email Draft</a></Button>
        </div>
        <p className="text-xs text-muted-foreground">The email draft opens in your own email program for you to check and send. The system sends nothing.</p>
        <DialogFooter><Button variant="outline" onClick={onClose}>Done</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function WithdrawDialog({ tenantId, o, onClose, onDone }: { tenantId: string; o: Onboarding; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const run = useMutation({ mutationFn: () => revokeOnboarding(tenantId, o.id, reason.trim()), onSuccess: onDone, onError: (e) => setProblem(friendlyError(e)) });
  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>Withdraw this onboarding?</DialogTitle><DialogDescription>The link for {o.invitee_name} stops working straight away{o.status === "submitted" ? " and the submitted form will not be approved" : ""}. This can't be undone; the record is kept.</DialogDescription></DialogHeader>
        <div className="grid gap-1"><Label htmlFor="ow-reason">Reason</Label><Textarea id="ow-reason" rows={2} maxLength={500} value={reason} onChange={(e) => { setReason(e.target.value); setProblem(null); }} /></div>
        {problem ? <p role="alert" className="text-sm text-destructive">{problem}</p> : null}
        <DialogFooter><Button variant="outline" onClick={onClose}>Keep It</Button>
          <Button variant="destructive" disabled={run.isPending} onClick={() => (reason.trim().length < 3 ? setProblem("Say why this is being withdrawn.") : run.mutate())}>Withdraw</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ReviewDialog({ tenantId, o, clients, opportunities, business, colour, timezone, onClose, onChanged, onLink }: {
  tenantId: string; o: Onboarding; clients: ClientLite[]; opportunities: Opportunity[]; business: string; colour: string; timezone: string; onClose: () => void; onChanged: () => void; onLink: (l: IssuedLink) => void;
}) {
  const form = o.form;
  const canDecide = o.status === "submitted" && form !== null;
  const matches = useQuery({ ...matchesQuery(tenantId, o.id), enabled: canDecide });
  const events = useQuery(onboardingEventsQuery(tenantId, o.id));
  const [target, setTarget] = useState<string>(o.client_id ?? "new");
  const [clientName, setClientName] = useState(form?.entity.invoiced_name ?? "");
  const [different, setDifferent] = useState(false);
  const [apply, setApply] = useState<string[]>([]);
  const [makeOpp, setMakeOpp] = useState(false);
  const [linkOpp, setLinkOpp] = useState(o.for_opportunity_id ?? "");
  const [newWork, setNewWork] = useState(false);
  const candidates = opportunities.filter((x) => isOpenStage(x.stage) && (x.client_id === o.client_id || x.client_id === target));
  const [title, setTitle] = useState(form?.project.name ?? "");
  const [confirmed, setConfirmed] = useState(false);
  const [note, setNote] = useState("");
  const [mode, setMode] = useState<"review" | "correct">("review");
  const [problem, setProblem] = useState<string | null>(null);
  const [result, setResult] = useState<Awaited<ReturnType<typeof approveOnboarding>> | null>(null);
  const sections = useMemo(() => (form ? formSections(o.kind, form) : []), [form, o.kind]);
  const linked = target === "new" ? null : clients.find((c) => c.id === target) ?? null;
  const diffs = useMemo(() => (form && linked ? profileDifferences(form.entity, linked.profile) : []), [form, linked]);
  const likely = matches.data ?? [];
  // A new enquiry takes its official reference as it is created: the database issues the number, never this form.
  const { ctx } = useTenant();
  const wantsOpp = o.kind !== "update" && makeOpp && !linkOpp && !o.for_opportunity_id;
  const numbering = useQuery({ ...numberingQuery(tenantId), enabled: canDecide && o.kind !== "update" });
  const numState = numberingState(numbering.data?.settings);
  const register = useQuery({ ...registerQuery(tenantId), enabled: canDecide && o.kind !== "update" && numState !== "off" });
  const spare = (register.data ?? []).filter((n) => n.source === "historic" && !n.project_id && !n.opportunity_id);
  const [sector, setSector] = useState("");
  const [service, setService] = useState("");
  const [numberId, setNumberId] = useState("");
  const [codeErrors, setCodeErrors] = useState<{ sector?: string; service?: string }>({});

  const approve = useMutation({
    mutationFn: () => {
      const d: Decision = { create_opportunity: wantsOpp, ...(linkOpp ? { link_opportunity_id: linkOpp } : {}), ...(newWork ? { accept_duplicate_enquiry: true } : {}), ...(makeOpp && title.trim() ? { opportunity_title: title.trim() } : {}),
        ...(wantsOpp && numState !== "off" ? (numberId ? { number_id: numberId } : { sector, service }) : {}),
        ...(target === "new" ? { client_name: clientName.trim(), accept_duplicates: different } : { client_id: target, apply_fields: apply }) };
      return approveOnboarding(tenantId, o.id, o.version, d);
    },
    onSuccess: (r) => { setResult(r); onChanged(); },
    onError: (e) => setProblem(friendlyError(e)),
  });
  const sendBack = useMutation({ mutationFn: () => returnOnboarding(tenantId, o.id, o.version, note.trim(), ONBOARD_DAYS), onSuccess: onLink, onError: (e) => setProblem(friendlyError(e)) });
  const pdf = useMutation({
    mutationFn: async () => {
      if (!form) return;
      const out = await buildOnboardingPdf({ business, colour, kind: o.kind, company: form.entity.invoiced_name, submissionNo: o.submission_no, submittedAt: o.submitted_at ? formatTimestamp(o.submitted_at, timezone) : "", form });
      const url = URL.createObjectURL(new Blob([out.bytes as BlobPart], { type: "application/pdf" }));
      const a = document.createElement("a"); a.href = url; a.download = onboardingFileName(form.entity.invoiced_name, o.submission_no); document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
    },
    onError: () => toast.error("The PDF couldn't be made. Try again."),
  });
  const goApprove = () => {
    if (target === "new" && !clientName.trim()) return setProblem("Enter the name for the new client.");
    if (target === "new" && likely.length && !different) return setProblem("An existing client looks like this company. Link to it, or tick that this is a different company.");
    if (wantsOpp && !title.trim()) return setProblem("Enter a title for the opportunity.");
    if (wantsOpp) {
      if (candidates.length && !newWork) return setProblem("This client already has an open enquiry. Choose it below, or confirm that this is new work.");
      if (numbering.isPending || numbering.error) return setProblem("The numbering settings haven't loaded, so no reference can be issued. Try again, or untick the opportunity to approve without one.");
      if (numState !== "off" && !numberId) {
        if (numState === "awaiting") return setProblem("No reference can be issued until the next project number is confirmed in Settings > Project numbering. Untick the opportunity to approve without one, or choose a registered historic reference.");
        const ce = { ...(sector ? {} : { sector: "Choose a sector." }), ...(service ? {} : { service: "Choose a service." }) };
        setCodeErrors(ce);
        if (Object.keys(ce).length) return setProblem("Choose a sector and a service for the enquiry's reference.");
      }
    }
    if (!confirmed) return setProblem("Tick the box to confirm you have reviewed this form.");
    setProblem(null); approve.mutate();
  };

  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader><DialogTitle>{o.invitee_company}</DialogTitle>
          <DialogDescription>{KIND_LABEL[o.kind]} · {STATUS_LABEL[onboardingStatus(o.status, o.expires_at)]}{o.submitted_at ? ` · submission ${o.submission_no}, received ${formatTimestamp(o.submitted_at, timezone)}` : ""}</DialogDescription></DialogHeader>
        {result ? (
          <div className="space-y-3">
            <p className="text-sm text-foreground">Approved. {result.clientCreated ? "A new client was created" : "The form was linked to the existing client"}, {result.contactsAdded} {result.contactsAdded === 1 ? "contact was" : "contacts were"} added
              {result.contactsExisting ? ` and ${result.contactsExisting} already on record ${result.contactsExisting === 1 ? "was" : "were"} left unchanged` : ""}{result.opportunityId ? result.linked ? ", and the form was linked to the original enquiry (no new enquiry or reference)" : `, and an enquiry was created with the project and scope filled in${result.reference ? ` (reference ${result.reference})` : ""}` : ""}.</p>
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline"><Link to="/t/$tenantId/clients/$clientId" params={{ tenantId, clientId: result.clientId }}>Open Client</Link></Button>
              {result.opportunityId ? <Button asChild><Link to="/t/$tenantId/opportunities/$opportunityId" params={{ tenantId, opportunityId: result.opportunityId }}>Continue The Enquiry</Link></Button> : null}
              <Button variant="outline" onClick={onClose}>Close</Button>
            </div>
          </div>
        ) : !form ? <p className="text-sm text-muted-foreground">Nothing has been submitted yet.</p> : (
          <div className="space-y-5">
            <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" disabled={pdf.isPending} onClick={() => pdf.mutate()}><Download className="size-4" aria-hidden />Download As PDF</Button></div>
            {sections.map((s) => (
              <section key={s.title} aria-label={s.title}>
                <h3 className="text-sm font-semibold text-foreground">{s.title}</h3>
                <dl className="mt-1.5 divide-y rounded-lg border">
                  {s.rows.map(([label, value], i) => (
                    <div key={i} className="grid gap-x-3 gap-y-0.5 p-2.5 text-sm sm:grid-cols-[14rem_minmax(0,1fr)]"><dt className="text-muted-foreground">{label}</dt><dd className="whitespace-pre-wrap break-words text-foreground">{value}</dd></div>
                  ))}
                </dl>
              </section>
            ))}
            {events.data?.length ? (
              <section aria-label="History"><h3 className="text-sm font-semibold text-foreground">History</h3>
                <ul className="mt-1.5 space-y-0.5 text-sm text-muted-foreground">{events.data.map((e) => <li key={e.id}>{formatTimestamp(e.occurred_at, timezone)} · {EVENT_LABEL[e.action] ?? e.action}</li>)}</ul>
              </section>
            ) : null}
            {canDecide && mode === "review" ? (
              <section aria-label="Decision" className="space-y-4 rounded-lg border bg-muted/40 p-4">
                <h3 className="text-sm font-semibold text-foreground">Approve Into Your Records</h3>
                {matches.error ? <p role="alert" className="text-sm text-destructive">{friendlyError(matches.error)}</p> : null}
                {likely.length ? (
                  <div role="note" className="rounded-md border border-warning/40 bg-warning-surface p-3 text-sm text-warning-foreground">
                    <p className="font-semibold">Possible duplicate{likely.length === 1 ? "" : "s"} found</p>
                    <ul className="mt-1 list-disc pl-5">{likely.map((m) => <li key={m.id}>{m.name}{m.active ? "" : " (inactive)"}: {m.reasons.map((r) => MATCH_REASON[r] ?? r).join(", ")}</li>)}</ul>
                  </div>
                ) : matches.isSuccess ? <p className="text-sm text-muted-foreground">No existing client matches this company's name, company number, VAT number or contact emails.</p> : null}
                {o.client_id ? <p className="text-sm text-foreground">This form is for the existing client <span className="font-semibold">{linked?.name ?? "Client"}</span>.</p> : (
                  <div className="grid gap-1"><Label htmlFor="or-target">Client</Label>
                    <Select value={target} onValueChange={(v) => { setTarget(v); setApply([]); setProblem(null); }}>
                      <SelectTrigger id="or-target"><SelectValue /></SelectTrigger>
                      <SelectContent><SelectItem value="new">Create a new client</SelectItem>{clients.map((c) => <SelectItem key={c.id} value={c.id}>Link to {c.name}{c.active ? "" : " (inactive)"}</SelectItem>)}</SelectContent>
                    </Select></div>
                )}
                {target === "new" ? (
                  <>
                    <div className="grid gap-1"><Label htmlFor="or-name">New Client Name</Label><Input id="or-name" maxLength={200} value={clientName} onChange={(e) => { setClientName(e.target.value); setProblem(null); }} /></div>
                    {likely.length ? <div className="flex items-start gap-2.5"><Checkbox id="or-different" checked={different} onCheckedChange={(c) => { setDifferent(c === true); setProblem(null); }} className="mt-0.5" /><Label htmlFor="or-different" className="text-sm font-normal leading-snug">I have checked: this is a different company from the possible duplicates above</Label></div> : null}
                  </>
                ) : linked ? (
                  <div className="space-y-2">
                    <p className="text-sm text-muted-foreground">Saved details for {linked.name} are never overwritten automatically. {diffs.length ? (linked.verified ? "This client's details are verified, so differences below can only be changed through a reviewed change on the client's profile." : "Tick any difference you want to apply; the rest stay as they are.") : "The form matches what is saved."}</p>
                    {diffs.map((d) => (
                      <div key={d.key} className="flex items-start gap-2.5 rounded-md border bg-card p-2.5">
                        <Checkbox id={`or-apply-${d.key}`} disabled={linked.verified} checked={apply.includes(d.key)} onCheckedChange={(c) => setApply((a) => (c === true ? [...a, d.key] : a.filter((k) => k !== d.key)))} className="mt-0.5" />
                        <Label htmlFor={`or-apply-${d.key}`} className="grid gap-0.5 text-sm font-normal leading-snug"><span className="font-medium">{d.label}</span><span className="break-words">Form: {d.submitted}</span><span className="break-words text-muted-foreground">Saved: {d.current || "nothing saved"}</span></Label>
                      </div>
                    ))}
                    <Button asChild size="sm" variant="outline"><Link to="/t/$tenantId/clients/$clientId" params={{ tenantId, clientId: linked.id }}>Open Client Profile</Link></Button>
                  </div>
                ) : null}
                <p className="text-sm text-muted-foreground">Contacts on the form are added to the client. A contact whose email is already on record is left exactly as it is.</p>
                {o.for_opportunity_id ? <p className="text-sm font-medium text-foreground">This form links to the enquiry it was sent from. No second enquiry or reference is created.</p> : o.kind !== "update" ? (
                  <>
                    {candidates.length ? <div className="grid gap-1"><Label htmlFor="or-link">Link To An Existing Enquiry</Label><select id="or-link" className="h-9 rounded-md border bg-background px-3 text-sm" value={linkOpp} onChange={(e) => { setLinkOpp(e.target.value); setMakeOpp(false); }}><option value="">Do not link an enquiry</option>{candidates.map((x) => <option key={x.id} value={x.id}>{x.reference ? `${x.reference} · ` : ""}{x.title}</option>)}</select></div> : null}
                    {!linkOpp ? <div className="flex items-start gap-2.5"><Checkbox id="or-opp" checked={makeOpp} onCheckedChange={(c) => setMakeOpp(c === true)} className="mt-0.5" /><Label htmlFor="or-opp" className="text-sm font-normal leading-snug">Create a new enquiry for new work (no new enquiry by default)</Label></div> : null}
                    {makeOpp && candidates.length ? <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={newWork} onChange={(e) => setNewWork(e.target.checked)} />I have checked this is new work, not one of the enquiries above.</label> : null}
                    {makeOpp ? <div className="grid gap-1"><Label htmlFor="or-title">Opportunity Title</Label><Input id="or-title" maxLength={200} value={title} onChange={(e) => { setTitle(e.target.value); setProblem(null); }} /></div> : null}
                    {makeOpp && numState !== "off" ? (
                      <div role="group" aria-label="Official reference" className="space-y-3 rounded-md border bg-card p-3">
                        <p className="text-sm text-muted-foreground">The new enquiry takes its official reference as it is created and keeps it whatever the outcome.</p>
                        {spare.length ? (
                          <div className="grid gap-1"><Label htmlFor="or-number">Number</Label>
                            <select id="or-number" value={numberId} onChange={(e) => { setNumberId(e.target.value); setProblem(null); }} className="h-9 rounded-md border border-input bg-background px-3 text-sm">
                              <option value="">{numState === "live" ? "Issue the next number" : "Choose a registered historic reference"}</option>
                              {spare.map((r) => <option key={r.id} value={r.id}>{r.reference}{r.title ? ` · ${r.title}` : ""}</option>)}
                            </select></div>
                        ) : null}
                        {numberId ? <p className="text-sm text-muted-foreground">The enquiry takes this reference exactly as registered. No new number is used.</p> : numState === "live" ? (
                          <>
                            <CodeFields id="or" sector={sector} service={service} onSector={(v) => { setSector(v); setProblem(null); }} onService={(v) => { setService(v); setProblem(null); }} errors={codeErrors} />
                            <ReferencePreview reference={previewNextReference(numbering.data?.settings, numbering.data?.company ?? "", todayIn(ctx.tenant?.timezone ?? "Europe/London"), sector, service)} fallback="Choose a sector and a service to see the reference." />
                          </>
                        ) : (
                          <p className="rounded-md border px-3 py-2 text-sm text-warning-foreground" style={{ borderColor: "var(--warning)", background: "var(--warning-surface)" }} role="status">
                            No new number can be issued yet: an Owner/Admin must confirm the next number in Settings &gt; Project numbering. Untick the opportunity above to approve this form without creating one.
                          </p>
                        )}
                      </div>
                    ) : null}
                  </>
                ) : null}
                <p className="text-sm text-muted-foreground">Purchase order, invoicing and terms answers stay on this form for reference; they do not change any commercial settings.</p>
                <div className="flex items-start gap-2.5"><Checkbox id="or-confirm" checked={confirmed} onCheckedChange={(c) => { setConfirmed(c === true); setProblem(null); }} className="mt-0.5" /><Label htmlFor="or-confirm" className="text-sm font-normal leading-snug">I have reviewed this form and want to approve it. This can be done once.</Label></div>
                {problem ? <p role="alert" className="text-sm text-destructive">{problem}</p> : null}
                <div className="flex flex-wrap gap-2">
                  <Button disabled={approve.isPending || matches.isPending} onClick={goApprove}>{approve.isPending ? "Approving…" : "Approve"}</Button>
                  <Button variant="outline" onClick={() => { setMode("correct"); setProblem(null); }}>Request Corrections</Button>
                </div>
              </section>
            ) : null}
            {canDecide && mode === "correct" ? (
              <section aria-label="Request corrections" className="space-y-3 rounded-lg border bg-muted/40 p-4">
                <h3 className="text-sm font-semibold text-foreground">Request Corrections</h3>
                <p className="text-sm text-muted-foreground">The client sees your note above their earlier answers and submits again. You will get a new single-use link to share; this submission is kept.</p>
                <div className="grid gap-1"><Label htmlFor="or-note">What needs correcting?</Label><Textarea id="or-note" rows={3} maxLength={2000} value={note} onChange={(e) => { setNote(e.target.value); setProblem(null); }} /></div>
                {problem ? <p role="alert" className="text-sm text-destructive">{problem}</p> : null}
                <div className="flex flex-wrap gap-2">
                  <Button disabled={sendBack.isPending} onClick={() => (note.trim().length < 3 ? setProblem("Say what needs correcting.") : sendBack.mutate())}>Send back and make a new link</Button>
                  <Button variant="outline" onClick={() => { setMode("review"); setProblem(null); }}>Back To Review</Button>
                </div>
              </section>
            ) : null}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
