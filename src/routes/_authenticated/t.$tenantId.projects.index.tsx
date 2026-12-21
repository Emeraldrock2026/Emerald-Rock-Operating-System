import { Plus } from "lucide-react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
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
import { buildRegister, filterRegister, isRegisterGroup, registerCounts, REGISTER_GROUPS, REGISTER_GROUP_LABEL, type RegisterGroup } from "@/lib/domain/project-register";
import { canSeeOpportunities } from "@/lib/domain/navigation";
import { opportunitiesQuery } from "@/lib/opportunities-data";
import { cn } from "@/lib/utils";
import { addDays, formatDateGB, todayIn } from "@/lib/domain/dates";
import { friendlyError } from "@/lib/db-errors";
import { clientsQuery, projectsQuery } from "@/lib/projects-data";
import { employeesQuery } from "@/lib/people";
import { projectTemplatesQuery } from "@/lib/project-setup-data";
import { CodeFields, ReferencePreview } from "@/components/numbering/code-fields";
import { numberingState, previewNextReference } from "@/lib/domain/project-numbering";
import { numberingQuery, registerQuery } from "@/lib/numbering-data";

const UUID = /^[0-9a-f-]{36}$/i;
interface RegisterSearch { show?: RegisterGroup | "all"; client?: string; q?: string }

