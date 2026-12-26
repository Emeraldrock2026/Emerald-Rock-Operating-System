import { useAvailability } from "@/lib/calendar-data";
import { availableHours, NO_AVAILABILITY } from "@/lib/domain/calendar";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { clientsQuery, projectsQuery } from "@/lib/projects-data";
import { supabase } from "@/integrations/supabase/client";
import { DirectorDashboard } from "@/components/business/director-dashboard";
import { CreateProposalButton } from "@/components/opportunities/create-proposal";
import { canSeeBusiness, canSeeFinance, canSeeOpportunities } from "@/lib/domain/navigation";
import { Button } from "@/components/ui/button";
import { teamWeekAllocationsQuery } from "@/lib/home-data";
import { teamWeek } from "@/lib/domain/team";
import { PageHeader } from "@/components/app/page-header";
import { NotPermitted } from "@/components/app/not-permitted";
import { useTenant } from "@/lib/use-tenant";
import { can } from "@/lib/domain/permissions";
import { ROLE_LABEL } from "@/lib/labels";
import { AlertTriangle, Briefcase, Folder } from "lucide-react";
import { overviewCards } from "@/lib/domain/exports";
import { formatDateGB, todayIn, weekDates } from "@/lib/domain/dates";
import { dayFigures, roundHours, sumDays } from "@/lib/domain/capacity";
import { formatGBP } from "@/lib/domain/commercial";
import { employeesQuery, patternsQuery } from "@/lib/people";

