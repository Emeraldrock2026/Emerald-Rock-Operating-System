import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { Bell, ChevronRight } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { Notification } from "@/lib/domain/notifications";
import { actionCentreItems } from "@/lib/domain/notifications";
import type { MyNotifications } from "@/lib/notifications-data";
import { cn } from "@/lib/utils";

const SHOWN = 8;
const ROW = "flex min-h-12 w-full items-center gap-2 px-4 py-2 text-left outline-hidden hover:bg-muted focus-visible:bg-muted";

/**
 * The bell. It lists what is really waiting, decisions first, and each line opens the place it is dealt with.
 * The number is the same count as My Day and the Notifications page; nothing is invented when there is nothing.
 */
export function ActionCentre({ tenantId, mine, approvals, buttonClass }: { tenantId: string; mine: MyNotifications; approvals: boolean; buttonClass: string }) {
  const [open, setOpen] = useState(false);
  const items = actionCentreItems(mine.list);
  const label = mine.count > 0 ? `Action Centre, ${mine.count} waiting` : "Action Centre";
  const close = () => setOpen(false);
  const body = (n: Notification) => (
    <>
      <span className="min-w-0 flex-1">
        <span className="block break-words text-sm font-medium text-foreground">{n.title}</span>
        <span className={cn("block break-words text-xs", n.urgency === "overdue" ? "text-destructive" : "text-muted-foreground")}>{n.detail}</span>
      </span>
      <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
    </>
  );
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" className={buttonClass} aria-label={label} title="Action Centre">
          <Bell className="size-[22px]" aria-hidden />
          {mine.count > 0 ? <span aria-hidden className="absolute right-0.5 top-0.5 min-w-[18px] rounded-full bg-sidebar-primary px-1 text-center text-[11px] font-bold leading-[18px] tabular-nums text-sidebar-primary-foreground">{mine.count}</span> : null}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" collisionPadding={8} className="w-[min(24rem,calc(100vw-1rem))] p-0">
        <section aria-label="Action Centre">
          <div className="border-b border-border px-4 py-3">
            <h2 className="font-display text-base font-bold text-foreground">Action Centre</h2>
            <p className="text-xs text-muted-foreground">{mine.loading ? "Checking what is waiting…" : items.length ? "Decisions waiting on you come first." : "Nothing is waiting for you."}</p>
          </div>
          {mine.failed.length ? <p role="alert" className="border-b border-border px-4 py-2 text-xs text-destructive">Couldn't check {mine.failed.join(", ")}. The rest is shown.</p> : null}
          {items.length ? (
            <ul className="max-h-[min(24rem,60vh)] divide-y divide-border overflow-y-auto">
              {items.slice(0, SHOWN).map((n) => (
                <li key={n.key}>
                  {n.link.to === "time" ? <Link to="/t/$tenantId/time" params={{ tenantId }} search={{ week: n.link.week }} className={ROW} onClick={close}>{body(n)}</Link>
                    : n.link.to === "space" ? <Link to="/t/$tenantId/people/me" params={{ tenantId }} search={{ section: n.link.section }} className={ROW} onClick={close}>{body(n)}</Link>
                    : n.link.to === "finance" ? <Link to="/t/$tenantId/finance" params={{ tenantId }} search={{ view: "dashboard", project: n.link.project }} className={ROW} onClick={close}>{body(n)}</Link>
                    : n.link.to === "library" ? <Link to="/t/$tenantId/library" params={{ tenantId }} search={{ tab: "approvals" }} className={ROW} onClick={close}>{body(n)}</Link>
                    : <Link to="/t/$tenantId/approvals" params={{ tenantId }} className={ROW} onClick={close}>{body(n)}</Link>}
                </li>
              ))}
            </ul>
          ) : null}
          <div className="border-t border-border px-4 py-2.5">
            {items.length > SHOWN ? <p className="mb-1.5 text-xs text-muted-foreground">And {items.length - SHOWN} more.</p> : null}
            <Link to="/t/$tenantId/approvals" params={{ tenantId }} onClick={close} className="inline-flex min-h-9 items-center text-sm font-medium text-primary underline-offset-4 outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-ring">
              {approvals ? "Open Notifications And Approvals" : "Open All Notifications"}
            </Link>
          </div>
        </section>
      </PopoverContent>
    </Popover>
  );
}
