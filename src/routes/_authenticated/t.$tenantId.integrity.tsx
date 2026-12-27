import { createFileRoute, Link } from "@tanstack/react-router";
import type { CheckStatus } from "@/lib/domain/programme-integrity/types";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { PageHeader } from "@/components/app/page-header";
import { RequireModule } from "@/components/app/require-module";
import { useSectionNav } from "@/components/app/section-nav";
import { IntegrityChecker } from "@/components/programme-integrity/integrity-checker";
import { Button } from "@/components/ui/button";
import { canUseProgrammeIntegrity, projectBinding } from "@/lib/domain/programme-integrity/access";
import { integrityProjectQuery, integrityProjectModuleQuery } from "@/lib/programme-integrity-data";
import { friendlyError } from "@/lib/db-errors";
import { useTenant } from "@/lib/use-tenant";
import { useEffect, useState } from "react";
import { integritySession } from "@/lib/integrity-session";

const VIEWS = ["comparison", "contract", "river"] as const;
export type IntegrityView = (typeof VIEWS)[number] | "assessment";
interface IntegritySearch { project?: string; view?: (typeof VIEWS)[number]; q?: string | undefined; status?: CheckStatus | undefined }

export const Route = createFileRoute("/_authenticated/t/$tenantId/integrity")({
  // The project (when opened from one) and the section on show live in the address, so back and refresh keep both.
  validateSearch: (search: Record<string, unknown>): IntegritySearch => {
    const project = search["project"], view = search["view"], q = search["q"], status = search["status"];
    return { ...(typeof project === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(project) ? { project } : {}), ...(typeof view === "string" && (VIEWS as readonly string[]).includes(view) ? { view: view as (typeof VIEWS)[number] } : {}), ...(typeof q === "string" && q.trim() ? { q: q.slice(0, 200) } : {}), ...(typeof status === "string" && ["pass", "fail", "notAssessed", "notApplicable"].includes(status) ? { status: status as CheckStatus } : {}) };
  },
  head: () => ({
    meta: [
      { title: "PlanSure — Programme Integrity — Emerald Rock OS" },
      { name: "description", content: "PlanSure screens a construction programme file from Primavera P6, Asta Powerproject or Microsoft Project against the Emerald Rock integrity profile and shows the evidence behind every check." },
      { property: "og:title", content: "PlanSure — Programme Integrity — Emerald Rock OS" },
      { property: "og:description", content: "PlanSure screens a construction programme file from Primavera P6, Asta Powerproject or Microsoft Project against the Emerald Rock integrity profile and shows the evidence behind every check." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: () => (
    <RequireModule module="clients_projects">
      <RequireModule module="programmes">
        <IntegrityPage />
      </RequireModule>
    </RequireModule>
  ),
});

function IntegrityPage() {
  const { ctx, tenantId, user } = useTenant();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const view: IntegrityView = search.view ?? "assessment";
  const canUse = canUseProgrammeIntegrity(ctx.access);
  // The same restricted client as the project pages, scoped to the exact business/project and display fields only.
  const projects = useQuery({ ...integrityProjectQuery(tenantId, search.project ?? ""), enabled: canUse && !!search.project });
  const project = search.project ? projects.data ?? null : null;
  const modules = useQuery({ ...integrityProjectModuleQuery(tenantId, search.project ?? ""), enabled: canUse && !!project });
  const keep = { ...(search.project ? { project: search.project } : {}), ...(search.q ? { q: search.q } : {}), ...(search.status ? { status: search.status } : {}) };
  useSectionNav({
    parent: "integrity", title: "PlanSure Sections", active: view,
    items: canUse ? [{ value: "assessment", label: "Assessment" }, { value: "comparison", label: "Revision Comparison" }, { value: "contract", label: "Contract Review" }, { value: "river", label: "For River" }] : [],
    onSelect: (v) => void navigate({ to: ".", search: v === "assessment" ? keep : { ...keep, view: v as (typeof VIEWS)[number] } }),
  });
  // Arriving with a project in the address always asks the database again, rather than trusting an earlier answer still in memory,
  // so a result kept from earlier is only shown again to someone who can still open that project with Programmes on.
  const qc = useQueryClient();
  const [rechecked, setRechecked] = useState<string | null>(null);
  const wanted = canUse ? search.project ?? null : null;
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    void (async () => {
      try { if (await qc.fetchQuery({ ...integrityProjectQuery(tenantId, wanted), staleTime: 0 })) await qc.fetchQuery({ ...integrityProjectModuleQuery(tenantId, wanted), staleTime: 0 }); }
      catch { /* the queries above hold the error and it is shown below */ }
      if (live) setRechecked(wanted);
    })();
    return () => { live = false; };
  }, [qc, tenantId, wanted]);
  const loading = !!search.project && (rechecked !== search.project || projects.isLoading || (!!project && modules.isLoading));
  const error = projects.error ?? modules.error;
  const binding = search.project ? projectBinding({ canUse, projectReadable: !!project, programmesOnForProject: modules.data ?? false }) : "allowed";
  // A kept result is shown only after these same checks pass again; once they say no, it is dropped rather than left waiting.
  const lost = !canUse || (!loading && !error && binding !== "allowed");
  useEffect(() => { if (lost) integritySession.drop(tenantId, user.id, search.project ?? null); }, [lost, tenantId, user.id, search.project]);
  if (!canUse) return (
    <div className="max-w-lg rounded-lg border border-border bg-card p-6">
      <h1 className="text-lg font-semibold text-foreground">You Can't Use PlanSure</h1>
      <p className="mt-2 text-sm text-muted-foreground">It is for active members of a business with Projects and Programmes switched on.</p>
      <Button asChild className="mt-4"><Link to="/t/$tenantId" params={{ tenantId }}>Back To Home</Link></Button>
    </div>
  );
  const header = (
    <PageHeader
      title="PlanSure"
      breadcrumb={project && binding === "allowed" ? <Link to="/t/$tenantId/projects/$projectId" params={{ tenantId, projectId: project.id }} search={{ tab: "programmes" }} className="underline-offset-2 hover:underline">← {project.reference} {project.name} · Programmes</Link> : undefined}
      description="Programme integrity. Screens a programme file against the Emerald Rock profile and shows the evidence behind every check. An engineering screen for planners, not acceptance of a programme."
    />
  );
  if (loading) return <>{header}<p className="text-sm text-muted-foreground">Checking the project…</p></>;
  if (error) return <>{header}<p role="alert" className="text-sm text-destructive">{friendlyError(error)}</p></>;
  if (binding !== "allowed") return (
    <>{header}
      <div role="alert" className="max-w-xl rounded-lg border border-border bg-card p-5">
        <h2 className="font-display text-base font-bold text-foreground">{binding === "module_off" ? "Programmes Isn't Switched On For This Project" : "This Project Isn't Available To You"}</h2>
        <p className="mt-1.5 text-sm text-muted-foreground">{binding === "module_off" ? "A project admin can switch Programmes on in the project's set-up. Until then a check can't be labelled with this project." : "It may not exist, or you may not be on its project team. A check can't be labelled with a project you can't open."}</p>
        <Button asChild variant="outline" className="mt-4"><Link to="/t/$tenantId/integrity" params={{ tenantId }}>Check A Programme Without A Project</Link></Button>
      </div>
    </>
  );
  return (
    <>{header}
      <IntegrityChecker key={project?.id ?? "none"} view={view} query={search.q ?? ""} filter={search.status ?? "all"}
        onQuery={(q) => void navigate({ to: ".", replace: true, search: { ...search, q: q || undefined } })}
        onFilter={(status) => void navigate({ to: ".", replace: true, search: { ...search, status: status === "all" ? undefined : status } })}
        tenantId={tenantId} userId={user.id} reviewer={user.email ?? "Signed-in user"} businessName={ctx.tenant?.displayName ?? ""}
        brand={{ colour: ctx.tenant?.brandColour ?? "", logoPath: ctx.tenant?.logoPath ?? null, timezone: ctx.tenant?.timezone ?? "Europe/London" }}
        project={project ? { id: project.id, reference: project.reference, name: project.name } : null} />
    </>
  );
}
