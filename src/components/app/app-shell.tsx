import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type * as React from "react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { toast } from "sonner";
import { ArrowLeft, CalendarRange, ChartGantt, Check, Clock, FolderKanban, Home, Layers, LibraryBig, LogOut, Menu, Monitor, Moon, PoundSterling, Search, Settings, ShieldCheck, Sun, Target, UserRound, Users, type LucideIcon } from "lucide-react";
import markAsset from "@/assets/emerald-rock-mark.png.asset.json";
import { availableExports } from "@/lib/domain/exports";
import { registerReturn } from "@/lib/register-return";
import { parseReturn, returnSearch } from "@/lib/domain/project-register";
import { activeTab, areaOf, areaTabs, backLink, projectTools, type BackEntry, canSeeApprovals, canSeeFinance, financeNav, mainNav, NAV_GROUPS, timeNav, type Area, type NavEntry, type NavKey, type TabEntry } from "@/lib/domain/navigation";
import { cribFor } from "@/lib/domain/crib-cards";
import { cribCardsQuery } from "@/lib/crib-data";
import { canUseRiver } from "@/lib/domain/river/access";
import { riverPanel } from "@/lib/river-panel";
import { RiverDock } from "@/components/river/river-dock";
import { ActionCentre } from "./action-centre";
import { CribButton } from "./crib-button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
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

