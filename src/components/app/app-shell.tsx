import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { toast } from "sonner";
import { Bell, Briefcase, Calendar, CalendarRange, Check, Clock, Download, Folder, Home, Layers, LogOut, Menu, Monitor, Moon, Search, Settings, Sun, UserRound, Users, UsersRound, ClipboardCheck, type LucideIcon } from "lucide-react";
import markAsset from "@/assets/emerald-rock-mark.png.asset.json";
import { availableExports } from "@/lib/domain/exports";
import { canSeeOpportunities, financeNav, mainNav, settingsNav, timeNav, type NavEntry, type NavKey } from "@/lib/domain/navigation";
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
import { ENVIRONMENT_LABEL, ROLE_LABEL } from "@/lib/labels";
import { forgetOtherTenants, isUsable, myMembershipsQuery, type TenantContext } from "@/lib/session";
import { cn } from "@/lib/utils";

const ICONS: Record<NavKey, LucideIcon> = {
  home: Home, approvals: ClipboardCheck, team: UsersRound, overview: Layers, space: UserRound, diary: Calendar, people: Users, projects: Folder, planner: CalendarRange,
  time: Clock, clients: Briefcase, exports: Download, settings: Settings,
};
/** The first block of the menu: the three "My" pages and what is waiting. Everything else is day-to-day work. */
const PERSONAL: readonly NavKey[] = ["approvals", "team", "overview", "space"];
const SUFFIX: Record<NavKey, string> = {
  home: "", approvals: "/approvals", team: "/team", overview: "/overview", space: "/people/me", diary: "/people/me", people: "/people", projects: "/projects",
  planner: "/planner", time: "/time", clients: "/clients", exports: "/exports", settings: "/settings",
};

const FOCUS = "outline-hidden focus-visible:ring-2 focus-visible:ring-sidebar-ring";
const ITEM = `group relative ml-4 flex min-h-11 items-center gap-3.5 rounded-l-lg py-2 pl-4 pr-4 font-display text-[15px] font-medium text-sidebar-accent-foreground transition-colors hover:bg-sidebar-accent ${FOCUS}`;
const ITEM_ACTIVE = "bg-sidebar-primary text-sidebar-primary-foreground hover:bg-sidebar-primary";
const SUB = `block w-full rounded-md px-3 py-2 text-left text-[13.5px] text-sidebar-foreground/85 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground ${FOCUS}`;
const SUB_ACTIVE = "bg-sidebar-accent font-semibold text-sidebar-accent-foreground";
const BAR_BUTTON = `relative inline-flex size-10 shrink-0 items-center justify-center rounded-full text-sidebar-accent-foreground transition-colors hover:bg-sidebar-accent ${FOCUS}`;

/** Businesses on the standard Emerald Rock colours get the Emerald Rock identity; custom colours keep their own. */
const usesStandardPalette = (accent: string) => accent.toLowerCase() === DEFAULT_BRANDING.accent.toLowerCase();

interface Destination { id: string; label: string; group: string; run: () => void }

