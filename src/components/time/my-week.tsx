import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { ChevronLeft, ChevronRight, Lock, Plus, Split, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useTenant } from "@/lib/use-tenant";
import { can } from "@/lib/domain/permissions";
import { addDays, formatDateGB, formatTimestamp, startOfWeek, todayIn, type DateOnly } from "@/lib/domain/dates";
import {
  canRemoveLine, INTERNAL_CATEGORIES, isEditable, KIND_LABEL, lineProblems, parseTimesheetHours, splitLine, submitProblems, weekTotals,
  type LineKind, type TimesheetLine,
  draftMessage,
} from "@/lib/domain/timesheets";
import { friendlyError } from "@/lib/db-errors";
import { leaveStillToDeduct, weekAvailable, type WeekAvailable } from "@/lib/domain/hours-review";
import { useAvailability } from "@/lib/calendar-data";
import { patternsQuery } from "@/lib/people";
import { projectsQuery } from "@/lib/projects-data";
import { myEmployeeQuery, weekSheetQuery, type SheetDetail } from "@/lib/time-data";
import { dayHeading, hrs, ReadOnlyLines, SheetHistory, SheetStatus, TotalsBar, WeekMatrix } from "./sheet-view";

const SELECT = "h-9 w-full rounded-md border border-input bg-background px-2 text-sm text-foreground disabled:opacity-70";
type EditLine = TimesheetLine & { key: string; hoursText: string };
let seq = 0;
const newKey = () => `n${++seq}`;

export function MyWeek({ week, onWeek }: { week: DateOnly; onWeek: (w: DateOnly) => void }) {
  const { ctx, tenantId, user } = useTenant();
  const tz = ctx.tenant?.timezone ?? "Europe/London";
  const thisWeek = startOfWeek(todayIn(tz));
  const me = useQuery(myEmployeeQuery(tenantId, user.id));
  const admin = ctx.access ? can(ctx.access, "tenant.users.manage") : false;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex h-11 items-center rounded-lg border border-input bg-card shadow-xs">
          <Button variant="ghost" size="icon" className="h-full w-10 text-primary" aria-label="Previous week" onClick={() => onWeek(addDays(week, -7))}><ChevronLeft className="size-5" /></Button>
          <p className="px-2 text-[15px] font-medium tabular-nums text-foreground">Week of {formatDateGB(week)} to {formatDateGB(addDays(week, 6))}</p>
          <Button variant="ghost" size="icon" className="h-full w-10 text-primary" aria-label="Next week" onClick={() => onWeek(addDays(week, 7))}><ChevronRight className="size-5" /></Button>
        </div>
        <Button variant="outline" size="sm" disabled={week === thisWeek} onClick={() => onWeek(thisWeek)}>This week</Button>
      </div>
      {me.isLoading ? <p className="text-sm text-muted-foreground">Loading…</p>
        : me.error ? <p role="alert" className="text-sm text-destructive">{friendlyError(me.error)}</p>
        : !me.data ? (
          <section className="max-w-xl rounded-lg border bg-card p-5" aria-label="Login not linked">
            <h2 className="text-sm font-semibold text-foreground">Your login isn't linked to a person record</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Time is recorded against a person in People. Your login ({user.email}) hasn't been linked to one in this business, so no timesheet can be started. Nothing is assumed from your email address.
            </p>
            {admin ? (
              <>
                <p className="mt-2 text-sm text-muted-foreground">Open your person record in People (or add one), then choose your login under “Login”.</p>
                <Button asChild className="mt-4"><Link to="/t/$tenantId/people" params={{ tenantId }}>Open People to link your login</Link></Button>
              </>
            ) : <p className="mt-2 text-sm text-muted-foreground">Ask an Owner/Admin to link your login to your person record in People.</p>}
          </section>
        ) : !me.data.active ? (
          <p className="max-w-xl rounded-lg border bg-card p-5 text-sm text-muted-foreground">Your person record is inactive, so new time can't be recorded. Ask an Owner/Admin if this is wrong.</p>
        ) : <WeekSheet employeeId={me.data.id} week={week} />}
    </div>
  );
}

