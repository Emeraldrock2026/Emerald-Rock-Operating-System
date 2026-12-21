import { useEffect } from "react";
import { appointmentNotice } from "@/lib/domain/signing";
import { signingsQuery } from "@/lib/signing-data";
import { useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { HEAD } from "@/components/finance/cash-parts";
import { friendlyError } from "@/lib/db-errors";
import { todayIn } from "@/lib/domain/dates";
import { filterOpportunities, isOpenStage, keyDates, missingInputs, pipelineOrder, pipelineSummary, STAGE_LABEL, STAGES, weightedFee, type DueFilter, type Opportunity, type StageFilter } from "@/lib/domain/opportunities";
import { clientContactsQuery } from "@/lib/client-profile-data";
import { openFollowUpsQuery, opportunitiesQuery } from "@/lib/opportunities-data";
import { employeesQuery } from "@/lib/people";
import { clientsQuery } from "@/lib/projects-data";
import { useTenant } from "@/lib/use-tenant";
import { ActivityDialog, ActivityList, type Names } from "./activity";
import { AppointmentDialog, OpportunityDetail, OpportunityFormDialog, ReserveNumberDialog, StageDialog, type Doing, type Lookups } from "./opportunity-dialogs";
import { DueBadge, money, SELECT, StageBadge } from "./parts";

export interface PipelineSearch { stage?: StageFilter; client?: string; owner?: string; due?: DueFilter; q?: string; open?: string; act?: "appoint" | "new" }

function Kpi({ label, value, note, muted }: { label: string; value: string; note: string; muted?: boolean }) {
  return (
    <div className="min-w-0 rounded-lg border border-border bg-card p-4">
      <dt className={HEAD}>{label}</dt>
      <dd className={`mt-2 break-words font-display text-2xl font-bold tabular-nums ${muted ? "text-muted-foreground" : "text-foreground"}`}>{value}</dd>
      <p className="mt-1 text-xs text-muted-foreground">{note}</p>
    </div>
  );
}
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The opportunity and tender register: quick counts, open fee totals with their gaps stated, filters, the list and outstanding follow-ups. */
export function Pipeline({ search }: { search: PipelineSearch }) {
  const { tenantId, ctx } = useTenant();
  const navigate = useNavigate({ from: "/t/$tenantId/opportunities" });
  const today = todayIn(ctx.tenant?.timezone ?? "Europe/London");
  const opps = useQuery(opportunitiesQuery(tenantId));
  const clients = useQuery(clientsQuery(tenantId));
  const people = useQuery(employeesQuery(tenantId));
  const followUps = useQuery(openFollowUpsQuery(tenantId));
  const contacts = useQuery({ ...clientContactsQuery(tenantId), enabled: (followUps.data?.length ?? 0) > 0 });
  const [adding, setAdding] = useState(false);
  const [doing, setDoing] = useState<Doing | null>(null);

  const lookups: Lookups = useMemo(() => {
    const cs = clients.data ?? [], ps = people.data ?? [];
    return { clients: cs, people: ps, clientName: (id) => cs.find((c) => c.id === id)?.name ?? "Client", person: (id) => ps.find((p) => p.id === id)?.full_name ?? null };
  }, [clients.data, people.data]);
  const contact: Names = (id) => contacts.data?.find((c) => c.id === id)?.name ?? null;
  const all = opps.data ?? [];
  const summary = useMemo(() => pipelineSummary(all, today), [all, today]);
  const stage: StageFilter = search.stage ?? "open";
  const shown = useMemo(() => pipelineOrder(filterOpportunities(all, { stage, ...(search.client ? { client: search.client } : {}), ...(search.owner ? { owner: search.owner } : {}),
    ...(search.due ? { due: search.due } : {}), ...(search.q ? { q: search.q } : {}) }, today, lookups.clientName)), [all, stage, search.client, search.owner, search.due, search.q, today, lookups]);
  const selected = search.open ? all.find((o) => o.id === search.open) ?? null : null;
  const set = (patch: { [K in keyof PipelineSearch]?: PipelineSearch[K] | undefined }) => void navigate({ to: ".", search: (prev) => {
    const next = { ...prev, ...patch };
    return Object.fromEntries(Object.entries(next).filter(([, v]) => v !== undefined && v !== "")) as PipelineSearch;
  }, replace: true });
  const openOne = (id: string | undefined) => { setDoing(null); set({ open: id }); };
  // A link from the signing tracker opens the appointment form for that opportunity; the person still has to confirm it there.
  useEffect(() => { if (search.act === "appoint" && selected) { if (isOpenStage(selected.stage)) setDoing("appoint"); set({ act: undefined }); } }, [search.act, selected?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // "New enquiry" on the Project Register opens the form here; nothing is saved until the person fills it in.
  useEffect(() => { if (search.act === "new") { setAdding(true); set({ act: undefined }); } }, [search.act]); // eslint-disable-line react-hooks/exhaustive-deps
  const tracked = useQuery({ ...signingsQuery(tenantId), enabled: doing === "appoint" && !!selected });
  const notice = selected && doing === "appoint" ? appointmentNotice((tracked.data ?? []).filter((x) => x.opportunity_id === selected.id)) : null;
  const filtered = !!(search.client || search.owner || search.due || search.q || (search.stage && search.stage !== "open"));

  if (opps.isPending) return <p className="text-sm text-muted-foreground">Loading opportunities…</p>;
  if (opps.error) return <p role="alert" className="text-sm text-destructive">{friendlyError(opps.error)}</p>;
  return (
    <div>
      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Open opportunities" value={String(summary.open)} muted={summary.open === 0}
          note={summary.open === 0 ? "None recorded yet" : `${count(summary.overdue, "has", "have")} an overdue date · ${summary.dueThisWeek} due this week`} />
        <Kpi label="Open fee, excl. VAT" value={summary.open - summary.grossMissing > 0 ? money(summary.gross) : "Not entered"} muted={summary.open - summary.grossMissing === 0}
          note={summary.grossMissing ? `${count(summary.grossMissing, "open opportunity has", "open opportunities have")} no fee and ${summary.grossMissing === 1 ? "is" : "are"} left out` : "Every open opportunity has a fee"} />
        <Kpi label="Weighted fee" value={summary.open - summary.weightedMissing > 0 ? money(summary.weighted) : "Can't be worked out"} muted={summary.open - summary.weightedMissing === 0}
          note={summary.weightedMissing ? `${summary.weightedMissing} left out: no fee or no win probability` : "Fee multiplied by win probability"} />
        <Kpi label="Estimated hours" value={summary.open - summary.hoursMissing > 0 ? `${summary.hours} h` : "Not entered"} muted={summary.open - summary.hoursMissing === 0}
          note={summary.hoursMissing ? `${summary.hoursMissing} open with no hours estimate` : "Across open opportunities"} />
      </dl>
      <p className="mt-2 text-xs text-muted-foreground">Open opportunities only: won, lost and no-bid work is never in these totals. These are prospects, not agreed fees, invoices or cash.</p>

      <div className="mt-6 flex flex-wrap gap-1.5" role="group" aria-label="Show stage">
        {(["open", ...STAGES, "all"] as StageFilter[]).map((s) => {
          const n = s === "open" ? summary.open : s === "all" ? all.length : summary.byStage[s as Opportunity["stage"]];
          const on = stage === s;
          return (
            <button key={s} type="button" aria-pressed={on} onClick={() => set({ stage: s === "open" ? undefined : s })}
              className={`rounded-full border px-3 py-1 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-ring ${on ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground hover:border-primary"}`}>
              {s === "open" ? "Open" : s === "all" ? "All" : STAGE_LABEL[s as Opportunity["stage"]]} <span className="tabular-nums">{n}</span>
            </button>
          );
        })}
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.4fr)_repeat(3,minmax(0,1fr))_auto]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input aria-label="Search opportunities" placeholder="Search title, number, scope, client or action" className="pl-9" defaultValue={search.q ?? ""} key={search.q ?? ""}
            onKeyDown={(e) => { if (e.key === "Enter") set({ q: e.currentTarget.value.trim() || undefined }); }} onBlur={(e) => { if ((e.currentTarget.value.trim() || undefined) !== search.q) set({ q: e.currentTarget.value.trim() || undefined }); }} />
        </div>
        <select aria-label="Client" className={SELECT} value={search.client ?? ""} onChange={(e) => set({ client: e.target.value || undefined })}>
          <option value="">All clients</option>
          {lookups.clients.filter((c) => all.some((o) => o.client_id === c.id)).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select aria-label="Responsible person" className={SELECT} value={search.owner ?? ""} onChange={(e) => set({ owner: e.target.value || undefined })}>
          <option value="">Anyone responsible</option>
          <option value="none">Not assigned</option>
          {lookups.people.filter((p) => all.some((o) => o.owner_employee_id === p.id)).map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
        </select>
        <select aria-label="Due" className={SELECT} value={search.due ?? ""} onChange={(e) => set({ due: (e.target.value || undefined) as DueFilter | undefined })}>
          <option value="">Any date</option>
          <option value="overdue">Overdue</option>
          <option value="week">Due in the next 7 days</option>
          <option value="undated">No date set</option>
        </select>
        <Button onClick={() => setAdding(true)}><Plus className="size-4" aria-hidden />Add opportunity</Button>
      </div>

      <p className="mt-4 text-sm text-muted-foreground" role="status">{count(shown.length, "opportunity", "opportunities")} shown{filtered ? " with these filters" : ""}.
        {filtered ? <button type="button" className="ml-2 font-medium text-foreground underline underline-offset-4" onClick={() => void navigate({ to: ".", search: {}, replace: true })}>Clear filters</button> : null}</p>
      {shown.length ? (
        <ul className="mt-2 divide-y divide-border rounded-lg border border-border bg-card px-4" aria-label="Opportunities">
          {shown.map((o) => {
            const missing = missingInputs(o);
            const w = weightedFee(o);
            return (
              <li key={o.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 py-3">
                <div className="min-w-0">
                  <button type="button" onClick={() => openOne(o.id)} className="max-w-full break-words text-left font-semibold text-foreground underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring">{o.title}</button>
                  <p className="break-words text-sm text-muted-foreground">{o.reference ? <span className="font-mono text-foreground">{o.reference} · </span> : null}{lookups.clientName(o.client_id)} · {lookups.person(o.owner_employee_id) ?? "Not assigned"}{o.next_action && isOpenStage(o.stage) ? ` · Next: ${o.next_action}` : ""}</p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    <StageBadge stage={o.stage} />
                    {keyDates(o).map((k) => <DueBadge key={k.kind} due={k} today={today} />)}
                  </div>
                  {missing.length ? <p className="mt-1 text-xs text-warning-foreground">Not entered: {missing.join(", ")}</p> : null}
                </div>
                <div className="text-right">
                  <p className={`font-semibold tabular-nums ${o.fee === null ? "text-muted-foreground" : "text-foreground"}`}>{o.stage === "won" && o.final_fee !== null ? money(o.final_fee) : o.fee === null ? "Fee not entered" : money(o.fee)}</p>
                  {isOpenStage(o.stage) ? <p className="text-xs tabular-nums text-muted-foreground">{w === null ? "Not weighted" : `${money(w)} at ${o.win_probability}%`}</p>
                    : o.stage === "won" ? <p className="text-xs text-muted-foreground">Final agreed fee</p> : null}
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-2 rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">
          {all.length ? "No opportunities match these filters." : "No opportunities recorded yet. Add the first enquiry or tender to start the pipeline."}
        </p>
      )}

      <section aria-label="Outstanding follow-ups" className="mt-8">
        <h2 className="font-display text-lg font-bold text-foreground">Outstanding follow-ups</h2>
        <p className="mb-3 mt-1 text-sm text-muted-foreground">From calls, meetings and notes recorded against clients. Record activity from an opportunity or a client's profile.</p>
        {followUps.error ? <p role="alert" className="text-sm text-destructive">{friendlyError(followUps.error)}</p> : followUps.isPending ? <p className="text-sm text-muted-foreground">Loading follow-ups…</p>
          : <ActivityList tenantId={tenantId} activities={followUps.data ?? []} today={today} person={lookups.person} contact={contact} client={lookups.clientName} empty="No follow-ups are outstanding." />}
      </section>

      {adding ? <OpportunityFormDialog tenantId={tenantId} existing={null} {...(search.client ? { defaultClient: search.client } : {})} lookups={lookups} onClose={() => setAdding(false)} /> : null}
      {selected && !doing ? <OpportunityDetail tenantId={tenantId} opportunity={selected} lookups={lookups} onClose={() => openOne(undefined)} onDo={setDoing} /> : null}
      {selected && doing === "edit" ? <OpportunityFormDialog tenantId={tenantId} existing={selected} lookups={lookups} onClose={() => setDoing(null)} /> : null}
      {selected && doing === "stage" ? <StageDialog tenantId={tenantId} opportunity={selected} onClose={() => setDoing(null)} /> : null}
      {selected && doing === "number" ? <ReserveNumberDialog tenantId={tenantId} opportunity={selected} onClose={() => setDoing(null)} /> : null}
      {selected && doing === "appoint" ? <AppointmentDialog tenantId={tenantId} opportunity={selected} notice={notice} clientName={lookups.clientName(selected.client_id)} onClose={() => setDoing(null)} onDone={() => setDoing(null)} /> : null}
      {selected && doing === "activity" ? <ActivityDialog tenantId={tenantId} clientId={selected.client_id} clientName={lookups.clientName(selected.client_id)} opportunity={selected} opportunities={all} onClose={() => setDoing(null)} /> : null}
    </div>
  );
}
