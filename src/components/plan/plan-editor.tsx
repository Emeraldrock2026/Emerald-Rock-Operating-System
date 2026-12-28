import { Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, ChartGantt, Check, Copy, Download, Eye, FilePlus, Link2, Plus, Redo2, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/app/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useTenant } from "@/lib/use-tenant";
import { todayIn } from "@/lib/domain/dates";
import { fromDay, isDateOnly, englandWalesBankHolidays } from "@/lib/domain/plan/calendar";
import { COLUMN_LABEL, legendOf, nextRevision, PLAN_COLUMNS, readContent, scheduleOf, shortDate, toTemplate, type PlanContent, type PlanColumn } from "@/lib/domain/plan/content";
import { push, redo, startHistory, undo } from "@/lib/domain/plan/history";
import { addAfter, newActivity } from "@/lib/domain/plan/ops";
import { MAX_ACTIVITIES } from "@/lib/domain/plan/schedule";
import { canSeeOpportunities } from "@/lib/domain/navigation";
import { friendlyError } from "@/lib/db-errors";
import { archivePlan, attachAppendix, createPlan, linkPlan, planAppendixQuery, planKey, planQuery, type PlanRecord } from "@/lib/plan-data";
import { planOptionsQuery } from "@/lib/plan-options";
import { usePlanAutosave } from "@/lib/use-plan-autosave";
import { buildPlanPdf, planFileName, sha256Hex, type PlanPdf } from "@/lib/plan-pdf";
import { loadPlanFonts } from "@/lib/plan-fonts";
import { PdfPreview } from "./pdf-preview";
import { ActivityGrid } from "./activity-grid";
import { downloadBytes } from "./plan-home";

