import { useQuery } from "@tanstack/react-query";
import { friendlyError } from "@/lib/db-errors";
import { operatingReading } from "@/lib/domain/labour-control";
import { projectFinancials } from "@/lib/domain/project-financials";
import { labourSignalsQuery } from "@/lib/labour-data";
import { projectFinancialsQuery } from "@/lib/project-financials-data";

/**
 * Approved hours and work cost from this system for the same dates as the Profit & Loss period, with River's fixed-rule reading.
 * It reads no Xero data and sends nothing anywhere: no model is called. Shown beside the ledger, never added to or taken from it.
 */
export function OperatingSignalsPanel({ tenantId, from, to }: { tenantId: string; from: string; to: string }) {
  const q = useQuery(labourSignalsQuery(tenantId, { from, to }));
  const fin = useQuery(projectFinancialsQuery(tenantId));
  const box = "rounded-lg border border-border bg-card p-4 text-sm sm:p-5";
  if (q.error || fin.error) return <section aria-label="Operating signals from projects" className={box}><p className="font-semibold text-foreground">Operating Signals From Projects</p><p role="alert" className="mt-1 text-destructive">Not available: this didn't load, so nothing is shown in its place. {friendlyError(q.error ?? fin.error)}</p></section>;
  if (!q.data || !fin.data) return <section aria-label="Operating signals from projects" className={box}><p className="text-muted-foreground">Loading operating signals…</p></section>;
  const r = operatingReading(q.data.period, q.data.time_enabled, fin.data.projects.map((p) => ({ facts: p, fin: projectFinancials(p) })), q.data.levels);
  return (
    <section aria-label="Operating signals from projects" className={box}>
      <p className="font-display text-base font-bold text-foreground">Operating Signals From Projects</p>
      <p className="mt-0.5 text-xs text-muted-foreground">From approved timesheets in this system for the same dates. Not ledger figures.</p>
      {r.signals.length ? <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 lg:grid-cols-4">{r.signals.map((s) => <div key={s.label} className="min-w-0"><dt className="text-xs text-muted-foreground">{s.label}</dt><dd className="font-medium tabular-nums text-foreground">{s.value}</dd><dd className="text-xs text-muted-foreground">{s.basis}</dd></div>)}</dl> : null}
      <div className="mt-4 border-t pt-3">
        <p className="font-semibold text-foreground">River's Reading Of The Work Behind The Period</p>
        <p className="text-xs text-muted-foreground">Fixed rules on the figures above. No AI service is used and nothing leaves this screen.</p>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-foreground">{r.points.map((x) => <li key={x}>{x}</li>)}</ul>
        <ul aria-label="How to read these figures" className="mt-2 list-disc space-y-1 pl-5 text-xs text-muted-foreground">{r.cautions.map((x) => <li key={x}>{x}</li>)}</ul>
      </div>
    </section>
  );
}
