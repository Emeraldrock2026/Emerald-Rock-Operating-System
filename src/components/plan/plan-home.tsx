import { Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChartGantt, Copy, Download, MoreHorizontal, Plus, Search } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/app/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useTenant } from "@/lib/use-tenant";
import { friendlyError } from "@/lib/db-errors";
import { todayIn, formatTimestamp } from "@/lib/domain/dates";
import { emptyContent, nextRevision, rebase, toTemplate } from "@/lib/domain/plan/content";
import { archivePlan, createPlan, planKey, planListQuery, planQuery, renamePlan, type PlanSummary } from "@/lib/plan-data";
import { canSeeOpportunities } from "@/lib/domain/navigation";
import { planOptionsQuery } from "@/lib/plan-options";
import { buildPlanPdf, planFileName } from "@/lib/plan-pdf";
import { loadPlanFonts } from "@/lib/plan-fonts";
export function downloadBytes(bytes: Uint8Array, name: string) {
  const url=URL.createObjectURL(new Blob([bytes as BlobPart],{type:"application/pdf"}));
  const a=document.createElement("a"); a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
export function PlanHome({ initialProject, initialProposal }: { initialProject?: string; initialProposal?: string }) {
  const {tenantId,ctx,user}=useTenant();const qc=useQueryClient();const navigate=useNavigate();const zone=ctx.tenant?.timezone??"Europe/London",today=todayIn(zone);
  const list=useQuery(planListQuery(tenantId)); const [q,setQ]=useState("");const [archived,setArchived]=useState(false);const [creating,setCreating]=useState(!!initialProject||!!initialProposal); const [renaming,setRenaming]=useState<PlanSummary|null>(null);const [title,setTitle]=useState("");
  const again=()=>qc.invalidateQueries({queryKey:planKey(tenantId)});
  const action=useMutation({mutationFn:async (v:{type:"duplicate"|"archive"|"export";p:PlanSummary})=>{
    if(v.type==="archive")return archivePlan(tenantId,v.p.id,v.p.version,!v.p.archived_at);
    const p=await qc.fetchQuery(planQuery(tenantId,v.p.id,today));if(!p)throw new Error("PLAN_NOT_FOUND");
    if(v.type==="export"){const pdf=await buildPlanPdf(p.content,{fonts:await loadPlanFonts()});downloadBytes(pdf.bytes,planFileName(p.content,p.content.page));return null;}
    const c={...p.content,title:`${p.title} (copy)`.slice(0,200),revision:nextRevision(p.revision),issueDate:today};
    const id=await createPlan(tenantId,{requestId:crypto.randomUUID(),kind:p.kind,content:c,projectId:p.project_id,opportunityId:p.opportunity_id});
    await navigate({to:"/t/$tenantId/plan/$programmeId",params:{tenantId,programmeId:id}});return null;
  },onSuccess:()=>void again(),onError:e=>toast.error(friendlyError(e))});
  const rename=useMutation({mutationFn:()=>{if(!renaming)throw new Error("PLAN_NOT_FOUND");return renamePlan(tenantId,renaming.id,renaming.version,title.trim());},onSuccess:()=>{setRenaming(null);void again();},onError:e=>toast.error(friendlyError(e))});
  const data=list.data??[];const matches=(p:PlanSummary)=>[p.title,p.client,p.projectName,p.projectRef,p.revision].join(" ").toLowerCase().includes(q.toLowerCase());
  const programmes=data.filter(p=>p.kind==="programme"&&!!p.archived_at===archived&&matches(p)),templates=data.filter(p=>p.kind==="template"&&!!p.archived_at===archived&&matches(p));
  const canChange=(p:PlanSummary)=>p.created_by===user.id||ctx.access?.role==="owner_admin";
  const cards=(items:PlanSummary[],empty:string)=>items.length?<div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{items.map(p=><article key={p.id} className="group flex min-w-0 flex-col rounded-xl border border-border bg-card p-5">
    <div className="flex items-start gap-3"><span className="rounded-lg bg-primary/10 p-2.5 text-primary"><ChartGantt className="size-5"/></span><div className="min-w-0 flex-1"><Link className="block break-words font-display text-lg font-semibold text-foreground underline-offset-4 hover:underline" to="/t/$tenantId/plan/$programmeId" params={{tenantId,programmeId:p.id}}>{p.title}</Link><p className="mt-1 text-xs text-muted-foreground">Rev {p.revision} · {p.activities} {p.activities===1?"Activity":"Activities"}</p></div>
    <DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label={`Actions For ${p.title}`}><MoreHorizontal className="size-4"/></Button></DropdownMenuTrigger><DropdownMenuContent align="end">
      <DropdownMenuItem onSelect={()=>action.mutate({type:"duplicate",p})}><Copy className="size-4"/>Duplicate And Revise</DropdownMenuItem>
      {canChange(p)?<><DropdownMenuItem onSelect={()=>{setRenaming(p);setTitle(p.title);}}>Rename</DropdownMenuItem><DropdownMenuItem onSelect={()=>action.mutate({type:"archive",p})}>{p.archived_at?"Restore":"Archive"}</DropdownMenuItem></>:null}
      <DropdownMenuItem onSelect={()=>action.mutate({type:"export",p})}><Download className="size-4"/>Export PDF</DropdownMenuItem>
    </DropdownMenuContent></DropdownMenu></div>
    {p.client||p.projectName?<p className="mt-4 truncate text-sm text-muted-foreground">{[p.client,p.projectName].filter(Boolean).join(" · ")}</p>:<p className="mt-4 text-sm text-muted-foreground">{p.kind==="template"?"Reusable Programme Template":"Independent Programme"}</p>}
    <p className="mt-1 text-xs text-muted-foreground">{p.projectRef||"No Project Reference"}</p><p className="mt-5 border-t border-border pt-3 text-xs text-muted-foreground">Saved {formatTimestamp(p.updated_at,zone)}</p>
  </article>)}</div>:<div className="rounded-xl border border-dashed border-border p-8 text-sm text-muted-foreground">{empty}</div>;
  return <div className="mx-auto max-w-7xl pb-10"><PageHeader title="Plan" description="Professional programmes for proposals and consultancy work. Plan the activities, shape the timeline and make a programme sheet." actions={<Button onClick={()=>setCreating(true)}><Plus className="size-4"/>Create Programme</Button>}/>
    <div className="mb-8 flex flex-wrap items-center gap-3"><div className="relative min-w-0 flex-1 sm:max-w-lg"><Search className="absolute left-3 top-3 size-4 text-muted-foreground"/><Input className="pl-9" value={q} onChange={e=>setQ(e.target.value)} aria-label="Search Programmes" placeholder="Search title, client or project reference…"/></div><Button variant={archived?"secondary":"outline"} onClick={()=>setArchived(!archived)}>{archived?"Show Saved":"Show Archived"}</Button></div>
    {list.isPending?<p role="status" className="py-8 text-muted-foreground">Loading programmes…</p>:list.error?<p role="alert" className="rounded-lg border border-destructive/40 p-4 text-destructive">{friendlyError(list.error)} <Button variant="outline" onClick={()=>void list.refetch()}>Try Again</Button></p>:<>
      {!q&&!archived?<section className="mb-10" aria-label="Recent Programmes"><h2 className="mb-4 font-display text-xl font-semibold">Recent Programmes</h2>{cards(programmes.slice(0,3),"No programmes yet. Create your first one above.")}</section>:null}
      <section className="mb-10" aria-label="Saved Programmes"><h2 className="mb-4 font-display text-xl font-semibold">{archived?"Archived Programmes":"Saved Programmes"} <span className="ml-2 text-sm font-normal text-muted-foreground">{programmes.length}</span></h2>{cards(programmes,q?"No programmes match that search.":"Your programmes will be saved here, including independent ones and those linked to a project or proposal.")}</section>
      <section aria-label="Programme Templates"><h2 className="mb-4 font-display text-xl font-semibold">Programme Templates <span className="ml-2 text-sm font-normal text-muted-foreground">{templates.length}</span></h2>{cards(templates,"Save a programme as a template from its editor, then use it for your next commission.")}</section>
    </>}
    {creating?<CreateProgramme templates={data.filter(p=>p.kind==="template"&&!p.archived_at)} initialProject={initialProject??""} initialProposal={initialProposal??""} onClose={()=>setCreating(false)}/>:null}
    {renaming?<Dialog open onOpenChange={o=>{if(!o)setRenaming(null);}}><DialogContent><DialogHeader><DialogTitle>Rename Programme</DialogTitle><DialogDescription>This changes its name in Plan. Issued proposal copies are not changed.</DialogDescription></DialogHeader><Input aria-label="Programme Name" value={title} onChange={e=>setTitle(e.target.value)} maxLength={200}/><DialogFooter><Button variant="outline" onClick={()=>setRenaming(null)}>Cancel</Button><Button disabled={!title.trim()||rename.isPending} onClick={()=>rename.mutate()}>Save Name</Button></DialogFooter></DialogContent></Dialog>:null}
  </div>;
}
function CreateProgramme({templates,initialProject,initialProposal,onClose}:{templates:PlanSummary[];initialProject:string;initialProposal:string;onClose:()=>void}){
 const {tenantId,ctx}=useTenant();const qc=useQueryClient();const navigate=useNavigate();const today=todayIn(ctx.tenant?.timezone??"Europe/London");
 const options=useQuery(planOptionsQuery(tenantId,canSeeOpportunities(ctx.access))); const [title,setTitle]=useState("Programme"),[project,setProject]=useState(initialProject),[proposal,setProposal]=useState(initialProposal),[template,setTemplate]=useState(""),[start,setStart]=useState(today);
 const request=useRef(crypto.randomUUID());
 const run=useMutation({mutationFn:async()=>{
  let c=emptyContent(start);if(template){const t=await qc.fetchQuery(planQuery(tenantId,template,today));if(!t)throw new Error("PLAN_NOT_FOUND");c=rebase(toTemplate(t.content),start,today);}
  const p=options.data?.projects.find(p=>p.id===project),o=options.data?.proposals.find(o=>o.id===proposal);
  c={...c,title:title.trim(),issueDate:today,projectName:p?.name??o?.name??"",projectRef:p?.reference??o?.reference??"",client:p?.client??o?.client??""};
  const id=await createPlan(tenantId,{requestId:request.current,kind:"programme",content:c,projectId:project||null,opportunityId:proposal||null});
  await qc.invalidateQueries({queryKey:planKey(tenantId)});await navigate({to:"/t/$tenantId/plan/$programmeId",params:{tenantId,programmeId:id}});onClose();
 },onError:e=>toast.error(friendlyError(e))});
 const select=(label:string,value:string,set:(v:string)=>void,items:{id:string;name:string}[],none:string)=><label className="grid gap-1.5 text-sm font-medium">{label}<Select value={value||"none"} onValueChange={v=>set(v==="none"?"":v)}><SelectTrigger aria-label={label}><SelectValue/></SelectTrigger><SelectContent><SelectItem value="none">{none}</SelectItem>{items.map(p=><SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}</SelectContent></Select></label>;
 return <Dialog open onOpenChange={o=>{if(!o&&!run.isPending)onClose();}}><DialogContent className="max-h-[90dvh] overflow-y-auto"><form onSubmit={e=>{e.preventDefault();run.mutate();}} className="space-y-5"><DialogHeader><DialogTitle>Create Programme</DialogTitle><DialogDescription>Start with a blank programme or one of your templates. Project and proposal links are optional, and checked as you.</DialogDescription></DialogHeader>
 <label className="grid gap-1.5 text-sm font-medium">Programme Title<Input aria-label="Programme Title" value={title} onChange={e=>setTitle(e.target.value)} maxLength={200} required/></label>
 <label className="grid gap-1.5 text-sm font-medium">Programme Start<Input type="date" aria-label="Programme Start" value={start} onChange={e=>setStart(e.target.value)} required/></label>
 {select("Template",template,setTemplate,templates.map(t=>({id:t.id,name:t.title})),"Blank Programme")}
 {select("Link To Project",project,v=>{setProject(v);const p=options.data?.projects.find(p=>p.id===v);if(p?.start)setStart(p.start);},options.data?.projects??[],"Independent Programme")}
 {canSeeOpportunities(ctx.access)?select("Link To Proposal",proposal,setProposal,options.data?.proposals??[],"No Proposal Link"):null}
 {options.error?<p role="alert" className="text-sm text-destructive">Project and proposal choices could not be loaded. You can still make an independent programme.</p>:null}
 <DialogFooter><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={run.isPending||!title.trim()||!start}>{run.isPending?"Creating…":"Create Programme"}</Button></DialogFooter></form></DialogContent></Dialog>;
}
