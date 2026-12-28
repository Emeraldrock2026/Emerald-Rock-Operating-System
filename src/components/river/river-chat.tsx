import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft, BookOpen, FileCheck2, Folder, KeyRound, LibraryBig, Send, Square, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { RIVER_NEVER_SEES } from "@/lib/domain/river/access";
import { libraryCite, RIVER_LIMITS, riverSuggestions, type RiverLibraryExtract, type RiverMessage, type RiverSource } from "@/lib/domain/river/context";
import { CLASSIFICATIONS } from "@/lib/domain/library";
import { RIVER_FAILURE } from "@/lib/domain/river/provider";
import { askRiver, checkRiverLibrary, findRiverLibrary, getRiverContext } from "@/lib/river.functions";
import { riverSession, useRiverSession, type RiverChatItem } from "@/lib/river-session";
import { useHeldCheck } from "@/lib/integrity-session";

const NONE = "none";
/** A question that failed is put back in the box, so it is not also sent again as part of the history. */
export function historyFor(items: readonly RiverChatItem[]): RiverMessage[] {
  const out: RiverMessage[] = [];
  items.forEach((it, i) => {
    if (it.role === "problem" || it.role === "library") return;
    if (it.role === "user" && items[i + 1]?.role === "problem") return;
    out.push({ role: it.role as "user" | "assistant", content: it.content });
  });
  return out.slice(-(RIVER_LIMITS.messagesAccepted - 1));
}

function SourceLine({ source, tenantId }: { source: RiverSource; tenantId: string }) {
  const tag = <span className="font-mono text-[11px] text-muted-foreground">[{source.ref}]</span>;
  const link = "font-medium text-primary underline-offset-4 hover:underline";
  if (source.kind === "project") return <li className="flex min-w-0 gap-1.5">{tag}<Link to="/t/$tenantId/projects/$projectId" params={{ tenantId, projectId: source.projectId }} className={`${link} min-w-0 break-words`}>{source.label}</Link></li>;
  if (source.kind === "library") return <li className="flex min-w-0 gap-1.5">{tag}<Link to="/t/$tenantId/library" params={{ tenantId }} search={{ doc: source.docId } as never} className={`${link} min-w-0 break-words`}>{source.label}</Link></li>;
  if (source.kind === "integrity") return <li className="flex min-w-0 gap-1.5">{tag}<span className="min-w-0 break-words">{source.label} <span className="text-muted-foreground">(shared by you from this session; unverified)</span></span></li>;
  return <li className="flex min-w-0 gap-1.5">{tag}<span className="min-w-0 break-words">{source.label}</span></li>;
}

/** One extract exactly as the issued document has it, with where it came from and a link to the document. */
function Extract({ e, tenantId }: { e: RiverLibraryExtract; tenantId: string }) {
  return (
    <li className="rounded-md border border-border bg-background p-2.5">
      <Link to="/t/$tenantId/library" params={{ tenantId }} search={{ doc: e.docId } as never} className="font-medium text-primary underline-offset-4 hover:underline">{libraryCite(e)}</Link>
      <span className="block text-xs text-muted-foreground">{e.title} · {CLASSIFICATIONS.find((c) => c.value === e.classification)?.label ?? "Restricted"}{e.externalOk ? "" : " · never sent to AI"}</span>
      {e.extract ? <p className="mt-1.5 whitespace-pre-wrap break-words text-foreground">{e.extract}</p> : <p className="mt-1.5 text-muted-foreground">This document is an attached file; open it to read it.</p>}
    </li>
  );
}

