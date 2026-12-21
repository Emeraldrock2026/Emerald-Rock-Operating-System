import { createFileRoute, Link } from "@tanstack/react-router";
import { NotPermitted } from "@/components/app/not-permitted";
import { PageHeader } from "@/components/app/page-header";
import { AbsenceCalendarView } from "@/components/people/absence-calendar";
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
      { name: "description", content: "Who is off and when, week by week: approved holiday and recorded sickness, with reasons kept private." },
      { property: "og:title", content: "Leave & absence — Emerald Rock OS" },
      { property: "og:description", content: "Who is off and when, week by week: approved holiday and recorded sickness, with reasons kept private." },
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
  if (!allowed) return <NotPermitted title="Leave & absence isn't available">Your access to this business isn't active, so there's nothing to show here.</NotPermitted>;
  const today = todayIn(ctx.tenant?.timezone ?? "Europe/London");
  return (
    <div className="max-w-[80rem]">
      <PageHeader
        title="Leave & absence"
        description="Who is off and when. Holiday is requested and sickness reported in My Space; this calendar only shows them."
        breadcrumb={<><Link to="/t/$tenantId/people" params={{ tenantId }} className="underline-offset-4 hover:underline">People</Link> / Leave &amp; absence</>}
      />
      <AbsenceCalendarView tenantId={tenantId} today={today} monday={calendarMonday(search.from, today)} onMonday={(next) => void navigate({ to: ".", search: { from: next } })} />
    </div>
  );
}
