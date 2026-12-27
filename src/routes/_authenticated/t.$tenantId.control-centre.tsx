import { createFileRoute, Link } from "@tanstack/react-router";
import { PageHeader } from "@/components/app/page-header";
import { RiverControlCentre } from "@/components/river/control-centre";
import { Button } from "@/components/ui/button";
import { useRiverGate } from "@/lib/river-access-data";
import { useTenant } from "@/lib/use-tenant";
export const Route=createFileRoute("/_authenticated/t/$tenantId/control-centre")({
 head:()=>({meta:[{title:"Control Centre — Emerald Rock OS"},{name:"description",content:"Owner-only River access and readiness controls."},{property:"og:title",content:"Control Centre — Emerald Rock OS"},{property:"og:description",content:"Owner-only River access and readiness controls."},{property:"og:type",content:"website"},{name:"twitter:card",content:"summary"},{name:"robots",content:"noindex"}]}),component:Page,
});
function Page(){const {tenantId,user}=useTenant();const gate=useRiverGate(tenantId,user.id);
 if(gate.isPending)return <p>Checking Owner Access…</p>;
 if(!gate.data?.owner)return <div className="rounded-lg border border-border bg-card p-5 max-w-lg"><h1 className="font-semibold">Control Centre Unavailable</h1><p className="mt-2 text-sm">Only the verified business owner can use these controls. No owner identity is inferred from a name, email or admin role. The database change and verified owner setup require separate approval.</p><Button asChild variant="outline" className="mt-3"><Link to="/t/$tenantId" params={{tenantId}}>Back To Home</Link></Button></div>;
 return <><PageHeader title="Control Centre" description="Owner-only River access, emergency disable and readiness. AI stays off."/><Button asChild variant="outline" className="mb-4"><Link to="/t/$tenantId/river" params={{tenantId}}>Back To River</Link></Button><RiverControlCentre tenantId={tenantId}/></>;
}
