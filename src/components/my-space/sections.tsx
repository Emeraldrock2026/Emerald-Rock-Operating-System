import { useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Award, GraduationCap, Plus, Target } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { roundHours } from "@/lib/domain/capacity";
import { addDays, formatDateGB, isDateOnly, weekDates } from "@/lib/domain/dates";
import { dayLabelGB, planByDay, scheduleRange } from "@/lib/domain/home";
import { quarterOf, reviewRights } from "@/lib/domain/my-space";
import { can } from "@/lib/domain/permissions";
import { myScheduleQuery } from "@/lib/home-data";
import { closuresQuery } from "@/lib/calendar-data";
import { closedDays } from "@/lib/domain/calendar";
import { checkInsQuery, diaryQuery, leaveQuery, privateProfileQuery, reviewsQuery, trainingQuery } from "@/lib/my-space-data";
import { useTenant } from "@/lib/use-tenant";
import { CARD, checked, dateOrNull, Empty, Field, H3, HINT, Load, sent, text, useSpaceWrite, type Viewer } from "./shared";

// ============ 1. My diary ============
type Draft = { id?: string; version?: number; entry_date: string; title: string; body: string };

export function DiarySection({ v }: { v: Viewer }) {
  const { ctx } = useTenant();
  const q = useQuery(diaryQuery(v.tenantId, v.employee.id));
  const [draft, setDraft] = useState<Draft | null>(null);
  const save = useSpaceWrite(v, async (d: Draft) => {
    const row = { entry_date: d.entry_date, title: d.title.trim(), body: d.body.trim() };
    if (d.id) checked(await supabase.from("diary_entries").update(row).eq("id", d.id).eq("version", d.version!).select("id"));
    else sent(await supabase.from("diary_entries").insert({ ...row, tenant_id: v.tenantId, employee_id: v.employee.id }));
  }, "Diary entry saved.", () => setDraft(null));
  const remove = useSpaceWrite(v, async (id: string) => checked(await supabase.from("diary_entries").delete().eq("id", id).select("id")), "Diary entry removed.");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (draft && isDateOnly(draft.entry_date) && draft.body.trim()) save.mutate(draft);
  };
  const canPlan = ctx.access ? can(ctx.access, "allocations.view_own") : false;

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Your diary is private to you. Nobody else, including Owner/Admins, can read it.</p>
      {draft ? (
        <form onSubmit={submit} className={`${CARD} space-y-3`} aria-label={draft.id ? "Edit diary entry" : "New diary entry"}>
          <div className="grid gap-3 sm:grid-cols-[11rem_minmax(0,1fr)]">
            <Field id="d-date" label="Date"><Input id="d-date" type="date" required value={draft.entry_date} onChange={(e) => setDraft({ ...draft, entry_date: e.target.value })} /></Field>
            <Field id="d-title" label="Title (optional)"><Input id="d-title" maxLength={200} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></Field>
          </div>
          <Field id="d-body" label="Entry"><Textarea id="d-body" required rows={5} maxLength={10000} value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} /></Field>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : "Save entry"}</Button>
            <Button type="button" variant="outline" onClick={() => setDraft(null)}>Cancel</Button>
          </div>
        </form>
      ) : <Button type="button" className="h-11 px-5 text-[15px]" onClick={() => setDraft({ entry_date: v.today, title: "", body: "" })}><Plus aria-hidden /> New entry</Button>}

      <DiaryWeek v={v} canPlan={canPlan} entries={q.data ?? []} onNew={(d) => setDraft({ entry_date: d, title: "", body: "" })} onEdit={(r) => setDraft({ id: r.id, version: r.version, entry_date: r.entry_date, title: r.title, body: r.body })} />

      <h3 className="pt-2 font-display text-lg font-bold text-foreground">All entries</h3>
      <Load q={q} what="Your diary">{(rows) => rows.length === 0 ? <Empty>No diary entries yet.</Empty> : (
        <ul className="space-y-3">
          {rows.map((r) => (
            <li key={r.id} className={CARD}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-sm font-medium text-foreground"><span className="font-mono text-xs text-muted-foreground">{formatDateGB(r.entry_date)}</span>{r.title ? ` · ${r.title}` : ""}</p>
                <span className="flex gap-1">
                  <Button type="button" variant="ghost" size="sm" onClick={() => setDraft({ id: r.id, version: r.version, entry_date: r.entry_date, title: r.title, body: r.body })}>Edit</Button>
                  <Button type="button" variant="ghost" size="sm" disabled={remove.isPending} onClick={() => window.confirm("Remove this diary entry? This can't be undone.") && remove.mutate(r.id)}>Remove</Button>
                </span>
              </div>
              <p className="mt-2 whitespace-pre-wrap break-words text-sm text-foreground">{r.body}</p>
            </li>
          ))}
        </ul>
      )}</Load>
      <ComingUp v={v} canPlan={canPlan} />
    </div>
  );
}

