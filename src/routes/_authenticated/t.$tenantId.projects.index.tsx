import { Plus } from "lucide-react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/app/page-header";
import { RequireModule } from "@/components/app/require-module";
import { ProjectForm, SubmitButton, type ProjectFormValues } from "@/components/projects/project-form";
import { ProjectStatusBadge } from "@/components/projects/project-status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useTenant } from "@/lib/use-tenant";
import { can } from "@/lib/domain/permissions";
import { filterProjects, PROJECT_STATUS_LABEL, type ProjectFilter, type ProjectStatus } from "@/lib/domain/projects";
import { addDays, formatDateGB, todayIn } from "@/lib/domain/dates";
import { friendlyError } from "@/lib/db-errors";
import { clientsQuery, projectsQuery } from "@/lib/projects-data";
import { employeesQuery } from "@/lib/people";
import { projectTemplatesQuery } from "@/lib/project-setup-data";
import { CodeFields, ReferencePreview } from "@/components/numbering/code-fields";
import { numberingState, previewNextReference } from "@/lib/domain/project-numbering";
import { numberingQuery, registerQuery } from "@/lib/numbering-data";

export const Route = createFileRoute("/_authenticated/t/$tenantId/projects/")({
  head: () => ({
    meta: [
      { title: "Projects — Emerald Rock OS" },
      { name: "description", content: "Projects, their clients, status and planned dates." },
      { property: "og:title", content: "Projects — Emerald Rock OS" },
      { property: "og:description", content: "Projects, their clients, status and planned dates." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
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

function ProjectsPage() {
  const { ctx, tenantId } = useTenant();
  const viewAll = ctx.access ? can(ctx.access, "projects.view_all") : false;
  const manage = ctx.access ? can(ctx.access, "projects.manage") : false;
  const projects = useQuery(projectsQuery(tenantId));
  const clients = useQuery({ ...clientsQuery(tenantId), enabled: viewAll });
  const [filter, setFilter] = useState<ProjectFilter>({ status: "open" });
  const [creating, setCreating] = useState(false);
  const rows = filterProjects(projects.data ?? [], filter);

  return (
    <>
      <PageHeader
        title={(filter.status ?? "open") === "open" ? "Open projects" : "Projects"}
        description={viewAll ? "Every project in this business. References are given automatically and never reused." : "Projects you're allocated to."}
        actions={manage ? <Button onClick={() => setCreating(true)}><Plus aria-hidden /> New project</Button> : null}
      />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Input aria-label="Search projects" placeholder="Search reference, former reference or name" className="max-w-xs" value={filter.search ?? ""} onChange={(e) => setFilter((f) => ({ ...f, search: e.target.value }))} />
        <Select value={filter.status ?? "open"} onValueChange={(v) => setFilter((f) => ({ ...f, status: v as ProjectFilter["status"] }))}>
          <SelectTrigger aria-label="Status" className="w-44"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="open">Open (not closed)</SelectItem>
            <SelectItem value="all">All statuses</SelectItem>
            {(Object.keys(PROJECT_STATUS_LABEL) as ProjectStatus[]).map((s) => <SelectItem key={s} value={s}>{PROJECT_STATUS_LABEL[s]}</SelectItem>)}
          </SelectContent>
        </Select>
        {viewAll ? (
          <Select value={filter.clientId ?? ALL} onValueChange={(v) => setFilter((f) => ({ ...f, clientId: v === ALL ? undefined : v }))}>
            <SelectTrigger aria-label="Client" className="w-52"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All clients</SelectItem>
              {(clients.data ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
            </SelectContent>
          </Select>
        ) : null}
      </div>
      {projects.error ? <p className="text-sm text-destructive">{friendlyError(projects.error)}</p> : null}
      {projects.isLoading ? <p className="text-sm text-muted-foreground">Loading…</p> : null}
      {projects.data && rows.length === 0 ? <p className="rounded-md border border-dashed p-6 text-sm text-muted-foreground">No projects to show.</p> : null}
      {rows.length > 0 ? (
        <div className="rounded-lg border bg-card shadow-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Reference</TableHead>
                <TableHead>Project</TableHead>
                <TableHead className="hidden md:table-cell">Client</TableHead>
                <TableHead className="hidden sm:table-cell">Dates</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((p) => (
                <TableRow key={p.id}>
                  <TableCell className="font-mono text-sm">{p.reference}{p.aliases.length ? <span className="block font-sans text-xs text-muted-foreground">Formerly {p.aliases.join(", ")}</span> : null}</TableCell>
                  <TableCell>
                    <Link to="/t/$tenantId/projects/$projectId" params={{ tenantId, projectId: p.id }} className="font-medium text-primary underline-offset-4 hover:underline">{p.name}</Link>
                  </TableCell>
                  <TableCell className="hidden md:table-cell">{p.client_name ?? "—"}</TableCell>
                  <TableCell className="hidden sm:table-cell whitespace-nowrap text-sm">{formatDateGB(p.start_date)} – {formatDateGB(p.planned_finish_date)}</TableCell>
                  <TableCell><ProjectStatusBadge status={p.status} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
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
