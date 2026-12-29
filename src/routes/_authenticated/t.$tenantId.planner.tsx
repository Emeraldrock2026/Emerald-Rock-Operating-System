import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { RequireModule } from "@/components/app/require-module";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useTenant } from "@/lib/use-tenant";
import { can } from "@/lib/domain/permissions";
import { isDateOnly, startOfWeek, todayIn, type DateOnly } from "@/lib/domain/dates";
import { dayBlock, dayPart, NO_AVAILABILITY } from "@/lib/domain/calendar";
import { useAvailability } from "@/lib/calendar-data";
import { capacityOn } from "@/lib/domain/capacity";
import { canReceiveAllocations } from "@/lib/domain/planner";
import { dayKey, formatPlanHours, indexEntries, INTERNAL_ACTIVITIES, isLookahead, lookaheadEnd, lookaheadWeeks, pickKey, planDay, planTotals, rangeLabel, type Lookahead, type Pick, type PlanEntry } from "@/lib/domain/planner-view";
import { friendlyError } from "@/lib/db-errors";
import { employeesQuery, patternsQuery } from "@/lib/people";
import { projectsQuery } from "@/lib/projects-data";
import { planEntriesQuery } from "@/lib/planner-data";
import { cn } from "@/lib/utils";
import { RebalanceDialog } from "@/components/planner/rebalance-dialog";
import { ColourKey, makeLook, PlannerGrid, type KeyItem, type PlanRow } from "@/components/planner/planner-board";
import { DayDialog } from "@/components/planner/day-dialog";
import { canSeeFinance } from "@/lib/domain/navigation";
import { GAPS_TOGGLE, RangeControls } from "@/components/planner/range-controls";

type PlannerSearch = { from?: DateOnly; weeks?: Lookahead; gaps?: boolean };

