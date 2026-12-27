import { createFileRoute, Link } from "@tanstack/react-router";
import { Briefcase, Building2, CalendarDays, ChevronRight, Hash, LayoutDashboard, Layers, Link2, ListChecks, Milestone, SunMoon, Tag, Users, type LucideIcon } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { settingsNav, type SettingsPath } from "@/lib/domain/navigation";
import { useTenant } from "@/lib/use-tenant";

const ICON: Record<SettingsPath, LucideIcon> = {
  "/t/$tenantId/settings/users": Users,
  "/t/$tenantId/settings/branding": Tag,
  "/t/$tenantId/settings/templates": ListChecks,
  "/t/$tenantId/settings/dashboard": LayoutDashboard,
  "/t/$tenantId/settings/numbering": Hash,
  "/t/$tenantId/settings/calendar": CalendarDays,
  "/t/$tenantId/settings/pathway": Milestone,
  "/t/$tenantId/settings/modules": Layers,
  "/t/$tenantId/settings/xero": Link2,
  "/t/$tenantId/settings/appearance": SunMoon,
  "/t/$tenantId/settings/commission": Briefcase,
};

export const Route = createFileRoute("/_authenticated/t/$tenantId/settings/")({
  head: () => ({
    meta: [
      { title: "Settings — Emerald Rock OS" },
      { name: "description", content: "The settings you can change for this business and for yourself." },
      { property: "og:title", content: "Settings — Emerald Rock OS" },
      { property: "og:description", content: "The settings you can change for this business and for yourself." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SettingsHub,
});

/** One card per settings page this person may use; each page keeps its own guard and its own save. */
function SettingsHub() {
  const { ctx, tenantId } = useTenant();
  const pages = settingsNav(ctx.access);
  return (
    <div className="max-w-6xl">
      <PageHeader title="Workspace Settings" description={<><Building2 className="mr-1.5 inline size-4 align-[-2px]" aria-hidden />{ctx.tenant?.displayName}</>} />
      <ul className="grid gap-4 md:grid-cols-2">
        {pages.map((p) => {
          const Icon = ICON[p.to];
          return (
            <li key={p.to}>
              <Link to={p.to} params={{ tenantId }} className="group grid h-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-5 rounded-lg border border-border bg-card p-5 shadow-card outline-hidden transition-colors hover:border-primary focus-visible:ring-2 focus-visible:ring-ring sm:p-6">
                <Icon className="size-10 shrink-0 text-primary sm:size-12" strokeWidth={1.4} aria-hidden />
                <span className="min-w-0">
                  <span className="block font-display text-lg font-bold text-foreground sm:text-xl">{p.label}</span>
                  <span className="mt-0.5 block text-[15px] text-muted-foreground">{p.about}</span>
                </span>
                <ChevronRight className="size-6 shrink-0 text-primary transition-transform group-hover:translate-x-0.5" aria-hidden />
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
