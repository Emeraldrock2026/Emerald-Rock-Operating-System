import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { NotPermitted } from "@/components/app/not-permitted";
import { PageHeader } from "@/components/app/page-header";
import { RequireModule } from "@/components/app/require-module";
import { ActivityDialog } from "@/components/opportunities/activity";
import { AppointmentDialog, OpportunityDetail, OpportunityFormDialog, ReserveNumberDialog, StageDialog, type Doing, type Lookups } from "@/components/opportunities/opportunity-dialogs";
import { Button } from "@/components/ui/button";
import { friendlyError } from "@/lib/db-errors";
import { canSeeOpportunities } from "@/lib/domain/navigation";
import { isOpenStage, STAGE_LABEL } from "@/lib/domain/opportunities";
import { parseReturn, returnSearch } from "@/lib/domain/project-register";
import { numberingState } from "@/lib/domain/project-numbering";
import { appointmentNotice } from "@/lib/domain/signing";
import { numberingQuery } from "@/lib/numbering-data";
import { opportunitiesQuery } from "@/lib/opportunities-data";
import { employeesQuery } from "@/lib/people";
import { clientsQuery } from "@/lib/projects-data";
import { signingsQuery } from "@/lib/signing-data";
import { useTenant } from "@/lib/use-tenant";

