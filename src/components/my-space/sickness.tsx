import { daysText, hoursAsDays } from "@/lib/domain/leave-days";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowRight, CalendarDays } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cancelSickness, changeSickness, recordSickness, sicknessQuery } from "@/lib/absence-data";
import { approvalSummaryQuery } from "@/lib/approvals-data";
import { checkSickness, leaveSummary, rangeGB, sicknessEventText, sicknessProblemText, type SicknessRecord } from "@/lib/domain/absence";
import { formatDateGB, formatTimestamp } from "@/lib/domain/dates";
import type { LeavePeriod, LeaveRequest } from "@/lib/domain/my-space";
import { CARD, Field, H3, HINT, Load, useSpaceWrite, type Viewer } from "./shared";

const LINK = "inline-flex items-center gap-1 rounded font-display text-sm font-semibold text-primary underline-offset-4 outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-ring";

/** Entitlement, booked, pending and remaining for the period covering today, with the ways on from here. Nothing is assumed without a period. */
export function LeaveSummaryCard({ v, periods, requests, dayHours = null }: { v: Viewer; periods: readonly LeavePeriod[]; requests: readonly LeaveRequest[]; dayHours?: number | null }) {
  const approvals = useQuery({ ...approvalSummaryQuery(v.tenantId), enabled: v.isSelf });
  const s = leaveSummary(periods, requests, v.today);
  const shown = s.current ?? s.next;
  const days = (hours: number) => hoursAsDays(hours, dayHours);
  const figure = (label: string, hours: number, strong = false) => (
    <div className="rounded-md border border-border bg-background p-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={`font-mono text-xl ${strong ? "font-bold" : "font-semibold"} ${hours < 0 ? "text-destructive" : "text-foreground"}`}>{hours} h</dd>
      {days(hours) === null ? null : <dd className="font-mono text-xs text-muted-foreground">{daysText(days(hours) ?? 0)}</dd>}
    </div>
  );
  return (
    <section aria-labelledby="ls-h" className={`${CARD} space-y-3`}>
      <h3 id="ls-h" className={H3}>Holiday Allowance</h3>
      {shown ? (
        <>
          <p className="text-sm text-muted-foreground">{s.current ? "Current leave period" : "No leave period covers today. Next leave period"}: <span className="font-mono text-foreground">{formatDateGB(shown.period.starts_on)} – {formatDateGB(shown.period.ends_on)}</span>. Figures are in hours, as set by an Owner/Admin{dayHours ? `, with days at a full working day of ${dayHours} h` : ""}.</p>
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {figure("Entitlement", shown.balance.entitlement)}
            {figure("Approved", shown.balance.booked)}
            {figure("Pending", shown.balance.pending)}
            {figure("Remaining", shown.balance.remaining, true)}
          </dl>
          <p className={HINT}>Remaining = entitlement − approved − pending. A pending request holds its hours until it is decided but doesn't block planned work. Sickness is never taken from this allowance.</p>
        </>
      ) : <p className="text-sm text-muted-foreground">No leave period covers today or is coming up, so no allowance is shown or assumed.{v.isAdmin ? " Add a period below." : " Ask an Owner/Admin to set one."}</p>}
      <p className="flex flex-wrap gap-x-5 gap-y-2">
        {v.isSelf && periods.length ? <a href="#request-leave" className={LINK}>Request Leave <ArrowRight className="size-4" aria-hidden /></a> : null}
        <a href="#sickness" className={LINK}>{v.isSelf ? "Report Sickness" : "Record Sickness"} <ArrowRight className="size-4" aria-hidden /></a>
        <Link to="/t/$tenantId/people/absence" params={{ tenantId: v.tenantId }} className={LINK}><CalendarDays className="size-4" aria-hidden /> Leave &amp; absence calendar</Link>
        {v.isSelf && approvals.data?.approver ? <Link to="/t/$tenantId/approvals" params={{ tenantId: v.tenantId }} className={LINK}>Leave Approvals{approvals.data.leave ? ` (${approvals.data.leave} Waiting)` : ""} <ArrowRight className="size-4" aria-hidden /></Link> : null}
      </p>
    </section>
  );
}

