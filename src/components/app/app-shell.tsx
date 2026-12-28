import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { toast } from "sonner";
import { ArrowLeft, Bell, CalendarRange, ChartGantt, Check, Clock, Folder, Home, Layers, LogOut, Menu, Monitor, Moon, Search, Settings, ShieldCheck, Waves, Sun, UserRound, Users, type LucideIcon } from "lucide-react";
import markAsset from "@/assets/emerald-rock-mark.png.asset.json";
import { availableExports } from "@/lib/domain/exports";
import { registerReturn } from "@/lib/register-return";
import { parseReturn, returnSearch } from "@/lib/domain/project-register";
import { activeTab, areaOf, areaTabs, backLink, projectTools, type BackEntry, canSeeApprovals, financeNav, mainNav, timeNav, type Area, type NavEntry, type NavKey, type TabEntry } from "@/lib/domain/navigation";
import { teamDaysQuery } from "@/lib/diary-plan-data";
import { todayIn } from "@/lib/domain/dates";
import { trainingMatrixQuery } from "@/lib/diary-data";
import { startersQuery } from "@/lib/starters-data";
import { can } from "@/lib/domain/permissions";
import { useMyNotifications } from "@/lib/notifications-data";
import { myPersonQuery } from "@/lib/my-space-data";
import { Masthead, longDateGB, mastheadFor } from "./masthead";
import { SectionNavContext, type SectionGroup } from "./section-nav";
import { signOut } from "./sign-out";
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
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
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { DEFAULT_BRANDING, type Appearance } from "@/lib/domain/brand";
import { accentIsDark, brandStyle, logoUrlQuery } from "@/lib/branding";
import { getPersonalAppearance, savePersonalAppearance, setBusinessAppearance, subscribeAppearance } from "@/lib/appearance";
import { friendlyError } from "@/lib/db-errors";
import { APP_NAME, ROLE_LABEL } from "@/lib/labels";
import { forgetOtherTenants, isPlatformAdminQuery, isUsable, myMembershipsQuery, type TenantContext } from "@/lib/session";
import { cn } from "@/lib/utils";
import { useRiverGate } from "@/lib/river-access-data";
import { riverSession } from "@/lib/river-session";
import { integritySession } from "@/lib/integrity-session";
import { canUseProgrammeIntegrity } from "@/lib/domain/programme-integrity/access";

const ICONS: Record<NavKey, LucideIcon> = { home: Home, projects: Folder, resources: CalendarRange, plan: ChartGantt, integrity: ShieldCheck, river: Waves, people: Users, space: UserRound, business: Layers };
const AREA_LABEL: Partial<Record<Area, string>> = { projects: "Projects", resources: "Resources", people: "People", business: "Business", settings: "Settings" };

const FOCUS = "outline-hidden focus-visible:ring-2 focus-visible:ring-sidebar-ring";
const ITEM = `group relative ml-4 flex min-h-11 items-center gap-3.5 rounded-l-lg py-2 pl-4 pr-4 font-display text-[15px] font-medium text-sidebar-accent-foreground transition-colors hover:bg-sidebar-accent ${FOCUS}`;
const ITEM_ACTIVE = "bg-sidebar-primary text-sidebar-primary-foreground hover:bg-sidebar-primary";
const TAB = "inline-flex min-h-11 shrink-0 items-center whitespace-nowrap border-b-2 border-transparent px-3 font-display text-sm font-semibold text-muted-foreground outline-hidden transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring";
const TAB_ACTIVE = "border-primary text-foreground";
const PILL = "inline-flex min-h-9 shrink-0 items-center whitespace-nowrap rounded-full px-3 text-[13px] text-muted-foreground outline-hidden transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring";
const PILL_ACTIVE = "bg-muted font-semibold text-foreground";
const BAR_BUTTON = `relative inline-flex size-10 shrink-0 items-center justify-center rounded-full text-sidebar-accent-foreground transition-colors hover:bg-sidebar-accent ${FOCUS}`;

