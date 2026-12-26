import { useQuery } from "@tanstack/react-query";
import { CalendarPlus, ChevronDown, ChevronRight } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { CARD, Empty, Field, H3, HINT, Load } from "@/components/my-space/shared";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { formatDateGB, isDateOnly } from "@/lib/domain/dates";
import { quarterOf } from "@/lib/domain/my-space";
import {
  AGENDAS, MEETING_STATUS, MEETING_TYPES, NOTES_HINT, NOTES_MAX, activeGoals, carriedForward, commitments, focusMeeting, GOAL_STATUS, hasUpcoming, isOverdue, meetingProblem, ownerLabel,
  recordSharingText, sharingText, suggestNextCheckIn, type Meeting, type MeetingAction, type MeetingType, type PersonPerformance,
} from "@/lib/domain/performance";
import { performancePersonQuery, saveMeeting, saveMeetingAction, usePerfWrite, type Who } from "@/lib/performance-data";

export const SELECT = "h-9 w-full rounded-md border border-input bg-background px-2 text-sm text-foreground disabled:opacity-70";
export interface PerfProps { tenantId: string; employeeId: string; today: string }

/** Check-ins and other one-to-one conversations: a suggested agenda, short shared notes, and what each person agreed to do. */
export function ConversationsSection({ tenantId, employeeId, today }: PerfProps) {
  const q = useQuery(performancePersonQuery(tenantId, employeeId));
  return <Load q={q} what="Conversations">{(p) => <Conversations p={p} w={{ tenantId, employeeId }} today={today} />}</Load>;
}

function ActionRow({ a, p, w, today, from }: { a: MeetingAction; p: PersonPerformance; w: Who; today: string; from?: Meeting | undefined }) {
  const toggle = usePerfWrite(w, (done: boolean) => saveMeetingAction(w, { meetingId: a.check_in_id, id: a.id, description: a.description, owner: a.owner, due_on: a.due_on, done, version: a.version }), a.done ? "Action reopened." : "Action marked done.");
  const late = isOverdue(a, today);
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-2 text-sm">
      <Checkbox className="mt-0.5" checked={a.done} disabled={toggle.isPending} aria-label={`${a.done ? "Reopen" : "Mark done"}: ${a.description}`} onCheckedChange={(c) => toggle.mutate(c === true)} />
      <span className={a.done ? "text-muted-foreground line-through" : "text-foreground"}>
        {a.description}
        <span className={`block text-xs no-underline ${late ? "font-semibold text-destructive" : "text-muted-foreground"}`}>
          {ownerLabel(a.owner, p.employee.full_name, p.viewer)}{a.due_on ? ` · due ${formatDateGB(a.due_on)}${late ? " (overdue)" : ""}` : " · no due date"}{a.done && a.done_on ? ` · done ${formatDateGB(a.done_on)}` : ""}{from ? ` · agreed ${formatDateGB(from.held_on ?? from.scheduled_for)}` : ""}
        </span>
      </span>
    </li>
  );
}

