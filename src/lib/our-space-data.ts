import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { notSwitchedOn } from "@/lib/career-data";
import { StaleRecordError } from "@/lib/db-errors";
import {
  cleanLine, cleanText, parseColleagues, parseEvents, parsePosts, parseReplies, parseTopics, searchPattern, SPACE_LIMITS,
  type EventDraft, type FeedKind, type ForumCategory, type ForumReply, type ForumTopic, type PostDraft, type SpaceEvent, type SpacePost,
} from "@/lib/domain/our-space";

/**
 * Our Space reads and saves. The database decides everything (active staff of the business only; the recorded owner for
 * the founder's note; managers for news and events; authors for their own words) and records the author itself.
 * `available` is false while the database has no place for these yet, so Home keeps working.
 */
interface Problem { code?: string; message: string }
interface Reply { data: unknown; error: Problem | null }
/* The generated database types do not know these tables until the database update is applied. */
interface Loose { from(table: string): any; rpc(fn: string, args: Record<string, unknown>): PromiseLike<Reply> } // eslint-disable-line @typescript-eslint/no-explicit-any
const db = supabase as unknown as Loose;

export class SpaceUnavailable extends Error { constructor() { super("Our Space isn't switched on yet. Nothing was saved."); } }
const fail = (e: Problem): never => { throw notSwitchedOn(e) ? new SpaceUnavailable() : Object.assign(new Error(e.message), { code: e.code }); };
const ok = (r: Reply): unknown => (r.error ? fail(r.error) : r.data);
const changed = (r: Reply) => { const d = ok(r); if (!Array.isArray(d) || !d.length) throw new StaleRecordError(); };

const POST = "id, kind, title, body, recognised_name, author_user_id, author_name, created_at, edited_at, version";
const EVENT = "id, title, starts_on, ends_on, time_note, location, details, version";
const TOPIC = "id, category, title, body, author_user_id, author_name, reply_count, last_activity_at, created_at, edited_at, version";
const REPLY = "id, body, author_user_id, author_name, created_at, edited_at, version";
export const spaceKey = (tenantId: string, ...rest: unknown[]) => ["tenant", tenantId, "our-space", ...rest] as const;
/** `today` is a date made by the app (YYYY-MM-DD), never typed text. */
const stillToCome = (today: string) => `starts_on.gte.${today},ends_on.gte.${today}`;

export interface SpaceHome { available: boolean; founder: boolean; note: SpacePost | null; feed: SpacePost[]; events: SpaceEvent[]; topics: ForumTopic[] }
export const spaceHomeQuery = (tenantId: string, today: string) => queryOptions({
  queryKey: spaceKey(tenantId, "home", today),
  queryFn: async (): Promise<SpaceHome> => {
    const replies: Reply[] = await Promise.all([
      db.from("space_posts").select(POST).eq("tenant_id", tenantId).eq("kind", "founder_note").order("created_at", { ascending: false }).order("id").limit(1),
      db.from("space_posts").select(POST).eq("tenant_id", tenantId).neq("kind", "founder_note").order("created_at", { ascending: false }).order("id").limit(4),
      db.from("space_events").select(EVENT).eq("tenant_id", tenantId).or(stillToCome(today)).order("starts_on").order("id").limit(3),
      db.from("forum_topics").select(TOPIC).eq("tenant_id", tenantId).order("last_activity_at", { ascending: false }).order("id").limit(3),
      db.rpc("space_founder", { _tenant: tenantId }),
    ]);
    if (replies.some((r) => notSwitchedOn(r.error))) return { available: false, founder: false, note: null, feed: [], events: [], topics: [] };
    const [note, feed, events, topics, founder] = replies.map(ok);
    return { available: true, founder: founder === true, note: parsePosts(note)[0] ?? null, feed: parsePosts(feed), events: parseEvents(events), topics: parseTopics(topics) };
  },
  retry: false,
});