/** `compact` stacks the conversation above its context for the side panel; `starters` replaces the opening suggestions with ones for the page behind it. */
export function RiverChat({ tenantId, userId, businessName, projectId, onProject, compact = false, starters }: {
  tenantId: string; userId: string; businessName: string; projectId: string | null; onProject: (id: string | null) => void;
  compact?: boolean; starters?: (i: { project: boolean; integrity: boolean; library?: boolean }) => string[];
}) {
  const session = useRiverSession(tenantId, userId);
  const held = useHeldCheck(tenantId, userId);
  const getContext = useServerFn(getRiverContext), ask = useServerFn(askRiver), findLibrary = useServerFn(findRiverLibrary), stillCurrent = useServerFn(checkRiverLibrary);
  const context = useQuery({ queryKey: ["tenant", tenantId, "river", "context", projectId ?? NONE], queryFn: () => getContext({ data: { tenantId, projectId } }), staleTime: 0, refetchInterval: 5000, refetchOnWindowFocus: true, retry: false });
  const [busy, setBusy] = useState(false), [slow, setSlow] = useState(false);
  const stop = useRef<AbortController | null>(null), end = useRef<HTMLDivElement | null>(null);
  useEffect(() => () => stop.current?.abort(), []);
  useEffect(() => { end.current?.scrollIntoView?.({ block: "nearest" }); }, [session.items.length, busy]);

  const view = context.data?.ok ? context.data.view : null;
  useEffect(() => { if (context.data && !context.data.ok && context.data.refusal === "no_access") { stop.current?.abort(); riverSession.reset(); } }, [context.data]);
  const attachment = session.attachment;
  const attachedElsewhere = !!attachment && attachment.context.binding.projectId !== null && attachment.context.binding.projectId !== projectId;
  const sharing = !!attachment && attachment.confirmed && !attachedElsewhere && !!view?.access.integrityAllowed && (view.project?.programmesOn ?? true);
  const connected = view?.provider.connected === true;
  const libraryOn = view?.access.libraryAllowed === true;
  // Library extracts on screen are rechecked against the person's access; anything withdrawn, replaced or revoked is cleared.
  const shown = [...new Set(session.items.flatMap((it) => it.library?.map((e) => e.docId) ?? []))].sort();
  const still = useQuery({ queryKey: ["tenant", tenantId, "river", "library-still", shown.join(",")], queryFn: () => stillCurrent({ data: { tenantId, docIds: shown } }), enabled: shown.length > 0, staleTime: 0, refetchInterval: 10_000, refetchOnWindowFocus: true, retry: false });
  useEffect(() => { if (shown.length && still.data && !still.isFetching) riverSession.pruneLibrary(tenantId, userId, still.data); }, [still.data, still.isFetching, shown.length, tenantId, userId]);
  useEffect(() => { if (view && !libraryOn) riverSession.pruneLibrary(tenantId, userId, {}); }, [view, libraryOn, tenantId, userId]);
  const draft = session.draft, tooLong = draft.length > RIVER_LIMITS.messageChars;

  async function send(question: string) {
    const text = question.trim();
    if (!text || busy || !connected || text.length > RIVER_LIMITS.messageChars) return;
    const messages = [...historyFor(session.items), { role: "user" as const, content: text }];
    riverSession.add(tenantId, userId, { role: "user", content: text });
    riverSession.setDraft(tenantId, userId, "");
    const controller = new AbortController();
    stop.current = controller; setBusy(true); setSlow(false);
    // Waiting is never cut short by a timer: after a while the page only says so and leaves the choice to stop with the person.
    const timer = window.setTimeout(() => setSlow(true), 45_000);
    try {
      const reply = await ask({ data: { tenantId, projectId, messages, ...(sharing && attachment ? { integrity: attachment.context, integrityConfirmed: true } : {}) }, signal: controller.signal });
      if (controller.signal.aborted) throw new Error("stopped");
      if (reply.ok) riverSession.add(tenantId, userId, { role: "assistant", content: reply.text, sources: reply.sources, truncated: reply.truncated, provider: reply.provider, ...(reply.library?.length ? { library: reply.library } : {}) });
      else { riverSession.add(tenantId, userId, { role: "problem", content: reply.message }); riverSession.setDraft(tenantId, userId, text); }
    } catch {
      riverSession.add(tenantId, userId, { role: "problem", content: controller.signal.aborted ? RIVER_FAILURE.stopped : RIVER_FAILURE.unavailable });
      riverSession.setDraft(tenantId, userId, text);
    } finally { window.clearTimeout(timer); stop.current = null; setBusy(false); setSlow(false); }
  }

  /** Looks the words up in the Library as this person. Local only: no AI is used and nothing is sent to a provider. */
  async function lookUp(question: string) {
    const text = question.trim();
    if (!text || busy || !libraryOn || text.length > RIVER_LIMITS.messageChars) return;
    setBusy(true);
    try {
      const found = await findLibrary({ data: { tenantId, query: text } });
      if (found.ok) { riverSession.add(tenantId, userId, { role: "library", content: found.query, library: found.extracts }); riverSession.setDraft(tenantId, userId, ""); }
      else riverSession.add(tenantId, userId, { role: "problem", content: found.message });
    } catch { riverSession.add(tenantId, userId, { role: "problem", content: "The Library couldn't be searched just now. Nothing was sent anywhere." }); }
    finally { setBusy(false); }
  }

  if (context.isLoading) return <p className="text-sm text-muted-foreground">Checking what you can use here…</p>;
  if (context.isError || !context.data) return (
    <div role="alert" className="max-w-xl rounded-lg border border-border bg-card p-5">
      <h2 className="font-display text-base font-bold text-foreground">River Couldn't Check Your Access</h2>
      <p className="mt-1.5 text-sm text-muted-foreground">Nothing was sent. Check your connection and try again.</p>
      <Button type="button" variant="outline" className="mt-4 h-11" onClick={() => void context.refetch()}>Try Again</Button>
    </div>
  );
  if (!context.data.ok) return (
    <div role="alert" className="max-w-xl rounded-lg border border-border bg-card p-5">
      <h2 className="font-display text-base font-bold text-foreground">{context.data.refusal === "project_unavailable" ? "This Project Isn't Available To You" : "River Isn't Available To You Here"}</h2>
      <p className="mt-1.5 text-sm text-muted-foreground">{context.data.message}</p>
      {context.data.refusal === "project_unavailable" ? <Button type="button" variant="outline" className="mt-4 h-11" onClick={() => onProject(null)}>Use River Without A Project</Button> : null}
    </div>
  );
  const v = context.data.view;
  const suggestions = (starters ?? riverSuggestions)({ project: !!v.project, integrity: sharing, library: libraryOn });

  return (
    <div className={compact ? "grid gap-4" : "grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]"}>
      <section aria-label="Conversation with River" className={`flex min-w-0 flex-col rounded-lg border border-border bg-card ${compact ? "order-1" : "order-2 lg:order-1"}`}>
        {!connected ? (
          <div role="status" className="m-4 mb-0 rounded-md border border-warning/40 bg-warning/10 p-3 text-sm text-foreground">
            <p className="font-semibold">AI not connected</p>
            <p className="mt-1 text-muted-foreground">River can't answer yet because no AI service has been switched on for it. Nothing you type is sent anywhere. You can still choose a project and see exactly what River would be given{libraryOn ? ", and use Find In Library, which needs no AI" : ""}.</p>
          </div>
        ) : null}
        <div role="log" aria-live="polite" aria-label="Messages" className={`${compact ? "min-h-[11rem]" : "min-h-[16rem]"} flex-1 space-y-4 p-4`}>
          {session.items.length === 0 ? (
            <div>
              <h2 className="font-display text-lg font-bold text-foreground">Hello, I'm River.</h2>
              <p className="mt-1 max-w-prose text-sm text-muted-foreground">I can read what you choose to show me from {businessName || "this business"} and help you make sense of it: a project's position in the register, or the findings of a programme integrity check you have run. I can't change anything, and I only know what is listed under Context.{libraryOn ? " Find In Library looks your words up in the current issued documents you may read." : ""}</p>
              <ul aria-label="Suggestions" className="mt-4 flex flex-wrap gap-2">
                {suggestions.map((s) => <li key={s}><Button type="button" variant="outline" className="h-auto min-h-11 whitespace-normal text-left" disabled={!connected || busy} onClick={() => void send(s)}>{s}</Button></li>)}
              </ul>
              {!v.project && !sharing ? <p className="mt-3 text-xs text-muted-foreground">Choose a project, or use Ask River from a completed PlanSure check, for more to ask about.</p> : null}
            </div>
          ) : session.items.map((it) => it.role === "user" ? (
            <div key={it.id} className="ml-auto w-fit max-w-[85%] rounded-lg bg-primary px-3.5 py-2.5 text-sm text-primary-foreground"><span className="sr-only">You: </span><p className="whitespace-pre-wrap break-words">{it.content}</p></div>
          ) : it.role === "library" ? (
            <article key={it.id} aria-label="Library extracts" className="max-w-[95%] rounded-lg border border-border bg-card px-3.5 py-3 text-sm text-foreground">
              <p className="flex items-center gap-1.5 font-display text-xs font-bold uppercase tracking-wide text-primary"><BookOpen className="size-3.5" aria-hidden /> From The Library</p>
              <p className="mt-1 text-xs text-muted-foreground">Looked for: {it.content}</p>
              {it.library?.length ? <ul className="mt-2 space-y-2">{it.library.map((e) => <Extract key={`${e.docId}:${e.section}`} e={e} tenantId={tenantId} />)}</ul>
                : <p className="mt-2">Nothing in the current issued documents you can read matches those words.</p>}
              <p className="mt-2 text-[11px] text-muted-foreground">Extracts copied from current issued revisions you may read. No AI was used and nothing was sent anywhere. Open the document for the full text.</p>
            </article>
          ) : it.role === "problem" ? (
            <p key={it.id} role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">{it.content}</p>
          ) : (
            <article key={it.id} aria-label="River's answer" className="max-w-[95%] rounded-lg border border-border bg-background px-3.5 py-3 text-sm text-foreground">
              <p className="font-display text-xs font-bold uppercase tracking-wide text-primary">River</p>
              <p className="mt-1 whitespace-pre-wrap break-words leading-relaxed">{it.content}</p>
              {it.truncated ? <p className="mt-2 text-xs text-warning-foreground">This answer reached its length limit and may be cut short.</p> : null}
              {it.sources?.length ? (
                <div className="mt-3 border-t border-border pt-2 text-xs">
                  <p className="text-muted-foreground">What River was given for this answer</p>
                  <ul className="mt-1 space-y-0.5">{it.sources.map((s) => <SourceLine key={s.ref} source={s} tenantId={tenantId} />)}</ul>
                </div>
              ) : null}
              {it.library?.some((e) => !e.externalOk) ? (
                <div className="mt-3 border-t border-border pt-2 text-xs">
                  <p className="text-muted-foreground">Also found for you, but not given to River's AI because of its classification</p>
                  <ul className="mt-1 space-y-2">{it.library.filter((e) => !e.externalOk).map((e) => <Extract key={`${e.docId}:${e.section}`} e={e} tenantId={tenantId} />)}</ul>
                </div>
              ) : null}
              <p className="mt-2 text-[11px] text-muted-foreground">A suggestion from an AI assistant{it.provider ? ` (${it.provider})` : ""}. Check it before relying on it; it is not acceptance of a programme.</p>
            </article>
          ))}
          {busy ? <p role="status" className="text-sm text-muted-foreground">{slow ? "River is taking longer than usual. You can keep waiting, or stop." : "River is reading the context and writing…"}</p> : null}
          <div ref={end} />
        </div>
        <form className="border-t border-border p-3" onSubmit={(e) => { e.preventDefault(); void (connected ? send(draft) : lookUp(draft)); }}>
          <label htmlFor="river-question" className="sr-only">Your Question For River</label>
          <Textarea id="river-question" rows={2} value={draft} maxLength={RIVER_LIMITS.messageChars + 200} disabled={(!connected && !libraryOn) || busy} placeholder={connected ? "Ask about the selected project or the findings you shared" : libraryOn ? "Type a few words to find in the Library" : "AI not connected"}
            onChange={(e) => riverSession.setDraft(tenantId, userId, e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void (connected ? send(draft) : lookUp(draft)); } }} />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {busy ? <Button type="button" variant="outline" className="h-11" onClick={() => stop.current?.abort()}><Square aria-hidden /> Stop</Button>
              : <Button type="submit" className="h-11" disabled={!connected || !draft.trim() || tooLong}><Send aria-hidden /> Send</Button>}
            {libraryOn ? <Button type="button" variant="outline" className="h-11" disabled={busy || !draft.trim() || tooLong} onClick={() => void lookUp(draft)}><LibraryBig aria-hidden /> Find In Library</Button> : null}
            <Button type="button" variant="outline" className="h-11" disabled={busy || (session.items.length === 0 && !draft)} onClick={() => riverSession.clearChat(tenantId, userId)}><Trash2 aria-hidden /> Clear Chat</Button>
            <p className={`min-w-0 flex-1 text-xs ${tooLong ? "text-destructive" : "text-muted-foreground"}`}>{tooLong ? `Shorten your question to ${RIVER_LIMITS.messageChars.toLocaleString("en-GB")} characters.` : "This conversation isn't saved. It is cleared when you sign out, switch business or reload."}</p>
          </div>
        </form>
      </section>

      <aside aria-label="Context" className={`min-w-0 space-y-4 ${compact ? "order-2" : "order-1 lg:order-2"}`}>
        <div className="rounded-lg border border-border bg-card p-4">
          <h2 className="font-display text-base font-bold text-foreground">Context</h2>
          <dl className="mt-2 space-y-2 text-sm">
            <div><dt className="text-xs text-muted-foreground">Business</dt><dd className="break-words font-medium text-foreground">{v.access.business}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Your Role</dt><dd className="text-foreground">{v.access.role}</dd></div>
          </dl>
          <label htmlFor="river-project" className="mt-3 block text-xs text-muted-foreground">Project</label>
          <Select value={projectId ?? NONE} onValueChange={(id) => onProject(id === NONE ? null : id)} disabled={busy}>
            <SelectTrigger id="river-project" className="mt-1 h-11 w-full min-w-0"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>No project selected</SelectItem>
              {v.projects.map((p) => <SelectItem key={p.id} value={p.id}>{p.reference} {p.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <p className="mt-1.5 text-xs text-muted-foreground">{v.projects.length === 0 ? "You have no projects to choose yet. River can still explain what you can access." : `Only the ${v.projects.length === 1 ? "project" : `${v.projects.length} projects`} you can open${v.access.projectListCut ? " (first 200 shown)" : ""}.`}</p>

          <h3 className="mt-4 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Sources River Is Given</h3>
          <ul className="mt-1.5 space-y-2 text-sm">
            <li className="flex min-w-0 items-start gap-2"><KeyRound className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden /><span className="min-w-0">Your access in this business</span></li>
            {libraryOn ? <li className="flex min-w-0 items-start gap-2"><LibraryBig className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden /><span className="min-w-0">Library: short extracts of current issued documents you may read
              <span className="block text-xs text-muted-foreground">Never drafts, earlier revisions, withdrawn documents or attached files. Confidential and Restricted text is shown to you only and never given to AI.</span></span></li> : null}
            {v.project ? (
              <li className="flex min-w-0 items-start gap-2"><Folder className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                <span className="min-w-0 break-words"><Link to="/t/$tenantId/projects/$projectId" params={{ tenantId, projectId: v.project.id }} className="font-medium text-primary underline-offset-4 hover:underline">{v.project.reference} {v.project.name}</Link>
                  <span className="block text-xs text-muted-foreground">{v.project.status}{v.project.stage ? ` · ${v.project.stage}` : " · no workflow recorded"}{v.project.onHold ? " · on hold" : ""}</span>
                  {v.project.nextAction ? <span className="block text-xs text-muted-foreground">Next: {v.project.nextAction}{v.project.nextActionDue ? ` (due ${v.project.nextActionDue.split("-").reverse().join("/")})` : ""}</span> : null}
                </span></li>
            ) : null}
            {attachment ? (
              <li className="rounded-md border border-border p-2.5">
                <div className="flex min-w-0 items-start gap-2"><FileCheck2 className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                  <span className="min-w-0 flex-1 break-words"><span className="font-medium text-foreground">Programme integrity findings</span>
                    <span className="block text-xs text-muted-foreground">{attachment.label} · score {attachment.context.payload.summary.score ?? "none"} · coverage {attachment.context.payload.summary.coverage ?? "none"}%{attachment.context.payload.summary.provisional ? " · provisional" : ""}</span>
                    <span className="block text-xs text-muted-foreground">From your check in this session. Unverified, and not a stored record.</span>
                  </span>
                  <Button type="button" variant="ghost" size="icon" className="size-9 shrink-0" aria-label="Remove programme integrity findings" disabled={busy} onClick={() => riverSession.detach(tenantId, userId)}><X aria-hidden /></Button>
                </div>
                {attachedElsewhere ? (
                  <div className="mt-2 text-xs text-warning-foreground"><p>These findings were labelled with a different project, so they are not shared.</p>
                    <Button type="button" variant="outline" className="mt-2 h-11" onClick={() => onProject(attachment.context.binding.projectId)}>Switch To That Project</Button></div>
                ) : !v.access.integrityAllowed || (v.project && !v.project.programmesOn) ? <p className="mt-2 text-xs text-warning-foreground">Not shared: Programmes isn't switched on for this business or project.</p>
                : attachment.confirmed ? <p className="mt-2 text-xs font-medium text-foreground">Shared with River for your questions in this conversation.</p> : (
                  <div className="mt-2"><p className="text-xs text-foreground"><strong>Not shared yet.</strong> Confirming sends the failed and unassessed checks, with up to 15 examples each, to River's AI service with your questions. The file itself is never sent, and the score can't be changed.</p>
                    <Button type="button" className="mt-2 h-11" disabled={!connected} onClick={() => riverSession.confirm(tenantId, userId)}>Share These Findings With River</Button>
                    {!connected ? <p className="mt-1.5 text-xs text-muted-foreground">Sharing is off until AI is connected.</p> : null}</div>
                )}
              </li>
            ) : null}
          </ul>
          {held ? (
            <p className="mt-4 border-t border-border pt-3 text-sm">
              <Link to="/t/$tenantId/integrity" params={{ tenantId }} search={held.projectId ? { project: held.projectId } : {}} className="inline-flex min-h-11 min-w-0 items-center gap-1.5 font-medium text-primary underline-offset-4 hover:underline"><ArrowLeft className="size-4 shrink-0" aria-hidden /><span className="min-w-0 break-words">Back to your programme check</span></Link>
              <span className="block text-xs text-muted-foreground">{held.name}. The result is still there, unchanged, until you reload or sign out.</span>
            </p>
          ) : null}
        </div>

        <details className="rounded-lg border border-border bg-card p-4 text-sm">
          <summary className="cursor-pointer font-display font-bold text-foreground">What River Can And Can't See</summary>
          <p className="mt-2 text-muted-foreground">River reads only what is listed under Context, checked again on the server against your own access each time you ask. Areas switched on here: {v.access.modulesOn.join(", ") || "none"}.</p>
          <p className="mt-2 font-medium text-foreground">Never given to River in this version, for anyone:</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-muted-foreground">{RIVER_NEVER_SEES.map((x) => <li key={x}>{x}</li>)}</ul>
          {attachment ? <><p className="mt-3 font-medium text-foreground">The findings {attachment.confirmed ? "being shared" : "that would be shared"}</p>
            <pre aria-label="Programme findings preview" tabIndex={0} className="mt-1 max-h-64 overflow-auto rounded-md border border-border bg-muted/40 p-2 text-[11px] text-foreground">{JSON.stringify(attachment.context.payload, null, 2)}</pre></> : null}
        </details>
        <p className="text-xs text-muted-foreground">River is an assistant. Its answers are suggestions and drafts, may be incomplete, and are not professional or contractual acceptance. River can't change, send or save anything.</p>
      </aside>
    </div>
  );
}
