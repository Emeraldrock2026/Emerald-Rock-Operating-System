import { useState } from "react";
import { hrs } from "@/components/time/sheet-view";
import { StatusBadge } from "@/components/app/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatGBP } from "@/lib/domain/commercial";
import { formatDateGB } from "@/lib/domain/dates";
import { monthKey, monthLabel } from "@/lib/domain/finance-forecast";
import { emptyHireForm, hireModel, lastForecastDay, parseHireForm, type HireBaseline, type HireForm } from "@/lib/domain/hiring-scenario";

const gbp = (n: number) => formatGBP(n).replace("-", "−");
const money = (n: number | null) => (n === null ? "Withheld" : gbp(n));
const signed = (n: number) => `${n > 0 ? "+" : ""}${gbp(n)}`;
const up1 = (n: number) => (Math.ceil(n * 10) / 10).toLocaleString("en-GB", { maximumFractionDigits: 1 });

const FIELDS: readonly { key: Exclude<keyof HireForm, "start">; label: string; hint: string }[] = [
  { key: "annualCost", label: "Annual employment cost (£)", hint: "Salary plus employer NI, pension and benefits for a year." },
  { key: "upfront", label: "One-off hiring costs (£)", hint: "Recruitment, equipment and similar. Type 0 if none." },
  { key: "monthlyHours", label: "Available hours in a full month", hint: "After allowing for leave and closures." },
  { key: "rate", label: "Charge-out rate per hour, excluding VAT (£)", hint: "What this person's time would be charged at." },
  { key: "utilisationPct", label: "Share of hours on new chargeable work (%)", hint: "Only work that isn't already in the planner." },
];

/**
 * "Can we support another hire?" beside the forecast. Nothing here is saved or sent anywhere: the figures live in
 * this panel only and are cleared when the business or the forecast's date changes (the parent keys it on both).
 */
