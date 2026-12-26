import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { StatusBadge } from "@/components/app/status-badge";
import { hrs } from "@/components/time/sheet-view";
import { friendlyError } from "@/lib/db-errors";
import { formatGBP } from "@/lib/domain/commercial";
import { feePerformance, performanceTotals, type FeePerformance, type FeePerformanceRow, type MoneyState } from "@/lib/domain/finance";
import { worklogRange } from "@/lib/domain/hours-review";
import { feePerformanceQuery } from "@/lib/finance-data";
import { useTenant } from "@/lib/use-tenant";

/** Signed money with a true minus sign; never used for a missing value. */
const gbp = (n: number) => formatGBP(n).replace("-", "−");
const signedHours = (n: number) => `${n < 0 ? "−" : ""}${hrs(Math.abs(n))}`;
const pct = (n: number) => `${n.toLocaleString("en-GB", { maximumFractionDigits: 1 })}%`;
const WHY: Record<Exclude<MoneyState, "ok">, string> = { time_off: "Unavailable", missing_rates: "Withheld: rates missing" };

function Figure({ label, value, strong, muted }: { label: string; value: string; strong?: boolean; muted?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={`tabular-nums ${muted ? "text-muted-foreground" : "text-foreground"} ${strong ? "font-semibold" : ""}`}>{value}</dd>
    </div>
  );
}

function Badges({ row, p }: { row: FeePerformanceRow; p: FeePerformance }) {
  if (p.time === "off") return <StatusBadge tone="off">Hours unavailable</StatusBadge>;
  return (
    <>
      {p.time === "none" ? <StatusBadge tone="pending">No approved time yet</StatusBadge> : null}
      {p.hours?.state === "overrun" ? <StatusBadge tone="paused">{`Over budget hours by ${hrs(p.hours.overrun)}`}</StatusBadge> : null}
      {p.hours?.state === "not_set" ? <StatusBadge tone="pending">Budget hours not set</StatusBadge> : null}
      {p.fee?.state === "over" ? <StatusBadge tone="paused">{`Time value above fee by ${gbp(Math.abs(p.fee.remaining ?? 0))}`}</StatusBadge> : null}
      {row.agreed_fee === null ? <StatusBadge tone="pending">Agreed fee not set</StatusBadge> : null}
      {(row.unrated_hours ?? 0) > 0 ? <StatusBadge tone="paused">{`${hrs(row.unrated_hours ?? 0)} with no rate`}</StatusBadge> : null}
    </>
  );
}

/**
 * Project fee performance for Owner/Admins. Every figure is worked out in the database from approved time and the
 * rates entered in Finance; this screen only words them. Incomplete money figures are withheld, never shown short.
 */
