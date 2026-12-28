import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { friendlyError } from "@/lib/db-errors";
import { formatDateGB } from "@/lib/domain/dates";
import { OFFBOARDING_ITEMS } from "@/lib/domain/tasks";
import { closeOffboarding, offboardingKey, offboardingQuery, startOffboarding, tickOffboarding } from "@/lib/people-p103-data";

/**
 * An HR-only leaver's checklist on the person's page. Ticks record what was done; nothing here deactivates the person,
 * removes a sign-in or changes any access. Access is removed by the Owner/Admin through the existing Users screen.
 */
export function OffboardingCard({ tenantId, employeeId, name }: { tenantId: string; employeeId: string; name: string }) {
  const qc = useQueryClient();
  const q = useQuery(offboardingQuery(tenantId, employeeId));
  const [leaving, setLeaving] = useState("");
  const write = useMutation({
    mutationFn: async (a: { run: () => Promise<unknown>; done: string }) => { await a.run(); return a; },
    onSuccess: (a) => toast.success(a.done),
    onError: (e) => toast.error(friendlyError(e)),
    onSettled: () => void qc.invalidateQueries({ queryKey: offboardingKey(tenantId, employeeId) }),
  });
  const o = q.data ?? null;
  const open = o?.status === "open";
  return (
    <section aria-labelledby="offboard-h" className="space-y-3 rounded-lg border border-border bg-card p-5 shadow-card">
      <h3 id="offboard-h" className="font-display text-lg font-bold text-foreground">Offboarding Checklist</h3>
      {q.error ? <p role="alert" className="text-sm text-destructive">The checklist didn't load. Nothing has been changed.</p> : q.data === undefined ? <p className="text-sm text-muted-foreground">Loading…</p> : !open ? (
        <>
          {o ? <p className="text-sm text-muted-foreground">Last checklist {o.status === "completed" ? "completed" : "cancelled"} (leaving date {formatDateGB(o.leaving_on)}).</p>
            : <p className="text-sm text-muted-foreground">No checklist has been started for {name}. Start one when a leaving date is agreed.</p>}
          <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); write.mutate({ run: () => startOffboarding(tenantId, employeeId, leaving), done: "Offboarding checklist started." }); }}>
            <div className="space-y-1.5"><Label htmlFor="offboard-date">Leaving Date</Label><Input id="offboard-date" type="date" required value={leaving} onChange={(e) => setLeaving(e.target.value)} /></div>
            <Button type="submit" variant="outline" disabled={!leaving || write.isPending}>Start Checklist</Button>
          </form>
        </>
      ) : (
        <>
          <p className="text-sm">Leaving date {formatDateGB(o.leaving_on)}. Visible to Owner/Admins only.</p>
          <ul className="divide-y divide-border" aria-label="Offboarding items">
            {OFFBOARDING_ITEMS.map((item) => { const saved = o.items.find((i) => i.key === item.key); const id = `offboard-${item.key}`; return (
              <li key={item.key} className="grid grid-cols-[auto_minmax(0,1fr)] gap-3 py-3">
                <Checkbox id={id} className="mt-0.5" checked={!!saved?.done_at} disabled={write.isPending}
                  onCheckedChange={(c) => write.mutate({ run: () => tickOffboarding(tenantId, o, item.key, c === true, saved?.note ?? ""), done: c === true ? `${item.label} recorded.` : `${item.label} reopened.` })} />
                <div className="min-w-0">
                  <Label htmlFor={id} className="font-medium">{item.label}</Label>
                  <p className="text-sm text-muted-foreground">{item.about}</p>
                  {item.key === "access" ? <p className="text-sm"><Link to="/t/$tenantId/settings/users" params={{ tenantId }} className="font-medium text-primary underline-offset-4 hover:underline">Open Users To Remove Access</Link></p> : null}
                  {saved?.done_at ? <p className="text-xs text-muted-foreground">Recorded {formatDateGB(saved.done_at.slice(0, 10))}</p> : null}
                </div>
              </li>); })}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={write.isPending || o.items.some((i) => !i.done_at)} onClick={() => write.mutate({ run: () => closeOffboarding(tenantId, o, "completed"), done: "Offboarding checklist completed." })}>Complete Checklist</Button>
            <Button type="button" variant="ghost" disabled={write.isPending} onClick={() => window.confirm("Cancel this offboarding checklist?") && write.mutate({ run: () => closeOffboarding(tenantId, o, "cancelled"), done: "Offboarding checklist cancelled." })}>Cancel Checklist</Button>
          </div>
        </>
      )}
    </section>
  );
}
