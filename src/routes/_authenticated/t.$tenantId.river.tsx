import { createFileRoute, Link } from "@tanstack/react-router";
import { PageHeader } from "@/components/app/page-header";
import { RequireModule } from "@/components/app/require-module";
import { RiverChat } from "@/components/river/river-chat";
import { Button } from "@/components/ui/button";
import { canUseRiver } from "@/lib/domain/river/access";
import { useTenant } from "@/lib/use-tenant";

interface RiverSearch { project?: string }
const title = "River — Emerald Rock OS", description = "River is the read-only assistant in Emerald Rock OS. Ask about a project you can open or a programme integrity check you have run.";

export const Route = createFileRoute("/_authenticated/t/$tenantId/river")({
  // The chosen project lives in the address, so back and refresh keep it; the server still decides whether it may be used.
  validateSearch: (search: Record<string, unknown>): RiverSearch => {
    const project = search["project"];
    return typeof project === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(project) ? { project } : {};
  },
  head: () => ({
    meta: [
      { title }, { name: "description", content: description },
      { property: "og:title", content: title }, { property: "og:description", content: description },
      { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex" },
    ],
  }),
  component: () => <RequireModule module="clients_projects"><RiverPage /></RequireModule>,
});

function RiverPage() {
  const { ctx, tenantId, user } = useTenant();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  if (!canUseRiver(ctx.access)) return (
    <div className="max-w-lg rounded-lg border border-border bg-card p-6">
      <h1 className="text-lg font-semibold text-foreground">You can't use River here</h1>
      <p className="mt-2 text-sm text-muted-foreground">River is for active members of a business with Projects switched on.</p>
      <Button asChild className="mt-4"><Link to="/t/$tenantId" params={{ tenantId }}>Back to Home</Link></Button>
    </div>
  );
  return (
    <>
      <PageHeader title="River" description="A read-only assistant for the projects you can open and the programme checks you run. It suggests and drafts; it never changes anything." />
      <RiverChat tenantId={tenantId} userId={user.id} businessName={ctx.tenant?.displayName ?? ""} projectId={search.project ?? null}
        onProject={(id) => void navigate({ to: ".", search: id ? { project: id } : {} })} />
    </>
  );
}
