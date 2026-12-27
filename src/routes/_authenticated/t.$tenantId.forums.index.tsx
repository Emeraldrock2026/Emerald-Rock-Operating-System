import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { TopicForm } from "@/components/our-space/forum";
import { SPACE_SELECT, SpaceFailed, SpaceNotOn } from "@/components/our-space/parts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { categoryLabel, cleanLine, FORUM_CATEGORIES, isForumCategory, replyLabel, shortDate, type ForumCategory } from "@/lib/domain/our-space";
import { forumTopicsQuery } from "@/lib/our-space-data";
import { useTenant } from "@/lib/use-tenant";

const PAGE = 20;
export const Route = createFileRoute("/_authenticated/t/$tenantId/forums/")({
  validateSearch: (search: Record<string, unknown>): { category?: ForumCategory; q?: string } => ({
    ...(isForumCategory(search["category"]) ? { category: search["category"] } : {}),
    ...(typeof search["q"] === "string" && cleanLine(search["q"], 80) ? { q: cleanLine(search["q"], 80) } : {}),
  }),
  head: () => ({
    meta: [
      { title: "Knowledge Forums — Emerald Rock OS" },
      { name: "description", content: "Ask questions, share lessons and learn from colleagues." },
      { property: "og:title", content: "Knowledge Forums — Emerald Rock OS" },
      { property: "og:description", content: "Ask questions, share lessons and learn from colleagues." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ForumsPage,
});

function ForumsPage() {
  const { ctx, user, tenantId } = useTenant();
  const { category, q: term } = Route.useSearch();
  const navigate = Route.useNavigate();
  const [typed, setTyped] = useState(term ?? "");
  const [limit, setLimit] = useState(PAGE);
  const [starting, setStarting] = useState(false);
  // Typing searches after a short pause; the words live in the address so a search can be shared or reloaded.
  useEffect(() => {
    const next = cleanLine(typed, 80);
    if (next === (term ?? "")) return;
    const t = window.setTimeout(() => { setLimit(PAGE); void navigate({ to: ".", search: (prev) => ({ ...(prev.category ? { category: prev.category } : {}), ...(next ? { q: next } : {}) }), replace: true }); }, 300);
    return () => window.clearTimeout(t);
  }, [typed, term, navigate]);
  const list = useQuery(forumTopicsQuery(tenantId, category ?? null, term ?? "", limit));
  const timeZone = ctx.tenant?.timezone ?? "Europe/London";
  const filtered = !!category || !!term;
  return (
    <div className="max-w-3xl">
      <PageHeader title="Knowledge Forums" description="Ask a question, share a lesson and learn from each other. Everyone working in this business can read and reply."
        breadcrumb={<><Link to="/t/$tenantId" params={{ tenantId }} className="underline-offset-4 hover:underline">Our Space</Link> / Knowledge Forums</>}
        actions={list.data?.available && !starting ? <Button type="button" onClick={() => setStarting(true)}>Start A Discussion</Button> : undefined} />
      {list.error ? <SpaceFailed retry={() => void list.refetch()} /> : !list.data ? <p role="status" className="text-sm text-muted-foreground">Loading discussions…</p> : !list.data.available ? <SpaceNotOn /> : (
        <>
          {starting ? <div className="mb-6"><TopicForm tenantId={tenantId} userId={user.id} initialCategory={category} onDone={() => setStarting(false)}
            onSaved={(topicId) => void navigate({ to: "/t/$tenantId/forums/$topicId", params: { tenantId, topicId } })} /></div> : null}
          <div role="search" className="mb-6 grid gap-4 sm:grid-cols-[minmax(0,1fr)_16rem]">
            <div className="space-y-1.5"><Label htmlFor="fo-q">Search Discussions</Label>
              <div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <Input id="fo-q" type="search" className="h-10 pl-9" value={typed} maxLength={80} onChange={(e) => setTyped(e.target.value)} autoComplete="off" /></div></div>
            <div className="space-y-1.5"><Label htmlFor="fo-cat">Category</Label>
              <select id="fo-cat" className={SPACE_SELECT} value={category ?? ""} onChange={(e) => { setLimit(PAGE); const v = e.target.value;
                void navigate({ to: ".", search: (prev) => ({ ...(isForumCategory(v) ? { category: v } : {}), ...(prev.q ? { q: prev.q } : {}) }), replace: true }); }}>
                <option value="">All Categories</option>
                {FORUM_CATEGORIES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
              </select></div>
          </div>
          {list.data.items.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border p-6">
              <p className="font-display text-lg font-bold text-foreground">{filtered ? "No Discussions Match" : "Welcome To The Knowledge Forums"}</p>
              <p className="mt-1 text-[15px] text-muted-foreground">{filtered ? "Try different words or another category." : "This is where planning know-how gets shared: a question about a programme, a tip for Asta or P6, a contract point or a lesson learned. Nothing has been posted yet, so start the first discussion."}</p>
            </div>
          ) : (
            <ul aria-label="Discussions" className="divide-y divide-border rounded-lg border border-border bg-card">
              {list.data.items.map((t) => (
                <li key={t.id}>
                  <Link to="/t/$tenantId/forums/$topicId" params={{ tenantId, topicId: t.id }} className="block min-w-0 px-4 py-4 hover:bg-muted/40 sm:px-5">
                    <span className="block text-xs font-semibold uppercase tracking-[0.14em] text-primary">{categoryLabel(t.category)}</span>
                    <span className="mt-1 block break-words font-display text-base font-bold text-foreground">{t.title}</span>
                    <span className="mt-1 block text-sm text-muted-foreground">{t.authorName} · {shortDate(t.createdAt, timeZone)} · {replyLabel(t.replyCount)}{t.replyCount ? ` · last activity ${shortDate(t.lastActivityAt, timeZone)}` : ""}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {list.data.more ? <Button type="button" variant="outline" className="mt-4" disabled={list.isFetching} onClick={() => setLimit(limit + PAGE)}>{list.isFetching ? "Loading…" : "Show More Discussions"}</Button> : null}
        </>
      )}
    </div>
  );
}
