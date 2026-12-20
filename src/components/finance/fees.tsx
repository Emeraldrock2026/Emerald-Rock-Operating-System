import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { StatusBadge } from "@/components/app/status-badge";
import { FeeManagement } from "@/components/fees/fee-management";
import { friendlyError } from "@/lib/db-errors";
import { basisLabel, CAP_LABEL, feeSummary } from "@/lib/domain/fees";
import { gbp } from "@/lib/domain/invoice-money";
import { feePositionsQuery } from "@/lib/fee-data";
import { projectsListQuery } from "@/lib/fee-projects";
import { useTenant } from "@/lib/use-tenant";
import { HEAD } from "./cash-parts";

const SELECT = "h-9 w-full rounded-md border border-input bg-background px-2 text-sm text-foreground sm:max-w-md";
const money = (n: number | null) => (n == null ? "Not set" : gbp(n));

/** Every project under fee management with its position, and the full fee panel for the one chosen. Any project can be opted in from here. */
export function Fees() {
  const { tenantId } = useTenant();
  const positions = useQuery(feePositionsQuery(tenantId));
  const projects = useQuery(projectsListQuery(tenantId));
  const [project, setProject] = useState("");
  const managed = new Set((positions.data ?? []).map((p) => p.project_id));
  return (
    <div className="space-y-6">
      <section aria-label="Projects under fee management" className="rounded-lg border bg-card p-4 sm:p-5">
        <h3 className={HEAD}>Projects under fee management</h3>
        {positions.error ? <p className="mt-2 text-sm text-destructive">{friendlyError(positions.error)}</p> : positions.isLoading ? <p className="mt-2 text-sm text-muted-foreground">Loading…</p> : !positions.data?.length ? (
          <p className="mt-2 text-sm text-muted-foreground">No project is under fee management yet. Choose a project below to record its original agreement. Projects you leave alone keep working as before.</p>
        ) : (
          <ul className="mt-2 divide-y">
            {positions.data.map((p) => {
              const s = feeSummary(p);
              if (!s || !p.agreement) return null;
              const worst = s.warnings.find((w) => w.level !== "info");
              return (
                <li key={p.project_id}>
                  <button type="button" onClick={() => setProject(p.project_id)} aria-pressed={project === p.project_id} className={`grid w-full grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 rounded-md px-2 py-3 text-left text-sm hover:bg-muted ${project === p.project_id ? "bg-muted" : ""}`}>
                    <span className="min-w-0"><span className="block truncate font-medium text-foreground">{p.reference} {p.name}</span><span className="block truncate text-xs text-muted-foreground">{p.client_name ?? "No client"} · {basisLabel(p.agreement.basis)}</span></span>
                    <StatusBadge tone={s.capStatus === "reached" ? "off" : s.capStatus === "near" ? "paused" : s.capStatus === "within" ? "ok" : "pending"}>{CAP_LABEL[s.capStatus]}</StatusBadge>
                    <span className="col-span-2 text-xs tabular-nums text-muted-foreground">Original {money(s.originalFee)} · revised {money(s.revisedFee)} · on drafts {money(s.drafted)} · left {money(s.remainingFee)}{s.pendingCount ? ` · ${s.pendingCount} pending (${gbp(s.pendingFee)})` : ""}</span>
                    {worst ? <span className="col-span-2 text-xs text-warning-foreground">{worst.text}</span> : null}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <section aria-label="Choose a project" className="space-y-2">
        <label htmlFor="fee-project" className="text-sm font-medium">Project</label>
        <select id="fee-project" className={SELECT} value={project} onChange={(e) => setProject(e.target.value)}>
          <option value="">Choose a project…</option>
          {(projects.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.reference} {p.name}{managed.has(p.id) ? "" : " (not under fee management)"}</option>)}
        </select>
        {projects.error ? <p className="text-sm text-destructive">{friendlyError(projects.error)}</p> : null}
      </section>
      {project ? <FeeManagement key={project} tenantId={tenantId} projectId={project} canEdit finance /> : null}
    </div>
  );
}
