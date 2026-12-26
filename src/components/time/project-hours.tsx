import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { StatusBadge } from "@/components/app/status-badge";
import { useTenant } from "@/lib/use-tenant";
import { hoursPosition, unapprovedHours, worklogRange, type HoursReviewRow } from "@/lib/domain/hours-review";
import { friendlyError } from "@/lib/db-errors";
import { hoursReviewQuery } from "@/lib/time-data";
import { hrs } from "./sheet-view";

function Position({ row }: { row: HoursReviewRow }) {
  const p = hoursPosition(row.budget_hours, row.approved_hours);
  if (p.state === "not_set") return <StatusBadge tone="pending">Budget hours not set</StatusBadge>;
  if (p.state === "overrun") return <StatusBadge tone="paused">{`Over budget by ${hrs(p.overrun)}`}</StatusBadge>;
  if (p.state === "zero") return <StatusBadge tone="pending">Budget is 0 h</StatusBadge>;
  return <StatusBadge tone="ok">{`${hrs(p.remaining ?? 0)} remaining`}</StatusBadge>;
}

function WorklogLink({ row, tenantId }: { row: HoursReviewRow; tenantId: string }) {
  const range = worklogRange(row.first_approved_date, row.last_approved_date);
  if (!range) return <span className="text-muted-foreground">No approved time yet</span>;
  return (
    <Link to="/t/$tenantId/time" params={{ tenantId }} search={{ view: "worklog", project: row.project_id, from: range.from, to: range.to }}
      className="text-primary underline underline-offset-2">
      Approved Worklog{range.truncated ? " (Latest Year)" : ""}
    </Link>
  );
}

const signed = (n: number | null) => (n === null ? "Not set" : `${n < 0 ? "−" : ""}${hrs(Math.abs(n))}`);

/** Approved project hours against budget hours. Shown only to people with commercial access; the database enforces it. */
export function ProjectHours() {
  const { tenantId } = useTenant();
  const q = useQuery(hoursReviewQuery(tenantId));
  if (q.isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (q.error) return <p role="alert" className="text-sm text-destructive">{friendlyError(q.error)}</p>;
  const rows = q.data ?? [];
  return (
    <div className="space-y-4">
      <p className="max-w-3xl text-sm text-muted-foreground">
        Approved project hours for the whole life of each project, against its budget hours. Draft, awaiting-approval and returned hours are shown separately and are not counted.
        Internal time and leave are never project hours. No fees, rates or invoice values are used here.
      </p>
      {rows.length === 0 ? <p className="text-sm text-muted-foreground">No project has budget hours or recorded time yet.</p> : (
        <>
          <div className="hidden overflow-x-auto rounded-lg border bg-card lg:block">
            <table className="w-full text-left text-sm">
              <thead className="border-b text-muted-foreground">
                <tr>{["Project", "Budget", "Approved", "Chargeable", "Non-chargeable", "Remaining", "Position", "Not approved", "Evidence"].map((h) => <th key={h} scope="col" className="px-3 py-2 font-medium">{h}</th>)}</tr>
              </thead>
              <tbody className="divide-y">
                {rows.map((r) => {
                  const p = hoursPosition(r.budget_hours, r.approved_hours);
                  return (
                    <tr key={r.project_id} className="align-top">
                      <td className="px-3 py-2"><span className="font-medium text-foreground">{r.project_reference}</span> {r.project_name}</td>
                      <td className="whitespace-nowrap px-3 py-2 tabular-nums">{r.budget_hours === null ? "Not set" : hrs(r.budget_hours)}</td>
                      <td className="whitespace-nowrap px-3 py-2 font-medium tabular-nums">{hrs(r.approved_hours)}</td>
                      <td className="whitespace-nowrap px-3 py-2 tabular-nums">{hrs(r.approved_chargeable)}</td>
                      <td className="whitespace-nowrap px-3 py-2 tabular-nums">{hrs(r.approved_non_chargeable)}</td>
                      <td className="whitespace-nowrap px-3 py-2 tabular-nums">{signed(p.remaining)}</td>
                      <td className="px-3 py-2"><Position row={r} /></td>
                      <td className="px-3 py-2 tabular-nums"><Unapproved row={r} /></td>
                      <td className="px-3 py-2"><WorklogLink row={r} tenantId={tenantId} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <ul className="space-y-3 lg:hidden" aria-label="Project hours">
            {rows.map((r) => (
              <li key={r.project_id} className="rounded-lg border bg-card p-4 text-sm">
                <p className="truncate font-medium text-foreground">{r.project_reference} {r.project_name}</p>
                <div className="mt-2"><Position row={r} /></div>
                <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2">
                  <div><dt className="text-muted-foreground">Budget</dt><dd className="tabular-nums">{r.budget_hours === null ? "Not set" : hrs(r.budget_hours)}</dd></div>
                  <div><dt className="text-muted-foreground">Approved</dt><dd className="font-medium tabular-nums">{hrs(r.approved_hours)}</dd></div>
                  <div><dt className="text-muted-foreground">Chargeable</dt><dd className="tabular-nums">{hrs(r.approved_chargeable)}</dd></div>
                  <div><dt className="text-muted-foreground">Non-chargeable</dt><dd className="tabular-nums">{hrs(r.approved_non_chargeable)}</dd></div>
                  <div><dt className="text-muted-foreground">Remaining</dt><dd className="tabular-nums">{signed(hoursPosition(r.budget_hours, r.approved_hours).remaining)}</dd></div>
                  <div><dt className="text-muted-foreground">Not Approved</dt><dd className="tabular-nums"><Unapproved row={r} /></dd></div>
                </dl>
                <p className="mt-3"><WorklogLink row={r} tenantId={tenantId} /></p>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function Unapproved({ row }: { row: HoursReviewRow }) {
  const total = unapprovedHours(row);
  if (total === 0) return <>None</>;
  return (
    <>
      {hrs(total)}
      <span className="block text-xs text-muted-foreground">Draft {hrs(row.draft_hours)} · Awaiting approval {hrs(row.submitted_hours)} · Returned {hrs(row.returned_hours)}</span>
    </>
  );
}
