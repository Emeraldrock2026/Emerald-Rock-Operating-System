import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { formatDateGB, isDateOnly } from "@/lib/domain/dates";
import { dayLabelGB } from "@/lib/domain/home";
import { LEAVE_PROBLEM_TEXT, leaveActions, leaveBalance, leaveRequestCheck } from "@/lib/domain/my-space";
import { DAY_PART_LABEL, daysText, defaultLeavePeriod, fullDayHours, hoursAsDays, leaveAllowanceProblem, LEAVE_POLICY_NOTES, leaveYearOf, MONTHS, nextOpenLeaveYear, requestPartsText, type DayPart } from "@/lib/domain/leave-days";
import { leaveAllowanceQuery, leaveSetupQuery, requestLeave, saveLeaveAllowance } from "@/lib/leave-data";
import { calendarSettingsQuery, closuresQuery, leaveConflictsQuery } from "@/lib/calendar-data";
import { closedDays, holidayCover } from "@/lib/domain/calendar";
import { leaveQuery } from "@/lib/my-space-data";
import { sicknessQuery } from "@/lib/absence-data";
import { rangeGB, sicknessClash } from "@/lib/domain/absence";
import { LeaveSummaryCard, SicknessSection } from "./sickness";
import { patternsQuery } from "@/lib/people";
import { CARD, checked, Empty, Field, H3, HINT, Load, sent, text, useSpaceWrite, type Viewer } from "./shared";

const STATUS: Record<string, string> = { pending: "Pending", approved: "Booked", declined: "Declined", withdrawn: "Withdrawn", cancelled: "Cancelled" };

export const HOLIDAY_NOTE = "Bank holidays and company shutdowns held in the working calendar are closure days: they cost no leave and are left out of a new request automatically. A bank holiday that hasn't been added to the working calendar is counted like any other working day. Booked leave and recorded sickness block new planned work on those days; a pending request does not.";

