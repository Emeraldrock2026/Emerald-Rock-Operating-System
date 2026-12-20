import { useMemo, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { FilePlus2, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { friendlyError } from "@/lib/db-errors";
import { canSeeOpportunities } from "@/lib/domain/navigation";
import { proposalChoices } from "@/lib/domain/opportunities";
import { opportunitiesQuery } from "@/lib/opportunities-data";
import { employeesQuery } from "@/lib/people";
import { clientsQuery } from "@/lib/projects-data";
import { proposalDraftIdsQuery } from "@/lib/proposals-data";
import { useTenant } from "@/lib/use-tenant";
import { OpportunityFormDialog, type Lookups } from "./opportunity-dialogs";
import { StageBadge } from "./parts";

/**
 * The "Create proposal" shortcut. Pressing it only opens a chooser: nothing is saved until the person saves a new opportunity
 * or saves a draft in the proposal screen. It is shown only to people who may use Opportunities; the database checks again.
 */
export function CreateProposalButton({ clientId, clientActive = true, variant = "default", size = "default" }: { clientId?: string; clientActive?: boolean; variant?: "default" | "outline"; size?: "default" | "sm" }) {
  const { tenantId, ctx } = useTenant();
  const [open, setOpen] = useState(false);
  if (!canSeeOpportunities(ctx.access)) return null;
  return (
    <>
      <Button variant={variant} size={size} onClick={() => setOpen(true)}><FilePlus2 className="size-4" aria-hidden />Create proposal</Button>
      {open ? <CreateProposalDialog tenantId={tenantId} {...(clientId ? { clientId, clientActive } : {})} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function CreateProposalDialog({ tenantId, clientId, clientActive = true, onClose }: { tenantId: string; clientId?: string; clientActive?: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const opps = useQuery(opportunitiesQuery(tenantId));
  const drafts = useQuery(proposalDraftIdsQuery(tenantId));
  const clients = useQuery(clientsQuery(tenantId));
  const people = useQuery(employeesQuery(tenantId));
  const [adding, setAdding] = useState(false);
  const lookups: Lookups = useMemo(() => {
    const cs = clients.data ?? [], ps = people.data ?? [];
    return { clients: cs, people: ps, clientName: (id) => cs.find((c) => c.id === id)?.name ?? "Client", person: (id) => ps.find((p) => p.id === id)?.full_name ?? null };
  }, [clients.data, people.data]);
  const choices = useMemo(() => proposalChoices(opps.data ?? [], drafts.data ?? new Set<string>(), clientId), [opps.data, drafts.data, clientId]);
  const error = opps.error ?? drafts.error;

  if (adding) {
    return <OpportunityFormDialog tenantId={tenantId} existing={null} {...(clientId ? { defaultClient: clientId } : {})} lookups={lookups} submitLabel="Add and start proposal" onClose={() => setAdding(false)}
      onSaved={(id) => { onClose(); void navigate({ to: "/t/$tenantId/opportunities/$opportunityId/proposal", params: { tenantId, opportunityId: id } }); }} />;
  }
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Create proposal</DialogTitle>
          <DialogDescription>{clientId ? `Choose the open opportunity with ${lookups.clientName(clientId)} that the proposal is for, or start a new one.` : "Choose the open opportunity the proposal is for, or start a new one."} Nothing is saved until you save it yourself, and no project number is issued here.</DialogDescription>
        </DialogHeader>
        {error ? <p role="alert" className="text-sm text-destructive">{friendlyError(error)}</p>
          : opps.isPending || drafts.isPending ? <p className="text-sm text-muted-foreground">Loading open opportunities…</p>
          : choices.length ? (
            <ul aria-label="Open opportunities" className="divide-y divide-border rounded-lg border border-border">
              {choices.map(({ opportunity: o, hasDraft }) => (
                <li key={o.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 p-3">
                  <div className="min-w-0">
                    <p className="break-words font-semibold text-foreground">{o.title}</p>
                    <p className="break-words text-sm text-muted-foreground">{o.reference ? <span className="font-mono text-foreground">{o.reference} · </span> : null}{lookups.clientName(o.client_id)}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5"><StageBadge stage={o.stage} />{hasDraft ? <span className="text-xs font-medium text-foreground">Draft saved</span> : null}</div>
                  </div>
                  <Button asChild size="sm" variant={hasDraft ? "default" : "outline"}>
                    <Link to="/t/$tenantId/opportunities/$opportunityId/proposal" params={{ tenantId, opportunityId: o.id }} aria-label={`${hasDraft ? "Resume draft" : "Start proposal"}: ${o.title}`}>{hasDraft ? "Resume draft" : "Start proposal"}</Link>
                  </Button>
                </li>
              ))}
            </ul>
          ) : <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">{clientId ? "There are no open opportunities with this client yet." : "There are no open opportunities yet."} {clientActive ? "Start a new one to write its proposal." : "This client is inactive, so reactivate them before recording new work."}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          {clientActive ? <Button variant={choices.length ? "outline" : "default"} onClick={() => setAdding(true)}><Plus className="size-4" aria-hidden />Start a new opportunity</Button> : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