/** Own planned work and booked leave from today to the end of next week, read with the person's own access. */
type DiaryRow = { id: string; version: number; entry_date: string; title: string; body: string };
const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
const DAY_CHIP = "block w-full rounded-md px-2.5 py-2 text-left text-sm";

/** One week, a column per day: the person's own entries, planned hours, booked leave and closure days. No times are shown because none are recorded. */
function DiaryWeek({ v, canPlan, entries, onNew, onEdit }: { v: Viewer; canPlan: boolean; entries: readonly DiaryRow[]; onNew: (date: string) => void; onEdit: (r: DiaryRow) => void }) {
  const [start, setStart] = useState(() => weekDates(v.today)[0]!);
  const days = weekDates(start);
  const end = days[6]!;
  const plan = useQuery({ ...myScheduleQuery(v.tenantId, v.employee.id, start, end), enabled: canPlan });
  const leave = useQuery(leaveQuery(v.tenantId, v.employee.id));
  const closures = useQuery(closuresQuery(v.tenantId));
  const closed = closures.data ? closedDays(closures.data, start, end) : new Map<string, string>();
  const planned = new Map((plan.data ? planByDay(plan.data) : []).map((d) => [d.date, d.total]));
  const booked = (leave.data?.requests ?? []).filter((r) => r.status === "approved" && r.starts_on <= end && r.ends_on >= start);
  const shown = days.map((d, i) => ({ d, i })).filter(({ d, i }) => i < 5 || planned.has(d) || entries.some((e) => e.entry_date === d));
  const thisWeek = weekDates(v.today)[0]!;
  return (
    <section aria-labelledby="diary-week" className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 id="diary-week" className="mr-auto font-display text-2xl font-bold text-foreground">{start === thisWeek ? "This week" : `Week of ${formatDateGB(start)}`}</h3>
        <Button type="button" variant="outline" size="sm" onClick={() => setStart(addDays(start, -7))}>Previous week</Button>
        <Button type="button" variant="outline" size="sm" disabled={start === thisWeek} onClick={() => setStart(thisWeek)}>This week</Button>
        <Button type="button" variant="outline" size="sm" onClick={() => setStart(addDays(start, 7))}>Next week</Button>
      </div>
      <div className="overflow-x-auto rounded-lg border border-border bg-card shadow-card" tabIndex={0} role="region" aria-label="Week by day">
        <ol className="grid min-w-[44rem] divide-x divide-border" style={{ gridTemplateColumns: `repeat(${shown.length}, minmax(0, 1fr))` }}>
          {shown.map(({ d, i }) => {
            const closure = closed.get(d);
            const off = booked.some((r) => r.starts_on <= d && r.ends_on >= d);
            const hours = planned.get(d);
            const own = entries.filter((e) => e.entry_date === d);
            return (
              <li key={d} className={closure ? "min-h-48 bg-chip-rose/40" : "min-h-48"} {...(d === v.today ? { "aria-current": "date" as const } : {})}>
                <p className={`border-b border-border px-3 py-2.5 text-center font-display text-lg font-bold ${d === v.today ? "bg-success-surface text-foreground ring-2 ring-inset ring-primary" : "text-foreground"}`}>{DAY_NAMES[i]} {Number(d.slice(8))}</p>
                <div className="space-y-1.5 p-2">
                  {closure ? <p className={`${DAY_CHIP} font-semibold text-destructive`}>{closure}</p> : null}
                  {off && !closure ? <p className={`${DAY_CHIP} bg-chip-violet font-semibold text-chip-fg`}>Annual leave</p> : null}
                  {hours ? <p className={`${DAY_CHIP} bg-chip-blue text-chip-fg`}><span className="block font-semibold">Planned work</span><span className="block text-xs">{roundHours(hours)} h</span></p> : null}
                  {own.map((e) => (
                    <button key={e.id} type="button" onClick={() => onEdit(e)} className={`${DAY_CHIP} bg-success-surface text-foreground outline-hidden hover:ring-2 hover:ring-primary focus-visible:ring-2 focus-visible:ring-ring`}>
                      <span className="block truncate font-semibold">{e.title || "Diary entry"}</span>
                      <span className="line-clamp-2 break-words text-xs text-muted-foreground">{e.body}</span>
                    </button>
                  ))}
                  <button type="button" onClick={() => onNew(d)} aria-label={`New entry on ${formatDateGB(d)}`} className="flex h-8 w-full items-center justify-center rounded-md text-muted-foreground outline-hidden hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"><Plus className="size-4" aria-hidden /></button>
                </div>
              </li>
            );
          })}
        </ol>
      </div>
      {plan.error || leave.error || closures.error ? <p role="alert" className="text-sm text-destructive">Part of this week didn't load, so planned work, leave or closure days may be missing above.</p> : null}
    </section>
  );
}

function ComingUp({ v, canPlan }: { v: Viewer; canPlan: boolean }) {
  const range = scheduleRange(v.today);
  const plan = useQuery({ ...myScheduleQuery(v.tenantId, v.employee.id, range.from, range.to), enabled: canPlan });
  const leave = useQuery(leaveQuery(v.tenantId, v.employee.id));
  const closures = useQuery(closuresQuery(v.tenantId));
  const closed = closures.data ? [...closedDays(closures.data, range.from, range.to).entries()] : [];
  const days = plan.data ? planByDay(plan.data) : [];
  const booked = (leave.data?.requests ?? []).filter((r) => r.status === "approved" && r.starts_on <= range.to && r.ends_on >= range.from);
  return (
    <section aria-labelledby="coming-up" className={CARD}>
      <h3 id="coming-up" className={H3}>Coming up to {formatDateGB(range.to)}</h3>
      {!canPlan ? <p className={`mt-2 ${HINT}`}>Resource planning isn't switched on, so planned work isn't shown.</p>
        : plan.error ? <p className="mt-2 text-sm text-destructive">Your planned work didn't load.</p>
        : !plan.data ? <p className="mt-2 text-sm text-muted-foreground">Loading planned work…</p>
        : days.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">No planned work.</p> : (
          <ul className="mt-2 divide-y divide-border text-sm">
            {days.map((d) => <li key={d.date} className="flex justify-between gap-3 py-1.5"><span className="font-mono text-xs text-muted-foreground">{dayLabelGB(d.date)}</span><span className="font-mono">{roundHours(d.total)} h planned</span></li>)}
          </ul>
        )}
      {leave.error ? <p className="mt-2 text-sm text-destructive">Your booked leave didn't load.</p> : booked.length ? (
        <ul className="mt-2 space-y-1 border-t border-border pt-2 text-sm">
          {booked.map((r) => <li key={r.id}>Annual leave <span className="font-mono">{formatDateGB(r.starts_on)}</span> – <span className="font-mono">{formatDateGB(r.ends_on)}</span> · <span className="font-mono">{r.hours} h</span></li>)}
        </ul>
      ) : leave.data ? <p className={`mt-2 ${HINT}`}>No booked leave in these dates.</p> : null}
      {closures.error ? <p className="mt-2 text-sm text-destructive">The working calendar didn't load.</p> : closed.length ? (
        <ul className="mt-2 space-y-1 border-t border-border pt-2 text-sm">
          {closed.map(([d, name]) => <li key={d}>Business closed <span className="font-mono">{dayLabelGB(d)}</span> · {name}</li>)}
        </ul>
      ) : null}
    </section>
  );
}

