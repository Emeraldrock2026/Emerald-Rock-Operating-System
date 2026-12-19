import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useLayoutEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { toast } from "sonner";
import { Building2, Check, ChevronsUpDown, ClipboardCheck, Home, LayoutDashboard, LogOut, Users, UsersRound, Briefcase, FolderKanban, Menu, CircleUser, Settings, CalendarDays, Clock, Sun, Moon, Monitor, Download, type LucideIcon } from "lucide-react";
import markAsset from "@/assets/emerald-rock-mark.png.asset.json";
import { availableExports } from "@/lib/domain/exports";
import { mainNav, settingsNav, timeNav, type NavKey } from "@/lib/domain/navigation";
import { can } from "@/lib/domain/permissions";
import { approvalSummaryQuery } from "@/lib/approvals-data";
import { BrandMark } from "./brand-mark";
import { SectionNavContext, type SectionGroup } from "./section-nav";
import { signOut } from "./sign-out";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { DEFAULT_BRANDING, type Appearance } from "@/lib/domain/brand";
import { accentIsDark, brandStyle, logoUrlQuery } from "@/lib/branding";
import { getPersonalAppearance, savePersonalAppearance, setBusinessAppearance, subscribeAppearance } from "@/lib/appearance";
import { friendlyError } from "@/lib/db-errors";
import { ENVIRONMENT_LABEL, ROLE_LABEL } from "@/lib/labels";
import { forgetOtherTenants, isUsable, myMembershipsQuery, type TenantContext } from "@/lib/session";
import { cn } from "@/lib/utils";

const ICONS: Record<NavKey, LucideIcon> = {
  home: Home, approvals: ClipboardCheck, team: UsersRound, overview: LayoutDashboard, people: Users, projects: FolderKanban, planner: CalendarDays,
  time: Clock, clients: Briefcase, exports: Download, settings: Settings,
};

const ITEM = "group relative flex min-h-10 items-center gap-3 rounded-md px-3 py-2 text-sm tracking-[0.01em] text-sidebar-foreground outline-hidden transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring";
const ITEM_ACTIVE = "bg-sidebar-accent font-medium text-sidebar-accent-foreground before:absolute before:inset-y-1.5 before:-left-3 before:w-0.5 before:rounded-full before:bg-sidebar-primary";
const SUB = "block w-full rounded-md px-3 py-1.5 text-left text-[13px] text-sidebar-foreground outline-hidden transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring";
const SUB_ACTIVE = "font-medium text-sidebar-accent-foreground bg-sidebar-accent";

/** Businesses on the standard Emerald Rock colours get the Emerald Rock masthead; custom colours keep their own identity. */
const usesStandardPalette = (accent: string) => accent.toLowerCase() === DEFAULT_BRANDING.accent.toLowerCase();

