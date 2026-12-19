import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Pencil } from "lucide-react";
import { StatusBadge } from "@/components/app/status-badge";
import { HiringScenario } from "@/components/finance/hiring-scenario";
import { hrs } from "@/components/time/sheet-view";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { friendlyError } from "@/lib/db-errors";
import { formatGBP } from "@/lib/domain/commercial";
import { formatDateGB } from "@/lib/domain/dates";
import { buildForecast, costsFormFrom, forecastTotals, monthKey, monthLabel, parseCostsForm, type CostsForm, type ForecastLine, type ForecastMonth, type Missing } from "@/lib/domain/finance-forecast";
import { financeKey, forecastQuery, saveMonthCosts } from "@/lib/finance-data";
import { useTenant } from "@/lib/use-tenant";

const gbp = (n: number) => formatGBP(n).replace("-", "−");
const money = (n: number | null, none = "Withheld") => (n === null ? none : gbp(n));
const pct = (n: number) => `${n.toLocaleString("en-GB", { maximumFractionDigits: 1 })}%`;
const HEAD = "font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground";
const WHY: Record<Missing, string> = {
  rates: "some hours have no charge-out rate",
  staff_cost: "someone has no cost rate",
  overheads: "overheads not entered",
  other_expenses: "other expenses not entered",
};

function Figure({ label, value, strong, muted }: { label: string; value: string; strong?: boolean; muted?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={`break-words tabular-nums ${muted ? "text-muted-foreground" : "text-foreground"} ${strong ? "font-semibold" : ""}`}>{value}</dd>
    </div>
  );
}

function lineNote(l: ForecastLine): string {
  if (l.billing === "no_fee") return "No agreed fee entered: planned work not counted";
  if (l.billing === "zero_fee") return "Agreed fee is £0: planned work not counted";
  if (l.unratedHours > 0) return `${hrs(l.unratedHours)} with no rate`;
  if (l.aboveFee === null && l.plannedValue > 0) return "Fee left can't be told";
  if ((l.aboveFee ?? 0) > 0) return `${gbp(l.aboveFee ?? 0)} above the fee left`;
  return "";
}