// ============ 2. Check-ins ============
const CHECK_IN_STATUS: Record<string, string> = { scheduled: "Scheduled", held: "Held", cancelled: "Cancelled" };

export function CheckInsSection({ v }: { v: Viewer }) {
  const q = useQuery(checkInsQuery(v.tenantId, v.employee.id));
  const add = useSpaceWrite(v, async (date: string) => sent(await supabase.from("check_ins").insert({ tenant_id: v.tenantId, employee_id: v.employee.id, scheduled_for: date })), "Check-in scheduled.");
  const save = useSpaceWrite(v, async (a: { id: string; version: number; status: string; held_on: string | null; notes: string }) =>
    checked(await supabase.from("check_ins").update({ status: a.status, held_on: a.held_on, notes: a.notes }).eq("id", a.id).eq("version", a.version).select("id")), "Check-in saved.");
  const addAction = useSpaceWrite(v, async (a: { check_in_id: string; description: string; owner: string; due_on: string | null }) =>
    sent(await supabase.from("check_in_actions").insert({ ...a, tenant_id: v.tenantId, employee_id: v.employee.id })), "Action added.");
  const toggle = useSpaceWrite(v, async (a: { id: string; version: number; done: boolean }) =>
    checked(await supabase.from("check_in_actions").update({ done: a.done }).eq("id", a.id).eq("version", a.version).select("id")), "Action updated.");

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">1:1 dates, notes and follow-up actions, shared between {v.isSelf ? "you" : v.employee.full_name} and Owner/Admins only.</p>
      <form className={`${CARD} flex flex-wrap items-end gap-3`} aria-label="Schedule a check-in" onSubmit={(e) => { e.preventDefault(); const d = text(new FormData(e.currentTarget), "date"); if (isDateOnly(d)) { add.mutate(d); e.currentTarget.reset(); } }}>
        <Field id="ci-date" label="Check-in date"><Input id="ci-date" name="date" type="date" required className="w-44" /></Field>
        <Button type="submit" disabled={add.isPending}>Schedule check-in</Button>
      </form>
      <Load q={q} what="Check-ins">{({ checkIns, actions }) => checkIns.length === 0 ? <Empty>No check-ins yet.</Empty> : (
        <ul className="space-y-3">
          {checkIns.map((c) => {
            const own = actions.filter((a) => a.check_in_id === c.id);
            return (
              <li key={c.id} className={`${CARD} space-y-3`}>
                <form key={c.version} className="space-y-3" aria-label={`Check-in ${formatDateGB(c.scheduled_for)}`} onSubmit={(e) => {
                  e.preventDefault(); const f = new FormData(e.currentTarget); const status = text(f, "status");
                  save.mutate({ id: c.id, version: c.version, status, held_on: status === "held" ? (dateOrNull(f, "held_on") ?? c.scheduled_for) : null, notes: text(f, "notes") });
                }}>
                  <p className="text-sm font-medium text-foreground">Check-in <span className="font-mono">{formatDateGB(c.scheduled_for)}</span> · {CHECK_IN_STATUS[c.status]}{c.held_on ? <> on <span className="font-mono">{formatDateGB(c.held_on)}</span></> : null}</p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field id={`st-${c.id}`} label="Status">
                      <Select name="status" defaultValue={c.status}><SelectTrigger id={`st-${c.id}`}><SelectValue /></SelectTrigger>
                        <SelectContent>{Object.entries(CHECK_IN_STATUS).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select>
                    </Field>
                    <Field id={`ho-${c.id}`} label="Date held" hint="Used when the status is Held."><Input id={`ho-${c.id}`} name="held_on" type="date" defaultValue={c.held_on ?? ""} /></Field>
                  </div>
                  <Field id={`no-${c.id}`} label="Shared notes"><Textarea id={`no-${c.id}`} name="notes" rows={3} maxLength={10000} defaultValue={c.notes} /></Field>
                  <Button type="submit" variant="outline" size="sm" disabled={save.isPending}>Save check-in</Button>
                </form>
                <div className="border-t border-border pt-3">
                  <h3 className={H3}>Follow-up actions</h3>
                  {own.length === 0 ? <p className={`mt-1 ${HINT}`}>None recorded.</p> : (
                    <ul className="mt-2 space-y-1.5">
                      {own.map((a) => (
                        <li key={a.id} className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-2 text-sm">
                          <Checkbox id={`a-${a.id}`} checked={a.done} disabled={toggle.isPending} onCheckedChange={(on) => toggle.mutate({ id: a.id, version: a.version, done: on === true })} className="mt-0.5" />
                          <label htmlFor={`a-${a.id}`} className={a.done ? "text-muted-foreground line-through" : "text-foreground"}>
                            {a.description} <span className="text-xs text-muted-foreground no-underline">· {a.owner === "manager" ? "Owner/Admin" : v.employee.full_name}{a.due_on ? ` · due ${formatDateGB(a.due_on)}` : ""}</span>
                          </label>
                        </li>
                      ))}
                    </ul>
                  )}
                  <form className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_10rem_10rem_auto] sm:items-end" aria-label="Add follow-up action" onSubmit={(e) => {
                    e.preventDefault(); const f = new FormData(e.currentTarget); const description = text(f, "description");
                    if (description) { addAction.mutate({ check_in_id: c.id, description, owner: text(f, "owner") || "employee", due_on: dateOrNull(f, "due_on") }); e.currentTarget.reset(); }
                  }}>
                    <Field id={`ad-${c.id}`} label="Action"><Input id={`ad-${c.id}`} name="description" required maxLength={1000} /></Field>
                    <Field id={`ao-${c.id}`} label="Who">
                      <Select name="owner" defaultValue="employee"><SelectTrigger id={`ao-${c.id}`}><SelectValue /></SelectTrigger>
                        <SelectContent><SelectItem value="employee">{v.isSelf ? "Me" : v.employee.full_name}</SelectItem><SelectItem value="manager">Owner/Admin</SelectItem></SelectContent></Select>
                    </Field>
                    <Field id={`au-${c.id}`} label="Due"><Input id={`au-${c.id}`} name="due_on" type="date" /></Field>
                    <Button type="submit" variant="outline" disabled={addAction.isPending}>Add action</Button>
                  </form>
                </div>
              </li>
            );
          })}
        </ul>
      )}</Load>
    </div>
  );
}