function Conversations({ p, w, today }: { p: PersonPerformance; w: Who; today: string }) {
  const [type, setType] = useState<MeetingType>("check_in");
  const [date, setDate] = useState("");
  // Chosen once on opening, so scheduling the next check-in from a conversation never moves the reader away from it.
  const [openId, setOpenId] = useState<string | null>(() => focusMeeting(p.meetings, today)?.id ?? null);
  const newId = useRef<string | null>(null);
  const shown = openId;
  const schedule = usePerfWrite(w, (a: { id: string; type: string; date: string }) => saveMeeting(w, { id: a.id, type: a.type, scheduled_for: a.date, status: "scheduled", held_on: null, notes: "", version: 0 }),
    "Conversation scheduled.", () => { if (newId.current) setOpenId(newId.current); newId.current = null; setDate(""); });
  const c = commitments(p.actions);
  const meetingOf = (a: MeetingAction) => p.meetings.find((m) => m.id === a.check_in_id);
  const agenda = AGENDAS[type];
  return (
    <div className="space-y-4">
      <p role="note" aria-label="Who can see this" className="rounded-md border border-border bg-muted/50 p-3 text-sm text-foreground">{sharingText(p)}</p>
      <form aria-label="Plan a conversation" className={`${CARD} space-y-3`} onSubmit={(e) => {
        e.preventDefault(); const problem = meetingProblem(type, date, today);
        if (problem) { toast.error(problem); return; }
        newId.current ??= crypto.randomUUID(); schedule.mutate({ id: newId.current, type, date });
      }}>
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_11rem_auto] sm:items-end">
          <Field id="pc-type" label="Kind Of Conversation">
            <select id="pc-type" className={SELECT} value={type} onChange={(e) => setType(e.target.value as MeetingType)}>
              {MEETING_TYPES.map((t) => <option key={t} value={t}>{`${AGENDAS[t].label} (${AGENDAS[t].minutes} min)`}</option>)}
            </select>
          </Field>
          <Field id="pc-date" label="Date"><Input id="pc-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          <Button type="submit" disabled={schedule.isPending}><CalendarPlus className="size-4" aria-hidden /> Schedule Conversation</Button>
        </div>
        <p className={HINT}>About {agenda.minutes} minutes. {agenda.summary} Nothing is added to anyone's calendar or emailed.</p>
      </form>

      <section aria-label="Outstanding commitments" className={CARD}>
        <h3 className="font-display text-lg font-bold text-foreground">Outstanding Commitments</h3>
        <div className="mt-2 grid gap-4 sm:grid-cols-2">
          {(["employee", "manager"] as const).map((o) => (
            <div key={o}>
              <p className={H3}>{ownerLabel(o, p.employee.full_name, p.viewer)} ({c[o].length})</p>
              {c[o].length === 0 ? <p className={`mt-1 ${HINT}`}>Nothing outstanding.</p>
                : <ul aria-label={`${ownerLabel(o, p.employee.full_name, p.viewer)} commitments`} className="mt-2 space-y-2">{c[o].map((a) => <ActionRow key={a.id} a={a} p={p} w={w} today={today} from={meetingOf(a)} />)}</ul>}
            </div>
          ))}
        </div>
      </section>

      {p.meetings.length === 0 ? <Empty>No conversations yet. Plan one above.</Empty> : (
        <ul aria-label="Conversations" className="space-y-3">
          {p.meetings.map((m) => {
            const open = shown === m.id; const label = `${AGENDAS[m.meeting_type].label} · ${formatDateGB(m.scheduled_for)}`;
            return (
              <li key={m.id} className={CARD}>
                <button type="button" aria-expanded={open} onClick={() => setOpenId(open ? "" : m.id)} className="grid w-full grid-cols-[auto_minmax(0,1fr)] items-center gap-2 rounded text-left outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
                  {open ? <ChevronDown className="size-4 text-primary" aria-hidden /> : <ChevronRight className="size-4 text-primary" aria-hidden />}
                  <span className="min-w-0 font-display text-base font-semibold text-foreground">{label} <span className="font-normal text-muted-foreground">· {MEETING_STATUS[m.status]}{m.held_on ? ` ${formatDateGB(m.held_on)}` : ""}</span></span>
                </button>
                {open ? <MeetingCard key={m.version} m={m} p={p} w={w} today={today} onOpen={setOpenId} /> : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function MeetingCard({ m, p, w, today, onOpen }: { m: Meeting; p: PersonPerformance; w: Who; today: string; onOpen: (id: string) => void }) {
  const agenda = AGENDAS[m.meeting_type];
  const own = p.actions.filter((a) => a.check_in_id === m.id);
  const forward = carriedForward(p.actions, m.id);
  const goals = activeGoals(p.goals);
  const actionId = useRef<string | null>(null); const nextId = useRef<string | null>(null);
  const [nextDate, setNextDate] = useState(() => suggestNextCheckIn(m.scheduled_for > today ? m.scheduled_for : today));
  const save = usePerfWrite(w, (a: { status: string; held_on: string | null; notes: string }) => saveMeeting(w, { id: m.id, type: m.meeting_type, scheduled_for: m.scheduled_for, status: a.status, held_on: a.held_on, notes: a.notes, version: m.version }), "Conversation saved.");
  const add = usePerfWrite(w, (a: { id: string; description: string; owner: string; due_on: string | null }) => saveMeetingAction(w, { meetingId: m.id, ...a, done: false, version: 0 }), "Action added.", () => { actionId.current = null; });
  const next = usePerfWrite(w, (a: { id: string; date: string }) => saveMeeting(w, { id: a.id, type: "check_in", scheduled_for: a.date, status: "scheduled", held_on: null, notes: "", version: 0 }), "Next check-in scheduled.", () => { nextId.current = null; });
  const upcoming = p.meetings.filter((x) => x.id !== m.id && x.status === "scheduled" && x.scheduled_for >= today).sort((a, b) => a.scheduled_for.localeCompare(b.scheduled_for))[0];
  const q = quarterOf(m.scheduled_for);
  const meetingOf = (a: MeetingAction) => p.meetings.find((x) => x.id === a.check_in_id);
  return (
    <div className="mt-3 space-y-4 border-t border-border pt-3">
      <section aria-label="Suggested agenda">
        <h4 className={H3}>Suggested Agenda · About {agenda.minutes} Minutes</h4>
        <p className={HINT}>Timings and prompts are suggestions; use what helps. Nobody has to share anything personal.</p>
        <ol className="mt-2 space-y-1.5">
          {agenda.steps.map((s, i) => (
            <li key={s.title} className="grid grid-cols-[1.5rem_minmax(0,1fr)_auto] gap-2 text-sm">
              <span className="font-mono text-muted-foreground">{i + 1}.</span>
              <span className="min-w-0"><span className="font-medium text-foreground">{s.title}</span><span className="block text-xs text-muted-foreground">{s.prompts.join(" ")}</span></span>
              <span className="whitespace-nowrap font-mono text-xs text-muted-foreground">{s.minutes} min</span>
            </li>
          ))}
        </ol>
      </section>

      <section aria-label="Preparation" className="rounded-md border border-border p-3">
        <h4 className={H3}>Preparation</h4>
        <p className={`mt-1 ${HINT}`}>Still open from earlier conversations. These are the same actions, not copies.</p>
        {forward.length === 0 ? <p className="mt-1 text-sm text-muted-foreground">No outstanding actions from earlier conversations.</p>
          : <ul aria-label="Brought forward" className="mt-2 space-y-2">{forward.map((a) => <ActionRow key={a.id} a={a} p={p} w={w} today={today} from={meetingOf(a)} />)}</ul>}
        <p className={`mt-3 ${H3}`}>Development objectives</p>
        {goals.length === 0 ? <p className="mt-1 text-sm text-muted-foreground">No live development objectives.</p> : (
          <ul aria-label="Live development objectives" className="mt-1 space-y-1 text-sm">
            {goals.map((g) => <li key={g.id} className="text-foreground">{g.objective} <span className="text-xs text-muted-foreground">· {GOAL_STATUS[g.status]}{g.target_on ? ` · target ${formatDateGB(g.target_on)}` : ""}</span></li>)}
          </ul>
        )}
        {m.meeting_type === "quarterly_review" ? <p className="mt-3 text-sm text-foreground">The reflection, feedback and commitments for Q{q.quarter} {q.year} are written under Quarterly reviews, so they are recorded once.</p> : null}
      </section>

      <form aria-label={`Notes for ${agenda.label} ${formatDateGB(m.scheduled_for)}`} className="space-y-3" onSubmit={(e) => {
        e.preventDefault(); const f = new FormData(e.currentTarget); const status = String(f.get("status") ?? m.status); const held = String(f.get("held_on") ?? "");
        save.mutate({ status, held_on: status === "held" ? (isDateOnly(held) ? held : (m.scheduled_for > today ? today : m.scheduled_for)) : null, notes: String(f.get("notes") ?? "").trim() });
      }}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id={`st-${m.id}`} label="Status">
            <select id={`st-${m.id}`} name="status" className={SELECT} defaultValue={m.status}>{Object.entries(MEETING_STATUS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          </Field>
          <Field id={`ho-${m.id}`} label="Date Held" hint="Used when the status is Held."><Input id={`ho-${m.id}`} name="held_on" type="date" max={today} defaultValue={m.held_on ?? ""} /></Field>
        </div>
        <div className="space-y-1.5">
          <p className="text-sm text-foreground">{recordSharingText(m, p.employee.full_name, p.viewer)}</p>
          <Field id={`no-${m.id}`} label="Shared Notes" hint={NOTES_HINT}><Textarea id={`no-${m.id}`} name="notes" rows={3} maxLength={Math.max(NOTES_MAX, m.notes.length)} defaultValue={m.notes} /></Field>
        </div>
        <Button type="submit" variant="outline" size="sm" disabled={save.isPending}>Save Conversation</Button>
      </form>

      <section aria-label="Agreed actions" className="border-t border-border pt-3">
        <h4 className={H3}>Agreed Actions</h4>
        {own.length === 0 ? <p className={`mt-1 ${HINT}`}>None recorded for this conversation.</p> : <ul aria-label="Actions from this conversation" className="mt-2 space-y-2">{own.map((a) => <ActionRow key={a.id} a={a} p={p} w={w} today={today} />)}</ul>}
        <form aria-label="Add an action" className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_12rem_10rem_auto] sm:items-end" onSubmit={(e) => {
          e.preventDefault(); const form = e.currentTarget; const f = new FormData(form); const description = String(f.get("description") ?? "").trim(); const due = String(f.get("due_on") ?? "");
          if (!description) { toast.error("Say what the action is."); return; }
          actionId.current ??= crypto.randomUUID();
          add.mutate({ id: actionId.current, description, owner: String(f.get("owner") ?? "employee"), due_on: isDateOnly(due) ? due : null }, { onSuccess: () => form.reset() });
        }}>
          <Field id={`ad-${m.id}`} label="Action"><Input id={`ad-${m.id}`} name="description" maxLength={1000} /></Field>
          <Field id={`ao-${m.id}`} label="Who Will Do It">
            <select id={`ao-${m.id}`} name="owner" className={SELECT} defaultValue="employee">
              <option value="employee">{ownerLabel("employee", p.employee.full_name, p.viewer)}</option>
              <option value="manager">{ownerLabel("manager", p.employee.full_name, p.viewer)}</option>
            </select>
          </Field>
          <Field id={`au-${m.id}`} label="Due"><Input id={`au-${m.id}`} name="due_on" type="date" /></Field>
          <Button type="submit" variant="outline" disabled={add.isPending}>Add Action</Button>
        </form>
      </section>

      <section aria-label="Wrap up" className="border-t border-border pt-3">
        <h4 className={H3}>Wrap Up</h4>
        {upcoming ? (
          <p className="mt-1 text-sm text-foreground">Next conversation: {AGENDAS[upcoming.meeting_type].label} on <span className="font-mono">{formatDateGB(upcoming.scheduled_for)}</span>. <button type="button" className="font-semibold text-primary underline-offset-4 hover:underline" onClick={() => onOpen(upcoming.id)}>Open It</button></p>
        ) : (
          <form aria-label="Schedule next check-in" className="mt-2 flex flex-wrap items-end gap-3" onSubmit={(e) => {
            e.preventDefault(); const problem = meetingProblem("check_in", nextDate, today);
            if (problem) { toast.error(problem); return; }
            nextId.current ??= crypto.randomUUID(); next.mutate({ id: nextId.current, date: nextDate });
          }}>
            <Field id={`nx-${m.id}`} label="Next Check-in" hint="Suggested two weeks on; change it to suit."><Input id={`nx-${m.id}`} type="date" className="w-44" value={nextDate} onChange={(e) => setNextDate(e.target.value)} /></Field>
            <Button type="submit" variant="outline" disabled={next.isPending || hasUpcoming(p.meetings, today, m.id)}>Schedule Next Check-in</Button>
          </form>
        )}
      </section>
    </div>
  );
}
