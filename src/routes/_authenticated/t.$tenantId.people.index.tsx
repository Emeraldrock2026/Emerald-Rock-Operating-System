import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/app/page-header";
import { StatusBadge } from "@/components/app/status-badge";
import { newStartForm, StartersLink, StartFields } from "@/components/people/starters";
import { TrainingMatrixLink } from "@/components/people/training-matrix";
import { AbsenceCalendarLink } from "@/components/people/absence-calendar";
import { HrDocumentsLink } from "@/components/people/hr-documents";
import { PerformanceLink } from "@/components/performance/overview";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useTenant } from "@/lib/use-tenant";
import { can } from "@/lib/domain/permissions";
import { capacityOn } from "@/lib/domain/capacity";
import { formatDateGB, weekDates, todayIn, type DateOnly } from "@/lib/domain/dates";
import { checkStart, type StartForm } from "@/lib/domain/starters";
import { addEmployeeWithOnboarding } from "@/lib/starters-data";
import { friendlyError } from "@/lib/db-errors";
import { employeesQuery, membersQuery, patternsQuery } from "@/lib/people";
import { InviteDialog } from "@/components/people/invite-dialog";
import { MEMBERSHIP_STATUS_LABEL } from "@/lib/labels";

export const Route = createFileRoute("/_authenticated/t/$tenantId/people/")({
  head: () => ({
    meta: [
      { title: "People — Emerald Rock OS" },
      { name: "description", content: "Employee directory and weekly working hours." },
      { property: "og:title", content: "People — Emerald Rock OS" },
      { property: "og:description", content: "Employee directory and weekly working hours." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PeoplePage,
});

function PeoplePage() {
  const { ctx, tenantId } = useTenant();
  const manage = ctx.access ? can(ctx.access, "employees.manage") : false;
  const viewAll = ctx.access ? can(ctx.access, "employees.view_all") : false;
  const hrAdmin = ctx.access ? can(ctx.access, "hr.admin") : false;
  const employees = useQuery(employeesQuery(tenantId));
  const patterns = useQuery(patternsQuery(tenantId));
  // Sign-in status is for Owner/Admins only: the database returns other people's memberships to nobody else.
  const members = useQuery({ ...membersQuery(tenantId), enabled: hrAdmin });
  const [showInactive, setShowInactive] = useState(false);
  const today = todayIn(ctx.tenant!.timezone);
  const week = weekDates(today);

  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  const rows = (employees.data ?? []).filter((e) => (showInactive || e.active) && (!needle || [e.full_name, e.job_title ?? "", e.email ?? ""].some((t) => t.toLowerCase().includes(needle))));
  const inactiveCount = (employees.data ?? []).filter((e) => !e.active).length;

  return (
    <>
      <PageHeader
        title={viewAll ? "People" : "My hours"}
        description={viewAll ? "Everyone who can be planned, with this week's working hours." : "Your record and working hours."}
        actions={<><AbsenceCalendarLink tenantId={tenantId} className="inline-flex items-center gap-2 rounded-md border border-border bg-card font-display font-semibold text-foreground outline-hidden hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring" /><TrainingMatrixLink tenantId={tenantId} className="inline-flex items-center gap-2 rounded-md border border-border bg-card font-display font-semibold text-foreground outline-hidden hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring" /><StartersLink tenantId={tenantId} className="inline-flex items-center gap-2 rounded-md border border-border bg-card font-display font-semibold text-foreground outline-hidden hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring" /><PerformanceLink tenantId={tenantId} className="inline-flex items-center gap-2 rounded-md border border-border bg-card font-display font-semibold text-foreground outline-hidden hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring" />{hrAdmin ? <HrDocumentsLink tenantId={tenantId} className="inline-flex items-center gap-2 rounded-md border border-border bg-card font-display font-semibold text-foreground outline-hidden hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring" /> : null}{manage ? <AddEmployee tenantId={tenantId} today={today} onboarding={hrAdmin} /> : null}</>}
      />
      {viewAll ? <Input aria-label="Search people" placeholder="Search name, job title or email" className="mb-4 w-full sm:max-w-xs" value={q} onChange={(e) => setQ(e.target.value)} /> : null}
      {employees.error ? <p className="text-sm text-destructive">{friendlyError(employees.error)}</p> : null}
      {employees.isLoading ? <p className="text-sm text-muted-foreground">Loading…</p> : null}
      {employees.data && rows.length === 0 ? (
        <p className="rounded-md border border-dashed p-6 text-sm text-muted-foreground">
          {needle ? "Nobody matches that search." : viewAll ? "No people yet." : "You aren't linked to an employee record yet. Ask your Owner/Admin."}
        </p>
      ) : null}
      {rows.length > 0 ? (
        <div className="rounded-lg border bg-card shadow-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead className="hidden sm:table-cell">Job title</TableHead>
                <TableHead className="text-right">Hours this week</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((e) => {
                const p = patterns.data?.get(e.id) ?? [];
                const hours = week.reduce((s, d) => s + capacityOn(p, d), 0);
                return (
                  <TableRow key={e.id}>
                    <TableCell>
                      <Link to="/t/$tenantId/people/$employeeId" params={{ tenantId, employeeId: e.id }} className="font-medium text-primary underline-offset-4 hover:underline">
                        {e.full_name}
                      </Link>
                      {e.email ? <div className="text-xs text-muted-foreground">{e.email}</div> : null}
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">{e.job_title || "—"}</TableCell>
                    <TableCell className="text-right font-mono tabular-nums">{patterns.data ? hours.toFixed(2) : "…"}</TableCell>
                    <TableCell>
                      <StatusBadge tone={e.active ? "ok" : "off"}>{e.active ? "Active" : "Inactive"}</StatusBadge>
                      {hrAdmin && members.data ? (() => {
                        const m = e.user_id ? members.data.find((x) => x.user_id === e.user_id) : undefined;
                        if (m) return <div className="mt-1 text-xs text-muted-foreground">Sign-in: {MEMBERSHIP_STATUS_LABEL[m.status].toLowerCase()}</div>;
                        if (!e.active) return null;
                        return (
                          <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                            <span>No sign-in</span>
                            <InviteDialog tenantId={tenantId} person={e} trigger={<Button variant="link" size="sm" className="h-auto p-0 text-xs" aria-label={`Invite ${e.full_name} to sign in`}>Invite</Button>} />
                          </div>
                        );
                      })() : null}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      ) : null}
      {viewAll && inactiveCount > 0 ? (
        <Button variant="link" className="mt-2 px-0" onClick={() => setShowInactive((v) => !v)}>
          {showInactive ? "Hide inactive people" : `Show ${inactiveCount} inactive`}
        </Button>
      ) : null}
    </>
  );
}

/** Adding a person. For Owner/Admins an onboarding plan is created with them unless it is unticked; everyone else adds people exactly as before. */
function AddEmployee({ tenantId, today, onboarding }: { tenantId: string; today: DateOnly; onboarding: boolean }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [withPlan, setWithPlan] = useState(true);
  const [start, setStart] = useState<StartForm>(() => newStartForm(today));
  // One request id per person being added, kept across retries so a repeated save can't add them twice.
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const add = useMutation({
    mutationFn: async (v: { full_name: string; job_title: string; email: string | null; plan: { start: string; probation: boolean; weeks: number[] } | null }) => {
      const { plan, ...person } = v;
      if (plan) { await addEmployeeWithOnboarding(tenantId, person, { ...plan, requestId }); return plan.start; }
      const { error } = await supabase.from("employees").insert({ tenant_id: tenantId, ...person });
      if (error) throw error;
      return null;
    },
    onSuccess: (planStart) => {
      toast.success(planStart ? `Person added with the standard working week and an onboarding plan from ${formatDateGB(planStart)}.` : "Person added with the business's standard working week.");
      if (onboarding) toast.message("They have no sign-in yet. Use Invite beside their name when you're ready for them to sign in.");
      setOpen(false); setRequestId(crypto.randomUUID()); setStart(newStartForm(today)); setWithPlan(true);
      void qc.invalidateQueries({ queryKey: ["tenant", tenantId] });
    },
    onError: (e) => toast.error(friendlyError(e)),
  });
  const submit = (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const f = new FormData(ev.currentTarget);
    const email = String(f.get("email") ?? "").trim();
    let plan: { start: string; probation: boolean; weeks: number[] } | null = null;
    if (onboarding && withPlan) {
      const v = checkStart(start, today);
      if ("problem" in v) { toast.error(v.problem); return; }
      plan = v;
    }
    add.mutate({ full_name: String(f.get("full_name") ?? "").trim(), job_title: String(f.get("job_title") ?? "").trim(), email: email || null, plan });
  };
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>Add person</Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Add person</DialogTitle>
        </DialogHeader>
        <form id="add-employee" onSubmit={submit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="full_name">Full name</Label>
            <Input id="full_name" name="full_name" required maxLength={200} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="job_title">Job title</Label>
            <Input id="job_title" name="job_title" maxLength={200} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="email">Email (optional)</Label>
            <Input id="email" name="email" type="email" />
          </div>
          {onboarding ? (
            <fieldset className="space-y-3 rounded-md border border-border p-3">
              <legend className="px-1 text-sm font-semibold text-foreground">Onboarding</legend>
              <div className="flex items-center gap-2">
                <Checkbox id="with-plan" checked={withPlan} onCheckedChange={(c) => setWithPlan(c === true)} />
                <Label htmlFor="with-plan">Create an onboarding plan</Label>
              </div>
              {withPlan ? <StartFields id="add" value={start} onChange={setStart} />
                : <p className="text-xs text-muted-foreground">No plan will be created, for example for someone who isn't a new starter. You can start one later from their record.</p>}
            </fieldset>
          ) : null}
        </form>
        <DialogFooter>
          <Button type="submit" form="add-employee" disabled={add.isPending}>
            {add.isPending ? "Adding…" : "Add person"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
