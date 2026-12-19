import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Target } from "lucide-react";
import { formatDateGB } from "@/lib/domain/dates";
import { myBdItems } from "@/lib/domain/opportunities";
import { openFollowUpsQuery, opportunitiesQuery } from "@/lib/opportunities-data";
import { clientsQuery } from "@/lib/projects-data";
import { useTenant } from "@/lib/use-tenant";

/**
 * My Day: the signed-in person's own opportunity actions, tender deadlines and client follow-ups.
 * Rendered only for people who may open Opportunities; the database returns nothing to anyone else.
 */
export function MyBdCard({ today, employeeId }: { today: string; employeeId: string }) {
  const { tenantId } = useTenant();
  const opps = useQuery(opportunitiesQuery(tenantId));
  const followUps = useQuery(openFollowUpsQuery(tenantId));
  const items = opps.data && followUps.data ? myBdItems(opps.data, followUps.data, employeeId, today) : [];
  const clients = useQuery({ ...clientsQuery(tenantId), enabled: items.length > 0 });
  const failed = opps.error ?? followUps.error;
  return (
    <section aria-labelledby="my-bd" className="rounded-lg border border-border bg-card p-5 shadow-card">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 id="my-bd" className="font-display text-lg font-bold text-foreground">Opportunities: your actions</h2>
        <Link to="/t/$tenantId/opportunities" params={{ tenantId }} search={{ owner: employeeId }} className="shrink-0 text-sm font-medium text-primary underline-offset-4 hover:underline">Open pipeline</Link>
      </div>
      {failed ? <p role="alert" className="text-sm text-destructive">Your opportunity actions didn't load. Nothing has been changed.</p>
        : opps.isPending || followUps.isPending ? <p className="text-sm text-muted-foreground">Checking your opportunities…</p>
        : items.length === 0 ? <p className="text-sm text-muted-foreground">No opportunity actions, tender deadlines or follow-ups are assigned to you in the next 14 days.</p>
        : (
          <ul className="-mx-2 divide-y divide-border">
            {items.map((i) => (
              <li key={i.key}>
                <Link to="/t/$tenantId/opportunities" params={{ tenantId }} search={i.opportunity_id ? { stage: "all", open: i.opportunity_id } : { client: i.client_id, stage: "all" }}
                  className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-md px-2 py-2.5 text-sm hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring">
                  <Target className="size-4 text-muted-foreground" aria-hidden />
                  <span className="min-w-0">
                    <span className="block break-words text-foreground">{i.text}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {clients.data?.find((c) => c.id === i.client_id)?.name ?? "Client"} · <span className={i.overdue ? "font-semibold text-destructive" : ""}>{i.overdue ? "Overdue since" : "Due"} {formatDateGB(i.date)}</span>
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1 font-medium text-primary">Open <ArrowRight className="size-4" aria-hidden /></span>
                </Link>
              </li>
            ))}
          </ul>
        )}
    </section>
  );
}
