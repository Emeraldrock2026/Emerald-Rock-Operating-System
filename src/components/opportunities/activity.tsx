import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { StatusBadge } from "@/components/app/status-badge";
import { Button } from "@/components/ui/button";
import { FormDialog, TextField } from "@/components/finance/cash-parts";
import { friendlyError } from "@/lib/db-errors";
import { formatDateGB, todayIn } from "@/lib/domain/dates";
import { ACTIVITY_KINDS, ACTIVITY_LABEL, checkActivity, followUpOpen, isOpenStage, type ActivityForm, type ClientActivity, type Opportunity } from "@/lib/domain/opportunities";
import { clientContactsQuery } from "@/lib/client-profile-data";
import { clientActivitiesQuery, completeFollowUp, logActivity, opportunitiesQuery } from "@/lib/opportunities-data";
import { employeesQuery } from "@/lib/people";
import { useTenant } from "@/lib/use-tenant";
import { AreaField, CHECK_FORM, SelectField, StageBadge, useBdAction } from "./parts";

export type Names = (id: string | null) => string | null;

/** Records a dated call, meeting or note against a client, with an optional follow-up. Nothing is sent to anyone. */
export function ActivityDialog({ tenantId, clientId, clientName, opportunity, opportunities, onClose }: {
  tenantId: string; clientId: string; clientName: string; opportunity?: Opportunity; opportunities: readonly Opportunity[]; onClose: () => void;
}) {
  const { ctx } = useTenant();
  const today = todayIn(ctx.tenant?.timezone ?? "Europe/London");
  const [requestId] = useState(() => crypto.randomUUID());
  const [f, setF] = useState<ActivityForm>({ kind: "call", occurred_on: today, summary: "", opportunity_id: opportunity?.id ?? "", contact_id: opportunity?.contact_id ?? "", follow_up_on: "", follow_up_action: "", follow_up_owner_id: "" });
  const [errors, setErrors] = useState<Partial<Record<keyof ActivityForm, string>>>({});
  const set = (k: keyof ActivityForm) => (v: string) => setF((p) => ({ ...p, [k]: v }));
  const contacts = useQuery(clientContactsQuery(tenantId, clientId));
  const people = useQuery(employeesQuery(tenantId));
  const save = useBdAction(tenantId, async () => {
    const r = checkActivity(f, today);
    if (!r.ok) { setErrors(r.errors); throw new Error(CHECK_FORM); }
    setErrors({});
    await logActivity(tenantId, clientId, r.value, requestId);
  }, "Activity recorded.", onClose);
  const forClient = opportunities.filter((o) => o.client_id === clientId);
  return (
    <FormDialog title="Record Activity" description={`A call, meeting or note with ${clientName}. It is kept in the client's history; nothing is sent.`} submit="Record Activity" pending={save.isPending} onClose={onClose} onSubmit={() => save.mutate()}>
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField id="act-kind" label="Type" value={f.kind} onChange={set("kind")} error={errors.kind}>{ACTIVITY_KINDS.map((k) => <option key={k} value={k}>{ACTIVITY_LABEL[k]}</option>)}</SelectField>
        <TextField id="act-date" label="Date" type="date" value={f.occurred_on} onChange={set("occurred_on")} max={today} error={errors.occurred_on} />
      </div>
      <AreaField id="act-summary" label="What Happened" value={f.summary} onChange={set("summary")} maxLength={2000} error={errors.summary} />
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField id="act-opp" label="Opportunity (Optional)" value={f.opportunity_id} onChange={set("opportunity_id")}>
          <option value="">Not linked</option>
          {forClient.map((o) => <option key={o.id} value={o.id}>{o.title}</option>)}
        </SelectField>
        <SelectField id="act-contact" label="Contact (Optional)" value={f.contact_id} onChange={set("contact_id")}>
          <option value="">Not recorded</option>
          {(contacts.data ?? []).filter((c) => c.active || c.id === f.contact_id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </SelectField>
      </div>
      <fieldset className="space-y-4 rounded-md border border-border p-3">
        <legend className="px-1 text-sm font-semibold text-foreground">Follow-up (Optional)</legend>
        <TextField id="act-follow-action" label="What Needs Doing" value={f.follow_up_action} onChange={set("follow_up_action")} maxLength={300} error={errors.follow_up_action} />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField id="act-follow-date" label="By" type="date" value={f.follow_up_on} onChange={set("follow_up_on")} error={errors.follow_up_on} />
          <SelectField id="act-follow-owner" label="Who" value={f.follow_up_owner_id} onChange={set("follow_up_owner_id")} hint="It appears on that person's My Day if they can open Opportunities.">
            <option value="">Not assigned</option>
            {(people.data ?? []).filter((e) => e.active).map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}
          </SelectField>
        </div>
      </fieldset>
    </FormDialog>
  );
}

function CompleteButton({ tenantId, activity }: { tenantId: string; activity: ClientActivity }) {
  const done = useBdAction(tenantId, () => completeFollowUp(tenantId, activity.id, activity.version), "Follow-up completed.", () => {});
  return <Button size="sm" variant="outline" disabled={done.isPending} onClick={() => done.mutate()} aria-label={`Mark the follow-up "${activity.follow_up_action}" as done`}>Mark Done</Button>;
}

/** Dated activity, newest first, each with its follow-up state. */
export function ActivityList({ tenantId, activities, today, person, contact, client, empty }: {
  tenantId: string; activities: readonly ClientActivity[]; today: string; person: Names; contact: Names; client?: (id: string) => string; empty: string;
}) {
  if (!activities.length) return <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="divide-y divide-border rounded-lg border border-border bg-card px-4">
      {activities.map((a) => (
        <li key={a.id} className="py-3 text-sm">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-mono text-xs text-muted-foreground">{formatDateGB(a.occurred_on)}</span>
            <span className="font-semibold text-foreground">{ACTIVITY_LABEL[a.kind]}</span>
            {client ? <Link to="/t/$tenantId/clients/$clientId" params={{ tenantId, clientId: a.client_id }} className="text-foreground underline underline-offset-4">{client(a.client_id)}</Link> : null}
            {contact(a.contact_id) ? <span className="text-muted-foreground">with {contact(a.contact_id)}</span> : null}
          </p>
          <p className="mt-1 whitespace-pre-wrap break-words text-foreground">{a.summary}</p>
          {a.follow_up_on ? (
            <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
              <div className="min-w-0">
                <p className="break-words text-muted-foreground">Follow-up: <span className="text-foreground">{a.follow_up_action}</span> by {formatDateGB(a.follow_up_on)} · {person(a.follow_up_owner_id) ?? "not assigned"}</p>
                <div className="mt-1">{a.follow_up_done_at ? <StatusBadge tone="ok">Completed</StatusBadge> : a.follow_up_on < today ? <StatusBadge tone="paused">Overdue</StatusBadge> : <StatusBadge tone="pending">Outstanding</StatusBadge>}</div>
              </div>
              {followUpOpen(a) ? <CompleteButton tenantId={tenantId} activity={a} /> : null}
            </div>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/** The business development section of a client profile: its opportunities, dated activity and outstanding follow-ups. */
export function ClientBdPanel({ tenantId, clientId, clientName, clientActive }: { tenantId: string; clientId: string; clientName: string; clientActive: boolean }) {
  const { ctx } = useTenant();
  const today = todayIn(ctx.tenant?.timezone ?? "Europe/London");
  const [adding, setAdding] = useState(false);
  const opps = useQuery(opportunitiesQuery(tenantId));
  const activities = useQuery(clientActivitiesQuery(tenantId, clientId));
  const contacts = useQuery(clientContactsQuery(tenantId, clientId));
  const people = useQuery(employeesQuery(tenantId));
  const person: Names = (id) => people.data?.find((e) => e.id === id)?.full_name ?? null;
  const contact: Names = (id) => contacts.data?.find((c) => c.id === id)?.name ?? null;
  const mine = (opps.data ?? []).filter((o) => o.client_id === clientId);
  const open = mine.filter((o) => isOpenStage(o.stage));
  const failed = opps.error ?? activities.error;
  return (
    <div className="space-y-6">
      {failed ? <p role="alert" className="text-sm text-destructive">{friendlyError(failed)}</p> : null}
      <section aria-label="Opportunities for this client">
        <div className="mb-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
          <h2 className="font-display text-lg font-bold text-foreground">Opportunities</h2>
          <Button asChild size="sm" variant="outline"><Link to="/t/$tenantId/opportunities" params={{ tenantId }} search={{ client: clientId, stage: "all" }}>Open In Pipeline</Link></Button>
        </div>
        {opps.isPending ? <p className="text-sm text-muted-foreground">Loading opportunities…</p> : mine.length ? (
          <ul className="divide-y divide-border rounded-lg border border-border bg-card px-4">
            {mine.map((o) => (
              <li key={o.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-2.5 text-sm">
                <Link to="/t/$tenantId/opportunities" params={{ tenantId }} search={{ client: clientId, stage: "all", open: o.id }} className="min-w-0 truncate font-medium text-foreground underline-offset-4 hover:underline">{o.title}</Link>
                <StageBadge stage={o.stage} />
              </li>
            ))}
          </ul>
        ) : <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">No opportunities recorded for this client.{clientActive ? " Use Create proposal above to record one and start its proposal." : ""}</p>}
        {mine.length ? <p className="mt-2 text-xs text-muted-foreground">{open.length} open, {mine.length - open.length} closed.</p> : null}
      </section>
      <section aria-label="Client activity">
        <div className="mb-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
          <h2 className="font-display text-lg font-bold text-foreground">Calls, meetings and notes</h2>
          <Button size="sm" onClick={() => setAdding(true)}><Plus className="size-4" aria-hidden />Record Activity</Button>
        </div>
        {activities.isPending ? <p className="text-sm text-muted-foreground">Loading activity…</p>
          : <ActivityList tenantId={tenantId} activities={activities.data ?? []} today={today} person={person} contact={contact} empty="No calls, meetings or notes recorded for this client yet." />}
      </section>
      {adding ? <ActivityDialog tenantId={tenantId} clientId={clientId} clientName={clientName} opportunities={opps.data ?? []} onClose={() => setAdding(false)} /> : null}
    </div>
  );
}