const ICONS: Record<NavKey, LucideIcon> = { home: Home, opportunities: Target, projects: FolderKanban, resources: CalendarRange, plan: ChartGantt, integrity: ShieldCheck, time: Clock, business: Layers, people: Users, library: LibraryBig, space: UserRound, settings: Settings };
const AREA_LABEL: Partial<Record<Area, string>> = { opportunities: "Opportunities", projects: "Projects", resources: "Resources", time: "Time", people: "People", business: "Business", settings: "Settings" };
const TAB_AREAS = ["opportunities", "projects", "resources", "time", "people", "business", "settings"] as const;
/** The slim desktop rail: icons only, each named for screen readers and on hover or focus. */
const RAIL_WIDTH = "4.5rem";
const ICON_ITEM = `relative mx-auto flex size-11 items-center justify-center rounded-lg text-sidebar-accent-foreground transition-colors hover:bg-sidebar-accent ${"outline-hidden focus-visible:ring-2 focus-visible:ring-sidebar-ring"}`;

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
  const items = mainNav(ctx.access, approver);
  const riverOn = canUseRiver(ctx.access, river.data);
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
  // The pipeline pages are landing pages of their own area for the people who may open them; a record still leads back.
  const back = area === "opportunities" && here && active.path === here.to.replace("/t/$tenantId", "") ? null : backLink(active.path);
  const section = [active.search["section"], active.search["view"], group?.active].find((x): x is string => typeof x === "string");
  const info = mastheadFor(active.path, section, {
    approvals: canSeeApprovals(ctx.access, approver) ? "Approvals" : "Notifications", people: everyone ? "People" : "My hours",
    planner: ctx.access && can(ctx.access, "allocations.view_all") ? "Planner" : "My work",
  });
  const date = longDateGB(tenant.timezone);

  // Everything the person may open, for the search box: the menu, each area's tabs and the sections of this page.
  const seen = new Set<string>(items.map((i) => i.to));
  const areaDestinations: Destination[] = TAB_AREAS.flatMap((a) =>
    areaTabs(a, ctx.access, flags).filter((t) => !seen.has(t.to) && !!seen.add(t.to)).map((t): Destination => ({ id: t.to, label: t.label, group: AREA_LABEL[a] ?? "Go To", run: () => void navigate({ to: t.to, params: { tenantId } }) })));
  const destinations: Destination[] = [
    ...items.map((i): Destination => ({ id: i.key, label: i.label, group: "Go To", run: () => void navigate({ to: i.to, params: { tenantId } }) })),
    ...(ctx.access && ctx.access.status === "active" && ctx.access.tenantActive ? [{ id: "notifications", label: canSeeApprovals(ctx.access, approver) ? "Notifications And Approvals" : "Notifications", group: "Go To", run: () => void navigate({ to: "/t/$tenantId/approvals", params: { tenantId } }) }] : []),
    ...(riverOn ? [{ id: "river", label: "River", group: "Go To", run: () => void navigate({ to: "/t/$tenantId/river", params: { tenantId } }) }] : []),
    ...areaDestinations,
    ...projectTools(ctx.access).map((t): Destination => ({ id: t.to, label: t.label, group: "Projects", run: () => void navigate({ to: t.to, params: { tenantId } }) })),
    ...timeNav(ctx.access).map((t): Destination => ({ id: `time-${t.label}`, label: t.label, group: "Timesheets", run: () => void navigate({ to: "/t/$tenantId/time", params: { tenantId }, search: t.view ? { view: t.view } : {} }) })),
    ...financeNav(ctx.access).map((f): Destination => ({ id: `finance-${f.label}`, label: f.label, group: "Finance", run: () => void navigate({ to: "/t/$tenantId/finance", params: { tenantId }, search: f.view ? { view: f.view } : {} }) })),
    ...(group ? group.items.map((g): Destination => ({ id: `section-${g.value}`, label: g.label, group: `On this page: ${group.title}`, run: () => group.onSelect(g.value) })) : []),
  ];
  const groups = [...new Set(destinations.map((d) => d.group))];

  // Crib card links are limited to the addresses this person's own menu, tabs and tools already contain.
  const usable = !!ctx.access && ctx.access.status === "active" && ctx.access.tenantActive;
  const allowedTo = new Set<string>([...items.map((i) => i.to), ...TAB_AREAS.flatMap((a) => areaTabs(a, ctx.access, flags).map((t) => t.to)), ...projectTools(ctx.access).map((t) => t.to), ...(usable ? ["/t/$tenantId/day"] : [])]);
  // A business's own wording for its cards, with only the linked Library documents this person may read.
  const cribOwn = useQuery({ ...cribCardsQuery(tenantId), enabled: usable });
  const crib = usable ? cribFor(area, active.path, allowedTo, active.search, cribOwn.data?.cards ?? {}) : null;
  const askRiver = useCallback((prompt: string | undefined) => {
    // The suggested question is only placed in the box, and never over something the person has already typed.
    if (prompt && !riverSession.read(tenantId, user.id).draft.trim()) riverSession.setDraft(tenantId, user.id, prompt);
    riverPanel.open();
  }, [tenantId, user.id]);
  // Ctrl+K (or Cmd+K) opens the search from anywhere.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "k") { e.preventDefault(); setSearchOpen((o) => !o); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const tools = (
    <>
      <button type="button" className={BAR_BUTTON} aria-label="Search" title="Search (Ctrl+K)" aria-keyshortcuts="Control+K Meta+K" onClick={() => setSearchOpen(true)}><Search className="size-[22px]" aria-hidden /></button>
      <ActionCentre tenantId={tenantId} mine={mine} approvals={canSeeApprovals(ctx.access, approver)} buttonClass={BAR_BUTTON} />
    </>
  );
  const rail = (onNavigate: () => void, compact: boolean) => (
    <Rail ctx={ctx} tenant={tenant} user={user} standard={standard} items={items} area={area} onNavigate={onNavigate} compact={compact} />
  );
  const cribNode = crib ? <CribButton key={crib.key} card={crib} tenantId={tenantId} tone="masthead" onAskRiver={riverOn ? askRiver : undefined} canEdit={cribOwn.data?.admin === true} selected={cribOwn.data?.cards[crib.key]?.selected ?? null} /> : null;

  return (
    <SectionNavContext.Provider value={sectionNav}>
      <div className="min-h-screen bg-background lg:pr-(--rail-width) print:pr-0" style={{ "--rail-width": RAIL_WIDTH } as React.CSSProperties}>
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
            {rail(closeMenu, false)}
          </SheetContent>
        </Sheet>

        <Masthead info={info} date={date} tone={standard ? "emerald" : accentIsDark(tenant.accentColour) ? "plain" : "none"} className={standard ? "nav-emerald-rock" : ""} beside={cribNode}
          brand={<Link to="/t/$tenantId" params={{ tenantId }} aria-label={`${tenant.displayName} Home`} className={cn("inline-flex items-center rounded-md", FOCUS)}>{standard ? <Wordmark name={tenant.displayName} /> : <span className="block [&_img]:h-9 lg:[&_img]:h-11"><TenantLogo tenant={tenant} /></span>}</Link>}>
          <div className="absolute right-6 top-5 hidden items-center gap-2 lg:flex">{tools}</div>
          {tenant.isDemo ? <span className="absolute bottom-3 left-4 rounded-full border border-sidebar-border px-2 py-0.5 text-[11px] text-sidebar-foreground md:left-10">Demo business</span> : null}
        </Masthead>
        <LocalTabs ctx={ctx} tenantId={tenantId} area={area} tabs={tabs} here={here} back={back} active={active} group={group} />
        <main className="min-w-0 px-4 pb-12 pt-6 md:px-9 md:pt-9">{children}</main>

        <aside className={cn(surface, "fixed inset-y-0 right-0 z-30 hidden w-(--rail-width) border-l border-sidebar-border lg:block print:hidden")}>{rail(() => {}, true)}</aside>
        {riverOn ? <RiverDock tenantId={tenantId} userId={user.id} businessName={tenant.displayName} path={active.path} area={area} /> : null}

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


/**
 * The one primary menu, in lifecycle order with a divider between groups and Settings at the foot.
 * Wide screens get a slim icon-only rail (each icon named on hover, on focus and for screen readers);
 * small screens get the same list with its labels in a right-hand drawer.
 */
function Rail({ ctx, tenant, user, standard, items, area, onNavigate, compact }: {
  ctx: TenantContext; tenant: Tenant; user: { id: string; email: string }; standard: boolean; items: NavEntry[]; area: Area; onNavigate: () => void; compact: boolean;
}) {
  const tenantId = tenant.id;
  const groups = NAV_GROUPS.map((g) => items.filter((i) => g.includes(i.key))).filter((g) => g.length > 0);
  const settings = items.find((i) => i.key === "settings");
  const finance = canSeeFinance(ctx.access);
  const link = (item: NavEntry) => {
    const Icon = item.key === "business" && finance ? PoundSterling : ICONS[item.key];
    const on = area === item.key;
    const common = { to: item.to, params: { tenantId }, onClick: onNavigate, activeOptions: { exact: true, includeSearch: true }, activeProps: {}, "aria-current": on ? ("page" as const) : undefined };
    if (!compact) return (
      <Link {...common} className={cn(ITEM, on && ITEM_ACTIVE)}>
        <Icon className="size-6 shrink-0" strokeWidth={1.6} aria-hidden />
        <span className="min-w-0 truncate">{item.label}</span>
      </Link>
    );
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <Link {...common} className={cn(ICON_ITEM, on && ITEM_ACTIVE)}>
            <Icon className="size-6 shrink-0" strokeWidth={1.6} aria-hidden />
            <span className="sr-only">{item.label}</span>
          </Link>
        </TooltipTrigger>
        <TooltipContent side="left">{item.label}</TooltipContent>
      </Tooltip>
    );
  };
  return (
    <TooltipProvider delayDuration={150}>
      <div className="flex h-full flex-col">
        {compact ? <HomeMark tenant={tenant} standard={standard} /> : <Lockup tenant={tenant} standard={standard} />}
        <nav aria-label="Main" className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-3">
          {groups.map((g, gi) => (
            <ul key={g[0]?.key ?? gi} className={cn("flex flex-col gap-1", gi > 0 && (compact ? "mx-3 mt-2 border-t border-sidebar-border pt-2" : "ml-6 mt-2 border-t border-sidebar-border pt-2 [&>li]:-ml-6"))}>
              {g.map((item) => <li key={item.key}>{link(item)}</li>)}
            </ul>
          ))}
        </nav>
        <div className={cn("shrink-0 border-t border-sidebar-border", compact ? "mx-3" : "ml-6")} />
        {settings ? <nav aria-label="Settings" className="shrink-0 pt-2">{link(settings)}</nav> : null}
        <UserMenu ctx={ctx} email={user.email} userId={user.id} tenant={tenant} onNavigate={onNavigate} compact={compact} />
      </div>
    </TooltipProvider>
  );
}

