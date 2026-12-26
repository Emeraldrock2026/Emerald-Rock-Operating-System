import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { launchPrefillQuery } from "@/lib/commission-data";
import { stageNo } from "@/lib/domain/commission";
import { projectTeamQuery } from "@/lib/project-setup-data";
import { myEmployeeQuery } from "@/lib/time-data";
import { useTenant } from "@/lib/use-tenant";
import { BenchmarkCard, CloseoutPanel, DeliveryChanges, LaunchPackPanel, type TeamPerson } from "./stage-panels";
import { CommissionWorkflow } from "./workflow";

interface Props {
  projectId: string; project: { scope: string; start_date: string | null; planned_finish_date: string | null }; canManage: boolean; people: { id: string; full_name: string; active?: boolean }[];
  budgetHours: number | null; keep: { from?: string }; onTab: (tab: string) => void; tabs: ReadonlySet<string>;
}

/**
 * The project's part of the commission workflow: mobilisation (launch pack and acknowledgements), delivery controls, close-out and the archive.
 * People who are not directors see only these stages, and only for projects they are assigned to.
 */
export function ProjectWorkflow({ projectId, project, canManage, people, budgetHours, keep, onTab, tabs }: Props) {
  const { tenantId, user, ctx } = useTenant();
  const accepted = useQuery(launchPrefillQuery(tenantId, projectId, canManage));
  const team = useQuery(projectTeamQuery(tenantId, projectId));
  const me = useQuery(myEmployeeQuery(tenantId, user.id));
  const timezone = ctx.tenant?.timezone ?? "Europe/London";
  const members: TeamPerson[] = (team.data ?? []).map((t) => ({ employee_id: t.employee_id, name: (t.employees as unknown as { full_name?: string } | null)?.full_name ?? "Team member" }));
  const names = people.length ? people : members.map((m) => ({ id: m.employee_id, full_name: m.name }));
  return (
    <CommissionWorkflow target={{ projectId }} stageActions={{
      delivery: <>
        {tabs.has("programmes") ? <Button size="sm" variant="outline" onClick={() => onTab("programmes")}>Programme Register</Button> : null}
        {tabs.has("changes") ? <Button size="sm" variant="outline" onClick={() => onTab("changes")}>Change Register</Button> : null}
        {tabs.has("financials") ? <Button size="sm" variant="outline" onClick={() => onTab("financials")}>Fees And Variations</Button> : null}
      </>,
    }}>
      {(s) => (
        <div className="mt-4 space-y-4">
          {s.pipeline && s.opportunity_id ? <p className="text-sm text-muted-foreground">This project came from an enquiry. <Link className="text-primary underline underline-offset-4" to="/t/$tenantId/opportunities/$opportunityId" params={{ tenantId, opportunityId: s.opportunity_id }} search={keep}>Open the enquiry</Link> for its onboarding, proposal and appointment.</p> : null}
          {stageNo(s.stage) >= 3 ? <LaunchPackPanel tenantId={tenantId} projectId={projectId} canManage={canManage} readOnly={s.stage === "archive"} team={members} me={me.data?.id ?? null} timezone={timezone}
            prefill={{ scope: project.scope, start: project.start_date ?? "", finish: project.planned_finish_date ?? "", budget_qty: budgetHours === null ? null : Math.round(budgetHours * 100), ...accepted.data }} /> : null}
          {stageNo(s.stage) >= 5 && s.pipeline ? (
            <><BenchmarkCard tenantId={tenantId} projectId={projectId} title="Hours And Fee Against Budget" />
              <DeliveryChanges tenantId={tenantId} projectId={projectId} />
              <p className="text-sm text-muted-foreground">Raise a variation before doing work outside the agreed scope or beyond the hours: record the reason, extra hours and programme effect under Fees and variations, where approval updates the budget.</p></>
          ) : null}
          {stageNo(s.stage) >= 6 ? <CloseoutPanel tenantId={tenantId} projectId={projectId} canManage={canManage} pipeline={s.pipeline} people={names} me={me.data?.id ?? null} /> : null}
        </div>
      )}
    </CommissionWorkflow>
  );
}
