import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { FileText, Lightbulb, Pencil, Waves } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cribKeyFor, resetCribCard, saveCribCard } from "@/lib/crib-data";
import { friendlyError } from "@/lib/db-errors";
import { CRIB_LIMITS, cribDraft, cribStandard } from "@/lib/domain/crib-cards";
import { libraryOverviewQuery } from "@/lib/library-data";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import type { CribCard } from "@/lib/domain/crib-cards";
import { cn } from "@/lib/utils";

/**
 * The emerald lightbulb beside a heading. It opens a short crib card: how to use the page, the rules that matter,
 * related pages the person can already open and, where River is available to them, a way to ask it.
 */
export function CribButton({ card, tenantId, onAskRiver, className, tone = "page", canEdit = false, selected = null }: {
  card: CribCard; tenantId: string; onAskRiver?: ((prompt: string | undefined) => void) | undefined; className?: string; tone?: "page" | "masthead";
  /** Only decides whether the Edit button is drawn; the database refuses a save from anyone but an Owner/Admin. */
  canEdit?: boolean; selected?: string[] | null;
}) {
  const [open, setOpen] = useState(false), [editing, setEditing] = useState(false);
  return (
    <>
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" aria-label={`Guidance For ${card.title}`} title={`Guidance For ${card.title}`}
          className={cn("inline-flex size-10 shrink-0 items-center justify-center rounded-full border outline-hidden transition-colors focus-visible:ring-2",
            tone === "masthead" ? "border-sidebar-primary/60 bg-sidebar-primary/15 text-sidebar-ring hover:bg-sidebar-primary/30 focus-visible:ring-sidebar-ring" : "border-primary/40 bg-primary/10 text-primary hover:bg-primary/20 focus-visible:ring-ring", className)}>
          <Lightbulb className="size-5" strokeWidth={1.8} aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" collisionPadding={12} className="max-h-[min(34rem,80vh)] w-[min(24rem,calc(100vw-1.5rem))] overflow-y-auto p-0">
        <div role="group" aria-label={`Crib Card: ${card.title}`}>
          <div className="flex items-center gap-2 border-b border-border px-4 py-3">
            <Lightbulb className="size-4 shrink-0 text-primary" aria-hidden />
            <h2 className="font-display text-base font-bold text-foreground">{card.title}</h2>
          </div>
          <div className="space-y-3 px-4 py-3 text-sm">
            <section aria-label="How To">
              <h3 className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">How To</h3>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-foreground">{card.how.map((x) => <li key={x}>{x}</li>)}</ul>
            </section>
            {card.rules.length ? (
              <section aria-label="Rules">
                <h3 className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">Rules</h3>
                <ul className="mt-1 list-disc space-y-1 pl-5 text-foreground">{card.rules.map((x) => <li key={x}>{x}</li>)}</ul>
              </section>
            ) : null}
            {card.links.length ? (
              <section aria-label="Related Pages">
                <h3 className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">Related Pages</h3>
                <ul className="mt-1.5 flex flex-wrap gap-1.5">
                  {card.links.map((l) => (
                    <li key={l.label}>
                      {/* Addresses come from the person's own menu and tabs, so each one is a page they may already open. */}
                      <Link to={l.to as "/t/$tenantId"} params={{ tenantId }} search={(l.search ?? {}) as never}
                        className="inline-flex min-h-9 items-center rounded-full border border-border px-3 text-[13px] font-medium text-primary outline-hidden hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">{l.label}</Link>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            {card.documents.length ? (
              <section aria-label="Library Documents">
                <h3 className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">Library Documents</h3>
                <ul className="mt-1.5 space-y-1">
                  {card.documents.map((d) => (
                    <li key={d.id}>
                      {/* Always the current issued revision: the link names the document, never a particular revision. */}
                      <Link to="/t/$tenantId/library" params={{ tenantId }} search={{ doc: d.id } as never} onClick={() => setOpen(false)}
                        className="flex min-h-9 min-w-0 items-center gap-2 rounded-md px-1.5 text-[13px] font-medium text-primary outline-hidden hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
                        <FileText className="size-4 shrink-0" aria-hidden /><span className="min-w-0 break-words">{d.reference} {d.title} <span className="font-normal text-muted-foreground">Rev {String(d.revNo).padStart(2, "0")}</span></span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </div>
          {canEdit ? (
            <div className="border-t border-border px-4 py-3">
              <Button type="button" variant="ghost" className="h-10 w-full justify-start" onClick={() => { setOpen(false); setEditing(true); }}><Pencil aria-hidden /> Edit This Card</Button>
              <p className="mt-1 text-xs text-muted-foreground">{card.edited ? "This business's own wording. You can edit it or put the standard card back." : "Standard wording. Editing changes it for everyone in this business."}</p>
            </div>
          ) : null}
          {onAskRiver ? (
            <div className="border-t border-border px-4 py-3">
              <Button type="button" variant="outline" className="h-10 w-full" onClick={() => onAskRiver(card.ask)}><Waves aria-hidden /> Ask River</Button>
              <p className="mt-1.5 text-xs text-muted-foreground">Opens River beside this page. Nothing is sent until you press Send.</p>
            </div>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
    {canEdit && editing ? <CribEditor card={card} tenantId={tenantId} selected={selected} onClose={() => setEditing(false)} /> : null}
    </>
  );
}

/** Owner/Admin editing of one card for this business. Page links and the River question stay standard; only wording and linked documents change. */
function CribEditor({ card, tenantId, selected, onClose }: { card: CribCard; tenantId: string; selected: string[] | null; onClose: () => void }) {
  const qc = useQueryClient();
  const library = useQuery(libraryOverviewQuery(tenantId));
  // Only documents with a current issued revision can be linked; a draft-only or withdrawn one is never offered.
  const issued = (library.data?.documents ?? []).filter((d) => d.state === "active" && d.current);
  const [title, setTitle] = useState(card.title), [how, setHow] = useState(card.how.join("\n")), [rules, setRules] = useState(card.rules.join("\n"));
  const [docs, setDocs] = useState<string[]>(selected ?? card.documents.map((d) => d.id));
  const live = docs.filter((id) => issued.some((d) => d.id === id)), hidden = library.data ? docs.length - live.length : 0;
  const draft = cribDraft(title, how, rules, live);
  const done = () => { void qc.invalidateQueries({ queryKey: cribKeyFor(tenantId) }); onClose(); };
  const save = useMutation({
    mutationFn: async () => { if (!draft.ok) throw new Error(draft.problem); await saveCribCard(tenantId, card.key, draft.content, card.version); },
    onSuccess: () => { toast.success("Card saved for this business."); done(); }, onError: (e) => toast.error(friendlyError(e)),
  });
  const reset = useMutation({
    mutationFn: () => resetCribCard(tenantId, card.key),
    onSuccess: () => { toast.success("Standard card restored."); done(); }, onError: (e) => toast.error(friendlyError(e)),
  });
  const standard = cribStandard(card.key);
  const busy = save.isPending || reset.isPending;
  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Edit Card: {standard?.title ?? card.title}</DialogTitle>
          <DialogDescription>Shown to everyone in this business who can open this page. Keep it short; warnings and required instructions belong on the page itself.</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <div className="space-y-1.5"><Label htmlFor="crib-title">Title</Label><Input id="crib-title" value={title} maxLength={CRIB_LIMITS.title} onChange={(e) => setTitle(e.target.value)} /></div>
          <div className="space-y-1.5"><Label htmlFor="crib-how">How To</Label><Textarea id="crib-how" rows={4} value={how} onChange={(e) => setHow(e.target.value)} /><p className="text-xs text-muted-foreground">One line per point, up to {CRIB_LIMITS.lines}.</p></div>
          <div className="space-y-1.5"><Label htmlFor="crib-rules">Rules</Label><Textarea id="crib-rules" rows={4} value={rules} onChange={(e) => setRules(e.target.value)} /></div>
          <fieldset className="space-y-1.5">
            <legend className="text-sm font-medium">Library Documents</legend>
            <p className="text-xs text-muted-foreground">Each person sees a linked document only if they may already read it, and always its current issued revision.</p>
            {library.isPending ? <p className="text-sm text-muted-foreground">Loading the Library…</p>
              : library.isError ? <p role="alert" className="text-sm text-destructive">The Library couldn't be read, so links can't be changed just now.</p>
              : issued.length === 0 ? <p className="text-sm text-muted-foreground">No documents have been issued in the Library yet, so there is nothing to link.</p> : (
                <ul className="max-h-48 space-y-1 overflow-y-auto rounded-md border border-border p-2">
                  {issued.map((d) => (
                    <li key={d.id} className="flex min-h-9 items-center gap-2">
                      <Checkbox id={`crib-doc-${d.id}`} checked={docs.includes(d.id)} disabled={!docs.includes(d.id) && live.length >= CRIB_LIMITS.documents}
                        onCheckedChange={(on) => setDocs(on ? [...docs, d.id] : docs.filter((x) => x !== d.id))} />
                      <Label htmlFor={`crib-doc-${d.id}`} className="min-w-0 break-words font-normal">{d.reference} {d.title}</Label>
                    </li>
                  ))}
                </ul>
              )}
            {hidden > 0 ? <p className="text-xs text-warning-foreground">{hidden} linked {hidden === 1 ? "document is" : "documents are"} no longer issued and already hidden from everyone. Saving removes {hidden === 1 ? "it" : "them"} from this card.</p> : null}
          </fieldset>
          {!draft.ok ? <p role="alert" className="text-sm text-destructive">{draft.problem}</p> : null}
          <DialogFooter className="gap-2 sm:justify-between">
            {card.edited ? <Button type="button" variant="outline" className="h-11" disabled={busy} onClick={() => reset.mutate()}>Reset To Standard</Button> : <span />}
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="ghost" className="h-11" disabled={busy} onClick={onClose}>Cancel</Button>
              <Button type="submit" className="h-11" disabled={busy || !draft.ok || library.isPending}>Save Card</Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
