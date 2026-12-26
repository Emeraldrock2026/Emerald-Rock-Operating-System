import { createFileRoute, Link } from "@tanstack/react-router";
import { PageHeader } from "@/components/app/page-header";
import { NotPermitted } from "@/components/app/not-permitted";
import { StartersOverview } from "@/components/people/starters";
import { todayIn } from "@/lib/domain/dates";
import { can } from "@/lib/domain/permissions";
import { useTenant } from "@/lib/use-tenant";

export const Route = createFileRoute("/_authenticated/t/$tenantId/people/onboarding")({
  validateSearch: (search: Record<string, unknown>): { person?: string } => {
    const p = search["person"];
    return typeof p === "string" && /^[0-9a-f-]{36}$/i.test(p) ? { person: p } : {};
  },
  head: () => ({
    meta: [
      { title: "Employee onboarding & probation — Emerald Rock OS" },
      { name: "description", content: "Starter checklists by stage and probation review dates for new employees." },
      { property: "og:title", content: "Employee onboarding & probation — Emerald Rock OS" },
      { property: "og:description", content: "Starter checklists by stage and probation review dates for new employees." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: EmployeeOnboardingPage,
});

function EmployeeOnboardingPage() {
  const { ctx, tenantId } = useTenant();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  // The same gate as My Space: an active, linked member. Whose plans come back is decided by the database.
  const allowed = ctx.access ? can(ctx.access, "hr.own") || can(ctx.access, "hr.admin") : false;
  if (!allowed) return <NotPermitted title="Employee Onboarding Isn't Available">Your access to this business isn't active, so there's nothing to show here.</NotPermitted>;
  const tz = ctx.tenant?.timezone ?? "Europe/London";
  return (
    <div className="max-w-5xl">
      <PageHeader
        title="Employee Onboarding & Probation"
        description="Starter checklists by stage, who is responsible, and probation review dates."
        breadcrumb={<><Link to="/t/$tenantId/people" params={{ tenantId }} className="underline-offset-4 hover:underline">People</Link> / Employee onboarding</>}
      />
      <StartersOverview tenantId={tenantId} today={todayIn(tz)} tz={tz} person={search.person}
        onPerson={(id) => void navigate({ to: ".", search: id ? { person: id } : {} })} />
    </div>
  );
}
