import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { friendlyError } from "@/lib/db-errors";
import { leavePolicyProblem, MONTHS } from "@/lib/domain/leave-days";
import { leaveSetupQuery, saveLeavePolicy } from "@/lib/leave-data";

/** Owner/Admin settings: a policy is a default for NEW periods only. The database checks the role again on save. */
export function LeavePolicyCard({ tenantId }: { tenantId: string }) {
  const q = useQuery(leaveSetupQuery(tenantId));
  const qc = useQueryClient();
  const [draft, setDraft] = useState<{ days: string; month: string; halfDays: boolean } | null>(null);
  const p = q.data?.policy;
  const d = draft ?? { days: String(p?.fullTimeDays ?? 25), month: String(p?.yearStartMonth ?? 1), halfDays: p?.halfDays ?? true };
  const problem = leavePolicyProblem(Number(d.days), Number(d.month));
  const save = useMutation({
    mutationFn: async () => {
      if (!q.data?.ready || !p || problem || d.days === "") throw new Error("The leave policy isn't ready to save.");
      await saveLeavePolicy(tenantId, { days: Number(d.days), month: Number(d.month), halfDays: d.halfDays, version: p.version });
    },
    onSuccess: () => { toast.success("Leave policy saved. Existing periods and balances were not changed."); setDraft(null); },
    onError: (e) => toast.error(friendlyError(e)),
    onSettled: () => void qc.invalidateQueries({ queryKey: leaveSetupQuery(tenantId).queryKey }),
  });
  return (
    <section className="rounded-lg border border-border bg-card p-5 shadow-card" aria-labelledby="leave-policy-h">
      <h2 id="leave-policy-h" className="text-sm font-semibold text-foreground">Annual Leave Policy</h2>
      <p className="mt-1 text-sm text-muted-foreground">The standard is 25 days for a full-time full year, 1 January to 31 December, plus separate England and Wales bank holidays. Changing the policy only changes the suggestion for a new leave period: it never changes existing contracts, entitlements, requests or balances.</p>
      <p className="mt-2 text-xs text-muted-foreground">Part-time people working fewer than five days get the same number of weeks of their own working week, rounded up to the quarter hour. A person's own allowance takes precedence (set in their Annual Leave page). Part-year entitlement and carry-over are not calculated.</p>
      {q.error ? <p role="alert" className="mt-3 text-sm text-destructive">The policy couldn't be read. Nothing was changed. <Button variant="outline" size="sm" onClick={() => void q.refetch()}>Try Again</Button></p>
        : !q.data ? <p className="mt-3 text-sm text-muted-foreground">Reading the leave policy…</p>
        : <>
          {!q.data.ready ? <p role="note" className="mt-3 rounded-md border border-border bg-muted/40 p-3 text-sm">These controls aren't available yet: the leave policy and half days need the prepared database change, which is waiting for approval. The standard 25-day allowance can still be used as a pre-fill for a new period.</p> : null}
          <form className="mt-3 space-y-3" aria-label="Annual leave policy" onSubmit={(e) => { e.preventDefault(); if (q.data?.ready) save.mutate(); }}>
            <div className="grid gap-3 sm:grid-cols-[10rem_14rem]">
              <div className="space-y-1.5"><Label htmlFor="policy-days">Full-Time Days A Year</Label><Input id="policy-days" type="number" min={0} max={60} step={0.5} value={d.days} onChange={(e) => setDraft({ ...d, days: e.target.value })} disabled={!q.data.ready} required /></div>
              <div className="space-y-1.5"><Label htmlFor="policy-month">Leave Year Starts</Label><Select value={d.month} onValueChange={(month) => setDraft({ ...d, month })} disabled={!q.data.ready}><SelectTrigger id="policy-month"><SelectValue /></SelectTrigger><SelectContent>{MONTHS.map((name, i) => <SelectItem key={name} value={String(i + 1)}>1 {name}</SelectItem>)}</SelectContent></Select></div>
            </div>
            <div className="flex items-center gap-2"><Checkbox id="policy-half" checked={d.halfDays} disabled={!q.data.ready} onCheckedChange={(on) => setDraft({ ...d, halfDays: on === true })} /><Label htmlFor="policy-half">Allow Morning And Afternoon Half Days</Label></div>
            {draft && problem ? <p role="alert" className="text-xs text-destructive">{problem}</p> : null}
            <Button type="submit" disabled={!q.data.ready || save.isPending || !!problem || d.days === ""}>Save Leave Policy</Button>
          </form>
        </>}
    </section>
  );
}
