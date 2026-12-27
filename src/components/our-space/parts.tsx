import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Pencil, RotateCcw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { friendlyError } from "@/lib/db-errors";
import {
  canEditPost, canRemovePost, eventBadge, eventProblem, eventWhen, KIND_LABEL, postProblem, publishableKinds, shortDate, SPACE_LIMITS,
  type EventDraft, type PostDraft, type PostKind, type SpaceEvent, type SpacePost, type SpaceViewer,
} from "@/lib/domain/our-space";
import { colleaguesQuery, removeSpaceRow, saveEvent, savePost, spaceKey, type SpaceTable } from "@/lib/our-space-data";

export const SPACE_CARD = "rounded-lg border border-border bg-card p-5 shadow-card sm:p-6";
export const SPACE_SELECT = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground outline-hidden focus-visible:ring-2 focus-visible:ring-ring";
export const SPACE_LINK = "text-sm font-medium text-primary underline-offset-4 hover:underline";

/** Stored words are always shown as plain text: line breaks kept, nothing interpreted. */
export function Words({ children, className = "" }: { children: string; className?: string }) {
  return <p className={`whitespace-pre-line break-words text-[15px] leading-relaxed text-foreground ${className}`}>{children}</p>;
}

export function SpaceNotOn() {
  return <p role="status" className="rounded-md border border-dashed border-border p-4 text-sm text-muted-foreground">Our Space isn't switched on yet, so there is nothing to show or save here. The rest of the app works as usual.</p>;
}
export function SpaceFailed({ retry }: { retry: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 text-sm text-destructive">
      <span>This didn't load. Nothing has been changed.</span>
      <Button type="button" variant="outline" size="sm" onClick={retry}><RotateCcw className="size-4" aria-hidden /> Try Again</Button>
    </div>
  );
}

/** One write helper for every Our Space change: a short confirmation, a plain-words failure and a refresh of what is on show. */
export function useSpaceWrite<A>(tenantId: string, fn: (a: A) => Promise<unknown>, done: string, after?: () => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => { toast.success(done); after?.(); },
    onError: (e: unknown) => toast.error(friendlyError(e)),
    onSettled: () => void qc.invalidateQueries({ queryKey: spaceKey(tenantId) }),
  });
}
export function useSpaceRemove(tenantId: string, table: SpaceTable, done: string, after?: () => void) {
  return useSpaceWrite(tenantId, (id: string) => removeSpaceRow(tenantId, table, id), done, after);
}

export function ItemActions({ label, onEdit, onRemove, busy }: { label: string; onEdit?: (() => void) | undefined; onRemove?: (() => unknown) | undefined; busy?: boolean }) {
  if (!onEdit && !onRemove) return null;
  return (
    <div className="flex shrink-0 gap-1">
      {onEdit ? <Button type="button" variant="ghost" size="sm" aria-label={`Edit ${label}`} onClick={onEdit}><Pencil className="size-4" aria-hidden /> Edit</Button> : null}
      {onRemove ? <Button type="button" variant="ghost" size="sm" disabled={busy} aria-label={`Remove ${label}`} onClick={onRemove}><Trash2 className="size-4" aria-hidden /> Remove</Button> : null}
    </div>
  );
}

