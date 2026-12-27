import type { MembershipContext } from "./permissions";

/**
 * Our Space: company updates, events, recognition and Knowledge Forums. These rules only mirror the database, which
 * decides every read and write itself (active membership, the recorded owner for the founder's note, managers for news
 * and events, authors for their own words). Everything stored is plain text and is always shown as text.
 */
export const POST_KINDS = ["news", "achievement", "recognition", "project", "community"] as const;
export type FeedKind = (typeof POST_KINDS)[number];
export type PostKind = FeedKind | "founder_note";
export const KIND_LABEL: Record<PostKind, string> = {
  founder_note: "From The Founder", news: "News", achievement: "Achievement", recognition: "Recognition", project: "Project Update", community: "Community",
};

export const FORUM_CATEGORIES = [
  { key: "planning", label: "Planning & Project Controls" },
  { key: "software", label: "Asta & P6" },
  { key: "contracts", label: "NEC & JCT" },
  { key: "lessons", label: "Lessons Learned" },
  { key: "general", label: "General" },
] as const;
export type ForumCategory = (typeof FORUM_CATEGORIES)[number]["key"];
export const isForumCategory = (v: unknown): v is ForumCategory => FORUM_CATEGORIES.some((c) => c.key === v);
export const isFeedKind = (v: unknown): v is FeedKind => (POST_KINDS as readonly unknown[]).includes(v);
export const categoryLabel = (key: string): string => FORUM_CATEGORIES.find((c) => c.key === key)?.label ?? "General";

export const SPACE_LIMITS = { title: 140, body: 4000, topicTitle: 160, forumBody: 6000, timeNote: 60, location: 160, details: 2000 } as const;

export interface SpacePost {
  id: string; kind: PostKind; title: string; body: string; recognisedName: string;
  authorUserId: string; authorName: string; createdAt: string; edited: boolean; version: number;
}
export interface SpaceEvent {
  id: string; title: string; startsOn: string; endsOn: string | null; timeNote: string; location: string; details: string; version: number;
}
export interface ForumTopic {
  id: string; category: ForumCategory; title: string; body: string; authorUserId: string; authorName: string;
  replyCount: number; lastActivityAt: string; createdAt: string; edited: boolean; version: number;
}
export interface ForumReply { id: string; body: string; authorUserId: string; authorName: string; createdAt: string; edited: boolean; version: number }

const str = (v: unknown): string => (typeof v === "string" ? v : "");
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const rows = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((r): r is Record<string, unknown> => !!r && typeof r === "object") : []);
const dateOnly = (v: unknown): string | null => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

/** Only the fields the pages show are kept; anything unexpected from the database is dropped. */
export function parsePosts(data: unknown): SpacePost[] {
  return rows(data).flatMap((r) => {
    const kind = r["kind"];
    if (!str(r["id"]) || !(kind === "founder_note" || isFeedKind(kind))) return [];
    return [{ id: str(r["id"]), kind, title: str(r["title"]), body: str(r["body"]), recognisedName: str(r["recognised_name"]), authorUserId: str(r["author_user_id"]),
      authorName: str(r["author_name"]), createdAt: str(r["created_at"]), edited: !!r["edited_at"], version: num(r["version"]) }];
  });
}
export function parseEvents(data: unknown): SpaceEvent[] {
  return rows(data).flatMap((r) => {
    const startsOn = dateOnly(r["starts_on"]);
    if (!str(r["id"]) || !startsOn) return [];
    return [{ id: str(r["id"]), title: str(r["title"]), startsOn, endsOn: dateOnly(r["ends_on"]), timeNote: str(r["time_note"]), location: str(r["location"]), details: str(r["details"]), version: num(r["version"]) }];
  });
}
export function parseTopics(data: unknown): ForumTopic[] {
  return rows(data).flatMap((r) => {
    if (!str(r["id"]) || !isForumCategory(r["category"])) return [];
    return [{ id: str(r["id"]), category: r["category"], title: str(r["title"]), body: str(r["body"]), authorUserId: str(r["author_user_id"]), authorName: str(r["author_name"]),
      replyCount: num(r["reply_count"]), lastActivityAt: str(r["last_activity_at"]), createdAt: str(r["created_at"]), edited: !!r["edited_at"], version: num(r["version"]) }];
  });
}
export function parseReplies(data: unknown): ForumReply[] {
  return rows(data).flatMap((r) => (str(r["id"]) ? [{ id: str(r["id"]), body: str(r["body"]), authorUserId: str(r["author_user_id"]), authorName: str(r["author_name"]),
    createdAt: str(r["created_at"]), edited: !!r["edited_at"], version: num(r["version"]) }] : []));
}
export function parseColleagues(data: unknown): { id: string; name: string }[] {
  return rows(data).flatMap((r) => (str(r["id"]) && str(r["full_name"]) ? [{ id: str(r["id"]), name: str(r["full_name"]) }] : []));
}

