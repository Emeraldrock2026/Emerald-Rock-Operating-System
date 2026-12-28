import { SharePointSetupField, SetupTeamReminder } from "@/components/projects/sharepoint-folder";
import { checkSetupSharePointLink } from "@/lib/domain/sharepoint-link";
import { saveSharePointLinkAtSetup } from "@/lib/sharepoint-link-data";
import { ChevronDown, Plus } from "lucide-react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/app/page-header";
import { RequireModule } from "@/components/app/require-module";
import { ProjectForm, SubmitButton, type ProjectFormValues } from "@/components/projects/project-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useTenant } from "@/lib/use-tenant";
import { can } from "@/lib/domain/permissions";
import { buildRegister, encodeReturn, filterRegister, registerCounts, validRegisterFilter, REGISTER_GROUPS, REGISTER_GROUP_LABEL, STAGE_KEYS, stageKeyLabel, winRate, type RegisterFilter, type RegisterGroup } from "@/lib/domain/project-register";
import { canSeeOpportunities, projectTools } from "@/lib/domain/navigation";
import { rememberRegister } from "@/lib/register-return";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { opportunitiesQuery } from "@/lib/opportunities-data";
import { cn } from "@/lib/utils";
import { addDays, formatDateGB, todayIn } from "@/lib/domain/dates";
import { friendlyError } from "@/lib/db-errors";
import { clientsQuery, openKeyDatesQuery, projectsQuery } from "@/lib/projects-data";
import { employeesQuery } from "@/lib/people";
import { projectTemplatesQuery } from "@/lib/project-setup-data";
import { CodeFields, ReferencePreview } from "@/components/numbering/code-fields";
import { numberingState, previewNextReference, SECTORS, SERVICES } from "@/lib/domain/project-numbering";
import { numberingQuery, registerQuery } from "@/lib/numbering-data";
import { OpportunityFormDialog } from "@/components/opportunities/opportunity-dialogs";
import { overviewQuery } from "@/lib/commission-data";
import { STAGES as WORKFLOW_STAGES, STAGE_LABEL as WORKFLOW_LABEL, stagePosition } from "@/lib/domain/commission";

type RegisterSearch = RegisterFilter;

