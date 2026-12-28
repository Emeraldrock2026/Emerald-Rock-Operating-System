import { Link } from "@tanstack/react-router";
import { Lightbulb, Waves } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import type { CribCard } from "@/lib/domain/crib-cards";
import { cn } from "@/lib/utils";

/**
 * The emerald lightbulb beside a heading. It opens a short crib card: how to use the page, the rules that matter,
 * related pages the person can already open and, where River is available to them, a way to ask it.
 */
export function CribButton({ card, tenantId, onAskRiver, className, tone = "page" }: {
  card: CribCard; tenantId: string; onAskRiver?: ((prompt: string | undefined) => void) | undefined; className?: string; tone?: "page" | "masthead";
}) {
  return (
    <Popover>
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
            <section aria-label="Rules">
              <h3 className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">Rules</h3>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-foreground">{card.rules.map((x) => <li key={x}>{x}</li>)}</ul>
            </section>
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
          </div>
          {onAskRiver ? (
            <div className="border-t border-border px-4 py-3">
              <Button type="button" variant="outline" className="h-10 w-full" onClick={() => onAskRiver(card.ask)}><Waves aria-hidden /> Ask River</Button>
              <p className="mt-1.5 text-xs text-muted-foreground">Opens River beside this page. Nothing is sent until you press Send.</p>
            </div>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  );
}
