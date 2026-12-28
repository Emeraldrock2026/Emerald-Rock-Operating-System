import { createFileRoute } from "@tanstack/react-router";
import { RequireModule } from "@/components/app/require-module";
import { PlanHome } from "@/components/plan/plan-home";
export const Route=createFileRoute("/_authenticated/t/$tenantId/plan/")({
 validateSearch:(s:Record<string,unknown>):{project?:string;proposal?:string}=>({...(typeof s["project"]==="string"?{project:s["project"]}:{}),...(typeof s["proposal"]==="string"?{proposal:s["proposal"]}:{})}),
 head:()=>({meta:[{title:"Plan — Emerald Rock OS"},{name:"description",content:"Create, save and print consultancy programmes and proposal appendices."},{property:"og:title",content:"Plan — Emerald Rock OS"},{property:"og:description",content:"Create, save and print consultancy programmes and proposal appendices."},{property:"og:type",content:"website"},{name:"twitter:card",content:"summary"}]}),
 component:()=>{const s=Route.useSearch();return <RequireModule module="clients_projects"><PlanHome {...(s.project?{initialProject:s.project}:{})} {...(s.proposal?{initialProposal:s.proposal}:{})}/></RequireModule>;},
});