export interface Paged<T> { available: boolean; founder: boolean; items: T[]; more: boolean }
const paged = async <T,>(list: PromiseLike<Reply>, tenantId: string, parse: (d: unknown) => T[], limit: number): Promise<Paged<T>> => {
  const [rows, founder]: Reply[] = await Promise.all([list, db.rpc("space_founder", { _tenant: tenantId })]);
  if (notSwitchedOn(rows!.error) || notSwitchedOn(founder!.error)) return { available: false, founder: false, items: [], more: false };
  const items = parse(ok(rows!));
  return { available: true, founder: ok(founder!) === true, items: items.slice(0, limit), more: items.length > limit };
};

/** Company updates, newest first; one more than `limit` is asked for so the page knows whether to offer more. */
export const spacePostsQuery = (tenantId: string, kind: FeedKind | null, limit: number) => queryOptions({
  queryKey: spaceKey(tenantId, "posts", kind ?? "all", limit),
  queryFn: () => {
    let q = db.from("space_posts").select(POST).eq("tenant_id", tenantId);
    q = kind ? q.eq("kind", kind) : q.neq("kind", "founder_note");   // the founder's note has its own place on Home
    return paged(q.order("created_at", { ascending: false }).order("id").limit(limit + 1), tenantId, parsePosts, limit);
  },
  retry: false, placeholderData: (prev: Paged<SpacePost> | undefined) => prev,
});

export const spaceEventsQuery = (tenantId: string, today: string, past: boolean, limit: number) => queryOptions({
  queryKey: spaceKey(tenantId, "events", today, past ? "past" : "upcoming", limit),
  queryFn: () => {
    const base = db.from("space_events").select(EVENT).eq("tenant_id", tenantId);
    const q = past ? base.lt("starts_on", today).or(`ends_on.is.null,ends_on.lt.${today}`).order("starts_on", { ascending: false }) : base.or(stillToCome(today)).order("starts_on");
    return paged(q.order("id").limit(limit + 1), tenantId, parseEvents, limit);
  },
  retry: false, placeholderData: (prev: Paged<SpaceEvent> | undefined) => prev,
});

/** Discussions by latest activity. Search and the category filter run in the database. */
export const forumTopicsQuery = (tenantId: string, category: ForumCategory | null, search: string, limit: number) => queryOptions({
  queryKey: spaceKey(tenantId, "topics", category ?? "all", search, limit),
  queryFn: () => {
    let q = db.from("forum_topics").select(TOPIC).eq("tenant_id", tenantId);
    if (category) q = q.eq("category", category);
    const pattern = searchPattern(search);
    if (pattern) q = q.like("search_text", pattern);
    return paged(q.order("last_activity_at", { ascending: false }).order("id").limit(limit + 1), tenantId, parseTopics, limit);
  },
  retry: false, placeholderData: (prev: Paged<ForumTopic> | undefined) => prev,
});

export interface ForumThread { available: boolean; topic: ForumTopic | null; replies: ForumReply[]; more: boolean }
const REPLY_PAGE = 200;
export const forumThreadQuery = (tenantId: string, topicId: string) => queryOptions({
  queryKey: spaceKey(tenantId, "topic", topicId),
  queryFn: async (): Promise<ForumThread> => {
    // An address that is not a record id names no discussion; the database is never asked.
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(topicId)) return { available: true, topic: null, replies: [], more: false };
    const topic: Reply = await db.from("forum_topics").select(TOPIC).eq("tenant_id", tenantId).eq("id", topicId).maybeSingle();
    if (notSwitchedOn(topic.error)) return { available: false, topic: null, replies: [], more: false };
    const found = parseTopics(ok(topic) ? [ok(topic)] : [])[0] ?? null;
    if (!found) return { available: true, topic: null, replies: [], more: false };
    // Oldest first, a page at a time, continuing from the last row actually received.
    const replies: ForumReply[] = [];
    for (let from = 0; from < 5000; ) {
      const page = parseReplies(ok(await db.from("forum_replies").select(REPLY).eq("tenant_id", tenantId).eq("topic_id", topicId).order("created_at").order("id").range(from, from + REPLY_PAGE - 1)));
      replies.push(...page); from += page.length;
      if (page.length < REPLY_PAGE) break;
    }
    return { available: true, topic: found, replies, more: false };
  },
  retry: false,
});