function WeekSheet({ employeeId, week }: { employeeId: string; week: DateOnly }) {
  const { ctx, tenantId } = useTenant();
  const qc = useQueryClient();
  const tz = ctx.tenant?.timezone ?? "Europe/London";
  const planOn = ctx.enabledModules.includes("resource_planning");
  const q = useQuery(weekSheetQuery(tenantId, employeeId, week));
  const projects = useQuery(projectsQuery(tenantId));
  const patterns = useQuery(patternsQuery(tenantId));
  // The person's own effective-dated working hours (part-time included) less closure days and their booked leave,
  // by the same calendar rules as the planner. Shown only once both are known; recorded hours are never altered.
  const { av } = useAvailability(tenantId, week, addDays(week, 6));
  const capacity = patterns.data && av ? weekAvailable(patterns.data.get(employeeId) ?? [], av, employeeId, week) : undefined;
  const refresh = () => qc.invalidateQueries({ queryKey: ["tenant", tenantId, "time"] });
  const open = useMutation({
    mutationFn: async (generate: boolean) => {
      const { data: id, error } = await supabase.rpc("open_timesheet", { _tenant: tenantId, _week_start: week, _generate: generate });
      if (error) throw error;
      if (!generate) return "Blank timesheet started.";
      // The database records how many planned lines came in and how many were left out; the message reports exactly that.
      const ev = await supabase.from("timesheet_events").select("detail").eq("timesheet_id", id).eq("action", "generated").limit(1).maybeSingle();
      return draftMessage(ev.error ? null : (ev.data?.detail as { planned_lines?: unknown; skipped_unavailable?: unknown } | null | undefined));
    },
    onSuccess: (message) => toast.success(message),
    onError: (e) => toast.error(friendlyError(e)),
    onSettled: refresh,
  });
  const recall = useMutation({
    mutationFn: async (d: SheetDetail) => {
      const { error } = await supabase.rpc("recall_timesheet", { _timesheet: d.sheet.id, _version: d.sheet.version });
      if (error) throw error;
    },
    onSuccess: () => toast.success("Timesheet recalled to draft."),
    onError: (e) => toast.error(friendlyError(e)),
    onSettled: refresh,
  });
  const projectLabel = useMemo(() => {
    const map = new Map((projects.data ?? []).map((p) => [p.id, `${p.reference} ${p.name}`]));
    return (id: string | null) => (id ? map.get(id) ?? "Project you can no longer see" : "No project");
  }, [projects.data]);

  if (q.isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (q.error) return <p role="alert" className="text-sm text-destructive">{friendlyError(q.error)}</p>;
  const d = q.data;
  if (!d) {
    return (
      <section className="max-w-xl rounded-lg border bg-card p-5" aria-label="Start timesheet">
        <h2 className="text-sm font-semibold text-foreground">No timesheet for this week yet</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          {planOn
            ? "Create a draft from the work planned for you this week, then correct the hours to what you actually worked. Planned work is brought in once; changing the plan later won't overwrite your timesheet. Planned work on your booked leave or a business closure day is left out."
            : "Start a timesheet and add the hours you worked."}
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          {planOn ? <Button disabled={open.isPending} onClick={() => open.mutate(true)}>Create draft from planned work</Button> : null}
          <Button variant={planOn ? "outline" : "default"} disabled={open.isPending} onClick={() => open.mutate(false)}>Start blank timesheet</Button>
        </div>
      </section>
    );
  }
  const s = d.sheet;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <SheetStatus status={s.status} />
        {s.self_approved ? <span className="text-xs text-muted-foreground">Self-approved by the owner</span> : null}
      </div>
      {s.status === "returned" && s.return_reason ? (
        <div role="status" className="rounded-lg border border-warning bg-warning-surface p-4 text-sm text-warning-foreground">
          <p className="font-medium">Returned for changes</p>
          <p className="mt-1 whitespace-pre-wrap">{s.return_reason}</p>
        </div>
      ) : null}
      {isEditable(s.status) ? (
        <Editor key={`${s.id}:${s.version}`} detail={d} week={week} projectLabel={projectLabel} capacity={capacity}
          onBringInPlan={planOn && !s.generated_at ? () => open.mutate(true) : null} busy={open.isPending} />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-card p-4 text-sm">
            <Lock className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <p className="min-w-0 flex-1 text-muted-foreground">
              {s.status === "approved"
                ? `Approved${s.decided_at ? ` on ${formatTimestamp(s.decided_at, tz)}` : ""}. Approved time is locked and can't be changed.`
                : `Submitted${s.submitted_at ? ` on ${formatTimestamp(s.submitted_at, tz)}` : ""} and awaiting approval. Recall it to make changes.`}
            </p>
            {s.status === "submitted" ? <Button variant="outline" size="sm" disabled={recall.isPending} onClick={() => recall.mutate(d)}>Recall to draft</Button> : null}
          </div>
          <ReadOnlyLines lines={d.lines} weekStart={week} projectLabel={projectLabel} showPrivate capacity={capacity?.total} leaveOff={capacity ? leaveStillToDeduct(d.lines, week, capacity.blocked) : undefined} />
        </>
      )}
      <SheetHistory events={d.events} timeZone={tz} />
    </div>
  );
}

