import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { AlertTriangle, ArrowRight, CalendarCheck, CalendarClock, CircleHelp, Hourglass, Minus, RotateCcw, Table2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { trainingMatrixQuery } from "@/lib/diary-data";
import { formatDateGB, type DateOnly } from "@/lib/domain/dates";
import {
  buildMatrix, cellAt, CELL_LABEL, CELL_STATES, countStates, daysText, priorityList, scopeText, searchMatrix, withStatus,
  type Cell, type CellState, type MatrixData, type MatrixPerson,
} from "@/lib/domain/training-matrix";

const TONE: Record<CellState, string> = {
  expired: "bg-destructive/10 text-destructive", due_soon: "bg-warning-surface text-warning-foreground", current: "bg-success-surface text-success",
  undated: "border border-dashed border-border bg-muted text-muted-foreground", in_progress: "bg-chip-blue text-chip-fg", none: "text-muted-foreground",
};
const ICON: Record<CellState, typeof AlertTriangle> = { expired: AlertTriangle, due_soon: CalendarClock, current: CalendarCheck, undated: CircleHelp, in_progress: Hourglass, none: Minus };
const LINK = "inline-flex items-center gap-1 rounded font-display text-sm font-semibold text-primary underline-offset-4 outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-ring";

/** A state as a labelled pill with its own icon, never colour alone. */
function Pill({ state }: { state: CellState }) {
  const Icon = ICON[state];
  return <span className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${TONE[state]}`}><Icon className="size-3" aria-hidden /> {CELL_LABEL[state]}</span>;
}
const said = (c: Cell) => [c.detail, ...c.also].join(". ");

/** Opens the existing training screen for that person, only where the viewer may already change it. */
function UpdateLink({ tenantId, person, data, label }: { tenantId: string; person: MatrixPerson; data: MatrixData; label?: string }) {
  if (person.id === data.me) return <Link to="/t/$tenantId/people/me" params={{ tenantId }} search={{ section: "training" }} className={LINK} aria-label={`Update ${person.full_name}'s training`}>{label ?? "Update"} <ArrowRight className="size-4" aria-hidden /></Link>;
  if (!data.canEdit) return null;
  return <Link to="/t/$tenantId/people/$employeeId" params={{ tenantId, employeeId: person.id }} search={{ section: "training" }} className={LINK} aria-label={`Update ${person.full_name}'s training`}>{label ?? "Update"} <ArrowRight className="size-4" aria-hidden /></Link>;
}

/** A link to the matrix, shown only to people the database gives a scope to. */
export function TrainingMatrixLink({ tenantId, className }: { tenantId: string; className?: string }) {
  const q = useQuery(trainingMatrixQuery(tenantId));
  if (!q.data || q.data.scope === "none") return null;
  return <Link to="/t/$tenantId/people/training" params={{ tenantId }} className={className ?? LINK}><Table2 className="size-4" aria-hidden /> Training &amp; competence matrix</Link>;
}

export interface MatrixSearch { person?: string | undefined; qualification?: string | undefined; status?: CellState | undefined }

export function TrainingMatrix({ tenantId, today, search, onSearch }: { tenantId: string; today: DateOnly; search: MatrixSearch; onSearch: (next: MatrixSearch) => void }) {
  const q = useQuery(trainingMatrixQuery(tenantId));
  const [allPriorities, setAllPriorities] = useState(false);

  if (q.error) {
    return (
      <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-5 text-sm text-destructive">
        <span>The training matrix didn't load. Nothing has been changed.</span>
        <Button type="button" variant="outline" size="sm" onClick={() => void q.refetch()}><RotateCcw className="size-4" aria-hidden /> Try Again</Button>
      </div>
    );
  }
  if (!q.data) return <p role="status" className="text-sm text-muted-foreground">Loading the training matrix…</p>;
  const data = q.data;
  if (data.scope === "none") {
    return (
      <div className="max-w-xl rounded-lg border border-border bg-card p-5 text-sm text-muted-foreground">
        <p className="font-display text-lg font-bold text-foreground">Nobody to show here</p>
        <p className="mt-1">The matrix covers every active person for Owner/Admins, and current direct reports for line managers. Nobody reports to you at the moment, so nothing was requested about anyone else.</p>
        <p className="mt-3"><Link to="/t/$tenantId/people/me" params={{ tenantId }} search={{ section: "training" }} className={LINK}>Open your own training in My Space <ArrowRight className="size-4" aria-hidden /></Link></p>
      </div>
    );
  }

  const whole = buildMatrix(data, today);
  const found = searchMatrix(whole, search);
  const counts = countStates(found);
  const shown = withStatus(found, search.status);
  const priorities = priorityList(found);
  const listed = allPriorities ? priorities : priorities.slice(0, 8);
  const people = new Map(data.people.map((p) => [p.id, p]));
  const searching = !!(search.person?.trim() || search.qualification?.trim() || search.status);
  const dim = (s: CellState) => (search.status && s !== search.status ? "opacity-30" : "");

  return (
    <div className="space-y-5">
      <p className="text-sm text-muted-foreground">
        {scopeText(data.scope)} Courses and certificates from each person's own training records, as at {formatDateGB(today)}.
        {data.canEdit ? "" : " Read-only for you: records are updated by the person in My Space or by an Owner/Admin."}
      </p>

      <section aria-label="Search and filter" className="rounded-lg border border-border bg-card p-4 shadow-card">
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
          <div><Label htmlFor="tm-person">Person</Label><Input id="tm-person" type="search" placeholder="Search by name" value={search.person ?? ""} onChange={(e) => onSearch({ ...search, person: e.target.value || undefined })} /></div>
          <div><Label htmlFor="tm-qual">Qualification</Label><Input id="tm-qual" type="search" placeholder="Search by title" value={search.qualification ?? ""} onChange={(e) => onSearch({ ...search, qualification: e.target.value || undefined })} /></div>
          <div className="flex gap-2">
            {searching ? <Button type="button" variant="outline" onClick={() => onSearch({})}>Clear</Button> : null}
            <Button type="button" variant="outline" onClick={() => void q.refetch()} disabled={q.isFetching}><RotateCcw className="size-4" aria-hidden /> {q.isFetching ? "Refreshing…" : "Refresh"}</Button>
          </div>
        </div>
        <div role="group" aria-label="Filter by status" className="mt-3 flex flex-wrap gap-2">
          <button type="button" aria-pressed={!search.status} onClick={() => onSearch({ ...search, status: undefined })}
            className={`rounded-full border px-3 py-1 text-xs font-semibold outline-hidden focus-visible:ring-2 focus-visible:ring-ring ${!search.status ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground hover:bg-muted"}`}>All Statuses</button>
          {CELL_STATES.map((s) => (
            <button key={s} type="button" aria-pressed={search.status === s} onClick={() => onSearch({ ...search, status: search.status === s ? undefined : s })}
              className={`rounded-full border px-3 py-1 text-xs font-semibold outline-hidden focus-visible:ring-2 focus-visible:ring-ring ${search.status === s ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground hover:bg-muted"}`}>
              {CELL_LABEL[s]} <span className="tabular-nums">{counts[s]}</span>
            </button>
          ))}
        </div>
        <p className="mt-2 text-xs text-muted-foreground">Counts are person-and-qualification pairs among {found.rows.length} {found.rows.length === 1 ? "person" : "people"} and {found.columns.length} {found.columns.length === 1 ? "qualification" : "qualifications"}.</p>
      </section>

      <section aria-labelledby="tm-priority" className="rounded-lg border border-border bg-card p-5 shadow-card">
        <h2 id="tm-priority" className="font-display text-lg font-bold text-foreground">Expiry Priorities</h2>
        {priorities.length === 0 ? <p className="mt-1 text-sm text-muted-foreground">Nothing recorded as expired or due within 30 days{searching ? " in this search" : ""}.</p> : (
          <>
            <p className="mt-1 text-sm text-muted-foreground">{counts.expired} expired · {counts.due_soon} due within 30 days. Longest overdue first.</p>
            <ol className="mt-2 divide-y divide-border">
              {listed.map((p) => { const person = people.get(p.personId); return (
                <li key={`${p.personId}|${p.key}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 py-2 text-sm">
                  <span className="min-w-0 truncate font-medium text-foreground">{p.name} · {p.title}</span>
                  <Pill state={p.state} />
                  <span className="min-w-0 text-xs text-muted-foreground"><span className="font-semibold text-foreground">{daysText(p.days)}</span> · {p.state === "expired" ? "expired" : "expires"} {formatDateGB(p.date)}{p.also.length ? ` · ${p.also.join(" · ")}` : ""}</span>
                  <span className="justify-self-end">{person ? <UpdateLink tenantId={tenantId} person={person} data={data} /> : null}</span>
                </li>
              ); })}
            </ol>
            {priorities.length > 8 ? <Button type="button" variant="ghost" size="sm" className="mt-2" onClick={() => setAllPriorities((v) => !v)}>{allPriorities ? "Show Fewer" : `Show All ${priorities.length}`}</Button> : null}
          </>
        )}
      </section>

      <section aria-labelledby="tm-grid" className="space-y-3">
        <h2 id="tm-grid" className="font-display text-lg font-bold text-foreground">People And Qualifications</h2>
        {whole.rows.length === 0 ? <p className="rounded-md border border-dashed border-border p-6 text-sm text-muted-foreground">No active people to show.</p>
          : whole.columns.length === 0 ? <p className="rounded-md border border-dashed border-border p-6 text-sm text-muted-foreground">No courses or certificates have been recorded yet for {whole.rows.length === 1 ? "this person" : `these ${whole.rows.length} people`}. They appear here once added on a person's training screen.</p>
          : shown.rows.length === 0 || shown.columns.length === 0 ? <p className="rounded-md border border-dashed border-border p-6 text-sm text-muted-foreground">Nothing matches this search or status. <button type="button" className={LINK} onClick={() => onSearch({})}>Clear The Search</button></p>
          : (
            <>
              {/* Desktop: person by qualification, names and headings stay in view while scrolling. */}
              <div className="hidden max-h-[70vh] overflow-auto rounded-lg border border-border bg-card shadow-card md:block">
                <table className="w-max min-w-full border-separate border-spacing-0 text-sm" aria-label="Training and competence matrix">
                  <thead>
                    <tr>
                      <th scope="col" className="sticky left-0 top-0 z-20 min-w-48 border-b border-r border-border bg-card px-3 py-2 text-left font-display font-semibold text-foreground">Person</th>
                      {shown.columns.map((c) => <th key={c.key} scope="col" className="sticky top-0 z-10 w-40 min-w-40 max-w-40 border-b border-border bg-card px-3 py-2 text-left align-bottom font-display font-semibold text-foreground"><span className="line-clamp-2 break-words" title={c.title}>{c.title}</span></th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {shown.rows.map((r) => (
                      <tr key={r.person.id}>
                        <th scope="row" className="sticky left-0 z-10 border-b border-r border-border bg-card px-3 py-2 text-left align-top font-normal">
                          <span className="block font-medium text-foreground">{r.person.full_name}</span>
                          {r.person.job_title ? <span className="block text-xs text-muted-foreground">{r.person.job_title}</span> : null}
                          <UpdateLink tenantId={tenantId} person={r.person} data={data} />
                        </th>
                        {shown.columns.map((c) => { const x = cellAt(r, c.key); return (
                          <td key={c.key} className={`border-b border-border px-3 py-2 align-top ${dim(x.state)}`} title={said(x)}>
                            <Pill state={x.state} />
                            {x.date ? <span className="mt-1 block text-xs tabular-nums text-muted-foreground">{formatDateGB(x.date)}{x.days !== null && x.state !== "current" ? ` · ${daysText(x.days)}` : ""}</span>  : x.state === "in_progress" ? <span className="mt-1 block text-xs text-muted-foreground">{x.detail}</span> : x.state === "undated" ? <span className="mt-1 block text-xs text-muted-foreground">Can't be checked</span> : null}
                            {x.also.length ? <span className="mt-0.5 block text-xs text-muted-foreground">{x.also.join(" · ")}</span> : null}
                          </td>
                        ); })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Phone: one card per person. */}
              <ul className="space-y-3 md:hidden" aria-label="Training and competence by person">
                {shown.rows.map((r) => {
                  const cells = shown.columns.map((c) => ({ c, x: cellAt(r, c.key) })).filter(({ x }) => (search.status ? x.state === search.status : true));
                  const recorded = cells.filter(({ x }) => x.state !== "none");
                  const missing = cells.filter(({ x }) => x.state === "none");
                  return (
                    <li key={r.person.id} className="rounded-lg border border-border bg-card p-4 shadow-card">
                      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                        <div className="min-w-0"><p className="truncate font-display text-base font-bold text-foreground">{r.person.full_name}</p>{r.person.job_title ? <p className="truncate text-xs text-muted-foreground">{r.person.job_title}</p> : null}</div>
                        <UpdateLink tenantId={tenantId} person={r.person} data={data} />
                      </div>
                      {recorded.length ? (
                        <ul className="mt-2 divide-y divide-border">
                          {recorded.map(({ c, x }) => (
                            <li key={c.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 py-2 text-sm">
                              <span className="min-w-0 break-words font-medium text-foreground">{c.title}</span>
                              <Pill state={x.state} />
                              <span className="col-span-2 text-xs text-muted-foreground">{said(x)}</span>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                      {missing.length ? <p className="mt-2 text-xs text-muted-foreground"><span className="font-semibold">No record:</span> {missing.map(({ c }) => c.title).join(", ")}</p> : null}
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        <p className="text-xs text-muted-foreground">
          Worked out from recorded statuses and dates only. "In date" means the recorded expiry date is more than 30 days away; it is not a check of competence. "No expiry date" can't be checked, and "No record" only means nothing has been recorded — it doesn't mean the qualification is required. Titles are matched as typed, ignoring capitals and spacing. Private notes, providers, development goals and cancelled records are never shown here.
        </p>
      </section>
    </div>
  );
}
