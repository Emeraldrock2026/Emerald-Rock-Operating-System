import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { TopicForm } from "@/components/our-space/forum";
import { ItemActions, SPACE_CARD, SpaceFailed, SpaceNotOn, useSpaceRemove, useSpaceWrite, Words } from "@/components/our-space/parts";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { canEditOwn, canRemoveForum, categoryLabel, cleanText, replyLabel, shortDate, SPACE_LIMITS, viewerOf, type ForumReply, type SpaceViewer } from "@/lib/domain/our-space";
import { forumThreadQuery, saveReply } from "@/lib/our-space-data";
import { useTenant } from "@/lib/use-tenant";

export const Route = createFileRoute("/_authenticated/t/$tenantId/forums/$topicId")({
  head: () => ({
    meta: [
      { title: "Discussion — Emerald Rock OS" },
      { name: "description", content: "A Knowledge Forums discussion." },
      { property: "og:title", content: "Discussion — Emerald Rock OS" },
      { property: "og:description", content: "A Knowledge Forums discussion." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: TopicPage,
});

function TopicPage() {
  const { ctx, user, tenantId } = useTenant();
  const { topicId } = Route.useParams();
  const navigate = useNavigate();
  const q = useQuery(forumThreadQuery(tenantId, topicId));
  const viewer = viewerOf(ctx.access, user.id, false);
  const timeZone = ctx.tenant?.timezone ?? "Europe/London";
  const [editing, setEditing] = useState(false);
  const remove = useSpaceRemove(tenantId, "forum_topics", "Discussion removed.", () => void navigate({ to: "/t/$tenantId/forums", params: { tenantId } }));
  const crumb = <nav aria-label="Breadcrumb" className="mb-3 text-sm text-muted-foreground">
    <Link to="/t/$tenantId" params={{ tenantId }} className="underline-offset-4 hover:underline">Our Space</Link> / <Link to="/t/$tenantId/forums" params={{ tenantId }} className="underline-offset-4 hover:underline">Knowledge Forums</Link>
  </nav>;
  if (q.error) return <div className="max-w-3xl">{crumb}<SpaceFailed retry={() => void q.refetch()} /></div>;
  if (!q.data) return <div className="max-w-3xl">{crumb}<p role="status" className="text-sm text-muted-foreground">Loading the discussion…</p></div>;
  if (!q.data.available) return <div className="max-w-3xl">{crumb}<SpaceNotOn /></div>;
  const topic = q.data.topic;
  if (!topic) return (
    <div className="max-w-3xl">{crumb}
      <div className={SPACE_CARD}><h1 className="font-display text-xl font-bold text-foreground">This Discussion Isn't Available</h1>
        <p className="mt-1 text-[15px] text-muted-foreground">It may have been removed, or the link is incomplete.</p>
        <Button asChild className="mt-4"><Link to="/t/$tenantId/forums" params={{ tenantId }}>Back To Knowledge Forums</Link></Button></div>
    </div>
  );
  return (
    <div className="max-w-3xl">
      {crumb}
      {editing ? <TopicForm tenantId={tenantId} userId={user.id} topic={topic} onDone={() => setEditing(false)} /> : (
        <article aria-labelledby="tp-h" className={SPACE_CARD}>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">{categoryLabel(topic.category)}</p>
            <ItemActions label="this discussion" busy={remove.isPending} onEdit={canEditOwn(viewer, topic.authorUserId) ? () => setEditing(true) : undefined}
              onRemove={canRemoveForum(viewer, topic.authorUserId) ? () => window.confirm(`Remove “${topic.title}” and its ${replyLabel(topic.replyCount).toLowerCase()}? This can't be undone.`) && remove.mutate(topic.id) : undefined} />
          </div>
          <h1 id="tp-h" className="mt-1 break-words font-display text-2xl font-bold leading-tight text-foreground sm:text-3xl">{topic.title}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{topic.authorName} · {shortDate(topic.createdAt, timeZone)}{topic.edited ? " · edited" : ""}</p>
          <Words className="mt-4">{topic.body}</Words>
        </article>
      )}
      <section aria-labelledby="tp-replies" className="mt-8">
        <h2 id="tp-replies" className="font-display text-lg font-bold text-foreground">{q.data.replies.length ? replyLabel(q.data.replies.length).replace(/^./, (c) => c.toUpperCase()) : "Replies"}</h2>
        {q.data.replies.length === 0 ? <p className="mt-2 text-[15px] text-muted-foreground">Nobody has replied yet. If you can help, add the first reply.</p> : (
          <ol className="mt-3 space-y-4">{q.data.replies.map((r) => <li key={r.id}><ReplyItem tenantId={tenantId} topicId={topic.id} viewer={viewer} reply={r} timeZone={timeZone} /></li>)}</ol>
        )}
        <div className="mt-6"><ReplyForm tenantId={tenantId} topicId={topic.id} userId={user.id} /></div>
      </section>
    </div>
  );
}

function ReplyForm({ tenantId, topicId, userId, reply, onDone }: { tenantId: string; topicId: string; userId: string; reply?: ForumReply; onDone?: () => void }) {
  const [body, setBody] = useState(reply?.body ?? "");
  const save = useSpaceWrite(tenantId, (text: string) => saveReply(tenantId, userId, topicId, text, reply ? { id: reply.id, version: reply.version } : null),
    reply ? "Reply saved." : "Reply posted.", () => { if (!reply) setBody(""); onDone?.(); });
  const id = reply ? `rp-${reply.id}` : "rp-new";
  return (
    <form aria-label={reply ? "Edit reply" : "Add a reply"} className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (cleanText(body, SPACE_LIMITS.forumBody)) save.mutate(body); }}>
      <div className="space-y-1.5"><Label htmlFor={id}>{reply ? "Your Reply" : "Add A Reply"}</Label>
        <Textarea id={id} rows={4} required maxLength={SPACE_LIMITS.forumBody} value={body} onChange={(e) => setBody(e.target.value)} /></div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={save.isPending || !cleanText(body, SPACE_LIMITS.forumBody)}>{save.isPending ? "Saving…" : reply ? "Save Reply" : "Post Reply"}</Button>
        {reply ? <Button type="button" variant="outline" onClick={onDone}>Cancel</Button> : null}
      </div>
    </form>
  );
}

function ReplyItem({ tenantId, topicId, viewer, reply, timeZone }: { tenantId: string; topicId: string; viewer: SpaceViewer; reply: ForumReply; timeZone: string }) {
  const [editing, setEditing] = useState(false);
  const remove = useSpaceRemove(tenantId, "forum_replies", "Reply removed.");
  if (editing) return <div className="rounded-md border border-border bg-muted/30 p-4"><ReplyForm tenantId={tenantId} topicId={topicId} userId={viewer.userId} reply={reply} onDone={() => setEditing(false)} /></div>;
  return (
    <article aria-label={`Reply from ${reply.authorName}`} className="rounded-md border border-border bg-card p-4">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <p className="min-w-0 text-sm text-muted-foreground"><span className="font-medium text-foreground">{reply.authorName}</span> · {shortDate(reply.createdAt, timeZone)}{reply.edited ? " · edited" : ""}</p>
        <ItemActions label={`reply from ${reply.authorName}`} busy={remove.isPending} onEdit={canEditOwn(viewer, reply.authorUserId) ? () => setEditing(true) : undefined}
          onRemove={canRemoveForum(viewer, reply.authorUserId) ? () => window.confirm("Remove this reply? This can't be undone.") && remove.mutate(reply.id) : undefined} />
      </div>
      <Words className="mt-2">{reply.body}</Words>
    </article>
  );
}