export function Performance() {
  const { tenantId, ctx } = useTenant();
  const q = useQuery(feePerformanceQuery(tenantId));
  const timeOn = ctx.enabledModules.includes("timesheets");
  if (q.isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (q.error) return <p role="alert" className="text-sm text-destructive">{friendlyError(q.error)}</p>;
  const rows = q.data ?? [];
  const totals = performanceTotals(rows);
  const blocked = (v: number | null) => (!timeOn ? "Unavailable" : v === null ? "Withheld" : gbp(v));

  return (
    <div className="space-y-5">
      <div className="max-w-3xl space-y-2 text-sm text-muted-foreground">
        <p>How each project's approved time compares with its agreed fee and budget hours. Only approved timesheets count; draft, awaiting-approval and returned hours are left out.</p>
        <p className="font-medium text-foreground">These are indications from recorded time. They are not invoices, revenue, cash received or final profit.</p>
      </div>

      {!timeOn ? (
        <div role="status" className="rounded-lg border border-border bg-card p-4 text-sm">
          <p className="font-semibold text-foreground">Timesheets isn't switched on for this business</p>
          <p className="mt-1 text-muted-foreground">Approved hours, time value and labour cost are unavailable, so only fees and budget hours are shown. You can still set rates under Rates and costs, ready for when it is switched on.</p>
        </div>
      ) : null}
      {timeOn && totals.incompleteProjects > 0 ? (
        <div role="status" className="rounded-lg border border-warning/40 bg-warning-surface p-4 text-sm text-warning-foreground">
          <p className="font-semibold">Some approved hours have no rate</p>
          <p className="mt-1">
            {hrs(totals.unratedHours)} across {totals.incompleteProjects === 1 ? "1 project" : `${totals.incompleteProjects} projects`} were worked on days with no rate in force, so the money figures for those projects and the totals are withheld rather than shown short.{" "}
            <Link to="/t/$tenantId/finance" params={{ tenantId }} search={{ view: "rates" }} className="font-semibold underline underline-offset-2">Set rates</Link>
          </p>
        </div>
      ) : null}

      {rows.length === 0 ? (
        <p className="rounded-lg border border-border bg-card p-5 text-sm text-muted-foreground">No project has an agreed fee, budget hours or approved time yet. Add a fee and budget hours on a project to see it here.</p>
      ) : (
        <>
          {timeOn ? (
            <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Totals across the projects listed">
              {[
                { label: "Approved Hours", value: totals.approvedHours === null ? "Unavailable" : hrs(totals.approvedHours) },
                { label: "Chargeable Time Value", value: blocked(totals.chargeableValue) },
                { label: "Direct Labour Cost", value: blocked(totals.labourCost) },
                { label: "Indicative Contribution", value: blocked(totals.contribution), note: totals.contributionPct === null ? undefined : `${pct(totals.contributionPct)} of time value` },
              ].map((c) => (
                <div key={c.label} className="min-w-0 rounded-lg border border-border bg-card p-4">
                  <dt className="text-sm text-muted-foreground">{c.label}</dt>
                  <dd className="mt-1 break-words font-display text-xl font-bold tabular-nums text-foreground sm:text-2xl">{c.value}</dd>
                  {c.note ? <dd className="mt-0.5 text-xs text-muted-foreground">{c.note}</dd> : null}
                </div>
              ))}
            </dl>
          ) : null}

          <ul className="space-y-4" aria-label="Project fee performance">
            {rows.map((r) => {
              const p = feePerformance(r);
              const range = worklogRange(r.first_approved_date, r.last_approved_date);
              const off = p.time === "off";
              return (
                <li key={r.project_id} className="rounded-lg border border-border bg-card p-4 sm:p-5">
                  <div className="min-w-0">
                    <h3 className="break-words font-display text-base font-bold text-foreground">
                      <Link to="/t/$tenantId/projects/$projectId" params={{ tenantId, projectId: r.project_id }} className="rounded underline-offset-2 outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-ring">{r.project_reference} {r.project_name}</Link>
                    </h3>
                    <div className="mt-2 flex flex-wrap gap-1.5"><Badges row={r} p={p} /></div>
                  </div>
                  <div className="mt-4 grid gap-5 md:grid-cols-3">
                    <section aria-label="Hours">
                      <h4 className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground">Hours</h4>
                      <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                        <Figure label="Budget Hours" value={r.budget_hours === null ? "Not set" : hrs(r.budget_hours)} muted={r.budget_hours === null} />
                        <Figure label="Approved" value={off ? "Unavailable" : hrs(r.approved_hours ?? 0)} strong={!off} muted={off} />
                        <Figure label="Chargeable" value={off ? "Unavailable" : hrs(r.approved_chargeable ?? 0)} muted={off} />
                        <Figure label="Non-chargeable" value={off ? "Unavailable" : hrs(r.approved_non_chargeable ?? 0)} muted={off} />
                        <Figure label="Hours Remaining" value={off ? "Unavailable" : p.hours?.remaining == null ? "Budget not set" : signedHours(p.hours.remaining)} strong={!off && p.hours?.remaining != null} muted={off || p.hours?.remaining == null} />
                      </dl>
                    </section>
                    <section aria-label="Fee">
                      <h4 className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground">Against Agreed Fee</h4>
                      <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                        <Figure label="Agreed Fee" value={r.agreed_fee === null ? "Not set" : gbp(r.agreed_fee)} muted={r.agreed_fee === null} />
                        <Figure label="Chargeable Time Value" value={p.value === "ok" ? gbp(r.chargeable_value ?? 0) : WHY[p.value]} strong={p.value === "ok"} muted={p.value !== "ok"} />
                        <Figure label="Share Of Fee" value={p.value !== "ok" ? WHY[p.value] : p.fee?.usedPct == null ? (r.agreed_fee === null ? "Fee not set" : "Fee is £0") : pct(p.fee.usedPct)} muted={p.fee?.usedPct == null} />
                        <Figure label="Fee Less Time Value" value={p.value !== "ok" ? WHY[p.value] : p.fee?.remaining == null ? "Fee not set" : gbp(p.fee.remaining)} strong={p.fee?.remaining != null} muted={p.fee?.remaining == null} />
                      </dl>
                    </section>
                    <section aria-label="Contribution">
                      <h4 className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground">Indicative Contribution</h4>
                      <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                        <Figure label="Direct Labour Cost" value={p.cost === "ok" ? gbp(r.labour_cost ?? 0) : WHY[p.cost]} muted={p.cost !== "ok"} />
                        <Figure label="Contribution" value={p.cost === "ok" ? gbp(r.contribution ?? 0) : WHY[p.cost]} strong={p.cost === "ok"} muted={p.cost !== "ok"} />
                        <Figure label="Share Of Time Value" value={p.cost !== "ok" ? WHY[p.cost] : p.contributionPct === null ? "No chargeable value" : pct(p.contributionPct)} muted={p.contributionPct === null} />
                      </dl>
                    </section>
                  </div>
                  {(r.unrated_hours ?? 0) > 0 ? (
                    <p className="mt-4 text-sm text-muted-foreground">
                      {hrs(r.unrated_hours ?? 0)} of approved time ({hrs(r.unrated_chargeable_hours ?? 0)} chargeable) by {r.unrated_people === 1 ? "1 person" : `${r.unrated_people ?? 0} people`} has no rate for the day worked.
                    </p>
                  ) : null}
                  {range ? (
                    <p className="mt-4 text-sm">
                      <Link to="/t/$tenantId/time" params={{ tenantId }} search={{ view: "worklog", project: r.project_id, from: range.from, to: range.to }} className="text-primary underline underline-offset-2">
                        Approved Worklog{range.truncated ? " (Latest Year)" : ""}
                      </Link>
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </>
      )}

      <details className="max-w-3xl rounded-lg border border-border bg-card p-4 text-sm">
        <summary className="cursor-pointer font-semibold text-foreground">How These Figures Are Worked Out</summary>
        <ul className="mt-3 list-disc space-y-1.5 pl-5 text-muted-foreground">
          <li>Hours remaining = budget hours − all approved project hours (chargeable and non-chargeable). A minus figure is an overrun.</li>
          <li>Chargeable time value = approved chargeable hours × each person's charge-out rate (excluding VAT) in force on the day worked.</li>
          <li>Share of fee = chargeable time value ÷ agreed fee. Fee less time value = agreed fee − chargeable time value; a minus figure means the time is worth more than the fee.</li>
          <li>Direct labour cost = all approved project hours × each person's loaded labour rate in force on the day worked. Non-chargeable project time costs money too, so it is included.</li>
          <li>Indicative contribution = chargeable time value − direct labour cost. Overheads, expenses, subcontractors and anything invoiced or paid are not included.</li>
          <li>If any approved hour has no rate for its day, that project's money figures and the totals are withheld. Nothing is estimated.</li>
          <li>"Not set" means no figure has been entered. It is not the same as zero.</li>
        </ul>
      </details>
    </div>
  );
}
