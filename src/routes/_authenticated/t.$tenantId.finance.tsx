import { createFileRoute } from "@tanstack/react-router";
import { NotPermitted } from "@/components/app/not-permitted";
import { PageHeader } from "@/components/app/page-header";
import { RequireModule } from "@/components/app/require-module";
import { SectionHeading } from "@/components/app/section-nav";
import { Performance } from "@/components/finance/performance";
import { Rates } from "@/components/finance/rates";
import { canSeeFinance, financeNav, type FinanceView } from "@/lib/domain/navigation";
import { useTenant } from "@/lib/use-tenant";

export const Route = createFileRoute("/_authenticated/t/$tenantId/finance")({
  validateSearch: (search: Record<string, unknown>): { view?: FinanceView } => (search["view"] === "rates" ? { view: "rates" } : {}),
  head: () => ({
    meta: [
      { title: "Finance — Emerald Rock OS" },
      { name: "description", content: "Employee cost and charge-out rates, and project fee performance from approved time." },
      { property: "og:title", content: "Finance — Emerald Rock OS" },
      { property: "og:description", content: "Employee cost and charge-out rates, and project fee performance from approved time." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: () => (
    <RequireModule module="commercial">
      <FinancePage />
    </RequireModule>
  ),
});

function FinancePage() {
  const { ctx } = useTenant();
  const search = Route.useSearch();
  // Mirrors the database gate: an active Owner/Admin with Commercial on. Nothing is requested for anyone else.
  if (!canSeeFinance(ctx.access)) {
    return <NotPermitted title="Finance is for Owner/Admins">Rates, costs and project fee performance are only available to an Owner/Admin of this business.</NotPermitted>;
  }
  const label = financeNav(ctx.access).find((f) => f.view === search.view)?.label ?? "Project fee performance";
  return (
    <div className="max-w-5xl">
      <PageHeader title={label} description={search.view === "rates" ? "What each person costs and what their time is charged at, by date." : "Approved time against each project's agreed fee and budget hours."} />
      <SectionHeading label={`Finance: ${label.toLowerCase()}`} />
      {search.view === "rates" ? <Rates /> : <Performance />}
    </div>
  );
}
