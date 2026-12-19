import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, RotateCcw } from "lucide-react";
import { NotPermitted } from "@/components/app/not-permitted";
import { PageHeader } from "@/components/app/page-header";
import { SectionHeading, useSectionNav } from "@/components/app/section-nav";
import { EmployeeSpace } from "@/components/my-space/space";
import { Button } from "@/components/ui/button";
import { todayIn } from "@/lib/domain/dates";
import { isSpaceSection, spaceSections, type SpaceSection } from "@/lib/domain/my-space";
import { can } from "@/lib/domain/permissions";
import { myPersonQuery } from "@/lib/my-space-data";
import { useTenant } from "@/lib/use-tenant";

export const Route = createFileRoute("/_authenticated/t/$tenantId/people/me")({
  validateSearch: (search: Record<string, unknown>): { section?: string } => {
    const s = search["section"];
    return typeof s === "string" && s ? { section: s } : {};
  },
  head: () => ({
    meta: [
      { title: "My space — Emerald Rock OS" },
      { name: "description", content: "Your own diary, check-ins, reviews, training, leave, profile, payslips and contracts." },
      { property: "og:title", content: "My space — Emerald Rock OS" },
      { property: "og:description", content: "Your own diary, check-ins, reviews, training, leave, profile, payslips and contracts." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: MySpacePage,
});

function MySpacePage() {
  const { ctx, user, tenantId } = useTenant();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const allowed = ctx.access ? can(ctx.access, "hr.own") : false;
  const me = useQuery({ ...myPersonQuery(tenantId, user.id), enabled: allowed });
  const usable = !!me.data?.active;
  const sections = spaceSections(true);
  const section: SpaceSection = isSpaceSection(search.section, true) ? search.section : "summary";
  const select = (s: string) => void navigate({ to: ".", search: s === "summary" ? {} : { section: s } });
  useSectionNav({ parent: "people", title: "My space", items: usable ? sections : [], active: section, onSelect: select });

  if (!allowed) return <NotPermitted title="My space isn't available">Your access to this business isn't active, so there's nothing to show here.</NotPermitted>;
  const admin = ctx.access ? can(ctx.access, "hr.admin") : false;

  return (
    <div className="max-w-6xl">
      <PageHeader title="My space" description={me.data ? `${me.data.full_name} · private to you, with shared records visible to Owner/Admins only.` : "Your own records in this business."} />
      {me.error ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 text-sm text-destructive">
          <span>Your person record didn't load. Nothing has been changed.</span>
          <Button type="button" variant="outline" size="sm" onClick={() => void me.refetch()}><RotateCcw className="size-4" aria-hidden /> Try again</Button>
        </div>
      ) : me.data === undefined ? <p className="text-sm text-muted-foreground">Loading your space…</p>
        : me.data === null ? (
          <div className="rounded-lg border border-border bg-card p-5 text-sm text-muted-foreground">
            <p>Your login isn't linked to a person record, so there's no space to show for you. Nothing is assumed about who you are.</p>
            {admin ? (
              <Button asChild variant="outline" size="sm" className="mt-3"><Link to="/t/$tenantId/people" params={{ tenantId }}>Link your login in People <ArrowRight className="size-4" aria-hidden /></Link></Button>
            ) : <p className="mt-1">Ask an Owner/Admin to link it in People.</p>}
          </div>
        ) : !me.data.active ? (
          <p className="rounded-lg border border-border bg-card p-5 text-sm text-muted-foreground">Your person record is marked inactive, so your space isn't available. Ask an Owner/Admin if this is wrong.</p>
        ) : (
          <>
            <SectionHeading label={sections.find((s) => s.value === section)?.label ?? "Summary"} />
            <EmployeeSpace v={{ tenantId, today: todayIn(ctx.tenant?.timezone ?? "Europe/London"), employee: me.data, isSelf: true, isAdmin: admin }} section={section} onSelect={select} />
          </>
        )}
    </div>
  );
}
