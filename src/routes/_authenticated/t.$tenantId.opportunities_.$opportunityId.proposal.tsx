import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { NotPermitted } from "@/components/app/not-permitted";
import { PageHeader } from "@/components/app/page-header";
import { RequireModule } from "@/components/app/require-module";
import { ProposalEditor } from "@/components/opportunities/proposal-editor";
import { clientContactsQuery } from "@/lib/client-profile-data";
import { friendlyError } from "@/lib/db-errors";
import { canSeeOpportunities } from "@/lib/domain/navigation";
import { numberingState } from "@/lib/domain/project-numbering";
import { returnSearch } from "@/lib/domain/project-register";
import { numberingQuery } from "@/lib/numbering-data";
import { opportunitiesQuery } from "@/lib/opportunities-data";
import { employeesQuery } from "@/lib/people";
import { clientsQuery } from "@/lib/projects-data";
import { proposalDraftQuery, proposalRevisionsQuery, proposalTemplatesQuery } from "@/lib/proposals-data";
import { useTenant } from "@/lib/use-tenant";

export const Route = createFileRoute("/_authenticated/t/$tenantId/opportunities_/$opportunityId/proposal")({
  validateSearch: (search: Record<string, unknown>): { from?: string } => returnSearch(search["from"]),
  head: () => ({
    meta: [
      { title: "Proposal and quotation — Emerald Rock OS" },
      { name: "description", content: "Draft a client proposal or quotation for an opportunity, preview it as a branded PDF and keep final revisions." },
      { property: "og:title", content: "Proposal and quotation — Emerald Rock OS" },
      { property: "og:description", content: "Draft a client proposal or quotation for an opportunity, preview it as a branded PDF and keep final revisions." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: () => (
    <RequireModule module="commercial">
      <ProposalPage />
    </RequireModule>
  ),
});

function ProposalPage() {
  const { ctx } = useTenant();
  if (!canSeeOpportunities(ctx.access)) {
    return <NotPermitted title="Proposals are for Owner/Admins">Proposals show fees, so they are only available to an Owner/Admin, while Clients &amp; Projects is switched on.</NotPermitted>;
  }
  return <Loaded />;
}

function Loaded() {
  const { tenantId, user, ctx } = useTenant();
  const { opportunityId } = Route.useParams();
  const keep = Route.useSearch();
  const opps = useQuery(opportunitiesQuery(tenantId));
  const clients = useQuery(clientsQuery(tenantId));
  const people = useQuery(employeesQuery(tenantId));
  const numbering = useQuery(numberingQuery(tenantId));
  const draft = useQuery(proposalDraftQuery(tenantId, opportunityId));
  const revisions = useQuery(proposalRevisionsQuery(tenantId, opportunityId));
  const templates = useQuery(proposalTemplatesQuery(tenantId));
  const o = opps.data?.find((x) => x.id === opportunityId) ?? null;
  const contacts = useQuery({ ...clientContactsQuery(tenantId, o?.client_id), enabled: !!o });
  const back = <Link to="/t/$tenantId/opportunities/$opportunityId" params={{ tenantId, opportunityId }} search={keep} className="underline-offset-4 hover:underline">← Back to the enquiry</Link>;

  const error = opps.error ?? clients.error ?? people.error ?? numbering.error ?? draft.error ?? revisions.error ?? templates.error ?? contacts.error;
  if (error) return <div className="max-w-3xl"><PageHeader title="Proposal and quotation" description={back} /><p role="alert" className="text-sm text-destructive">{friendlyError(error)}</p></div>;
  if (!opps.data || !clients.data || !people.data || !numbering.data || draft.data === undefined || !revisions.data || !templates.data || (o && !contacts.data)) {
    return <div className="max-w-3xl"><PageHeader title="Proposal and quotation" description={back} /><p className="text-sm text-muted-foreground">Loading the proposal…</p></div>;
  }
  if (!o || !ctx.tenant) return <div className="max-w-3xl"><PageHeader title="Proposal and quotation" description={back} /><p role="alert" className="text-sm text-foreground">That opportunity doesn't exist in this business, or you can't open it.</p></div>;
  const me = people.data.find((p) => p.user_id === user.id);
  return (
    <div className="max-w-6xl">
      <PageHeader title="Proposal and quotation" description={back} />
      <ProposalEditor
        tenantId={tenantId}
        opportunity={o}
        clientName={clients.data.find((c) => c.id === o.client_id)?.name ?? "Client"}
        contactName={(contacts.data ?? []).find((c) => c.id === o.contact_id)?.name ?? ""}
        author={{ name: me?.full_name ?? "", role: me?.job_title ?? "" }}
        people={people.data}
        templates={templates.data}
        standard={numberingState(numbering.data.settings) !== "off"}
        draft={draft.data}
        revisions={revisions.data}
        tenant={{ businessName: ctx.tenant.businessName, colour: ctx.tenant.brandColour, logoPath: ctx.tenant.logoPath, logoDarkPath: ctx.tenant.logoDarkPath, timezone: ctx.tenant.timezone }}
      />
    </div>
  );
}