export const colleaguesQuery = (tenantId: string) => queryOptions({
  queryKey: spaceKey(tenantId, "colleagues"),
  queryFn: async () => parseColleagues(ok(await db.rpc("space_colleagues", { _tenant: tenantId }))),
  retry: false, staleTime: 5 * 60_000,
});

type Existing = { id: string; version: number } | null;
/** The author is recorded by the database from the signed-in person; the id sent here is only what the row rule compares. */
export async function savePost(tenantId: string, userId: string, d: PostDraft, existing: Existing): Promise<void> {
  const words = { title: cleanLine(d.title, SPACE_LIMITS.title), body: cleanText(d.body, SPACE_LIMITS.body) };
  if (existing) changed(await db.from("space_posts").update(words).eq("tenant_id", tenantId).eq("id", existing.id).eq("version", existing.version).select("id"));
  else ok(await db.from("space_posts").insert({ ...words, tenant_id: tenantId, kind: d.kind, author_user_id: userId, recognised_employee_id: d.kind === "recognition" ? d.recognisedEmployeeId : null }).select("id"));
}
export async function saveEvent(tenantId: string, userId: string, d: EventDraft, existing: Existing): Promise<void> {
  const row = { title: cleanLine(d.title, SPACE_LIMITS.title), starts_on: d.startsOn, ends_on: d.endsOn && d.endsOn !== d.startsOn ? d.endsOn : null,
    time_note: cleanLine(d.timeNote, SPACE_LIMITS.timeNote), location: cleanLine(d.location, SPACE_LIMITS.location), details: cleanText(d.details, SPACE_LIMITS.details) };
  if (existing) changed(await db.from("space_events").update(row).eq("tenant_id", tenantId).eq("id", existing.id).eq("version", existing.version).select("id"));
  else ok(await db.from("space_events").insert({ ...row, tenant_id: tenantId, author_user_id: userId }).select("id"));
}
export async function saveTopic(tenantId: string, userId: string, d: { category: ForumCategory; title: string; body: string }, existing: Existing): Promise<string> {
  const row = { category: d.category, title: cleanLine(d.title, SPACE_LIMITS.topicTitle), body: cleanText(d.body, SPACE_LIMITS.forumBody) };
  if (existing) { changed(await db.from("forum_topics").update(row).eq("tenant_id", tenantId).eq("id", existing.id).eq("version", existing.version).select("id")); return existing.id; }
  const made = ok(await db.from("forum_topics").insert({ ...row, tenant_id: tenantId, author_user_id: userId }).select("id"));
  const id = Array.isArray(made) ? (made[0] as { id?: unknown } | undefined)?.id : null;
  if (typeof id !== "string") throw new Error("The discussion wasn't saved. Please try again.");
  return id;
}
export async function saveReply(tenantId: string, userId: string, topicId: string, body: string, existing: Existing): Promise<void> {
  const row = { body: cleanText(body, SPACE_LIMITS.forumBody) };
  if (existing) changed(await db.from("forum_replies").update(row).eq("tenant_id", tenantId).eq("id", existing.id).eq("version", existing.version).select("id"));
  else ok(await db.from("forum_replies").insert({ ...row, tenant_id: tenantId, topic_id: topicId, author_user_id: userId }).select("id"));
}
export type SpaceTable = "space_posts" | "space_events" | "forum_topics" | "forum_replies";
/** Removal is refused by the database unless the person may remove it; an empty answer means nothing was removed. */
export async function removeSpaceRow(tenantId: string, table: SpaceTable, id: string): Promise<void> {
  const d = ok(await db.from(table).delete().eq("tenant_id", tenantId).eq("id", id).select("id"));
  if (!Array.isArray(d) || !d.length) throw new Error("That wasn't removed: it has already gone, or it isn't yours to remove.");
}
