/**
 * Crib cards: the short, optional guidance behind the lightbulb beside a page heading. Each says how the page is used,
 * the rules that matter and where to go next. Warnings and required instructions stay on the page itself, never here.
 * Links are offered only when the person's own menu and tabs already contain that page, so a card never widens access.
 */
export interface CribLink { label: string; to: string; search?: Record<string, string> }
/** A Library document linked from a card: always the current issued revision, and only when the database says this person may read it. */
export interface CribDoc { id: string; reference: string; title: string; revNo: number }
export interface CribCard { key: string; title: string; how: string[]; rules: string[]; links: CribLink[]; ask?: string; documents: CribDoc[]; edited: boolean; version: number }
/** A business's own wording for one card, as the database returned it for this person. */
export interface CribOverride { key: string; title: string; how: string[]; rules: string[]; documents: CribDoc[]; selected: string[] | null; version: number }
export const CRIB_LIMITS = { title: 80, lines: 8, line: 300, documents: 6 } as const;

const T = "/t/$tenantId";
const CARDS: Record<string, Pick<CribCard, "title" | "how" | "rules" | "links" | "ask">> = {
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
    how: ["Book people to projects in hours per day; weeks start on Monday.", "Leave, bank holidays and shutdowns show as blocks. Clashes are kept and flagged, not removed.", "Team Workload takes available hours from each person's working pattern, less closure days, approved leave and recorded sickness."],
    rules: ["Only the Planner changes bookings; other views are read-only.", "A standard chargeable day is 8 hours, adjusted for each person's working pattern.", "Free hours are added up day by day and are never offset by over-booking."],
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
    how: ["Record your week in My Week, then submit it for approval.", "Planned hours come from the resource plan; change them to what you actually worked.", "Add expenses with their receipts under Expenses."],
    rules: ["Planned, worked, approved, billable, invoiced and paid are separate: approving time does not invoice it.", "Only approved time reaches the client worklog.", "You can only book time to projects you are assigned to."],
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
  leave: {
    title: "Leave And Absence",
    how: ["The calendar shows who is away, bank holidays and shutdowns; choose dates on it to request leave.", "Line managers decide requests for their own reports and record sickness privately."],
    rules: ["Leave is counted in working days and half days.", "The released leave policy on this page is the single authoritative copy.", "Colleagues see only that someone is away, never why."],
    links: [{ label: "My Space", to: `${T}/people/me` }, { label: "Resources", to: `${T}/planner` }, { label: "Library", to: `${T}/library` }],
  },
  performance: {
    title: "Performance And Development",
    how: ["Each meeting follows its agenda; write your reflection before, and agree the plan together.", "Goals and training sit with the person's development plan."],
    rules: ["Sharing is fixed when a meeting is created: the person and their named line manager only.", "There are no ratings."],
    links: [{ label: "Training", to: `${T}/people/training` }, { label: "My Space", to: `${T}/people/me` }],
  },
  onboarding: {
    title: "Onboarding And Probation",
    how: ["Each new starter has a checklist with an owner for every task.", "Reviews fall in weeks 4, 8 and 12; record each one when it happens."],
    rules: ["Only an Owner/Admin records a probation outcome.", "An outcome never changes anyone's access by itself."],
    links: [{ label: "People", to: `${T}/people` }, { label: "Training", to: `${T}/people/training` }],
  },
  recruitment: {
    title: "Recruitment",
    how: ["Add a vacancy, then record each real application against it.", "Move a candidate through Applied, Shortlisted, Interview, Offer and Accepted; give a reason for Unsuccessful or Withdrawn.",
      "Once an offer is accepted, Hand Over To Onboarding adds the person and starts their plan."],
    rules: ["Only Owner/Admins can see vacancies, candidates, notes and CVs.", "The handover happens once and carries only name, role and email; no sign-in or invitation is created.",
      "Notes, feedback and the CV stay in recruitment.", "A retention review date is a prompt; nothing is deleted automatically."],
    links: [{ label: "Onboarding", to: `${T}/people/onboarding` }, { label: "People", to: `${T}/people` }],
  },
  client_onboarding: {
    title: "Client Onboarding",
    how: ["Create the client's personal link and send it to them yourself, then review what comes back before approving.", "Approval clears the client for an appointment."],
    rules: ["Nothing reaches clients, contacts or opportunities until you approve it.", "Verified client details change only through a reviewed proposal.", "Commercial terms stay separate from the client profile."],
    links: [{ label: "Opportunities", to: `${T}/opportunities` }, { label: "Clients", to: `${T}/clients` }, { label: "Approval & Signing", to: `${T}/signing` }],
  },
  proposals: {
    title: "Proposals",
    how: ["Build the fee schedule, check the preview, then make the proposal final.", "A final proposal is a fixed revision; a change means a new revision."],
    rules: ["An official reference and a fee schedule are needed before a proposal can be made final.", "Proposals are valid for 14 days.", "Nothing is sent to the client from here."],
    links: [{ label: "Opportunities", to: `${T}/opportunities` }, { label: "Approval & Signing", to: `${T}/signing` }, { label: "Plan", to: `${T}/plan` }],
  },
  expenses: {
    title: "Expenses",
    how: ["Add each expense with its receipt, then submit it for approval.", "Approved expenses can be included on an invoice draft by finance."],
    rules: ["A receipt is needed before an expense can be approved.", "Mileage on new work is 55p a mile.", "An approved receipt cannot be replaced."],
    links: [{ label: "Timesheets", to: `${T}/time` }, { label: "My Space", to: `${T}/people/me` }],
  },
  pnl: {
    title: "Profit & Loss (Xero)",
    how: ["Choose a month, the financial year to date or your own dates, then Refresh From Xero.", "Start with Xero's net profit, then the movements, then open a line to see the evidence.", "River's Reading is worked out on the page by fixed rules; no AI model sees these figures."],
    rules: ["Verified owner only. Figures are Xero's, read on request and never stored.", "Missing figures are shown as missing, never as nought, and no tax is estimated.", "Nothing from OS payroll, rates, timesheets, WIP, expenses or invoices is added to Xero's profit.", "ERC's financial year ends 31 January."],
    links: [{ label: "Finance", to: `${T}/finance` }, { label: "Overview", to: `${T}/overview` }],
  },
  finance: {
    title: "Finance",
    how: ["Work left to right: approved time, billing, invoice drafts, then cash.", "A draft is reviewed before it is exported for Xero by hand."],
    rules: ["Finance is for Owner/Admins with Commercial switched on.", "Incomplete totals are withheld rather than shown as zero.", "Created is not issued, and issued is not paid."],
    links: [{ label: "Overview", to: `${T}/overview` }, { label: "Exports", to: `${T}/exports` }, { label: "Time", to: `${T}/time` }],
  },
  library: {
    title: "Library",
    how: ["Browse shows the current approved documents you may read. Open one to read it or download it as Word or PDF.", "To change a document, start a new revision: draft, review, approve, then publish."],
    rules: ["Only the current revision is for use; earlier ones are kept for the record and cannot be changed.", "A draft is seen only by the people assigned to it and Owner/Admins.", "Completed HR and project records stay in their own modules, not here."],
    links: [{ label: "Leave & Absence", to: `${T}/people/absence` }, { label: "My Space", to: `${T}/people/me` }, { label: "Projects", to: `${T}/projects` }],
  },
  space: {
    title: "My Space",
    how: ["Your diary, leave, development and records, grouped Day To Day, Development and Records.", "Request leave by choosing dates on the calendar; your line manager decides it.", "To Do List is your own private list; link a task to a project you can open."],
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

/** The card for a page. Some pages inside an area have their own card; River's own page explains itself, so it has none. */
export function cribKey(area: string, path: string, search: Record<string, unknown> = {}): string | null {
  if (area === "river") return null;
  const parts = path.split("/").filter(Boolean);
  if (area === "home") return parts[0] === "day" ? "day" : "home";
  if (parts[0] === "people" && parts[1] === "absence") return "leave";
  if (parts[0] === "people" && parts[1] === "performance") return "performance";
  if (parts[0] === "people" && parts[1] === "onboarding") return "onboarding";
  if (parts[0] === "people" && parts[1] === "recruitment") return "recruitment";
  if (parts[0] === "onboarding") return "client_onboarding";
  if (parts[0] === "opportunities" && parts[2] === "proposal") return "proposals";
  if (parts[0] === "finance") return search["view"] === "pnl" ? "pnl" : "finance";
  if (area === "time" && search["view"] === "expenses") return "expenses";
  return area in CARDS ? area : null;
}

const lines = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!x.trim()).map((x) => x.trim().slice(0, CRIB_LIMITS.line)).slice(0, CRIB_LIMITS.lines) : []);
/** Reads what the database returned. Anything malformed is dropped, so a bad row can only fall back to the standard card. */
export function parseCribOverrides(raw: unknown): { admin: boolean; cards: Record<string, CribOverride> } {
  const o = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const cards: Record<string, CribOverride> = {};
  for (const x of Array.isArray(o["cards"]) ? o["cards"] : []) {
    if (!x || typeof x !== "object") continue;
    const r = x as Record<string, unknown>;
    const key = typeof r["key"] === "string" ? r["key"] : "", title = typeof r["title"] === "string" ? r["title"].trim().slice(0, CRIB_LIMITS.title) : "";
    const how = lines(r["how"]);
    if (!(key in CARDS) || !title || !how.length) continue;
    const documents = (Array.isArray(r["documents"]) ? r["documents"] : []).flatMap((d): CribDoc[] => {
      const v = d && typeof d === "object" ? (d as Record<string, unknown>) : {};
      return typeof v["id"] === "string" && typeof v["reference"] === "string" && typeof v["title"] === "string" && typeof v["rev_no"] === "number" ? [{ id: v["id"], reference: v["reference"], title: v["title"], revNo: v["rev_no"] }] : [];
    }).slice(0, CRIB_LIMITS.documents);
    cards[key] = { key, title, how, rules: lines(r["rules"]), documents, selected: Array.isArray(r["selected"]) ? r["selected"].filter((s): s is string => typeof s === "string") : null, version: typeof r["version"] === "number" ? r["version"] : 0 };
  }
  return { admin: o["admin"] === true, cards };
}

