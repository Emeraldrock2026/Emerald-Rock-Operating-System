import { createFileRoute } from "@tanstack/react-router";
import { RequireModule } from "@/components/app/require-module";
import { PlanPage } from "@/components/plan/plan-editor";
export const Route=createFileRoute("/_authenticated/t/$tenantId/plan_/$programmeId")({
 head:()=>({meta:[{title:"Programme — Plan — Emerald Rock OS"},{name:"description",content:"Edit and print a saved consultancy programme."},{property:"og:title",content:"Programme — Plan — Emerald Rock OS"},{property:"og:description",content:"Edit and print a saved consultancy programme."},{property:"og:type",content:"website"},{name:"twitter:card",content:"summary"}]}),
 component:()=>{const {programmeId}=Route.useParams();return <RequireModule module="clients_projects"><PlanPage programmeId={programmeId}/></RequireModule>;},
});
