import { createFileRoute, Link } from "@tanstack/react-router";
import { NotPermitted } from "@/components/app/not-permitted";
import { PageHeader } from "@/components/app/page-header";
import { PerformanceOverview, PersonPerformanceView } from "@/components/performance/overview";
import { todayIn } from "@/lib/domain/dates";
import { can } from "@/lib/domain/permissions";
import { useTenant } from "@/lib/use-tenant";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DESCRIPTION = "Next meetings, outstanding commitments, quarterly reviews and development objectives for the people you support.";
export const Route = createFileRoute("/_authenticated/t/$tenantId/people/performance")({
  validateSearch: (search: Record<string, unknown>): { person?: string } => {
    const p = search["person"];
    return typeof p === "string" && UUID.test(p) ? { person: p } : {};
  },
  head: () => ({
    meta: [
      { title: "Performance & development — Emerald Rock OS" },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: "Performance & development — Emerald Rock OS" },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PerformancePage,
});

function PerformancePage() {
  const { ctx, tenantId } = useTenant();
  const search = Route.useSearch();
  // Only shapes the screen: who is listed and what comes back is decided by the database.
  const allowed = ctx.access ? can(ctx.access, "hr.own") || can(ctx.access, "hr.admin") : false;
  if (!allowed) return <NotPermitted title="Performance & Development Isn't Available">Your access to this business isn't active, so there's nothing to show here.</NotPermitted>;
  const today = todayIn(ctx.tenant?.timezone ?? "Europe/London");
  const people = <Link to="/t/$tenantId/people" params={{ tenantId }} className="underline-offset-4 hover:underline">People</Link>;
  return (
    <div className="max-w-[80rem]">
      <PageHeader
        title="Performance & Development"
        description="Supportive, efficient conversations: who you are meeting next and what each of you has promised. No scores or ratings."
        breadcrumb={search.person ? <>{people} / <Link to="/t/$tenantId/people/performance" params={{ tenantId }} className="underline-offset-4 hover:underline">Performance &amp; development</Link> / Person</> : <>{people} / Performance &amp; development</>}
      />
      {search.person ? <PersonPerformanceView tenantId={tenantId} employeeId={search.person} today={today} /> : <PerformanceOverview tenantId={tenantId} today={today} />}
    </div>
  );
}
