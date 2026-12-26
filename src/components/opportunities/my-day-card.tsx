import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Target } from "lucide-react";
import { formatDateGB } from "@/lib/domain/dates";
import { myBdItems } from "@/lib/domain/opportunities";
import { openFollowUpsQuery, opportunitiesQuery } from "@/lib/opportunities-data";
import { clientsQuery } from "@/lib/projects-data";
import { overviewQuery } from "@/lib/commission-data";
import { currentAction, myWorkflowActions, stageShort } from "@/lib/domain/commission";
import { projectsQuery } from "@/lib/projects-data";
import { useTenant } from "@/lib/use-tenant";

/**
 * My Day: the signed-in person's own opportunity actions, tender deadlines and client follow-ups.
 * Rendered only for people who may open Opportunities; the database returns nothing to anyone else.
 */
export function MyBdCard({ today, employeeId }: { today: string; employeeId: string }) {
  const { tenantId } = useTenant();
  const opps = useQuery(opportunitiesQuery(tenantId));
  const followUps = useQuery(openFollowUpsQuery(tenantId));
  const workflow = useQuery(overviewQuery(tenantId));
  const projects = useQuery(projectsQuery(tenantId));
  const covered = new Set((workflow.data ?? []).map((w) => w.opportunity_id).filter(Boolean));
  const actions = myWorkflowActions(workflow.data ?? [], employeeId);
  const items = opps.data && followUps.data ? myBdItems(opps.data.filter((o) => !covered.has(o.id)), followUps.data, employeeId, today) : [];
  const clients = useQuery({ ...clientsQuery(tenantId), enabled: items.length > 0 });
  const failed = opps.error ?? followUps.error ?? workflow.error;
  return (
    <section aria-labelledby="my-bd" className="rounded-lg border border-border bg-card p-5 shadow-card">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 id="my-bd" className="font-display text-lg font-bold text-foreground">Projects: your actions</h2>
        <Link to="/t/$tenantId/opportunities" params={{ tenantId }} search={{ owner: employeeId }} className="shrink-0 text-sm font-medium text-primary underline-offset-4 hover:underline">Open Pipeline</Link>
      </div>
      {failed ? <p role="alert" className="text-sm text-destructive">Your opportunity actions didn't load. Nothing has been changed.</p>
        : opps.isPending || followUps.isPending ? <p className="text-sm text-muted-foreground">Checking your opportunities…</p>
        : items.length === 0 && actions.length === 0 ? <p className="text-sm text-muted-foreground">No opportunity actions, tender deadlines or follow-ups are assigned to you in the next 14 days.</p>
        : (
          <ul className="-mx-2 divide-y divide-border">
            {actions.map((a) => { const o = opps.data?.find((o) => o.id === a.opportunity_id), p = projects.data?.find((p) => p.id === a.project_id);
              const body = <><Target className="size-4" aria-hidden /><span className="min-w-0 break-words">{currentAction(a)}<span className="block text-xs text-muted-foreground">{p?.name ?? o?.title ?? "Commission"} · {stageShort(a.stage)} · {a.due ? `due ${formatDateGB(a.due)}` : "no due date"}</span></span><span className="text-primary">Open</span></>;
              const cls = "grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-md px-2 py-2.5 text-sm hover:bg-muted";
              return <li key={a.project_id ?? a.opportunity_id}>{a.project_id ? <Link className={cls} to="/t/$tenantId/projects/$projectId" params={{ tenantId, projectId: a.project_id }} search={{ tab: "workflow" }}>{body}</Link> : a.opportunity_id ? <Link className={cls} to="/t/$tenantId/opportunities/$opportunityId" params={{ tenantId, opportunityId: a.opportunity_id }}>{body}</Link> : null}</li>;
            })}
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

/** Assigned project actions for a person with no pipeline access: no enquiry reads. */
export function MyWorkflowCard({ today, employeeId }: { today: string; employeeId: string }) {
  const { tenantId } = useTenant();
  const q = useQuery(overviewQuery(tenantId));
  const actions = myWorkflowActions(q.data ?? [], employeeId).filter((a) => !!a.project_id);
  return <section aria-labelledby="my-workflow" className="rounded-lg border bg-card p-5 shadow-card">
    <h2 id="my-workflow" className="font-display text-xl font-semibold">My Workflow Actions</h2>
    {q.isLoading ? <p role="status" className="mt-3 text-sm">Loading your actions…</p> : q.error ? <p role="alert" className="mt-3 text-sm text-destructive">Unable to load your actions.</p> : !actions.length ? <p className="mt-3 text-sm text-muted-foreground">No project workflow actions assigned to you.</p> : <ul className="mt-4 space-y-3">{actions.map((a) => <li key={a.project_id} className="text-sm"><Link to="/t/$tenantId/projects/$projectId" params={{ tenantId, projectId: a.project_id! }} search={{ tab: "workflow" }} className="font-medium text-primary underline">{currentAction(a)}</Link><p className="text-xs text-muted-foreground">{stageShort(a.stage)} · You{a.due ? ` · Due ${formatDateGB(a.due)}${a.due < today ? " · Overdue" : ""}` : " · No due date"}{a.on_hold ? " · On hold" : ""}</p></li>)}</ul>}
  </section>;
}