export const Route = createFileRoute("/_authenticated/t/$tenantId/overview")({
  head: () => ({
    meta: [
      { title: "My Business — Emerald Rock OS" },
      { name: "description", content: "Your business at a glance in Emerald Rock OS." },
      { property: "og:title", content: "My Business — Emerald Rock OS" },
      { property: "og:description", content: "Your business at a glance in Emerald Rock OS." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Overview,
});

function Overview() {
  const { ctx } = useTenant();
  if (!canSeeBusiness(ctx.access)) {
    return <NotPermitted title="My Business isn't part of your role">Business figures are only for Owner/Admins and Resource Managers. Your own work is on My Day, and your projects, plan and time are in the menu.</NotPermitted>;
  }
  return <BusinessPage />;
}

function BusinessPage() {
  const { ctx, user, tenantId } = useTenant();
  const tenant = ctx.tenant!;
  const membership = ctx.membership!;
  const isAdmin = ctx.access ? can(ctx.access, "tenant.users.manage") : false;
  const cards = overviewCards(ctx.access);

  return (
    <div className="max-w-5xl">
      <PageHeader title="Business Overview" description={`${tenant.displayName} · ${tenant.businessName}`}
        actions={canSeeFinance(ctx.access) || canSeeOpportunities(ctx.access) ? <>
          {canSeeOpportunities(ctx.access) ? <CreateProposalButton /> : null}
          {canSeeOpportunities(ctx.access) ? <Button asChild variant="outline"><Link to="/t/$tenantId/onboarding" params={{ tenantId }}>Client Onboarding</Link></Button> : null}
          {canSeeOpportunities(ctx.access) ? <Button asChild variant="outline"><Link to="/t/$tenantId/signing" params={{ tenantId }}>Proposal Signing</Link></Button> : null}
          {canSeeFinance(ctx.access) ? <Button asChild variant="outline"><Link to="/t/$tenantId/finance" params={{ tenantId }}>Finance</Link></Button> : null}
        </> : undefined} />

      {/* Mirrors finance_admin(): an active Owner/Admin with Commercial on. Nothing is requested for anyone else. */}
      {canSeeFinance(ctx.access) ? <DirectorDashboard /> : null}

      {cards.length === 0 ? (
        <p className="rounded-lg border border-border bg-card p-5 text-sm text-muted-foreground">No business figures are available yet because no modules are switched on for this business.</p>
      ) : null}
      {cards.includes("clients_projects") ? <ClientsProjectsCard /> : null}
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        {cards.includes("team_week") ? <WeekCard team /> : null}
        {cards.includes("my_week") ? <WeekCard team={false} /> : null}
        {cards.includes("commercial") ? <CommercialCard /> : null}
        {cards.includes("exports") ? (
          <Link to="/t/$tenantId/exports" params={{ tenantId }} className="rounded-lg border border-border bg-card p-5 shadow-card hover:border-primary">
            <h2 className="font-display text-lg font-bold text-foreground">Exports</h2>
            <p className="mt-2 text-sm text-muted-foreground">Download CSV files of the records you can see.</p>
          </Link>
        ) : null}
      </div>

      <section className="mt-8 border-t border-border pt-4" aria-labelledby="account-heading">
        <h2 id="account-heading" className="text-xs font-medium uppercase tracking-[0.08em] text-muted-foreground">Your Account</h2>
        <dl className="mt-2 grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <div className="min-w-0">
            <dt className="text-xs text-muted-foreground">Signed In As</dt>
            <dd className="truncate text-foreground">{user.email}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Role</dt>
            <dd className="text-foreground">{ROLE_LABEL[membership.role]}{membership.role === "resource_manager" ? ` · fee and budget access ${membership.commercialAccess ? "granted" : "not granted"}` : ""}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Business Timezone</dt>
            <dd className="text-foreground">{tenant.timezone}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Currency</dt>
            <dd className="text-foreground">{tenant.baseCurrency}</dd>
          </div>
        </dl>
        {isAdmin ? (
          <p className="mt-3 text-xs text-muted-foreground">
            Invite colleagues and manage roles in{" "}
            <Link to="/t/$tenantId/settings/users" params={{ tenantId }} className="font-medium text-primary underline-offset-4 hover:underline">Settings → Users</Link>.
          </p>
        ) : null}
      </section>
    </div>
  );
}

function useWeek() {
  const { ctx, tenantId } = useTenant();
  const days = weekDates(todayIn(ctx.tenant!.timezone));
  return { tenantId, days };
}

function WeekCard({ team }: { team: boolean }) {
  const { tenantId, days } = useWeek();
  const { user } = useTenant();
  const people = useQuery(employeesQuery(tenantId));
  const patterns = useQuery(patternsQuery(tenantId));
  const allocs = useQuery(teamWeekAllocationsQuery(tenantId, days[0]!, days[6]!));
  const avq = useAvailability(tenantId, days[0]!, days[6]!);
  const av = avq.av ?? NO_AVAILABILITY;
  const ready = people.data && patterns.data && allocs.data && avq.av;
  const list = (people.data ?? []).filter((e) => (team ? e.active : e.user_id === user.id));
  const figs = list.flatMap((e) => days.map((d) => dayFigures(
    (allocs.data ?? []).filter((a) => a.employee_id === e.id && a.allocation_date === d).map((a) => a.hours),
    availableHours(patterns.data?.get(e.id) ?? [], av, e.id, d))));
  // The team card uses the My Team rules, so a person with no working hours set is never counted as over capacity.
  const tw = team && ready ? teamWeek(people.data ?? [], patterns.data ?? new Map(), allocs.data ?? [], days, av) : null;
  const total = tw ? { allocated: tw.planned, capacity: tw.capacity } : sumDays(figs);
  const overDays = tw ? tw.rows.reduce((n, r) => n + r.overDays + r.clashDays, 0) : figs.filter((f) => f.overAllocation > 0).length;
  return (
    <Link to={team ? "/t/$tenantId/team" : "/t/$tenantId/planner"} params={{ tenantId }} className="rounded-lg border border-border bg-card p-5 shadow-card hover:border-primary">
      <h2 className="font-display text-lg font-bold text-foreground">{team ? "Team This Week" : "My Week"}</h2>
      <p className="text-xs text-muted-foreground">{formatDateGB(days[0]!)} – {formatDateGB(days[6]!)}</p>
      {avq.error ? <p className="mt-3 text-sm text-destructive">This week's availability didn't load.</p> : !ready ? <p className="mt-3 text-sm text-muted-foreground">Loading…</p> : !team && list.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">You aren't linked to an employee record yet.</p>
      ) : (
        <>
          <p className="mt-2 font-display text-3xl font-bold tabular-nums text-foreground">{total.allocated} / {total.capacity} h</p>
          <p className="text-xs text-muted-foreground">allocated / available hours{team ? ` across ${list.length} people` : ""}</p>
          {tw?.unknown ? <p className="text-xs text-muted-foreground">{tw.unknown} with no working hours set, not included in working hours</p> : null}
          <p className={overDays ? "mt-2 flex items-center gap-1.5 text-sm font-medium text-destructive" : "mt-2 flex items-center gap-1.5 text-sm text-muted-foreground"}>
            {overDays ? <AlertTriangle className="size-4" aria-hidden /> : null}
            {overDays ? `${overDays} over-capacity or clashing ${overDays === 1 ? "day" : "days"}` : "No over-capacity or clashing days"}
          </p>
        </>
      )}
    </Link>
  );
}

function CommercialCard() {
  const { tenantId } = useTenant();
  const projects = useQuery(projectsQuery(tenantId));
  const comm = useQuery({
    queryKey: ["tenant", tenantId, "commercials", "overview"],
    queryFn: async () => {
      const { data, error } = await supabase.from("project_commercials").select("project_id, agreed_fee, budget_hours").eq("tenant_id", tenantId);
      if (error) throw error;
      return data ?? [];
    },
  });
  const live = (projects.data ?? []).filter((p) => p.status === "active" || p.status === "on_hold");
  const byProject = new Map((comm.data ?? []).map((c) => [c.project_id, c]));
  const fee = live.reduce((s, p) => s + Number(byProject.get(p.id)?.agreed_fee ?? 0), 0);
  const hours = live.reduce((s, p) => s + Number(byProject.get(p.id)?.budget_hours ?? 0), 0);
  const missing = live.filter((p) => byProject.get(p.id)?.agreed_fee == null).length;
  return (
    <section className="rounded-lg border border-border bg-card p-5 shadow-card" aria-labelledby="comm-heading">
      <h2 id="comm-heading" className="text-sm font-semibold text-foreground">Fees On Active And On-hold Projects</h2>
      {!projects.data || !comm.data ? <p className="mt-3 text-sm text-muted-foreground">Loading…</p> : (
        <>
          <p className="mt-2 font-display text-3xl font-bold tabular-nums text-foreground">{formatGBP(fee)}</p>
          <p className="text-xs text-muted-foreground">{roundHours(hours)} budget hours across {live.length} {live.length === 1 ? "project" : "projects"}</p>
          {missing ? <p className="mt-2 text-sm text-muted-foreground">{missing} without an agreed fee</p> : null}
        </>
      )}
    </section>
  );
}

function ClientsProjectsCard() {
  const { ctx, tenantId } = useTenant();
  const showProjects = ctx.access ? can(ctx.access, "projects.view_allocated") : false;
  const showClients = ctx.access ? can(ctx.access, "clients.view") : false;
  const projects = useQuery({ ...projectsQuery(tenantId), enabled: showProjects });
  const clients = useQuery({ ...clientsQuery(tenantId), enabled: showClients });
  if (!showProjects) return null;
  const activeProjects = projects.data?.filter((p) => p.status === "active").length;
  const activeClients = clients.data?.filter((c) => c.active).length;
  return (
    <section className="grid gap-4 sm:grid-cols-2" aria-label="Clients and projects">
      <Link to="/t/$tenantId/projects" params={{ tenantId }} className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-5 rounded-lg border border-border bg-card p-5 shadow-card hover:border-primary">
        <Folder className="size-11 text-primary" strokeWidth={1.4} aria-hidden />
        <span className="min-w-0 border-l border-border pl-5">
          <span className="block font-display text-[15px] font-semibold text-foreground">{showClients ? "Active projects" : "Your active projects"}</span>
          <span className="block font-display text-4xl font-bold tabular-nums text-foreground">{activeProjects ?? "…"}</span>
        </span>
      </Link>
      {showClients ? (
        <Link to="/t/$tenantId/clients" params={{ tenantId }} className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-5 rounded-lg border border-border bg-card p-5 shadow-card hover:border-primary">
          <Briefcase className="size-11 text-primary" strokeWidth={1.4} aria-hidden />
          <span className="min-w-0 border-l border-border pl-5">
            <span className="block font-display text-[15px] font-semibold text-foreground">Active clients</span>
            <span className="block font-display text-4xl font-bold tabular-nums text-foreground">{activeClients ?? "…"}</span>
          </span>
        </Link>
      ) : null}
    </section>
  );
}