export function AppShell({ ctx, user, children }: { ctx: TenantContext; user: { id: string; email: string }; children: ReactNode }) {
  const tenant = ctx.tenant!;
  // Branding goes on <html> before paint so dialogs and menus (rendered outside this tree) match,
  // and is removed when leaving the business so the next one never shows the previous colours.
  useLayoutEffect(() => {
    const root = document.documentElement;
    const vars = brandStyle(tenant.brandColour, tenant.accentColour) as Record<string, string>;
    for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
    root.classList.add("brand-scope");
    return () => {
      for (const k of Object.keys(vars)) root.style.removeProperty(k);
      root.classList.remove("brand-scope");
    };
  }, [tenant.id, tenant.brandColour, tenant.accentColour]);
  useLayoutEffect(() => {
    setBusinessAppearance(tenant.defaultAppearance);
  }, [tenant.id, tenant.defaultAppearance]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [group, setGroup] = useState<SectionGroup | null>(null);
  const openMenu = useCallback(() => setMenuOpen(true), []);
  const sectionNav = useMemo(() => ({ set: setGroup, openMenu }), [openMenu]);
  const standard = usesStandardPalette(tenant.accentColour);

  const navBody = (
    <div className={cn("nav-surface flex min-h-full flex-col text-sidebar-foreground", standard && "nav-emerald-rock")}>
      <Masthead tenant={tenant} standard={standard} />
      <MainNav ctx={ctx} tenantId={tenant.id} group={group} onNavigate={() => setMenuOpen(false)} />
      <div className="mt-auto flex items-center justify-between gap-3 border-t border-sidebar-border px-6 py-4 text-[11px] text-sidebar-foreground/75">
        <BrandMark className="text-[11px] font-medium" />
        <span className="font-mono">{ENVIRONMENT_LABEL}</span>
      </div>
    </div>
  );

  return (
    <SectionNavContext.Provider value={sectionNav}>
      <div className="flex min-h-screen bg-background">
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-border bg-card px-4">
            <TenantSwitcher ctx={ctx} userId={user.id} />
            {tenant.isDemo ? (
              <span className="hidden shrink-0 rounded border border-border px-1.5 py-0.5 text-xs text-muted-foreground sm:inline">Demo business</span>
            ) : null}
            <div className="ml-auto flex min-w-0 items-center gap-1">
              <UserMenu ctx={ctx} email={user.email} userId={user.id} />
              <Button asChild variant="outline" size="sm" className="shrink-0 lg:hidden">
                <Link to="/t/$tenantId" params={{ tenantId: tenant.id }}><Home className="size-4" aria-hidden /> Home</Link>
              </Button>
              <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
                <SheetTrigger asChild>
                  <Button variant="ghost" size="icon" className="shrink-0 lg:hidden" aria-label="Open menu">
                    <Menu className="size-5" />
                  </Button>
                </SheetTrigger>
                <SheetContent side="right" className="w-72 max-w-[85vw] overflow-y-auto border-sidebar-border p-0 [&>button]:z-10 [&>button]:text-sidebar-accent-foreground [&>button]:opacity-90 [&>button]:ring-offset-0 [&>button]:focus:ring-sidebar-ring [&>button]:data-[state=open]:bg-transparent">
                  <SheetTitle className="sr-only">Menu</SheetTitle>
                  {navBody}
                </SheetContent>
              </Sheet>
            </div>
          </header>
          <main className="min-w-0 flex-1 px-4 py-6 md:px-8">{children}</main>
        </div>
        <aside className="hidden w-64 shrink-0 border-l border-sidebar-border lg:block">
          <div className="sticky top-0 h-screen overflow-y-auto">{navBody}</div>
        </aside>
      </div>
    </SectionNavContext.Provider>
  );
}

/** Fine contour rings, drawn in the navigation's own accent so they suit any business colours. */
const CONTOURS = Array.from({ length: 10 }, (_, k) => {
  const r = 12 + k * 10.5;
  const pts = Array.from({ length: 72 }, (_, i) => {
    const t = (i / 72) * Math.PI * 2;
    const d = r * (1 + 0.16 * Math.sin(3 * t + k * 0.35) + 0.09 * Math.sin(5 * t + 1.1 * k) + 0.05 * Math.sin(2 * t - 0.6 * k));
    return `${(110 + d * Math.cos(t)).toFixed(1)} ${(96 + d * Math.sin(t) * 0.82).toFixed(1)}`;
  });
  return `M${pts.join("L")}Z`;
});

function Masthead({ tenant, standard }: { tenant: NonNullable<TenantContext["tenant"]>; standard: boolean }) {
  return (
    <div className="relative isolate overflow-hidden border-b border-sidebar-border px-6 pb-6 pt-7">
      <svg viewBox="0 0 220 190" aria-hidden className="pointer-events-none absolute -right-16 -top-10 -z-10 w-72 text-sidebar-primary opacity-25" fill="none" stroke="currentColor" strokeWidth="0.6">
        {CONTOURS.map((d) => <path key={d} d={d} />)}
      </svg>
      {standard ? (
        <>
          {/* The artwork has wide transparent margins, so it is cropped to the mark itself. */}
          <span className="relative block aspect-[851/583] w-[4.5rem] overflow-hidden">
            <img src={markAsset.url} alt="" width={1600} height={1600} className="absolute left-[-43.6%] top-[-89.4%] w-[188%] max-w-none" />
          </span>
          <span className="mt-4 block font-display text-[13px] font-semibold uppercase leading-snug tracking-[0.18em] text-sidebar-accent-foreground">{tenant.displayName}</span>
          <span className="mt-1 block font-mono text-[10px] uppercase tracking-[0.22em] text-sidebar-foreground/75">Operating system</span>
        </>
      ) : (
        <TenantLogo tenant={tenant} />
      )}
    </div>
  );
}

function MainNav({ ctx, tenantId, group, onNavigate }: { ctx: TenantContext; tenantId: string; group: SectionGroup | null; onNavigate: () => void }) {
  const location = useRouterState({ select: (s) => s.location });
  const search = location.search as Record<string, unknown>;
  const base = `/t/${tenantId}`;
  const inSettings = location.pathname.startsWith(`${base}/settings`);
  const inPeople = location.pathname.startsWith(`${base}/people`);
  const onTime = location.pathname === `${base}/time`;
  const view = onTime ? search["view"] : undefined;
  const week = typeof search["week"] === "string" ? (search["week"] as string) : undefined;
  // Being a line manager is not a role, so the database is asked once whether this person has anything to approve for.
  const usable = !!ctx.access && ctx.access.status === "active" && ctx.access.tenantActive;
  const approvals = useQuery({ ...approvalSummaryQuery(tenantId), enabled: usable, retry: false });
  const waiting = (approvals.data?.timesheets ?? 0) + (approvals.data?.leave ?? 0);
  const items = mainNav(ctx.access, availableExports(ctx.access).length > 0, approvals.data?.approver ?? false);
  const timeItems = timeNav(ctx.access);
  const activeView = timeItems.some((t) => t.view === view) ? view : undefined;

  return (
    <nav aria-label="Main" className="px-3 py-4">
      <ul className="flex flex-col gap-0.5">
        {items.map((item) => {
          const Icon = ICONS[item.key];
          const exact = item.key === "home";
          const forced = item.key === "settings" && inSettings;
          return (
            <li key={item.key} className={cn(item.key === "home" && "mb-2 border-b border-sidebar-border pb-2")}>
              <Link to={item.to} params={{ tenantId }} activeOptions={{ exact, includeSearch: false }} onClick={onNavigate}
                className={cn(ITEM, forced && ITEM_ACTIVE)} {...(forced ? { "aria-current": "page" as const } : {})}
                activeProps={{ className: ITEM_ACTIVE, "aria-current": "page" }}>
                <Icon className="size-[18px] shrink-0 opacity-90" aria-hidden />
                <span className="min-w-0 truncate">{item.label}</span>
                {item.key === "approvals" && waiting > 0 ? (
                  <span className="ml-auto shrink-0 rounded-full bg-sidebar-primary px-1.5 py-0.5 text-[11px] font-semibold leading-none tabular-nums text-sidebar-primary-foreground" aria-label={`${waiting} waiting`}>{waiting}</span>
                ) : null}
              </Link>
              {item.key === "people" && inPeople && ctx.access && can(ctx.access, "hr.own") ? (
                <SubMenu label="People">
                  <li><Link to="/t/$tenantId/people" params={{ tenantId }} activeOptions={{ exact: true, includeSearch: false }} onClick={onNavigate} className={SUB} activeProps={{ className: SUB_ACTIVE, "aria-current": "page" }}>{can(ctx.access, "employees.view_all") ? "Directory" : "My hours"}</Link></li>
                  <li><Link to="/t/$tenantId/people/me" params={{ tenantId }} activeOptions={{ includeSearch: false }} onClick={onNavigate} className={SUB} activeProps={{ className: SUB_ACTIVE, "aria-current": "page" }}>My space</Link></li>
                </SubMenu>
              ) : null}
              {item.key === "settings" && inSettings ? (
                <SubMenu label="Settings sections">
                  {settingsNav(ctx.access).map((s) => (
                    <li key={s.to}>
                      <Link to={s.to} params={{ tenantId }} onClick={onNavigate} className={SUB} activeProps={{ className: SUB_ACTIVE, "aria-current": "page" }}>{s.label}</Link>
                    </li>
                  ))}
                </SubMenu>
              ) : null}
              {item.key === "time" && onTime && timeItems.length > 1 ? (
                <SubMenu label="Time sections">
                  {timeItems.map((t) => (
                    <li key={t.label}>
                      <Link to="/t/$tenantId/time" params={{ tenantId }} search={t.view ? { view: t.view } : week ? { week } : {}} onClick={onNavigate}
                        aria-current={activeView === t.view ? "page" : undefined} className={cn(SUB, activeView === t.view && SUB_ACTIVE)}>{t.label}</Link>
                    </li>
                  ))}
                </SubMenu>
              ) : null}
              {group && group.parent === item.key ? (
                <SubMenu label={group.title}>
                  {group.items.map((g) => (
                    <li key={g.value}>
                      <button type="button" aria-current={group.active === g.value ? "page" : undefined} className={cn(SUB, group.active === g.value && SUB_ACTIVE)}
                        onClick={() => { group.onSelect(g.value); onNavigate(); }}>{g.label}</button>
                    </li>
                  ))}
                </SubMenu>
              ) : null}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function SubMenu({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="mb-2 ml-[1.3rem] mt-1 border-l border-sidebar-border pl-2">
      <p className="truncate px-3 pb-1 pt-0.5 font-mono text-[10px] uppercase tracking-[0.16em] text-sidebar-foreground/70">{label}</p>
      <ul aria-label={label} className="flex flex-col gap-0.5">{children}</ul>
    </div>
  );
}

function TenantSwitcher({ ctx, userId }: { ctx: TenantContext; userId: string }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: memberships = [] } = useQuery(myMembershipsQuery(userId));
  const usable = memberships.filter(isUsable);
  const tenant = ctx.tenant!;

  const current = (
    <span className="flex min-w-0 items-center gap-2 text-sm">
      <Building2 className="size-4 text-muted-foreground" aria-hidden />
      <span className="sr-only">Active business: </span>
      <span className="truncate font-semibold text-foreground">{tenant.displayName}</span>
    </span>
  );

  if (usable.length <= 1) return current;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="min-w-0 gap-2 px-2" aria-label={`Active business: ${tenant.displayName}. Switch business`}>
          {current}
          <ChevronsUpDown className="size-4 text-muted-foreground" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel>Switch business</DropdownMenuLabel>
        {usable.map((m) => (
          <DropdownMenuItem
            key={m.id}
            onSelect={() => {
              if (m.tenantId === tenant.id) return;
              forgetOtherTenants(queryClient, m.tenantId);
              navigate({ to: "/t/$tenantId", params: { tenantId: m.tenantId } });
            }}
            className="flex items-start gap-2"
          >
            <Check className={cn("mt-0.5 size-4", m.tenantId === tenant.id ? "opacity-100" : "opacity-0")} aria-hidden />
            <span>
              <span className="block">{m.tenant?.displayName}</span>
              <span className="block text-xs text-muted-foreground">{ROLE_LABEL[m.role]}</span>
            </span>
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => navigate({ to: "/select-business", search: { choose: "1" } })}>
          All businesses
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function TenantLogo({ tenant }: { tenant: NonNullable<TenantContext["tenant"]> }) {
  const path = (accentIsDark(tenant.accentColour) ? tenant.logoDarkPath : null) ?? tenant.logoPath;
  const url = useQuery(logoUrlQuery(tenant.id, path));
  if (path && url.isPending) return <div className="h-12" aria-hidden />;
  if (path && url.data) {
    return <img key={url.data} src={url.data} alt={tenant.displayName} className="h-12 w-auto max-w-full object-contain object-left" />;
  }
  return <span className="block font-display text-base font-semibold tracking-tight text-sidebar-accent-foreground">{tenant.displayName}</span>;
}

const APPEARANCE_OPTIONS = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
] as const;

function UserMenu({ ctx, email, userId }: { ctx: TenantContext; email: string; userId: string }) {
  const personal = useSyncExternalStore(subscribeAppearance, getPersonalAppearance, () => null);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const role = ctx.membership ? ROLE_LABEL[ctx.membership.role] : "";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="max-w-[16rem] gap-2 px-2 text-sm" aria-label={`Account menu for ${email}`}>
          <CircleUser className="size-5 sm:hidden" aria-hidden />
          <span className="hidden truncate sm:inline">{email}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel className="font-normal">
          <span className="block truncate text-sm text-foreground">{email}</span>
          <span className="block text-xs text-muted-foreground">{role}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Appearance</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={personal ?? "business"}
          onValueChange={(v) => {
            savePersonalAppearance(userId, v === "business" ? null : (v as Appearance)).catch((e) => toast.error(friendlyError(e)));
          }}
        >
          {APPEARANCE_OPTIONS.map((o) => (
            <DropdownMenuRadioItem key={o.value} value={o.value}>
              <o.icon className="mr-2 size-4" aria-hidden /> {o.label}
            </DropdownMenuRadioItem>
          ))}
          <DropdownMenuRadioItem value="business">Business default</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => signOut(queryClient, navigate)}>
          <LogOut className="size-4" aria-hidden /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