export function HiringScenario({ months, today }: { months: readonly HireBaseline[]; today: string }) {
  const [form, setForm] = useState<HireForm>(() => emptyHireForm(today));
  const last = lastForecastDay(months);
  if (months.length === 0 || last === null) return null;
  const parsed = parseHireForm(form, today, last);
  const result = parsed.value ? hireModel(months, parsed.value, today) : null;
  const touched = Object.entries(form).some(([k, v]) => (k === "start" ? v !== today : v.trim() !== ""));
  const baselineWithheld = months.filter((m) => m.surplus === null).length;
  const downsideWithheld = months.filter((m) => m.downsideSurplus === null).length;

  return (
    <section className="space-y-4 rounded-lg border border-border bg-card p-4 sm:p-5" aria-labelledby="hiring-scenario-title">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <div className="min-w-0">
          <h3 id="hiring-scenario-title" className="font-display text-base font-bold text-foreground">Can we support another hire?</h3>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
            Try one extra hire against the forecast above. Count only work that is additional to what is already planned, so nothing is counted twice. This is a scenario: nothing is saved and the forecast itself doesn't change.
          </p>
        </div>
        {touched ? <Button type="button" variant="ghost" size="sm" onClick={() => setForm(emptyHireForm(today))}>Clear</Button> : null}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor="hire-start">Start date</Label>
          <Input id="hire-start" type="date" min={today} max={last} value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })}
            aria-invalid={!!parsed.errors.start} aria-describedby="hire-start-hint" />
          <p id="hire-start-hint" className={`text-xs ${parsed.errors.start ? "text-destructive" : "text-muted-foreground"}`}>
            {parsed.errors.start ?? `Between ${formatDateGB(today)} and ${formatDateGB(last)}.`}
          </p>
        </div>
        {FIELDS.map((f) => (
          <div key={f.key} className="min-w-0 space-y-1.5">
            <Label htmlFor={`hire-${f.key}`}>{f.label}</Label>
            <Input id={`hire-${f.key}`} inputMode="decimal" autoComplete="off" value={form[f.key]} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
              aria-invalid={!!parsed.errors[f.key]} aria-describedby={`hire-${f.key}-hint`} />
            <p id={`hire-${f.key}-hint`} className={`text-xs ${parsed.errors[f.key] ? "text-destructive" : "text-muted-foreground"}`}>{parsed.errors[f.key] ?? f.hint}</p>
          </div>
        ))}
      </div>

      <div aria-live="polite" className="space-y-4">
        {!result ? (
          <p role="status" className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">
            {parsed.complete ? "Correct the figures marked above to see the scenario." : "Fill in every box to see the scenario. No figures are suggested for you."}
          </p>
        ) : (
          <>
            <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3" aria-label="Scenario result">
              {[
                { label: "Change in surplus over the months shown", value: signed(result.delta), note: `${gbp(result.value)} new work less ${gbp(result.cost)} cost of the hire` },
                { label: "Additional chargeable hours", value: hrs(result.hours), note: `Break-even needs ${up1(result.breakEvenHours)} h` },
                { label: "Break-even utilisation", value: `${up1(result.breakEvenPct)}%`, note: result.breakEvenPct > 100 ? "More than the hours available" : "Of the hire's available hours, including one-off costs" },
              ].map((c) => (
                <div key={c.label} className="min-w-0 rounded-lg border border-border bg-muted/40 p-4">
                  <dt className="text-sm text-muted-foreground">{c.label}</dt>
                  <dd className="mt-1 break-words font-display text-xl font-bold tabular-nums text-foreground sm:text-2xl">{c.value}</dd>
                  <dd className="mt-0.5 text-xs text-muted-foreground">{c.note}</dd>
                </div>
              ))}
            </dl>
            <div className="flex flex-wrap gap-1.5">
              {result.breakEvenPct > 100 ? <StatusBadge tone="paused">Even full utilisation falls short at this rate</StatusBadge>
                : result.delta < 0 ? <StatusBadge tone="paused">New work falls short of the cost of this hire</StatusBadge>
                : <StatusBadge tone="ok">Estimated new work covers the cost of this hire</StatusBadge>}
              {baselineWithheld > 0 ? <StatusBadge tone="pending">{`Forecast surplus withheld for ${baselineWithheld} of ${months.length} months`}</StatusBadge> : null}
            </div>

            <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Forecast now and with the hire, month by month">
              <table className="w-full min-w-[46rem] text-right text-sm tabular-nums">
                <thead>
                  <tr className="border-b border-border text-xs text-muted-foreground">
                    <th scope="col" className="py-2 pr-3 text-left font-medium">Month</th>
                    <th scope="col" className="py-2 pr-3 font-medium">Extra hours</th>
                    <th scope="col" className="py-2 pr-3 font-medium">New work</th>
                    <th scope="col" className="py-2 pr-3 font-medium">Cost of hire</th>
                    <th scope="col" className="py-2 pr-3 font-medium">Change</th>
                    <th scope="col" className="py-2 pr-3 font-medium">Surplus now</th>
                    <th scope="col" className="py-2 font-medium">Surplus with hire</th>
                  </tr>
                </thead>
                <tbody>
                  {result.rows.map((r) => (
                    <tr key={r.month} className="border-b border-border">
                      <th scope="row" className="py-2 pr-3 text-left font-medium text-foreground">{monthLabel(monthKey(r.month))}</th>
                      <td className="py-2 pr-3">{hrs(r.hours)}</td>
                      <td className="py-2 pr-3">{gbp(r.value)}</td>
                      <td className="py-2 pr-3">{gbp(r.cost)}</td>
                      <td className="py-2 pr-3">{signed(r.delta)}</td>
                      <td className={`py-2 pr-3 ${r.surplus === null ? "text-muted-foreground" : ""}`}>{money(r.surplus)}</td>
                      <td className={`py-2 ${r.after === null ? "text-muted-foreground" : "font-semibold"}`}>{money(r.after)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <th scope="row" className="py-2 pr-3 text-left font-semibold text-foreground">Total</th>
                    <td className="py-2 pr-3 font-semibold">{hrs(result.hours)}</td>
                    <td className="py-2 pr-3 font-semibold">{gbp(result.value)}</td>
                    <td className="py-2 pr-3 font-semibold">{gbp(result.cost)}</td>
                    <td className="py-2 pr-3 font-semibold">{signed(result.delta)}</td>
                    <td className={`py-2 pr-3 ${result.surplusBefore === null ? "text-muted-foreground" : "font-semibold"}`}>{money(result.surplusBefore)}</td>
                    <td className={`py-2 ${result.surplusAfter === null ? "text-muted-foreground" : "font-semibold"}`}>{money(result.surplusAfter)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
            <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2" aria-label="Downside view with the hire">
              <div className="min-w-0">
                <dt className="text-xs text-muted-foreground">Downside surplus now (planned work above fees left excluded)</dt>
                <dd className={`tabular-nums ${result.downsideBefore === null ? "text-muted-foreground" : "text-foreground"}`}>{result.downsideBefore === null ? `Withheld for ${downsideWithheld} of ${months.length} months` : gbp(result.downsideBefore)}</dd>
              </div>
              <div className="min-w-0">
                <dt className="text-xs text-muted-foreground">Downside surplus with the hire</dt>
                <dd className={`tabular-nums ${result.downsideAfter === null ? "text-muted-foreground" : "font-semibold text-foreground"}`}>{money(result.downsideAfter)}</dd>
              </div>
            </dl>
          </>
        )}
      </div>

      <p className="text-xs text-muted-foreground">
        The annual cost is spread evenly over the calendar days of the year from the start date, the same way the forecast costs your current staff, and available hours are scaled to the part of the start month worked. It assumes the same rate and share of new work every month, and that the new work exists and is within what clients have agreed to pay. Timing of invoices and payments is not considered.
      </p>
    </section>
  );
}
