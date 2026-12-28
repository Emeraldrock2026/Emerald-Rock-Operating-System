import {describe,it,expect} from "vitest";
import {execFileSync} from "node:child_process";
import {buildPlanPdf,PLAN_STRAPLINE} from "./plan-pdf";
import {COLUMN_LABEL,PLAN_COLUMNS,emptyContent,scheduleOf,shortDate,type PlanColumn,type PlanContent} from "./domain/plan/content";
import {newActivity} from "./domain/plan/ops";
import {fromDay} from "./domain/plan/calendar";
interface Item {text:string;x:number;y:number;size:number}
interface Page {width:number;height:number;items:Item[];rects:{x:number;y:number;w:number;h:number;colour:number[]|null}[]}
const extract=(bytes:Uint8Array):Page[]=>JSON.parse(execFileSync("python3",["tests/pdf/plan_extract.py"],{input:bytes,maxBuffer:20_000_000}).toString());
const fixture=():PlanContent=>({...emptyContent("2026-12-14"),title:"Column Regression",activities:[
 newActivity("heading","2026-12-14",{kind:"summary",name:"Summary",responsibility:"Heading Lead",colour:"#112233"}),
 newActivity("first","2026-12-14",{name:"Prepare",level:1,duration:3,responsibility:"First Lead",colour:"#AA3344"}),
 newActivity("second","2026-12-14",{name:"Review",level:1,duration:2,preds:["first"],responsibility:"Second Lead",colour:"#2255AA"}),
 newActivity("mile","2026-12-14",{name:"Issued",kind:"milestone",preds:["second"],responsibility:"Milestone Lead",colour:"#117766"}),
 newActivity("empty","2026-12-14",{name:"Empty Heading",kind:"summary"}),
]});
const sets:[string,PlanColumn[]][]=[["all",[...PLAN_COLUMNS]],["none",[]],...PLAN_COLUMNS.map(c=>[c,[c]] as [string,PlanColumn[]]),["mixed",["duration","finish","follows"]]];
const headers=(p:Page)=>p.items.filter(t=>Math.abs(t.y-(p.height-183))<0.2);
const table=(p:Page)=>p.items.filter(t=>t.y<p.height-209 && t.y>75);
function checkHeaders(p:Page,visible:PlanColumn[]){expect(headers(p).filter(t=>["Activity",...Object.values(COLUMN_LABEL)].includes(t.text)).map(t=>t.text).slice(0,visible.length+1)).toEqual(["Activity",...visible.map(c=>COLUMN_LABEL[c])]);for(const c of PLAN_COLUMNS)expect(headers(p).some(t=>t.text===COLUMN_LABEL[c])).toBe(visible.includes(c));expect(headers(p).some(t=>t.text==="Lead")).toBe(false);}
describe("Plan columns in actual PDF bytes",()=>{
 for(const page of ["A4","A3"] as const)for(const [name,visible] of sets)it(`${page}: ${name} columns, calculated cells, swatches and editor order`,async()=>{
  const c={...fixture(),page,hidden:PLAN_COLUMNS.filter(col=>!visible.includes(col)).reverse()};const result=await buildPlanPdf(c);const pages=extract(result.bytes);expect(pages).toHaveLength(1);const p=pages[0]!;checkHeaders(p,visible);
  const h=headers(p);const timelineStart=h.find(t=>t.text===COLUMN_LABEL[visible.at(-1)!])?.x??41;
  expect(timelineStart).toBeLessThan(p.width-190);
  const rows=scheduleOf(c).rows;
  for(let i=0;i<rows.length;i++){
   const r=rows[i]!;const yTop=p.height-209-i*result.rowHeight;const items=table(p).filter(t=>t.y<yTop&&t.y>yTop-result.rowHeight);
   for(const col of visible){const header=h.find(t=>t.text===COLUMN_LABEL[col])!;const next=h.find(t=>t.x>header.x);const values=items.filter(t=>t.x>=header.x-0.1&&t.x<(next?.x??p.width)-0.1).map(t=>t.text).join(" ");
    if(col==="duration")expect(values).toBe(r.kind==="task"?String(r.duration):r.kind==="milestone"?"0":r.span?String(r.span):"");
    if(col==="start"||col==="finish"){const d=col==="start"?r.startDay:r.finishDay;expect(values).toBe(d===null?"":shortDate(fromDay(d)));}
    if(col==="responsibility")expect(values).toBe(r.responsibility);
    if(col==="follows")expect(values).toBe(r.preds.map(id=>rows.findIndex(row=>row.id===id)+1).join(", ")||"-");
   }
   const swatches=p.rects.filter(rect=>rect.w===17&&rect.h===9&&rect.y<yTop&&rect.y>yTop-result.rowHeight);
   expect(swatches).toHaveLength(visible.includes("colour")?1:0);
   if(visible.includes("colour")){const rgb=[1,3,5].map(offset=>parseInt(r.colour.slice(offset,offset+2),16)/255);swatches[0]!.colour!.forEach((value,j)=>expect(value).toBeCloseTo(rgb[j]!,6));}
  }
 });
 for(const page of ["A4","A3"] as const)it(`${page}: mixed columns and global predecessor references repeat across actual PDF pages`,async()=>{
  const c=fixture();c.page=page;c.hidden=["start","responsibility","colour"];c.activities=Array.from({length:90},(_,i)=>newActivity(String(i),"2026-12-14",{name:`Task ${i+1}`,duration:1,preds:i?[String(i-1)]:[]}));const out=await buildPlanPdf(c);const pages=extract(out.bytes);expect(pages.length).toBeGreaterThan(1);
  let index=0;for(const [n,p] of pages.entries()){checkHeaders(p,["duration","finish","follows"]);for(const pillar of PLAN_STRAPLINE)expect(p.items.some(t=>t.text===pillar)).toBe(true);const follows=headers(p).find(t=>t.text==="Follows")!;
   const rows=out.rowsPerPage[n]!;for(let j=0;j<rows;j++){const top=p.height-209-j*out.rowHeight;const refs=table(p).filter(t=>t.x===follows.x&&t.y<top&&t.y>top-out.rowHeight).map(t=>t.text).join(" ");expect(refs).toBe(index?String(index):"-");index++;}
  }expect(index).toBe(90);
 });
 for(const page of ["A4","A3"] as const)for(const [name,visible] of sets)it(`${page}: ${name} headers on every page`,async()=>{
  const c=fixture();c.page=page;c.hidden=PLAN_COLUMNS.filter(col=>!visible.includes(col));c.activities=Array.from({length:55},(_,i)=>newActivity(String(i),"2026-12-14",{name:`Task ${i+1}`,duration:1}));
  const pages=extract((await buildPlanPdf(c)).bytes);expect(pages.length).toBeGreaterThan(1);for(const p of pages)checkHeaders(p,visible);
 });
 it("wraps every predecessor reference legibly instead of truncating a long list",async()=>{
  const c=fixture();c.activities=Array.from({length:25},(_,i)=>newActivity(String(i),"2026-12-14",{name:`Task ${i+1}`,duration:1,preds:i===24?Array.from({length:24},(_,j)=>String(j)):[]}));
  const out=await buildPlanPdf(c);const pages=extract(out.bytes);const last=pages.at(-1)!;const row=out.rowsPerPage.at(-1)!-1;const top=last.height-209-row*out.rowHeight;const follows=headers(last).find(t=>t.text==="Follows")!;
  const values=last.items.filter(t=>t.x===follows.x&&t.y<top&&t.y>top-out.rowHeight);expect(values.map(t=>t.text).join(" ")).toBe(Array.from({length:24},(_,i)=>i+1).join(", "));expect(values.length).toBeGreaterThan(1);expect(values.every(t=>t.size>=7.6)).toBe(true);
 });
 it("reclaims hidden-column width for the activity and timeline instead of blank cells",async()=>{const all=extract((await buildPlanPdf(fixture())).bytes)[0]!;const none=extract((await buildPlanPdf({...fixture(),hidden:[...PLAN_COLUMNS]})).bytes)[0]!;const firstTimeline=(p:Page)=>headers(p).filter(t=>!['Activity',...Object.values(COLUMN_LABEL)].includes(t.text)).map(t=>t.x).sort((a,b)=>a-b)[0]!;expect(firstTimeline(none)).toBeLessThan(firstTimeline(all));});
});
