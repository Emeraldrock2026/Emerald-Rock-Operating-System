import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { friendlyError } from "@/lib/db-errors";
import type { RiverControlPerson, RiverScope } from "@/lib/domain/river/controls";
import { getRiverControl, setRiverGrant, setRiverSettings } from "@/lib/river-control.functions";
const CARD="rounded-lg border border-border bg-card p-5 space-y-3";
export function RiverControlCentre({tenantId}:{tenantId:string}) {
 const read=useServerFn(getRiverControl), save=useServerFn(setRiverSettings), qc=useQueryClient();
 const q=useQuery({queryKey:["tenant",tenantId,"river","control"],queryFn:()=>read({data:{tenantId}}),retry:false,staleTime:0});
 const view=q.data?.ok?q.data.view:null;
 const [draft,setDraft]=useState<{requests:string;input:string;output:string;budget:string}|null>(null);
 const s=view?.settings, d=draft??{requests:s?.request_limit?.toString()??"",input:s?.input_char_limit?.toString()??"",output:s?.output_token_limit?.toString()??"",budget:s?.requested_credit_budget?.toString()??""};
 const refresh=()=>void qc.invalidateQueries({queryKey:["tenant",tenantId,"river"]});
 const mutate=useMutation({mutationFn:(off:boolean)=>{
  if(!s) throw new Error("Control Centre isn't ready.");
  const n=(v:string)=>v.trim()?Number(v):null;
  return save({data:{tenantId,off,requests:n(d.requests),input:n(d.input),output:n(d.output),budget:n(d.budget),version:s.version}});
 },onSuccess:()=>{toast.success("River controls saved. AI remains off.");setDraft(null);},onError:e=>toast.error(friendlyError(e)),onSettled:refresh});
 if(q.isPending) return <p>Checking Control Centre Access…</p>;
 if(!view) return <div role="alert" className={CARD}><h2 className="font-semibold">Control Centre Unavailable</h2><p>{q.data?.ok===false?q.data.message:"Your owner access couldn't be checked. Nothing was saved."}</p><Button variant="outline" onClick={()=>void q.refetch()}>Try Again</Button></div>;
 return <div className="max-w-4xl space-y-4">
  <section className={CARD} aria-label="River Readiness"><h2 className="font-semibold">River Readiness</h2><p className="text-sm">Provider: <strong>Off</strong>. No AI requests are made. OpenAI is a future option, not connected.</p><p className="text-sm text-muted-foreground">Actual spend and savings are unavailable. No verified usage source or genuine provider credit ceiling is connected. A requested budget, request limit or output-token limit is not a provider-enforced credit ceiling, and cannot enable AI. Separate approval and verified controls are required.</p><Button disabled>Activate AI — Unavailable</Button></section>
  <section className={CARD} aria-label="River Emergency Disable"><h2 className="font-semibold">Emergency Disable</h2><p className="text-sm">{s?.emergency_off?"River access is disabled for everyone, including the owner. Control Centre remains open to the owner.":"River access follows verified ownership and explicit grants. The provider still stays off."}</p><Button variant={s?.emergency_off?"outline":"destructive"} disabled={mutate.isPending} onClick={()=>mutate.mutate(!s?.emergency_off)}>{s?.emergency_off?"Restore River Access":"Disable River Now"}</Button></section>
  <section className={CARD} aria-label="River Usage Controls"><h2 className="font-semibold">Usage Controls</h2><p className="text-sm text-muted-foreground">Blank means unapproved. These settings are preparation only: request usage is not metered yet and credit enforcement is unverified. AI calls remain refused.</p>
   <form className="space-y-3" onSubmit={e=>{e.preventDefault();mutate.mutate(s?.emergency_off??false);}} aria-label="River Usage Controls">
    <div className="grid gap-3 sm:grid-cols-2">{([
     ["requests","Monthly Request Limit",1,10000],["input","Maximum Input Characters",2000,150000],["output","Maximum Output Tokens",1,2500],["budget","Requested Monthly Credit Budget",0.01,1000000]
    ] as const).map(([key,label,min,max])=><div key={key} className="space-y-1.5"><Label htmlFor={`river-${key}`}>{label}</Label><Input id={`river-${key}`} type="number" min={min} max={max} step={key==="budget"?0.01:1} value={d[key]} onChange={e=>setDraft({...d,[key]:e.target.value})}/></div>)}</div>
    <Button disabled={mutate.isPending}>Save Controls</Button>
   </form>
  </section>
  <section className={CARD} aria-label="River Access Grants"><h2 className="font-semibold">Per-Person Access</h2><p className="text-sm text-muted-foreground">Only the verified owner has access by default. Other admins, directors, managers and employees need an explicit grant. Grants never widen project access and never include HR, payroll, finance, files or actions.</p>{view.people.length?view.people.map(p=><GrantRow key={`${p.userId}:${p.version}`} tenantId={tenantId} p={p} refresh={refresh}/>):<p className="text-sm">No other active members are available.</p>}</section>
  <section className={CARD} aria-label="River Control Audit"><h2 className="font-semibold">Control Audit</h2><p className="text-xs text-muted-foreground">Identifiers and action only; no questions, replies or programme excerpts are recorded.</p>{view.events.length?<ul className="text-xs space-y-2">{view.events.map((e,i)=><li key={i} className="break-all">{e.action} · {e.occurred_at} · {e.target_user_id??"Settings"}</li>)}</ul>:<p className="text-sm">No control changes recorded.</p>}</section>
 </div>;
}
function GrantRow({tenantId,p,refresh}:{tenantId:string;p:RiverControlPerson;refresh:()=>void}) {
 const save=useServerFn(setRiverGrant), [scopes,setScopes]=useState<RiverScope[]>(p.scopes);
 const mutation=useMutation({mutationFn:(ss:RiverScope[])=>save({data:{tenantId,userId:p.userId,scopes:ss,version:p.version}}),onSuccess:()=>toast.success("River access updated."),onError:e=>toast.error(friendlyError(e)),onSettled:refresh});
 return <div className="border-t border-border pt-3 space-y-2" aria-label={`River Access For ${p.label}`}><p className="font-medium break-words">{p.label} <span className="text-xs text-muted-foreground">({p.role})</span></p><div className="flex flex-wrap gap-3">{(["projects","integrity"] as const).map(s=><div key={s} className="flex items-center gap-2"><Checkbox id={`${p.userId}-${s}`} checked={scopes.includes(s)} onCheckedChange={on=>setScopes(on?[...scopes,s]:scopes.filter(x=>x!==s))}/><Label htmlFor={`${p.userId}-${s}`}>{s==="projects"?"Read-Only Projects":"Programme Integrity"}</Label></div>)}</div><div className="flex flex-wrap gap-2"><Button size="sm" disabled={mutation.isPending} onClick={()=>mutation.mutate(scopes)}>Save Access</Button>{p.scopes.length?<Button size="sm" variant="outline" disabled={mutation.isPending} onClick={()=>mutation.mutate([])}>Revoke Access</Button>:null}</div></div>;
}