function MonthCard({ m, today, tenantId, onEdit }: { m: ForecastMonth; today: string; tenantId: string; onEdit: () => void }) {
  const current = monthKey(m.month) === monthKey(today);
  const r = m.row;
  const entered = r.overheads !== null || r.other_expenses !== null;
  return (
    <li className="rounded-lg border border-border bg-card p-4 sm:p-5">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <div className="min-w-0">
          <h3 className="font-display text-base font-bold text-foreground">{monthLabel(monthKey(m.month))}</h3>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {current ? <StatusBadge tone="ok">{today === m.month ? "Planned from today" : `Approved to ${formatDateGB(addDay(today, -1))}, planned from today`}</StatusBadge> : <StatusBadge tone="pending">Planned work only</StatusBadge>}
            {m.missing.length ? <StatusBadge tone="paused">{`Surplus withheld: ${m.missing.map((k) => WHY[k]).join("; ")}`}</StatusBadge> : null}
            {(m.aboveFee ?? 0) > 0 ? <StatusBadge tone="paused">{`${gbp(m.aboveFee ?? 0)} above fees left`}</StatusBadge> : null}
            {m.uncapped ? <StatusBadge tone="paused">Fees left can't be told: downside not capped</StatusBadge> : null}
            {m.uncertainHours > 0 ? <StatusBadge tone="pending">{`${hrs(m.uncertainHours)} with no agreed fee`}</StatusBadge> : null}
            {m.conflictHours > 0 ? <StatusBadge tone="paused">{`${hrs(m.conflictHours)} planned on unavailable days`}</StatusBadge> : null}
            {r.part_costed_people > 0 ? <StatusBadge tone="pending">{`${r.part_costed_people} costed for part of the month`}</StatusBadge> : null}
          </div>
        </div>
        <Button variant="outline" size="sm" onClick={onEdit} aria-label={`${entered ? "Change" : "Enter"} business costs for ${monthLabel(monthKey(m.month))}`}>
          <Pencil className="size-4" aria-hidden />{entered ? "Change costs" : "Enter costs"}
        </Button>
      </div>

      <div className="mt-4 grid gap-5 md:grid-cols-3">
        <section aria-label="Estimated work value">
          <h4 className={HEAD}>Estimated work value</h4>
          <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
            <Figure label="Approved chargeable" value={`${gbp(m.approvedValue)} · ${hrs(m.approvedHours)}`} />
            <Figure label="Planned on fee projects" value={`${gbp(m.plannedValue)} · ${hrs(m.plannedHours)}`} />
            <Figure label="Work value" value={money(m.workValue)} strong={m.workValue !== null} muted={m.workValue === null} />
            <Figure label="Above fees left" value={m.aboveFee === null ? "Can't be told" : gbp(m.aboveFee)} muted={(m.aboveFee ?? 0) === 0} />
          </dl>
        </section>
        <section aria-label="Costs">
          <h4 className={HEAD}>Costs</h4>
          <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
            <Figure label={`Staff (${r.active_people} ${r.active_people === 1 ? "person" : "people"})`} value={money(m.staffCost, `Withheld: ${r.uncosted_people} with no rate`)} muted={m.staffCost === null} />
            <Figure label="Overheads" value={money(r.overheads, "Not entered")} muted={r.overheads === null} />
            <Figure label="Other expenses" value={money(r.other_expenses, "Not entered")} muted={r.other_expenses === null} />
            <Figure label="Total cost" value={money(m.totalCost)} strong={m.totalCost !== null} muted={m.totalCost === null} />
          </dl>
          {r.costs_note ? <p className="mt-2 break-words text-xs text-muted-foreground">Note: {r.costs_note}</p> : null}
        </section>
        <section aria-label="Indicative operating surplus">
          <h4 className={HEAD}>Indicative operating surplus</h4>
          <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
            <Figure label="Work value less cost" value={money(m.surplus)} strong={m.surplus !== null} muted={m.surplus === null} />
            <Figure label="Margin" value={m.surplus === null ? "Withheld" : m.marginPct === null ? "No work value" : pct(m.marginPct)} muted={m.marginPct === null} />
            <Figure label="Downside work value" value={m.uncapped ? "Can't be capped" : money(m.downsideValue)} muted={m.downsideValue === null} />
            <Figure label="Downside surplus" value={m.uncapped ? "Can't be capped" : money(m.downsideSurplus)} strong={m.downsideSurplus !== null} muted={m.downsideSurplus === null} />
          </dl>
          <p className="mt-2 text-xs text-muted-foreground">Downside leaves out planned work above the fees left.</p>
        </section>
      </div>

      {current && ((r.submitted_hours ?? 0) > 0 || (r.unsubmitted_hours ?? 0) > 0 || (r.unconfirmed_planned_hours ?? 0) > 0) ? (
        <p className="mt-4 text-sm text-muted-foreground">
          Not counted yet: {hrs(r.submitted_hours ?? 0)} awaiting approval, {hrs(r.unsubmitted_hours ?? 0)} in draft or returned timesheets, and {hrs(r.unconfirmed_planned_hours ?? 0)} planned on earlier days with no approved timesheet.{" "}
          {(r.submitted_hours ?? 0) > 0 ? <Link to="/t/$tenantId/approvals" params={{ tenantId }} className="font-semibold text-primary underline underline-offset-2">Open approvals</Link> : null}
        </p>
      ) : null}

      {m.lines.length ? (
        <details className="mt-4 text-sm">
          <summary className="cursor-pointer font-semibold text-foreground">{`Work by project (${m.lines.length})`}</summary>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[40rem] text-left text-sm">
              <thead>
                <tr className="border-b border-border text-xs text-muted-foreground">
                  <th scope="col" className="py-2 pr-3 font-medium">Project</th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">Approved</th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">Planned</th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">Value</th>
                  <th scope="col" className="py-2 font-medium">Notes</th>
                </tr>
              </thead>
              <tbody>
                {m.lines.map((l) => (
                  <tr key={l.project.project_id} className="border-b border-border last:border-0">
                    <th scope="row" className="py-2 pr-3 font-medium">
                      <Link to="/t/$tenantId/projects/$projectId" params={{ tenantId, projectId: l.project.project_id }} className="text-foreground underline-offset-2 hover:underline">{l.project.reference} {l.project.name}</Link>
                    </th>
                    <td className="py-2 pr-3 text-right tabular-nums">{hrs(l.approvedHours)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{hrs(l.plannedHours)}{l.conflictHours > 0 ? ` (+${hrs(l.conflictHours)} unavailable)` : ""}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{l.billing === "fee" ? (l.unratedHours > 0 ? "Withheld" : gbp(l.approvedValue + l.plannedValue)) : l.approvedValue > 0 ? gbp(l.approvedValue) : "Not counted"}</td>
                    <td className="py-2 text-muted-foreground">{lineNote(l)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      ) : <p className="mt-4 text-sm text-muted-foreground">No approved or planned project work in this month yet.</p>}
    </li>
  );
}

function addDay(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function CostsDialog({ m, tenantId, onClose }: { m: ForecastMonth; tenantId: string; onClose: () => void }) {
  const [form, setForm] = useState<CostsForm>(() => costsFormFrom(m.row));
  const [errors, setErrors] = useState<Partial<Record<keyof CostsForm, string>>>({});
  const queryClient = useQueryClient();
  const label = monthLabel(monthKey(m.month));
  const save = useMutation({
    mutationFn: async () => {
      const parsed = parseCostsForm(form);
      setErrors(parsed.errors);
      if (!parsed.value) throw new Error("CHECK_FORM");
      await saveMonthCosts(tenantId, m.month, parsed.value, m.row.costs_version);
    },
    onSuccess: () => { toast.success(`Costs saved for ${label}.`); onClose(); },
    onError: (e) => { if (!(e instanceof Error && e.message === "CHECK_FORM")) toast.error(friendlyError(e)); },
    onSettled: () => queryClient.invalidateQueries({ queryKey: financeKey(tenantId) }),
  });
  const field = (key: "overheads" | "other_expenses", text: string, hint: string) => (
    <div className="space-y-1.5">
      <Label htmlFor={`costs-${key}`}>{text}</Label>
      <Input id={`costs-${key}`} inputMode="decimal" value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })}
        aria-invalid={!!errors[key]} aria-describedby={`costs-${key}-hint`} />
      <p id={`costs-${key}-hint`} className={`text-xs ${errors[key] ? "text-destructive" : "text-muted-foreground"}`}>{errors[key] ?? hint}</p>
    </div>
  );
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent>
        <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{`Business costs for ${label}`}</DialogTitle>
            <DialogDescription>
              Excluding VAT. Leave out salaries, employer NI, pensions and staff benefits: those are already counted from Rates and costs. Leave a box empty if you don't know yet; type 0 if there is none.
            </DialogDescription>
          </DialogHeader>
          {field("overheads", "Overheads for the month (£)", "Rent, software, insurance, professional fees and similar running costs.")}
          {field("other_expenses", "Other expenses for the month (£)", "Anything else the business expects to pay this month.")}
          <div className="space-y-1.5">
            <Label htmlFor="costs-note">Note (optional)</Label>
            <Input id="costs-note" value={form.note} maxLength={500} onChange={(e) => setForm({ ...form, note: e.target.value })} aria-invalid={!!errors.note} />
            {errors.note ? <p className="text-xs text-destructive">{errors.note}</p> : null}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : "Save costs"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Six-month forecast for Owner/Admins. The database separates approved chargeable time (to yesterday) from planned
 * work (today onwards) and values each hour at the rate in force that day; this screen words the result and withholds
 * anything with a missing input.
 */
export function Forecast() {
  const { tenantId } = useTenant();
  const q = useQuery(forecastQuery(tenantId));
  const [editing, setEditing] = useState<string | null>(null);
  if (q.isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (q.error || !q.data) return <p role="alert" className="text-sm text-destructive">{friendlyError(q.error)}</p>;
  const data = q.data;
  const months = buildForecast(data);
  const totals = forecastTotals(months);
  const editingMonth = months.find((m) => m.month === editing) ?? null;
  const noWork = months.every((m) => m.lines.length === 0);
  const scale = Math.max(1, ...months.map((m) => Math.max(m.workValue ?? 0, m.totalCost ?? 0)));

  return (
    <div className="space-y-5">
      <div className="max-w-3xl space-y-2 text-sm text-muted-foreground">
        <p>What the work already approved and the work in the planner would be worth at each person's charge-out rate, against the cost of employing your staff and running the business. All amounts are in pounds, excluding VAT.</p>
        <p className="font-medium text-foreground">This is an estimate from plans and recorded time. It is not invoiced revenue, cash in the bank or final profit.</p>
      </div>

      {!data.planner_enabled ? (
        <div role="status" className="rounded-lg border border-border bg-card p-4 text-sm">
          <p className="font-semibold text-foreground">The planner isn't switched on for this business</p>
          <p className="mt-1 text-muted-foreground">There is no planned work to forecast from, so only approved time and costs are shown.</p>
        </div>
      ) : null}
      {!data.time_enabled ? (
        <div role="status" className="rounded-lg border border-border bg-card p-4 text-sm">
          <p className="font-semibold text-foreground">Timesheets isn't switched on for this business</p>
          <p className="mt-1 text-muted-foreground">Approved time is unavailable, so the forecast uses planned work only and can't tell how much of each fee is left.</p>
        </div>
      ) : null}
      {totals.missing.length ? (
        <div role="status" className="rounded-lg border border-warning/40 bg-warning-surface p-4 text-sm text-warning-foreground">
          <p className="font-semibold">{totals.incompleteMonths === months.length ? "The surplus is withheld for every month" : `The surplus is withheld for ${totals.incompleteMonths} of ${months.length} months`}</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {totals.missing.includes("rates") ? <li>Some approved or planned hours have no charge-out rate for their day. <Link to="/t/$tenantId/finance" params={{ tenantId }} search={{ view: "rates" }} className="font-semibold underline underline-offset-2">Set rates</Link></li> : null}
            {totals.missing.includes("staff_cost") ? <li>At least one active person has no cost rate. <Link to="/t/$tenantId/finance" params={{ tenantId }} search={{ view: "rates" }} className="font-semibold underline underline-offset-2">Set rates</Link></li> : null}
            {totals.missing.includes("overheads") || totals.missing.includes("other_expenses") ? <li>Overheads or other expenses haven't been entered for some months. Use "Enter costs" on each month below; type 0 if there are none.</li> : null}
          </ul>
          <p className="mt-1">Nothing is estimated for you, so incomplete totals are held back rather than shown short.</p>
        </div>
      ) : null}

      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-3" aria-label="Totals for the six months">
        {[
          { label: "Estimated work value", value: money(totals.workValue), note: totals.aboveFee === null ? "Fee left can't be told for some work" : totals.aboveFee > 0 ? `${gbp(totals.aboveFee)} of this is above the fees left` : undefined },
          { label: "Cost of staff", value: money(totals.staffCost), note: "Everyone's annual cost by calendar day, busy or not" },
          { label: "Overheads and other", value: money(totals.businessCosts, "Not all entered") },
          { label: "Indicative operating surplus", value: money(totals.surplus), note: totals.marginPct === null ? undefined : `${pct(totals.marginPct)} of work value` },
          { label: "Downside work value", value: totals.uncappedMonths > 0 ? "Can't be capped" : money(totals.downsideValue), note: "Planned work above the fees left is excluded" },
          { label: "Downside surplus", value: totals.uncappedMonths > 0 ? "Can't be capped" : money(totals.downsideSurplus), note: totals.uncappedMonths > 0 ? `Fees left can't be told in ${totals.uncappedMonths} of ${months.length} months` : "If work above the fees left is not recovered" },
        ].map((c) => (
          <div key={c.label} className="min-w-0 rounded-lg border border-border bg-card p-4">
            <dt className="text-sm text-muted-foreground">{c.label}</dt>
            <dd className="mt-1 break-words font-display text-xl font-bold tabular-nums text-foreground sm:text-2xl">{c.value}</dd>
            {c.note ? <dd className="mt-0.5 text-xs text-muted-foreground">{c.note}</dd> : null}
          </div>
        ))}
      </dl>

      {noWork ? (
        <p className="rounded-lg border border-border bg-card p-5 text-sm text-muted-foreground">
          There is no approved or planned project work in the next six months yet. Book work in the planner and it will appear here; costs can be entered in the meantime.
        </p>
      ) : (
        <section aria-label="Six months at a glance" className="rounded-lg border border-border bg-card p-4 sm:p-5">
          <h3 className="font-display text-base font-bold text-foreground">Six months at a glance</h3>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[44rem] text-left text-sm">
              <thead>
                <tr className="border-b border-border text-xs text-muted-foreground">
                  <th scope="col" className="py-2 pr-3 font-medium">Month</th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">Work value</th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">Total cost</th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">Surplus</th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">Downside surplus</th>
                  <th scope="col" className="hidden w-40 py-2 font-medium md:table-cell">Value against cost</th>
                </tr>
              </thead>
              <tbody>
                {months.map((m) => (
                  <tr key={m.month} className="border-b border-border last:border-0">
                    <th scope="row" className="py-2 pr-3 font-medium text-foreground">{monthLabel(monthKey(m.month))}</th>
                    <td className={`py-2 pr-3 text-right tabular-nums ${m.workValue === null ? "text-muted-foreground" : ""}`}>{money(m.workValue)}</td>
                    <td className={`py-2 pr-3 text-right tabular-nums ${m.totalCost === null ? "text-muted-foreground" : ""}`}>{money(m.totalCost)}</td>
                    <td className={`py-2 pr-3 text-right font-semibold tabular-nums ${m.surplus === null ? "font-normal text-muted-foreground" : ""}`}>{money(m.surplus)}</td>
                    <td className={`py-2 pr-3 text-right tabular-nums ${m.downsideSurplus === null ? "text-muted-foreground" : ""}`}>{m.uncapped ? "Not capped" : money(m.downsideSurplus)}</td>
                    <td className="hidden py-2 md:table-cell" aria-hidden>
                      {m.workValue !== null ? <div className="h-1.5 rounded-full bg-primary" style={{ width: `${Math.max((m.workValue / scale) * 100, 1)}%` }} /> : null}
                      {m.totalCost !== null ? <div className="mt-1 h-1.5 rounded-full bg-foreground/40" style={{ width: `${Math.max((m.totalCost / scale) * 100, 1)}%` }} /> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 hidden text-xs text-muted-foreground md:block">Bars: work value (emerald) above total cost (grey), on one scale.</p>
        </section>
      )}

      <HiringScenario key={`${tenantId}:${data.today}`} months={months} today={data.today} />

      <ul className="space-y-4" aria-label="Forecast by month">
        {months.map((m) => <MonthCard key={m.month} m={m} today={data.today} tenantId={tenantId} onEdit={() => setEditing(m.month)} />)}
      </ul>
      {editingMonth ? <CostsDialog key={editingMonth.month} m={editingMonth} tenantId={tenantId} onClose={() => setEditing(null)} /> : null}

      <details className="max-w-3xl rounded-lg border border-border bg-card p-4 text-sm">
        <summary className="cursor-pointer font-semibold text-foreground">Assumptions and how these figures are worked out</summary>
        <ul className="mt-3 list-disc space-y-1.5 pl-5 text-muted-foreground">
          <li>Up to yesterday, only approved chargeable time counts. From today onwards, only planner allocations count. A day is never counted both ways.</li>
          <li>Each hour is valued at that person's charge-out rate in force on the day, so a rate that starts later applies from its start date.</li>
          <li>Planned work counts only on projects with an agreed fee above £0. Work on a project with no fee entered is shown as uncertain and left out; a £0 fee is treated as non-billable.</li>
          <li>Above fees left = planned value beyond each project's agreed fee less its approved chargeable value to date. It is a warning, and is not taken off the work value.</li>
          <li>Downside view = the same forecast with that planned value above the fees left taken out, as if it were never recovered. Where the fee left can't be told for some planned work, the month is marked "not capped" and no downside figure is shown.</li>
          <li>Hours planned on closure days or approved leave are listed but not valued.</li>
          <li>Cost of staff = each active person's annual cost from Rates and costs, spread evenly over the calendar days of the year, whether or not they are booked. A person is costed from the day their first rate starts. People marked inactive are left out.</li>
          <li>Overheads and other expenses are the amounts you enter for each month. They must not include pay, employer NI, pensions or benefits, which are already in the cost of staff.</li>
          <li>Indicative operating surplus = estimated work value − cost of staff − overheads − other expenses. Margin = surplus ÷ work value.</li>
          <li>If any input is missing, the total it feeds is withheld. "Not entered" is not the same as zero.</li>
          <li>Invoices, payments, VAT, tax, subcontractors and project expenses are not part of this forecast.</li>
        </ul>
      </details>
    </div>
  );
}
