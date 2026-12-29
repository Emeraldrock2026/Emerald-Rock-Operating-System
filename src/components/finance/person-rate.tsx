import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { StatusBadge } from "@/components/app/status-badge";
import { Button } from "@/components/ui/button";
import { friendlyError } from "@/lib/db-errors";
import { formatGBP } from "@/lib/domain/commercial";
import { formatDateGB, type DateOnly } from "@/lib/domain/dates";
import { EMPTY_RATE_FORM, formFromRate, rateSummary } from "@/lib/domain/finance";
import { employeeRatesQuery } from "@/lib/finance-data";
import { RateDialog, type Editing } from "./rates";

const perHour = (n: number) => `${formatGBP(Math.round(n * 100) / 100)}/h`;

/**
 * Cost and charge-out rate for one person, on their record and their onboarding plan. Render it only for an Owner/Admin with
 * Commercial on (canSeeFinance): the database gives rates to nobody else, and this uses the same editor and kept history as Finance, Rates.
 */
export function PersonRateCard({ tenantId, employee, today }: { tenantId: string; employee: { id: string; full_name: string; job_title?: string; active: boolean }; today: DateOnly }) {
  const q = useQuery(employeeRatesQuery(tenantId));
  const [editing, setEditing] = useState<Editing | null>(null);
  const s = rateSummary((q.data ?? []).filter((r) => r.employee_id === employee.id), today);
  const person = { id: employee.id, full_name: employee.full_name, job_title: employee.job_title ?? "", active: employee.active };
  return (
    <div className="space-y-2 border-t pt-4" aria-label="Cost and charge-out rate">
      <h3 className="text-sm font-semibold text-foreground">Cost And Charge-out Rate</h3>
      <p className="text-xs text-muted-foreground">Finance only: visible to Owner/Admins with Commercial on. {employee.full_name} and their managers never see it, and it is not part of any CV, search or assistant answer.</p>
      {q.error ? <p role="alert" className="text-sm text-destructive">{friendlyError(q.error)}</p> : !q.data ? <p className="text-sm text-muted-foreground">Loading…</p> : (
        <>
          {s.current ? (
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">
              <div><dt className="text-xs text-muted-foreground">In Force From</dt><dd className="font-medium">{formatDateGB(s.current.effective_from)}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Annual Cost</dt><dd className="font-medium tabular-nums">{formatGBP(s.current.annual_cost)}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Loaded Cost Per Hour</dt><dd className="font-medium tabular-nums">{perHour(s.current.loaded_hourly_rate)}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Charge-out, ex VAT</dt><dd className="font-medium tabular-nums">{perHour(s.current.charge_out_rate)}</dd></div>
            </dl>
          ) : (
            <p className="flex flex-wrap items-center gap-2 text-sm"><StatusBadge tone="paused">{s.next ? `No rate until ${formatDateGB(s.next.effective_from)}` : "No rate set"}</StatusBadge>
              <span className="text-muted-foreground">Bookings and approved time for this person can't be costed or valued until one is set. Nothing is assumed.</span></p>
          )}
          {s.current && s.next ? <p className="text-xs text-muted-foreground">A new rate starts on {formatDateGB(s.next.effective_from)}.</p> : null}
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" size="sm" variant={s.current ? "outline" : "default"} onClick={() => setEditing({ person, rate: null, form: s.all[0] ? formFromRate(s.all[0], false) : EMPTY_RATE_FORM })}>{s.all.length ? "New Rate" : "Set Rate"}</Button>
            <Link to="/t/$tenantId/finance" params={{ tenantId }} search={{ view: "rates" }} className="text-sm font-medium text-primary underline-offset-2 hover:underline">All Rates And History{s.all.length ? ` (${s.all.length})` : ""}</Link>
          </div>
        </>
      )}
      {editing ? <RateDialog key={`${employee.id}:new`} editing={editing} tenantId={tenantId} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}
