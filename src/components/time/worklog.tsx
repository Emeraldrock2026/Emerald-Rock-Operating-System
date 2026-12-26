import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useTenant } from "@/lib/use-tenant";
import { formatDateGB, isDateOnly, todayIn, type DateOnly } from "@/lib/domain/dates";
import { toCsv } from "@/lib/domain/exports";
import { WORKLOG_HEADERS, worklogCsvRows, worklogTotals } from "@/lib/domain/timesheets";
import { friendlyError } from "@/lib/db-errors";
import { downloadCsv } from "@/lib/exports";
import { projectsQuery } from "@/lib/projects-data";
import { worklogQuery } from "@/lib/time-data";
import { hrs } from "./sheet-view";

export function Worklog({ initial }: { initial?: { project?: string | undefined; from?: string | undefined; to?: string | undefined } }) {
  const { ctx, tenantId } = useTenant();
  const tenant = ctx.tenant!;
  const today = todayIn(tenant.timezone);
  // Opened from the project hours review: that project and its approved dates, chargeable and non-chargeable alike.
  const [from, setFrom] = useState<DateOnly>(initial?.from ?? today.slice(0, 8) + "01");
  const [to, setTo] = useState<DateOnly>(initial?.to ?? today);
  const [projectId, setProjectId] = useState(initial?.project ?? "");
  const [chargeableOnly, setChargeableOnly] = useState(!initial?.project);
  const valid = isDateOnly(from) && isDateOnly(to) && from <= to;
  const projects = useQuery(projectsQuery(tenantId));
  const q = useQuery({ ...worklogQuery(tenantId, from, to, projectId), enabled: valid });
  const rows = (q.data ?? []).filter((r) => !chargeableOnly || r.chargeable);
  const totals = worklogTotals(rows);

  function download() {
    const slug = tenant.displayName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "business";
    downloadCsv(toCsv(WORKLOG_HEADERS, worklogCsvRows(rows)), `${slug}-client-worklog-${from}-to-${to}.csv`);
  }

  return (
    <div className="space-y-4">
      <p className="max-w-3xl text-sm text-muted-foreground">Approved project time only, with the client narrative. Private notes, internal time, unapproved hours and rates are never included.</p>
      <div className="flex flex-wrap items-end gap-3">
        <div className="grid gap-1"><Label htmlFor="wl-from">From</Label><Input id="wl-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-40" /></div>
        <div className="grid gap-1"><Label htmlFor="wl-to">To</Label><Input id="wl-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} className="w-40" /></div>
        <div className="grid min-w-0 gap-1">
          <Label htmlFor="wl-project">Project</Label>
          <select id="wl-project" value={projectId} onChange={(e) => setProjectId(e.target.value)} className="h-9 w-full max-w-xs rounded-md border border-input bg-background px-2 text-sm text-foreground">
            <option value="">All projects</option>
            {(projects.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.reference} {p.name}</option>)}
          </select>
        </div>
        <div className="flex h-9 items-center gap-2">
          <Checkbox id="wl-chargeable" checked={chargeableOnly} onCheckedChange={(v) => setChargeableOnly(v === true)} />
          <Label htmlFor="wl-chargeable" className="font-normal">Chargeable Only</Label>
        </div>
        <Button variant="outline" disabled={!valid || q.isLoading || !!q.error || rows.length === 0} onClick={download}><Download className="size-4" aria-hidden />Download CSV</Button>
      </div>
      {!valid ? <p role="alert" className="text-sm text-destructive">Choose a valid date range: the start must be on or before the end.</p>
        : q.isLoading ? <p className="text-sm text-muted-foreground">Loading…</p>
        : q.error ? <p role="alert" className="text-sm text-destructive">{friendlyError(q.error)}</p>
        : rows.length === 0 ? <p className="text-sm text-muted-foreground">No approved project time in this period.</p>
        : (
          <>
            <ul className="divide-y rounded-lg border bg-card text-sm" aria-label="Hours by project">
              {totals.map((t) => (
                <li key={t.project_reference} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 px-4 py-2">
                  <span className="truncate text-foreground">{t.project_reference} {t.project_name}</span>
                  <span className="tabular-nums text-foreground">{hrs(t.hours)}{chargeableOnly ? "" : ` (${hrs(t.chargeable)} chargeable)`}</span>
                </li>
              ))}
            </ul>
            <div className="hidden overflow-x-auto rounded-lg border bg-card md:block">
              <table className="w-full text-left text-sm">
                <thead className="border-b text-muted-foreground">
                  <tr>{["Date", "Project", "Person", "Chargeable", "Hours", "Narrative"].map((h) => <th key={h} scope="col" className="px-3 py-2 font-medium">{h}</th>)}</tr>
                </thead>
                <tbody className="divide-y">
                  {rows.map((r) => (
                    <tr key={r.line_id} className="align-top">
                      <td className="whitespace-nowrap px-3 py-2 tabular-nums">{formatDateGB(r.work_date)}</td>
                      <td className="px-3 py-2">{r.project_reference} {r.project_name}</td>
                      <td className="px-3 py-2">{r.person}</td>
                      <td className="px-3 py-2">{r.chargeable ? "Yes" : "No"}</td>
                      <td className="whitespace-nowrap px-3 py-2 tabular-nums">{hrs(r.hours)}</td>
                      <td className="whitespace-pre-wrap px-3 py-2">{r.client_narrative || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="divide-y rounded-lg border bg-card text-sm md:hidden" aria-label="Worklog entries">
              {rows.map((r) => (
                <li key={r.line_id} className="px-4 py-3">
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3">
                    <p className="truncate font-medium text-foreground">{r.project_reference} {r.project_name}</p>
                    <span className="tabular-nums text-foreground">{hrs(r.hours)}</span>
                  </div>
                  <p className="text-muted-foreground">{formatDateGB(r.work_date)} · {r.person} · {r.chargeable ? "Chargeable" : "Non-chargeable"}</p>
                  {r.client_narrative ? <p className="mt-1 whitespace-pre-wrap text-foreground">{r.client_narrative}</p> : null}
                </li>
              ))}
            </ul>
          </>
        )}
    </div>
  );
}