export function LeaveSection({ v }: { v: Viewer }) {
  const q = useQuery(leaveQuery(v.tenantId, v.employee.id));
  const patterns = useQuery(patternsQuery(v.tenantId));
  const closures = useQuery(closuresQuery(v.tenantId));
  const conflicts = useQuery(leaveConflictsQuery(v.tenantId));
  const sickness = useQuery(sicknessQuery(v.tenantId, v.employee.id));
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [note, setNote] = useState("");
  const [first, setFirst] = useState<DayPart>("full");
  const [last, setLast] = useState<DayPart>("full");
  const qc = useQueryClient();
  const setup = useQuery(leaveSetupQuery(v.tenantId));
  const calendar = useQuery(calendarSettingsQuery(v.tenantId));
  // Half days and the policy need a database change. Until the database says it is there, requests stay whole days.
  const ready = setup.data?.ready === true;
  const policy = setup.data?.policy;
  const halfDays = ready && policy?.halfDays === true;
  const allowance = useQuery(leaveAllowanceQuery(v.tenantId, v.employee.id, ready));
  const single = from !== "" && from === to;
  // A part that no longer fits the dates is never sent: one day has one part; several days can start PM and end AM.
  const firstPart: DayPart = !halfDays ? "full" : single ? first : first === "pm" ? "pm" : "full";
  const lastPart: DayPart = !halfDays ? "full" : single ? firstPart : last === "am" ? "am" : "full";
  const rpc = async (fn: "withdraw_leave" | "decide_leave" | "cancel_leave", args: Record<string, unknown>) =>
    sent(await supabase.rpc(fn, { _tenant: v.tenantId, ...args } as never));
  const request = useSpaceWrite(v, () => requestLeave(v.tenantId, { from, to, note, first: firstPart, last: lastPart }, halfDays), "Leave requested. An Owner/Admin will decide it.", () => { setFrom(""); setTo(""); setNote(""); setFirst("full"); setLast("full"); });
  const [allowDraft, setAllowDraft] = useState<{ days: string; note: string } | null>(null);
  const saveAllowance = useSpaceWrite(v, (a: { days: number | null; note: string }) => saveLeaveAllowance(v.tenantId, v.employee.id, { ...a, version: allowance.data?.version ?? 0 }),
    "Allowance saved. No existing leave period was changed.", () => { setAllowDraft(null); void qc.invalidateQueries({ queryKey: leaveAllowanceQuery(v.tenantId, v.employee.id, true).queryKey }); });
  const withdraw = useSpaceWrite(v, (r: { id: string; version: number }) => rpc("withdraw_leave", { _request: r.id, _version: r.version }), "Request withdrawn.");
  const decide = useSpaceWrite(v, (r: { id: string; version: number; approve: boolean; note: string }) => rpc("decide_leave", { _request: r.id, _approve: r.approve, _note: r.note, _version: r.version }), "Decision recorded.");
  const cancel = useSpaceWrite(v, (r: { id: string; version: number; note: string }) => rpc("cancel_leave", { _request: r.id, _note: r.note, _version: r.version }), "Booked leave cancelled.");
  const addPeriod = useSpaceWrite(v, async (a: { starts_on: string; ends_on: string; entitlement_hours: number; note: string }) =>
    sent(await supabase.from("leave_periods").insert({ ...a, tenant_id: v.tenantId, employee_id: v.employee.id })), "Leave period added.");
  const setHours = useSpaceWrite(v, async (a: { id: string; version: number; entitlement_hours: number }) =>
    checked(await supabase.from("leave_periods").update({ entitlement_hours: a.entitlement_hours }).eq("id", a.id).eq("version", a.version).select("id")), "Entitlement updated.");
  const reason = (what: string) => (window.prompt(`Reason for ${what} (required):`) ?? "").trim();
  const own = patterns.data?.get(v.employee.id) ?? [];
  // Days are the same hours shown at this person's full working day; nothing is stored in days.
  const dayHours = fullDayHours(own, v.today);
  const asDays = (hours: number) => { const d = hoursAsDays(hours, dayHours); return d === null ? "" : ` (${daysText(d)})`; };
  const [draft, setDraft] = useState({ starts_on: "", ends_on: "", hours: "", note: "" });
  const [suggested, setSuggested] = useState<string | null>(null);

  return (
    <div className="space-y-4">
      <p className="rounded-md border border-border bg-muted/40 p-3 text-sm text-foreground"><span className="font-medium">How leave is counted.</span> Leave is counted in hours from {v.isSelf ? "your" : "this person's"} working pattern on each day requested{dayHours ? `, and shown in days at a full working day of ${dayHours} h` : ""}. Days with no working hours cost nothing. {HOLIDAY_NOTE}</p>
      {setup.error ? <p role="alert" className="rounded-md border border-border bg-muted/40 p-3 text-sm text-destructive">The leave policy didn't load, so half days aren't offered. Full-day requests still work.</p>
        : !setup.data ? null
        : !ready ? <p role="note" className="rounded-md border border-border bg-muted/40 p-3 text-sm text-foreground"><span className="font-medium">Full days only for now.</span> Morning (AM) and afternoon (PM) half days are built but not switched on: they need a database change that is waiting for approval. Until it is applied each requested working day counts as a full day.</p>
        : !halfDays ? <p role="note" className="rounded-md border border-border bg-muted/40 p-3 text-sm text-foreground"><span className="font-medium">Full days only.</span> Half days are switched off in this business's leave policy.</p>
        : <p role="note" className="rounded-md border border-border bg-muted/40 p-3 text-sm text-foreground"><span className="font-medium">Full days and half days.</span> One day can be a full day, a morning (AM) or an afternoon (PM). Several days can start with an afternoon and end with a morning. A half day uses half that day's working hours.</p>}
      <Load q={q} what="Annual leave">{({ periods, requests }) => (
        <>
          <LeaveSummaryCard v={v} periods={periods} requests={requests} dayHours={dayHours} />
          <section aria-labelledby="lp-h" className={`${CARD} space-y-3`}>
            <h3 id="lp-h" className={H3}>Leave Periods And Entitlement</h3>
            {periods.length === 0 ? <p className="text-sm text-muted-foreground">No leave period has been set, so no allowance is assumed and leave can't be requested yet.{v.isAdmin ? "" : " Ask an Owner/Admin to set one."}</p> : (
              <ul className="divide-y divide-border">
                {periods.map((p) => {
                  const b = leaveBalance(p, requests);
                  return (
                    <li key={p.id} className="space-y-1 py-3 text-sm" aria-label={`Leave period ${formatDateGB(p.starts_on)} to ${formatDateGB(p.ends_on)}`}>
                      <p className="font-medium text-foreground"><span className="font-mono">{formatDateGB(p.starts_on)}</span> – <span className="font-mono">{formatDateGB(p.ends_on)}</span>{p.note ? <span className="font-normal text-muted-foreground"> · {p.note}</span> : null}</p>
                      <p className="font-mono text-foreground">{b.entitlement} h{asDays(b.entitlement)} entitlement − {b.booked} h booked − {b.pending} h pending = <span className={b.remaining < 0 ? "font-semibold text-destructive" : "font-semibold"}>{b.remaining} h{asDays(b.remaining)} remaining</span></p>
                      {v.isAdmin ? (
                        <form key={p.version} className="flex flex-wrap items-end gap-2 pt-1" aria-label="Change entitlement" onSubmit={(e) => { e.preventDefault(); const h = Number(text(new FormData(e.currentTarget), "hours")); if (h >= 0) setHours.mutate({ id: p.id, version: p.version, entitlement_hours: h }); }}>
                          <Field id={`eh-${p.id}`} label="Entitlement (Hours)"><Input id={`eh-${p.id}`} name="hours" type="number" min={0} max={5000} step={0.25} defaultValue={p.entitlement_hours} required className="w-32 font-mono" /></Field>
                          <Button type="submit" variant="outline" size="sm" disabled={setHours.isPending}>Update Entitlement</Button>
                        </form>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
            {v.isAdmin ? (
              <div className="space-y-3 border-t border-border pt-3">
                <div className="rounded-md border border-border bg-muted/40 p-3 text-sm text-foreground">
                  {policy ? <p><span className="font-medium">Leave policy: {daysText(policy.fullTimeDays)} for a full-time full year, starting 1 {MONTHS[policy.yearStartMonth - 1]}, plus bank holidays.</span> It is only a starting point for a new period: nothing is added until you press Add Period, and existing periods, entitlements and balances are never changed by it.{ready ? " Change it in Settings → Working Calendar." : " It can be changed once the waiting database change is applied."}</p>
                    : <p className="text-muted-foreground">The leave policy hasn't loaded, so nothing is suggested.</p>}
                  <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-xs text-muted-foreground">{LEAVE_POLICY_NOTES.map((n) => <li key={n}>{n}</li>)}</ul>
                  {ready ? (
                    <div className="mt-2 border-t border-border pt-2" aria-label="This person's own allowance">
                      {allowance.error ? <p role="alert" className="text-xs text-destructive">This person's own allowance didn't load, so it isn't used.</p>
                        : allowance.data ? <p className="text-sm"><span className="font-medium">Own allowance: {daysText(allowance.data.annual_days)} a year.</span> <span className="text-muted-foreground">{allowance.data.note}</span></p>
                        : <p className="text-xs text-muted-foreground">No allowance of their own is recorded, so the policy applies.</p>}
                      {allowDraft ? (() => {
                        const problem = leaveAllowanceProblem(Number(allowDraft.days), allowDraft.note);
                        return (
                          <form className="mt-2 grid gap-2 sm:grid-cols-[8rem_minmax(0,1fr)_auto_auto] sm:items-end" aria-label="Set own allowance" onSubmit={(e) => { e.preventDefault(); if (!problem && allowDraft.days !== "") saveAllowance.mutate({ days: Number(allowDraft.days), note: allowDraft.note.trim() }); }}>
                            <Field id="la-d" label="Days A Year"><Input id="la-d" type="number" min={0} max={60} step={0.5} required className="font-mono" value={allowDraft.days} onChange={(e) => setAllowDraft({ ...allowDraft, days: e.target.value })} /></Field>
                            <Field id="la-n" label="Where The Figure Comes From"><Input id="la-n" maxLength={1000} required value={allowDraft.note} onChange={(e) => setAllowDraft({ ...allowDraft, note: e.target.value })} /></Field>
                            <Button type="submit" size="sm" disabled={saveAllowance.isPending || !!problem || allowDraft.days === ""}>Save Allowance</Button>
                            <Button type="button" variant="outline" size="sm" onClick={() => setAllowDraft(null)}>Cancel</Button>
                            {allowDraft.days !== "" && problem ? <p role="alert" className="text-xs text-destructive sm:col-span-4">{problem}</p> : null}
                          </form>
                        );
                      })() : (
                        <div className="mt-2 flex flex-wrap gap-2">
                          <Button type="button" variant="outline" size="sm" disabled={!!allowance.error || allowance.isLoading} onClick={() => setAllowDraft({ days: allowance.data ? String(allowance.data.annual_days) : "", note: allowance.data?.note ?? "" })}>{allowance.data ? "Change Own Allowance" : "Set Own Allowance"}</Button>
                          {allowance.data ? <Button type="button" variant="outline" size="sm" disabled={saveAllowance.isPending} onClick={() => window.confirm("Remove this person's own allowance? The policy will apply to new periods. Existing periods are not changed.") && saveAllowance.mutate({ days: null, note: "" })}>Remove Own Allowance</Button> : null}
                        </div>
                      )}
                    </div>
                  ) : setup.data ? <p className="mt-2 border-t border-border pt-2 text-xs text-muted-foreground">A person's own allowance can't be recorded yet: it needs the waiting database change. Enter the agreed hours on the period instead.</p> : null}
                  <Button type="button" variant="outline" size="sm" className="mt-2" disabled={!policy || (ready && (allowance.isLoading || !!allowance.error))} onClick={() => {
                    if (!policy) return;
                    const d = defaultLeavePeriod(nextOpenLeaveYear(leaveYearOf(policy, v.today), periods, policy), own, policy, ready ? allowance.data?.annual_days ?? null : null);
                    setDraft((f) => ({ ...f, starts_on: d.starts_on, ends_on: d.ends_on, hours: d.entitlement_hours === null ? "" : String(d.entitlement_hours) }));
                    setSuggested(d.reason === "ok" ? `Filled in ${d.days} days at ${d.dayHours} h a day = ${d.entitlement_hours} h. Check it against the contract before adding.`
                      : d.reason === "allowance" ? `Filled in this person's own allowance: ${d.days} days at ${d.dayHours} h a day = ${d.entitlement_hours} h. It is not pro-rated.`
                      : d.reason === "pro_rata" ? `Part time: filled in ${policy.fullTimeDays / 5} weeks of this person's working week = ${d.entitlement_hours} h (${d.days} days at ${d.dayHours} h), rounded up to the quarter hour. Check it against the contract before adding.`
                      : "Dates filled in. No working hours are set for this person, so no hours are suggested: enter the agreed entitlement.");
                  }}>Use Standard Allowance</Button>
                  {suggested ? <p role="status" className="mt-2 text-xs text-foreground">{suggested}</p> : null}
                </div>
                <form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[11rem_11rem_9rem_minmax(0,1fr)_auto] lg:items-end" aria-label="Add leave period" onSubmit={(e) => {
                  e.preventDefault(); const { starts_on: st, ends_on: en, hours: h, note: n } = draft;
                  if (isDateOnly(st) && isDateOnly(en) && en >= st && h !== "" && Number(h) >= 0) { addPeriod.mutate({ starts_on: st, ends_on: en, entitlement_hours: Number(h), note: n.trim() }); setDraft({ starts_on: "", ends_on: "", hours: "", note: "" }); setSuggested(null); }
                }}>
                  <Field id="lp-s" label="Period Starts"><Input id="lp-s" name="starts_on" type="date" required value={draft.starts_on} onChange={(e) => setDraft((f) => ({ ...f, starts_on: e.target.value }))} /></Field>
                  <Field id="lp-e" label="Period Ends"><Input id="lp-e" name="ends_on" type="date" required value={draft.ends_on} onChange={(e) => setDraft((f) => ({ ...f, ends_on: e.target.value }))} /></Field>
                  <Field id="lp-h2" label="Entitlement (Hours)"><Input id="lp-h2" name="hours" type="number" min={0} max={5000} step={0.25} required className="font-mono" value={draft.hours} onChange={(e) => setDraft((f) => ({ ...f, hours: e.target.value }))} /></Field>
                  <Field id="lp-n" label="Note (Optional)"><Input id="lp-n" name="note" maxLength={1000} value={draft.note} onChange={(e) => setDraft((f) => ({ ...f, note: e.target.value }))} /></Field>
                  <Button type="submit" disabled={addPeriod.isPending}>Add Period</Button>
                </form>
              </div>
            ) : null}
          </section>

          {v.isSelf && periods.length ? (() => {
            const sick = sicknessClash(sickness.data?.records ?? [], from, to);
            const check = from && to && closures.data ? leaveRequestCheck({ from, to, periods, requests, patterns: own, closed: closedDays(closures.data, from, to), first: firstPart, last: lastPart }) : null;
            const cover = from && to && calendar.data !== undefined ? holidayCover(calendar.data, to, from) : null;
            return (
              <form id="request-leave" className={`${CARD} scroll-mt-24 space-y-3`} aria-label="Request leave" onSubmit={(e) => { e.preventDefault(); if (check && !check.problem && !sick && (!ready || cover?.state === "covered")) request.mutate(); }}>
                <h3 className={H3}>Request Leave</h3>
                <div className="grid gap-3 sm:grid-cols-[11rem_11rem_minmax(0,1fr)]">
                  <Field id="lr-f" label="First Day"><Input id="lr-f" type="date" required value={from} onChange={(e) => { setFrom(e.target.value); if (!to) setTo(e.target.value); }} /></Field>
                  <Field id="lr-t" label="Last Day"><Input id="lr-t" type="date" required value={to} onChange={(e) => setTo(e.target.value)} /></Field>
                  <Field id="lr-n" label="Note (Optional)"><Input id="lr-n" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
                </div>
                {halfDays && from && to && to >= from ? (
                  <div className="grid gap-3 sm:grid-cols-[14rem_14rem]">
                    {single ? (
                      <Field id="lr-p" label="Part Of Day"><Select value={firstPart} onValueChange={(x) => setFirst(x as DayPart)}><SelectTrigger id="lr-p"><SelectValue /></SelectTrigger><SelectContent>{(["full", "am", "pm"] as const).map((k) => <SelectItem key={k} value={k}>{DAY_PART_LABEL[k]}</SelectItem>)}</SelectContent></Select></Field>
                    ) : <>
                      <Field id="lr-p1" label="First Day Is"><Select value={firstPart} onValueChange={(x) => setFirst(x as DayPart)}><SelectTrigger id="lr-p1"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="full">{DAY_PART_LABEL.full}</SelectItem><SelectItem value="pm">Afternoon Only (PM)</SelectItem></SelectContent></Select></Field>
                      <Field id="lr-p2" label="Last Day Is"><Select value={lastPart} onValueChange={(x) => setLast(x as DayPart)}><SelectTrigger id="lr-p2"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="full">{DAY_PART_LABEL.full}</SelectItem><SelectItem value="am">Morning Only (AM)</SelectItem></SelectContent></Select></Field>
                    </>}
                  </div>
                ) : null}
                {patterns.error || closures.error ? <p role="alert" className="text-sm text-destructive">Your working hours or the working calendar didn't load, so the request can't be counted here.</p>
                  : !patterns.data || !closures.data ? <p className="text-sm text-muted-foreground">Loading your working hours…</p>
                  : sick ? <p role="alert" className="text-sm text-destructive">Sickness is recorded for {rangeGB(sick.starts_on, sick.ends_on)}. Holiday can't be requested over it: change or cancel that sickness record below first if it is wrong.</p>
                  : check?.problem ? <p role="alert" className="text-sm text-destructive">{LEAVE_PROBLEM_TEXT[check.problem]}{check.problem === "overbooked" ? ` It needs ${check.hours} h.` : ""}</p>
                  : check ? <p role="status" className="text-sm text-foreground">This request is <span className="font-mono font-semibold">{check.hours} h</span> ({daysText(check.dayCount)}): {check.days.map((d) => `${dayLabelGB(d.date)}${d.part === "am" ? " morning" : d.part === "pm" ? " afternoon" : ""} ${d.hours} h`).join(", ")}. <span className="font-mono">{check.remainingAfter} h{check.remainingAfter === null ? "" : asDays(check.remainingAfter)}</span> would remain in the period.{check.closed.length ? ` Left out as closure days: ${check.closed.map((d) => `${dayLabelGB(d.date)} (${d.name})`).join(", ")}.` : ""}</p>
                  : <p className={HINT}>Choose dates to see how many hours the request uses.</p>}
                {check && !check.problem && cover?.state === "beyond" ? <p role="note" className="text-xs font-medium text-warning-foreground">Bank holidays are only known up to {formatDateGB(cover.knownTo)}. {ready ? "Import the official England and Wales calendar covering these dates before requesting leave. Unknown years are never assumed." : "Later dates are counted as ordinary working days for now. The prepared leave change will refuse dates without coverage once applied."}</p> : null}
                {check && !check.problem && cover?.state === "not_imported" ? <p role="note" className="text-xs font-medium text-warning-foreground">{ready ? "The official England and Wales bank holidays covering these dates must be imported before leave can be requested." : "Bank holidays haven't been added to the working calendar, so any bank holiday in these dates is counted as an ordinary working day."} An Owner/Admin can add them in Settings → Working Calendar.</p> : null}
                <Button type="submit" disabled={request.isPending || (ready && cover?.state !== "covered") || !check || !!check.problem || !!sick || !patterns.data || !closures.data}>{request.isPending ? "Sending…" : "Request Leave"}</Button>
              </form>
            );
          })() : null}

          <section aria-labelledby="lr-h" className={CARD}>
            <h3 id="lr-h" className={H3}>Requests</h3>
            {requests.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">No leave has been requested.</p> : (
              <ul className="mt-2 divide-y divide-border">
                {requests.map((r) => {
                  const can = leaveActions(r.status, v);
                  const flagged = (conflicts.data ?? []).filter((c) => c.request_id === r.id);
                  return (
                    <li key={r.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 py-2.5 text-sm">
                      <div className="min-w-0">
                        <p className="text-foreground"><span className="font-mono">{formatDateGB(r.starts_on)}</span> – <span className="font-mono">{formatDateGB(r.ends_on)}</span> · <span className="font-mono">{r.hours} h{asDays(r.hours)}</span> · {requestPartsText(r)} · <span className="font-medium">{STATUS[r.status]}</span></p>
                        {r.note ? <p className="break-words text-xs text-muted-foreground">Note: {r.note}</p> : null}
                        {r.decision_note ? <p className="break-words text-xs text-muted-foreground">Reason: {r.decision_note}</p> : null}
                        {flagged.length ? <p role="status" className="text-xs font-medium text-warning-foreground">Counts {Math.round(flagged.reduce((n, c) => n + c.hours, 0) * 100) / 100} h on {flagged.map((c) => `${dayLabelGB(c.day)} (${c.closure})`).join(", ")}, now a closure day. Nothing has been changed; an Owner/Admin can take it out in Settings → Working calendar.</p> : null}
                        {v.isAdmin && v.isSelf && r.status === "pending" ? <p className={HINT}>Another Owner/Admin must decide your own leave.</p> : null}
                      </div>
                      <div className="flex shrink-0 flex-wrap justify-end gap-1">
                        {can.withdraw ? <Button type="button" variant="outline" size="sm" disabled={withdraw.isPending} onClick={() => window.confirm("Withdraw this leave request?") && withdraw.mutate({ id: r.id, version: r.version })}>Withdraw</Button> : null}
                        {can.decide ? <>
                          <Button type="button" size="sm" disabled={decide.isPending} onClick={() => decide.mutate({ id: r.id, version: r.version, approve: true, note: "" })}>Approve</Button>
                          <Button type="button" variant="outline" size="sm" disabled={decide.isPending} onClick={() => { const n = reason("declining"); if (n) decide.mutate({ id: r.id, version: r.version, approve: false, note: n }); }}>Decline</Button>
                        </> : null}
                        {can.cancel ? <Button type="button" variant="outline" size="sm" disabled={cancel.isPending} onClick={() => { const n = reason("cancelling this booked leave"); if (n) cancel.mutate({ id: r.id, version: r.version, note: n }); }}>Cancel Leave</Button> : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
          <SicknessSection v={v} requests={requests} />
          {periods.length === 0 && requests.length === 0 && !v.isAdmin ? <Empty>Nothing to show until a leave period is set.</Empty> : null}
        </>
      )}</Load>
    </div>
  );
}