export const Route = createFileRoute("/_authenticated/t/$tenantId/opportunities_/$opportunityId/")({
  // Only the register view this enquiry was opened from, so Back keeps its filters after a refresh.
  validateSearch: (search: Record<string, unknown>): { from?: string } => returnSearch(search["from"]),
  head: () => ({
    meta: [
      { title: "Enquiry — Emerald Rock OS" },
      { name: "description", content: "One enquiry: its reference, stage, next action, proposal, decision and the project it became." },
      { property: "og:title", content: "Enquiry — Emerald Rock OS" },
      { property: "og:description", content: "One enquiry: its reference, stage, next action, proposal, decision and the project it became." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: () => (
    <RequireModule module="commercial">
      <EnquiryPage />
    </RequireModule>
  ),
});

function EnquiryPage() {
  const { ctx } = useTenant();
  // Mirrors the database gate; nothing about an enquiry is requested for anyone else.
  if (!canSeeOpportunities(ctx.access)) {
    return <NotPermitted title="Enquiries are for Owner/Admins">Enquiries show fees, so they are only available to an Owner/Admin, while Clients &amp; Projects is switched on.</NotPermitted>;
  }
  return <Loaded />;
}

const STEP = "grid grid-cols-[1.5rem_minmax(0,1fr)] gap-x-2 gap-y-1 sm:grid-cols-[1.5rem_minmax(0,1fr)_auto] sm:items-center";

function Loaded() {
  const { opportunityId } = Route.useParams();
  const keep = Route.useSearch();
  const { tenantId } = useTenant();
  const opps = useQuery(opportunitiesQuery(tenantId));
  const clients = useQuery(clientsQuery(tenantId));
  const people = useQuery(employeesQuery(tenantId));
  const numbering = useQuery(numberingQuery(tenantId));
  const [doing, setDoing] = useState<Doing | null>(null);
  const lookups: Lookups = useMemo(() => {
    const cs = clients.data ?? [], ps = people.data ?? [];
    return { clients: cs, people: ps, clientName: (id) => cs.find((c) => c.id === id)?.name ?? "Client", person: (id) => ps.find((p) => p.id === id)?.full_name ?? null };
  }, [clients.data, people.data]);
  const o = opps.data?.find((x) => x.id === opportunityId) ?? null;
  const tracked = useQuery({ ...signingsQuery(tenantId), enabled: doing === "appoint" && !!o });
  if (opps.isPending) return <p className="text-sm text-muted-foreground">Loading the enquiry…</p>;
  if (opps.error) return <p role="alert" className="text-sm text-destructive">{friendlyError(opps.error)}</p>;
  if (!o) {
    return <PageHeader title="Enquiry not found" description={<>This enquiry doesn't exist in this business. <Link to="/t/$tenantId/projects" params={{ tenantId }} search={parseReturn(keep.from)} className="underline">Back to the Project Register</Link></>} />;
  }
  const open = isOpenStage(o.stage);
  const standard = numberingState(numbering.data?.settings) !== "off";
  const notice = doing === "appoint" ? appointmentNotice((tracked.data ?? []).filter((x) => x.opportunity_id === o.id)) : null;
  const mark = (done: boolean) => <span aria-hidden className={done ? "font-semibold text-success" : "text-muted-foreground"}>{done ? "✓" : "○"}</span>;
  return (
    <>
      <PageHeader title={o.reference ? `${o.reference} · ${o.title}` : o.title}
        description={<>{lookups.clientName(o.client_id)} · {STAGE_LABEL[o.stage]}{standard && !o.reference ? " · No official reference yet" : ""}</>} />
      <section aria-label="Workflow" className="mb-6 rounded-lg border bg-card p-4">
        <h2 className="font-display text-base font-bold text-foreground">Workflow</h2>
        <ol className="mt-3 space-y-3 text-sm">
          <li className={STEP}>{mark(!standard || !!o.reference)}<span><span className="font-medium text-foreground">Enquiry logged</span><span className="block text-muted-foreground">{o.reference ? <>Reference <span className="font-mono">{o.reference}</span>, kept whatever the outcome.</> : standard ? (open ? "No official reference has been reserved." : "This older enquiry has no official reference. One can be assigned without reopening it or changing its outcome.") : "Recorded on the register."}</span></span>
            {standard && !o.reference ? <Button size="sm" className="col-start-2 justify-self-start sm:col-start-3" onClick={() => setDoing("number")}>Assign reference</Button> : null}</li>
          <li className={STEP}>{mark(false)}<span><span className="font-medium text-foreground">Client onboarding</span><span className="block text-muted-foreground">Send or review this client's onboarding form. Existing clients are reused, never duplicated.</span></span>
            <Button asChild size="sm" variant="outline" className="col-start-2 justify-self-start sm:col-start-3"><Link to="/t/$tenantId/onboarding" params={{ tenantId }}>Client onboarding</Link></Button></li>
          <li className={STEP}>{mark(false)}<span><span className="font-medium text-foreground">Proposal</span><span className="block text-muted-foreground">Draft, finalise and track approval. Nothing is sent from here.</span></span>
            <span className="col-start-2 flex flex-wrap gap-2 sm:col-start-3"><Button asChild size="sm" variant="outline"><Link to="/t/$tenantId/opportunities/$opportunityId/proposal" params={{ tenantId, opportunityId: o.id }} search={keep}>{open ? "Open proposal" : "View proposal copies"}</Link></Button>
              <Button asChild size="sm" variant="outline"><Link to="/t/$tenantId/signing" params={{ tenantId }}>Approval &amp; signing</Link></Button></span></li>
          <li className={STEP}>{mark(!open)}<span><span className="font-medium text-foreground">Decision</span><span className="block text-muted-foreground">{open ? "Record the outcome when it is known. Lost and no-bid enquiries stay on the register." : `${STAGE_LABEL[o.stage]}.`}</span></span>
            {o.stage !== "won" ? <Button size="sm" variant="outline" className="col-start-2 justify-self-start sm:col-start-3" onClick={() => setDoing("stage")}>{open ? "Change stage or record outcome" : "Reopen"}</Button> : null}</li>
          <li className={STEP}>{mark(!!o.project_id)}<span><span className="font-medium text-foreground">Project</span><span className="block text-muted-foreground">{o.project_id ? "The project created from this enquiry, with the same reference." : "Confirming the appointment marks this won and creates one draft project with the same reference."}</span></span>
            {o.project_id ? <Button asChild size="sm" className="col-start-2 justify-self-start sm:col-start-3"><Link to="/t/$tenantId/projects/$projectId" params={{ tenantId, projectId: o.project_id }} search={keep}>Open project</Link></Button>
              : open ? <Button size="sm" className="col-start-2 justify-self-start sm:col-start-3" onClick={() => setDoing("appoint")}>Confirm appointment</Button> : null}</li>
        </ol>
      </section>
      <OpportunityDetail page tenantId={tenantId} opportunity={o} lookups={lookups} onClose={() => {}} onDo={setDoing} />
      {doing === "edit" ? <OpportunityFormDialog tenantId={tenantId} existing={o} lookups={lookups} onClose={() => setDoing(null)} /> : null}
      {doing === "stage" ? <StageDialog tenantId={tenantId} opportunity={o} onClose={() => setDoing(null)} /> : null}
      {doing === "number" ? <ReserveNumberDialog tenantId={tenantId} opportunity={o} onClose={() => setDoing(null)} /> : null}
      {doing === "appoint" ? <AppointmentDialog tenantId={tenantId} opportunity={o} notice={notice} clientName={lookups.clientName(o.client_id)} onClose={() => setDoing(null)} onDone={() => setDoing(null)} /> : null}
      {doing === "activity" ? <ActivityDialog tenantId={tenantId} clientId={o.client_id} clientName={lookups.clientName(o.client_id)} opportunity={o} opportunities={opps.data ?? []} onClose={() => setDoing(null)} /> : null}
    </>
  );
}
