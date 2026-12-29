import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { friendlyError } from "@/lib/db-errors";
import { todayIn, type DateOnly } from "@/lib/domain/dates";
import { gbp } from "@/lib/domain/invoice-money";
import { bookingImpact } from "@/lib/domain/labour-control";
import { percent, projectFinancials } from "@/lib/domain/project-financials";
import { employeeRatesQuery } from "@/lib/finance-data";
import { projectFinancialsQuery } from "@/lib/project-financials-data";
import { useTenant } from "@/lib/use-tenant";

const money = (n: number | null, missing = "Withheld") => (n === null ? missing : gbp(n));
const hrs = (n: number | null, missing = "Not set") => (n === null ? missing : `${n.toLocaleString("en-GB", { maximumFractionDigits: 2 })} h`);

/**
 * What a booking costs and is worth, and where it leaves the project. Rendered only for an Owner/Admin with Commercial on; the
 * rates and project figures behind it are refused by the database to everyone else, so a planner without that access sees nothing.
 * It is a preview of the form as typed; the saved position is re-read after every save, edit or removal.
 */
export function BookingImpactPanel({ tenantId, employeeId, projectId, date, hoursText, previousHours }: { tenantId: string; employeeId: string; projectId: string; date: DateOnly; hoursText: string; previousHours: number }) {
  const { ctx } = useTenant();
  const today = todayIn(ctx.tenant?.timezone ?? "Europe/London");
  const rates = useQuery(employeeRatesQuery(tenantId));
  const fin = useQuery(projectFinancialsQuery(tenantId, projectId));
  const p = fin.data?.projects[0];
  const typed = Number(hoursText.trim());
  const hours = hoursText.trim() !== "" && Number.isFinite(typed) && typed >= 0 ? typed : null;
  const box = "rounded-md border border-border bg-muted/40 p-3 text-sm";
  if (rates.error || fin.error) return <p role="alert" className={`${box} text-destructive`}>Finance impact didn't load. {friendlyError(rates.error ?? fin.error)}</p>;
  if (!rates.data || !p) return <p className={`${box} text-muted-foreground`}>Working out the finance impact…</p>;
  const f = projectFinancials(p);
  const a = bookingImpact({ date, hours: hours ?? 0, previousHours, rates: rates.data.filter((r) => r.employee_id === employeeId), today: fin.data?.today || today, facts: p, fin: f });
  const Fig = ({ label, value, note }: { label: string; value: string; note?: string }) => <div className="min-w-0"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="font-medium tabular-nums text-foreground">{value}</dd>{note ? <dd className="text-xs text-muted-foreground">{note}</dd> : null}</div>;
  return (
    <section aria-label="Finance impact of this booking" className={box}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-semibold text-foreground">Finance Impact</h3>
        <span className="text-xs text-muted-foreground">Owner/Admin only. Cost and selling value are kept apart.</span>
      </div>
      <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
        <Fig label="This Booking" value={hours === null ? "Enter hours" : hrs(hours)} {...(previousHours ? { note: `Was ${hrs(previousHours)}` } : {})} />
        <Fig label="Cost" value={hours === null ? "—" : money(a.cost)} note="Loaded rate on that day" />
        <Fig label="Charge Value, ex VAT" value={hours === null ? "—" : money(a.value, "None")} />
        <Fig label="Hours Left After Bookings" value={hrs(a.after.hoursLeftAfterBookings, "No revised hours")} note={`${hrs(a.after.booked)} booked from today`} />
        <Fig label="Revised Hours" value={hrs(f.hours.revised)} note={f.hours.used === null ? "Timesheets off" : `${hrs(f.hours.used)} approved so far`} />
        <Fig label="Forecast Final Cost" value={money(a.after.finalCost)} />
        <Fig label="Forecast Profit" value={money(a.after.profit)} />
        <Fig label="Forecast Margin" value={percent(a.after.margin)} />
      </dl>
      <p className="mt-2 text-xs text-muted-foreground">{a.valueBasis}</p>
      {a.notes.length ? <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs text-warning-foreground">{a.notes.map((n) => <li key={n}>{n}</li>)}</ul> : null}
      <p className="mt-2 text-xs"><Link to="/t/$tenantId/finance" params={{ tenantId }} search={{ view: "dashboard", project: projectId }} className="font-medium text-primary underline-offset-2 hover:underline">Open This Project's Financials</Link></p>
    </section>
  );
}
