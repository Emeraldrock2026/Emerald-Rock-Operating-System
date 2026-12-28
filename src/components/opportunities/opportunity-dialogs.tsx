import { SharePointSetupField, SetupTeamReminder } from "@/components/projects/sharepoint-folder";
import { checkSetupSharePointLink } from "@/lib/domain/sharepoint-link";
import { saveSharePointLinkAtSetup } from "@/lib/sharepoint-link-data";
import { useState, type KeyboardEvent } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormDialog, TextField } from "@/components/finance/cash-parts";
import { friendlyError } from "@/lib/db-errors";
import { formatDateGB, formatTimestamp, todayIn } from "@/lib/domain/dates";
import { checkAppointment, checkOpportunity, isOpenStage, keyDates, missingInputs, OPEN_STAGES, STAGE_LABEL, weightedFee, type AppointmentForm, type Opportunity, type OpportunityForm, type Stage } from "@/lib/domain/opportunities";
import { addClient, addClientContact, clientContactsQuery } from "@/lib/client-profile-data";
import { clientsQuery } from "@/lib/projects-data";
import { clientActivitiesQuery, confirmAppointment, opportunityEventsQuery, receiveEnquiry, saveOpportunity, setOpportunityStage } from "@/lib/opportunities-data";
import { proposalRevisionsQuery } from "@/lib/proposals-data";
import { commissionStateQuery } from "@/lib/commission-data";
import { useTenant } from "@/lib/use-tenant";
import { CodeFields, ReferencePreview } from "@/components/numbering/code-fields";
import { numberingState, previewNextReference } from "@/lib/domain/project-numbering";
import { can } from "@/lib/domain/permissions";
import { numberingQuery, registerQuery, reserveOpportunityNumber } from "@/lib/numbering-data";
import { ActivityList, type Names } from "./activity";
import { AreaField, CHECK_FORM, DueBadge, money, SelectField, StageBadge, useBdAction } from "./parts";

export interface Lookups {
  clients: { id: string; name: string; active: boolean }[];
  people: { id: string; full_name: string; active: boolean; user_id: string | null }[];
  clientName: (id: string) => string; person: Names;
}

const blank = (clientId: string): OpportunityForm => ({ client_id: clientId, contact_id: "", owner_employee_id: "", title: "", scope: "", stage: "enquiry", submission_deadline: "", decision_date: "",
  delivery_start: "", delivery_end: "", fee: "", estimated_hours: "", win_probability: "", next_action: "", next_action_date: "" });
const fromOpp = (o: Opportunity): OpportunityForm => ({
  client_id: o.client_id, contact_id: o.contact_id ?? "", owner_employee_id: o.owner_employee_id ?? "", title: o.title, scope: o.scope, stage: o.stage,
  submission_deadline: o.submission_deadline ?? "", decision_date: o.decision_date ?? "", delivery_start: o.delivery_start ?? "", delivery_end: o.delivery_end ?? "",
  fee: o.fee === null ? "" : String(o.fee), estimated_hours: o.estimated_hours === null ? "" : String(o.estimated_hours), win_probability: o.win_probability === null ? "" : String(o.win_probability),
  next_action: o.next_action, next_action_date: o.next_action_date ?? "",
});

