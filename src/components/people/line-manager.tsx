import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useTenant } from "@/lib/use-tenant";
import { friendlyError } from "@/lib/db-errors";
import { managerCandidates, managerWarning, type ManagerCandidate } from "@/lib/domain/approvals";
import { lineManagerQuery, type LineManagerRow } from "@/lib/approvals-data";

const NONE = "__none__";

/**
 * Owner/Admin only: who this person's line manager is and what that manager may approve for them.
 * The database refuses the change from anyone else, including Resource Managers, and audits every change.
 */
export function LineManagerCard({ tenantId, employee, people }: { tenantId: string; employee: { id: string; full_name: string }; people: readonly ManagerCandidate[] }) {
  const q = useQuery(lineManagerQuery(tenantId, employee.id));
  return (
    <section aria-labelledby="line-manager-h" className="space-y-3 border-t pt-4">
      <h3 id="line-manager-h" className="text-sm font-semibold text-foreground">Line Manager</h3>
      {q.isPending ? <p className="text-sm text-muted-foreground">Loading…</p>
        : q.error ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 text-sm text-destructive">
            <span>The line manager didn't load. Nothing has been changed.</span>
            <Button type="button" variant="outline" size="sm" onClick={() => void q.refetch()}>Try Again</Button>
          </div>
        ) : <Form key={`${employee.id}:${q.data?.version ?? 0}`} tenantId={tenantId} employee={employee} people={people} current={q.data} />}
    </section>
  );
}

function Form({ tenantId, employee, people, current }: { tenantId: string; employee: { id: string; full_name: string }; people: readonly ManagerCandidate[]; current: LineManagerRow | null }) {
  const { ctx } = useTenant();
  const qc = useQueryClient();
  const timeOn = ctx.enabledModules.includes("timesheets");
  const [manager, setManager] = useState(current?.manager_employee_id ?? NONE);
  const [leave, setLeave] = useState(current?.approve_leave ?? false);
  const [sheets, setSheets] = useState(current?.approve_timesheets ?? false);
  const options = managerCandidates(people, employee.id);
  // A manager who has since been made inactive stays listed so the assignment can be seen and replaced.
  const chosen = people.find((p) => p.id === manager);
  const listed = chosen && !options.some((o) => o.id === chosen.id) ? [chosen, ...options] : options;
  const dirty = manager !== (current?.manager_employee_id ?? NONE) || leave !== (current?.approve_leave ?? false) || sheets !== (current?.approve_timesheets ?? false);
  const warning = manager === NONE ? null : managerWarning(chosen, { leave, timesheets: sheets }, timeOn);

  const save = useMutation({
    mutationFn: async (remove: boolean) => {
      const { error } = await supabase.rpc("set_line_manager", {
        _tenant: tenantId, _employee: employee.id,
        // The generated types mark every argument as required; null is what the database expects for "none".
        _manager: (remove ? null : manager) as string, _leave: remove ? false : leave, _timesheets: remove ? false : sheets,
        _version: (current?.version ?? null) as number,
      });
      if (error) throw error;
      return remove;
    },
    onSuccess: (removed) => toast.success(removed ? "Line manager removed." : "Line manager saved."),
    onError: (e) => toast.error(friendlyError(e)),
    onSettled: () => qc.invalidateQueries({ queryKey: ["tenant", tenantId, "approvals"] }),
  });

  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (manager !== NONE) save.mutate(false); }}>
      <div className="space-y-1.5">
        <Label htmlFor="line-manager">Reports To</Label>
        <Select value={manager} onValueChange={setManager}>
          <SelectTrigger id="line-manager"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>No line manager</SelectItem>
            {listed.map((p) => <SelectItem key={p.id} value={p.id}>{p.full_name}{p.active ? "" : " (inactive)"}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <fieldset disabled={manager === NONE} className="space-y-2 disabled:opacity-60">
        <legend className="mb-1 text-xs text-muted-foreground">What the line manager may decide for {employee.full_name}</legend>
        <div className="flex items-start gap-2">
          <Checkbox id="lm-leave" checked={leave} onCheckedChange={(v) => setLeave(v === true)} className="mt-0.5" />
          <Label htmlFor="lm-leave" className="font-normal leading-snug">Approve Or Decline Annual Leave</Label>
        </div>
        <div className="flex items-start gap-2">
          <Checkbox id="lm-sheets" checked={sheets} onCheckedChange={(v) => setSheets(v === true)} className="mt-0.5" />
          <Label htmlFor="lm-sheets" className="font-normal leading-snug">Approve Or Return Timesheets</Label>
        </div>
      </fieldset>
      {warning ? <p role="status" className="rounded-md border border-warning bg-warning-surface p-2.5 text-xs text-warning-foreground">{warning}</p> : null}
      <p className="text-xs text-muted-foreground">
        A line manager sees only the dates, hours and work breakdown of what they are asked to decide. Owner/Admins can still decide everything. Changes take effect immediately.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={save.isPending || !dirty || manager === NONE}>Save Line Manager</Button>
        {current ? <Button type="button" variant="outline" disabled={save.isPending} onClick={() => save.mutate(true)}>Remove Line Manager</Button> : null}
      </div>
    </form>
  );
}