export const Route = createFileRoute("/_authenticated/t/$tenantId/projects/")({
  validateSearch: (search: Record<string, unknown>): RegisterSearch => {
    const show = search["show"], client = search["client"], q = search["q"];
    return {
      ...(isRegisterGroup(show) ? { show } : {}),
      ...(typeof client === "string" && UUID.test(client) ? { client } : {}),
      ...(typeof q === "string" && q.trim() ? { q: q.slice(0, 100) } : {}),
    };
  },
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

function ProjectsPage() {
  const { ctx, tenantId } = useTenant();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const viewAll = ctx.access ? can(ctx.access, "projects.view_all") : false;
  const manage = ctx.access ? can(ctx.access, "projects.assign") : false;
  // Mirrors the database gate. Enquiries, their clients and the people list are never requested for anyone without pipeline access.
  const pipeline = canSeeOpportunities(ctx.access);
  const projects = useQuery(projectsQuery(tenantId));
  const opps = useQuery({ ...opportunitiesQuery(tenantId), enabled: pipeline });
  const clients = useQuery({ ...clientsQuery(tenantId), enabled: viewAll || pipeline });
  const people = useQuery({ ...employeesQuery(tenantId), enabled: viewAll || pipeline });
  const [creating, setCreating] = useState(false);
  const today = todayIn(ctx.tenant?.timezone ?? "Europe/London");
  const loading = projects.isPending || (pipeline && opps.isPending);
  const error = projects.error ?? (pipeline ? opps.error : null);
  const all = useMemo(() => buildRegister(projects.data ?? [], pipeline ? opps.data ?? [] : null, today, (id) => clients.data?.find((c) => c.id === id)?.name ?? null),
    [projects.data, opps.data, pipeline, today, clients.data]);
  const counts = registerCounts(all);
  const show = search.show ?? "all";
  const rows = filterRegister(all, { show, ...(search.client ? { client: search.client } : {}), ...(search.q ? { q: search.q } : {}) });
  const set = (patch: Partial<Record<keyof RegisterSearch, string | undefined>>) => void navigate({ to: ".", replace: true, search: (prev) => {
    const next = { ...prev, ...patch };
    return Object.fromEntries(Object.entries(next).filter(([, v]) => v !== undefined && v !== "" && v !== "all")) as RegisterSearch;
  } });
  const owner = (id: string | null) => (id ? people.data?.find((e) => e.id === id)?.full_name ?? null : null);
  const groups = REGISTER_GROUPS.filter((g) => counts[g] > 0 || g === show);

  return (
    <>
      <PageHeader
        title={viewAll ? "Project Register" : "My projects"}
        description={pipeline ? "Every enquiry and project in one place, from the day it arrives to the day it is archived. Unsuccessful enquiries stay on the register."
          : viewAll ? "Every project in this business. References are given automatically and never reused." : "Projects an Owner/Admin has added you to. Being booked on a project does not show it here."}
        actions={<>
          {pipeline ? <Button asChild><Link to="/t/$tenantId/opportunities" params={{ tenantId }} search={{ act: "new" }}><Plus aria-hidden /> New enquiry</Link></Button> : null}
          {manage ? <Button variant={pipeline ? "outline" : "default"} onClick={() => setCreating(true)}><Plus aria-hidden /> New project</Button> : null}
        </>}
      />
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <Input aria-label="Search the register" placeholder="Search reference, name, client or next step" className="w-full sm:max-w-xs" value={search.q ?? ""} onChange={(e) => set({ q: e.target.value })} />
        <Select value={show} onValueChange={(v) => set({ show: v })}>
          <SelectTrigger aria-label="Stage" className="w-full sm:w-60"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All records ({all.length})</SelectItem>
            {groups.map((g) => <SelectItem key={g} value={g}>{REGISTER_GROUP_LABEL[g]} ({counts[g]})</SelectItem>)}
          </SelectContent>
        </Select>
        {viewAll || pipeline ? (
          <Select value={search.client ?? ALL} onValueChange={(v) => set({ client: v === ALL ? undefined : v })}>
            <SelectTrigger aria-label="Client" className="w-full sm:w-52"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All clients</SelectItem>
              {(clients.data ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
            </SelectContent>
          </Select>
        ) : null}
      </div>
      {error ? <p role="alert" className="text-sm text-destructive">{friendlyError(error)}</p> : null}
      {loading && !error ? <p className="text-sm text-muted-foreground">Loading the register…</p> : null}
      {!loading && !error ? (
        <p className="mb-3 text-sm text-muted-foreground" aria-live="polite">
          Showing {rows.length} of {all.length} {all.length === 1 ? "record" : "records"}.
          {search.show || search.client || search.q ? <button type="button" className="ml-2 font-medium text-foreground underline underline-offset-4" onClick={() => void navigate({ to: ".", search: {}, replace: true })}>Clear filters</button> : null}
        </p>
      ) : null}
      {!loading && !error && rows.length === 0 ? <p className="rounded-md border border-dashed p-6 text-sm text-muted-foreground">{all.length === 0 ? "Nothing on the register yet." : "Nothing matches these filters."}</p> : null}
      {rows.length > 0 ? (
        <ul aria-label="Project Register" className="overflow-hidden rounded-lg border bg-card shadow-card">
          <li aria-hidden className="hidden grid-cols-[9rem_minmax(0,2fr)_minmax(0,1fr)_minmax(0,1.6fr)_auto] gap-4 border-b bg-muted/40 px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground lg:grid">
            <span>Reference</span><span>Record and client</span><span>Stage and owner</span><span>Next step</span><span className="w-32 text-right">Open</span>
          </li>
          {rows.map((r) => {
            const who = owner(r.ownerId);
            const title = r.projectId
              ? <Link to="/t/$tenantId/projects/$projectId" params={{ tenantId, projectId: r.projectId }} className="font-medium text-primary underline-offset-4 hover:underline">{r.title}</Link>
              : <Link to="/t/$tenantId/opportunities" params={{ tenantId }} search={{ open: r.opportunityId!, stage: "all" }} className="font-medium text-primary underline-offset-4 hover:underline">{r.title}</Link>;
            return (
              <li key={r.key} className="grid gap-x-4 gap-y-1.5 border-b px-4 py-3 last:border-b-0 lg:grid-cols-[9rem_minmax(0,2fr)_minmax(0,1fr)_minmax(0,1.6fr)_auto] lg:items-start">
                <p className="font-mono text-sm">{r.reference ?? <span className="font-sans text-muted-foreground">No reference yet</span>}
                  {r.aliases.length ? <span className="block font-sans text-xs text-muted-foreground">Formerly {r.aliases.join(", ")}</span> : null}</p>
                <div className="min-w-0">
                  <p className="break-words">{title}</p>
                  <p className="text-sm text-muted-foreground">{r.clientName ?? "Client not shown"}</p>
                </div>
                <div className="min-w-0 text-sm">
                  <span className={cn("inline-flex rounded-full border px-2 py-0.5 text-xs font-semibold", PILL[r.group])}>{r.stage}</span>
                  {r.origin ? <span className="mt-0.5 block text-xs text-muted-foreground">{r.origin}</span> : null}
                  <span className="mt-0.5 block text-muted-foreground">{viewAll || pipeline ? <>Owner: {who ?? (r.ownerId ? "Not shown" : "Not assigned")}</> : null}</span>
                </div>
                <p className="min-w-0 break-words text-sm">
                  {r.nextStep}
                  {r.nextDate ? <span className={cn("block text-xs", r.overdue ? "font-semibold text-destructive" : "text-muted-foreground")}>{r.overdue ? "Overdue: " : ""}{formatDateGB(r.nextDate)}</span> : null}
                </p>
                <div className="flex flex-wrap gap-2 lg:w-32 lg:justify-end">
                  {r.projectId ? <Button asChild size="sm" variant="outline"><Link to="/t/$tenantId/projects/$projectId" params={{ tenantId, projectId: r.projectId }} aria-label={`Open project ${r.title}`}>Project</Link></Button> : null}
                  {r.opportunityId && pipeline ? <Button asChild size="sm" variant="outline"><Link to="/t/$tenantId/opportunities" params={{ tenantId }} search={{ open: r.opportunityId, stage: "all" }} aria-label={`Open enquiry ${r.title}`}>Enquiry</Link></Button> : null}
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}
      {manage ? <NewProject open={creating} onOpenChange={setCreating} /> : null}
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
  const create = useMutation({
    mutationFn: async (v: ProjectFormValues) => {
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
      return { ...data, templateError };
    },
    onSuccess: (d) => {
      if (d.templateError) toast.error(`Project ${d.reference} was created, but the template couldn't be applied: ${d.templateError} You can apply it from the project's setup tab.`);
      else toast.success(`Project ${d.reference} created as Draft.`);
      onOpenChange(false);
      void qc.invalidateQueries({ queryKey: ["tenant", tenantId, "projects"] });
      void qc.invalidateQueries({ queryKey: ["tenant", tenantId, "numbering"] });
      void navigate({ to: "/t/$tenantId/projects/$projectId", params: { tenantId, projectId: d.id } });
    },
    onError: (e) => toast.error(e instanceof Error && e.message === "NUMBERING_CODES" ? "Choose a sector and a service for the project reference." : friendlyError(e)),
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] max-w-xl overflow-y-auto">
        <DialogHeader><DialogTitle>New project</DialogTitle></DialogHeader>
        <ProjectForm
          id="new-project"
          initial={{ name: "", client_id: null, project_manager_id: null, start_date: today, planned_finish_date: addDays(today, 90), scope: "" }}
          clients={clients.data ?? []}
          managers={people.data ?? []}
          onSubmit={(v) => create.mutate(v)}
        />
        {state !== "off" ? (
          <fieldset className="space-y-3 rounded-md border border-border p-3">
            <legend className="px-1 text-sm font-medium">Project reference</legend>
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
                No new number can be issued yet: the next project number hasn't been confirmed. {owner ? <Link to="/t/$tenantId/settings/numbering" params={{ tenantId }} className="font-medium underline underline-offset-4">Review project numbering</Link> : "Ask an Owner/Admin to confirm it in Settings > Project numbering."}
              </p>
            )}
          </fieldset>
        ) : null}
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
        <DialogFooter>{blocked ? <Button disabled>Create project</Button> : <SubmitButton form="new-project" pending={create.isPending} label="Create project" />}</DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
