import { createFileRoute, Link } from "@tanstack/react-router";
import { CalendarRange, FileSignature, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NotPermitted } from "@/components/app/not-permitted";
import { PageHeader } from "@/components/app/page-header";
import { RequireModule } from "@/components/app/require-module";
import { CreateProposalButton } from "@/components/opportunities/create-proposal";
import { Pipeline, type PipelineSearch } from "@/components/opportunities/pipeline";
import { canSeeOpportunities } from "@/lib/domain/navigation";
import { isStage } from "@/lib/domain/opportunities";
import { useTenant } from "@/lib/use-tenant";

const UUID = /^[0-9a-f-]{36}$/i;

export const Route = createFileRoute("/_authenticated/t/$tenantId/opportunities")({
  validateSearch: (search: Record<string, unknown>): PipelineSearch => {
    const stage = search["stage"], client = search["client"], owner = search["owner"], due = search["due"], q = search["q"], open = search["open"], act = search["act"];
    return {
      ...(isStage(stage) || stage === "closed" || stage === "all" ? { stage } : {}),
      ...(typeof client === "string" && UUID.test(client) ? { client } : {}),
      ...(typeof owner === "string" && (owner === "none" || UUID.test(owner)) ? { owner } : {}),
      ...(due === "overdue" || due === "week" || due === "undated" ? { due } : {}),
      ...(typeof q === "string" && q.trim() ? { q: q.trim().slice(0, 100) } : {}),
      ...(typeof open === "string" && UUID.test(open) ? { open } : {}),
      ...(act === "appoint" || act === "new" ? { act } : {}),
    };
  },
  head: () => ({
    meta: [
      { title: "Opportunities — Emerald Rock OS" },
      { name: "description", content: "Enquiries and tenders by stage, with deadlines, fees, win probability, client activity and follow-ups." },
      { property: "og:title", content: "Opportunities — Emerald Rock OS" },
      { property: "og:description", content: "Enquiries and tenders by stage, with deadlines, fees, win probability, client activity and follow-ups." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: () => (
    <RequireModule module="commercial">
      <OpportunitiesPage />
    </RequireModule>
  ),
});

function OpportunitiesPage() {
  const { ctx, tenantId } = useTenant();
  const search = Route.useSearch();
  // Mirrors the database gate: commercial access with Clients & Projects and Commercial on. Nothing is requested for anyone else.
  if (!canSeeOpportunities(ctx.access)) {
    return <NotPermitted title="Opportunities need commercial access">The pipeline shows fees, so it is only available to an Owner/Admin, or a Resource Manager who has been given commercial access, while Clients &amp; Projects is switched on.</NotPermitted>;
  }
  return (
    <div className="max-w-5xl">
      <PageHeader title="Opportunities" description="Enquiries and tenders from first contact to appointment. Prospective work only: nothing here is planned, billed or counted as cash."
        actions={<><CreateProposalButton /><Button asChild variant="outline"><Link to="/t/$tenantId/onboarding" params={{ tenantId }}><UserPlus className="size-4" aria-hidden />Client onboarding</Link></Button><Button asChild variant="outline"><Link to="/t/$tenantId/signing" params={{ tenantId }}><FileSignature className="size-4" aria-hidden />Approval and signing</Link></Button><Button asChild variant="outline"><Link to="/t/$tenantId/opportunities/forecast" params={{ tenantId }}><CalendarRange className="size-4" aria-hidden />Workload forecast</Link></Button></>} />
      <Pipeline search={search} />
    </div>
  );
}