const toEdit = (l: TimesheetLine): EditLine => ({ ...l, key: l.id ?? newKey(), hoursText: String(l.actual_hours) });
const comparable = (lines: readonly EditLine[]) =>
  JSON.stringify(lines.map((l) => [l.id, l.work_date, l.kind, l.project_id, l.internal_category, l.hoursText.trim(), l.private_note, l.client_narrative]));

function Editor({ detail, week, projectLabel, onBringInPlan, busy, capacity }: {
  detail: SheetDetail; week: DateOnly; projectLabel: (id: string | null) => string; onBringInPlan: (() => void) | null; busy: boolean;
  capacity: WeekAvailable | undefined;
}) {
  const { tenantId } = useTenant();
  const qc = useQueryClient();
  const projects = useQuery(projectsQuery(tenantId));
  const [lines, setLines] = useState<EditLine[]>(() => detail.lines.map(toEdit));
  const original = useMemo(() => comparable(detail.lines.map(toEdit)), [detail.lines]);
  const dirty = comparable(lines) !== original;
  const bookable = (projects.data ?? []).filter((p) => p.status === "active" || p.status === "on_hold" || p.status === "completed");

  const parsed = lines.map((l) => {
    const r = parseTimesheetHours(l.hoursText);
    return { ...l, actual_hours: r.ok ? r.hours : Number.NaN };
  });
  const counted = parsed.map((l) => ({ ...l, actual_hours: Number.isFinite(l.actual_hours) ? l.actual_hours : 0 }));
  const totals = weekTotals(counted, week);

  /** Checks the lines and returns what the database stores; throws a plain-English message otherwise. */
  function payload(forSubmit: boolean) {
    for (const l of lines) {
      const r = parseTimesheetHours(l.hoursText);
      if (!r.ok) throw new Error(r.error);
    }
    const problems = [...lineProblems(parsed, week), ...(forSubmit ? submitProblems(parsed) : [])];
    if (problems[0]) throw new Error(problems[0]);
    return parsed.map((l) => ({
      ...(l.id ? { id: l.id } : {}), work_date: l.work_date, kind: l.kind, project_id: l.project_id, internal_category: l.internal_category,
      actual_hours: l.actual_hours, private_note: l.private_note.trim(), client_narrative: l.client_narrative.trim(),
    }));
  }

  const save = useMutation({
    mutationFn: async (submit: boolean) => {
      let version = detail.sheet.version;
      const body = payload(submit);
      if (dirty || !submit) {
        const r = await supabase.rpc("save_timesheet", { _timesheet: detail.sheet.id, _version: version, _lines: body });
        if (r.error) throw r.error;
        version = r.data;
      }
      if (submit) {
        const r = await supabase.rpc("submit_timesheet", { _timesheet: detail.sheet.id, _version: version });
        if (r.error) throw r.error;
      }
      return submit;
    },
    onSuccess: (submit) => toast.success(submit ? "Timesheet submitted for approval." : "Draft saved."),
    onError: (e) => toast.error(friendlyError(e)),
    onSettled: () => qc.invalidateQueries({ queryKey: ["tenant", tenantId, "time"] }),
  });

  const patch = (key: string, change: Partial<EditLine>) => setLines((cur) => cur.map((l) => (l.key === key ? { ...l, ...change } : l)));
  const setKind = (l: EditLine, kind: LineKind) =>
    patch(l.key, kind === "internal" ? { kind, project_id: null, internal_category: l.internal_category ?? "admin" } : { kind, internal_category: null });
  const addLine = (date: DateOnly) => setLines((cur) => [...cur, {
    id: null, key: newKey(), work_date: date, kind: bookable.length ? "project_chargeable" : "internal", project_id: null,
    internal_category: bookable.length ? null : "admin", planned_hours: null, actual_hours: 0, hoursText: "", from_plan: false, private_note: "", client_narrative: "",
  }]);
  const split = (l: EditLine) => setLines((cur) => {
    const i = cur.findIndex((x) => x.key === l.key);
    const copy: EditLine = { ...splitLine(l), key: newKey(), hoursText: "" };
    return [...cur.slice(0, i + 1), copy, ...cur.slice(i + 1)];
  });

  return (
    <div className="space-y-4">
      {onBringInPlan ? (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-card p-4 text-sm">
          <p className="min-w-0 flex-1 text-muted-foreground">Planned work hasn't been brought into this week. It can be added once and won't change the lines you've entered.</p>
          <Button variant="outline" size="sm" disabled={busy || dirty} title={dirty ? "Save your changes first" : undefined} onClick={onBringInPlan}>Bring in planned work</Button>
        </div>
      ) : null}
      <fieldset disabled={save.isPending} className="space-y-3">
        <legend className="sr-only">Time for the week</legend>
        {totals.days.map((day, i) => {
          const dayLines = lines.filter((l) => l.work_date === day.date);
          return (
            <section key={day.date} className="rounded-lg border bg-card" aria-label={dayHeading(day.date, i)}>
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm">
                <h3 className="font-medium text-foreground">{dayHeading(day.date, i)}</h3>
                <div className="flex items-center gap-3">
                  <span className="tabular-nums text-muted-foreground">{capacity ? (capacity.blocked[i] ? `${capacity.blocked[i]} · ` : `Working hours ${hrs(capacity.days[i] ?? 0)} · `) : ""}Planned {hrs(day.planned)} · Actual {hrs(day.actual)}</span>
                  <Button type="button" variant="ghost" size="sm" onClick={() => addLine(day.date)}><Plus className="size-4" aria-hidden />Add line</Button>
                </div>
              </div>
              {dayLines.length ? (
                <ul className="divide-y border-t">
                  {dayLines.map((l) => {
                    const unlisted = l.project_id !== null && !bookable.some((p) => p.id === l.project_id);
                    return (
                      <li key={l.key} className="p-4">
                        <div className="grid gap-3 sm:grid-cols-[12rem_minmax(0,1fr)_5rem_6rem_auto] sm:items-end">
                          <div className="grid gap-1">
                            <Label htmlFor={`kind-${l.key}`}>Type</Label>
                            <select id={`kind-${l.key}`} className={SELECT} value={l.kind} onChange={(e) => setKind(l, e.target.value as LineKind)}>
                              <option value="project_chargeable">{KIND_LABEL.project_chargeable}</option>
                              <option value="project_non_chargeable">{KIND_LABEL.project_non_chargeable}</option>
                              {l.from_plan ? null : <option value="internal">{KIND_LABEL.internal}</option>}
                            </select>
                          </div>
                          {l.kind === "internal" ? (
                            <div className="grid min-w-0 gap-1">
                              <Label htmlFor={`cat-${l.key}`}>Category</Label>
                              <select id={`cat-${l.key}`} className={SELECT} value={l.internal_category ?? ""} onChange={(e) => patch(l.key, { internal_category: e.target.value })}>
                                {Object.entries(INTERNAL_CATEGORIES).map(([v, label]) => <option key={v} value={v}>{label}</option>)}
                              </select>
                            </div>
                          ) : (
                            <div className="grid min-w-0 gap-1">
                              <Label htmlFor={`proj-${l.key}`}>Project</Label>
                              <select id={`proj-${l.key}`} className={SELECT} disabled={l.from_plan} value={l.project_id ?? ""} onChange={(e) => patch(l.key, { project_id: e.target.value || null })}>
                                {l.project_id ? null : <option value="">Choose a project…</option>}
                                {unlisted ? <option value={l.project_id ?? ""}>{projectLabel(l.project_id)}</option> : null}
                                {bookable.map((p) => <option key={p.id} value={p.id}>{p.reference} {p.name}</option>)}
                              </select>
                            </div>
                          )}
                          <div className="grid gap-1 text-sm">
                            <span className="font-medium text-foreground">Planned</span>
                            <span className="flex h-9 items-center tabular-nums text-muted-foreground">{l.planned_hours == null ? "—" : hrs(l.planned_hours)}</span>
                          </div>
                          <div className="grid gap-1">
                            <Label htmlFor={`hrs-${l.key}`}>Actual hours</Label>
                            <Input id={`hrs-${l.key}`} inputMode="decimal" value={l.hoursText} placeholder="0" onChange={(e) => patch(l.key, { hoursText: e.target.value })}
                              aria-invalid={!parseTimesheetHours(l.hoursText).ok} />
                          </div>
                          <div className="flex gap-1">
                            <Button type="button" variant="ghost" size="icon" aria-label="Split line" title="Split this line" onClick={() => split(l)}><Split className="size-4" /></Button>
                            {canRemoveLine(l) ? (
                              <Button type="button" variant="ghost" size="icon" aria-label="Remove line" title="Remove this line" onClick={() => setLines((cur) => cur.filter((x) => x.key !== l.key))}><Trash2 className="size-4" /></Button>
                            ) : null}
                          </div>
                        </div>
                        <div className="mt-3 grid gap-3 sm:grid-cols-2">
                          {l.kind === "internal" ? null : (
                            <div className="grid gap-1">
                              <Label htmlFor={`narr-${l.key}`}>Client narrative{l.kind === "project_chargeable" ? " (needed to submit)" : ""}</Label>
                              <Textarea id={`narr-${l.key}`} rows={2} maxLength={2000} value={l.client_narrative} onChange={(e) => patch(l.key, { client_narrative: e.target.value })} />
                            </div>
                          )}
                          <div className="grid gap-1">
                            <Label htmlFor={`note-${l.key}`}>Private note (never shown to clients)</Label>
                            <Textarea id={`note-${l.key}`} rows={2} maxLength={2000} value={l.private_note} onChange={(e) => patch(l.key, { private_note: e.target.value })} />
                          </div>
                        </div>
                        {l.from_plan ? <p className="mt-2 text-xs text-muted-foreground">From the plan: project and date are fixed. Set hours to 0 if you didn't work on it.</p> : null}
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </section>
          );
        })}
      </fieldset>
      <WeekMatrix lines={counted} weekStart={week} projectLabel={projectLabel} />
      <TotalsBar totals={totals} capacity={capacity?.total} leaveOff={capacity ? leaveStillToDeduct(counted, week, capacity.blocked) : undefined} />
      {capacity && capacity.blockedHours > 0 ? (
        <p className="text-xs text-muted-foreground">Your available hours leave out {hrs(capacity.blockedHours)} for closure days and booked leave this week. Anything you record on those days is kept as you entered it.</p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" disabled={save.isPending || !dirty} onClick={() => save.mutate(false)}>Save draft</Button>
        <Button disabled={save.isPending} onClick={() => save.mutate(true)}>{detail.sheet.status === "returned" ? "Resubmit for approval" : "Submit for approval"}</Button>
        <span className="text-xs text-muted-foreground" role="status">{dirty ? "Unsaved changes" : "All changes saved"}</span>
      </div>
    </div>
  );
}