/** The mountain mark on its own, cropped from artwork with wide transparent margins. */
function Mark({ className }: { className?: string }) {
  return (
    <span className={cn("relative block aspect-[851/583] overflow-hidden", className)}>
      <img src={markAsset.url} alt="" width={1600} height={1600} className="absolute left-[-43.6%] top-[-89.4%] w-[188%] max-w-none" />
    </span>
  );
}

/** Top of the slim rail: the standalone mark (or the business's initials on custom colours), which opens Home. */
function HomeMark({ tenant, standard }: { tenant: Tenant; standard: boolean }) {
  const label = `${tenant.displayName} Home`;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Link to="/t/$tenantId" params={{ tenantId: tenant.id }} aria-label={label} className={cn("mx-auto mb-3 mt-4 flex size-12 shrink-0 items-center justify-center rounded-lg hover:bg-sidebar-accent", FOCUS)}>
          {standard ? <Mark className="w-10" /> : <span aria-hidden className="font-display text-sm font-bold text-sidebar-accent-foreground">{initials(tenant.displayName)}</span>}
        </Link>
      </TooltipTrigger>
      <TooltipContent side="left">Home</TooltipContent>
    </Tooltip>
  );
}

/** The full logo for the masthead: mark and name side by side, once on the page. */
function Wordmark({ name }: { name: string }) {
  const [first, ...rest] = name.trim().split(/\s+/);
  const two = rest.length > 1 ? [`${first} ${rest[0]}`, rest.slice(1).join(" ")] : [name.trim(), ""];
  return (
    <span className="flex items-center gap-3">
      <Mark className="w-10 shrink-0 lg:w-14" />
      <span className="block text-left">
        <span className="block font-display text-[13px] font-medium uppercase leading-tight tracking-[0.24em] text-sidebar-accent-foreground lg:text-[15px]">{two[0]}</span>
        {two[1] ? <span className="mt-0.5 block font-display text-[9px] font-medium uppercase tracking-[0.42em] text-sidebar-ring lg:text-[10px]">{two[1]}</span> : null}
      </span>
    </span>
  );
}

