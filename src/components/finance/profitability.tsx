import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { profitabilityQuery } from "@/lib/billing-data";
import { friendlyError } from "@/lib/db-errors";
import { pct, profit, type ProfitRow } from "@/lib/domain/billing";
import { useTenant } from "@/lib/use-tenant";
import { gbp, HEAD } from "./cash-parts";

const hrs = (n: number | null) => (n === null ? "Unknown" : `${n.toLocaleString("en-GB", { maximumFractionDigits: 2 })} h`);
const money = (n: number | null, missing = "Unknown") => (n === null ? missing : gbp(n));

/** Fee against hours, labour cost, expenses, recovery and margin for each project, from approved time and approved expenses only. */
export function Profitability() {
  const { tenantId } = useTenant();
  const q = useQuery(profitabilityQuery(tenantId));
  if (q.isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (q.error) return <p role="alert" className="text-sm text-destructive">{friendlyError(q.error)}</p>;
  const rows = q.data ?? [];
  return (
    <div className="space-y-4">
      <p className="max-w-3xl text-sm text-muted-foreground">Work to date only: approved time at the rates in force on the day worked, and approved expenses. It is not invoiced revenue, cash or final profit. Where an input is missing the figure is shown as unknown, never as zero.</p>
      {!rows.length ? <p className="rounded-lg border border-dashed bg-card p-5 text-sm text-muted-foreground">No projects yet.</p>
        : <ul className="space-y-3">{rows.map((r) => <Row key={r.project_id} r={r} tenantId={tenantId} />)}</ul>}
    </div>
  );
}

function Cell({ label, value, note }: { label: string; value: string; note?: string | undefined }) {
  return <div><dt className="text-xs text-muted-foreground">{label}</dt><dd className="font-medium tabular-nums text-foreground">{value}</dd>{note ? <dd className="text-xs text-muted-foreground">{note}</dd> : null}</div>;
}

function Row({ r, tenantId }: { r: ProfitRow; tenantId: string }) {
  const x = profit(r);
  return (
    <li className="rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="min-w-0 truncate font-semibold text-foreground"><Link to="/t/$tenantId/projects/$projectId" params={{ tenantId, projectId: r.project_id }} className="underline-offset-2 hover:underline">{r.project_reference} {r.project_name}</Link></h2>
        <p className={HEAD}>{r.project_status.replace("_", " ")}</p>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-4">
        <Cell label="Agreed Fee" value={money(r.agreed_fee, "Not set")} note={x.feeLeft === null ? undefined : x.feeLeft >= 0 ? `${gbp(x.feeLeft)} left` : `${gbp(-x.feeLeft)} over`} />
        <Cell label="Fee Used By Chargeable Work" value={pct(x.feeUsed)} note={r.chargeable_value === null ? undefined : gbp(r.chargeable_value)} />
        <Cell label="Hours Used" value={r.budget_hours === null ? hrs(r.approved_hours) : `${hrs(r.approved_hours)} of ${hrs(r.budget_hours)}`} note={x.hoursUsed === null ? (r.budget_hours === null ? "Budget hours not set" : undefined) : pct(x.hoursUsed)} />
        <Cell label="Recovery (Chargeable Share Of Hours)" value={pct(x.recovery)} note={r.approved_non_chargeable ? `${hrs(r.approved_non_chargeable)} non-chargeable` : undefined} />
        <Cell label="Labour Cost" value={money(r.labour_cost)} note="All approved project hours" />
        <Cell label="Expense Cost" value={gbp(r.expense_cost)} note={`${r.expense_count} approved, VAT taken off where stated`} />
        <Cell label="Recharged To The Client" value={gbp(r.expense_recharge)} note={x.expenseGap > 0 ? `${gbp(x.expenseGap)} of expenses not recovered` : undefined} />
        <Cell label="Margin On Work To Date" value={money(x.margin)} note={x.margin === null ? "Withheld: an input is missing" : `${pct(x.marginPct)} of ${gbp(x.income ?? 0)}`} />
        <Cell label="On Invoice Drafts" value={gbp(r.drafted_time + r.drafted_expenses)} note="Live drafts, not issued invoices" />
      </dl>
      {x.unknowns.length ? <ul className="mt-3 list-disc space-y-0.5 rounded-md border border-warning bg-warning-surface py-2 pl-7 pr-3 text-xs text-warning-foreground">{x.unknowns.map((u) => <li key={u}>{u}</li>)}</ul> : null}
    </li>
  );
}
