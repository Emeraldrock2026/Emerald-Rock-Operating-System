import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { PageHeader } from "@/components/app/page-header";
import { EventForm, EventRow, SPACE_LINK, SpaceFailed, SpaceNotOn } from "@/components/our-space/parts";
import { Button } from "@/components/ui/button";
import { todayIn } from "@/lib/domain/dates";
import { viewerOf } from "@/lib/domain/our-space";
import { spaceEventsQuery } from "@/lib/our-space-data";
import { useTenant } from "@/lib/use-tenant";

const PAGE = 20;
export const Route = createFileRoute("/_authenticated/t/$tenantId/events")({
  validateSearch: (search: Record<string, unknown>): { show?: "past" } => (search["show"] === "past" ? { show: "past" } : {}),
  head: () => ({
    meta: [
      { title: "Events — Emerald Rock OS" },
      { name: "description", content: "Company events, with dates." },
      { property: "og:title", content: "Events — Emerald Rock OS" },
      { property: "og:description", content: "Company events, with dates." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: EventsPage,
});

function EventsPage() {
  const { ctx, user, tenantId } = useTenant();
  const past = Route.useSearch().show === "past";
  const [limit, setLimit] = useState(PAGE);
  const [adding, setAdding] = useState(false);
  const today = todayIn(ctx.tenant?.timezone ?? "Europe/London");
  const q = useQuery(spaceEventsQuery(tenantId, today, past, limit));
  const viewer = viewerOf(ctx.access, user.id, false);
  return (
    <div className="max-w-3xl">
      <PageHeader title={past ? "Past Events" : "Events"} description={past ? "Events that have already happened, most recent first." : "What's coming up, soonest first."}
        breadcrumb={<><Link to="/t/$tenantId" params={{ tenantId }} className="underline-offset-4 hover:underline">Our Space</Link> / Events</>}
        actions={q.data?.available && viewer.manager && !adding ? <Button type="button" onClick={() => setAdding(true)}>Add An Event</Button> : undefined} />
      {q.error ? <SpaceFailed retry={() => void q.refetch()} /> : !q.data ? <p role="status" className="text-sm text-muted-foreground">Loading events…</p> : !q.data.available ? <SpaceNotOn /> : (
        <>
          {adding ? <div className="mb-6"><EventForm tenantId={tenantId} userId={user.id} onDone={() => setAdding(false)} /></div> : null}
          {q.data.items.length === 0 ? <p className="text-[15px] text-muted-foreground">{past ? "There are no past events." : viewer.manager ? "No events are planned yet. Add the next one and everyone will see it on Our Space." : "No events are planned yet. They'll appear here as soon as one is added."}</p> : (
            <ul className="space-y-6">{q.data.items.map((e) => <li key={e.id}><EventRow tenantId={tenantId} userId={user.id} event={e} manage={viewer.manager} full /></li>)}</ul>
          )}
          {q.data.more ? <Button type="button" variant="outline" className="mt-6" disabled={q.isFetching} onClick={() => setLimit(limit + PAGE)}>{q.isFetching ? "Loading…" : "Show More"}</Button> : null}
          <p className="mt-8">
            {past ? <Link to="/t/$tenantId/events" params={{ tenantId }} className={SPACE_LINK}>See upcoming events</Link>
              : <Link to="/t/$tenantId/events" params={{ tenantId }} search={{ show: "past" }} className={SPACE_LINK}>See past events</Link>}
          </p>
        </>
      )}
    </div>
  );
}