// ============ 3. Quarterly reviews ============
export function ReviewsSection({ v }: { v: Viewer }) {
  const q = useQuery(reviewsQuery(v.tenantId, v.employee.id));
  const now = quarterOf(v.today);
  const start = useSpaceWrite(v, async (a: { year: number; quarter: number }) =>
    sent(await supabase.from("performance_reviews").insert({ tenant_id: v.tenantId, employee_id: v.employee.id, review_year: a.year, review_quarter: a.quarter })), "Review started.");
  const reflect = useSpaceWrite(v, async (a: { id: string; version: number; employee_reflection: string }) =>
    checked(await supabase.from("performance_reviews").update({ employee_reflection: a.employee_reflection }).eq("id", a.id).eq("version", a.version).select("id")), "Reflection saved.");
  const feedback = useSpaceWrite(v, async (a: { id: string; version: number; manager_feedback: string; agreed_goals: string; status: string }) =>
    checked(await supabase.from("performance_reviews").update({ manager_feedback: a.manager_feedback, agreed_goals: a.agreed_goals, status: a.status }).eq("id", a.id).eq("version", a.version).select("id")), "Review saved.");

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">One review per quarter. Only {v.isSelf ? "you" : v.employee.full_name} can write the reflection; feedback and agreed goals are written by an Owner/Admin other than the person being reviewed.</p>
      <form className={`${CARD} flex flex-wrap items-end gap-3`} aria-label="Start a review" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); start.mutate({ year: Number(text(f, "year")), quarter: Number(text(f, "quarter")) }); }}>
        <Field id="rv-year" label="Year"><Input id="rv-year" name="year" type="number" min={2000} max={2100} defaultValue={now.year} required className="w-28 font-mono" /></Field>
        <Field id="rv-q" label="Quarter">
          <Select name="quarter" defaultValue={String(now.quarter)}><SelectTrigger id="rv-q" className="w-28"><SelectValue /></SelectTrigger>
            <SelectContent>{[1, 2, 3, 4].map((n) => <SelectItem key={n} value={String(n)}>Q{n}</SelectItem>)}</SelectContent></Select>
        </Field>
        <Button type="submit" disabled={start.isPending}>Start review</Button>
      </form>
      <Load q={q} what="Reviews">{(rows) => rows.length === 0 ? <Empty>No reviews yet.</Empty> : (
        <ul className="space-y-3">
          {rows.map((r) => {
            const rights = reviewRights(r.status, v);
            const label = `Q${r.review_quarter} ${r.review_year}`;
            return (
              <li key={r.id} className={`${CARD} space-y-4`}>
                <p className="text-sm font-medium text-foreground">{label} · {r.status === "completed" ? "Completed" : "Open"}</p>
                <form key={`r${r.version}`} className="space-y-2" aria-label={`Reflection ${label}`} onSubmit={(e) => { e.preventDefault(); reflect.mutate({ id: r.id, version: r.version, employee_reflection: text(new FormData(e.currentTarget), "reflection") }); }}>
                  <Field id={`rf-${r.id}`} label={v.isSelf ? "My reflection" : `${v.employee.full_name}'s reflection`}>
                    <Textarea id={`rf-${r.id}`} name="reflection" rows={4} maxLength={10000} defaultValue={r.employee_reflection} readOnly={!rights.reflection} placeholder={rights.reflection ? "" : "Not written yet."} />
                  </Field>
                  {rights.reflection ? <Button type="submit" variant="outline" size="sm" disabled={reflect.isPending}>Save reflection</Button> : null}
                </form>
                <form key={`f${r.version}`} className="space-y-2 border-t border-border pt-3" aria-label={`Feedback ${label}`} onSubmit={(e) => {
                  e.preventDefault(); const f = new FormData(e.currentTarget); const how = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
                  feedback.mutate({ id: r.id, version: r.version, manager_feedback: text(f, "feedback"), agreed_goals: text(f, "goals"), status: how === "complete" ? "completed" : how === "reopen" ? "open" : r.status });
                }}>
                  <Field id={`fb-${r.id}`} label="Owner/Admin feedback"><Textarea id={`fb-${r.id}`} name="feedback" rows={4} maxLength={10000} defaultValue={r.manager_feedback} readOnly={!rights.feedback} placeholder={rights.feedback ? "" : "Not written yet."} /></Field>
                  <Field id={`gl-${r.id}`} label="Agreed goals"><Textarea id={`gl-${r.id}`} name="goals" rows={3} maxLength={10000} defaultValue={r.agreed_goals} readOnly={!rights.feedback} placeholder={rights.feedback ? "" : "Not written yet."} /></Field>
                  {rights.feedback ? (
                    <div className="flex flex-wrap gap-2">
                      <Button type="submit" value="save" variant="outline" size="sm" disabled={feedback.isPending}>Save feedback</Button>
                      {r.status === "open" ? <Button type="submit" value="complete" size="sm" disabled={feedback.isPending}>Save and complete</Button>
                        : <Button type="submit" value="reopen" variant="outline" size="sm" disabled={feedback.isPending}>Reopen</Button>}
                    </div>
                  ) : v.isAdmin && v.isSelf ? <p className={HINT}>Another Owner/Admin records feedback on your own review.</p> : null}
                </form>
              </li>
            );
          })}
        </ul>
      )}</Load>
    </div>
  );
}