/** Businesses on the standard Emerald Rock colours get the Emerald Rock identity; custom colours keep their own. */
const usesStandardPalette = (accent: string) => accent.toLowerCase() === DEFAULT_BRANDING.accent.toLowerCase();

interface Destination { id: string; label: string; group: string; run: () => void }

function useActivePage(tenantId: string): { path: string; search: Record<string, unknown> } {
  const location = useRouterState({ select: (s) => s.location });
  const base = `/t/${tenantId}`;
  const path = location.pathname.startsWith(base) ? location.pathname.slice(base.length).replace(/\/$/, "") : "";
  return { path, search: location.search as Record<string, unknown> };
}

export function AppShell({ ctx, user, children }: { ctx: TenantContext; user: { id: string; email: string }; children: ReactNode }) {
  const tenant = ctx.tenant!;
  const river = useRiverGate(tenant.id, user.id);
  useEffect(() => { if (river.data && !river.data.allowed) riverSession.reset(); }, [river.data]);
  // A River conversation belongs to one person in one business: anything held for another is dropped on arrival.
  useEffect(() => { riverSession.keepOnly(tenant.id, user.id); integritySession.keepOnly(tenant.id, user.id); }, [tenant.id, user.id]);
  // A kept programme check does not outlive the checker being available to this person here.
  const integrityOn = canUseProgrammeIntegrity(ctx.access);
  useEffect(() => { if (!integrityOn) integritySession.reset(); }, [integrityOn]);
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
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [group, setGroup] = useState<SectionGroup | null>(null);
  const openMenu = useCallback(() => setMenuOpen(true), []);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  const sectionNav = useMemo(() => ({ set: setGroup, openMenu }), [openMenu]);
  const standard = usesStandardPalette(tenant.accentColour);
  const surface = cn("nav-surface", standard && "nav-emerald-rock");
  const tenantId = tenant.id;
  const active = useActivePage(tenantId);
  // The same read as My Day and the Notifications page, so the number here always matches them. Being a line
  // manager is not a role, so the database says whether this person has anything to approve for.
  const mine = useMyNotifications(ctx, tenantId, user.id);
  const approver = mine.summary?.approver ?? false;
  const items = mainNav(ctx.access, approver, river.data);
  const area = areaOf(active.path, ctx.access);
  const everyone = !!ctx.access && can(ctx.access, "employees.view_all");
  // Team pages decide their own scope in the database; a tab appears only once it says there is something for this person.
  const inPeople = area === "people" && !!ctx.access && ctx.access.status === "active" && ctx.access.tenantActive;
  const training = useQuery({ ...trainingMatrixQuery(tenantId), enabled: inPeople });
  const starters = useQuery({ ...startersQuery(tenantId), enabled: inPeople });
  const sharedDay = todayIn("Europe/London");
  const teamDiary = useQuery({ ...teamDaysQuery(tenantId, sharedDay, sharedDay), enabled: area === "resources" && !!ctx.access && ctx.access.status === "active" && ctx.access.tenantActive });
  const flags = { teamReports: teamDiary.data?.scope === "reports", hasExports: availableExports(ctx.access).length > 0, approver, training: !!training.data && training.data.scope !== "none", starters: !!starters.data && starters.data.role !== "none" };
  const tabs = areaTabs(area, ctx.access, flags);
  const here = activeTab(tabs, active.path);
  const back = backLink(active.path);
  const section = [active.search["section"], active.search["view"], group?.active].find((x): x is string => typeof x === "string");
  const info = mastheadFor(active.path, section, {
    approvals: canSeeApprovals(ctx.access, approver) ? "Approvals" : "Notifications", people: everyone ? "People" : "My hours",
    planner: ctx.access && can(ctx.access, "allocations.view_all") ? "Planner" : "My work",
  });
  const date = longDateGB(tenant.timezone);
  const bellLabel = mine.count > 0 ? `Notifications, ${mine.count} waiting` : "Notifications";

  // Everything the person may open, for the search box: the menu, each area's tabs and the sections of this page.
  const seen = new Set<string>(items.map((i) => i.to));
  const areaDestinations: Destination[] = (["projects", "resources", "people", "business", "settings"] as const).flatMap((a) =>
    areaTabs(a, ctx.access, flags).filter((t) => !seen.has(t.to) && !!seen.add(t.to)).map((t): Destination => ({ id: t.to, label: t.label, group: AREA_LABEL[a] ?? "Go To", run: () => void navigate({ to: t.to, params: { tenantId } }) })));
  const destinations: Destination[] = [
    ...items.map((i): Destination => ({ id: i.key, label: i.label, group: "Go To", run: () => void navigate({ to: i.to, params: { tenantId } }) })),
    ...(ctx.access && ctx.access.status === "active" && ctx.access.tenantActive ? [{ id: "notifications", label: canSeeApprovals(ctx.access, approver) ? "Notifications And Approvals" : "Notifications", group: "Go To", run: () => void navigate({ to: "/t/$tenantId/approvals", params: { tenantId } }) }] : []),
    ...areaDestinations,
    ...projectTools(ctx.access).map((t): Destination => ({ id: t.to, label: t.label, group: "Projects", run: () => void navigate({ to: t.to, params: { tenantId } }) })),
    ...timeNav(ctx.access).map((t): Destination => ({ id: `time-${t.label}`, label: t.label, group: "Timesheets", run: () => void navigate({ to: "/t/$tenantId/time", params: { tenantId }, search: t.view ? { view: t.view } : {} }) })),
    ...financeNav(ctx.access).map((f): Destination => ({ id: `finance-${f.label}`, label: f.label, group: "Finance", run: () => void navigate({ to: "/t/$tenantId/finance", params: { tenantId }, search: f.view ? { view: f.view } : {} }) })),
    ...(group ? group.items.map((g): Destination => ({ id: `section-${g.value}`, label: g.label, group: `On this page: ${group.title}`, run: () => group.onSelect(g.value) })) : []),
  ];
  const groups = [...new Set(destinations.map((d) => d.group))];

  const tools = (
    <>
      <button type="button" className={BAR_BUTTON} aria-label="Search" onClick={() => setSearchOpen(true)}><Search className="size-[22px]" aria-hidden /></button>
      <Link to="/t/$tenantId/approvals" params={{ tenantId }} className={BAR_BUTTON} aria-label={bellLabel}>
        <Bell className="size-[22px]" aria-hidden />
        {mine.count > 0 ? <span aria-hidden className="absolute right-0.5 top-0.5 min-w-[18px] rounded-full bg-sidebar-primary px-1 text-center text-[11px] font-bold leading-[18px] tabular-nums text-sidebar-primary-foreground">{mine.count}</span> : null}
      </Link>
    </>
  );
  const rail = (onNavigate: () => void) => (
    <Rail ctx={ctx} tenant={tenant} user={user} standard={standard} items={items} area={area} onNavigate={onNavigate} />
  );

  return (
    <SectionNavContext.Provider value={sectionNav}>
      <div className="min-h-screen bg-background lg:pr-[clamp(15rem,18vw,19rem)] print:pr-0">
        {/* Phones and tablets: a slim bar that stays put, with Home and the menu always to hand. */}
        <header className={cn(surface, "sticky top-0 z-40 flex h-14 items-center gap-1 border-b border-sidebar-border px-2 lg:hidden print:hidden")}>
          <Link to="/t/$tenantId" params={{ tenantId }} className={cn("inline-flex h-10 shrink-0 items-center gap-2 rounded-full px-3 font-display text-sm font-semibold text-sidebar-accent-foreground hover:bg-sidebar-accent", FOCUS)}>
            <Home className="size-5" aria-hidden /> Home
          </Link>
          <span className="min-w-0 flex-1 truncate px-1 text-xs text-sidebar-foreground/80"><span className="sr-only">Active business: </span>{tenant.displayName}</span>
          {tools}
          <button ref={menuButton} type="button" onClick={openMenu} aria-haspopup="dialog" aria-expanded={menuOpen}
            className={cn("inline-flex h-10 shrink-0 items-center gap-2 rounded-full px-3 font-display text-sm font-semibold text-sidebar-accent-foreground hover:bg-sidebar-accent", FOCUS)}>
            <Menu className="size-5" aria-hidden /> Menu
          </button>
        </header>
        <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
          <SheetContent side="right" onCloseAutoFocus={(e) => { e.preventDefault(); menuButton.current?.focus(); }} className={cn(surface, "w-[19rem] max-w-[88vw] gap-0 border-sidebar-border p-0 sm:max-w-[19rem] [&>button]:right-3 [&>button]:top-3 [&>button]:z-10 [&>button]:rounded-full [&>button]:p-2 [&>button]:text-sidebar-accent-foreground [&>button]:opacity-100 [&>button]:ring-offset-0 [&>button]:focus:ring-sidebar-ring [&>button]:data-[state=open]:bg-transparent [&>button>svg]:size-5")}>
            <SheetTitle className="sr-only">Menu</SheetTitle>
            <SheetDescription className="sr-only">Every page you can open in {tenant.displayName}.</SheetDescription>
            {rail(closeMenu)}
          </SheetContent>
        </Sheet>

        <Masthead info={info} date={date} tone={standard ? "emerald" : accentIsDark(tenant.accentColour) ? "plain" : "none"} className={standard ? "nav-emerald-rock" : ""}>
          <div className="absolute right-6 top-5 hidden items-center gap-2 lg:flex">{tools}</div>
          {tenant.isDemo ? <span className="absolute bottom-3 left-4 rounded-full border border-sidebar-border px-2 py-0.5 text-[11px] text-sidebar-foreground md:left-10">Demo business</span> : null}
        </Masthead>
        <LocalTabs ctx={ctx} tenantId={tenantId} area={area} tabs={tabs} here={here} back={back} active={active} group={group} />
        <main className="min-w-0 px-4 pb-12 pt-6 md:px-9 md:pt-9">{children}</main>

        <aside className={cn(surface, "fixed inset-y-0 right-0 z-30 hidden w-[clamp(15rem,18vw,19rem)] lg:block print:hidden")}>{rail(() => {})}</aside>

        <CommandDialog open={searchOpen} onOpenChange={setSearchOpen}>
          <CommandInput placeholder="Search pages you can open…" aria-label="Search pages" />
          <CommandList>
            <CommandEmpty>Nothing you can open matches that.</CommandEmpty>
            {groups.map((g) => (
              <CommandGroup key={g} heading={g}>
                {destinations.filter((d) => d.group === g).map((d) => (
                  <CommandItem key={d.id} value={`${d.label} ${g}`} onSelect={() => { setSearchOpen(false); d.run(); }}>{d.label}</CommandItem>
                ))}
              </CommandGroup>
            ))}
          </CommandList>
        </CommandDialog>
      </div>
    </SectionNavContext.Provider>
  );
}

