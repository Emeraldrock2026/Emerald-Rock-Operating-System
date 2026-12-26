import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useTenant } from "@/lib/use-tenant";
import { addDays, formatDateGB, formatTimestamp } from "@/lib/domain/dates";
import { approvalRoute } from "@/lib/domain/timesheets";
import { friendlyError } from "@/lib/db-errors";
import { employeesQuery } from "@/lib/people";
import { projectsQuery } from "@/lib/projects-data";
import { approvalsQuery, otherAdminsQuery, sheetByIdQuery, type Sheet } from "@/lib/time-data";
import { hrs, ReadOnlyLines, SheetHistory, SheetStatus } from "./sheet-view";

export function Approvals() {
  const { ctx, tenantId, user } = useTenant();
  const tz = ctx.tenant?.timezone ?? "Europe/London";
  const list = useQuery(approvalsQuery(tenantId));
  const people = useQuery(employeesQuery(tenantId));
  const [openId, setOpenId] = useState<string | null>(null);
  const person = useMemo(() => new Map((people.data ?? []).map((e) => [e.id, e])), [people.data]);
  const name = (s: Sheet) => person.get(s.employee_id)?.full_name ?? "Unknown person";
  const mine = (s: Sheet) => person.get(s.employee_id)?.user_id === user.id;
  const weekLabel = (s: Sheet) => `${formatDateGB(s.week_start)} to ${formatDateGB(addDays(s.week_start, 6))}`;

  if (list.isLoading || people.isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>;
  const err = list.error || people.error;
  if (err) return <p role="alert" className="text-sm text-destructive">{friendlyError(err)}</p>;
  const { waiting = [], decided = [], hours = new Map<string, number>() } = list.data ?? {};

  return (
    <div className="space-y-6">
      <section aria-label="Awaiting approval">
        <h2 className="mb-2 text-sm font-semibold text-foreground">Awaiting Approval ({waiting.length})</h2>
        {waiting.length === 0 ? <p className="text-sm text-muted-foreground">Nothing is waiting for a decision.</p> : (
          <ul className="divide-y rounded-lg border bg-card">
            {waiting.map((s) => (
              <li key={s.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 text-sm">
                <div className="min-w-0">
                  <p className="truncate font-medium text-foreground">{name(s)}{mine(s) ? " (you)" : ""}</p>
                  <p className="text-muted-foreground">Week of {weekLabel(s)} · {hrs(hours.get(s.id) ?? 0)}{s.submitted_at ? ` · submitted ${formatTimestamp(s.submitted_at, tz)}` : ""}</p>
                </div>
                <Button size="sm" variant="outline" onClick={() => setOpenId(s.id)}>Review</Button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-label="Recent decisions">
        <h2 className="mb-2 text-sm font-semibold text-foreground">Recent Decisions</h2>
        {decided.length === 0 ? <p className="text-sm text-muted-foreground">No timesheets have been approved or returned yet.</p> : (
          <ul className="divide-y rounded-lg border bg-card">
            {decided.map((s) => (
              <li key={s.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 text-sm">
                <div className="min-w-0">
                  <p className="truncate font-medium text-foreground">{name(s)}</p>
                  <p className="text-muted-foreground">Week of {weekLabel(s)}{s.decided_at ? ` · ${formatTimestamp(s.decided_at, tz)}` : ""}{s.self_approved ? " · self-approved" : ""}</p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <SheetStatus status={s.status} />
                  <Button size="sm" variant="ghost" onClick={() => setOpenId(s.id)}>View</Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      <Dialog open={openId !== null} onOpenChange={(o) => { if (!o) setOpenId(null); }}>
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
          {openId ? <Review sheetId={openId} name={name} mine={mine} weekLabel={weekLabel} onDone={() => setOpenId(null)} /> : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Review({ sheetId, name, mine, weekLabel, onDone }: {
  sheetId: string; name: (s: Sheet) => string; mine: (s: Sheet) => boolean; weekLabel: (s: Sheet) => string; onDone: () => void;
}) {
  const { ctx, tenantId } = useTenant();
  const qc = useQueryClient();
  const tz = ctx.tenant?.timezone ?? "Europe/London";
  const q = useQuery(sheetByIdQuery(tenantId, sheetId));
  const projects = useQuery(projectsQuery(tenantId));
  const others = useQuery(otherAdminsQuery(tenantId));
  const [reason, setReason] = useState("");
  const [confirmSelf, setConfirmSelf] = useState(false);
  const projectLabel = useMemo(() => {
    const map = new Map((projects.data ?? []).map((p) => [p.id, `${p.reference} ${p.name}`]));
    return (id: string | null) => (id ? map.get(id) ?? "Unknown project" : "No project");
  }, [projects.data]);
  const decide = useMutation({
    mutationFn: async (decision: "approve" | "return") => {
      const s = q.data!.sheet;
      const { error } = await supabase.rpc("decide_timesheet", {
        _timesheet: s.id, _version: s.version, _decision: decision, _reason: reason.trim(), _confirm_self: confirmSelf,
      });
      if (error) throw error;
      return decision;
    },
    onSuccess: (decision) => { toast.success(decision === "approve" ? "Timesheet approved and locked." : "Timesheet returned for changes."); onDone(); },
    onError: (e) => toast.error(friendlyError(e)),
    onSettled: () => qc.invalidateQueries({ queryKey: ["tenant", tenantId, "time"] }),
  });

  if (q.isLoading) return <><DialogHeader><DialogTitle>Timesheet</DialogTitle><DialogDescription>Loading…</DialogDescription></DialogHeader></>;
  if (q.error || !q.data) return <><DialogHeader><DialogTitle>Timesheet</DialogTitle><DialogDescription>{q.error ? friendlyError(q.error) : "This timesheet is no longer available."}</DialogDescription></DialogHeader></>;
  const { sheet: s, lines, events } = q.data;
  const own = mine(s);
  const route = approvalRoute(own, others.data ?? 0);
  const waiting = s.status === "submitted";

  return (
    <div className="space-y-4">
      <DialogHeader>
        <DialogTitle>{name(s)}</DialogTitle>
        <DialogDescription>Week of {weekLabel(s)}</DialogDescription>
      </DialogHeader>
      <div className="flex flex-wrap items-center gap-2"><SheetStatus status={s.status} />{s.self_approved ? <span className="text-xs text-muted-foreground">Self-approved: {s.self_approval_reason}</span> : null}</div>
      {s.status === "returned" && s.return_reason ? <p className="text-sm text-muted-foreground">Returned: {s.return_reason}</p> : null}
      <ReadOnlyLines lines={lines} weekStart={s.week_start} projectLabel={projectLabel} showPrivate />
      <SheetHistory events={events} timeZone={tz} />
      {waiting ? (
        <form className="space-y-3 border-t pt-4" onSubmit={(e) => e.preventDefault()}>
          {own ? (
            <div className="rounded-lg border border-warning bg-warning-surface p-3 text-sm text-warning-foreground">
              {route === "needs_other_admin"
                ? "This is your own time. Another Owner/Admin in this business must approve it."
                : "This is your own time and there is no other Owner/Admin to approve it. You can approve it yourself; your confirmation and reason are kept in the history and audit log."}
            </div>
          ) : null}
          <div className="grid gap-1">
            <Label htmlFor="decision-reason">{own && route === "self_approve" ? "Reason (Needed To Self-approve Or Return)" : "Reason (needed to return; optional when approving)"}</Label>
            <Textarea id="decision-reason" rows={2} maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          {own && route === "self_approve" ? (
            <div className="flex items-start gap-2">
              <Checkbox id="confirm-self" checked={confirmSelf} onCheckedChange={(v) => setConfirmSelf(v === true)} className="mt-0.5" />
              <Label htmlFor="confirm-self" className="font-normal leading-snug">I confirm I am approving my own time because there is no other Owner/Admin.</Label>
            </div>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={decide.isPending || route === "needs_other_admin" || (route === "self_approve" && (!confirmSelf || !reason.trim()))} onClick={() => decide.mutate("approve")}>
              {route === "self_approve" ? "Approve My Own Time" : "Approve"}
            </Button>
            <Button type="button" variant="outline" disabled={decide.isPending || !reason.trim()} onClick={() => decide.mutate("return")}>Return For Changes</Button>
          </div>
        </form>
      ) : null}
    </div>
  );
}
