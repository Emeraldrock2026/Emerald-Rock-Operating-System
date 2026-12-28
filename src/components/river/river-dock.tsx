import { Link } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { ExternalLink, Waves } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { RiverChat } from "./river-chat";
import { riverStarters } from "@/lib/domain/river/context";
import { riverPanel, useRiverPanelOpen } from "@/lib/river-panel";
import { cn } from "@/lib/utils";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/** The project a page is about, read from its address; the server still decides whether River may use it. */
export function projectFromPath(path: string): string | null {
  const [first, second] = path.split("/").filter(Boolean);
  return first === "projects" && second && UUID.test(second) ? second : null;
}

/**
 * River beside the page: a small floating button that opens the same read-only conversation in a side panel.
 * The page underneath stays mounted, so nothing typed into it is lost. Shown only to people River's own gate allows,
 * and not on River's full page. Every question goes through the same server checks as the full page.
 */
export function RiverDock({ tenantId, userId, businessName, path, area }: { tenantId: string; userId: string; businessName: string; path: string; area: string }) {
  const open = useRiverPanelOpen();
  const button = useRef<HTMLButtonElement>(null);
  const here = projectFromPath(path);
  const [projectId, setProjectId] = useState<string | null>(here);
  // Each time the panel opens, it starts from the project on show; the person can still change it inside the panel.
  useEffect(() => { if (open) setProjectId(here); }, [open, here]);
  // A panel left open never follows the person to another business or the full page.
  useEffect(() => () => riverPanel.close(), [tenantId, userId]);
  const starters = useCallback((i: { project: boolean; integrity: boolean; library?: boolean }) => riverStarters({ ...i, area }), [area]);
  const onFullPage = area === "river";
  useEffect(() => { if (onFullPage) riverPanel.close(); }, [onFullPage]);
  if (onFullPage) return null;
  return (
    <>
      <button ref={button} type="button" aria-label="Open River" title="Open River" aria-haspopup="dialog" aria-expanded={open} onClick={() => riverPanel.open()}
        className={cn("fixed bottom-4 right-4 z-30 inline-flex size-12 items-center justify-center rounded-full border border-primary/30 bg-primary text-primary-foreground shadow-lg outline-hidden transition-transform hover:scale-105 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 lg:bottom-6 lg:right-[5.75rem] print:hidden")}>
        <Waves className="size-6" strokeWidth={1.8} aria-hidden />
      </button>
      <Sheet open={open} onOpenChange={riverPanel.set}>
        <SheetContent side="right" onCloseAutoFocus={(e) => { e.preventDefault(); button.current?.focus(); }} className="flex w-full max-w-full flex-col gap-0 overflow-y-auto p-0 sm:max-w-xl">
          <SheetHeader className="border-b border-border px-4 py-3 pr-12 text-left">
            <SheetTitle className="flex items-center gap-2 font-display text-lg font-bold"><Waves className="size-5 text-primary" aria-hidden /> River</SheetTitle>
            <SheetDescription>A read-only assistant. It suggests and drafts; it never changes anything. This page stays as you left it.</SheetDescription>
            <Link to="/t/$tenantId/river" params={{ tenantId }} search={projectId ? { project: projectId } : {}} onClick={() => riverPanel.close()}
              className="inline-flex min-h-9 w-fit items-center gap-1.5 text-sm font-medium text-primary underline-offset-4 outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-ring"><ExternalLink className="size-4" aria-hidden /> Open River As A Full Page</Link>
          </SheetHeader>
          <div className="min-w-0 flex-1 p-4">
            {open ? <RiverChat compact tenantId={tenantId} userId={userId} businessName={businessName} projectId={projectId} onProject={setProjectId} starters={starters} /> : null}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