/** Typed text as it is stored: no control characters, tidy line breaks, no leading or trailing space. */
export function cleanText(value: string, max: number): string {
  // eslint-disable-next-line no-control-regex
  return value.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000B-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, max).trim();
}
export const cleanLine = (value: string, max: number): string => cleanText(value, max).replace(/\s+/g, " ");

/** Who the viewer is, as far as these pages need: the database remains the judge. */
export interface SpaceViewer { userId: string; manager: boolean; founder: boolean }
export function viewerOf(access: MembershipContext | null, userId: string, founder: boolean): SpaceViewer {
  const active = !!access && access.status === "active" && access.tenantActive;
  return { userId, manager: active && (access.role === "owner_admin" || access.role === "resource_manager"), founder: active && founder };
}
/** The kinds this person may publish to the shared feed. Everyone may recognise a colleague. */
export const publishableKinds = (v: SpaceViewer): FeedKind[] => (v.manager ? [...POST_KINDS] : ["recognition"]);
export function canEditPost(v: SpaceViewer, p: Pick<SpacePost, "kind" | "authorUserId">): boolean {
  if (p.kind === "founder_note") return v.founder && p.authorUserId === v.userId;
  if (p.kind === "recognition") return p.authorUserId === v.userId;
  return v.manager;
}
export function canRemovePost(v: SpaceViewer, p: Pick<SpacePost, "kind" | "authorUserId">): boolean {
  if (p.kind === "founder_note") return v.founder;
  return v.manager || (p.kind === "recognition" && p.authorUserId === v.userId);
}
/** Forum words belong to their author; managers may remove, never reword. */
export const canEditOwn = (v: SpaceViewer, authorUserId: string): boolean => authorUserId === v.userId;
export const canRemoveForum = (v: SpaceViewer, authorUserId: string): boolean => v.manager || authorUserId === v.userId;

/** Events still to come (or under way), soonest first. */
export function upcomingEvents(events: readonly SpaceEvent[], today: string): SpaceEvent[] {
  return events.filter((e) => (e.endsOn ?? e.startsOn) >= today).sort((a, b) => a.startsOn.localeCompare(b.startsOn) || a.id.localeCompare(b.id));
}
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const parts = (date: string) => { const [y, m, d] = date.split("-").map(Number) as [number, number, number]; return { y, m, d, wd: new Date(Date.UTC(y, m - 1, d)).getUTCDay() }; };
/** The small calendar block beside an event: "12" over "MAR". */
export function eventBadge(date: string): { day: string; month: string } {
  const p = parts(date);
  return { day: String(p.d), month: MONTHS[p.m - 1]!.toUpperCase() };
}
/** "Fri 12 Mar 2027", or "Fri 12 – Sat 13 Mar 2027" for a longer event. */
export function eventWhen(e: Pick<SpaceEvent, "startsOn" | "endsOn">): string {
  const a = parts(e.startsOn);
  const one = (p: ReturnType<typeof parts>, full: boolean) => `${DAYS[p.wd]} ${p.d}${full ? ` ${MONTHS[p.m - 1]} ${p.y}` : ""}`;
  if (!e.endsOn || e.endsOn === e.startsOn) return one(a, true);
  const b = parts(e.endsOn);
  if (a.y === b.y && a.m === b.m) return `${one(a, false)} – ${one(b, true)}`;
  return `${DAYS[a.wd]} ${a.d} ${MONTHS[a.m - 1]}${a.y === b.y ? "" : ` ${a.y}`} – ${one(b, true)}`;
}
/** A stored moment as a short UK date in the business's time zone: "27 Dec 2026". */
export function shortDate(iso: string, timeZone: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-GB", { timeZone, day: "numeric", month: "short", year: "numeric" }).format(d);
}
export const replyLabel = (n: number): string => (n === 0 ? "No replies yet" : n === 1 ? "1 reply" : `${n} replies`);

/** The database search pattern for typed words, or null when there is too little to search for. Wildcards typed by the person are taken literally. */
export function searchPattern(term: string): string | null {
  const t = cleanLine(term, 80).toLowerCase();
  return t.length < 2 ? null : `%${t.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

export interface PostDraft { kind: PostKind; title: string; body: string; recognisedEmployeeId: string | null }
export function postProblem(d: PostDraft): string | null {
  if (!cleanLine(d.title, SPACE_LIMITS.title)) return "Give it a short title.";
  if (!cleanText(d.body, SPACE_LIMITS.body)) return "Write a few words.";
  if (d.kind === "recognition" && !d.recognisedEmployeeId) return "Choose the colleague you'd like to recognise.";
  return null;
}
export interface EventDraft { title: string; startsOn: string; endsOn: string; timeNote: string; location: string; details: string }
export function eventProblem(d: EventDraft): string | null {
  if (!cleanLine(d.title, SPACE_LIMITS.title)) return "Give the event a name.";
  if (!dateOnly(d.startsOn)) return "Choose the date.";
  if (d.endsOn && (!dateOnly(d.endsOn) || d.endsOn < d.startsOn)) return "The last day can't be before the first.";
  return null;
}