// ============ 4. Training and development ============
const KIND: Record<string, string> = { goal: "Development goal", course: "Course", certification: "Certificate" };
const TRAINING_STATUS: Record<string, string> = { planned: "Planned", in_progress: "In progress", completed: "Completed", cancelled: "Cancelled" };

export function TrainingSection({ v }: { v: Viewer }) {
  const q = useQuery(trainingQuery(v.tenantId, v.employee.id));
  const add = useSpaceWrite(v, async (a: { title: string; kind: string; provider: string; target_on: string | null }) =>
    sent(await supabase.from("training_records").insert({ ...a, tenant_id: v.tenantId, employee_id: v.employee.id })), "Added.");
  const save = useSpaceWrite(v, async (a: { id: string; version: number; status: string; target_on: string | null; completed_on: string | null; expires_on: string | null; notes: string }) => {
    const { id, version, ...row } = a;
    checked(await supabase.from("training_records").update(row).eq("id", id).eq("version", version).select("id"));
  }, "Saved.");
  return (
    <div className="space-y-4">
      <form className={`${CARD} grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_12rem_minmax(0,1fr)_11rem_auto] lg:items-end`} aria-label="Add training or goal" onSubmit={(e) => {
        e.preventDefault(); const f = new FormData(e.currentTarget); const title = text(f, "title");
        if (title) { add.mutate({ title, kind: text(f, "kind") || "course", provider: text(f, "provider"), target_on: dateOrNull(f, "target_on") }); e.currentTarget.reset(); }
      }}>
        <Field id="tr-title" label="Goal or course"><Input id="tr-title" name="title" required maxLength={200} /></Field>
        <Field id="tr-kind" label="Type"><Select name="kind" defaultValue="course"><SelectTrigger id="tr-kind"><SelectValue /></SelectTrigger><SelectContent>{Object.entries(KIND).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select></Field>
        <Field id="tr-prov" label="Provider (optional)"><Input id="tr-prov" name="provider" maxLength={200} /></Field>
        <Field id="tr-target" label="Target date"><Input id="tr-target" name="target_on" type="date" /></Field>
        <Button type="submit" disabled={add.isPending}>Add</Button>
      </form>
      <Load q={q} what="Training">{(rows) => rows.length === 0 ? <Empty>No goals or courses yet.</Empty> : (
        <ul className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
          {rows.map((r) => { const Icon = r.kind === "certification" ? Award : r.kind === "goal" ? Target : GraduationCap; const late = !!r.expires_on && r.expires_on < v.today; return (
            <li key={r.id} className={CARD}>
              <Icon className="size-12 text-primary" strokeWidth={1.4} aria-hidden />
              <p className="mt-3 break-words font-display text-xl font-bold text-foreground">{r.title}</p>
              <p className="mt-0.5 text-sm text-muted-foreground">{KIND[r.kind]}{r.provider ? ` · ${r.provider}` : ""}</p>
              <p className="mt-3 flex flex-wrap gap-1.5">
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${r.status === "completed" ? "bg-success-surface text-success" : r.status === "in_progress" ? "bg-chip-blue text-chip-fg" : "bg-muted text-muted-foreground"}`}>{TRAINING_STATUS[r.status]}</span>
                {r.expires_on ? <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${late ? "bg-destructive/10 text-destructive" : "bg-warning-surface text-warning-foreground"}`}>{late ? "Expired" : "Expires"} {formatDateGB(r.expires_on)}</span> : null}
                {r.target_on && r.status !== "completed" ? <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold text-muted-foreground">Target {formatDateGB(r.target_on)}</span> : null}
              </p>
              <details className="group mt-4">
              <summary className="flex h-11 cursor-pointer list-none items-center justify-center rounded-lg border-2 border-primary/70 font-display text-[15px] font-semibold text-foreground hover:bg-accent [&::-webkit-details-marker]:hidden">Update</summary>
              <form key={r.version} className="mt-4 space-y-3" aria-label={r.title} onSubmit={(e) => {
                e.preventDefault(); const f = new FormData(e.currentTarget); const status = text(f, "status");
                save.mutate({ id: r.id, version: r.version, status, target_on: dateOrNull(f, "target_on"), completed_on: status === "completed" ? (dateOrNull(f, "completed_on") ?? v.today) : null, expires_on: dateOrNull(f, "expires_on"), notes: text(f, "notes") });
              }}>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field id={`ts-${r.id}`} label="Status"><Select name="status" defaultValue={r.status}><SelectTrigger id={`ts-${r.id}`}><SelectValue /></SelectTrigger><SelectContent>{Object.entries(TRAINING_STATUS).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select></Field>
                  <Field id={`tt-${r.id}`} label="Target date"><Input id={`tt-${r.id}`} name="target_on" type="date" defaultValue={r.target_on ?? ""} /></Field>
                  <Field id={`tc-${r.id}`} label="Completed on"><Input id={`tc-${r.id}`} name="completed_on" type="date" defaultValue={r.completed_on ?? ""} /></Field>
                  <Field id={`te-${r.id}`} label="Expires on"><Input id={`te-${r.id}`} name="expires_on" type="date" defaultValue={r.expires_on ?? ""} /></Field>
                </div>
                <Field id={`tn-${r.id}`} label="Notes"><Textarea id={`tn-${r.id}`} name="notes" rows={2} maxLength={5000} defaultValue={r.notes} /></Field>
                <Button type="submit" variant="outline" size="sm" disabled={save.isPending}>Save</Button>
              </form>
              </details>
            </li>
          ); })}
        </ul>
      )}</Load>
    </div>
  );
}

// ============ 6. Personal profile ============
const PRIVATE_FIELDS = [
  ["personal_email", "Personal email", "email"], ["personal_phone", "Personal phone", "tel"], ["home_address", "Home address", "text"],
  ["emergency_name", "Emergency contact name", "text"], ["emergency_relationship", "Relationship", "text"], ["emergency_phone", "Emergency contact phone", "tel"],
] as const;

export function ProfileSection({ v }: { v: Viewer }) {
  const q = useQuery(privateProfileQuery(v.tenantId, v.employee.id));
  const save = useSpaceWrite(v, async (a: { version: number | null; row: Record<(typeof PRIVATE_FIELDS)[number][0], string> }) => {
    if (a.version === null) sent(await supabase.from("employee_private_profiles").insert({ ...a.row, tenant_id: v.tenantId, employee_id: v.employee.id }));
    else checked(await supabase.from("employee_private_profiles").update(a.row).eq("tenant_id", v.tenantId).eq("employee_id", v.employee.id).eq("version", a.version).select("employee_id"));
  }, "Private contact details saved.");
  const e = v.employee;
  return (
    <div className="space-y-4">
      <section aria-labelledby="dir-h" className={CARD}>
        <h3 id="dir-h" className={H3}>Directory details</h3>
        <dl className="mt-2 grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
          <div><dt className={HINT}>Name</dt><dd>{e.full_name}</dd></div>
          <div><dt className={HINT}>Job title</dt><dd>{e.job_title || "Not recorded"}</dd></div>
          <div className="min-w-0"><dt className={HINT}>Work email</dt><dd className="truncate">{e.email ?? "Not recorded"}</dd></div>
          <div><dt className={HINT}>Status</dt><dd>{e.active ? "Active" : "Inactive"}</dd></div>
        </dl>
        <p className={`mt-3 ${HINT}`}>These are visible in People to managers and are changed there by an Owner/Admin or Resource Manager.</p>
      </section>
      <section aria-labelledby="priv-h" className={CARD}>
        <h3 id="priv-h" className={H3}>Private contact details</h3>
        <p className={`mt-1 ${HINT}`}>{v.isSelf ? "Only you can change these. They are visible to you and Owner/Admins, and never appear in the directory." : "Only the person themselves can change these. Visible to them and Owner/Admins only."}</p>
        <Load q={q} what="Private contact details">{(p) => (
          <form key={p?.version ?? 0} className="mt-3 space-y-3" aria-label="Private contact details" onSubmit={(ev) => {
            ev.preventDefault(); const f = new FormData(ev.currentTarget);
            save.mutate({ version: p?.version ?? null, row: Object.fromEntries(PRIVATE_FIELDS.map(([k]) => [k, text(f, k)])) as Record<(typeof PRIVATE_FIELDS)[number][0], string> });
          }}>
            <div className="grid gap-3 sm:grid-cols-2">
              {PRIVATE_FIELDS.map(([k, label, type]) => (
                <Field key={k} id={`pp-${k}`} label={label}><Input id={`pp-${k}`} name={k} type={type} maxLength={k === "home_address" ? 1000 : 200} defaultValue={p?.[k] ?? ""} readOnly={!v.isSelf} placeholder={v.isSelf ? "" : "Not recorded"} /></Field>
              ))}
            </div>
            {v.isSelf ? <Button type="submit" disabled={save.isPending}>Save private details</Button> : null}
          </form>
        )}</Load>
      </section>
    </div>
  );
}
