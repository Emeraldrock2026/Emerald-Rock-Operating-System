import { createFileRoute } from "@tanstack/react-router";
import { NotPermitted } from "@/components/app/not-permitted";
import { PageHeader } from "@/components/app/page-header";
import { RequireModule } from "@/components/app/require-module";
import { SectionHeading } from "@/components/app/section-nav";
import { Performance } from "@/components/finance/performance";
import { Rates } from "@/components/finance/rates";
import { Cash } from "@/components/finance/cash";
import { XeroReconciliation } from "@/components/finance/xero-reconciliation";
import { isXeroTab, type XeroTab } from "@/components/finance/xero/parts";
import { Forecast } from "@/components/finance/forecast";
import { Invoices } from "@/components/finance/invoices";
import { Utilisation } from "@/components/finance/utilisation";
import { isMonthKey } from "@/lib/domain/finance-forecast";
import { Billing } from "@/components/finance/billing";
import { FinancialDashboard } from "@/components/finance/project-financials";
import { Profitability } from "@/components/finance/profitability";
import { Fees } from "@/components/finance/fees";
import { canSeeFinance, financeNav, type FinanceView } from "@/lib/domain/navigation";
import { ProfitAndLoss } from "@/components/finance/profit-loss";
import { useTenant } from "@/lib/use-tenant";

export const Route = createFileRoute("/_authenticated/t/$tenantId/finance")({
  validateSearch: (search: Record<string, unknown>): { view?: FinanceView; month?: string; draft?: string; project?: string; tab?: XeroTab } => {
    const view = search["view"];
    const month = search["month"];
    const draft = search["draft"];
    const project = search["project"];
    const tab = search["tab"];
    return {
      ...(view === "rates" || view === "utilisation" || view === "forecast" || view === "invoices" || view === "cash" || view === "xero" || view === "pnl" || view === "billing" || view === "profit" || view === "fees" || view === "dashboard" ? { view } : {}),
      ...(view === "dashboard" && typeof project === "string" && /^[0-9a-f-]{36}$/i.test(project) ? { project } : {}),
      ...(view === "utilisation" && isMonthKey(month) ? { month } : {}),
      ...(view === "xero" && isXeroTab(tab) && tab !== "summary" ? { tab } : {}),
      ...(view === "invoices" && typeof draft === "string" && /^[0-9a-f-]{36}$/i.test(draft) ? { draft } : {}),
    };
  },
  head: () => ({
    meta: [
      { title: "Finance — Emerald Rock OS" },
      { name: "description", content: "Rates, project fee performance, utilisation, forecast, invoice drafts and cash flow from real plans, approved time and recorded payments." },
      { property: "og:title", content: "Finance — Emerald Rock OS" },
      { property: "og:description", content: "Rates, project fee performance, utilisation, forecast, invoice drafts and cash flow from real plans, approved time and recorded payments." },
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

const ABOUT: Record<FinanceView | "performance", string> = {
  performance: "Approved time against each project's agreed fee and budget hours.",
  rates: "What each person costs and what their time is charged at, by date.",
  utilisation: "Planned and approved chargeable hours against each person's available hours, month by month.",
  forecast: "The next six months: estimated work value, the cost of staff and the business, and what is left.",
  cash: "Invoices you have issued, money received, and a 13-week view of the bank balance. Xero balances count only if you chose them; nothing is sent.",
  pnl: "Profit or loss, revenue, costs and margin for a period, exactly as Xero reports them, with what changed against the prior period. Verified owner only; read on request, never stored, and nothing changes in Xero.",
  xero: "What Xero says is owed, by age and customer, with receipts and differences from your own records. Read-only: nothing changes in Xero, and nothing reaches the cash forecast unless you tick it.",
  billing: "Approved time and rechargeable expenses not yet on a draft, what is holding billing up, and drafts for several projects at once. Nothing is sent or posted.",
  dashboard: "Fee, cost, earned value, work in progress, forecast profit and cash for every project, with a roll-up for directors. Management figures only; nothing is sent or issued.",
  fees: "Each project's original agreement, approved variations, revised fee and hours, pending requests and agreed charges. Only an approval changes a fee. Nothing is sent or issued.",
  profit: "Agreed fee against hours used, labour cost, expenses and recharges for each project. Unknown figures are shown as unknown, never as zero.",
  invoices: "Turn approved chargeable hours into internal invoice drafts, project by project. Nothing is sent or posted.",
};

function FinancePage() {
  const { ctx } = useTenant();
  const search = Route.useSearch();
  // Mirrors the database gate: an active Owner/Admin with Commercial on. Nothing is requested for anyone else.
  if (!canSeeFinance(ctx.access)) {
    return <NotPermitted title="Finance Is For Owner/Admins">Rates, costs and project fee performance are only available to an Owner/Admin of this business.</NotPermitted>;
  }
  const label = financeNav(ctx.access).find((f) => f.view === search.view)?.label ?? "Project fee performance";
  return (
    <div className="max-w-5xl">
      <PageHeader title={label} description={ABOUT[search.view ?? "performance"]} />
      <SectionHeading label={`Finance: ${label.toLowerCase()}`} />
      {search.view === "dashboard" ? <FinancialDashboard projectId={search.project} /> : search.view === "rates" ? <Rates /> : search.view === "utilisation" ? <Utilisation month={search.month} /> : search.view === "forecast" ? <Forecast /> : search.view === "invoices" ? <Invoices draftId={search.draft} /> : search.view === "cash" ? <Cash /> : search.view === "xero" ? <XeroReconciliation tab={search.tab ?? "summary"} /> : search.view === "pnl" ? <ProfitAndLoss /> : search.view === "billing" ? <Billing /> : search.view === "profit" ? <Profitability /> : search.view === "fees" ? <Fees /> : <Performance />}
    </div>
  );
}
