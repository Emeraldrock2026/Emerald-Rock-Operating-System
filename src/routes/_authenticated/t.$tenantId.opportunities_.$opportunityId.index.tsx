import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect } from "react";
import { proposalRevisionsQuery } from "@/lib/proposals-data";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { NotPermitted } from "@/components/app/not-permitted";
import { PageHeader } from "@/components/app/page-header";
import { RequireModule } from "@/components/app/require-module";
import { ActivityDialog } from "@/components/opportunities/activity";
import { AppointmentDialog, OpportunityDetail, OpportunityFormDialog, ReserveNumberDialog, StageDialog, type Doing, type Lookups } from "@/components/opportunities/opportunity-dialogs";
import { commissionStateQuery } from "@/lib/commission-data";
import { CommissionWorkflow } from "@/components/commission/workflow";
import { RegistrationLink } from "@/components/commission/stage-panels";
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
  validateSearch: (search: Record<string, unknown>): { from?: string; act?: "appoint" } => ({ ...returnSearch(search["from"]), ...(search["act"] === "appoint" ? { act: "appoint" as const } : {}) }),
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

function Loaded() {
  const { opportunityId } = Route.useParams();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const keep = search.from ? { from: search.from } : {};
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
  const workflow = useQuery({ ...commissionStateQuery(tenantId, { opportunityId }), enabled: !!o });
  const tracked = useQuery({ ...signingsQuery(tenantId), enabled: doing === "appoint" && !!o });
  const revisions = useQuery({ ...proposalRevisionsQuery(tenantId, opportunityId), enabled: doing === "appoint" && !!o });
  // A link from Approval & signing opens the appointment form here, on the same record. The person still confirms it themselves.
  useEffect(() => { if (search.act === "appoint" && o) { if (isOpenStage(o.stage)) setDoing("appoint"); void navigate({ to: ".", search: keep, replace: true }); } }, [search.act, o?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (opps.isPending) return <p className="text-sm text-muted-foreground">Loading the enquiry…</p>;
  if (opps.error) return <p role="alert" className="text-sm text-destructive">{friendlyError(opps.error)}</p>;
  if (!o) {
    return <PageHeader title="Enquiry not found" description={<>This enquiry doesn't exist in this business. <Link to="/t/$tenantId/projects" params={{ tenantId }} search={parseReturn(keep.from)} className="underline">Back to the Project Register</Link></>} />;
  }
  const open = isOpenStage(o.stage);
  const standard = numberingState(numbering.data?.settings) !== "off";
  const mine = (tracked.data ?? []).filter((x) => x.opportunity_id === o.id);
  const notice = doing === "appoint" ? appointmentNotice(mine) : null;
  // The fee and hours the client accepted: the signed copy when there is one, otherwise the newest final copy. Typed figures always win.
  const signedId = mine.find((x) => x.status === "signed" && !x.demo)?.revision_id;
  const accepted = (revisions.data ?? []).find((r) => r.id === signedId) ?? revisions.data?.[0] ?? null;
  const agreed = accepted?.snapshot ? { revision: accepted.revision_code, signed: !!signedId, feePence: accepted.snapshot.totals.subtotal, hoursQty: accepted.snapshot.content.commission?.total_qty ?? null } : null;
  return (
    <>
      <PageHeader title={o.reference ? `${o.reference} · ${o.title}` : o.title}
        description={<>{lookups.clientName(o.client_id)} · {STAGE_LABEL[o.stage]}{standard && !o.reference ? " · No official reference yet" : ""}</>} />
      <CommissionWorkflow target={{ opportunityId: o.id }} stageActions={{
        enquiry: <>
          <span className="w-full text-sm text-muted-foreground">{o.reference ? <>Reference <span className="font-mono">{o.reference}</span>, kept whatever the outcome.</> : standard ? (open ? "No official reference has been reserved." : "This older enquiry has no official reference. One can be assigned without reopening it or changing its outcome.") : "Recorded on the register."}</span>
          {standard && !o.reference ? <Button size="sm" onClick={() => setDoing("number")}>Assign reference</Button> : null}
          {o.stage !== "won" ? <Button size="sm" variant="outline" onClick={() => setDoing("stage")}>{open ? "Change stage or record outcome" : "Reopen"}</Button> : null}
        </>,
        onboarding: <Button asChild size="sm"><Link to="/t/$tenantId/onboarding" params={{ tenantId }} search={{ for: o.id }}>Client onboarding for this enquiry</Link></Button>,
        proposal: <>
          <Button asChild size="sm"><Link to="/t/$tenantId/opportunities/$opportunityId/proposal" params={{ tenantId, opportunityId: o.id }} search={keep}>{open ? "Open proposal" : "View proposal copies"}</Link></Button>
          <Button asChild size="sm" variant="outline"><Link to="/t/$tenantId/signing" params={{ tenantId }} search={{ for: o.id }}>Approval &amp; signing</Link></Button>
        </>,
        appointment: o.project_id ? <Button asChild size="sm"><Link to="/t/$tenantId/projects/$projectId" params={{ tenantId, projectId: o.project_id }} search={keep}>Open project</Link></Button>
          : open ? <><span className="w-full text-sm text-muted-foreground">Record the signed copy and the purchase order, then confirm the appointment. That marks this won and creates one draft project with the same reference.</span>
            <Button asChild size="sm" variant="outline"><Link to="/t/$tenantId/signing" params={{ tenantId }} search={{ for: o.id }}>Signed copy and purchase order</Link></Button><Button size="sm" onClick={() => setDoing("appoint")}>Confirm appointment</Button></> : null,
        mobilisation: o.project_id ? <Button asChild size="sm" variant="outline"><Link to="/t/$tenantId/projects/$projectId" params={{ tenantId, projectId: o.project_id }} search={{ ...keep, tab: "workflow" }}>Open the project workflow</Link></Button> : null,
      }}>
        {(st) => st.stage === "onboarding" || st.onboarding_id ? <div className="mt-3"><RegistrationLink tenantId={tenantId} opportunityId={o.id} clientId={o.client_id} linkedId={st.onboarding_id} version={st.version} canAct={st.can_act && st.stage === "onboarding"} /></div> : null}
      </CommissionWorkflow>
      <OpportunityDetail page staged={!!workflow.data?.id} tenantId={tenantId} opportunity={o} lookups={lookups} onClose={() => {}} onDo={setDoing} />
      {doing === "edit" ? <OpportunityFormDialog tenantId={tenantId} existing={o} lookups={lookups} onClose={() => setDoing(null)} /> : null}
      {doing === "stage" ? <StageDialog tenantId={tenantId} opportunity={o} onClose={() => setDoing(null)} /> : null}
      {doing === "number" ? <ReserveNumberDialog tenantId={tenantId} opportunity={o} onClose={() => setDoing(null)} /> : null}
      {doing === "appoint" && !revisions.isPending ? <AppointmentDialog tenantId={tenantId} opportunity={o} notice={notice} agreed={agreed} clientName={lookups.clientName(o.client_id)} onClose={() => setDoing(null)} onDone={() => setDoing(null)} /> : null}
      {doing === "activity" ? <ActivityDialog tenantId={tenantId} clientId={o.client_id} clientName={lookups.clientName(o.client_id)} opportunity={o} opportunities={opps.data ?? []} onClose={() => setDoing(null)} /> : null}
    </>
  );
}
