import { useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cancelSickness, changeSickness, recordSickness, sicknessQuery } from "@/lib/absence-data";
import { checkSickness, rangeGB, sicknessEventText, sicknessProblemText, type SicknessRecord } from "@/lib/domain/absence";
import { formatDateGB, formatTimestamp } from "@/lib/domain/dates";
import type { LeaveRequest } from "@/lib/domain/my-space";
import { CARD, Field, H3, HINT, Load, useSpaceWrite, type Viewer } from "./shared";

/** HR-only sickness history and corrections; no self-service form. The database rechecks every write. */
export function SicknessSection({ v, requests }: { v: Viewer; requests: readonly LeaveRequest[] }) {
  const q = useQuery({ ...sicknessQuery(v.tenantId, v.employee.id), enabled: v.isAdmin && !v.isSelf });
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

  if (v.isSelf || !v.isAdmin) return <p className="text-sm">Unwell? Contact your line manager directly. They record sickness for you.</p>;
  return (
    <section id="sickness" aria-labelledby="sk-h" className={`${CARD} scroll-mt-24 space-y-3`}>
      <h3 id="sk-h" className={H3}>Sickness</h3>
      <p className="text-sm text-muted-foreground">Give the first and last full day {v.isSelf ? "you were" : "this person was"} off sick. It is recorded straight away, needs no approval and is never taken from holiday. No reason or medical detail is asked for or kept; only the person and authorised HR can see the history. Everyone else sees the days only as unavailable.</p>
      <Load q={q} what="Sickness">{({ records, events }) => {
        const check = from && to ? checkSickness({ from, to, today: v.today, records, requests }) : null;
        const editCheck = edit ? checkSickness({ from: edit.from, to: edit.to, today: v.today, records, requests, except: edit.id }) : null;
        return (
          <>
            {v.employee.active ? (
              <form className="space-y-3 border-b border-border pb-4" aria-label={"Record sickness"} onSubmit={(e) => { e.preventDefault(); if (check && !check.problem) record.mutate(); }}>
                <div className="grid gap-3 sm:grid-cols-[11rem_11rem_auto] sm:items-end">
                  <Field id="sk-f" label="First Day Off Sick"><Input id="sk-f" type="date" required value={from} onChange={(e) => { requestId.current = null; setFrom(e.target.value); if (!to) setTo(e.target.value); }} /></Field>
                  <Field id="sk-t" label="Last Day Off Sick"><Input id="sk-t" type="date" required value={to} onChange={(e) => { requestId.current = null; setTo(e.target.value); }} /></Field>
                  <Button type="submit" disabled={record.isPending || !check || !!check.problem}>{record.isPending ? "Saving…" : "Record Sickness"}</Button>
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