/** Write or edit a company update. The kinds offered are the ones this person may publish; the database checks again. */
export function PostForm({ tenantId, viewer, post, fixedKind, onDone }: { tenantId: string; viewer: SpaceViewer; post?: SpacePost | undefined; fixedKind?: PostKind | undefined; onDone: () => void }) {
  const kinds = publishableKinds(viewer);
  const [kind, setKind] = useState<PostKind>(post?.kind ?? fixedKind ?? kinds[0]!);
  const [who, setWho] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const colleagues = useQuery({ ...colleaguesQuery(tenantId), enabled: !post && kind === "recognition" });
  const save = useSpaceWrite(tenantId, (d: PostDraft) => savePost(tenantId, viewer.userId, d, post ? { id: post.id, version: post.version } : null),
    post ? "Changes saved." : kind === "founder_note" ? "Your note is published." : kind === "recognition" ? "Recognition shared." : "Update shared.", onDone);
  const founder = kind === "founder_note";
  const name = post ? `Edit ${post.title}` : founder ? "Write a note from the founder" : kinds.length > 1 ? "Share an update" : "Recognise a colleague";
  return (
    <form aria-label={name} className="space-y-4 rounded-md border border-border bg-muted/30 p-4" onSubmit={(e) => {
      e.preventDefault(); const f = new FormData(e.currentTarget);
      const d: PostDraft = { kind, title: String(f.get("title") ?? ""), body: String(f.get("body") ?? ""), recognisedEmployeeId: post ? "kept" : who || null };
      const p = postProblem(d); setProblem(p); if (!p) save.mutate(d);
    }}>
      {!post && !fixedKind && kinds.length > 1 ? (
        <div className="space-y-1.5"><Label htmlFor="sp-kind">Type</Label>
          <select id="sp-kind" className={SPACE_SELECT} value={kind} onChange={(e) => setKind(e.target.value as PostKind)}>{kinds.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}</select>
        </div>
      ) : null}
      {!post && kind === "recognition" ? (
        <div className="space-y-1.5"><Label htmlFor="sp-who">Colleague</Label>
          <select id="sp-who" className={SPACE_SELECT} value={who} onChange={(e) => setWho(e.target.value)} disabled={!colleagues.data}>
            <option value="">{colleagues.isError ? "Colleagues didn't load" : colleagues.data ? "Choose a colleague" : "Loading colleagues…"}</option>
            {(colleagues.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
      ) : null}
      {post?.kind === "recognition" ? <p className="text-sm text-muted-foreground">Recognising {post.recognisedName}. The person can't be changed; remove this and share a new one instead.</p> : null}
      <div className="space-y-1.5"><Label htmlFor="sp-title">{founder ? "Heading" : kind === "recognition" ? "What For" : "Title"}</Label>
        <Input id="sp-title" name="title" required maxLength={SPACE_LIMITS.title} defaultValue={post?.title ?? ""} autoComplete="off" /></div>
      <div className="space-y-1.5"><Label htmlFor="sp-body">{founder ? "Your Note" : "Details"}</Label>
        <Textarea id="sp-body" name="body" required rows={founder ? 8 : 5} maxLength={SPACE_LIMITS.body} defaultValue={post?.body ?? ""} />
        <p className="text-xs text-muted-foreground">Plain text. Everyone working in this business can read it{founder ? ", signed with your name" : ""}.</p></div>
      {problem ? <p role="alert" className="text-sm text-destructive">{problem}</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : post ? "Save Changes" : founder ? "Publish Note" : "Share"}</Button>
        <Button type="button" variant="outline" onClick={onDone}>Cancel</Button>
      </div>
    </form>
  );
}

/** One item in the shared feed. Edit and Remove appear only for people the database would allow. */
/** `brief` is the Home version: a few lines and no controls, which live on Company Updates. */
export function PostItem({ tenantId, viewer, post, timeZone, brief = false }: { tenantId: string; viewer: SpaceViewer; post: SpacePost; timeZone: string; brief?: boolean }) {
  const [editing, setEditing] = useState(false);
  const remove = useSpaceRemove(tenantId, "space_posts", "Removed.");
  if (editing) return <PostForm tenantId={tenantId} viewer={viewer} post={post} onDone={() => setEditing(false)} />;
  return (
    <article aria-label={post.title} className="min-w-0">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">{KIND_LABEL[post.kind]}{post.kind === "recognition" && post.recognisedName ? ` · ${post.recognisedName}` : ""}</p>
          <h3 className="mt-1 break-words font-display text-lg font-bold leading-snug text-foreground">{post.title}</h3>
        </div>
        {brief ? null : <ItemActions label={post.title} busy={remove.isPending} onEdit={canEditPost(viewer, post) ? () => setEditing(true) : undefined}
          onRemove={canRemovePost(viewer, post) ? () => window.confirm(`Remove “${post.title}”? This can't be undone.`) && remove.mutate(post.id) : undefined} />}
      </div>
      <Words className={`mt-2 ${brief ? "line-clamp-4" : ""}`}>{post.body}</Words>
      <p className="mt-2 text-sm text-muted-foreground">{post.authorName} · {shortDate(post.createdAt, timeZone)}{post.edited ? " · edited" : ""}</p>
    </article>
  );
}

export function EventForm({ tenantId, userId, event, onDone }: { tenantId: string; userId: string; event?: SpaceEvent; onDone: () => void }) {
  const [problem, setProblem] = useState<string | null>(null);
  const save = useSpaceWrite(tenantId, (d: EventDraft) => saveEvent(tenantId, userId, d, event ? { id: event.id, version: event.version } : null), event ? "Event saved." : "Event added.", onDone);
  return (
    <form aria-label={event ? `Edit ${event.title}` : "Add an event"} className="space-y-4 rounded-md border border-border bg-muted/30 p-4" onSubmit={(e) => {
      e.preventDefault(); const f = new FormData(e.currentTarget); const t = (k: string) => String(f.get(k) ?? "");
      const d: EventDraft = { title: t("title"), startsOn: t("starts_on"), endsOn: t("ends_on"), timeNote: t("time_note"), location: t("location"), details: t("details") };
      const p = eventProblem(d); setProblem(p); if (!p) save.mutate(d);
    }}>
      <div className="space-y-1.5"><Label htmlFor="ev-title">Event</Label><Input id="ev-title" name="title" required maxLength={SPACE_LIMITS.title} defaultValue={event?.title ?? ""} autoComplete="off" /></div>
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="space-y-1.5"><Label htmlFor="ev-start">Date</Label><Input id="ev-start" name="starts_on" type="date" required defaultValue={event?.startsOn ?? ""} /></div>
        <div className="space-y-1.5"><Label htmlFor="ev-end">Last Day (Optional)</Label><Input id="ev-end" name="ends_on" type="date" defaultValue={event?.endsOn ?? ""} /></div>
        <div className="space-y-1.5"><Label htmlFor="ev-time">Time (Optional)</Label><Input id="ev-time" name="time_note" maxLength={SPACE_LIMITS.timeNote} placeholder="e.g. 14:00 to 16:00" defaultValue={event?.timeNote ?? ""} autoComplete="off" /></div>
      </div>
      <div className="space-y-1.5"><Label htmlFor="ev-where">Where (Optional)</Label><Input id="ev-where" name="location" maxLength={SPACE_LIMITS.location} defaultValue={event?.location ?? ""} autoComplete="off" /></div>
      <div className="space-y-1.5"><Label htmlFor="ev-details">Details (Optional)</Label><Textarea id="ev-details" name="details" rows={3} maxLength={SPACE_LIMITS.details} defaultValue={event?.details ?? ""} /></div>
      {problem ? <p role="alert" className="text-sm text-destructive">{problem}</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : event ? "Save Event" : "Add Event"}</Button>
        <Button type="button" variant="outline" onClick={onDone}>Cancel</Button>
      </div>
    </form>
  );
}

/** An event with its date block. `manage` shows Edit and Remove; the list pages pass it only for managers. */
export function EventRow({ tenantId, userId, event, manage = false, full = false }: { tenantId: string; userId: string; event: SpaceEvent; manage?: boolean; full?: boolean }) {
  const [editing, setEditing] = useState(false);
  const remove = useSpaceRemove(tenantId, "space_events", "Event removed.");
  if (editing) return <EventForm tenantId={tenantId} userId={userId} event={event} onDone={() => setEditing(false)} />;
  const badge = eventBadge(event.startsOn);
  const extra: ReactNode[] = [eventWhen(event), event.timeNote, event.location].filter(Boolean);
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-4">
      <div aria-hidden className="flex size-14 shrink-0 flex-col items-center justify-center rounded-md border border-border bg-muted/40 leading-none">
        <span className="font-display text-xl font-bold tabular-nums text-foreground">{badge.day}</span>
        <span className="mt-1 text-[10px] font-semibold tracking-[0.16em] text-muted-foreground">{badge.month}</span>
      </div>
      <div className="min-w-0">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
          <h3 className="break-words font-display text-base font-bold leading-snug text-foreground">{event.title}</h3>
          {manage ? <ItemActions label={event.title} busy={remove.isPending} onEdit={() => setEditing(true)}
            onRemove={() => window.confirm(`Remove the event “${event.title}”? This can't be undone.`) && remove.mutate(event.id)} /> : null}
        </div>
        <p className="mt-0.5 break-words text-sm text-muted-foreground">{extra.join(" · ")}</p>
        {full && event.details ? <Words className="mt-2 text-sm">{event.details}</Words> : null}
      </div>
    </div>
  );
}
