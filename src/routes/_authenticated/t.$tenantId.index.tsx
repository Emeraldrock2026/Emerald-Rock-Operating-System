import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { ArrowRight, MessagesSquare } from "lucide-react";
import { HomeGreeting } from "@/components/app/home-greeting";
import { EventForm, EventRow, ItemActions, PostForm, PostItem, SPACE_CARD, SPACE_LINK, SpaceFailed, useSpaceRemove, Words } from "@/components/our-space/parts";
import { Button } from "@/components/ui/button";
import { todayIn } from "@/lib/domain/dates";
import { firstName } from "@/lib/domain/home";
import { categoryLabel, replyLabel, shortDate, viewerOf, type SpacePost, type SpaceViewer } from "@/lib/domain/our-space";
import { spaceHomeQuery, type SpaceHome } from "@/lib/our-space-data";
import { myEmployeeQuery } from "@/lib/time-data";
import { useTenant } from "@/lib/use-tenant";

export const Route = createFileRoute("/_authenticated/t/$tenantId/")({
  head: () => ({
    meta: [
      { title: "Our Space — Emerald Rock OS" },
      { name: "description", content: "News, events and conversation from across the business." },
      { property: "og:title", content: "Our Space — Emerald Rock OS" },
      { property: "og:description", content: "News, events and conversation from across the business." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: OurSpacePage,
});

function OurSpacePage() {
  const { ctx, user, tenantId } = useTenant();
  const timeZone = ctx.tenant?.timezone ?? "Europe/London";
  const today = todayIn(timeZone);
  const me = useQuery(myEmployeeQuery(tenantId, user.id));
  const name = firstName(me.data?.full_name);
  const home = useQuery(spaceHomeQuery(tenantId, today));
  const viewer = viewerOf(ctx.access, user.id, home.data?.founder ?? false);

  return (
    <div className="max-w-3xl">
      <HomeGreeting tenant={ctx.tenant}>
        <h1 className="font-display text-[1.75rem] font-bold leading-tight tracking-tight text-foreground sm:text-4xl">{name ? `Welcome, ${name}` : "Welcome"}</h1>
        <p className="mt-1.5 text-[15px] text-muted-foreground">This is Our Space: what's new, what's coming up and what people are talking about{ctx.tenant ? ` at ${ctx.tenant.displayName}` : ""}.</p>
        <p className="mt-4">
          <Link to="/t/$tenantId/day" params={{ tenantId }} className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground underline underline-offset-4 hover:text-primary">
            My Day Overview <ArrowRight className="size-4" aria-hidden />
          </Link>
        </p>
      </HomeGreeting>
      {home.error ? <SpaceFailed retry={() => void home.refetch()} />
        : !home.data ? <p role="status" className="text-sm text-muted-foreground">Loading Our Space…</p>
        : !home.data.available ? (viewer.manager ? <p role="status" className="text-sm text-muted-foreground">Company updates, events and Knowledge Forums aren't switched on yet. Your own work is on My Day.</p> : null)
        : <Sections tenantId={tenantId} viewer={viewer} data={home.data} timeZone={timeZone} />}
    </div>
  );
}

function Section({ id, title, action, children }: { id: string; title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={id}>
      <div className="mb-4 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <h2 id={id} className="font-display text-xl font-bold text-foreground">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function Sections({ tenantId, viewer, data, timeZone }: { tenantId: string; viewer: SpaceViewer; data: SpaceHome; timeZone: string }) {
  const [open, setOpen] = useState<"note" | "post" | "event" | null>(null);
  const close = () => setOpen(null);
  const shareLabel = viewer.manager ? "Share An Update" : "Recognise A Colleague";
  return (
    <div className="space-y-12">
      {data.note ? <FounderNote tenantId={tenantId} viewer={viewer} note={data.note} timeZone={timeZone} />
        : viewer.founder ? (open === "note" ? <PostForm tenantId={tenantId} viewer={viewer} fixedKind="founder_note" onDone={close} />
          : <p><button type="button" className={SPACE_LINK} onClick={() => setOpen("note")}>Write a note from the founder</button></p>) : null}

      <Section id="os-latest" title="Latest" action={open === "post" ? undefined : <Button type="button" variant="outline" size="sm" onClick={() => setOpen("post")}>{shareLabel}</Button>}>
        {open === "post" ? <div className="mb-6"><PostForm tenantId={tenantId} viewer={viewer} onDone={close} /></div> : null}
        {data.feed.length === 0 ? (
          <p className="text-[15px] text-muted-foreground">Nothing has been shared yet. News, achievements and thank-yous will appear here{viewer.manager ? "; share the first update when you're ready." : "; you can start by recognising a colleague."}</p>
        ) : (
          <>
            <ul className="divide-y divide-border">
              {data.feed.slice(0, 3).map((p) => <li key={p.id} className="py-5 first:pt-0"><PostItem tenantId={tenantId} viewer={viewer} post={p} timeZone={timeZone} brief /></li>)}
            </ul>
            <p className="mt-2"><Link to="/t/$tenantId/news" params={{ tenantId }} className={SPACE_LINK}>See all updates</Link></p>
          </>
        )}
      </Section>

      {data.events.length > 0 || viewer.manager ? (
        <Section id="os-events" title="Coming Up" action={viewer.manager && open !== "event" ? <Button type="button" variant="outline" size="sm" onClick={() => setOpen("event")}>Add An Event</Button> : undefined}>
          {open === "event" ? <div className="mb-6"><EventForm tenantId={tenantId} userId={viewer.userId} onDone={close} /></div> : null}
          {data.events.length === 0 ? <p className="text-[15px] text-muted-foreground">No events are planned yet. Add the next one and it will show here for everyone.</p> : (
            <>
              <ul className="space-y-5">{data.events.map((e) => <li key={e.id}><EventRow tenantId={tenantId} userId={viewer.userId} event={e} /></li>)}</ul>
              <p className="mt-4"><Link to="/t/$tenantId/events" params={{ tenantId }} className={SPACE_LINK}>See all events</Link></p>
            </>
          )}
        </Section>
      ) : null}

      <section aria-labelledby="os-forums" className={SPACE_CARD}>
        <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-4">
          <MessagesSquare className="mt-1 size-6 shrink-0 text-primary" aria-hidden />
          <div className="min-w-0">
            <h2 id="os-forums" className="font-display text-xl font-bold text-foreground">Knowledge Forums</h2>
            <p className="mt-1 text-[15px] text-muted-foreground">Ask a question, share a lesson and learn from each other.</p>
          </div>
        </div>
        {data.topics.length ? (
          <ul className="mt-4 divide-y divide-border border-t border-border">
            {data.topics.map((t) => (
              <li key={t.id} className="py-3">
                <Link to="/t/$tenantId/forums/$topicId" params={{ tenantId, topicId: t.id }} className="block min-w-0 rounded-sm hover:text-primary">
                  <span className="block truncate font-medium text-foreground">{t.title}</span>
                  <span className="block truncate text-sm text-muted-foreground">{categoryLabel(t.category)} · {replyLabel(t.replyCount)} · active {shortDate(t.lastActivityAt, timeZone)}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : <p className="mt-4 text-[15px] text-muted-foreground">No discussions yet. Yours could be the first.</p>}
        <Button asChild className="mt-4"><Link to="/t/$tenantId/forums" params={{ tenantId }}>{data.topics.length ? "Open Knowledge Forums" : "Start The First Discussion"}</Link></Button>
      </section>
    </div>
  );
}

/** The one featured note. It is signed with the name on the founder's own person record, as the database recorded it. */
function FounderNote({ tenantId, viewer, note, timeZone }: { tenantId: string; viewer: SpaceViewer; note: SpacePost; timeZone: string }) {
  const [mode, setMode] = useState<"read" | "edit" | "new">("read");
  const [whole, setWhole] = useState(false);
  const remove = useSpaceRemove(tenantId, "space_posts", "Note removed.");
  const mine = viewer.founder && note.authorUserId === viewer.userId;
  if (mode !== "read") return <PostForm tenantId={tenantId} viewer={viewer} post={mode === "edit" ? note : undefined} fixedKind="founder_note" onDone={() => setMode("read")} />;
  const long = note.body.length > 700 || note.body.split("\n").length > 9;
  return (
    <section aria-labelledby="os-founder" className="rounded-lg border border-border border-l-4 border-l-primary bg-card p-6 shadow-card sm:p-8">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <p id="os-founder" className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">From The Founder</p>
        <ItemActions label="the founder's note" busy={remove.isPending} onEdit={mine ? () => setMode("edit") : undefined}
          onRemove={viewer.founder ? () => window.confirm("Remove this note? This can't be undone.") && remove.mutate(note.id) : undefined} />
      </div>
      <h2 className="mt-2 break-words font-display text-2xl font-bold leading-tight text-foreground">{note.title}</h2>
      <Words className={`mt-3 ${long && !whole ? "line-clamp-[9]" : ""}`}>{note.body}</Words>
      {long ? <p className="mt-2"><button type="button" className={SPACE_LINK} aria-expanded={whole} onClick={() => setWhole(!whole)}>{whole ? "Show less" : "Read the whole note"}</button></p> : null}
      <p className="mt-5 font-display text-base font-bold text-foreground">{note.authorName}, Founder</p>
      <p className="text-sm text-muted-foreground">{shortDate(note.createdAt, timeZone)}{note.edited ? " · edited" : ""}</p>
      {viewer.founder ? <p className="mt-4"><button type="button" className={SPACE_LINK} onClick={() => setMode("new")}>Write a new note</button></p> : null}
    </section>
  );
}
