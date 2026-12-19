import { createFileRoute } from "@tanstack/react-router";
import { PageHeader } from "@/components/app/page-header";
import { RequireModule } from "@/components/app/require-module";
import { Approvals } from "@/components/time/approvals";
import { MyWeek } from "@/components/time/my-week";
import { ProjectHours } from "@/components/time/project-hours";
import { Worklog } from "@/components/time/worklog";
import { Expenses } from "@/components/expenses/expenses";
import { ClientApproval } from "@/components/time/client-approval";
import { useTenant } from "@/lib/use-tenant";
import { can } from "@/lib/domain/permissions";
import { isDateOnly, startOfWeek, todayIn } from "@/lib/domain/dates";
import { isWeekStart } from "@/lib/domain/timesheets";
import { SectionHeading } from "@/components/app/section-nav";
import { timeNav } from "@/lib/domain/navigation";

type View = "approvals" | "worklog" | "hours" | "expenses" | "client";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const Route = createFileRoute("/_authenticated/t/$tenantId/time")({
  validateSearch: (search: Record<string, unknown>): { week?: string; view?: View; project?: string; from?: string; to?: string } => {
    const week = search["week"];
    const view = search["view"];
    const project = search["project"];
    const from = search["from"];
    const to = search["to"];
    return {
      ...(typeof week === "string" && isWeekStart(week) ? { week } : {}),
      ...(view === "approvals" || view === "worklog" || view === "hours" || view === "expenses" || view === "client" ? { view } : {}),
      ...(typeof project === "string" && UUID.test(project) ? { project } : {}),
      ...(typeof from === "string" && isDateOnly(from) ? { from } : {}),
      ...(typeof to === "string" && isDateOnly(to) ? { to } : {}),
    };
  },
  head: () => ({
    meta: [
      { title: "Time — Emerald Rock OS" },
      { name: "description", content: "Weekly timesheets, approval and the approved client worklog." },
      { property: "og:title", content: "Time — Emerald Rock OS" },
      { property: "og:description", content: "Weekly timesheets, approval and the approved client worklog." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: () => (
    <RequireModule module="timesheets">
      <TimePage />
    </RequireModule>
  ),
});

function TimePage() {
  const { ctx, tenantId } = useTenant();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const approve = ctx.access ? can(ctx.access, "time.approve") : false;
  const worklog = ctx.access ? can(ctx.access, "time.worklog") : false;
  // Mirrors the database: the review needs commercial access (and the Commercial module) on top of Time.
  const hours = ctx.access ? can(ctx.access, "commercial.view") && can(ctx.access, "time.worklog") : false;
  const view = (search.view === "approvals" && approve) || (search.view === "worklog" && worklog) || (search.view === "hours" && hours) || search.view === "expenses" || (search.view === "client" && timeNav(ctx.access).some((t) => t.view === "client")) ? search.view : undefined;
  const week = search.week ?? startOfWeek(todayIn(ctx.tenant?.timezone ?? "Europe/London"));
  const tabs = timeNav(ctx.access);

  return (
    <div className="max-w-5xl">
      <PageHeader title={tabs.find((t) => t.view === view)?.label ?? "My week"} description={view === "expenses" ? "Record what you spent or drove for work, attach the receipt and submit it for approval." : view === "client" ? "Ask a client to approve a project's time and expenses before they are invoiced. Internal approval is the default." : "Record the hours you actually worked each week. Planned hours come from the resource plan; only approved time reaches the client worklog."} />
      {tabs.length > 1 ? <SectionHeading label={tabs.find((t) => t.view === view)?.label ?? "My week"} /> : null}
      {view === "approvals" ? <Approvals />
        : view === "worklog" ? <Worklog key={`${search.project ?? ""}:${search.from ?? ""}:${search.to ?? ""}`} initial={{ project: search.project, from: search.from, to: search.to }} />
        : view === "hours" ? <ProjectHours /> : view === "expenses" ? <Expenses /> : view === "client" ? <ClientApproval /> : (
        <MyWeek week={week} onWeek={(w) => void navigate({ to: ".", search: { week: w } })} />
      )}
    </div>
  );
}
