/**
 * Crib cards: the short, optional guidance behind the lightbulb beside a page heading. Each says how the page is used,
 * the rules that matter and where to go next. Warnings and required instructions stay on the page itself, never here.
 * Links are offered only when the person's own menu and tabs already contain that page, so a card never widens access.
 */
export interface CribLink { label: string; to: string; search?: Record<string, string> }
export interface CribCard { key: string; title: string; how: string[]; rules: string[]; links: CribLink[]; ask?: string }

const T = "/t/$tenantId";
const CARDS: Record<string, Omit<CribCard, "key">> = {
  home: {
    title: "Our Space",
    how: ["Company news, events and forums are here for everyone in the business.", "Open My Day for your own work, hours and anything waiting on you."],
    rules: ["The bell is your Action Centre: approvals waiting on you come first.", "You only ever see your own work and the projects you are assigned to."],
    links: [{ label: "My Day", to: `${T}/day` }, { label: "My Space", to: `${T}/people/me` }, { label: "Time", to: `${T}/time` }],
  },
  day: {
    title: "My Day",
    how: ["Start here each morning: today's plan, open timesheets and outstanding items.", "Follow each item to where it is dealt with."],
    rules: ["Everything shown is your own; nothing here is a team figure."],
    links: [{ label: "Time", to: `${T}/time` }, { label: "My Space", to: `${T}/people/me` }],
  },
  opportunities: {
    title: "Opportunities",
    how: ["Every enquiry gets its reference on receipt and moves through onboarding, proposal and appointment.", "Open an enquiry to prepare its proposal; a confirmed appointment creates the project once."],
    rules: ["One record runs from enquiry to project: never re-enter it elsewhere.", "A proposal needs its official reference and a fee schedule before it can be made final.", "Prospects never count in finance or cash."],
    links: [{ label: "Project Register", to: `${T}/projects` }, { label: "Client Onboarding", to: `${T}/onboarding` }, { label: "Approval & Signing", to: `${T}/signing` }, { label: "Workload Forecast", to: `${T}/opportunities/forecast` }],
  },
  projects: {
    title: "Projects",
    how: ["The register is the one list of enquiries and projects. Filter it, then open a row.", "A project's sections (dashboard, details, team, modules) are tabs on its own page."],
    rules: ["Only Owner/Admins see every project; everyone else sees the projects they are assigned to.", "Being booked on a project does not give access to it: the project team does."],
    links: [{ label: "Opportunities", to: `${T}/opportunities` }, { label: "Clients", to: `${T}/clients` }, { label: "Resources", to: `${T}/planner` }, { label: "Plan", to: `${T}/plan` }],
    ask: "Summarise this project",
  },
  resources: {
    title: "Resources",
    how: ["Book people to projects in hours per day; weeks start on Monday.", "Leave, bank holidays and shutdowns show as blocks. Clashes are kept and flagged, not removed."],
    rules: ["Only the Planner changes bookings; other views are read-only.", "A standard chargeable day is 8 hours, adjusted for each person's working pattern."],
    links: [{ label: "Team Workload", to: `${T}/team` }, { label: "Time", to: `${T}/time` }, { label: "Projects", to: `${T}/projects` }],
  },
  plan: {
    title: "Plan",
    how: ["Create a programme, add activities and drag bars on the timeline. It saves as you work.", "Preview the real PDF, then download it or attach it to a proposal as an appendix."],
    rules: ["A copy already attached to a proposal is a fixed snapshot and never changes.", "The PDF shows exactly the columns and legend you have chosen."],
    links: [{ label: "PlanSure", to: `${T}/integrity` }, { label: "Opportunities", to: `${T}/opportunities` }, { label: "Projects", to: `${T}/projects` }],
    ask: "What can you do with a PlanSure check I choose to share?",
  },
  integrity: {
    title: "PlanSure",
    how: ["Choose a programme file to screen it against the published checks.", "Review the score and findings, then download the report if you need a record."],
    rules: ["The check runs in this tab only: the file and result are not stored.", "A score is a screening aid, not acceptance of a programme."],
    links: [{ label: "Plan", to: `${T}/plan` }, { label: "Projects", to: `${T}/projects` }],
    ask: "What can you do with a PlanSure check I choose to share?",
  },
  time: {
    title: "Time",
    how: ["Record your week in My Week, then submit it for approval.", "Add expenses with their receipts under Expenses."],
    rules: ["Planned, worked, approved, billable, invoiced and paid are separate: approving time does not invoice it.", "You can only book time to projects you are assigned to."],
    links: [{ label: "Expenses", to: `${T}/time`, search: { view: "expenses" } }, { label: "My Space", to: `${T}/people/me` }, { label: "Planner", to: `${T}/planner` }],
  },
  business: {
    title: "Finance And Business",
    how: ["Overview shows the business position; Finance holds fees, billing, invoices and cash.", "Work left to right: approved time, billing, invoice preparation, then cash."],
    rules: ["Finance is for Owner/Admins with Commercial switched on.", "Incomplete totals are withheld rather than shown as zero.", "Nothing is sent to a client or to Xero from here without your explicit step."],
    links: [{ label: "Overview", to: `${T}/overview` }, { label: "Finance", to: `${T}/finance` }, { label: "Exports", to: `${T}/exports` }, { label: "Time", to: `${T}/time` }],
  },
  people: {
    title: "People",
    how: ["Open a person from the directory for their record, hours and development.", "Leave & Absence shows the company calendar and lets managers record absence for their reports."],
    rules: ["HR records are visible only to the person and authorised HR.", "A line manager approves for their own reports only; it gives no other access.", "Sickness is reported to the line manager, who records it privately."],
    links: [{ label: "Leave & Absence", to: `${T}/people/absence` }, { label: "Training", to: `${T}/people/training` }, { label: "Performance", to: `${T}/people/performance` }],
  },
  library: {
    title: "Library",
    how: ["Browse shows the current approved documents you may read. Open one to read it or download it as Word or PDF.", "To change a document, start a new revision: draft, review, approve, then publish."],
    rules: ["Only the current revision is for use; earlier ones are kept for the record and cannot be changed.", "A draft is seen only by the people assigned to it and Owner/Admins.", "Completed HR and project records stay in their own modules, not here."],
    links: [{ label: "Leave & Absence", to: `${T}/people/absence` }, { label: "My Space", to: `${T}/people/me` }, { label: "Projects", to: `${T}/projects` }],
  },
  space: {
    title: "My Space",
    how: ["Your diary, leave, development and records, grouped Day To Day, Development and Records.", "Request leave by choosing dates on the calendar; your line manager decides it."],
    rules: ["Leave is counted in days and half days.", "To report sickness, contact your line manager directly.", "Only you and authorised HR see what is here."],
    links: [{ label: "Time", to: `${T}/time` }, { label: "Leave & Absence", to: `${T}/people/absence` }, { label: "My Day", to: `${T}/day` }],
  },
  notifications: {
    title: "Action Centre",
    how: ["Items waiting for your decision are listed first; open one to act on it at its source.", "An item disappears as soon as the thing behind it is done."],
    rules: ["Nothing here is stored or emailed: every item is worked out from live records.", "You cannot approve your own request."],
    links: [{ label: "Time", to: `${T}/time` }, { label: "My Space", to: `${T}/people/me` }],
  },
  settings: {
    title: "Settings",
    how: ["Each card opens one settings page. You see only the ones you may use.", "My Appearance changes light or dark for you alone."],
    rules: ["Modules are switched on by the platform administrator; the list here is read-only.", "Branding changes the logo and colours, never status colours."],
    links: [{ label: "My Appearance", to: `${T}/settings/appearance` }, { label: "Users", to: `${T}/settings/users` }],
  },
};

/** The card for an area of the app; River's own page explains itself, so it has none. */
export function cribKey(area: string, path: string): string | null {
  if (area === "river") return null;
  if (area === "home") return path.split("/").filter(Boolean)[0] === "day" ? "day" : "home";
  return area in CARDS ? area : null;
}

/** `allowed` holds the addresses already in the person's menu, tabs and tools; any other link is dropped. */
export function cribFor(area: string, path: string, allowed: ReadonlySet<string>): CribCard | null {
  const key = cribKey(area, path);
  const card = key ? CARDS[key] : undefined;
  if (!key || !card) return null;
  const seen = new Set<string>();
  const links = card.links.filter((l) => allowed.has(l.to) && !seen.has(l.to + JSON.stringify(l.search ?? {})) && !!seen.add(l.to + JSON.stringify(l.search ?? {})));
  return { key, ...card, links };
}
export const CRIB_KEYS = Object.keys(CARDS);