export const Route = createFileRoute("/_authenticated/t/$tenantId/planner")({
  validateSearch: (search: Record<string, unknown>): PlannerSearch => {
    const from = search["from"];
    const weeks = Number(search["weeks"]);
    const gaps = search["gaps"];
    return {
      ...(typeof from === "string" && isDateOnly(from) ? { from: startOfWeek(from) } : {}),
      ...(isLookahead(weeks) && weeks !== 1 ? { weeks } : {}),
      ...(gaps === true || gaps === "true" ? { gaps: true } : {}),
    };
  },
  head: () => ({
    meta: [
      { title: "Resource planner — Emerald Rock OS" },
      { name: "description", content: "Planned project and internal time against each person's available hours, up to eight weeks ahead." },
      { property: "og:title", content: "Resource planner — Emerald Rock OS" },
      { property: "og:description", content: "Planned project and internal time against each person's available hours, up to eight weeks ahead." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: () => (
    <RequireModule module="resource_planning">
      <Planner />
    </RequireModule>
  ),
});

const NONE: PlanEntry[] = [];

function Planner() {
  const { ctx, tenantId } = useTenant();
  const qc = useQueryClient();
  const navigate = Route.useNavigate();
  const sp = Route.useSearch();
  const manage = ctx.access ? can(ctx.access, "allocations.manage") : false;
  const today = todayIn(ctx.tenant?.timezone ?? "Europe/London");
  const thisMonday = startOfWeek(today);
  const monday = sp.from ?? thisMonday;
  const span: Lookahead = sp.weeks ?? 1;
  const gapsOnly = sp.gaps === true;
  // The address holds the chosen Monday, lookahead and gaps switch, so a reload or a shared link shows the same plan.
  const go = (next: { from?: DateOnly; weeks?: Lookahead; gaps?: boolean }) => {
    const from = next.from ?? monday, weeks = next.weeks ?? span, gaps = next.gaps ?? gapsOnly;
    void navigate({ to: ".", replace: true, search: { ...(from !== thisMonday ? { from } : {}), ...(weeks !== 1 ? { weeks } : {}), ...(gaps ? { gaps: true } : {}) } });
  };
  const weeks = useMemo(() => lookaheadWeeks(monday, span), [monday, span]);
  const days = useMemo(() => weeks.flat(), [weeks]);
  const last = lookaheadEnd(monday, span);

  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const [armed, setArmed] = useState<Pick | null>(null);
  const [cell, setCell] = useState<{ employeeId: string; date: DateOnly; preset?: Pick } | null>(null);
  useEffect(() => {
    // While a day is open, Escape closes that day; the selection is cleared by the next press.
    if (!armed || cell) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented) setArmed(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [armed, cell]);

  const people = useQuery(employeesQuery(tenantId));
  const patterns = useQuery(patternsQuery(tenantId));
  const projects = useQuery(projectsQuery(tenantId));
  const plan = useQuery(planEntriesQuery(tenantId, monday, last));
  const avq = useAvailability(tenantId, monday, last);
  const av = avq.av ?? NO_AVAILABILITY;

  const projectById = useMemo(() => new Map((projects.data ?? []).map((p) => [p.id, p])), [projects.data]);
  const lookOf = useMemo(() => makeLook(projectById), [projectById]);
  const all = plan.data ?? NONE;
  const byDay = useMemo(() => indexEntries(all), [all]);
  const entriesOf = (employeeId: string, date: DateOnly) => byDay.get(dayKey(employeeId, date)) ?? NONE;
  // Gaps and clashes always use every booking of the day, whatever filter is showing: a filter must never invent free hours.
  const dayOf = (employeeId: string, date: DateOnly) =>
    planDay(capacityOn(patterns.data?.get(employeeId) ?? [], date), dayBlock(av, employeeId, date), entriesOf(employeeId, date).map((e) => e.hours), dayPart(av, employeeId, date));

  const loading = people.isLoading || patterns.isLoading || projects.isLoading || plan.isLoading || (!avq.av && !avq.error);
  const err = people.error || patterns.error || projects.error || plan.error || avq.error;
  const ready = !loading && !err;

  const rows: PlanRow[] = !ready ? [] : (people.data ?? []).filter((e) =>
    (e.active || all.some((a) => a.employee_id === e.id)) &&
    e.full_name.toLowerCase().includes(search.trim().toLowerCase()) &&
    (!filter || all.some((a) => a.employee_id === e.id && pickKey(a) === filter)) &&
    (!gapsOnly || days.some((d) => dayOf(e.id, d).free > 0)),
  ).map((e) => ({ id: e.id, name: e.full_name, sub: e.active ? e.job_title : "Inactive", noPattern: !(patterns.data?.get(e.id) ?? []).some((p) => p.effectiveFrom <= last) }));
  const totals = planTotals(rows.flatMap((r) => days.map((d) => dayOf(r.id, d))));
  const withGaps = rows.filter((r) => days.some((d) => dayOf(r.id, d).free > 0)).length;

  const keyItems: KeyItem[] = useMemo(() => {
    const used = new Set(all.filter((a) => a.kind === "project").map((a) => a.ref));
    return [
      ...(projects.data ?? []).filter((p) => (manage && canReceiveAllocations(p.status)) || used.has(p.id))
        .sort((a, b) => a.reference.localeCompare(b.reference))
        .map((p): KeyItem => ({ pick: { kind: "project", ref: p.id }, look: lookOf("project", p.id), bookable: canReceiveAllocations(p.status) })),
      ...INTERNAL_ACTIVITIES.map((a): KeyItem => ({ pick: { kind: "internal", ref: a.code }, look: lookOf("internal", a.code), bookable: true })),
    ];
  }, [all, projects.data, manage, lookOf]);

  // Finance figures (project financials, labour control, budget alerts) rest on bookings, so they are re-read with them.
  const invalidate = () => { void qc.invalidateQueries({ queryKey: ["tenant", tenantId, "finance"] }); return qc.invalidateQueries({ queryKey: ["tenant", tenantId, "allocations"] }); };
  const open = cell ? people.data?.find((e) => e.id === cell.employeeId) : undefined;

  return (
    <div>
      <PageHeader title={manage ? "Resource Planner" : "My Work"} description="Planned project and internal time per day against each person's available hours. Closure days, approved leave and recorded sickness have no hours and can't be given new work. Planned time is not worked, approved or billable time." />
      <div className="mb-3 flex flex-wrap items-end gap-x-3 gap-y-2">
        <RangeControls id="pfrom" monday={monday} thisMonday={thisMonday} span={span} onChange={go} />
        <button type="button" aria-pressed={gapsOnly} onClick={() => go({ gaps: !gapsOnly })} className={GAPS_TOGGLE(gapsOnly)}>Gaps Only</button>
        {manage ? (
          <>
            <div className="grid gap-1"><Label htmlFor="ps" className="text-xs">Person</Label><Input id="ps" className="h-9 w-40" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name" /></div>
            <div className="grid gap-1"><Label htmlFor="pf" className="text-xs">Show People Booked On</Label>
              <select id="pf" className="h-9 max-w-56 rounded-md border bg-background px-2 text-sm" value={filter} onChange={(e) => setFilter(e.target.value)}>
                <option value="">All work</option>
                <optgroup label="Projects">{(projects.data ?? []).map((p) => <option key={p.id} value={pickKey({ kind: "project", ref: p.id })}>{p.reference} · {p.name}</option>)}</optgroup>
                <optgroup label="Internal">{INTERNAL_ACTIVITIES.map((a) => <option key={a.code} value={pickKey({ kind: "internal", ref: a.code })}>{a.label}</option>)}</optgroup>
              </select>
            </div>
            {span === 1 ? <RebalanceDialog tenantId={tenantId} monday={monday} allocations={all.filter((a) => a.kind === "project")} people={people.data ?? []} projectById={projectById} onChanged={invalidate} /> : null}
          </>
        ) : null}
      </div>
      <p className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm" role="status" aria-label="Planner summary">
        <span className="font-medium">{rangeLabel(monday, span)}</span>
        <span className="text-muted-foreground">{span === 1 ? "1 week" : `${span} weeks`}, Monday to Sunday</span>
        {ready && rows.length ? (
          <>
            <span className={cn("font-semibold", totals.free > 0 ? "text-destructive" : "text-muted-foreground")}>{totals.free > 0 ? `${formatPlanHours(totals.free)} unallocated across ${withGaps} ${withGaps === 1 ? "person" : "people"}` : "No unallocated hours"}</span>
            {totals.clashDays ? <span className="inline-flex items-center gap-1 font-medium text-destructive"><AlertTriangle className="size-3.5" aria-hidden /> {totals.clashDays} clash {totals.clashDays === 1 ? "day" : "days"} on leave or closure days</span> : null}
            {totals.over > 0 ? <span className="inline-flex items-center gap-1 font-medium text-destructive"><AlertTriangle className="size-3.5" aria-hidden /> {formatPlanHours(totals.over)} over-booked</span> : null}
            {filter ? <span className="text-muted-foreground">Free hours count all of each person's work, not only the work filtered.</span> : null}
          </>
        ) : null}
      </p>

      {ready ? <ColourKey items={keyItems} manage={manage} armed={armed} onArm={setArmed} /> : null}

      {err ? <p className="text-sm text-destructive">{friendlyError(err)}</p> : loading ? <p className="text-sm text-muted-foreground">Loading…</p> : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{!manage && (people.data ?? []).length === 0 ? "Your login isn't linked to a person in this business yet." : gapsOnly ? "Nobody shown has unallocated hours in these dates." : "No people match."}</p>
      ) : (
        <PlannerGrid weeks={weeks} rows={rows} today={today} manage={manage} filter={filter} armed={manage ? armed : null} dayOf={dayOf} entriesOf={entriesOf} lookOf={lookOf}
          onOpen={(employeeId, date, pick) => setCell({ employeeId, date, ...(manage && pick ? { preset: pick } : {}) })}
          onOpenWeek={(m) => go({ from: m, weeks: 1 })} />
      )}

      {cell && open ? (
        <DayDialog key={`${cell.employeeId}${cell.date}${cell.preset ? pickKey(cell.preset) : ""}`} tenantId={tenantId} manage={manage} finance={manage && canSeeFinance(ctx.access)}
          employee={open} date={cell.date} day={dayOf(cell.employeeId, cell.date)} entries={entriesOf(cell.employeeId, cell.date)}
          projects={projects.data ?? []} lookOf={lookOf} {...(cell.preset ? { preset: cell.preset } : {})}
          onClose={() => setCell(null)} onChanged={invalidate} />
      ) : null}
    </div>
  );
}
