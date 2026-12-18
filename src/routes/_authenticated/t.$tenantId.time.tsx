import { createFileRoute, Link } from "@tanstack/react-router";
import { PageHeader } from "@/components/app/page-header";
import { RequireModule } from "@/components/app/require-module";
import { Approvals } from "@/components/time/approvals";
import { MyWeek } from "@/components/time/my-week";
import { Worklog } from "@/components/time/worklog";
import { useTenant } from "@/lib/use-tenant";
import { can } from "@/lib/domain/permissions";
import { startOfWeek, todayIn } from "@/lib/domain/dates";
import { isWeekStart } from "@/lib/domain/timesheets";
import { cn } from "@/lib/utils";

type View = "approvals" | "worklog";

export const Route = createFileRoute("/_authenticated/t/$tenantId/time")({
  validateSearch: (search: Record<string, unknown>): { week?: string; view?: View } => {
    const week = search["week"];
    const view = search["view"];
    return {
      ...(typeof week === "string" && isWeekStart(week) ? { week } : {}),
      ...(view === "approvals" || view === "worklog" ? { view } : {}),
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
  const view = (search.view === "approvals" && approve) || (search.view === "worklog" && worklog) ? search.view : undefined;
  const week = search.week ?? startOfWeek(todayIn(ctx.tenant?.timezone ?? "Europe/London"));
  const tabs: { label: string; view: View | undefined }[] = [
    { label: "My week", view: undefined },
    ...(approve ? [{ label: "Approvals", view: "approvals" as const }] : []),
    ...(worklog ? [{ label: "Client worklog", view: "worklog" as const }] : []),
  ];

  return (
    <div className="max-w-5xl">
      <PageHeader title="Time" description="Record the hours you actually worked each week. Planned hours come from the resource plan; only approved time reaches the client worklog." />
      {tabs.length > 1 ? (
        <nav aria-label="Time sections" className="mb-5 flex flex-wrap gap-1 border-b">
          {tabs.map((t) => (
            <Link key={t.label} to="/t/$tenantId/time" params={{ tenantId }} search={t.view ? { view: t.view } : search.week ? { week: search.week } : {}}
              aria-current={view === t.view ? "page" : undefined}
              className={cn("-mb-px border-b-2 px-3 py-2 text-sm", view === t.view ? "border-primary font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}>
              {t.label}
            </Link>
          ))}
        </nav>
      ) : null}
      {view === "approvals" ? <Approvals /> : view === "worklog" ? <Worklog /> : (
        <MyWeek week={week} onWeek={(w) => void navigate({ to: ".", search: { week: w } })} />
      )}
    </div>
  );
}
