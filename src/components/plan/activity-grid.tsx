import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { ArrowDown, ArrowUp, Copy, GripVertical, IndentDecrease, IndentIncrease, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { addDays, fromDay, toDay, weekdayOf, workCalendar } from "@/lib/domain/plan/calendar";
import { COLUMN_LABEL, monthName, scheduleOf, shortDate, type PlanContent, type PlanColumn } from "@/lib/domain/plan/content";
import { canIndent, duplicate, edit, indent, link, move, remove, shiftStart, unlink, type ActivityEdit } from "@/lib/domain/plan/ops";
import { colourChoices } from "@/lib/domain/plan/legend";
import type { ScheduledActivity } from "@/lib/domain/plan/schedule";
interface Props {content:PlanContent;change:(c:PlanContent,tag?:string)=>void;selected:string|null;select:(id:string)=>void;disabled:boolean}
const HEIGHT=48, HEAD=58;
export function ActivityGrid({content:c,change,selected,select,disabled}:Props){
 const s=useMemo(()=>scheduleOf(c),[c.activities,c.calendar]);const cal=useMemo(()=>workCalendar(c.calendar),[c.calendar]);
 const visible=(v:PlanColumn)=>!c.hidden.includes(v), show=["duration","start","finish","responsibility","colour","follows"].filter(x=>visible(x as PlanColumn)) as PlanColumn[];
 const widths:Record<PlanColumn,number>={duration:64,start:124,finish:124,responsibility:105,colour:46,follows:58};
 const cols=`36px 210px ${show.map(x=>`${widths[x]}px`).join(" ")}`, tableWidth=246+show.reduce((n,x)=>n+widths[x],0);
 const [dragRow,setDragRow]=useState<string|null>(null),[over,setOver]=useState<number|null>(null),[drag,setDrag]=useState<{id:string;mode:"move"|"left"|"right";start:number;finish:number;x:number;delta:number}|null>(null);
 const [linkFrom,setLinkFrom]=useState("");const dragRef=useRef(drag);dragRef.current=drag;
 const scroll=useRef<HTMLDivElement>(null),[zoom,setZoom]=useState(1),zoomRef=useRef(1);
 const dayPx=(c.scale==="day"?32:c.scale==="week"?14:4.5)*zoom;
 useEffect(()=>{const el=scroll.current;if(!el)return;const wheel=(e:WheelEvent)=>{if(!e.ctrlKey)return;e.preventDefault();const old=zoomRef.current,dy=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?100:1),next=Math.max(0.5,Math.min(3,old*Math.exp(-dy*0.0015))),px=e.clientX-el.getBoundingClientRect().left;zoomRef.current=next;setZoom(next);requestAnimationFrame(()=>{el.scrollLeft=(el.scrollLeft+px)*(next/old)-px;});};el.addEventListener("wheel",wheel,{passive:false});return()=>el.removeEventListener("wheel",wheel);},[]);
 const start=s.startDay??toDay(c.start),finish=s.finishDay??start+28, lo=start-weekdayOf(start)-2,hi=Math.max(lo+35,finish+8),count=Math.min(15000,hi-lo+1),timelineW=count*dayPx;
 const dateInput=(row:ScheduledActivity,field:"start"|"finish")=><Input aria-label={`${field==="start"?"Start":"Finish"} ${row.name||"Untitled Activity"}`} type="date" value={fromDay((field==="start"?row.startDay:row.finishDay)??toDay(row.start))} disabled={disabled||row.kind==="summary"} onChange={e=>update(row.id,{field,value:e.target.value})} className="h-8 rounded-none border-transparent px-1 text-xs focus:border-ring"/>;
 const update=(id:string,e:ActivityEdit)=>change({...c,activities:edit(c.activities,id,e,c.calendar)},`${e.field}:${id}`);
 const rows=(list:typeof c.activities)=>change({...c,activities:list});
 const startDrag=(e:PointerEvent<SVGElement>,row:ScheduledActivity,mode:"move"|"left"|"right")=>{
  if(disabled||row.kind==="summary"||row.startDay===null||row.finishDay===null)return;e.preventDefault();select(row.id);e.currentTarget.setPointerCapture(e.pointerId);
  const v={id:row.id,mode,start:row.startDay,finish:row.finishDay,x:e.clientX,delta:0};dragRef.current=v;setDrag(v);
 };
 const moveDrag=(e:PointerEvent<SVGElement>)=>{const d=dragRef.current;if(!d)return;const next={...d,delta:Math.round((e.clientX-d.x)/dayPx)};dragRef.current=next;setDrag(next);};
 const stopDrag=()=>{const d=dragRef.current;if(!d)return;dragRef.current=null;setDrag(null);if(!d.delta)return;
  if(d.mode==="move")rows(shiftStart(c.activities,d.id,d.start+d.delta,c.calendar));
  else if(d.mode==="right")rows(edit(c.activities,d.id,{field:"finish",value:fromDay(Math.max(d.start,d.finish+d.delta))},c.calendar));
  else {const newStart=Math.min(d.finish,cal.forward(d.start+d.delta));let list=edit(c.activities,d.id,{field:"start",value:fromDay(newStart)},c.calendar);list=edit(list,d.id,{field:"finish",value:fromDay(d.finish)},c.calendar);rows(list);}
 };
 const groups=useMemo(()=>{
  const out:{from:number;to:number;label:string}[]=[];for(let i=0;i<count;i++){const d=lo+i,iso=fromDay(d);const key=c.scale==="month"?iso.slice(0,7):String(d-weekdayOf(d));const last=out[out.length-1];
   if(last&&(c.scale==="month"?fromDay(lo+last.from).slice(0,7):String(lo+last.from-weekdayOf(lo+last.from)))===key)last.to=i;
   else out.push({from:i,to:i,label:c.scale==="month"?`${monthName(Number(iso.slice(5,7))-1)} ${iso.slice(0,4)}`:`${iso.slice(8,10)} ${monthName(Number(iso.slice(5,7))-1)} ${iso.slice(0,4)}`});
  }return out;
 },[lo,count,c.scale]);
 const sel=s.rows.find(r=>r.id===selected);
 return <div>
 <datalist id="plan-colour-choices">{colourChoices(c).map(k=><option key={k} value={k}/>)}</datalist>
 <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
  <span className="mr-1 font-medium">{selected?sel?.name||"Untitled Activity":"Select An Activity"}</span>
  <Button variant="outline" size="sm" disabled={disabled||!selected} aria-label="Duplicate Activity" onClick={()=>selected&&rows(duplicate(c.activities,selected,()=>crypto.randomUUID()))}><Copy className="size-4"/>Duplicate</Button>
  <Button variant="outline" size="sm" disabled={disabled||!selected||!canIndent(c.activities,selected,1)} aria-label="Indent Activity" onClick={()=>selected&&rows(indent(c.activities,selected,1))}><IndentIncrease className="size-4"/></Button>
  <Button variant="outline" size="sm" disabled={disabled||!selected||!canIndent(c.activities,selected,-1)} aria-label="Outdent Activity" onClick={()=>selected&&rows(indent(c.activities,selected,-1))}><IndentDecrease className="size-4"/></Button>
  <Button variant="outline" size="sm" disabled={disabled||!selected} aria-label="Move Activity Up" onClick={()=>selected&&rows(move(c.activities,selected,c.activities.findIndex(a=>a.id===selected)-1))}><ArrowUp className="size-4"/></Button>
  <Button variant="outline" size="sm" disabled={disabled||!selected} aria-label="Move Activity Down" onClick={()=>{if(!selected)return;const i=c.activities.findIndex(a=>a.id===selected);rows(move(c.activities,selected,i+2));}}><ArrowDown className="size-4"/></Button>
  <Button variant="ghost" size="sm" disabled={disabled||!selected} aria-label="Remove Activity" onClick={()=>selected&&rows(remove(c.activities,selected))}><Trash2 className="size-4"/></Button>
  <Button variant="ghost" size="sm" aria-label="Reset Timeline Zoom" onClick={()=>{zoomRef.current=1;setZoom(1);}}> {Math.round(zoom*100)}%</Button>
 <span className="ml-auto text-xs text-muted-foreground">Drag rows to reorder · Drag a bar to move · Drag its ends to resize</span>
 </div>
 <div ref={scroll} className="max-h-[65dvh] overflow-auto rounded-xl border border-border" aria-label="Programme Activities And Timeline" role="region">
 <div className="flex min-w-max items-start">
 <div style={{width:tableWidth}} className="md:sticky md:left-0 z-20 shrink-0 border-r border-border bg-card">
  <div className="sticky top-0 z-30 grid items-center border-b border-border bg-muted px-0 text-[11px] font-semibold" style={{gridTemplateColumns:cols,height:HEAD}}><span/><span className="pl-2">Activity</span>{show.map(x=><span key={x} className="px-1">{COLUMN_LABEL[x]}</span>)}</div>
  {s.rows.map((r,i)=><div key={r.id} data-testid={`activity-row-${r.id}`} className={`grid items-center border-b border-border text-sm ${r.kind==="summary"?"bg-primary/8 font-semibold":"bg-card"} ${selected===r.id?"ring-1 ring-inset ring-primary":""} ${over===i?"border-t-2 border-t-primary":""}`} style={{gridTemplateColumns:cols,height:HEIGHT}}
   onClick={()=>select(r.id)} onDragOver={e=>{if(disabled)return;e.preventDefault();setOver(i);}} onDrop={e=>{e.preventDefault();if(dragRow)rows(move(c.activities,dragRow,i));setDragRow(null);setOver(null);}}>
   <button type="button" aria-label={`Reorder ${r.name||"Untitled Activity"}`} disabled={disabled} draggable={!disabled} onDragStart={e=>{setDragRow(r.id);e.dataTransfer.effectAllowed="move";e.dataTransfer.setData("text/plain",r.id);}} onDragEnd={()=>{setDragRow(null);setOver(null);}} className="flex h-full cursor-grab items-center justify-center text-muted-foreground active:cursor-grabbing"><GripVertical className="size-4"/></button>
   <div style={{paddingLeft:8+r.level*14}} className="flex min-w-0 items-center"><Input value={r.name} aria-label={`Activity Name ${i+1}`} placeholder={r.kind==="summary"?"Section Heading":r.kind==="milestone"?"Milestone Name":"Activity Name"} disabled={disabled} onChange={e=>update(r.id,{field:"name",value:e.target.value})} className={`h-9 min-w-0 rounded-none border-transparent bg-transparent px-0 shadow-none focus:border-ring ${r.kind==="summary"?"font-semibold text-primary":""}`}/></div>
   {show.map(col=><div key={col} className="min-w-0 px-1">{col==="duration"?<Input type="number" min={1} max={2000} value={r.kind==="task"?r.duration:r.kind==="milestone"?0:r.span||""} aria-label={`Duration ${r.name||"Untitled Activity"}`} disabled={disabled||r.kind!=="task"} onChange={e=>update(r.id,{field:"duration",value:Number(e.target.value)})} className="h-8 rounded-none border-transparent px-1 text-xs focus:border-ring"/>:
   col==="start"||col==="finish"?dateInput(r,col):col==="responsibility"?<Input aria-label={`Responsibility ${r.name||"Untitled Activity"}`} value={r.responsibility} disabled={disabled} onChange={e=>update(r.id,{field:"responsibility",value:e.target.value})} className="h-8 rounded-none border-transparent px-1 text-xs focus:border-ring"/>:
   col==="colour"?<input type="color" list="plan-colour-choices" aria-label={`Bar Colour ${r.name||"Untitled Activity"}`} value={r.colour} disabled={disabled||r.kind==="summary"} onChange={e=>update(r.id,{field:"colour",value:e.target.value})} className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent"/>:
   <span className="block truncate font-mono text-xs text-muted-foreground" title={r.preds.map(p=>s.rows.find(x=>x.id===p)?.name??"").join(", ")}>{r.preds.map(p=>s.rows.findIndex(x=>x.id===p)+1).join(", ")||"—"}</span>}</div>)}
  </div>)}
  {s.rows.length===0?<div className="flex h-32 items-center p-5 text-sm text-muted-foreground">Add your first activity above.</div>:null}
  <div className="h-8" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();if(dragRow)rows(move(c.activities,dragRow,c.activities.length));setDragRow(null);setOver(null);}}/>
 </div>
 <div className="relative shrink-0" style={{width:timelineW}}>
  <div className="sticky top-0 z-10 border-b border-border bg-muted" style={{height:HEAD}}>
   {groups.map(g=><span key={g.from} style={{left:g.from*dayPx,width:(g.to-g.from+1)*dayPx}} className="absolute top-0 h-8 overflow-hidden border-r border-border px-2 pt-2 text-center text-[11px] font-semibold whitespace-nowrap">{g.label}</span>)}
   {c.scale!=="month"?Array.from({length:count},(_,i)=>{const d=lo+i;return c.scale==="week"&&weekdayOf(d)!==0?null:<span key={i} style={{left:i*dayPx,width:dayPx*(c.scale==="week"?7:1)}} className="absolute bottom-0 h-6 overflow-hidden text-center text-[10px] text-muted-foreground">{Number(fromDay(d).slice(8))}</span>;}):null}
  </div>
  <svg role="img" aria-label="Interactive Programme Timeline" width={timelineW} height={Math.max(128,s.rows.length*HEIGHT)+32} className="block touch-none" onPointerMove={moveDrag} onPointerUp={stopDrag} onPointerCancel={()=>{dragRef.current=null;setDrag(null);}}>
   {Array.from({length:count},(_,i)=>{const d=lo+i;return <g key={i}>{!cal.isWorking(d)?<rect x={i*dayPx} y={0} width={dayPx} height={s.rows.length*HEIGHT} fill="currentColor" className="text-muted/60"/>:null}{(c.scale==="day"||weekdayOf(d)===0)?<line x1={i*dayPx} x2={i*dayPx} y1={0} y2={s.rows.length*HEIGHT} stroke="currentColor" className="text-border" strokeWidth={weekdayOf(d)===0?1:0.5}/>:null}</g>;})}
   {s.rows.map((r,i)=>{if(r.startDay===null||r.finishDay===null)return <line key={r.id} x1={0} x2={timelineW} y1={(i+1)*HEIGHT} y2={(i+1)*HEIGHT} stroke="currentColor" className="text-border"/>;
    const dd=drag?.id===r.id?drag:null,delta=dd?.delta??0,a=r.startDay+(dd?.mode!=="right"?delta:0),b=r.finishDay+(dd?.mode!=="left"?delta:0),x=(a-lo)*dayPx+3,w=Math.max(10,(b-a+1)*dayPx-6),y=i*HEIGHT+15;
    return <g key={r.id}><line x1={0} x2={timelineW} y1={(i+1)*HEIGHT} y2={(i+1)*HEIGHT} stroke="currentColor" className="text-border"/>
    {r.kind==="summary"?<g className="text-primary" fill="currentColor"><rect x={x} y={y+3} width={w} height={4}/><path d={`M${x} ${y+3}v10l6 -6 M${x+w} ${y+3}v10l-6 -6`}/></g>:r.kind==="milestone"?<path aria-label={`Move ${r.name||"Milestone"}`} role="button" tabIndex={disabled?-1:0} d={`M ${x+dayPx/2} ${y-2} l10 10 l-10 10 l-10 -10 Z`} fill={r.colour} onPointerDown={e=>startDrag(e,r,"move")} onKeyDown={e=>{if(!disabled&&(e.key==="ArrowRight"||e.key==="ArrowLeft")){e.preventDefault();rows(shiftStart(c.activities,r.id,cal.shift(r.startDay!,e.key==="ArrowRight"?1:-1),c.calendar));}}} className="cursor-ew-resize"/>:
    <g><rect aria-label={`Move ${r.name||"Activity"}`} role="button" tabIndex={disabled?-1:0} x={x} y={y} width={w} height={18} rx={4} fill={r.colour} stroke={selected===r.id?"currentColor":"none"} className="cursor-grab text-foreground active:cursor-grabbing" onPointerDown={e=>startDrag(e,r,"move")} onKeyDown={e=>{if(!disabled&&(e.key==="ArrowRight"||e.key==="ArrowLeft")){e.preventDefault();rows(shiftStart(c.activities,r.id,cal.shift(r.startDay!,e.key==="ArrowRight"?1:-1),c.calendar));}}}/>
     {!disabled?<><rect role="button" aria-label={`Resize Start ${r.name||"Activity"}`} x={x-2} y={y-4} width={8} height={26} fill="transparent" className="cursor-ew-resize" onPointerDown={e=>startDrag(e,r,"left")}/><rect role="button" aria-label={`Resize Finish ${r.name||"Activity"}`} x={x+w-6} y={y-4} width={8} height={26} fill="transparent" className="cursor-ew-resize" onPointerDown={e=>startDrag(e,r,"right")}/></>:null}
    </g>}<title>{r.name}: {shortDate(fromDay(r.startDay))} — {shortDate(fromDay(r.finishDay))}{r.driven?" (start follows a link)":""}</title></g>;
   })}
   {s.rows.map((r,i)=>r.preds.map(p=>{const j=s.rows.findIndex(x=>x.id===p),pred=s.rows[j];if(!pred||pred.finishDay===null||r.startDay===null)return null;const x1=(pred.finishDay-lo+1)*dayPx,x2=(r.startDay-lo)*dayPx,y1=j*HEIGHT+24,y2=i*HEIGHT+24;return <g key={`${p}:${r.id}`} fill="none" stroke="currentColor" className="pointer-events-none text-muted-foreground" opacity={0.65}><path d={`M${x1} ${y1}h8 V${y2} H${x2-2}`}/><path d={`M${x2-7} ${y2-3}l5 3l-5 3`}/></g>;}))}
  </svg>
 </div></div></div>
 {sel?<div className="mt-4 flex flex-wrap items-start gap-4 rounded-lg border border-border bg-card p-4 text-sm">
  <label className="grid gap-1.5 font-medium">Activity Type<Select value={sel.kind} onValueChange={v=>update(sel.id,{field:"kind",value:v as "task"|"summary"|"milestone"})} disabled={disabled}><SelectTrigger aria-label="Activity Type" className="w-44"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="task">Activity</SelectItem><SelectItem value="summary">Summary Heading</SelectItem><SelectItem value="milestone">Milestone</SelectItem></SelectContent></Select></label>
  {sel.kind!=="summary"?<div className="grid min-w-0 flex-1 gap-2"><span className="font-medium">Finish-To-Start Links</span><div className="flex flex-wrap items-center gap-2"><Select value={linkFrom||"none"} onValueChange={v=>setLinkFrom(v==="none"?"":v)} disabled={disabled}><SelectTrigger aria-label="Predecessor Activity" className="w-60"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="none">Choose An Activity</SelectItem>{s.rows.filter(r=>r.id!==sel.id&&r.kind!=="summary"&&!sel.preds.includes(r.id)).map(r=><SelectItem key={r.id} value={r.id}>{r.name||"Untitled Activity"}</SelectItem>)}</SelectContent></Select><Button size="sm" variant="outline" disabled={disabled||!linkFrom} onClick={()=>{const v=link(c.activities,linkFrom,sel.id);if(v.problem){toast.error(v.problem);return;}rows(v.list);setLinkFrom("");}}>Add Link</Button></div>
  {sel.preds.map(p=><div key={p} className="flex items-center gap-2 text-muted-foreground"><span>Follows {s.rows.find(r=>r.id===p)?.name||"Activity"}</span><Button variant="ghost" size="sm" disabled={disabled} onClick={()=>rows(unlink(c.activities,p,sel.id))}>Remove Link</Button></div>)}
  {sel.driven?<p className="text-xs text-muted-foreground">A predecessor sets this activity's start. Move or shorten the predecessor to start it earlier.</p>:null}</div>:<p className="mt-7 text-xs text-muted-foreground">A summary heading spans the indented activities beneath it. Its dates are worked out automatically.</p>}
 </div>:null}
 </div>;
}
