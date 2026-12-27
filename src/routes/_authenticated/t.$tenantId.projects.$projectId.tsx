import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/app/page-header";
import { RequireModule } from "@/components/app/require-module";
import { ProjectForm, SubmitButton, type ProjectFormValues } from "@/components/projects/project-form";
import { ProjectStatusBadge } from "@/components/projects/project-status-badge";
import { Button } from "@/components/ui/button";
import { useTenant } from "@/lib/use-tenant";
import { can } from "@/lib/domain/permissions";
import { allowedStatusTransitions, PROJECT_STATUS_LABEL, type ProjectStatus } from "@/lib/domain/projects";
import { formatDateGB, todayIn } from "@/lib/domain/dates";
import { projectNext } from "@/lib/domain/project-register";
import { opportunitiesQuery } from "@/lib/opportunities-data";
import { friendlyError, StaleRecordError } from "@/lib/db-errors";
import { clientsQuery, projectsQuery } from "@/lib/projects-data";
import { employeesQuery } from "@/lib/people";
import { ProjectCommercials } from "@/components/commercial/project-commercials";
import { FeeManagement } from "@/components/fees/fee-management";
import { ProjectFinancials } from "@/components/finance/project-financials";
import { canSeeFinance, canSeeOpportunities } from "@/lib/domain/navigation";
import { KeyDatesCard, OrganisationsCard, ProjectDashboard, ProjectDetailsCard, ProjectModulesCard, TeamCard } from "@/components/project-setup/project-workspace";
import { projectDetailQuery, projectKeyDatesQuery, projectModulesQuery } from "@/lib/project-setup-data";
import { ReportsPanel } from "@/components/reports/reports-panel";
import type { ReportModule } from "@/lib/domain/reports";
import { RegisterPanel } from "@/components/registers/register-panel";
import { REGISTER_MODULES, REGISTERS } from "@/lib/domain/registers";
import { ChangeRegister } from "@/components/drawings/change-register";
import { DrawingRegister } from "@/components/drawings/drawing-register";
import { ProjectFilesPanel } from "@/components/project-files/project-files-panel";
import { SharePointFolder } from "@/components/projects/sharepoint-folder";
import { fileModuleAccess, type FileModuleId, inProjectMenus } from "@/lib/domain/project-files";
import { CommercialForecastCard } from "@/components/dashboard/commercial-forecast-card";
import { MilestonesPanel } from "@/components/dashboard/milestones-panel";
import { HealthCard } from "@/components/dashboard/health-card";
import { LiveDashboard } from "@/components/dashboard/live-dashboard";
import { dashboardSettingsQuery } from "@/lib/dashboard-settings-data";
import { returnSearch } from "@/lib/domain/project-register";
import { SectionHeading, useSectionNav } from "@/components/app/section-nav";
import { AppointmentsPanel } from '@/components/clients/appointments-panel';
import { ProjectWorkflow } from "@/components/commission/project-workflow";
import { commissionStateQuery } from "@/lib/commission-data";
import { WorkflowSummary } from "@/components/commission/workflow";
import { currentAction, stageNo } from "@/lib/domain/commission";
import { ProgrammeMovement } from "@/components/commission/programme-movement";

interface ProjectSearch { tab?: string; more?: true; /** The register view this project was opened from. */ from?: string }

