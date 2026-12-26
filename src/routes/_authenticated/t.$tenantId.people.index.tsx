import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type FormEvent } from "react";
import { useServerFn } from "@tanstack/react-start";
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
import { accessMembersQuery, employeesQuery, patternsQuery } from "@/lib/people";
import { InviteToOs, LoginBadge, RolePicker } from "@/components/people/invite-to-os";
import { isEmail, loginState, normaliseEmail, REFUSAL_TEXT, resultText, type InviteResult } from "@/lib/domain/login-access";
import type { TenantRole } from "@/lib/domain/permissions";
import { SignInStatus } from "@/components/people/sign-in-status";
import { membersQuery } from "@/lib/people";
import { inviteEmployeeToOs } from "@/lib/members.functions";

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
  const isAdmin = ctx.access ? can(ctx.access, "tenant.users.manage") : false;
  const signIns = useQuery({ ...membersQuery(tenantId), enabled: isAdmin });
  const members = useQuery({ ...accessMembersQuery(tenantId), enabled: isAdmin });
  const employees = useQuery(employeesQuery(tenantId));
  const patterns = useQuery(patternsQuery(tenantId));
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
        wrapActions
        title={viewAll ? "People" : "My hours"}
        description={viewAll ? "Everyone who can be planned, with this week's working hours." : "Your record and working hours."}
        actions={<><AbsenceCalendarLink tenantId={tenantId} className="inline-flex items-center gap-2 rounded-md border border-border bg-card font-display font-semibold text-foreground outline-hidden hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring" /><TrainingMatrixLink tenantId={tenantId} className="inline-flex items-center gap-2 rounded-md border border-border bg-card font-display font-semibold text-foreground outline-hidden hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring" /><StartersLink tenantId={tenantId} className="inline-flex items-center gap-2 rounded-md border border-border bg-card font-display font-semibold text-foreground outline-hidden hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring" /><PerformanceLink tenantId={tenantId} className="inline-flex items-center gap-2 rounded-md border border-border bg-card font-display font-semibold text-foreground outline-hidden hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring" />{hrAdmin ? <HrDocumentsLink tenantId={tenantId} className="inline-flex items-center gap-2 rounded-md border border-border bg-card font-display font-semibold text-foreground outline-hidden hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring" /> : null}{manage ? <AddEmployee tenantId={tenantId} today={today} onboarding={hrAdmin} canInvite={isAdmin} /> : null}</>}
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
                      {e.email ? <div className="break-all text-xs text-muted-foreground">{e.email}</div> : null}
                      {isAdmin && members.data ? (
                        <div className="mt-1.5 flex flex-wrap items-center gap-2">
                          <LoginBadge state={loginState(e, members.data)} />
                          <InviteToOs tenantId={tenantId} person={e} members={members.data} people={employees.data ?? []} />
                        </div>
                      ) : null}
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">{e.job_title || "—"}</TableCell>
                    <TableCell className="text-right font-mono tabular-nums">{patterns.data ? hours.toFixed(2) : "…"}</TableCell>
                    <TableCell>
                      <StatusBadge tone={e.active ? "ok" : "off"}>{e.active ? "Active" : "Inactive"}</StatusBadge>
                      {isAdmin && e.user_id && signIns.data ? <SignInStatus tenantId={tenantId} person={e} members={signIns.data} actionsOnly /> : null}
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
function AddEmployee({ tenantId, today, onboarding, canInvite: mayInvite }: { tenantId: string; today: DateOnly; onboarding: boolean; canInvite: boolean }) {
  const invite = useServerFn(inviteEmployeeToOs);
  const [role, setRole] = useState<TenantRole>("employee");
  const busy = useRef(false);
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [withPlan, setWithPlan] = useState(true);
  const [start, setStart] = useState<StartForm>(() => newStartForm(today));
  // One request id per person being added, kept across retries so a repeated save can't add them twice.
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const add = useMutation({
    mutationFn: async (v: { full_name: string; job_title: string; email: string | null; plan: { start: string; probation: boolean; weeks: number[] } | null; invite: TenantRole | null }) => {
      const { plan, invite: inviteAs, ...person } = v;
      let employeeId: string | null = null;
      if (plan) employeeId = (await addEmployeeWithOnboarding(tenantId, person, { ...plan, requestId })).employeeId;
      else {
        const { data, error } = await supabase.from("employees").insert({ tenant_id: tenantId, ...person }).select("id").single();
        if (error) throw error;
        employeeId = data.id;
      }
      // The profile is saved from here on. Whatever happens to the invitation, it is never undone or saved twice.
      let outcome: InviteResult | "failed" | null = null;
      if (inviteAs && person.email) {
        try {
          outcome = employeeId ? await invite({ data: { tenantId, employeeId, email: person.email, role: inviteAs, mode: "invite" } }) : "failed";
        } catch { outcome = "failed"; }
      }
      return { planStart: plan?.start ?? null, name: person.full_name, email: person.email, outcome };
    },
    onSuccess: ({ planStart, name, email, outcome }) => {
      toast.success(planStart ? `Person added with the standard working week and an onboarding plan from ${formatDateGB(planStart)}.` : "Person added with the business's standard working week.");
      const retry = `Use “Invite to OS” next to ${name} on People.`;
      if (outcome === "failed") toast.warning(`${name}'s profile was saved, but the invitation could not be sent. ${retry}`, { duration: 20000 });
      else if (outcome?.result === "refused") toast.warning(`${name}'s profile was saved, but no invitation was sent. ${REFUSAL_TEXT[outcome.code]} ${retry}`, { duration: 20000 });
      else if (outcome?.result === "confirm_link") toast.warning(`${name}'s profile was saved. ${email} already has a login in this business, so no invitation was sent. ${retry} to link it.`, { duration: 20000 });
      else if (outcome) toast.success(resultText(outcome, name, email ?? ""), { duration: 20000 });
      setOpen(false); setRequestId(crypto.randomUUID()); setStart(newStartForm(today)); setWithPlan(true); setRole("employee");
      void qc.invalidateQueries({ queryKey: ["tenant", tenantId] });
    },
    onError: (e) => toast.error(friendlyError(e)),
  });
  const submit = (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const f = new FormData(ev.currentTarget);
    const wantInvite = mayInvite && (ev.nativeEvent as SubmitEvent).submitter?.dataset["invite"] === "1";
    const email = wantInvite ? normaliseEmail(String(f.get("email") ?? "")) : String(f.get("email") ?? "").trim();
    if (busy.current || add.isPending) return;
    if (wantInvite && !isEmail(email)) { toast.error("To invite this person, enter their full work email, such as name@company.co.uk."); return; }
    let plan: { start: string; probation: boolean; weeks: number[] } | null = null;
    if (onboarding && withPlan) {
      const v = checkStart(start, today);
      if ("problem" in v) { toast.error(v.problem); return; }
      plan = v;
    }
    busy.current = true;
    add.mutate({ full_name: String(f.get("full_name") ?? "").trim(), job_title: String(f.get("job_title") ?? "").trim(), email: email || null, plan, invite: wantInvite ? role : null }, { onSettled: () => { busy.current = false; } });
  };
  return (
    <Dialog open={open} onOpenChange={(o) => { if (o || !add.isPending) setOpen(o); }}>
      <DialogTrigger asChild>
        <Button className="order-first sm:order-none">Add person</Button>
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
            <Label htmlFor="email">{mayInvite ? "Work email (needed to invite)" : "Email (optional)"}</Label>
            <Input id="email" name="email" type="email" />
          </div>
          {mayInvite ? (
            <fieldset className="space-y-3 rounded-md border border-border p-3">
              <legend className="px-1 text-sm font-semibold text-foreground">Invite to OS (optional)</legend>
              <RolePicker value={role} onChange={setRole} disabled={add.isPending} />
              <p className="text-xs text-muted-foreground">“Save and invite” emails them a link to set their own password. “Save profile only” gives no login; you can invite them later from People.</p>
            </fieldset>
          ) : null}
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
          {mayInvite ? (
            <>
              <Button type="submit" form="add-employee" variant="outline" disabled={add.isPending}>{add.isPending ? "Saving…" : "Save profile only"}</Button>
              <Button type="submit" form="add-employee" data-invite="1" disabled={add.isPending}>{add.isPending ? "Saving…" : "Save and invite"}</Button>
            </>
          ) : (
            <Button type="submit" form="add-employee" disabled={add.isPending}>
              {add.isPending ? "Adding…" : "Add person"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