/** Full-day sickness: first and last day only. Recorded at once by the person or an Owner/Admin, never taken from holiday, no reason kept. */
export function SicknessSection({ v, requests }: { v: Viewer; requests: readonly LeaveRequest[] }) {
  const q = useQuery(sicknessQuery(v.tenantId, v.employee.id));
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [edit, setEdit] = useState<{ id: string; version: number; from: string; to: string } | null>(null);
  // One id per attempt at these dates, so a retry after a lost reply can't record the same sickness twice.
  const requestId = useRef<string | null>(null);
  const record = useSpaceWrite(v, () => { requestId.current ??= crypto.randomUUID(); return recordSickness(v.tenantId, v.employee.id, from, to, requestId.current); },
    "Sickness recorded. Those days now show as unavailable in the plan.", () => { requestId.current = null; setFrom(""); setTo(""); });
  const change = useSpaceWrite(v, (e: { id: string; version: number; from: string; to: string }) => changeSickness(v.tenantId, e.id, e.from, e.to, e.version), "Sickness dates changed.", () => setEdit(null));
  const cancel = useSpaceWrite(v, (r: SicknessRecord) => cancelSickness(v.tenantId, r.id, r.version), "Sickness record cancelled. Those days are available again.");
  const who = v.isSelf ? "you" : v.employee.full_name;

  return (
    <section id="sickness" aria-labelledby="sk-h" className={`${CARD} scroll-mt-24 space-y-3`}>
      <h3 id="sk-h" className={H3}>Sickness</h3>
      <p className="text-sm text-muted-foreground">Give the first and last full day {v.isSelf ? "you were" : "this person was"} off sick. It is recorded straight away, needs no approval and is never taken from holiday. No reason or medical detail is asked for or kept; only {v.isSelf ? "you" : "the person"} and Owner/Admins can see it. Everyone else sees the days only as unavailable.</p>
      <Load q={q} what="Sickness">{({ records, events }) => {
        const check = from && to ? checkSickness({ from, to, today: v.today, records, requests }) : null;
        const editCheck = edit ? checkSickness({ from: edit.from, to: edit.to, today: v.today, records, requests, except: edit.id }) : null;
        return (
          <>
            {v.employee.active ? (
              <form className="space-y-3 border-b border-border pb-4" aria-label={v.isSelf ? "Report sickness" : "Record sickness"} onSubmit={(e) => { e.preventDefault(); if (check && !check.problem) record.mutate(); }}>
                <div className="grid gap-3 sm:grid-cols-[11rem_11rem_auto] sm:items-end">
                  <Field id="sk-f" label="First Day Off Sick"><Input id="sk-f" type="date" required value={from} onChange={(e) => { requestId.current = null; setFrom(e.target.value); if (!to) setTo(e.target.value); }} /></Field>
                  <Field id="sk-t" label="Last Day Off Sick"><Input id="sk-t" type="date" required value={to} onChange={(e) => { requestId.current = null; setTo(e.target.value); }} /></Field>
                  <Button type="submit" disabled={record.isPending || !check || !!check.problem}>{record.isPending ? "Saving…" : v.isSelf ? "Report Sickness" : "Record Sickness"}</Button>
                </div>
                {check?.problem ? <p role="alert" className="text-sm text-destructive">{sicknessProblemText(check, v.isSelf)}</p>
                  : check ? <p role="status" className="text-sm text-foreground">This records {who} as off sick for {rangeGB(from, to)}. Work already planned on those days is kept and flagged as a clash for whoever manages the plan.</p>
                  : <p className={HINT}>If the last day isn't known yet, give today and extend the record later.</p>}
              </form>
            ) : <p className={HINT}>This person is inactive, so new sickness can't be recorded.</p>}

            {records.length === 0 ? <p className="text-sm text-muted-foreground">No sickness has been recorded.</p> : (
              <ul className="divide-y divide-border" aria-label="Sickness records">
                {records.map((r) => (
                  <li key={r.id} className="space-y-2 py-2.5 text-sm">
                    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                      <p className={r.status === "cancelled" ? "text-muted-foreground" : "text-foreground"}>
                        <span className="font-mono">{rangeGB(r.starts_on, r.ends_on)}</span> · <span className="font-medium">{r.status === "cancelled" ? "Cancelled" : "Recorded"}</span>
                        <span className="block text-xs text-muted-foreground">{r.recorded_for_self ? (v.isSelf ? "Reported by you" : "Reported by the person") : "Recorded by an Owner/Admin"}</span>
                      </p>
                      {r.status === "recorded" ? (
                        <div className="flex shrink-0 flex-wrap justify-end gap-1">
                          <Button type="button" variant="outline" size="sm" onClick={() => setEdit(edit?.id === r.id ? null : { id: r.id, version: r.version, from: r.starts_on, to: r.ends_on })}>Change Dates</Button>
                          <Button type="button" variant="outline" size="sm" disabled={cancel.isPending} onClick={() => window.confirm("Cancel this sickness record? The days become available again and the record stays in the history.") && cancel.mutate(r)}>Cancel Record</Button>
                        </div>
                      ) : null}
                    </div>
                    {edit?.id === r.id ? (
                      <form className="space-y-2 rounded-md border border-border bg-muted/40 p-3" aria-label="Change sickness dates" onSubmit={(e) => { e.preventDefault(); if (editCheck && !editCheck.problem) change.mutate(edit); }}>
                        <div className="grid gap-3 sm:grid-cols-[11rem_11rem_auto_auto] sm:items-end">
                          <Field id={`ske-f-${r.id}`} label="First Day Off Sick"><Input id={`ske-f-${r.id}`} type="date" required value={edit.from} onChange={(e) => setEdit({ ...edit, from: e.target.value })} /></Field>
                          <Field id={`ske-t-${r.id}`} label="Last Day Off Sick"><Input id={`ske-t-${r.id}`} type="date" required value={edit.to} onChange={(e) => setEdit({ ...edit, to: e.target.value })} /></Field>
                          <Button type="submit" size="sm" disabled={change.isPending || !!editCheck?.problem || (edit.from === r.starts_on && edit.to === r.ends_on)}>{change.isPending ? "Saving…" : "Save Dates"}</Button>
                          <Button type="button" variant="outline" size="sm" onClick={() => setEdit(null)}>Close</Button>
                        </div>
                        {editCheck?.problem ? <p role="alert" className="text-sm text-destructive">{sicknessProblemText(editCheck, v.isSelf)}</p> : <p className={HINT}>Extend or correct the dates. The earlier dates stay in the history.</p>}
                      </form>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
            {events.length ? (
              <details className="text-sm">
                <summary className="cursor-pointer font-medium text-foreground">History ({events.length})</summary>
                <ul className="mt-2 space-y-1 text-xs text-muted-foreground" aria-label="Sickness history">
                  {events.map((e) => <li key={e.id}><span className="font-mono">{e.created_at ? formatTimestamp(e.created_at, "Europe/London") : ""}</span> · {sicknessEventText(e)}</li>)}
                </ul>
              </details>
            ) : null}
          </>
        );
      }}</Load>
    </section>
  );
}