/** The centred mark and name in the phone drawer: the Emerald Rock lockup on the standard colours, the business's own logo otherwise. */
function Lockup({ tenant, standard }: { tenant: Tenant; standard: boolean }) {
  if (!standard) return <div className="flex shrink-0 flex-col items-center px-6 pb-6 pt-8 text-center"><TenantLogo tenant={tenant} /></div>;
  const [first, ...rest] = tenant.displayName.trim().split(/\s+/);
  const two = rest.length > 1 ? [`${first} ${rest[0]}`, rest.slice(1).join(" ")] : [tenant.displayName.trim(), ""];
  return (
    <div className="flex shrink-0 flex-col items-center px-4 pb-7 pt-7 text-center">
      <Mark className="w-[5.75rem]" />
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
function UserMenu({ ctx, email, userId, tenant, onNavigate, compact }: { ctx: TenantContext; email: string; userId: string; tenant: Tenant; onNavigate: () => void; compact: boolean }) {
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
    <div className={cn("shrink-0 pb-3 pt-2", compact ? "px-0" : "px-4 pt-3")}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          {compact ? (
            <button type="button" aria-label={`Account menu for ${email}`} title={name} className={cn("mx-auto grid size-11 place-items-center rounded-full border-2 border-sidebar-accent-foreground font-display text-sm font-semibold text-sidebar-accent-foreground transition-colors hover:bg-sidebar-accent", FOCUS)}>
              <span aria-hidden>{initials(name)}</span>
            </button>
          ) : (
          <button type="button" aria-label={`Account menu for ${email}`} className={cn("grid w-full grid-cols-[auto_minmax(0,1fr)] items-center gap-3.5 rounded-lg p-2 text-left transition-colors hover:bg-sidebar-accent", FOCUS)}>
            <span aria-hidden className="grid size-12 place-items-center rounded-full border-2 border-sidebar-accent-foreground font-display text-base font-semibold text-sidebar-accent-foreground">{initials(name)}</span>
            <span className="min-w-0">
              <span className="block truncate font-display text-[15px] font-semibold text-sidebar-accent-foreground">{name}</span>
              <span className="block truncate text-[13px] text-sidebar-foreground/75">{title}</span>
            </span>
          </button>
          )}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" side={compact ? "left" : "top"} className="w-64">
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
      {compact ? null : <p className="mt-1 px-2 font-mono text-[10px] uppercase tracking-[0.14em] text-sidebar-foreground/60">{APP_NAME}</p>}
    </div>
  );
}
