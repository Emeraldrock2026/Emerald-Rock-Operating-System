import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { PageHeader } from "@/components/app/page-header";
import { PostForm, PostItem, SPACE_SELECT, SpaceFailed, SpaceNotOn } from "@/components/our-space/parts";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { isFeedKind, KIND_LABEL, POST_KINDS, viewerOf, type FeedKind } from "@/lib/domain/our-space";
import { spacePostsQuery } from "@/lib/our-space-data";
import { useTenant } from "@/lib/use-tenant";

const PAGE = 10;
export const Route = createFileRoute("/_authenticated/t/$tenantId/news")({
  validateSearch: (search: Record<string, unknown>): { kind?: FeedKind } => (isFeedKind(search["kind"]) ? { kind: search["kind"] } : {}),
  head: () => ({
    meta: [
      { title: "Company Updates — Emerald Rock OS" },
      { name: "description", content: "News, achievements, recognition and project and community updates." },
      { property: "og:title", content: "Company Updates — Emerald Rock OS" },
      { property: "og:description", content: "News, achievements, recognition and project and community updates." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: UpdatesPage,
});

function UpdatesPage() {
  const { ctx, user, tenantId } = useTenant();
  const { kind } = Route.useSearch();
  const navigate = Route.useNavigate();
  const [limit, setLimit] = useState(PAGE);
  const [writing, setWriting] = useState(false);
  const q = useQuery(spacePostsQuery(tenantId, kind ?? null, limit));
  const viewer = viewerOf(ctx.access, user.id, q.data?.founder ?? false);
  const timeZone = ctx.tenant?.timezone ?? "Europe/London";
  return (
    <div className="max-w-3xl">
      <PageHeader title="Company Updates" description="News, achievements, recognition and project and community updates, newest first."
        breadcrumb={<><Link to="/t/$tenantId" params={{ tenantId }} className="underline-offset-4 hover:underline">Our Space</Link> / Company Updates</>}
        actions={q.data?.available && !writing ? <Button type="button" onClick={() => setWriting(true)}>{viewer.manager ? "Share An Update" : "Recognise A Colleague"}</Button> : undefined} />
      {q.error ? <SpaceFailed retry={() => void q.refetch()} /> : !q.data ? <p role="status" className="text-sm text-muted-foreground">Loading updates…</p> : !q.data.available ? <SpaceNotOn /> : (
        <>
          {writing ? <div className="mb-6"><PostForm tenantId={tenantId} viewer={viewer} onDone={() => setWriting(false)} /></div> : null}
          <div className="mb-6 max-w-xs space-y-1.5">
            <Label htmlFor="up-kind">Show</Label>
            <select id="up-kind" className={SPACE_SELECT} value={kind ?? ""} onChange={(e) => { setLimit(PAGE); void navigate({ to: ".", search: isFeedKind(e.target.value) ? { kind: e.target.value } : {}, replace: true }); }}>
              <option value="">Everything</option>
              {POST_KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
            </select>
          </div>
          {q.data.items.length === 0 ? <p className="text-[15px] text-muted-foreground">{kind ? `Nothing has been shared under ${KIND_LABEL[kind]} yet.` : "Nothing has been shared yet. The first update will appear here."}</p> : (
            <ul className="divide-y divide-border">{q.data.items.map((p) => <li key={p.id} className="py-6 first:pt-0"><PostItem tenantId={tenantId} viewer={viewer} post={p} timeZone={timeZone} /></li>)}</ul>
          )}
          {q.data.more ? <Button type="button" variant="outline" className="mt-4" disabled={q.isFetching} onClick={() => setLimit(limit + PAGE)}>{q.isFetching ? "Loading…" : "Show Older Updates"}</Button> : null}
        </>
      )}
    </div>
  );
}
