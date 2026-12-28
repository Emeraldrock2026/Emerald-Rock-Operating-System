import { createFileRoute, Link } from "@tanstack/react-router";
import { NotPermitted } from "@/components/app/not-permitted";
import { PageHeader } from "@/components/app/page-header";
import { CompanyAvailability } from "@/components/people/company-availability";
import { LeaveOnBehalf } from "@/components/people/leave-on-behalf";
import { calendarMonday } from "@/lib/domain/absence";
import { isDateOnly, todayIn } from "@/lib/domain/dates";
import { can } from "@/lib/domain/permissions";
import { useTenant } from "@/lib/use-tenant";

export const Route = createFileRoute("/_authenticated/t/$tenantId/people/absence")({
  validateSearch: (search: Record<string, unknown>): { from?: string } => {
    const from = search["from"];
    return typeof from === "string" && isDateOnly(from) ? { from } : {};
  },
  head: () => ({
    meta: [
      { title: "Leave & absence — Emerald Rock OS" },
      { name: "description", content: "Eight weeks of company availability, discreet absence marks and cover, with reasons kept private." },
      { property: "og:title", content: "Leave & absence — Emerald Rock OS" },
      { property: "og:description", content: "Eight weeks of company availability, discreet absence marks and cover, with reasons kept private." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AbsencePage,
});

function AbsencePage() {
  const { ctx, tenantId } = useTenant();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  // The same gate as My Space: an active member. Who is listed, and whether a reason kind comes back, is decided by the database.
  const allowed = ctx.access ? can(ctx.access, "hr.own") || can(ctx.access, "hr.admin") : false;
  if (!allowed) return <NotPermitted title="Leave & Absence Isn't Available">Your access to this business isn't active, so there's nothing to show here.</NotPermitted>;
  const today = todayIn(ctx.tenant?.timezone ?? "Europe/London");
  return (
    <div className="max-w-[80rem]">
      <PageHeader
        title="Leave & Absence"
        description="Eight weeks of availability for all staff. Every absence uses the same discreet mark; private details stay private."
        breadcrumb={<><Link to="/t/$tenantId/people" params={{ tenantId }} className="underline-offset-4 hover:underline">People</Link> / Leave &amp; absence</>}
      />
      <LeaveOnBehalf tenantId={tenantId} />
      <div className="mt-6"><CompanyAvailability tenantId={tenantId} today={today} monday={calendarMonday(search.from, today)} onMonday={(next) => void navigate({ to: ".", search: { from: next } })} /></div>
    </div>
  );
}
