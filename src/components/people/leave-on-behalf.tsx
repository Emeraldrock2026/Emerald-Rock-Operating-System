import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { friendlyError } from "@/lib/db-errors";
import { formatDateGB } from "@/lib/domain/dates";
import { LEAVE_TYPES, STATUS, type LeaveType } from "@/lib/domain/leave-native";
import { leaveReportsQuery, leaveRpc } from "@/lib/leave-native-data";

export function LeaveOnBehalf({ tenantId, only }: { tenantId: string; only?: string }) {
  const q = useQuery(leaveReportsQuery(tenantId)); const qc = useQueryClient();
  const [person, setPerson] = useState(only ?? ""); const [type, setType] = useState<LeaveType>("annual"); const [from, setFrom] = useState(""); const [to, setTo] = useState(""); const id = useRef<string | null>(null); const [first, setFirst] = useState("full"); const [last, setLast] = useState("full");
  const refresh = () => qc.invalidateQueries({ queryKey: ["tenant", tenantId] });
  const save = useMutation({ mutationFn: () => { id.current ??= crypto.randomUUID(); return leaveRpc("leave_book", { _tenant: tenantId, _employee: person, _type: type, _from: from, _to: to, _first: type === "sick" ? "full" : from === to ? first : first === "pm" ? "pm" : "full", _last: type === "sick" ? "full" : from === to ? first : last === "am" ? "am" : "full", _note: "", _request: id.current }); }, onSuccess: () => { toast.success("Absence recorded on their behalf."); setFrom(""); setTo(""); id.current = null; void refresh(); }, onError: (e) => toast.error(friendlyError(e)) });
  const cancel = useMutation({ mutationFn: ({ r, note }: { r: NonNullable<typeof q.data>["records"][number]; note: string }) => leaveRpc(r.kind === "sickness" ? "cancel_sickness" : "cancel_leave", { _tenant: tenantId, ...(r.kind === "sickness" ? { _absence: r.id } : { _request: r.id, _note: note }), _version: r.version }), onSuccess: () => { toast.success("Record cancelled; history is retained."); void refresh(); }, onError: (e) => toast.error(friendlyError(e)) });
  const people = q.data?.people.filter((p) => !only || p.id === only) ?? [];
  if (q.error) return <p role="alert">On-behalf leave could not be read.</p>;
  if (!people.length) return null;
  return <section aria-label="Record leave on behalf" className="rounded-lg border border-border bg-card p-4 space-y-3"><h3 className="font-display text-lg font-semibold">Record Leave On Their Behalf</h3><p className="text-sm text-muted-foreground">For your direct reports{q.data?.admin ? " or people you support as an Owner/Admin" : ""}. Discuss it first and seek HR advice for statutory or contractual matters. It records a known absence, not an assessment of pay or eligibility. Only Annual debits annual leave. No diagnosis or sensitive message is kept.</p>
    <form className="grid gap-3 sm:grid-cols-2" aria-label="Record an absence" onSubmit={(e) => { e.preventDefault(); if (window.confirm(`Record ${LEAVE_TYPES[type]} for ${people.find((p) => p.id === person)?.full_name ?? "this person"}, ${formatDateGB(from)} to ${formatDateGB(to)}? The server rechecks dates, overlaps and annual/birthday entitlement. It will be booked immediately.`)) save.mutate(); }}>
      <label className="text-sm">Person<Select value={person} onValueChange={(x) => { setPerson(x); id.current = null; }}><SelectTrigger aria-label="Person"><SelectValue placeholder="Choose a direct report" /></SelectTrigger><SelectContent>{people.map((p) => <SelectItem key={p.id} value={p.id}>{p.full_name}</SelectItem>)}</SelectContent></Select></label>
      <label className="text-sm">Leave Type<Select value={type} onValueChange={(x) => { setType(x as LeaveType); id.current = null; }}><SelectTrigger aria-label="Leave Type"><SelectValue /></SelectTrigger><SelectContent>{Object.entries(LEAVE_TYPES).map(([key,label]) => <SelectItem key={key} value={key}>{label}</SelectItem>)}</SelectContent></Select></label>
      <label className="text-sm">From<Input aria-label="Record From" type="date" required value={from} onChange={(e) => { setFrom(e.target.value); if (!to) setTo(e.target.value); id.current = null; }} /></label><label className="text-sm">To<Input aria-label="Record To" type="date" required value={to} onChange={(e) => { setTo(e.target.value); id.current = null; }} /></label>
      {type !== "sick" ? <>
      <label className="text-sm">{from === to ? "Part Of Day" : "First Day Is"}<Select value={first} onValueChange={(x) => { setFirst(x); id.current=null; }}><SelectTrigger aria-label="Record First Part"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="full">Full Day</SelectItem>{from === to ? <SelectItem value="am">Morning (AM)</SelectItem> : null}<SelectItem value="pm">Afternoon (PM)</SelectItem></SelectContent></Select></label>
      {from !== to ? <label className="text-sm">Last Day Is<Select value={last} onValueChange={(x) => { setLast(x); id.current=null; }}><SelectTrigger aria-label="Record Last Part"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="full">Full Day</SelectItem><SelectItem value="am">Morning (AM)</SelectItem></SelectContent></Select></label> : null}
      </> : null}
      <Button disabled={save.isPending || !person || !from || !to || from > to}>Confirm And Record</Button>
    </form>
    <details><summary className="cursor-pointer text-sm font-medium">Recently Recorded By You{q.data?.admin ? " / HR" : ""}</summary><ul className="divide-y divide-border">{q.data?.records.filter((r) => !only || r.employee_id === only).map((r) => <li key={r.id} className="py-3 text-sm">{q.data!.people.find((p) => p.id === r.employee_id)?.full_name} · {LEAVE_TYPES[r.type as LeaveType] ?? "Absence"} · {formatDateGB(r.starts_on)} to {formatDateGB(r.ends_on)} · {r.days === null ? "" : `${r.days} days · `}{STATUS[r.status as keyof typeof STATUS] ?? r.status}{["approved", "recorded"].includes(r.status) ? <Button variant="outline" size="sm" className="ml-2" disabled={cancel.isPending} onClick={() => { const note = window.prompt("Reason for cancelling (required, no sensitive detail):")?.trim(); if (note) cancel.mutate({ r, note }); }}>Cancel Record</Button> : null}</li>)}</ul></details>
  </section>;
}