type Tenant = NonNullable<TenantContext["tenant"]>;

/**
 * The tabs of the area on show, directly under the page heading, on every screen size. A second row holds the views of
 * Timesheets and Finance, or the sections of the record that is open. Rows scroll sideways on phones rather than wrapping.
 */
function LocalTabs({ ctx, tenantId, area, tabs, here, back, active, group }: {
  ctx: TenantContext; tenantId: string; area: Area; tabs: TabEntry[]; here: TabEntry | null; back: BackEntry | null;
  active: { path: string; search: Record<string, unknown> }; group: SectionGroup | null;
}) {
  const timeItems = active.path === "/time" ? timeNav(ctx.access) : [];
  const financeItems = active.path === "/finance" ? financeNav(ctx.access) : [];
  const view = active.search["view"];
  const week = typeof active.search["week"] === "string" ? (active.search["week"] as string) : undefined;
  const timeView = timeItems.some((t) => t.view === view) ? view : undefined;
  const financeView = financeItems.some((f) => f.view === view) ? view : undefined;
  const clusters = group ? [...new Set(group.items.map((g) => g.group ?? ""))] : [];
  const showTabs = tabs.length > 1 || (tabs.length === 1 && tabs[0] !== here);
  if (!back && !showTabs && timeItems.length < 2 && !financeItems.length && !group) return null;
  const ROW = "flex items-center gap-1 overflow-x-auto overscroll-x-contain px-3 md:px-8";
  return (
    <div className="border-b border-border bg-card">
      {back ? (
        <div className="px-4 pt-3 md:px-9">
          {(() => {
            const cls = "inline-flex min-h-9 items-center gap-1.5 rounded-md text-sm font-medium text-primary underline-offset-4 outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-ring";
            const inner = <><ArrowLeft className="size-4" aria-hidden /> Back To {back.label}</>;
            // The register view a detail page was opened from travels in its address (validated), so it survives a refresh.
            const from = parseReturn(active.search["from"]);
            if (back.enquiryId) return <Link to="/t/$tenantId/opportunities/$opportunityId" params={{ tenantId, opportunityId: back.enquiryId }} search={returnSearch(active.search["from"])} className={cls}>{inner}</Link>;
            // Back to the register returns to the filters the person last had there.
            if (back.to === "/t/$tenantId/projects") return <Link to="/t/$tenantId/projects" params={{ tenantId }} search={Object.keys(from).length ? from : registerReturn(tenantId)} className={cls}>{inner}</Link>;
            return <Link to={back.to} params={{ tenantId }} className={cls}>{inner}</Link>;
          })()}
        </div>
      ) : null}
      {showTabs ? (
        <nav aria-label={`${AREA_LABEL[area] ?? "Page"} tabs`} className={ROW}>
          {tabs.map((t) => (
            <Link key={t.to} to={t.to} params={{ tenantId }} className={cn(TAB, t === here && TAB_ACTIVE)} aria-current={t === here ? "page" : undefined}>{t.label}</Link>
          ))}
        </nav>
      ) : null}
      {timeItems.length > 1 ? (
        <nav aria-label="Timesheet sections" className={cn(ROW, "border-t border-border/60 py-1.5")}>
          {timeItems.map((t) => (
            <Link key={t.label} to="/t/$tenantId/time" params={{ tenantId }} search={t.view ? { view: t.view } : week ? { week } : {}}
              aria-current={timeView === t.view ? "page" : undefined} className={cn(PILL, timeView === t.view && PILL_ACTIVE)}>{t.label}</Link>
          ))}
        </nav>
      ) : null}
      {financeItems.length ? (
        <nav aria-label="Finance sections" className={cn(ROW, "border-t border-border/60 py-1.5")}>
          {financeItems.map((f) => (
            <Link key={f.label} to="/t/$tenantId/finance" params={{ tenantId }} search={f.view ? { view: f.view } : {}}
              aria-current={financeView === f.view ? "page" : undefined} className={cn(PILL, financeView === f.view && PILL_ACTIVE)}>{f.label}</Link>
          ))}
        </nav>
      ) : null}
      {group ? (
        <nav aria-label={group.title} className={cn(ROW, "border-t border-border/60 py-1.5 lg:flex-wrap")}>
          {clusters.map((c, i) => (
            <span key={c} className="flex shrink-0 items-center gap-1 lg:shrink lg:flex-wrap">
              {c ? <span className={cn("shrink-0 pr-1 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground", i > 0 && "ml-2 border-l border-border pl-3")}>{c}</span> : null}
              {group.items.filter((g) => (g.group ?? "") === c).map((g) => (
                <button key={g.value} type="button" aria-current={group.active === g.value ? "page" : undefined} className={cn(PILL, group.active === g.value && PILL_ACTIVE)}
                  onClick={() => group.onSelect(g.value)}>{g.label}</button>
              ))}
            </span>
          ))}
        </nav>
      ) : null}
    </div>
  );
}


