import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { RotateCcw } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { StatusBadge } from "@/components/app/status-badge";
import { Button } from "@/components/ui/button";
import { can } from "@/lib/domain/permissions";
import { modulesCatalogueQuery } from "@/lib/modules-data";
import { tenantContextQuery } from "@/lib/session";
import { useTenant } from "@/lib/use-tenant";

export const Route = createFileRoute("/_authenticated/t/$tenantId/settings/modules")({
  // The catalogue is only requested for people allowed to manage business settings.
  loader: async ({ context, params }) => {
    const ctx = await context.queryClient.ensureQueryData(tenantContextQuery(params.tenantId, context.user.id));
    if (ctx.access && can(ctx.access, "tenant.settings.manage")) await context.queryClient.ensureQueryData(modulesCatalogueQuery);
  },
  head: () => ({
    meta: [
      { title: "Modules — Emerald Rock OS" },
      { name: "description", content: "Which modules are switched on for this business." },
      { property: "og:title", content: "Modules — Emerald Rock OS" },
      { property: "og:description", content: "Which modules are switched on for this business." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  errorComponent: ({ reset }) => (
    <div role="alert" className="max-w-lg text-sm text-destructive">
      <p>The module list didn't load. Nothing has been changed.</p>
      <Button type="button" variant="outline" size="sm" className="mt-3" onClick={reset}><RotateCcw className="size-4" aria-hidden /> Try Again</Button>
    </div>
  ),
  notFoundComponent: () => <p className="text-sm text-muted-foreground">This page doesn't exist.</p>,
  component: ModulesPage,
});

function ModulesPage() {
  const { ctx } = useTenant();
  const allowed = ctx.access ? can(ctx.access, "tenant.settings.manage") : false;
  const catalogue = useQuery({ ...modulesCatalogueQuery, enabled: allowed });

  if (!allowed) {
    return (
      <div className="max-w-3xl">
        <PageHeader title="Settings" description="Only an Owner/Admin can see the module list for this business." />
      </div>
    );
  }

  return (
    <div className="max-w-3xl">
      <PageHeader title="Modules" description="What is switched on for this business. This list is for reference and can't be changed here." />
      <section className="rounded-lg border border-border bg-card p-5 shadow-card" aria-labelledby="modules-heading">
        <h2 id="modules-heading" className="text-sm font-semibold text-foreground">Modules For This Business</h2>
        {catalogue.error ? (
          <div role="alert" className="mt-3 flex flex-wrap items-center justify-between gap-3 text-sm text-destructive">
            <span>The module list didn't load. Nothing has been changed.</span>
            <Button type="button" variant="outline" size="sm" onClick={() => void catalogue.refetch()}><RotateCcw className="size-4" aria-hidden /> Try Again</Button>
          </div>
        ) : !catalogue.data ? <p className="mt-3 text-sm text-muted-foreground">Loading modules…</p>
          : catalogue.data.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">No modules are listed yet.</p> : (
            <ul className="mt-3 space-y-3">
              {catalogue.data.map((m) => {
                const on = ctx.enabledModules.some((e) => e === m.id);
                return (
                  <li key={m.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-4">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-foreground">{m.name}</p>
                      <p className="text-xs text-muted-foreground">{m.description}</p>
                    </div>
                    <StatusBadge tone={on ? "ok" : "off"}>{on ? "On" : "Off"}</StatusBadge>
                  </li>
                );
              })}
            </ul>
          )}
        <p className="mt-4 text-xs text-muted-foreground">Modules are switched on and off by the platform administrator.</p>
      </section>
    </div>
  );
}