export function PlanPage({programmeId}:{programmeId:string}){
 const {tenantId,ctx}=useTenant();const today=todayIn(ctx.tenant?.timezone??"Europe/London");const q=useQuery({...planQuery(tenantId,programmeId,today),refetchOnWindowFocus:false,refetchOnReconnect:false});
 if(q.isPending)return <p role="status" className="p-8 text-muted-foreground">Loading programme…</p>;
 if(q.error)return <div className="rounded-lg border border-destructive/40 p-6"><p role="alert">{friendlyError(q.error)}</p><Button variant="outline" onClick={()=>void q.refetch()}>Try Again</Button></div>;
 if(!q.data)return <div className="rounded-xl border border-border p-8"><h1 className="font-display text-2xl font-semibold">Programme Not Available</h1><p className="mt-2 text-muted-foreground">It may have been removed, or it isn't shared with you.</p><Button asChild className="mt-4"><Link to="/t/$tenantId/plan" params={{tenantId}}>Back To Plan</Link></Button></div>;
 return <Editor key={`${q.data.id}:${q.data.version}`} record={q.data} reload={()=>q.refetch()}/>;
}
function Editor({record:r,reload}:{record:PlanRecord;reload:()=>unknown}){
 const {tenantId,ctx,user}=useTenant();const qc=useQueryClient();const navigate=useNavigate();const today=todayIn(ctx.tenant?.timezone??"Europe/London");
 const [history,setHistory]=useState(()=>startHistory(r.content)),[selected,setSelected]=useState<string|null>(null),[settings,setSettings]=useState(false),[links,setLinks]=useState(false),[preview,setPreview]=useState(false);
 const c=history.present;const canChange=(r.created_by===user.id||ctx.access?.role==="owner_admin")&&!r.archived_at;
 const saved=useCallback(()=>{void qc.invalidateQueries({queryKey:[...planKey(tenantId),"list"]});},[qc,tenantId]);
 const auto=usePlanAutosave(tenantId,r,c,canChange,saved);
 const change=useCallback((next:PlanContent,tag?:string)=>{if(canChange)setHistory(h=>push(h,next,tag??null));},[canChange]);
 const undoIt=()=>setHistory(h=>undo(h)),redoIt=()=>setHistory(h=>redo(h));
 useEffect(()=>{const key=(e:KeyboardEvent)=>{if(!canChange||!(e.ctrlKey||e.metaKey))return;const target=e.target as HTMLElement; if(target.tagName==="INPUT"||target.tagName==="TEXTAREA"||target.isContentEditable)return;
  if(e.key.toLowerCase()==="z"){e.preventDefault();setHistory(h=>e.shiftKey?redo(h):undo(h));}else if(e.key.toLowerCase()==="y"){e.preventDefault();setHistory(h=>redo(h));}};window.addEventListener("keydown",key);return()=>window.removeEventListener("keydown",key);},[canChange]);
 const schedule=useMemo(()=>scheduleOf(c),[c.activities,c.calendar]);
 const [built,setBuilt]=useState<{content:PlanContent;pdf:PlanPdf}|null>(null),[pdfError,setPdfError]=useState(""),[pdfBusy,setPdfBusy]=useState(false);
 const pdf = built?.content === c ? built.pdf : null;
 useEffect(()=>{let alive=true;setPdfBusy(true);setPdfError("");void (async()=>{try{const p=await buildPlanPdf(c,{fonts:await loadPlanFonts()});if(alive){setBuilt({content:c,pdf:p});setPdfError("");}}catch(e){if(alive)setPdfError(e instanceof Error?e.message:"The PDF could not be built.");}finally{if(alive)setPdfBusy(false);}})();return()=>{alive=false;};},[c]);
 const pdfUrl=useMemo(()=>pdf?URL.createObjectURL(new Blob([pdf.bytes as BlobPart],{type:"application/pdf"})):null,[pdf]);
 useEffect(()=>()=>{if(pdfUrl)URL.revokeObjectURL(pdfUrl);},[pdfUrl]);
 const freshPdf=async()=>buildPlanPdf(c,{fonts:await loadPlanFonts()});
 const exportPdf=useMutation({mutationFn:async()=>{const p=await freshPdf();downloadBytes(p.bytes,planFileName(c,c.page));},onError:e=>toast.error(friendlyError(e))});
 const copy=useMutation({mutationFn:async(kind:"programme"|"template")=>{
  if(auto.dirty())await auto.flush();const content=kind==="template"?{...toTemplate(c),title:`${c.title} Template`.slice(0,200)}:{...c,title:`${c.title} (copy)`.slice(0,200),revision:nextRevision(c.revision),issueDate:today};
  const id=await createPlan(tenantId,{requestId:crypto.randomUUID(),kind,content,projectId:kind==="template"?null:r.project_id,opportunityId:kind==="template"?null:r.opportunity_id});
  await qc.invalidateQueries({queryKey:planKey(tenantId)});await navigate({to:"/t/$tenantId/plan/$programmeId",params:{tenantId,programmeId:id}});
 },onError:e=>toast.error(friendlyError(e))});
 const attach=useMutation({mutationFn:async()=>{const version=await auto.flush();const p=await freshPdf();if(!r.opportunity_id)throw new Error("PLAN_NOT_LINKED");await attachAppendix(tenantId,{programmeId:r.id,opportunityId:r.opportunity_id,version,pdf:p.bytes,sha256:await sha256Hex(p.bytes),pages:p.pages,page:p.page});},onSuccess:()=>{toast.success("Programme PDF attached to the proposal. Issued copies are unchanged.");void qc.invalidateQueries({queryKey:planKey(tenantId)});},onError:e=>toast.error(friendlyError(e))});
 const appendix=useQuery({...planAppendixQuery(tenantId,r.opportunity_id??""),enabled:!!r.opportunity_id&&canSeeOpportunities(ctx.access)});
 const restore=useMutation({mutationFn:()=>archivePlan(tenantId,r.id,r.version,false),onSuccess:()=>void reload(),onError:e=>toast.error(friendlyError(e))});
 const leave=async()=>{if(auto.dirty())try{await auto.flush();}catch{toast.error("Your changes are not saved. Try Again or load the latest copy before leaving.");return;}await navigate({to:"/t/$tenantId/plan",params:{tenantId}});};
 const add=(kind:"task"|"summary"|"milestone")=>{const i=c.activities.findIndex(a=>a.id===selected);const id=crypto.randomUUID();change({...c,activities:addAfter(c.activities,i<0?null:i,newActivity(id,c.start,{kind,duration:kind==="task"?5:0}))});setSelected(id);};
 const field=(label:string,key:"title"|"projectName"|"projectRef"|"client"|"revision"|"issueDate"|"start",type="text")=><label className="grid min-w-0 gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{label}<Input type={type} aria-label={label} value={c[key]} maxLength={key==="revision"?12:key==="projectRef"?60:200} disabled={!canChange} onChange={e=>{if(type==="date"&&!isDateOnly(e.target.value))return;const v=e.target.value;if(key==="revision"&&!/^[A-Za-z0-9.\-]{0,12}$/.test(v))return;change({...c,[key]:v},key);}} className="h-10 bg-card font-sans text-sm font-normal normal-case tracking-normal"/></label>;
 return <div className="min-w-0 pb-8">
  <PageHeader title={r.kind==="template"?"Programme Template":"Programme"} description={r.archived_at?"Archived programme — restore it to make changes.":canChange?"Shape the activities and timeline. Every change is saved to this business; final proposal copies never change.":"Shared programme — you can read and export it. Only its author or an Owner/Admin can make changes."} breadcrumb={<button onClick={()=>void leave()} className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-3.5"/>Plan</button>} actions={<><Button variant="outline" onClick={()=>copy.mutate("programme")} disabled={copy.isPending}><Copy className="size-4"/>Duplicate And Revise</Button><Button variant="outline" onClick={()=>setPreview(true)}><Eye className="size-4"/>Preview PDF</Button><Button onClick={()=>exportPdf.mutate()} disabled={exportPdf.isPending}><Download className="size-4"/>Export PDF</Button></>}/>
  <div className="mb-5 flex flex-wrap items-center gap-3 rounded-lg border border-border bg-card px-4 py-3 text-sm">
   <span role="status" aria-label="Save Status" className={auto.status==="error"||auto.status==="conflict"?"text-destructive":"text-muted-foreground"}>{!canChange?"Read Only":auto.status==="saved"?<span className="flex items-center gap-2"><Check className="size-4 text-primary"/>All Changes Saved</span>:auto.status==="saving"?"Saving…":auto.status==="pending"?"Unsaved Changes…":auto.message}</span>
   {auto.status==="error"?<Button size="sm" variant="outline" onClick={()=>void auto.retry().catch(()=>{})}>Try Saving Again</Button>:null}
   {auto.status==="conflict"?<><span className="text-xs text-muted-foreground">Your edits are kept here. Download a PDF before loading the latest copy if you want to keep them.</span><Button size="sm" variant="outline" onClick={()=>{if(window.confirm("Load the latest saved copy? Your edits in this tab will be replaced."))void reload();}}>Load Latest Copy</Button></>:null}
   {r.archived_at?<Button size="sm" variant="outline" onClick={()=>restore.mutate()}>Restore Programme</Button>:null}
   <span className="ml-auto font-mono text-xs text-muted-foreground">{schedule.startDay===null?"No Dates Yet":`${shortDate(fromDay(schedule.startDay))} – ${shortDate(fromDay(schedule.finishDay!))}`}</span>
  </div>
  <section className="mb-6 grid gap-4 rounded-xl border border-border bg-card p-5 md:grid-cols-3 xl:grid-cols-6" aria-label="Programme Details">
   <div className="md:col-span-2">{field("Programme Title","title")}</div>{field("Revision","revision")}{field("Issue Date","issueDate","date")}{field("Project Reference","projectRef")}{field("Programme Start","start","date")}
   <div className="md:col-span-2">{field("Project Name","projectName")}</div><div className="md:col-span-2">{field("Client","client")}</div>
   <div className="flex flex-wrap items-end gap-2 md:col-span-2"><Button variant="outline" size="sm" disabled={!canChange||auto.status==="conflict"} onClick={()=>setLinks(true)}><Link2 className="size-4"/>{r.project_id||r.opportunity_id?"Change Links":"Link Project Or Proposal"}</Button><Button variant="ghost" size="sm" onClick={()=>setSettings(!settings)}>Calendar & Columns</Button></div>
  </section>
  {settings?<Settings content={c} change={change} disabled={!canChange}/>:null}
  <div className="mb-4 flex flex-wrap items-center gap-2">
   <Button onClick={()=>add("task")} disabled={!canChange||c.activities.length>=MAX_ACTIVITIES}><Plus className="size-4"/>Add Activity</Button><Button variant="outline" onClick={()=>add("summary")} disabled={!canChange}>Add Summary</Button><Button variant="outline" onClick={()=>add("milestone")} disabled={!canChange}>Add Milestone</Button>
   <Button variant="ghost" size="icon" aria-label="Undo" onClick={undoIt} disabled={!canChange||!history.past.length}><Undo2 className="size-4"/></Button><Button variant="ghost" size="icon" aria-label="Redo" onClick={redoIt} disabled={!canChange||!history.future.length}><Redo2 className="size-4"/></Button>
   <div className="ml-auto flex items-center gap-1 rounded-lg border border-border p-1" aria-label="Timeline Scale">{(["day","week","month"] as const).map(scale=><Button key={scale} size="sm" variant={c.scale===scale?"secondary":"ghost"} onClick={()=>change({...c,scale})} disabled={!canChange}>{scale[0]!.toUpperCase()+scale.slice(1)}</Button>)}</div>
  </div>
  <ActivityGrid content={c} change={change} selected={selected} select={setSelected} disabled={!canChange}/>
  <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
   <section className="rounded-xl border border-border bg-card p-5"><h2 className="mb-3 font-display text-lg font-semibold">Notes & Assumptions</h2><Textarea aria-label="Notes And Assumptions" rows={4} maxLength={2000} value={c.notes} disabled={!canChange} onChange={e=>change({...c,notes:e.target.value},"notes")} placeholder="What dates, access, inputs or assumptions does this programme depend on?"/><p className="mt-2 text-xs text-muted-foreground">Printed on the last programme sheet. Long notes wrap across lines.</p></section>
   <section className="rounded-xl border border-border bg-card p-5"><h2 className="mb-3 font-display text-lg font-semibold">Legend</h2>{legendOf(c).length?legendOf(c).map(e=><label key={e.colour} className="mb-2 flex items-center gap-3"><span className="h-3 w-7 shrink-0 rounded" style={{background:e.colour}}/><Input aria-label={`Legend ${e.colour}`} value={c.legend[e.colour]??e.label} placeholder={e.label} disabled={!canChange} onChange={x=>change({...c,legend:{...c.legend,[e.colour]:x.target.value}},`legend:${e.colour}`)} className="h-8"/></label>):<p className="text-sm text-muted-foreground">The colours used by your activities appear here.</p>}</section>
  </div>
  <section className="mt-6 flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-5" aria-label="Programme Output">
   <div className="mr-auto"><h2 className="font-display text-lg font-semibold">Programme Sheet</h2><p className="mt-1 text-sm text-muted-foreground">{pdfBusy?"Updating PDF…":pdf?`${pdf.pages} ${pdf.page} landscape ${pdf.pages===1?"page":"pages"} · ${pdf.scale=== "day"?"Daily":pdf.scale==="week"?"Weekly":"Monthly"} timeline · ${pdf.rowHeight<22?"Fitted To One Page":"Readable Rows"}`:"Building the PDF…"}</p>{pdfError?<p role="alert" className="text-sm text-destructive">{pdfError}</p>:null}</div>
   <Select value={c.page} onValueChange={v=>change({...c,page:v as "A4"|"A3"})} disabled={!canChange}><SelectTrigger aria-label="PDF Page Size" className="w-40"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="A4">A4 Landscape</SelectItem><SelectItem value="A3">A3 Landscape</SelectItem></SelectContent></Select>
   <Button variant="outline" onClick={()=>setPreview(true)}>Live PDF Preview</Button><Button variant="outline" onClick={()=>copy.mutate("template")} disabled={copy.isPending}>Save As Template</Button>
   {r.opportunity_id&&canChange?<Button onClick={()=>attach.mutate()} disabled={attach.isPending||auto.status==="conflict"}><FilePlus className="size-4"/>{attach.isPending?"Attaching…":"Attach PDF To Proposal"}</Button>:null}
   {r.opportunity_id?<div className="w-full text-sm text-muted-foreground">{appendix.data?.programme_id===r.id?`Attached: ${appendix.data.programme_title}, Rev ${appendix.data.programme_revision}, saved version ${appendix.data.programme_version}. Editing this programme does not replace the attachment until you attach again. `:"Linked to a proposal; attach the PDF when you are ready. "}<Link to="/t/$tenantId/opportunities/$opportunityId/proposal" params={{tenantId,opportunityId:r.opportunity_id}} className="font-medium text-primary underline">Open Proposal</Link></div>:null}
  </section>
  {preview?<Dialog open onOpenChange={setPreview}><DialogContent className="flex max-h-[95dvh] flex-col sm:max-w-6xl"><DialogHeader><DialogTitle>Programme PDF Preview</DialogTitle><DialogDescription>This is the actual PDF generated from the current programme, including unsaved changes. It updates as you edit. {pdf?.pages??0} {c.page} landscape pages.</DialogDescription></DialogHeader>{pdfUrl?<PdfPreview bytes={pdf!.bytes}/>:<p>Building preview…</p>}<DialogFooter><Button variant="outline" onClick={()=>setPreview(false)}>Back To Programme</Button>{pdfUrl?<Button asChild variant="outline"><a href={pdfUrl} target="_blank" rel="noopener noreferrer">Open In New Tab</a></Button>:null}<Button onClick={()=>exportPdf.mutate()}>Download PDF</Button></DialogFooter></DialogContent></Dialog>:null}
  {links?<LinkDialog record={r} flush={auto.flush} content={c} onContent={change} onClose={()=>setLinks(false)} onSaved={()=>void reload()}/>:null}
 </div>;
}
function Settings({content:c,change,disabled}:{content:PlanContent;change:(c:PlanContent,tag?:string)=>void;disabled:boolean}){
 const [off,setOff]=useState(""),[on,setOn]=useState(""); const year=Number(c.start.slice(0,4));
 const exceptions=(kind:"holidays"|"workingExceptions",val:string)=>{if(!isDateOnly(val))return;change({...c,calendar:{...c.calendar,[kind]:[...new Set([...c.calendar[kind],val])].sort()}});};
 return <section className="mb-6 grid gap-6 rounded-xl border border-border bg-card p-5 xl:grid-cols-3" aria-label="Calendar And Columns">
  <div><h2 className="mb-3 font-display text-lg font-semibold">Working Calendar</h2><p className="mb-3 text-xs text-muted-foreground">England & Wales. Standing bank-holiday rules and substitute days are excluded by default. Add any one-off changes below.</p><div className="flex flex-wrap gap-3">{["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].map((d,i)=><label key={d} className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={!!c.calendar.workingDays[i]} disabled={disabled} onChange={e=>{const days=[...c.calendar.workingDays];days[i]=e.target.checked;if(!days.some(Boolean)){toast.error("Choose at least one working day.");return;}change({...c,calendar:{...c.calendar,workingDays:days}});}}/>{d}</label>)}</div><label className="mt-4 flex items-center gap-2 text-sm"><input type="checkbox" checked={c.calendar.bankHolidays} disabled={disabled} onChange={e=>change({...c,calendar:{...c.calendar,bankHolidays:e.target.checked}})}/>Exclude England & Wales Bank Holidays</label><details className="mt-3 text-xs text-muted-foreground"><summary className="cursor-pointer">Bank Holidays In {year}</summary><ul className="mt-2 space-y-1">{englandWalesBankHolidays(year).map(h=><li key={h.date}>{shortDate(h.date)} — {h.name}</li>)}</ul></details></div>
  <div><h2 className="mb-3 font-display text-lg font-semibold">Exceptions</h2>{(["holidays","workingExceptions"] as const).map(kind=><div key={kind} className="mb-4"><label className="text-sm font-medium">{kind==="holidays"?"Extra Non-Working Day":"Work On This Day"}</label><div className="mt-2 flex gap-2"><Input aria-label={kind==="holidays"?"Extra Non-Working Day":"Work On This Day"} type="date" value={kind==="holidays"?off:on} disabled={disabled} onChange={e=>kind==="holidays"?setOff(e.target.value):setOn(e.target.value)}/><Button size="sm" variant="outline" disabled={disabled} onClick={()=>{exceptions(kind,kind==="holidays"?off:on);kind==="holidays"?setOff(""):setOn("");}}>Add</Button></div><ul className="mt-2 text-xs">{c.calendar[kind].map(d=><li key={d} className="flex items-center justify-between">{shortDate(d)}<Button variant="ghost" size="sm" disabled={disabled} aria-label={`Remove ${kind} ${d}`} onClick={()=>change({...c,calendar:{...c.calendar,[kind]:c.calendar[kind].filter(x=>x!==d)}})}>Remove</Button></li>)}</ul></div>)}</div>
  <div><h2 className="mb-3 font-display text-lg font-semibold">Visible Columns</h2><div className="grid gap-3">{PLAN_COLUMNS.map(col=><label key={col} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!c.hidden.includes(col)} disabled={disabled} onChange={e=>change({...c,hidden:e.target.checked?c.hidden.filter(x=>x!==col):[...c.hidden,col]})}/>{COLUMN_LABEL[col]}</label>)}</div><p className="mt-4 text-xs text-muted-foreground">These columns appear in the editor, PDF preview, exports and new proposal appendices in the same order. Activity and the timeline always remain visible. Previously attached appendices stay unchanged.</p></div>
 </section>;
}
function LinkDialog({record:r,flush,content,onContent,onClose,onSaved}:{record:PlanRecord;flush:()=>Promise<number>;content:PlanContent;onContent:(c:PlanContent)=>void;onClose:()=>void;onSaved:()=>void}){
 const {tenantId,ctx}=useTenant();const options=useQuery(planOptionsQuery(tenantId,canSeeOpportunities(ctx.access)));const [project,setProject]=useState(r.project_id??""),[proposal,setProposal]=useState(r.opportunity_id??"");
 const run=useMutation({mutationFn:async()=>{const version=await flush();await linkPlan(tenantId,r.id,version,project||null,proposal||null);},onSuccess:()=>{onClose();onSaved();},onError:e=>toast.error(friendlyError(e))});
 const sel=(label:string,v:string,set:(v:string)=>void,items:{id:string;name:string}[])=><label className="grid gap-2 text-sm font-medium">{label}<Select value={v||"none"} onValueChange={v=>set(v==="none"?"":v)}><SelectTrigger aria-label={label}><SelectValue/></SelectTrigger><SelectContent><SelectItem value="none">Not Linked</SelectItem>{items.map(p=><SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}</SelectContent></Select></label>;
 return <Dialog open onOpenChange={o=>{if(!o)onClose();}}><DialogContent><DialogHeader><DialogTitle>Link Project Or Proposal</DialogTitle><DialogDescription>Only projects and proposals you may see can be linked. A proposal-linked programme is visible only to people who may use the pipeline.</DialogDescription></DialogHeader>{sel("Project",project,v=>{setProject(v);const p=options.data?.projects.find(p=>p.id===v);if(p)onContent({...content,projectName:p.name,projectRef:p.reference,client:p.client});},options.data?.projects??[])}{canSeeOpportunities(ctx.access)?sel("Proposal",proposal,v=>{setProposal(v);const o=options.data?.proposals.find(o=>o.id===v);if(o&&!project)onContent({...content,projectName:o.name,projectRef:o.reference,client:o.client});},options.data?.proposals??[]):null}<DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button disabled={run.isPending||r.kind==="template"} onClick={()=>run.mutate()}>{run.isPending?"Linking…":"Save Links"}</Button></DialogFooter></DialogContent></Dialog>;
}
