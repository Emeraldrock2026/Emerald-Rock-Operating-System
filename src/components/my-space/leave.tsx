import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { formatDateGB, isDateOnly } from "@/lib/domain/dates";
import { dayLabelGB } from "@/lib/domain/home";
import { LEAVE_PROBLEM_TEXT, leaveActions, leaveBalance, leaveRequestCheck } from "@/lib/domain/my-space";
import { closuresQuery, leaveConflictsQuery } from "@/lib/calendar-data";
import { closedDays } from "@/lib/domain/calendar";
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
  const rpc = async (fn: "withdraw_leave" | "decide_leave" | "cancel_leave" | "request_leave", args: Record<string, unknown>) =>
    sent(await supabase.rpc(fn, { _tenant: v.tenantId, ...args } as never));
  const request = useSpaceWrite(v, () => rpc("request_leave", { _from: from, _to: to, _note: note }), "Leave requested. An Owner/Admin will decide it.", () => { setFrom(""); setTo(""); setNote(""); });
  const withdraw = useSpaceWrite(v, (r: { id: string; version: number }) => rpc("withdraw_leave", { _request: r.id, _version: r.version }), "Request withdrawn.");
  const decide = useSpaceWrite(v, (r: { id: string; version: number; approve: boolean; note: string }) => rpc("decide_leave", { _request: r.id, _approve: r.approve, _note: r.note, _version: r.version }), "Decision recorded.");
  const cancel = useSpaceWrite(v, (r: { id: string; version: number; note: string }) => rpc("cancel_leave", { _request: r.id, _note: r.note, _version: r.version }), "Booked leave cancelled.");
  const addPeriod = useSpaceWrite(v, async (a: { starts_on: string; ends_on: string; entitlement_hours: number; note: string }) =>
    sent(await supabase.from("leave_periods").insert({ ...a, tenant_id: v.tenantId, employee_id: v.employee.id })), "Leave period added.");
  const setHours = useSpaceWrite(v, async (a: { id: string; version: number; entitlement_hours: number }) =>
    checked(await supabase.from("leave_periods").update({ entitlement_hours: a.entitlement_hours }).eq("id", a.id).eq("version", a.version).select("id")), "Entitlement updated.");
  const reason = (what: string) => (window.prompt(`Reason for ${what} (required):`) ?? "").trim();
  const own = patterns.data?.get(v.employee.id) ?? [];

  return (
    <div className="space-y-4">
      <p className="rounded-md border border-border bg-muted/40 p-3 text-sm text-foreground"><span className="font-medium">How leave is counted.</span> Leave is counted in hours from {v.isSelf ? "your" : "this person's"} working pattern on each day requested. Days with no working hours cost nothing. {HOLIDAY_NOTE}</p>
      <Load q={q} what="Annual leave">{({ periods, requests }) => (
        <>
          <LeaveSummaryCard v={v} periods={periods} requests={requests} />
          <section aria-labelledby="lp-h" className={`${CARD} space-y-3`}>
            <h3 id="lp-h" className={H3}>Leave periods and entitlement</h3>
            {periods.length === 0 ? <p className="text-sm text-muted-foreground">No leave period has been set, so no allowance is assumed and leave can't be requested yet.{v.isAdmin ? "" : " Ask an Owner/Admin to set one."}</p> : (
              <ul className="divide-y divide-border">
                {periods.map((p) => {
                  const b = leaveBalance(p, requests);
                  return (
                    <li key={p.id} className="space-y-1 py-3 text-sm" aria-label={`Leave period ${formatDateGB(p.starts_on)} to ${formatDateGB(p.ends_on)}`}>
                      <p className="font-medium text-foreground"><span className="font-mono">{formatDateGB(p.starts_on)}</span> – <span className="font-mono">{formatDateGB(p.ends_on)}</span>{p.note ? <span className="font-normal text-muted-foreground"> · {p.note}</span> : null}</p>
                      <p className="font-mono text-foreground">{b.entitlement} h entitlement − {b.booked} h booked − {b.pending} h pending = <span className={b.remaining < 0 ? "font-semibold text-destructive" : "font-semibold"}>{b.remaining} h remaining</span></p>
                      {v.isAdmin ? (
                        <form key={p.version} className="flex flex-wrap items-end gap-2 pt-1" aria-label="Change entitlement" onSubmit={(e) => { e.preventDefault(); const h = Number(text(new FormData(e.currentTarget), "hours")); if (h >= 0) setHours.mutate({ id: p.id, version: p.version, entitlement_hours: h }); }}>
                          <Field id={`eh-${p.id}`} label="Entitlement (hours)"><Input id={`eh-${p.id}`} name="hours" type="number" min={0} max={5000} step={0.25} defaultValue={p.entitlement_hours} required className="w-32 font-mono" /></Field>
                          <Button type="submit" variant="outline" size="sm" disabled={setHours.isPending}>Update entitlement</Button>
                        </form>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
            {v.isAdmin ? (
              <form className="grid gap-3 border-t border-border pt-3 sm:grid-cols-2 lg:grid-cols-[11rem_11rem_9rem_minmax(0,1fr)_auto] lg:items-end" aria-label="Add leave period" onSubmit={(e) => {
                e.preventDefault(); const f = new FormData(e.currentTarget); const s = text(f, "starts_on"); const en = text(f, "ends_on"); const h = text(f, "hours");
                if (isDateOnly(s) && isDateOnly(en) && en >= s && h !== "" && Number(h) >= 0) { addPeriod.mutate({ starts_on: s, ends_on: en, entitlement_hours: Number(h), note: text(f, "note") }); e.currentTarget.reset(); }
              }}>
                <Field id="lp-s" label="Period starts"><Input id="lp-s" name="starts_on" type="date" required /></Field>
                <Field id="lp-e" label="Period ends"><Input id="lp-e" name="ends_on" type="date" required /></Field>
                <Field id="lp-h2" label="Entitlement (hours)"><Input id="lp-h2" name="hours" type="number" min={0} max={5000} step={0.25} required className="font-mono" /></Field>
                <Field id="lp-n" label="Note (optional)"><Input id="lp-n" name="note" maxLength={1000} /></Field>
                <Button type="submit" disabled={addPeriod.isPending}>Add period</Button>
              </form>
            ) : null}
          </section>

          {v.isSelf && periods.length ? (() => {
            const sick = sicknessClash(sickness.data?.records ?? [], from, to);
            const check = from && to && closures.data ? leaveRequestCheck({ from, to, periods, requests, patterns: own, closed: closedDays(closures.data, from, to) }) : null;
            return (
              <form id="request-leave" className={`${CARD} scroll-mt-24 space-y-3`} aria-label="Request leave" onSubmit={(e) => { e.preventDefault(); if (check && !check.problem && !sick) request.mutate(); }}>
                <h3 className={H3}>Request leave</h3>
                <div className="grid gap-3 sm:grid-cols-[11rem_11rem_minmax(0,1fr)]">
                  <Field id="lr-f" label="First day"><Input id="lr-f" type="date" required value={from} onChange={(e) => { setFrom(e.target.value); if (!to) setTo(e.target.value); }} /></Field>
                  <Field id="lr-t" label="Last day"><Input id="lr-t" type="date" required value={to} onChange={(e) => setTo(e.target.value)} /></Field>
                  <Field id="lr-n" label="Note (optional)"><Input id="lr-n" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
                </div>
                {patterns.error || closures.error ? <p role="alert" className="text-sm text-destructive">Your working hours or the working calendar didn't load, so the request can't be counted here.</p>
                  : !patterns.data || !closures.data ? <p className="text-sm text-muted-foreground">Loading your working hours…</p>
                  : sick ? <p role="alert" className="text-sm text-destructive">Sickness is recorded for {rangeGB(sick.starts_on, sick.ends_on)}. Holiday can't be requested over it: change or cancel that sickness record below first if it is wrong.</p>
                  : check?.problem ? <p role="alert" className="text-sm text-destructive">{LEAVE_PROBLEM_TEXT[check.problem]}{check.problem === "overbooked" ? ` It needs ${check.hours} h.` : ""}</p>
                  : check ? <p role="status" className="text-sm text-foreground">This request is <span className="font-mono font-semibold">{check.hours} h</span>: {check.days.map((d) => `${dayLabelGB(d.date)} ${d.hours} h`).join(", ")}. <span className="font-mono">{check.remainingAfter} h</span> would remain in the period.{check.closed.length ? ` Left out as closure days: ${check.closed.map((d) => `${dayLabelGB(d.date)} (${d.name})`).join(", ")}.` : ""}</p>
                  : <p className={HINT}>Choose dates to see how many hours the request uses.</p>}
                <Button type="submit" disabled={request.isPending || !check || !!check.problem || !!sick || !patterns.data || !closures.data}>{request.isPending ? "Sending…" : "Request leave"}</Button>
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
                        <p className="text-foreground"><span className="font-mono">{formatDateGB(r.starts_on)}</span> – <span className="font-mono">{formatDateGB(r.ends_on)}</span> · <span className="font-mono">{r.hours} h</span> · <span className="font-medium">{STATUS[r.status]}</span></p>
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
                        {can.cancel ? <Button type="button" variant="outline" size="sm" disabled={cancel.isPending} onClick={() => { const n = reason("cancelling this booked leave"); if (n) cancel.mutate({ id: r.id, version: r.version, note: n }); }}>Cancel leave</Button> : null}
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
