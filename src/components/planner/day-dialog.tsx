import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DAY_LABELS } from "@/lib/people";
import { needsOverAllocationConfirmation, roundHours } from "@/lib/domain/capacity";
import { formatDateGB, weekdayIndex, type DateOnly } from "@/lib/domain/dates";
import { allocationWarnings, canReceiveAllocations, parseAllocationHours } from "@/lib/domain/planner";
import { fillHours, formatPlanHours, INTERNAL_ACTIVITIES, parsePick, pickKey, type Pick, type PlanDay, type PlanEntry } from "@/lib/domain/planner-view";
import type { ProjectStatus } from "@/lib/domain/projects";
import { friendlyError, StaleRecordError } from "@/lib/db-errors";
import { cn } from "@/lib/utils";
import { BookingImpactPanel } from "./booking-impact";
import type { LookOf } from "./planner-board";

type P = { id: string; reference: string; name: string; status: ProjectStatus; start_date: string; planned_finish_date: string };

/**
 * One person's day: what is booked, and for people who manage the plan a form to add, split, edit or remove work.
 * A dragged or selected chip only fills the form in. Nothing is saved, replaced or removed without a deliberate click,
 * and the database applies the same closure, leave, inactive-person and project-status rules whatever this screen does.
 */
export function DayDialog(props: {
  tenantId: string; manage: boolean; /** True only for an Owner/Admin with Commercial on: shows what a booking costs and is worth. */ finance?: boolean; employee: { id: string; full_name: string; active: boolean };
  date: DateOnly; day: PlanDay; entries: PlanEntry[]; projects: P[]; lookOf: LookOf; preset?: Pick;
  onClose: () => void; onChanged: () => void;
}) {
  const { tenantId, manage, employee, date, day, entries, lookOf } = props;
  const block = day.block;
  const canAdd = manage && !block && employee.active;
  const allocatable = props.projects.filter((p) => canReceiveAllocations(p.status));
  const presetOk = props.preset && (props.preset.kind === "internal" || allocatable.some((p) => p.id === props.preset!.ref)) ? props.preset : undefined;
  const [editing, setEditing] = useState<PlanEntry | "new" | null>(canAdd && presetOk ? "new" : null);
  const [target, setTarget] = useState(presetOk ? pickKey(presetOk) : "");
  const [hours, setHours] = useState(() => (presetOk ? String(fillHours(day.free) ?? "") : ""));
  const [note, setNote] = useState("");

  const existing = editing && editing !== "new" ? editing : null;
  const others = entries.filter((e) => e.id !== existing?.id);
  const room = fillHours(Math.max(0, roundHours(day.available - others.reduce((s, e) => s + e.hours, 0))));
  const sameWork = editing === "new" && target ? entries.filter((e) => pickKey(e) === target) : [];

  const start = (e: PlanEntry | "new") => {
    setEditing(e);
    setTarget(e === "new" ? "" : pickKey(e));
    setHours(e === "new" ? String(fillHours(day.free) ?? "") : String(e.hours));
    setNote(e === "new" ? "" : e.note ?? "");
  };

  const save = useMutation({
    mutationFn: async () => {
      const pick = parsePick(target);
      if (!pick) throw new Error("Choose a project or an internal activity.");
      const h = parseAllocationHours(hours);
      const text = note.trim() || null;
      const checks: string[] = [];
      if (pick.kind === "project") {
        const p = props.projects.find((x) => x.id === pick.ref);
        if (!p) throw new Error("Choose a project.");
        checks.push(...allocationWarnings(p, date));
      }
      if (needsOverAllocationConfirmation(others.map((e) => e.hours), day.available, h, existing?.hours ?? 0)) {
        checks.push(`This puts ${employee.full_name} over their ${day.available} hours on ${formatDateGB(date)} by ${roundHours(others.reduce((s, e) => s + e.hours, 0) + h - day.available)} h.`);
      }
      if (checks.length && !window.confirm(`${checks.join("\n")}\n\nBook it anyway?`)) return false;
      if (!existing) {
        const base = { tenant_id: tenantId, employee_id: employee.id, allocation_date: date, hours: h, note: text, client_request_id: crypto.randomUUID() };
        const { error } = pick.kind === "project"
          ? await supabase.from("allocations").insert({ ...base, project_id: pick.ref })
          : await supabase.from("internal_allocations").insert({ ...base, activity: pick.ref });
        if (error) throw error;
      } else {
        // An edit only ever changes the line that was opened, and only if nobody else changed it first.
        const { data, error } = pick.kind === "project"
          ? await supabase.from("allocations").update({ project_id: pick.ref, hours: h, note: text, needs_review: false }).eq("id", existing.id).eq("version", existing.version).select("id")
          : await supabase.from("internal_allocations").update({ activity: pick.ref, hours: h, note: text, needs_review: false }).eq("id", existing.id).eq("version", existing.version).select("id");
        if (error) throw error;
        if (!data?.length) throw new StaleRecordError();
      }
      return true;
    },
    onSuccess: (done) => { if (done) { toast.success("Work saved."); setEditing(null); } },
    onError: (e) => toast.error(friendlyError(e)),
    onSettled: props.onChanged,
  });
  const remove = useMutation({
    mutationFn: async (e: PlanEntry) => {
      const { data, error } = await supabase.from(e.kind === "project" ? "allocations" : "internal_allocations").delete().eq("id", e.id).eq("version", e.version).select("id");
      if (error) throw error;
      if (!data?.length) throw new StaleRecordError();
    },
    onSuccess: () => toast.success("Work removed."),
    onError: (e) => toast.error(friendlyError(e)),
    onSettled: props.onChanged,
  });

  return (
    <Dialog open onOpenChange={(o) => !o && props.onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{employee.full_name} · {DAY_LABELS[weekdayIndex(date)]} {formatDateGB(date)}</DialogTitle>
          <DialogDescription>
            {day.booked} of {day.available} hours booked.{day.free > 0 ? ` ${formatPlanHours(day.free)} free.` : ""}{day.over > 0 ? ` Over-booked by ${formatPlanHours(day.over)}.` : ""} Planned time only.
          </DialogDescription>
        </DialogHeader>
        {block ? (
          <p role="status" className={cn("rounded-md border p-3 text-sm", entries.length ? "border-destructive bg-destructive/10 text-destructive" : "border-border bg-muted/50 text-muted-foreground")}>
            {block.kind === "closed" ? `The business is closed on this day (${block.name}).` : manage ? `${employee.full_name} is unavailable on this day (leave or absence).` : "You are unavailable on this day (leave or absence)."} New work can't be booked here.
            {entries.length ? " The work below was booked earlier and has been kept: move or remove it." : ""}
          </p>
        ) : null}
        {entries.length === 0 ? <p className="text-sm text-muted-foreground">Nothing booked.</p> : (
          <ul aria-label="Booked on this day" className="divide-y rounded-md border text-sm">
            {entries.map((e) => { const l = lookOf(e.kind, e.ref); return (
              <li key={e.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2 p-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5 font-medium">
                    <span style={l.style} className="rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold leading-4">{l.code}</span>
                    <span className="min-w-0 break-words">{l.full} — {formatPlanHours(e.hours)}</span>
                  </div>
                  {e.note ? <div className="mt-0.5 text-xs text-muted-foreground">{e.note}</div> : null}
                  {e.needs_review ? <div className="text-xs text-destructive">Needs review: this person is now inactive.</div> : null}
                </div>
                {manage && !e.locked ? <div className="flex gap-1">
                  <Button size="sm" variant="ghost" aria-label={`Edit ${l.code}, ${formatPlanHours(e.hours)}`} onClick={() => start(e)}>Edit</Button>
                  <Button size="sm" variant="ghost" aria-label={`Remove ${l.code}, ${formatPlanHours(e.hours)}`} disabled={remove.isPending} onClick={() => window.confirm("Remove this work?") && remove.mutate(e)}>Remove</Button>
                </div> : null}
              </li>); })}
          </ul>
        )}
        {manage && !editing ? (
          block ? null : employee.active
            ? <Button onClick={() => start("new")}>{entries.length ? "Add More Work To This Day" : "Add Work"}</Button>
            : <p className="text-sm text-muted-foreground">This person is inactive and can't be given new work.</p>
        ) : null}
        {manage && editing ? (
          <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
            <div className="grid gap-1.5"><Label htmlFor="ap">Project Or Internal Activity</Label>
              <select id="ap" required className="h-9 rounded-md border bg-background px-2 text-sm" value={target} onChange={(e) => setTarget(e.target.value)}>
                <option value="">Choose what the time is for</option>
                {!existing || existing.kind === "project" ? (
                  <optgroup label="Projects">
                    {allocatable.map((p) => <option key={p.id} value={pickKey({ kind: "project", ref: p.id })}>{p.reference} · {p.name}{p.status === "on_hold" ? " (On Hold)" : ""}</option>)}
                    {existing && existing.kind === "project" && !allocatable.some((p) => p.id === existing.ref) ? <option value={pickKey(existing)}>{lookOf("project", existing.ref).full} (not open for new work)</option> : null}
                  </optgroup>
                ) : null}
                {!existing || existing.kind === "internal" ? (
                  <optgroup label="Internal, not billable">
                    {INTERNAL_ACTIVITIES.map((a) => <option key={a.code} value={pickKey({ kind: "internal", ref: a.code })}>{a.label}</option>)}
                  </optgroup>
                ) : null}
              </select>
            </div>
            {sameWork.length ? <p className="text-xs text-muted-foreground">Already booked on this day: {formatPlanHours(roundHours(sameWork.reduce((s, e) => s + e.hours, 0)))}. Saving adds a separate line; nothing is replaced.</p> : null}
            <div className="grid gap-1.5"><Label htmlFor="ah">Hours</Label>
              <div className="flex flex-wrap items-center gap-2">
                <Input id="ah" inputMode="decimal" required className="w-28" value={hours} onChange={(e) => setHours(e.target.value)} placeholder="e.g. 3.5" />
                {room ? <Button type="button" variant="outline" size="sm" onClick={() => setHours(String(room))}>Fill Remaining {formatPlanHours(room)}</Button>
                  : <span className="text-xs text-muted-foreground">No hours are free on this day; more will over-book it.</span>}
              </div>
              <p className="text-xs text-muted-foreground">Quarter hours. To split the day, save this and add more work.</p>
            </div>
            {props.finance && parsePick(target)?.kind === "project" ? <BookingImpactPanel tenantId={tenantId} employeeId={employee.id} projectId={parsePick(target)!.ref} date={date} hoursText={hours}
              previousHours={existing && existing.kind === "project" && existing.ref === parsePick(target)!.ref ? existing.hours : 0} /> : null}
            <div className="grid gap-1.5"><Label htmlFor="an">Note (Optional)</Label><Input id="an" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} /></div>
            <div className="flex gap-2">
              <Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : existing ? "Save Changes" : "Confirm And Save"}</Button>
              <Button type="button" variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
            </div>
          </form>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