export const Route = createFileRoute("/_authenticated/t/$tenantId/projects/$projectId")({
  // The section on show lives in the address, so refresh, back and a shared link all open the same section.
  validateSearch: (search: Record<string, unknown>): ProjectSearch => {
    const tab = search["tab"];
    return { ...(typeof tab === "string" && /^[a-z_]{1,40}$/.test(tab) && tab !== "dashboard" ? { tab } : {}), ...(search["more"] === true || search["more"] === 1 ? { more: true as const } : {}), ...returnSearch(search["from"]) };
  },
  head: () => ({
    meta: [
      { title: "Project — Emerald Rock OS" },
      { name: "description", content: "Project details, status and planned dates." },
      { property: "og:title", content: "Project — Emerald Rock OS" },
      { property: "og:description", content: "Project details, status and planned dates." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: () => (
    <RequireModule module="clients_projects">
      <ProjectPage />
    </RequireModule>
  ),
});

const STATUS_WARNING: Partial<Record<ProjectStatus, string>> = {
  completed: "Completed projects can't receive new work.",
  archived: "Archived projects are hidden from the open list and can't receive new work.",
  on_hold: "Booking new work on an On Hold project will need confirmation.",
  draft: "Draft projects can't receive work.",
};

function ProjectPage() {
  const { projectId } = Route.useParams();
  const { ctx, tenantId } = useTenant();
  const qc = useQueryClient();
  const manage = ctx.access ? can(ctx.access, "projects.manage") : false;
  // Only Owner/Admins decide who is on a project team; the database refuses everyone else.
  const assign = ctx.access ? can(ctx.access, "projects.assign") : false;
  const projects = useQuery(projectsQuery(tenantId));
  const clients = useQuery({ ...clientsQuery(tenantId), enabled: manage });
  const people = useQuery({ ...employeesQuery(tenantId), enabled: manage });
  const [editing, setEditing] = useState(false);
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const requested = search.tab ?? "dashboard";
  // Each section is its own page: choosing one goes to the top of that section and nothing else is drawn.
  const keep = search.from ? { from: search.from } : {};
  const setTab = (value: string) => void navigate({ to: ".", search: value === "dashboard" ? keep : { tab: value, ...keep } });
  const pipeline = canSeeOpportunities(ctx.access);
  const opps = useQuery({ ...opportunitiesQuery(tenantId), enabled: pipeline });
  const enquiry = pipeline ? opps.data?.find((o) => o.project_id === projectId) ?? null : null;
  const keyDates = useQuery(projectKeyDatesQuery(tenantId, projectId));
  // Record to open after a dashboard click; `n` makes repeat clicks on the same record re-open it.
  const [focus, setFocus] = useState<{ id: string; n: number } | null>(null);
  const openRecord = (module: string, id: string) => { setTab(module === "change_control" ? "changes" : module); setFocus((f) => ({ id, n: (f?.n ?? 0) + 1 })); };
  const p = projects.data?.find((x) => x.id === projectId);
  const detail = useQuery({ ...projectDetailQuery(tenantId, projectId), enabled: !!p });
  const workflow = useQuery({ ...commissionStateQuery(tenantId, { projectId }), enabled: !!p });
  const workflowArchived = !!workflow.data?.id && workflow.data.stage === "archive";
  const archived = p?.status === "archived" || workflowArchived;
  const canManageProject = !archived && (manage || detail.data?.myRole === "project_admin");
  const projectMods = useQuery(projectModulesQuery(tenantId, projectId));
  const dashboardSettings = useQuery(dashboardSettingsQuery(tenantId));
  const canContribute = !archived && (manage || detail.data?.myRole === "project_admin" || detail.data?.myRole === "member");
  const fileTabs = (["photos", "documents"] as FileModuleId[]).map((id) => ({
    id, label: id === "photos" ? "Photos" : "Documents",
    access: fileModuleAccess({
      businessOn: ctx.access?.enabledModules.has(id) ?? false, projectOn: projectMods.data?.has(id) ?? false,
      canView: true, canContribute, canManage: canManageProject,
    }),
  })).filter((t) => inProjectMenus(t.access));
  const changeAccess = fileModuleAccess({
    businessOn: ctx.access?.enabledModules.has("change_control") ?? false, projectOn: projectMods.data?.has("change_control") ?? false,
    canView: true, canContribute: canManageProject, canManage: canManageProject,
  });
  const drawingsAccess = fileModuleAccess({
    businessOn: ctx.access?.enabledModules.has("drawings") ?? false, projectOn: projectMods.data?.has("drawings") ?? false,
    canView: true, canContribute, canManage: canManageProject,
  });

  const reportTabs = (["progress_reports", "delay_reports"] as ReportModule[]).map((id) => ({
    id, label: id === "progress_reports" ? "Progress Reports" : "Delay Reports",
    access: fileModuleAccess({
      businessOn: ctx.access?.enabledModules.has(id) ?? false, projectOn: projectMods.data?.has(id) ?? false,
      canView: true, canContribute, canManage: canManageProject,
    }),
  })).filter((t) => inProjectMenus(t.access));
  const registerTabs = REGISTER_MODULES.map((id) => ({
    id, label: REGISTERS[id].label,
    access: fileModuleAccess({
      businessOn: ctx.access?.enabledModules.has(id) ?? false, projectOn: projectMods.data?.has(id) ?? false,
      canView: true, canContribute, canManage: canManageProject,
    }),
  })).filter((t) => inProjectMenus(t.access));
  const tabItems = [
    { value: "dashboard", label: "Dashboard" },
    { value: "workflow", label: "Workflow" },
    { value: "details", label: "Details" },
    ...(ctx.access && can(ctx.access, "commercial.view") ? [{ value: "financials", label: "Financials" }] : []),
    { value: "team", label: "Project Team" },
    ...(manage || detail.data?.myRole === "project_admin" ? [{ value: "appointments", label: "Appointments" }] : []),
    ...fileTabs.map((t) => ({ value: t.id as string, label: t.label })),
    ...(inProjectMenus(drawingsAccess) ? [{ value: "drawings", label: "Drawings" }] : []),
    ...reportTabs.map((t) => ({ value: t.id as string, label: t.label })),
    ...registerTabs.map((t) => ({ value: t.id as string, label: t.label })),
    ...(inProjectMenus(changeAccess) ? [{ value: "changes", label: "Change Register" }] : []),
    ...(manage || detail.data?.myRole === "project_admin" ? [{ value: "setup", label: "Setup" }] : []),
  ];
  const known = tabItems.some((t) => t.value === requested);
  const tab = known ? requested : "";
  useSectionNav({ parent: "projects", title: p ? p.reference : "Project", items: p ? tabItems : [], active: tab, onSelect: setTab });
  const dashModules = [
    ...reportTabs.map((t) => ({ id: t.id as string, label: t.label })),
    ...registerTabs.map((t) => ({ id: t.id as string, label: t.label })),
    ...(inProjectMenus(changeAccess) ? [{ id: "change_control", label: "Change Register" }] : []),
  ];
  const photosOn = (ctx.access?.enabledModules.has("photos") ?? false) && (projectMods.data?.has("photos") ?? false);

  const save = useMutation({
    mutationFn: async (patch: Partial<ProjectFormValues> & { status?: ProjectStatus }) => {
      const { data, error } = await supabase.from("projects").update(patch).eq("id", projectId).eq("version", p!.version).select("id");
      if (error) throw error;
      if (!data?.length) throw new StaleRecordError();
    },
    onSuccess: () => { toast.success("Project saved."); setEditing(false); },
    onError: (e) => toast.error(friendlyError(e)),
    onSettled: () => qc.invalidateQueries({ queryKey: ["tenant", tenantId, "projects"] }),
  });

  if (projects.isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (projects.error) return <p className="text-sm text-destructive">{friendlyError(projects.error)}</p>;
  if (!p) {
    return (
      <PageHeader title="Project Not Found" description={<>This project doesn't exist in this business or you can't see it. <Link to="/t/$tenantId/projects" params={{ tenantId }} className="underline">Back To Projects</Link></>} />
    );
  }

  const pm = people.data?.find((e) => e.id === p.project_manager_id)?.full_name;
  const changeStatus = (to: ProjectStatus) => {
    const extra = STATUS_WARNING[to] ? ` ${STATUS_WARNING[to]}` : "";
    if (window.confirm(`Change ${p.reference} to ${PROJECT_STATUS_LABEL[to]}?${extra}`)) save.mutate({ status: to });
  };
  const timezone = ctx.tenant!.timezone;
  const props = { tenantId, projectId, timezone, businessModules: ctx.access?.enabledModules ?? new Set(), canManage: canManageProject, isManager: manage && !archived };
  const commercial = !!ctx.access && can(ctx.access, "commercial.view");
  const legacyNext = projectNext(p.status, (keyDates.data ?? []).filter((d) => !d.achieved_on), todayIn(timezone));
  const next = workflow.data?.id ? { nextStep: currentAction(workflow.data), nextDate: workflow.data.stage === "archive" ? null : workflow.data.action_due, overdue: workflow.data.stage !== "archive" && !!workflow.data.action_due && workflow.data.action_due < todayIn(timezone), needsNext: false } : legacyNext;
  const label = tabItems.find((t) => t.value === tab)?.label;
  const fileTab = fileTabs.find((t) => t.id === tab);
  const reportTab = reportTabs.find((t) => t.id === tab);
  const registerTab = registerTabs.find((t) => t.id === tab);

  return (
    <>
      <PageHeader title={`${p.reference} · ${p.name}`} status={<ProjectStatusBadge status={p.status} />} />
      {workflow.data?.id && tab !== "workflow" ? <WorkflowSummary target={{ projectId }}><Button size="sm" variant="outline" onClick={() => setTab("workflow")}>{archived ? "View Archive And History" : "Continue The Workflow"}</Button></WorkflowSummary> : null}
      {archived ? <p role="status" className="mb-4 rounded-md border bg-muted/40 p-3 text-sm text-foreground">Archived: this project is read-only. History and downloads remain available.</p> : null}
      {/* Sections that draw their own heading are not named twice. */}
      {label && tab !== "team" && tab !== "appointments" ? <SectionHeading id="project-section" label={label} /> : null}

      {!known ? (
        projectMods.isPending || detail.isPending ? <p className="text-sm text-muted-foreground">Loading…</p> : (
          <section aria-label="Section not available" className="rounded-lg border border-dashed p-5 text-sm">
            <p className="font-medium text-foreground">This section isn't available on this project.</p>
            <p className="mt-1 text-muted-foreground">It may be switched off for the project or the business, or it isn't open to you.</p>
            <Button className="mt-3" size="sm" variant="outline" onClick={() => setTab("dashboard")}>Go To The Project Dashboard</Button>
          </section>
        )
      ) : null}

      {tab === "workflow" ? <ProjectWorkflow projectId={projectId} project={p} canManage={manage || detail.data?.myRole === "project_admin"} people={people.data ?? []} budgetHours={enquiry?.final_budget_hours ?? null} keep={keep}
        onTab={setTab} tabs={new Set(tabItems.map((t) => t.value))} /> : null}

      {tab === "dashboard" ? (
        <div className="space-y-4">
          <section aria-label="Project essentials" className="rounded-lg border bg-card p-5">
            <dl className="grid gap-x-8 gap-y-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
              <div className="sm:col-span-2">
                <dt className="text-muted-foreground">Next Action</dt>
                <dd className="mt-1 text-base font-semibold text-foreground">
                  {next.needsNext ? <button type="button" className="text-primary underline underline-offset-4" onClick={() => setTab("setup")}>{next.nextStep}</button> : next.nextStep}
                  {next.nextDate ? <span className={next.overdue ? "block text-sm font-semibold text-destructive" : "block text-sm font-normal text-muted-foreground"}>{next.overdue ? "Overdue: " : "Due "}{formatDateGB(next.nextDate)}</span> : null}
                  {next.needsNext ? <span className="block text-sm font-normal text-muted-foreground">No key date is outstanding. Add one under Setup.</span> : null}
                </dd>
              </div>
              <Item label="Client" value={p.client_name ?? "No client (internal)"} />
              <Item label="Dates" value={`${formatDateGB(p.start_date)} to ${formatDateGB(p.planned_finish_date)}`} />
            </dl>
          </section>
          <ProjectDashboard {...props} />
          {ctx.access && can(ctx.access, "allocations.view_all") ? (
            <p className="text-sm text-muted-foreground">Work for this project is booked and changed in the <Link to="/t/$tenantId/planner" params={{ tenantId }} className="font-medium text-foreground underline underline-offset-4">Planner</Link>.</p>
          ) : null}
          <div>
            <Button variant="outline" size="sm" aria-expanded={!!search.more} onClick={() => void navigate({ to: ".", replace: true, search: search.more ? keep : { more: true, ...keep } })}>
              {search.more ? "Hide Detailed Analytics" : "Show Detailed Analytics"}
            </Button>
          </div>
          {search.more ? (
            <section aria-label="Detailed analytics" className="space-y-4">
              {dashboardSettings.error ? <p className="text-sm text-destructive">{friendlyError(dashboardSettings.error)}</p> : !dashboardSettings.data ? <p className="text-sm text-muted-foreground">Loading dashboard settings…</p> : dashboardSettings.data.config.widgets.map((widget) => {
                const config = dashboardSettings.data.config;
                if (widget === "health") return <HealthCard key={widget} tenantId={tenantId} projectId={projectId} onOpenRecord={openRecord} onOpenSection={(section) => { document.querySelector(`[aria-label="${section === "milestones" ? "Milestones" : "Commercial forecast"}"]`)?.scrollIntoView({ block: "start" }); }} />;
                // Photos belong to the Photos section only, so the activity feed here leaves them out.
                if (widget === "live") return <LiveDashboard key={widget} tenantId={tenantId} projectId={projectId} timezone={timezone} modules={dashModules} settings={config} photosActive={false} onOpenRecord={openRecord} onOpenModule={(id) => setTab(id === "change_control" ? "changes" : id)} />;
                if (widget === "milestones") { const prog = registerTabs.find((t) => t.id === "programmes"); return prog ? <MilestonesPanel key={widget} tenantId={tenantId} projectId={projectId} timezone={timezone} canContribute={prog.access.canUpload} canManage={canManageProject} historicOnly={false} staleDays={config.freshness.milestones} /> : null; }
                if (widget === "commercial") return ctx.access && can(ctx.access, "commercial.view") ? <CommercialForecastCard key={widget} tenantId={tenantId} projectId={projectId} canEdit={!archived && can(ctx.access, "commercial.edit")} changesVisible={inProjectMenus(changeAccess)} changesEditable={inProjectMenus(changeAccess)} staleDays={config.freshness.commercial} timezone={timezone} /> : null;
                return null;
              })}
            </section>
          ) : null}
        </div>
      ) : null}

      {tab === "details" ? (
        <div className="space-y-4">
          {manage && p.status === "archived" && !workflowArchived ? <Button size="sm" variant="outline" disabled={save.isPending} onClick={() => changeStatus("draft")}>Restore To Draft</Button> : null}
          {manage && !archived ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm text-muted-foreground">Change status:</span>
              {allowedStatusTransitions(p.status).map((s) => (
                <Button key={s} variant="outline" size="sm" disabled={save.isPending} onClick={() => changeStatus(s)}>{PROJECT_STATUS_LABEL[s]}</Button>
              ))}
              {!editing ? <Button size="sm" className="ml-auto" onClick={() => setEditing(true)}>Edit Details</Button> : null}
            </div>
          ) : null}
          {editing ? (
            <section className="rounded-lg border bg-card p-5">
              <ProjectForm
                id="edit-project"
                initial={{ name: p.name, client_id: p.client_id, project_manager_id: p.project_manager_id, start_date: p.start_date, planned_finish_date: p.planned_finish_date, scope: p.scope }}
                clients={clients.data ?? []}
                managers={people.data ?? []}
                onSubmit={(v) => save.mutate(v)}
              />
              <div className="mt-4 flex gap-2">
                <SubmitButton form="edit-project" pending={save.isPending} label="Save Project" />
                <Button variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
              </div>
            </section>
          ) : (
            <section aria-label="Project overview" className="divide-y rounded-lg border bg-card">
              <dl className="grid gap-x-8 gap-y-4 p-5 text-sm sm:grid-cols-2 lg:grid-cols-4">
                <Item label="Reference" value={<><span className="font-mono">{p.reference}</span>{p.aliases.length ? <span className="block text-xs text-muted-foreground">Formerly {p.aliases.join(", ")}</span> : null}</>} />
                <Item label="Client" value={p.client_name ?? "No client (internal)"} />
                <Item label="Start Date" value={formatDateGB(p.start_date)} />
                <Item label="Planned Finish Date" value={formatDateGB(p.planned_finish_date)} />
                {manage ? <Item label="Project Manager" value={pm ?? "Not set"} /> : null}
                {enquiry ? <Item label="Enquiry" value={<Link to="/t/$tenantId/opportunities/$opportunityId" params={{ tenantId, opportunityId: enquiry.id }} search={keep} className="font-medium text-primary underline underline-offset-4">Open the enquiry this project came from</Link>} /> : null}
                <div className="sm:col-span-2 lg:col-span-4">
                  <dt className="text-muted-foreground">Scope</dt>
                  <dd className="mt-1 whitespace-pre-wrap text-foreground">{p.scope || "—"}</dd>
                </div>
              </dl>
              <div className="p-5"><ProjectDetailsCard bare {...props} /></div>
            </section>
          )}
          <SharePointFolder tenantId={tenantId} projectId={projectId} canEdit={canManageProject} />
        </div>
      ) : null}

      {tab === "financials" && ctx.access && commercial ? (
        <section aria-label="Fees, budget and financials" className="divide-y rounded-lg border bg-card">
          <div className="p-5"><ProjectCommercials bare tenantId={tenantId} projectId={projectId} canEdit={!archived && can(ctx.access, "commercial.edit")} /></div>
          <div className="p-5"><FeeManagement bare tenantId={tenantId} projectId={projectId} canEdit={!archived && can(ctx.access, "commercial.edit")} finance={canSeeFinance(ctx.access)} /></div>
          {canSeeFinance(ctx.access) ? <div className="p-5"><ProjectFinancials bare tenantId={tenantId} projectId={projectId} /></div> : null}
        </section>
      ) : null}

      {tab === "team" ? <TeamCard {...props} canAssign={assign && !archived} /> : null}
      {tab === "appointments" ? <AppointmentsPanel tenantId={tenantId} projectId={projectId} canManage={canManageProject} commercial={commercial} /> : null}
      {fileTab?.id === "documents" ? <SharePointFolder variant="bar" tenantId={tenantId} projectId={projectId} canEdit={false} /> : null}
      {fileTab ? <ProjectFilesPanel key={fileTab.id} tenantId={tenantId} projectId={projectId} module={fileTab.id} canUpload={fileTab.access.canUpload && !archived} historicOnly={fileTab.access.historicOnly} timezone={timezone} focus={focus} /> : null}
      {tab === "drawings" && drawingsAccess.visible ? (
        <DrawingRegister tenantId={tenantId} projectId={projectId} timezone={timezone} canContribute={drawingsAccess.canUpload} canManage={canManageProject} historicOnly={drawingsAccess.historicOnly} changeModuleOn={inProjectMenus(changeAccess)} />
      ) : null}
      {reportTab ? (
        <ReportsPanel key={reportTab.id} tenantId={tenantId} projectId={projectId} module={reportTab.id} timezone={timezone}
          project={{ reference: p.reference, name: p.name }}
          brand={{ businessName: ctx.tenant!.displayName, colour: ctx.tenant!.brandColour, logoPath: ctx.tenant!.logoPath }}
          canContribute={reportTab.access.canUpload} canIssue={canManageProject} historicOnly={reportTab.access.historicOnly} photosAvailable={photosOn} focus={focus} />
      ) : null}
      {registerTab?.id === "programmes" ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-4">
          <p className="min-w-0 flex-1 text-sm text-muted-foreground"><span className="font-semibold text-foreground">PlanSure — Programme Integrity.</span> Screen a programme file against the Emerald Rock profile and see the evidence behind every check. Session only: it doesn't change this register.</p>
          <Button asChild variant="outline" className="h-11"><Link to="/t/$tenantId/integrity" params={{ tenantId }} search={{ project: projectId }}>Check A Programme File In PlanSure</Link></Button>
        </div>
      ) : null}
      {registerTab?.id === "programmes" ? <ProgrammeMovement tenantId={tenantId} projectId={projectId} /> : null}
      {registerTab ? <RegisterPanel key={registerTab.id} tenantId={tenantId} projectId={projectId} module={registerTab.id} timezone={timezone} canContribute={registerTab.access.canUpload} canManage={canManageProject} historicOnly={registerTab.access.historicOnly} focus={focus} /> : null}
      {tab === "changes" && changeAccess.visible ? <ChangeRegister tenantId={tenantId} projectId={projectId} timezone={timezone} canEdit={canManageProject} historicOnly={changeAccess.historicOnly} focus={focus} /> : null}
      {tab === "setup" ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <OrganisationsCard {...props} />
          <KeyDatesCard {...props} />
          <div className="lg:col-span-2"><ProjectModulesCard {...props} /></div>
        </div>
      ) : null}
    </>
  );
}

function Item({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-foreground">{value}</dd>
    </div>
  );
}