type Added = { id: string; name: string; active: boolean };
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** A small form inside the opportunity form for a missing client or contact. Enter adds it instead of submitting the opportunity. */
function QuickAdd({ id, title, note, withEmail, pending, error, onAdd, onCancel }: {
  id: string; title: string; note: string; withEmail?: boolean; pending: boolean; error: string | null; onAdd: (v: { name: string; email: string }) => void; onCancel: () => void;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [problem, setProblem] = useState<string>();
  const go = () => {
    const n = name.trim(), e = email.trim();
    if (!n || n.length > 200) { setProblem("Enter a name, up to 200 characters."); return; }
    if (e && !EMAIL.test(e)) { setProblem("Enter a full email address, such as name@company.co.uk, or leave it empty."); return; }
    setProblem(undefined);
    onAdd({ name: n, email: e });
  };
  const enter = (ev: KeyboardEvent<HTMLInputElement>) => { if (ev.key === "Enter") { ev.preventDefault(); go(); } };
  const shown = problem ?? error;
  return (
    <fieldset className="space-y-3 rounded-md border border-border bg-muted/40 p-3 sm:col-span-2">
      <legend className="px-1 text-sm font-semibold text-foreground">{title}</legend>
      <p className="text-xs text-muted-foreground">{note}</p>
      <div className={`grid gap-3 ${withEmail ? "sm:grid-cols-2" : ""}`}>
        <div className="space-y-1.5"><Label htmlFor={`${id}-name`}>Name</Label><Input id={`${id}-name`} value={name} maxLength={200} autoFocus onChange={(e) => setName(e.target.value)} onKeyDown={enter} aria-invalid={!!shown} /></div>
        {withEmail ? <div className="space-y-1.5"><Label htmlFor={`${id}-email`}>Email (Optional)</Label><Input id={`${id}-email`} type="email" value={email} maxLength={200} onChange={(e) => setEmail(e.target.value)} onKeyDown={enter} /></div> : null}
      </div>
      {shown ? <p role="alert" className="text-xs text-destructive">{shown}</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" disabled={pending} onClick={go}>{pending ? "Adding…" : title}</Button>
        <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={onCancel}>Cancel</Button>
      </div>
    </fieldset>
  );
}

/** Adds or changes an opportunity. Empty fee, hours and probability stay "not entered"; the stage of an existing one changes only through its own step. */
export function OpportunityFormDialog({ tenantId, existing, defaultClient, lookups, onClose, onSaved, submitLabel }: { tenantId: string; existing: Opportunity | null; defaultClient?: string; lookups: Lookups; onClose: () => void; onSaved?: (id: string) => void; submitLabel?: string }) {
  const workflow = useQuery({ ...commissionStateQuery(tenantId, { opportunityId: existing?.id ?? null }), enabled: !!existing });
  const hasWorkflow = !!workflow.data?.id;
  const [requestId] = useState(() => crypto.randomUUID());
  // The version is fixed when the form opens: if someone else saves meanwhile, this save is refused instead of overwriting theirs.
  const [baseVersion] = useState(existing?.version);
  const [f, setF] = useState<OpportunityForm>(() => (existing ? fromOpp(existing) : blank(defaultClient ?? "")));
  const [errors, setErrors] = useState<Partial<Record<keyof OpportunityForm, string>>>({});
  const set = (k: keyof OpportunityForm) => (v: string) => setF((p) => ({ ...p, [k]: v, ...(k === "client_id" ? { contact_id: "" } : {}) }));
  const { ctx } = useTenant();
  const queryClient = useQueryClient();
  const manage = ctx.access ? can(ctx.access, "clients.manage") : false;
  // Read here as well as in the page, so a client added moments ago is offered and a failed read is said rather than hidden.
  const clients = useQuery(clientsQuery(tenantId));
  const contacts = useQuery({ ...clientContactsQuery(tenantId, f.client_id), enabled: !!f.client_id });
  const [quick, setQuick] = useState<"client" | "contact" | null>(null);
  const [addedClients, setAddedClients] = useState<Added[]>([]);
  const [addedContacts, setAddedContacts] = useState<(Added & { client_id: string })[]>([]);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["tenant", tenantId] });
  const newClient = useMutation({
    mutationFn: (v: { name: string }) => addClient(tenantId, v.name),
    onSuccess: (c) => { setAddedClients((p) => [...p, c]); setF((p) => ({ ...p, client_id: c.id, contact_id: "" })); setErrors(({ client_id: _gone, ...rest }) => rest); setQuick(null); toast.success(`${c.name} added as a client.`); },
    onSettled: refresh,
  });
  const newContact = useMutation({
    mutationFn: (v: { name: string; email: string }) => addClientContact(tenantId, f.client_id, v.name, v.email),
    onSuccess: (c) => { setAddedContacts((p) => [...p, { ...c, client_id: f.client_id }]); setF((p) => ({ ...p, contact_id: c.id })); setQuick(null); toast.success(`${c.name} added as a contact.`); },
    onSettled: refresh,
  });
  const clientOptions = [...(clients.data ?? lookups.clients), ...addedClients.filter((a) => !(clients.data ?? lookups.clients).some((c) => c.id === a.id))];
  const contactOptions = [...(contacts.data ?? []), ...addedContacts.filter((a) => a.client_id === f.client_id && !(contacts.data ?? []).some((c) => c.id === a.id))];
  const clientName = clientOptions.find((c) => c.id === f.client_id)?.name ?? "this client";
  const numbering = useQuery({ ...numberingQuery(tenantId), enabled: !existing });
  const state = existing ? "off" : numberingState(numbering.data?.settings);
  const admin = ctx.access ? can(ctx.access, "tenant.settings.manage") : false;
  const register = useQuery({ ...registerQuery(tenantId), enabled: !existing && state !== "off" && admin });
  const spare = (register.data ?? []).filter((n) => n.source === "historic" && !n.project_id && !n.opportunity_id);
  const [sector, setSector] = useState("");
  const [service, setService] = useState("");
  const [numberId, setNumberId] = useState("");
  const [codeErrors, setCodeErrors] = useState<{ sector?: string; service?: string }>({});
  const blocked = !existing && (numbering.isPending || !!numbering.error || (state === "awaiting" && !numberId));
  const save = useBdAction(tenantId, async () => {
    const r = checkOpportunity(f);
    if (!r.ok) { setErrors(r.errors); throw new Error(CHECK_FORM); }
    setErrors({});
    if (existing) { setCodeErrors({}); return saveOpportunity(tenantId, r.value, requestId, baseVersion !== undefined ? { id: existing.id, version: baseVersion } : null); }
    // A new enquiry takes its official reference in the same step: the database issues the number, never this form.
    if (state === "off") return receiveEnquiry(tenantId, r.value, requestId);
    if (numberId) return receiveEnquiry(tenantId, r.value, requestId, { numberId });
    const ce = { ...(sector ? {} : { sector: "Choose a sector." }), ...(service ? {} : { service: "Choose a service." }) };
    setCodeErrors(ce);
    if (Object.keys(ce).length) throw new Error(CHECK_FORM);
    return receiveEnquiry(tenantId, r.value, requestId, { sector, service });
  }, existing ? "Opportunity saved." : "Enquiry logged.", (id) => (onSaved ? onSaved(id) : onClose()));
  return (
    <FormDialog title={existing ? "Change Enquiry" : "New Enquiry"} description="Prospective work only. It never reaches the planner, finance or cash until an appointment is confirmed and a project exists."
      submit={existing ? "Save Changes" : submitLabel ?? "Log Enquiry"} pending={save.isPending} onClose={onClose} onSubmit={() => { if (blocked) toast.error(state === "awaiting" ? "No reference can be issued until the next project number is confirmed in Settings > Project numbering." : "The numbering settings are still loading. Try again in a moment."); else save.mutate(); }}>
      {!existing && numbering.error ? <p role="alert" className="text-sm text-destructive">The numbering settings couldn't be loaded: {friendlyError(numbering.error)}</p> : null}
      {!existing && state !== "off" ? (
        <fieldset className="space-y-3 rounded-md border border-border p-3" aria-label="Official reference">
          <legend className="px-1 text-sm font-medium">Official Reference</legend>
          <p className="text-xs text-muted-foreground">Every new enquiry takes its ERC reference when it is logged. It stays with the work whether it is won, lost or not bid, and becomes the project reference on appointment.</p>
          {spare.length ? (
            <SelectField id="opp-number" label="Number" value={numberId} onChange={setNumberId} hint="Use a registered historic reference only when this enquiry was already given one.">
              <option value="">{state === "live" ? "Issue the next number automatically" : "Choose a registered historic reference"}</option>
              {spare.map((n) => <option key={n.id} value={n.id}>{n.reference}{n.title ? ` · ${n.title}` : ""}</option>)}
            </SelectField>
          ) : null}
          {numberId ? <p className="text-sm text-muted-foreground">The enquiry takes this reference exactly as registered. No new number is used.</p> : state === "live" ? (
            <>
              <CodeFields id="opp" sector={sector} service={service} onSector={setSector} onService={setService} errors={codeErrors} />
              <ReferencePreview reference={previewNextReference(numbering.data?.settings, numbering.data?.company ?? "", todayIn(ctx.tenant?.timezone ?? "Europe/London"), sector, service)} fallback="Choose a sector and a service to see the reference." />
            </>
          ) : (
            <p className="rounded-md border px-3 py-2 text-sm text-warning-foreground" style={{ borderColor: "var(--warning)", background: "var(--warning-surface)" }} role="status">
              This enquiry can't be logged yet: the next project number hasn't been confirmed, so no reference can be issued.{" "}
              {admin ? <Link to="/t/$tenantId/settings/numbering" params={{ tenantId }} className="font-medium underline underline-offset-4">Confirm the next number in Project numbering</Link> : "Ask an Owner/Admin to confirm it in Settings > Project numbering."}
            </p>
          )}
        </fieldset>
      ) : null}
      <TextField id="opp-title" label="Title" value={f.title} onChange={set("title")} maxLength={200} error={errors.title} />
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField id="opp-client" label="Client" value={f.client_id} onChange={set("client_id")} error={errors.client_id}>
          <option value="">Choose a client</option>
          {clientOptions.filter((c) => c.active || c.id === existing?.client_id).map((c) => <option key={c.id} value={c.id}>{c.name}{c.active ? "" : " (inactive)"}</option>)}
        </SelectField>
        <SelectField id="opp-contact" label="Contact (Optional)" value={f.contact_id} onChange={set("contact_id")}
          {...(!f.client_id ? { hint: "Choose the client first." } : contacts.isPending ? { hint: "Loading this client's contacts…" } : contactOptions.length === 0 ? { hint: "This client has no contacts yet." } : {})}>
          <option value="">Not chosen</option>
          {contactOptions.filter((c) => c.active || c.id === existing?.contact_id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </SelectField>
        {clients.error ? <p role="alert" className="text-xs text-destructive sm:col-span-2">The client list couldn't be loaded: {friendlyError(clients.error)}</p> : null}
        {contacts.error ? <p role="alert" className="text-xs text-destructive sm:col-span-2">This client's contacts couldn't be loaded: {friendlyError(contacts.error)}</p> : null}
        {manage && !quick ? (
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <Button type="button" size="sm" variant="outline" onClick={() => { newClient.reset(); setQuick("client"); }}>New Client</Button>
            <Button type="button" size="sm" variant="outline" disabled={!f.client_id} onClick={() => { newContact.reset(); setQuick("contact"); }}>New Contact</Button>
          </div>
        ) : null}
        {quick === "client" ? <QuickAdd id="quick-client" title="Add Client" note="Saved straight away as a new client of this business. The rest of their profile can be filled in under Clients." pending={newClient.isPending}
          error={newClient.error ? friendlyError(newClient.error) : null} onAdd={(v) => newClient.mutate(v)} onCancel={() => setQuick(null)} /> : null}
        {quick === "contact" ? <QuickAdd id="quick-contact" title="Add Contact" note={`Saved straight away as a contact at ${clientName}.`} withEmail pending={newContact.isPending}
          error={newContact.error ? friendlyError(newContact.error) : null} onAdd={(v) => newContact.mutate(v)} onCancel={() => setQuick(null)} /> : null}
        <SelectField id="opp-owner" label="Responsible Person" value={f.owner_employee_id} onChange={set("owner_employee_id")}>
          <option value="">Not assigned</option>
          {lookups.people.filter((e) => e.active || e.id === existing?.owner_employee_id).map((e) => <option key={e.id} value={e.id}>{e.full_name}{e.active ? "" : " (inactive)"}</option>)}
        </SelectField>
        {existing ? null : (
          <SelectField id="opp-stage" label="Stage" value={f.stage} onChange={set("stage")}>{OPEN_STAGES.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}</SelectField>
        )}
      </div>
      <AreaField id="opp-scope" label="Scope" value={f.scope} onChange={set("scope")} maxLength={2000} error={errors.scope} />
      {existing ? null : <p className="text-sm text-muted-foreground">The next action, its owner and its due date are set on the enquiry's workflow, which opens as soon as this is logged.</p>}
      <div className="grid gap-4 sm:grid-cols-3">
        <TextField id="opp-fee" label="Fee excl. VAT (£)" value={f.fee} onChange={set("fee")} inputMode="decimal" error={errors.fee} />
        <TextField id="opp-hours" label="Estimated Hours" value={f.estimated_hours} onChange={set("estimated_hours")} inputMode="decimal" error={errors.estimated_hours} />
        <TextField id="opp-prob" label="Win Probability (%)" value={f.win_probability} onChange={set("win_probability")} inputMode="decimal" error={errors.win_probability} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField id="opp-sub" label="Submission Deadline" type="date" value={f.submission_deadline} onChange={set("submission_deadline")} error={errors.submission_deadline} />
        <TextField id="opp-dec" label="Decision Date" type="date" value={f.decision_date} onChange={set("decision_date")} error={errors.decision_date} />
        <TextField id="opp-ds" label="Expected Delivery From" type="date" value={f.delivery_start} onChange={set("delivery_start")} error={errors.delivery_start} />
        <TextField id="opp-de" label="Expected Delivery To" type="date" value={f.delivery_end} onChange={set("delivery_end")} error={errors.delivery_end} />
        {existing && !hasWorkflow ? <>
          <TextField id="opp-next" label="Next Action" value={f.next_action} onChange={set("next_action")} maxLength={300} error={errors.next_action} />
          <TextField id="opp-next-date" label="Next Action Date" type="date" value={f.next_action_date} onChange={set("next_action_date")} error={errors.next_action_date} /></> : null}
      </div>
    </FormDialog>
  );
}

/** Moves an opportunity between open stages, closes it as lost or no bid with a reason, or reopens it. Won is only set by a confirmed appointment. */
export function StageDialog({ tenantId, opportunity, onClose }: { tenantId: string; opportunity: Opportunity; onClose: () => void }) {
  const choices = ([...OPEN_STAGES, "lost", "no_bid"] as Stage[]).filter((s) => s !== opportunity.stage);
  const [stage, setStage] = useState<Stage>(choices[0] ?? "lost");
  const [baseVersion] = useState(opportunity.version);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string>();
  const closing = stage === "lost" || stage === "no_bid";
  const save = useBdAction(tenantId, async () => {
    if (closing && reason.trim().length < 3) { setError("Say why, in a few words."); throw new Error(CHECK_FORM); }
    setError(undefined);
    await setOpportunityStage(tenantId, opportunity.id, stage, reason.trim(), baseVersion);
  }, "Stage changed.", onClose);
  return (
    <FormDialog title="Change Stage" description={`${opportunity.title} is at ${STAGE_LABEL[opportunity.stage]}. Every change is kept in its history.`} submit="Change Stage" pending={save.isPending} onClose={onClose} onSubmit={() => save.mutate()}>
      <SelectField id="stage-to" label="New Stage" value={stage} onChange={(v) => setStage(v as Stage)} hint="To mark it won, use Confirm appointment instead.">
        {choices.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}
      </SelectField>
      <AreaField id="stage-reason" label={closing ? "Reason" : "Note (Optional)"} value={reason} onChange={setReason} maxLength={500} error={error} rows={2} />
    </FormDialog>
  );
}

/** The one step that marks an opportunity Won: the final fee and budget hours are typed, and one linked draft project is created with them. */
export interface AgreedFigures { revision: string; signed: boolean; feePence: number; hoursQty: number | null }
const plain = (hundredths: number) => (hundredths / 100).toFixed(2).replace(/\.00$/, "").replace(/(\.\d)0$/, "$1");
export function AppointmentDialog({ tenantId, opportunity, clientName, notice, agreed, onClose, onDone }: { tenantId: string; opportunity: Opportunity; clientName: string; notice?: { hold: string | null; text: string } | null;
  /** The fee and hours on the accepted proposal copy. They fill the form once; anything typed stays as typed, and a difference is pointed out. */ agreed?: AgreedFigures | null; onClose: () => void; onDone: (projectId: string) => void }) {
  const [requestId] = useState(() => crypto.randomUUID());
  const [f, setF] = useState<AppointmentForm>({ project_name: opportunity.title, start_date: opportunity.delivery_start ?? "", finish_date: opportunity.delivery_end ?? "", final_fee: agreed ? plain(agreed.feePence) : "", budget_hours: agreed && agreed.hoursQty !== null ? plain(agreed.hoursQty) : "", confirmed: false });
  const differs = !!agreed && ((f.final_fee.trim() !== "" && Number(f.final_fee) !== agreed.feePence / 100) || (agreed.hoursQty !== null && f.budget_hours.trim() !== "" && Number(f.budget_hours) !== agreed.hoursQty / 100));
  const [errors, setErrors] = useState<Partial<Record<keyof AppointmentForm, string>>>({});
  const set = (k: Exclude<keyof AppointmentForm, "confirmed">) => (v: string) => setF((p) => ({ ...p, [k]: v }));
  const [baseVersion] = useState(opportunity.version);
  const [reserved] = useState(opportunity.reference);
  const { ctx } = useTenant();
  const numbering = useQuery(numberingQuery(tenantId));
  const state = numberingState(numbering.data?.settings);
  const needCodes = state !== "off" && !reserved;
  const [sector, setSector] = useState("");
  const [service, setService] = useState("");
  const [codeErrors, setCodeErrors] = useState<{ sector?: string; service?: string }>({});
  const [spLink, setSpLink] = useState("");
  const [spError, setSpError] = useState<string | null>(null);
  const save = useBdAction(tenantId, async () => {
    const r = checkAppointment(f);
    // Checked before anything is created; blank is a skip.
    const sp = checkSetupSharePointLink(spLink);
    setSpError(sp.ok ? null : sp.text);
    const ce = needCodes ? { ...(sector ? {} : { sector: "Choose a sector." }), ...(service ? {} : { service: "Choose a service." }) } : {};
    setCodeErrors(ce);
    if (!r.ok) { setErrors(r.errors); throw new Error(CHECK_FORM); }
    setErrors({});
    if (Object.keys(ce).length || !sp.ok) throw new Error(CHECK_FORM);
    const projectId = await confirmAppointment(tenantId, opportunity.id, baseVersion, requestId, r.value, needCodes ? { sector, service } : undefined);
    const linkError = await saveSharePointLinkAtSetup(tenantId, projectId, sp.url);
    if (linkError) toast.error(linkError);
    return projectId;
  }, "Appointment confirmed. The project has been created as a draft.", onDone);
  return (
    <FormDialog title="Confirm Appointment" description={`Marks this opportunity won and creates one draft project for ${clientName} with the fee and hours below. This can't be undone here.`}
      submit="Confirm And Create Project" pending={save.isPending} onClose={onClose} onSubmit={() => save.mutate()}>
      {notice ? <div role="status" aria-label="Proposal and purchase order" className="rounded-md border border-border bg-muted/50 px-3 py-2 text-sm text-foreground"><p>{notice.text}</p>{notice.hold ? <p className="mt-1 font-medium text-destructive">{notice.hold} The appointment will be refused until then.</p> : null}</div> : null}
      <TextField id="app-name" label="Project Name" value={f.project_name} onChange={set("project_name")} maxLength={200} error={errors.project_name} />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField id="app-start" label="Project Start" type="date" value={f.start_date} onChange={set("start_date")} error={errors.start_date} />
        <TextField id="app-finish" label="Planned Finish" type="date" value={f.finish_date} onChange={set("finish_date")} error={errors.finish_date} />
        <TextField id="app-fee" label="Final agreed fee excl. VAT (£)" value={f.final_fee} onChange={set("final_fee")} inputMode="decimal" error={errors.final_fee}
          hint={agreed ? `Filled from ${agreed.signed ? "the signed copy" : "the newest final copy"}, Rev ${agreed.revision}: ${money(agreed.feePence / 100)} excluding VAT.` : opportunity.fee === null ? "No fee was estimated on the opportunity." : `Estimated on the opportunity: ${money(opportunity.fee)}.`} />
        <TextField id="app-hours" label="Budget Hours" value={f.budget_hours} onChange={set("budget_hours")} inputMode="decimal" error={errors.budget_hours}
          hint={agreed && agreed.hoursQty !== null ? `Filled from Rev ${agreed.revision}: ${plain(agreed.hoursQty)} h including the two set-up hours.` : opportunity.estimated_hours === null ? "No hours were estimated on the opportunity." : `Estimated on the opportunity: ${opportunity.estimated_hours} h.`} />
      </div>
      {differs && agreed ? <p role="alert" className="rounded-md border px-3 py-2 text-sm text-warning-foreground" style={{ borderColor: "var(--warning)", background: "var(--warning-surface)" }}>
        These figures differ from proposal Rev {agreed.revision} ({money(agreed.feePence / 100)}{agreed.hoursQty !== null ? `, ${plain(agreed.hoursQty)} h` : ""}). Check them against the purchase order before confirming; what you type here is what the project is created with.</p> : null}
      {reserved ? <p className="rounded-md border border-border bg-muted/50 px-3 py-2 text-sm text-foreground">The project takes the number already reserved for this opportunity: <span className="font-mono font-semibold">{reserved}</span>.</p> : null}
      {needCodes && state === "live" ? (
        <>
          <CodeFields id="app" sector={sector} service={service} onSector={setSector} onService={setService} errors={codeErrors} />
          <ReferencePreview reference={previewNextReference(numbering.data?.settings, numbering.data?.company ?? "", todayIn(ctx.tenant?.timezone ?? "Europe/London"), sector, service)} fallback="No number was reserved for this opportunity. Choose a sector and a service to see the project reference." />
        </>
      ) : null}
      {needCodes && state === "awaiting" ? <p className="rounded-md border px-3 py-2 text-sm text-warning-foreground" style={{ borderColor: "var(--warning)", background: "var(--warning-surface)" }} role="status">No project number can be issued yet: an Owner/Admin must confirm the next number in Settings &gt; Project numbering before this appointment can be confirmed.</p> : null}
      <SharePointSetupField id="app-sharepoint" value={spLink} onChange={(v) => { setSpLink(v); if (spError) setSpError(null); }} error={spError} />
      <SetupTeamReminder fromEnquiry />
      <div className="space-y-1.5">
        <div className="flex items-start gap-2">
          <Checkbox id="app-confirm" checked={f.confirmed} onCheckedChange={(v) => setF((p) => ({ ...p, confirmed: v === true }))} aria-invalid={!!errors.confirmed} className="mt-0.5" />
          <Label htmlFor="app-confirm" className="font-normal leading-snug">The client has appointed the business for this work, at this fee.</Label>
        </div>
        {errors.confirmed ? <p className="text-xs text-destructive">{errors.confirmed}</p> : null}
      </div>
      <p className="text-xs text-muted-foreground">The project starts as a Draft with its own reference, so nothing can be planned or billed against it until you make it Active. The opportunity keeps its history and its original estimates.</p>
    </FormDialog>
  );
}

const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="min-w-0"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="break-words text-sm text-foreground">{children}</dd></div>
);
const dateOr = (d: string | null) => (d ? formatDateGB(d) : "Not set");

/** Gives an enquiry its official reference. Nothing is taken until this is saved; the number then stays with the work, won or lost.
 * A closed enquiry keeps its outcome; a won one takes exactly the reference its project already holds. */
export function ReserveNumberDialog({ tenantId, opportunity, onClose }: { tenantId: string; opportunity: Opportunity; onClose: () => void }) {
  const { ctx } = useTenant();
  const [baseVersion] = useState(opportunity.version);
  const owner = ctx.access ? can(ctx.access, "tenant.settings.manage") : false;
  const numbering = useQuery(numberingQuery(tenantId));
  const state = numberingState(numbering.data?.settings);
  const register = useQuery({ ...registerQuery(tenantId), enabled: owner });
  const spare = (register.data ?? []).filter((r) => r.source === "historic" && !r.project_id && !r.opportunity_id);
  const [numberId, setNumberId] = useState("");
  const [sector, setSector] = useState("");
  const [service, setService] = useState("");
  const [errors, setErrors] = useState<{ sector?: string; service?: string }>({});
  const won = opportunity.stage === "won";
  const closed = !isOpenStage(opportunity.stage);
  const save = useBdAction(tenantId, async () => {
    if (won) return reserveOpportunityNumber(tenantId, opportunity.id, baseVersion, "project");
    if (numberId) return reserveOpportunityNumber(tenantId, opportunity.id, baseVersion, { numberId });
    const e = { ...(sector ? {} : { sector: "Choose a sector." }), ...(service ? {} : { service: "Choose a service." }) };
    setErrors(e);
    if (Object.keys(e).length) throw new Error(CHECK_FORM);
    return reserveOpportunityNumber(tenantId, opportunity.id, baseVersion, { sector, service });
  }, "Reference assigned.", onClose);
  return (
    <FormDialog title={closed ? "Assign Reference" : "Reserve Project Number"} description={won ? `${opportunity.title} takes exactly the reference its project already holds. No new number is used and nothing else changes.`
      : closed ? `Gives ${opportunity.title} its official reference. The enquiry stays ${STAGE_LABEL[opportunity.stage].toLowerCase()}: it is not reopened and its outcome does not change. The number is never reused.`
      : `Gives ${opportunity.title} its project number now, for the proposal. The same number becomes the project reference if the work is won, whatever the year then. It is never reused if the work is lost.`}
      submit={closed ? "Assign Reference" : "Reserve Number"} pending={save.isPending} onClose={onClose} onSubmit={() => save.mutate()}>
      {won ? <p className="text-sm text-muted-foreground">If the project has no registered reference yet, give it one in Settings &gt; Project numbering first.</p> : null}
      {!won && spare.length ? (
        <SelectField id="res-number" label="Number" value={numberId} onChange={setNumberId} hint="Use a registered historic reference when the proposal was already issued with one.">
          <option value="">{state === "live" ? "Issue the next number" : "Choose a registered historic reference"}</option>
          {spare.map((r) => <option key={r.id} value={r.id}>{r.reference}{r.title ? ` · ${r.title}` : ""}</option>)}
        </SelectField>
      ) : null}
      {won ? null : numberId ? <p className="text-sm text-muted-foreground">The opportunity takes this reference exactly as registered. No new number is used.</p> : state === "live" ? (
        <>
          <CodeFields id="res" sector={sector} service={service} onSector={setSector} onService={setService} errors={errors} />
          <ReferencePreview reference={previewNextReference(numbering.data?.settings, numbering.data?.company ?? "", todayIn(ctx.tenant?.timezone ?? "Europe/London"), sector, service)} fallback="Choose a sector and a service to see the reference." />
        </>
      ) : (
        <p className="rounded-md border px-3 py-2 text-sm text-warning-foreground" style={{ borderColor: "var(--warning)", background: "var(--warning-surface)" }} role="status">
          No new number can be issued yet: an Owner/Admin must confirm the next number in Settings &gt; Project numbering. This opportunity stays logged without a number until then.
        </p>
      )}
    </FormDialog>
  );
}

export type Doing = "edit" | "stage" | "appoint" | "activity" | "number";

/** Everything about one opportunity: its figures, what is missing, its kept history, and its client activity. */
export function OpportunityDetail({ tenantId, opportunity: o, lookups, onClose, onDo, page = false, staged = false }: { tenantId: string; opportunity: Opportunity; lookups: Lookups; onClose: () => void; onDo: (d: Doing) => void;
  /** On the enquiry's page the workflow above owns the next action, the proposal and the appointment, so they are not offered a second time here. */ staged?: boolean;
  /** On the enquiry's own page the same content is drawn full width instead of in a dialog. */ page?: boolean }) {
  const { ctx } = useTenant();
  const timeZone = ctx.tenant?.timezone ?? "Europe/London";
  const today = todayIn(timeZone);
  const events = useQuery(opportunityEventsQuery(tenantId, o.id));
  const activities = useQuery(clientActivitiesQuery(tenantId, o.client_id));
  const contacts = useQuery(clientContactsQuery(tenantId, o.client_id));
  const contact: Names = (id) => contacts.data?.find((c) => c.id === id)?.name ?? null;
  const who = (userId: string | null) => lookups.people.find((p) => p.user_id && p.user_id === userId)?.full_name ?? "Recorded user";
  const open = isOpenStage(o.stage);
  const missing = missingInputs(o);
  const weighted = weightedFee(o);
  const linked = (activities.data ?? []).filter((a) => a.opportunity_id === o.id);
  const numbering = useQuery(numberingQuery(tenantId));
  const standard = numberingState(numbering.data?.settings) !== "off";
  const revisions = useQuery(proposalRevisionsQuery(tenantId, o.id));
  const body = (
    <>
        <div className="flex flex-wrap items-center gap-1.5">
          <StageBadge stage={o.stage} />
          {keyDates(o).map((k) => <DueBadge key={k.kind} due={k} today={today} />)}
        </div>
        {standard ? <p className="text-sm text-foreground">Project number: {o.reference ? <span className="font-mono font-semibold">{o.reference}</span> : <span className="text-muted-foreground">none reserved yet</span>}</p> : null}
        {o.stage === "won" && o.project_id ? (
          <p className="rounded-md border border-border bg-muted/50 p-3 text-sm text-foreground">
            Won on {dateOr(o.closed_on)} at {o.final_fee === null ? "a fee not recorded" : money(o.final_fee)} and {o.final_budget_hours ?? "—"} budget hours.{" "}
            <Link to="/t/$tenantId/projects/$projectId" params={{ tenantId, projectId: o.project_id }} className="font-medium underline underline-offset-4">Open the project</Link>
          </p>
        ) : null}
        {(o.stage === "lost" || o.stage === "no_bid") ? <p className="rounded-md border border-border bg-muted/50 p-3 text-sm text-foreground">{STAGE_LABEL[o.stage]} on {dateOr(o.closed_on)}. Reason: {o.close_reason || "not recorded"}</p> : null}
        {missing.length ? <p className="rounded-md border px-3 py-2 text-sm text-warning-foreground" style={{ borderColor: "var(--warning)", background: "var(--warning-surface)" }}>Not entered yet: {missing.join(", ")}.</p> : null}
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3">
          <Row label="Fee excl. VAT">{o.fee === null ? "Not entered" : money(o.fee)}</Row>
          <Row label="Win Probability">{o.win_probability === null ? "Not entered" : `${o.win_probability}%`}</Row>
          <Row label="Weighted Fee">{weighted === null ? "Can't be worked out" : money(weighted)}</Row>
          <Row label="Estimated Hours">{o.estimated_hours === null ? "Not entered" : `${o.estimated_hours} h`}</Row>
          <Row label="Responsible Person">{lookups.person(o.owner_employee_id) ?? "Not assigned"}</Row>
          <Row label="Submission Deadline">{dateOr(o.submission_deadline)}</Row>
          <Row label="Decision Date">{dateOr(o.decision_date)}</Row>
          <Row label="Expected Delivery">{o.delivery_start || o.delivery_end ? `${dateOr(o.delivery_start)} to ${dateOr(o.delivery_end)}` : "Not set"}</Row>
          {staged ? null : <Row label="Next Action">{o.next_action || "Not recorded"}{o.next_action_date ? ` · ${formatDateGB(o.next_action_date)}` : ""}</Row>}
        </dl>
        {o.scope ? <div><h3 className="text-xs text-muted-foreground">Scope</h3><p className="whitespace-pre-wrap break-words text-sm text-foreground">{o.scope}</p></div> : null}
        <div className="flex flex-wrap gap-2">
          {open && !staged ? <Button size="sm" onClick={() => onDo("appoint")}>Confirm Appointment</Button> : null}
          {open ? <Button size="sm" variant="outline" onClick={() => onDo("edit")}>Change Details</Button> : null}
          {standard && !o.reference ? <Button size="sm" variant="outline" onClick={() => onDo("number")}>{open ? "Reserve Project Number" : "Assign Reference"}</Button> : null}
          {o.stage !== "won" ? <Button size="sm" variant="outline" onClick={() => onDo("stage")}>{open ? "Change Stage" : "Reopen"}</Button> : null}
          <Button size="sm" variant="outline" onClick={() => onDo("activity")}>Record Activity</Button>
        </div>
        <section aria-label="Proposal and quotation" hidden={staged} className="rounded-md border border-border p-3">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
            <div className="min-w-0">
              <h3 className="font-display text-base font-bold text-foreground">Proposal And Quotation</h3>
              <p className="text-sm text-muted-foreground">
                {revisions.error ? friendlyError(revisions.error) : revisions.isPending ? "Checking…" : revisions.data.length
                  ? `Latest final copy: Rev ${revisions.data[0]!.revision_code}, ${formatTimestamp(revisions.data[0]!.finalised_at, timeZone)}.` : "No final copy yet. Drafts are saved and nothing is sent to the client."}
              </p>
            </div>
            <Button asChild size="sm" variant="outline" className="shrink-0"><Link to="/t/$tenantId/opportunities/$opportunityId/proposal" params={{ tenantId, opportunityId: o.id }}>{open ? "Open Generator" : "View Copies"}</Link></Button>
          </div>
        </section>
        <section aria-label="Stage history">
          <h3 className="mb-2 font-display text-base font-bold text-foreground">History</h3>
          {events.error ? <p role="alert" className="text-sm text-destructive">{friendlyError(events.error)}</p> : events.isPending ? <p className="text-sm text-muted-foreground">Loading history…</p> : (
            <ol className="space-y-1.5 text-sm">
              {(events.data ?? []).map((e) => (
                <li key={e.id} className="break-words">
                  <span className="font-mono text-xs text-muted-foreground">{formatTimestamp(e.changed_at, timeZone)}</span>{" "}
                  <span className="text-foreground">{e.action === "created" ? `Added at ${STAGE_LABEL[e.to_stage]}` : e.action === "won" ? "Appointment confirmed: Won, project created" : e.action === "number" ? "Project number reserved" : e.action === "proposal" ? "Proposal finalised" : `${e.from_stage ? STAGE_LABEL[e.from_stage] : "—"} to ${STAGE_LABEL[e.to_stage]}`}</span>
                  <span className="text-muted-foreground"> · {who(e.changed_by)}{e.reason ? ` · ${e.reason}` : ""}</span>
                </li>
              ))}
            </ol>
          )}
        </section>
        <section aria-label="Activity on this opportunity">
          <h3 className="mb-2 font-display text-base font-bold text-foreground">Activity</h3>
          {activities.error ? <p role="alert" className="text-sm text-destructive">{friendlyError(activities.error)}</p>
            : <ActivityList tenantId={tenantId} activities={linked} today={today} person={lookups.person} contact={contact} empty="No calls, meetings or notes linked to this opportunity yet." />}
        </section>
    </>
  );
  if (page) return <div className="space-y-5">{body}</div>;
  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="break-words pr-6">{o.title}</DialogTitle>
          <DialogDescription>
            <Link to="/t/$tenantId/clients/$clientId" params={{ tenantId, clientId: o.client_id }} className="underline underline-offset-4">{lookups.clientName(o.client_id)}</Link>
            {contact(o.contact_id) ? ` · ${contact(o.contact_id)}` : ""}
          </DialogDescription>
        </DialogHeader>
        {body}
      </DialogContent>
    </Dialog>
  );
}