export const Route = createFileRoute("/_authenticated/t/$tenantId/projects/")({
  validateSearch: (search: Record<string, unknown>): RegisterSearch => validRegisterFilter(search),
  head: () => ({
    meta: [
      { title: "Project Register — Emerald Rock OS" },
      { name: "description", content: "Every enquiry and project in one register, from receipt to archive, with its stage, owner and next step." },
      { property: "og:title", content: "Project Register — Emerald Rock OS" },
      { property: "og:description", content: "Every enquiry and project in one register, from receipt to archive, with its stage, owner and next step." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: () => (
    <RequireModule module="clients_projects">
      <ProjectsPage />
    </RequireModule>
  ),
});

const ALL = "__all__";
const NONE = "__none__";
const PILL: Record<RegisterGroup, string> = {
  enquiry: "border-primary/40 bg-primary/10 text-foreground", won: "border-warning/50 bg-warning/15 text-foreground", live: "border-success/40 bg-success/15 text-foreground",
  closed: "border-border bg-muted text-muted-foreground", unsuccessful: "border-border bg-muted text-muted-foreground",
};
const COLS = "lg:grid-cols-[10.5rem_minmax(0,1.7fr)_minmax(0,1fr)_minmax(0,0.9fr)_minmax(0,1.5fr)_minmax(0,0.9fr)_minmax(0,1fr)]";
const CELL_LABEL = "text-xs font-medium uppercase tracking-wide text-muted-foreground lg:hidden";
const codeText = (list: typeof SECTORS, code: string) => { const c = list.find((x) => x.code === code); return c ? `${c.code} · ${c.label}` : code; };

function ProjectsPage() {
  const { ctx, tenantId } = useTenant();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const viewAll = ctx.access ? can(ctx.access, "projects.view_all") : false;
  const manage = ctx.access ? can(ctx.access, "projects.assign") : false;
  const admin = ctx.access ? can(ctx.access, "tenant.settings.manage") : false;
  // Mirrors the database gate. Enquiries, their clients and the people list are never requested for anyone without pipeline access.
  const pipeline = canSeeOpportunities(ctx.access);
  const named = viewAll || pipeline;
  const projects = useQuery(projectsQuery(tenantId));
  const opps = useQuery({ ...opportunitiesQuery(tenantId), enabled: pipeline });
  const clients = useQuery({ ...clientsQuery(tenantId), enabled: named });
  const people = useQuery({ ...employeesQuery(tenantId), enabled: named });
  const keyDates = useQuery(openKeyDatesQuery(tenantId));
  const numbering = useQuery({ ...numberingQuery(tenantId), enabled: admin });
  const standard = admin && numberingState(numbering.data?.settings) !== "off";
  const [creating, setCreating] = useState(false);
  const [enquiring, setEnquiring] = useState(false);
  const goTo = useNavigate();
  // One read of every workflow this person may see: the stage, action, owner and due date shown here are the same ones the enquiry and the project show.
  const workflow = useQuery(overviewQuery(tenantId));
  const today = todayIn(ctx.tenant?.timezone ?? "Europe/London");
  const loading = projects.isPending || (pipeline && opps.isPending);
  const error = projects.error ?? (pipeline ? opps.error : null);
  const all = useMemo(() => buildRegister(projects.data ?? [], pipeline ? opps.data ?? [] : null, today, (id) => clients.data?.find((c) => c.id === id)?.name ?? null, { standard, keyDates: keyDates.data ?? [], workflow: workflow.data ?? [] }),
    [projects.data, opps.data, pipeline, today, clients.data, standard, keyDates.data, workflow.data]);
  const counts = registerCounts(all);
  const show = search.show ?? "all";
  const rows = filterRegister(all, search);
  const rate = winRate(rows);
  const filtered = Object.keys(search).length > 0;
  useEffect(() => { rememberRegister(tenantId, search); }, [tenantId, search]);
  // Detail pages carry the current filters, so Back returns here even after a refresh.
  const ret = encodeReturn(search);
  const from = ret ? { from: ret } : {};
  const set = (patch: Partial<Record<keyof RegisterSearch, string | undefined>>) => void navigate({ to: ".", replace: true, search: (prev) => {
    const next = { ...prev, ...patch };
    return Object.fromEntries(Object.entries(next).filter(([, v]) => v !== undefined && v !== "" && v !== "all")) as RegisterSearch;
  } });
  const person = (id: string | null) => (id ? people.data?.find((e) => e.id === id)?.full_name ?? null : null);
  const groups = REGISTER_GROUPS.filter((g) => counts[g] > 0 || g === show);
  const stages = STAGE_KEYS.filter((k) => k === show || all.some((r) => r.stageKey === k));
  const leads = (people.data ?? []).filter((e) => e.id === search.lead || all.some((r) => r.ownerId === e.id));
  const sectors = [...new Set(all.map((r) => r.sector).filter((x): x is string => !!x))].sort();
  const services = [...new Set(all.map((r) => r.service).filter((x): x is string => !!x))].sort();
  const gaps = all.filter((r) => r.refGap).length;
  const tools = projectTools(ctx.access);
  const primaryNewProject = manage && !pipeline;

  return (
    <>
      <PageHeader
        title={viewAll ? "Project Register" : "My Projects"}
        description={pipeline ? "Every enquiry and project in one place, from the day it arrives to the day it is archived. Unsuccessful enquiries stay on the register."
          : viewAll ? "Every project in this business. References are given automatically and never reused." : "Projects an Owner/Admin has added you to. Being booked on a project does not show it here."}
        actions={<>
          {pipeline ? <Button onClick={() => setEnquiring(true)}><Plus aria-hidden /> New Projects</Button> : null}
          {primaryNewProject ? <Button onClick={() => setCreating(true)}><Plus aria-hidden /> New Project</Button> : null}
          {tools.length || (manage && pipeline) || (admin && standard) ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="outline" aria-label="More project tools">More <ChevronDown aria-hidden /></Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64">
                {tools.map((t) => <DropdownMenuItem key={t.to} asChild><Link to={t.to} params={{ tenantId }}>{t.label}</Link></DropdownMenuItem>)}
                {(manage && pipeline) || (admin && standard) ? <DropdownMenuSeparator /> : null}
                {manage && pipeline ? <DropdownMenuItem onSelect={() => setCreating(true)}>New Project Without An Enquiry</DropdownMenuItem> : null}
                {admin && standard ? <DropdownMenuItem asChild><Link to="/t/$tenantId/settings/numbering" params={{ tenantId }}>Project Numbering</Link></DropdownMenuItem> : null}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </>}
      />
      <div className="mb-3 grid grid-cols-2 gap-2 lg:grid-cols-7" role="search" aria-label="Filter the register">
        <Input aria-label="Search the register" placeholder="Search reference, name, client" className="col-span-2 lg:col-span-1" value={search.q ?? ""} onChange={(e) => set({ q: e.target.value })} />
        <Select value={show} onValueChange={(v) => set({ show: v })}>
          <SelectTrigger aria-label="Stage" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All stages ({all.length})</SelectItem>
            {groups.map((g) => <SelectItem key={g} value={g}>{REGISTER_GROUP_LABEL[g]} ({counts[g]})</SelectItem>)}
            {stages.map((k) => <SelectItem key={k} value={k}>{stageKeyLabel(k)}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={search.wf ?? ALL} onValueChange={(v) => set({ wf: v === ALL ? undefined : v })}>
          <SelectTrigger aria-label="Workflow stage" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Any workflow stage</SelectItem>
            {WORKFLOW_STAGES.filter((s) => s === search.wf || all.some((r) => r.workflow === s)).map((s) => <SelectItem key={s} value={s}>{WORKFLOW_LABEL[s]} ({all.filter((r) => r.workflow === s).length})</SelectItem>)}
          </SelectContent>
        </Select>
        {named ? (
          <Select value={search.client ?? ALL} onValueChange={(v) => set({ client: v === ALL ? undefined : v })}>
            <SelectTrigger aria-label="Client" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All clients</SelectItem>
              {(clients.data ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
            </SelectContent>
          </Select>
        ) : null}
        {named ? (
          <Select value={search.lead ?? ALL} onValueChange={(v) => set({ lead: v === ALL ? undefined : v })}>
            <SelectTrigger aria-label="Lead" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Any lead</SelectItem>
              <SelectItem value="none">No lead set</SelectItem>
              {leads.map((e) => <SelectItem key={e.id} value={e.id}>{e.full_name}</SelectItem>)}
            </SelectContent>
          </Select>
        ) : null}
        <Select value={search.sector ?? ALL} onValueChange={(v) => set({ sector: v === ALL ? undefined : v })}>
          <SelectTrigger aria-label="Sector" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All sectors</SelectItem>
            {[...new Set([...sectors, ...(search.sector ? [search.sector] : [])])].map((c) => <SelectItem key={c} value={c}>{codeText(SECTORS, c)}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={search.service ?? ALL} onValueChange={(v) => set({ service: v === ALL ? undefined : v })}>
          <SelectTrigger aria-label="Work type" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All work types</SelectItem>
            {[...new Set([...services, ...(search.service ? [search.service] : [])])].map((c) => <SelectItem key={c} value={c}>{codeText(SERVICES, c)}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      {error ? <p role="alert" className="text-sm text-destructive">{friendlyError(error)}</p> : null}
      {keyDates.error ? <p role="alert" className="text-sm text-destructive">Project next steps couldn't be loaded: {friendlyError(keyDates.error)}</p> : null}
      {loading && !error ? <p className="text-sm text-muted-foreground">Loading the register…</p> : null}
      {!loading && !error ? (
        <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-muted-foreground">
          <p aria-live="polite">
            Showing {rows.length} of {all.length} {all.length === 1 ? "record" : "records"}.
            {filtered ? <button type="button" className="ml-2 font-medium text-foreground underline underline-offset-4" onClick={() => void navigate({ to: ".", search: {}, replace: true })}>Clear Filters</button> : null}
          </p>
          {pipeline ? (
            <p role="status" aria-label="Win rate" className="rounded-full border border-border bg-card px-3 py-0.5 text-foreground" title="Won ÷ (Won + Lost) for the records shown. No bid, undecided enquiries and projects that never were an enquiry are left out.">
              {rate.rate === null ? <>Win rate: no won or lost enquiries {filtered ? "in this view" : "yet"}</> : <>Win rate <span className="font-semibold tabular-nums">{rate.rate}%</span> · {rate.won} won, {rate.lost} lost{filtered ? " in this view" : ""}</>}
            </p>
          ) : null}
          {gaps > 0 ? (
            <p>{gaps} {gaps === 1 ? "record has" : "records have"} no official reference.
              <button type="button" className="ml-2 font-medium text-foreground underline underline-offset-4" onClick={() => set({ ref: search.ref ? undefined : "missing" })}>{search.ref ? "Show All" : "Show Them"}</button></p>
          ) : null}
        </div>
      ) : null}
      {!loading && !error && rows.length === 0 ? <p className="rounded-md border border-dashed p-6 text-sm text-muted-foreground">{all.length === 0 ? "Nothing on the register yet." : "Nothing matches these filters."}</p> : null}
      {rows.length > 0 ? (
        <ul aria-label="Project Register" className="overflow-hidden rounded-lg border bg-card shadow-card">
          <li aria-hidden className={cn("hidden gap-4 border-b bg-muted/40 px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground lg:grid", COLS)}>
            <span>Reference</span><span>Project</span><span>Client</span><span>Stage</span><span>Next action</span><span>Lead</span><span>Work type</span>
          </li>
          {rows.map((r) => {
            const who = person(r.ownerId);
            const title = r.projectId
              ? <Link to="/t/$tenantId/projects/$projectId" params={{ tenantId, projectId: r.projectId }} search={from} className="font-medium text-primary underline-offset-4 hover:underline">{r.title}</Link>
              : <Link to="/t/$tenantId/opportunities/$opportunityId" params={{ tenantId, opportunityId: r.opportunityId! }} search={from} className="font-medium text-primary underline-offset-4 hover:underline">{r.title}</Link>;
            return (
              <li key={r.key} className={cn("grid gap-x-4 gap-y-1.5 border-b px-4 py-3 text-sm last:border-b-0 lg:items-start", COLS)}>
                <div className="min-w-0">
                  <p className="break-words font-mono text-[13px]">{r.reference ?? <span className="font-sans text-muted-foreground">No reference</span>}</p>
                  {r.aliases.length ? <p className="text-xs text-muted-foreground">Formerly {r.aliases.join(", ")}</p> : null}
                  {r.refGap ? (
                    <p className="text-xs text-warning-foreground">{r.refGap === "none" ? "No official reference" : "Not on the numbering standard"}
                      {r.refGap === "none" && r.opportunityId ? <Link to="/t/$tenantId/opportunities/$opportunityId" params={{ tenantId, opportunityId: r.opportunityId }} search={from} className="ml-1 font-medium underline underline-offset-4">Assign</Link>
                        : <Link to="/t/$tenantId/settings/numbering" params={{ tenantId }} className="ml-1 font-medium underline underline-offset-4">Assign</Link>}</p>
                  ) : null}
                </div>
                <div className="min-w-0">
                  <p className="break-words text-base lg:text-sm">{title}</p>
                  {r.projectId && r.opportunityId && pipeline ? <Link to="/t/$tenantId/opportunities/$opportunityId" params={{ tenantId, opportunityId: r.opportunityId }} search={from} className="text-xs text-muted-foreground underline underline-offset-4" aria-label={`Open the enquiry behind ${r.title}`}>{r.origin ?? "Linked Enquiry"}</Link> : null}
                </div>
                <p className="min-w-0 break-words"><span className={CELL_LABEL}>Client </span>{r.clientName ?? <span className="text-muted-foreground">{r.clientId ? "Not shown" : "No client"}</span>}</p>
                <p className="min-w-0"><span className={cn("inline-flex rounded-full border px-2 py-0.5 text-xs font-semibold", PILL[r.group])}>{r.stage}</span>
                  {r.workflow ? <span className="mt-1 block text-xs text-foreground" title="Workflow stage">Stage {stagePosition(r.workflow)} of 8{r.onHold ? " · on hold" : ""}</span> : null}</p>
                <div className="min-w-0 break-words">
                  <span className={CELL_LABEL}>Next action </span>
                  {r.workflow && r.workflow !== "archive" && r.projectId ? <Link to="/t/$tenantId/projects/$projectId" params={{ tenantId, projectId: r.projectId }} search={{ tab: "workflow", ...from }} className="font-medium text-primary underline underline-offset-4">{r.nextStep}</Link>
                    : r.workflow && r.workflow !== "archive" && r.opportunityId ? <Link to="/t/$tenantId/opportunities/$opportunityId" params={{ tenantId, opportunityId: r.opportunityId }} search={from} className="font-medium text-primary underline underline-offset-4">{r.nextStep}</Link>
                    : r.needsNext && r.projectId ? <Link to="/t/$tenantId/projects/$projectId" params={{ tenantId, projectId: r.projectId }} search={{ tab: "setup", ...from }} className="font-medium text-primary underline underline-offset-4">{r.nextStep}</Link>
                    : r.needsNext && r.opportunityId ? <Link to="/t/$tenantId/opportunities/$opportunityId" params={{ tenantId, opportunityId: r.opportunityId }} search={from} className="font-medium text-primary underline underline-offset-4">{r.nextStep}</Link> : r.nextStep}
                  {r.nextDate ? <span className={cn("block text-xs", r.overdue ? "font-semibold text-destructive" : "text-muted-foreground")}>{r.overdue ? "Overdue: " : ""}{formatDateGB(r.nextDate)}</span> : null}
                </div>
                <p className="min-w-0 break-words"><span className={CELL_LABEL}>Lead </span>{named ? who ?? <span className="text-muted-foreground">{r.ownerId ? "Not shown" : "Not set"}</span> : <span className="text-muted-foreground">—</span>}</p>
                <p className="min-w-0 break-words"><span className={CELL_LABEL}>Work type </span>{r.service ? codeText(SERVICES, r.service) : <span className="text-muted-foreground">Not recorded</span>}
                  {r.sector ? <span className="block text-xs text-muted-foreground">{codeText(SECTORS, r.sector)}</span> : null}</p>
              </li>
            );
          })}
        </ul>
      ) : null}
      {manage ? <NewProject open={creating} onOpenChange={setCreating} /> : null}
      {pipeline && enquiring ? <OpportunityFormDialog tenantId={tenantId} existing={null} submitLabel="Log Enquiry"
        lookups={{ clients: clients.data ?? [], people: people.data ?? [], clientName: (id) => clients.data?.find((c) => c.id === id)?.name ?? "Client", person: (id) => people.data?.find((e) => e.id === id)?.full_name ?? null }}
        onClose={() => setEnquiring(false)} onSaved={(id) => { setEnquiring(false); void goTo({ to: "/t/$tenantId/opportunities/$opportunityId", params: { tenantId, opportunityId: id }, search: from }); }} /> : null}
    </>
  );
}

function NewProject({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { ctx, tenantId } = useTenant();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const clients = useQuery(clientsQuery(tenantId));
  const people = useQuery(employeesQuery(tenantId));
  const templates = useQuery(projectTemplatesQuery(tenantId));
  const [templateId, setTemplateId] = useState<string>(NONE);
  const today = todayIn(ctx.tenant!.timezone);
  // Businesses on the numbering standard choose a sector and service; the database issues the number when the project is saved.
  const numbering = useQuery(numberingQuery(tenantId));
  const state = numberingState(numbering.data?.settings);
  const owner = ctx.access ? can(ctx.access, "tenant.settings.manage") : false;
  const register = useQuery({ ...registerQuery(tenantId), enabled: state !== "off" && owner });
  const spare = (register.data ?? []).filter((r) => r.source === "historic" && !r.project_id && !r.opportunity_id);
  const [sector, setSector] = useState("");
  const [service, setService] = useState("");
  const [numberId, setNumberId] = useState("");
  const blocked = numbering.isPending || !!numbering.error || (state === "awaiting" && !numberId);
  const [spLink, setSpLink] = useState("");
  const [spError, setSpError] = useState<string | null>(null);
  const create = useMutation({
    mutationFn: async (v: ProjectFormValues) => {
      // An unsafe or mistyped SharePoint link stops here, before anything is created; blank is a skip.
      const sp = checkSetupSharePointLink(spLink);
      if (!sp.ok) { setSpError(sp.text); throw new Error("SHAREPOINT_LINK"); }
      setSpError(null);
      if (state !== "off" && !numberId && (!sector || !service)) throw new Error("NUMBERING_CODES");
      // reference is filled in by the database
      const codes = state === "off" ? {} : numberId ? { number_id: numberId } : { sector_code: sector, service_code: service };
      const { data, error } = await supabase.from("projects").insert({ tenant_id: tenantId, reference: "", ...v, ...codes }).select("id, reference").single();
      if (error) throw error;
      let templateError: string | null = null;
      if (templateId !== NONE) {
        const r = await supabase.rpc("apply_project_template", { _project: data.id, _template: templateId });
        if (r.error) templateError = friendlyError(r.error);
      }
      const linkError = await saveSharePointLinkAtSetup(tenantId, data.id, sp.url);
      return { ...data, templateError, linkError };
    },
    onSuccess: (d) => {
      if (d.templateError) toast.error(`Project ${d.reference} was created, but the template couldn't be applied: ${d.templateError} You can apply it from the project's setup tab.`);
      else toast.success(`Project ${d.reference} created as Draft.`);
      if (d.linkError) toast.error(d.linkError);
      onOpenChange(false);
      void qc.invalidateQueries({ queryKey: ["tenant", tenantId, "projects"] });
      void qc.invalidateQueries({ queryKey: ["tenant", tenantId, "numbering"] });
      void navigate({ to: "/t/$tenantId/projects/$projectId", params: { tenantId, projectId: d.id } });
    },
    onError: (e) => toast.error(e instanceof Error && e.message === "SHAREPOINT_LINK" ? "Check the SharePoint Folder link, or clear it to skip." : e instanceof Error && e.message === "NUMBERING_CODES" ? "Choose a sector and a service for the project reference." : friendlyError(e)),
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] max-w-xl overflow-y-auto">
        <DialogHeader><DialogTitle>New Project</DialogTitle></DialogHeader>
        <ProjectForm
          id="new-project"
          initial={{ name: "", client_id: null, project_manager_id: null, start_date: today, planned_finish_date: addDays(today, 90), scope: "" }}
          clients={clients.data ?? []}
          managers={people.data ?? []}
          onSubmit={(v) => create.mutate(v)}
        />
        {state !== "off" ? (
          <fieldset className="space-y-3 rounded-md border border-border p-3">
            <legend className="px-1 text-sm font-medium">Project Reference</legend>
            {spare.length ? (
              <div>
                <label className="text-sm font-medium" htmlFor="np-number">Number</label>
                <select id="np-number" className="mt-1.5 h-9 w-full rounded-md border border-input bg-background px-3 text-sm" value={numberId} onChange={(e) => setNumberId(e.target.value)}>
                  <option value="">{state === "live" ? "Issue the next number automatically" : "Choose a registered historic reference"}</option>
                  {spare.map((r) => <option key={r.id} value={r.id}>{r.reference}{r.title ? ` · ${r.title}` : ""}</option>)}
                </select>
              </div>
            ) : null}
            {numberId ? <p className="text-sm text-muted-foreground">This project takes the registered historic reference exactly as typed. No new number is used.</p> : state === "live" ? (
              <>
                <CodeFields id="np" sector={sector} service={service} onSector={setSector} onService={setService} />
                <ReferencePreview reference={previewNextReference(numbering.data?.settings, numbering.data?.company ?? "", today, sector, service)} fallback="Choose a sector and a service to see the reference." />
              </>
            ) : (
              <p className="rounded-md border px-3 py-2 text-sm text-warning-foreground" style={{ borderColor: "var(--warning)", background: "var(--warning-surface)" }} role="status">
                No new number can be issued yet: the next project number hasn't been confirmed. {owner ? <Link to="/t/$tenantId/settings/numbering" params={{ tenantId }} className="font-medium underline underline-offset-4">Review Project Numbering</Link> : "Ask an Owner/Admin to confirm it in Settings > Project numbering."}
              </p>
            )}
          </fieldset>
        ) : null}
        <SharePointSetupField id="np-sharepoint" value={spLink} onChange={(v) => { setSpLink(v); if (spError) setSpError(null); }} error={spError} />
        <SetupTeamReminder />
        {(templates.data ?? []).some((t) => t.active) ? (
          <div>
            <label className="text-sm font-medium" htmlFor="np-template">Template</label>
            <Select value={templateId} onValueChange={setTemplateId}>
              <SelectTrigger id="np-template" aria-label="Template"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>No template</SelectItem>
                {templates.data!.filter((t) => t.active).map((t) => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        ) : null}
        <DialogFooter>{blocked ? <Button disabled>Create Project</Button> : <SubmitButton form="new-project" pending={create.isPending} label="Create Project" />}</DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