/** The one primary menu: a fixed rail on wide screens, the same short list in a right-hand drawer on small ones. */
function Rail({ ctx, tenant, user, standard, items, area, onNavigate }: {
  ctx: TenantContext; tenant: Tenant; user: { id: string; email: string }; standard: boolean; items: NavEntry[]; area: Area; onNavigate: () => void;
}) {
  const tenantId = tenant.id;
  return (
    <div className="flex h-full flex-col">
      <Lockup tenant={tenant} standard={standard} />
      <nav aria-label="Main" className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-3">
        <ul className="flex flex-col gap-1">
          {items.map((item) => {
            const Icon = ICONS[item.key];
            const on = area === item.key;
            return (
              <li key={item.key}>
                <Link to={item.to} params={{ tenantId }} onClick={onNavigate} activeOptions={{ exact: true, includeSearch: true }} activeProps={{}}
                  className={cn(ITEM, on && ITEM_ACTIVE)} aria-current={on ? "page" : undefined}>
                  <Icon className="size-6 shrink-0" strokeWidth={1.6} aria-hidden />
                  <span className="min-w-0 truncate">{item.label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      <div className="ml-6 shrink-0 border-t border-sidebar-border" />
      <UserMenu ctx={ctx} email={user.email} userId={user.id} tenant={tenant} onNavigate={onNavigate} />
    </div>
  );
}

/** The centred mark and name: the Emerald Rock lockup on the standard colours, the business's own logo otherwise. */
function Lockup({ tenant, standard }: { tenant: Tenant; standard: boolean }) {
  if (!standard) return <div className="flex shrink-0 flex-col items-center px-6 pb-6 pt-8 text-center"><TenantLogo tenant={tenant} /></div>;
  const [first, ...rest] = tenant.displayName.trim().split(/\s+/);
  const two = rest.length > 1 ? [`${first} ${rest[0]}`, rest.slice(1).join(" ")] : [tenant.displayName.trim(), ""];
  return (
    <div className="flex shrink-0 flex-col items-center px-4 pb-7 pt-7 text-center">
      {/* The artwork has wide transparent margins, so it is cropped to the mark itself. */}
      <span className="relative block aspect-[851/583] w-[5.75rem] overflow-hidden">
        <img src={markAsset.url} alt="" width={1600} height={1600} className="absolute left-[-43.6%] top-[-89.4%] w-[188%] max-w-none" />
      </span>
      <span className="mt-4 block max-w-full font-display text-[17px] font-medium uppercase leading-tight tracking-[0.24em] text-sidebar-accent-foreground">{two[0]}</span>
      {two[1] ? <span className="mt-1.5 block max-w-full font-display text-[11px] font-medium uppercase tracking-[0.42em] text-sidebar-ring">{two[1]}</span> : null}
    </div>
  );
}

function TenantLogo({ tenant }: { tenant: NonNullable<TenantContext["tenant"]> }) {
  const path = (accentIsDark(tenant.accentColour) ? tenant.logoDarkPath : null) ?? tenant.logoPath;
  const url = useQuery(logoUrlQuery(tenant.id, path));
  if (path && url.isPending) return <div className="h-14" aria-hidden />;
  if (path && url.data) {
    return <img key={url.data} src={url.data} alt={tenant.displayName} className="h-14 w-auto max-w-full object-contain" />;
  }
  return <span className="block font-display text-lg font-semibold tracking-tight text-sidebar-accent-foreground">{tenant.displayName}</span>;
}

const APPEARANCE_OPTIONS = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
] as const;

const initials = (name: string) => name.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";

/** The signed-in person at the foot of the menu: appearance, switching business and signing out. */
function UserMenu({ ctx, email, userId, tenant, onNavigate }: { ctx: TenantContext; email: string; userId: string; tenant: Tenant; onNavigate: () => void }) {
  const river = useRiverGate(tenant.id, userId);
  const personal = useSyncExternalStore(subscribeAppearance, getPersonalAppearance, () => null);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const role = ctx.membership ? ROLE_LABEL[ctx.membership.role] : "";
  // Only the person's own record, already read for their notifications; the name is never guessed from the login.
  const me = useQuery({ ...myPersonQuery(tenant.id, userId), enabled: !!ctx.access && can(ctx.access, "hr.own") });
  const name = me.data?.full_name?.trim() || email;
  const title = me.data?.job_title?.trim() || role;
  const { data: memberships = [] } = useQuery(myMembershipsQuery(userId));
  // The database decides who is a platform administrator; anyone else never sees the link, and the admin pages refuse them anyway.
  const { data: platformAdmin = false } = useQuery(isPlatformAdminQuery(userId));
  const usable = memberships.filter(isUsable);
  return (
    <div className="shrink-0 px-4 pb-3 pt-3">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" aria-label={`Account menu for ${email}`} className={cn("grid w-full grid-cols-[auto_minmax(0,1fr)] items-center gap-3.5 rounded-lg p-2 text-left transition-colors hover:bg-sidebar-accent", FOCUS)}>
            <span aria-hidden className="grid size-12 place-items-center rounded-full border-2 border-sidebar-accent-foreground font-display text-base font-semibold text-sidebar-accent-foreground">{initials(name)}</span>
            <span className="min-w-0">
              <span className="block truncate font-display text-[15px] font-semibold text-sidebar-accent-foreground">{name}</span>
              <span className="block truncate text-[13px] text-sidebar-foreground/75">{title}</span>
            </span>
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" side="top" className="w-64">
          <DropdownMenuLabel className="font-normal">
            <span className="block truncate text-sm text-foreground">{email}</span>
            <span className="block text-xs text-muted-foreground">{role} · {tenant.displayName}</span>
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
          {usable.length > 1 ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Switch Business</DropdownMenuLabel>
              {usable.map((m) => (
                <DropdownMenuItem key={m.id} className="flex items-start gap-2" onSelect={() => {
                  if (m.tenantId === tenant.id) return;
                  forgetOtherTenants(queryClient, m.tenantId);
                  void navigate({ to: "/t/$tenantId", params: { tenantId: m.tenantId } });
                }}>
                  <Check className={cn("mt-0.5 size-4", m.tenantId === tenant.id ? "opacity-100" : "opacity-0")} aria-hidden />
                  <span>
                    <span className="block">{m.tenant?.displayName}</span>
                    <span className="block text-xs text-muted-foreground">{ROLE_LABEL[m.role]}</span>
                  </span>
                </DropdownMenuItem>
              ))}
              <DropdownMenuItem onSelect={() => void navigate({ to: "/select-business", search: { choose: "1" } })}>All Businesses</DropdownMenuItem>
            </>
          ) : null}
          {platformAdmin ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => { onNavigate(); void navigate({ to: "/admin" }); }}>Platform Administration</DropdownMenuItem>
            </>
          ) : null}
          <DropdownMenuSeparator />
          {ctx.access && ctx.access.status === "active" && ctx.access.tenantActive ? (
            <DropdownMenuItem onSelect={() => { onNavigate(); void navigate({ to: "/t/$tenantId/settings", params: { tenantId: tenant.id } }); }}><Settings className="size-4" aria-hidden /> Settings</DropdownMenuItem>
          ) : null}
          {river.data?.owner ? <DropdownMenuItem onSelect={() => { onNavigate(); void navigate({ to: "/t/$tenantId/control-centre", params: { tenantId: tenant.id } }); }}><ShieldCheck className="size-4" aria-hidden /> Control Centre</DropdownMenuItem> : null}
          {ctx.access && can(ctx.access, "time.own") ? (
            <DropdownMenuItem onSelect={() => { onNavigate(); void navigate({ to: "/t/$tenantId/time", params: { tenantId: tenant.id } }); }}><Clock className="size-4" aria-hidden /> My Timesheet</DropdownMenuItem>
          ) : null}
          {ctx.access && ctx.access.status === "active" && ctx.access.tenantActive && !can(ctx.access, "employees.view_all") ? (
            <DropdownMenuItem onSelect={() => { onNavigate(); void navigate({ to: "/t/$tenantId/people", params: { tenantId: tenant.id } }); }}><UserRound className="size-4" aria-hidden /> My Record And Hours</DropdownMenuItem>
          ) : null}
          <DropdownMenuItem onSelect={() => signOut(queryClient, navigate)}>
            <LogOut className="size-4" aria-hidden /> Sign Out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <p className="mt-1 px-2 font-mono text-[10px] uppercase tracking-[0.14em] text-sidebar-foreground/60">{APP_NAME}</p>
    </div>
  );
}