/** What an Owner/Admin typed, one line per item. Returns the content to save, or what is wrong with it. */
export function cribDraft(title: string, how: string, rules: string, documents: readonly string[]): { ok: true; content: { title: string; how: string[]; rules: string[]; documents: string[] } } | { ok: false; problem: string } {
  const split = (t: string) => t.split("\n").map((x) => x.trim()).filter(Boolean);
  const h = split(how), r = split(rules), t = title.trim();
  if (t.length < 2 || t.length > CRIB_LIMITS.title) return { ok: false, problem: `Give the card a title of 2 to ${CRIB_LIMITS.title} characters.` };
  if (!h.length) return { ok: false, problem: "Add at least one How To line." };
  if (h.length > CRIB_LIMITS.lines || r.length > CRIB_LIMITS.lines) return { ok: false, problem: `Keep How To and Rules to ${CRIB_LIMITS.lines} lines each.` };
  if ([...h, ...r].some((x) => x.length > CRIB_LIMITS.line)) return { ok: false, problem: `Keep each line to ${CRIB_LIMITS.line} characters.` };
  if (documents.length > CRIB_LIMITS.documents) return { ok: false, problem: `Link at most ${CRIB_LIMITS.documents} Library documents.` };
  return { ok: true, content: { title: t, how: h, rules: r, documents: [...new Set(documents)] } };
}

/**
 * `allowed` holds the addresses already in the person's menu, tabs and tools; any other link is dropped. A business's own
 * wording replaces the title, lines and documents only: page links and the River question always come from the standard card.
 */
export function cribFor(area: string, path: string, allowed: ReadonlySet<string>, search: Record<string, unknown> = {}, overrides: Record<string, CribOverride> = {}): CribCard | null {
  const key = cribKey(area, path, search);
  const card = key ? CARDS[key] : undefined;
  if (!key || !card) return null;
  const seen = new Set<string>();
  const links = card.links.filter((l) => allowed.has(l.to) && !seen.has(l.to + JSON.stringify(l.search ?? {})) && !!seen.add(l.to + JSON.stringify(l.search ?? {})));
  const own = overrides[key];
  return own ? { key, ...card, title: own.title, how: own.how, rules: own.rules, links, documents: own.documents, edited: true, version: own.version }
    : { key, ...card, links, documents: [], edited: false, version: 0 };
}
/** The standard wording for a card, for Reset and as the editor's starting point. */
export const cribStandard = (key: string) => { const c = CARDS[key]; return c ? { title: c.title, how: c.how, rules: c.rules } : null; };
export const CRIB_KEYS = Object.keys(CARDS);