function useActiveKey(tenantId: string): { key: NavKey; path: string; search: Record<string, unknown> } {
  const location = useRouterState({ select: (s) => s.location });
  const search = location.search as Record<string, unknown>;
  const base = `/t/${tenantId}`;
  const path = location.pathname.startsWith(base) ? location.pathname.slice(base.length).replace(/\/$/, "") : "";
  const diary = path === "/people/me" && search["section"] === "diary";
  // Finance has no menu item of its own: it is a section of My Business.
  const key = diary ? "diary" : path === "/people/me" ? "space" : path === "" ? "home" : path === "/finance" || path.startsWith("/finance/") || path === "/opportunities" ? "overview"
    : ((Object.keys(SUFFIX) as NavKey[]).find((k) => k !== "home" && k !== "diary" && k !== "space" && (path === SUFFIX[k] || path.startsWith(`${SUFFIX[k]}/`))) ?? "home");
  return { key, path, search };
}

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
  const active = useActiveKey(tenantId);
  // The same read as My Day and the Notifications page, so the number here always matches them. Being a line
  // manager is not a role, so the database says whether this person has anything to approve for.
  const mine = useMyNotifications(ctx, tenantId, user.id);
  const items = mainNav(ctx.access, availableExports(ctx.access).length > 0, mine.summary?.approver ?? false);
  const label = (k: NavKey) => items.find((i) => i.key === k)?.label;
  const section = [active.search["section"], active.search["view"], group?.active].find((x): x is string => typeof x === "string");
  const info = mastheadFor(active.path, section, { approvals: label("approvals"), people: label("people"), planner: label("planner") });
  const date = longDateGB(tenant.timezone);
  const bellLabel = mine.count > 0 ? `Notifications, ${mine.count} waiting` : "Notifications";

  // Everything the person may open, for the search box: the menu, its submenus and the sections of this page.
  const destinations: Destination[] = [
    ...items.map((i): Destination => ({ id: i.key, label: i.label, group: "Go to", run: () => void navigate({ to: i.to, params: { tenantId }, ...(i.section ? { search: { section: i.section } } : {}) }) })),
    ...(ctx.access && can(ctx.access, "hr.own") ? [{ id: "space", label: "My space", group: "People", run: () => void navigate({ to: "/t/$tenantId/people/me", params: { tenantId } }) }] : []),
    ...timeNav(ctx.access).map((t): Destination => ({ id: `time-${t.label}`, label: t.label, group: "Timesheets", run: () => void navigate({ to: "/t/$tenantId/time", params: { tenantId }, search: t.view ? { view: t.view } : {} }) })),
    ...(canSeeOpportunities(ctx.access) ? [{ id: "opportunities", label: "Opportunities", group: "My Business", run: () => void navigate({ to: "/t/$tenantId/opportunities", params: { tenantId } }) }] : []),
    ...financeNav(ctx.access).map((f): Destination => ({ id: `finance-${f.label}`, label: f.label, group: "Finance", run: () => void navigate({ to: "/t/$tenantId/finance", params: { tenantId }, search: f.view ? { view: f.view } : {} }) })),
    ...settingsNav(ctx.access).map((s): Destination => ({ id: s.to, label: s.label, group: "Settings", run: () => void navigate({ to: s.to, params: { tenantId } }) })),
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
    <Rail ctx={ctx} tenant={tenant} user={user} standard={standard} items={items} active={active} group={group} waiting={mine.count} onNavigate={onNavigate} />
  );

  return (
    <SectionNavContext.Provider value={sectionNav}>
      <div className="min-h-screen bg-background lg:pr-[clamp(15rem,18vw,19rem)]">
        {/* Phones and tablets: a slim bar that stays put, with Home and the menu always to hand. */}
        <header className={cn(surface, "sticky top-0 z-40 flex h-14 items-center gap-1 border-b border-sidebar-border px-2 lg:hidden")}>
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
        <main className="min-w-0 px-4 pb-12 pt-6 md:px-9 md:pt-9">{children}</main>

        <aside className={cn(surface, "fixed inset-y-0 right-0 z-30 hidden w-[clamp(15rem,18vw,19rem)] lg:block")}>{rail(() => {})}</aside>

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

/** The one navigation: a fixed rail on wide screens, the same content in a right-hand drawer on small ones. */
function Rail({ ctx, tenant, user, standard, items, active, group, waiting, onNavigate }: {
  ctx: TenantContext; tenant: Tenant; user: { id: string; email: string }; standard: boolean; items: NavEntry[];
  active: { key: NavKey; path: string; search: Record<string, unknown> }; group: SectionGroup | null; waiting: number; onNavigate: () => void;
}) {
  const tenantId = tenant.id;
  const home = items.find((i) => i.key === "home");
  const settings = items.find((i) => i.key === "settings");
  const personal = items.filter((i) => PERSONAL.includes(i.key));
  const work = items.filter((i) => i.key !== "home" && i.key !== "settings" && !PERSONAL.includes(i.key));
  const timeItems = timeNav(ctx.access);
  const view = active.key === "time" ? active.search["view"] : undefined;
  const week = typeof active.search["week"] === "string" ? (active.search["week"] as string) : undefined;
  const activeView = timeItems.some((t) => t.view === view) ? view : undefined;
  const inPeople = active.key === "people" || active.key === "diary" || active.key === "space";
  const financeItems = financeNav(ctx.access);
  const inFinance = active.path === "/finance";
  const showOpportunities = canSeeOpportunities(ctx.access);
  const inOpportunities = active.path === "/opportunities";
  const financeView = inFinance && financeItems.some((f) => f.view === active.search["view"]) ? active.search["view"] : undefined;

  const entry = (item: NavEntry) => {
    const Icon = ICONS[item.key];
    const on = active.key === item.key;
    return (
      <li key={item.key}>
        <Link to={item.to} params={{ tenantId }} {...(item.section ? { search: { section: item.section } } : {})} onClick={onNavigate}
          activeOptions={{ exact: true, includeSearch: true }} activeProps={{}} className={cn(ITEM, on && ITEM_ACTIVE)} aria-current={on ? "page" : undefined}>
          <Icon className="size-6 shrink-0" strokeWidth={1.6} aria-hidden />
          <span className="min-w-0 truncate">{item.label}</span>
          {item.key === "approvals" && waiting > 0 ? (
            <span className="ml-auto shrink-0 rounded-full bg-sidebar-accent-foreground px-1.5 py-0.5 text-[11px] font-bold leading-none tabular-nums text-sidebar" aria-label={`${waiting} waiting`}>{waiting}</span>
          ) : null}
        </Link>
        {item.key === "people" && inPeople && ctx.access && can(ctx.access, "hr.own") ? (
          <SubMenu label="People">
            <li><Link to="/t/$tenantId/people" params={{ tenantId }} activeOptions={{ exact: true, includeSearch: false }} onClick={onNavigate} className={SUB} activeProps={{ className: SUB_ACTIVE, "aria-current": "page" }}>{can(ctx.access, "employees.view_all") ? "Directory" : "My hours"}</Link></li>
            <li><Link to="/t/$tenantId/people/me" params={{ tenantId }} activeOptions={{ includeSearch: false }} onClick={onNavigate} className={SUB} activeProps={{ className: SUB_ACTIVE, "aria-current": "page" }}>My space</Link></li>
          </SubMenu>
        ) : null}
        {item.key === "overview" && on && (financeItems.length || showOpportunities) ? (
          <SubMenu label="My Business">
            <li><Link to="/t/$tenantId/overview" params={{ tenantId }} onClick={onNavigate} aria-current={inFinance || inOpportunities ? undefined : "page"} className={cn(SUB, !inFinance && !inOpportunities && SUB_ACTIVE)}>Overview</Link></li>
            {showOpportunities ? (
              <li><Link to="/t/$tenantId/opportunities" params={{ tenantId }} onClick={onNavigate} aria-current={inOpportunities ? "page" : undefined} className={cn(SUB, inOpportunities && SUB_ACTIVE)}>Opportunities</Link></li>
            ) : null}
            {financeItems.map((f) => {
              const here = inFinance && financeView === f.view;
              return (
                <li key={f.label}>
                  <Link to="/t/$tenantId/finance" params={{ tenantId }} search={f.view ? { view: f.view } : {}} onClick={onNavigate}
                    aria-current={here ? "page" : undefined} className={cn(SUB, here && SUB_ACTIVE)}>Finance: {f.label.toLowerCase()}</Link>
                </li>
              );
            })}
          </SubMenu>
        ) : null}
        {item.key === "settings" && on ? (
          <SubMenu label="Settings sections">
            {settingsNav(ctx.access).map((s) => (
              <li key={s.to}>
                <Link to={s.to} params={{ tenantId }} onClick={onNavigate} className={SUB} activeProps={{ className: SUB_ACTIVE, "aria-current": "page" }}>{s.label}</Link>
              </li>
            ))}
          </SubMenu>
        ) : null}
        {item.key === "time" && on && timeItems.length > 1 ? (
          <SubMenu label="Timesheet sections">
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
  };

  return (
    <div className="flex h-full flex-col">
      <Lockup tenant={tenant} standard={standard} />
      <nav aria-label="Main" className="flex min-h-0 flex-1 flex-col">
        {/* Home never scrolls away. */}
        {home ? <ul className="shrink-0 pb-1">{entry(home)}</ul> : null}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-3">
          {personal.length ? <ul className="flex flex-col gap-1">{personal.map(entry)}</ul> : null}
          {personal.length && work.length ? <div aria-hidden className="my-3 ml-6 border-t border-sidebar-border" /> : null}
          {work.length ? <ul className="flex flex-col gap-1">{work.map(entry)}</ul> : null}
        </div>
        {settings ? <ul className="shrink-0 py-2">{entry(settings)}</ul> : null}
      </nav>
      <div className="ml-6 shrink-0 border-t border-sidebar-border" />
      <UserMenu ctx={ctx} email={user.email} userId={user.id} tenant={tenant} />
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

function SubMenu({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="mb-2 ml-9 mr-3 mt-1 border-l border-sidebar-border pl-2">
      <p className="truncate px-3 pb-1 pt-0.5 font-mono text-[10px] uppercase tracking-[0.16em] text-sidebar-foreground/70">{label}</p>
      <ul aria-label={label} className="flex flex-col gap-0.5">{children}</ul>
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
function UserMenu({ ctx, email, userId, tenant }: { ctx: TenantContext; email: string; userId: string; tenant: Tenant }) {
  const personal = useSyncExternalStore(subscribeAppearance, getPersonalAppearance, () => null);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const role = ctx.membership ? ROLE_LABEL[ctx.membership.role] : "";
  // Only the person's own record, already read for their notifications; the name is never guessed from the login.
  const me = useQuery({ ...myPersonQuery(tenant.id, userId), enabled: !!ctx.access && can(ctx.access, "hr.own") });
  const name = me.data?.full_name?.trim() || email;
  const title = me.data?.job_title?.trim() || role;
  const { data: memberships = [] } = useQuery(myMembershipsQuery(userId));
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
              <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Switch business</DropdownMenuLabel>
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
              <DropdownMenuItem onSelect={() => void navigate({ to: "/select-business", search: { choose: "1" } })}>All businesses</DropdownMenuItem>
            </>
          ) : null}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => void navigate({ to: "/t/$tenantId/people/me", params: { tenantId: tenant.id } })}><UserRound className="size-4" aria-hidden /> My space</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => signOut(queryClient, navigate)}>
            <LogOut className="size-4" aria-hidden /> Sign out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <p className="mt-1 px-2 font-mono text-[10px] uppercase tracking-[0.14em] text-sidebar-foreground/60">Emerald Rock OS · {ENVIRONMENT_LABEL}</p>
    </div>
  );
}
