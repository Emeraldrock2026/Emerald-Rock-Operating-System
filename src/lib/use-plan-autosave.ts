import { useCallback, useEffect, useRef, useState } from "react";
import { savePlan, isStale, type PlanRecord } from "./plan-data";
import type { PlanContent } from "./domain/plan/content";
import { friendlyError } from "./db-errors";
/**
 * One save in flight at a time. New typing waits behind it, never overtakes it; success acknowledges only the document
 * sent. A failure keeps the unsaved document and stops retries until the person asks. A version conflict stops completely
 * until a fresh record is loaded. No browser storage, and nothing is saved merely by opening the page.
 */
export function usePlanAutosave(tenantId:string,record:PlanRecord,content:PlanContent,enabled:boolean,onSaved?:()=>void){
 const saved=useRef({version:record.version,content:record.content}),current=useRef(content),busy=useRef<Promise<number>|null>(null),blocked=useRef(false),alive=useRef(true);
 current.current=content;
 const [status,setStatus]=useState<"saved"|"pending"|"saving"|"error"|"conflict">("saved"),[message,setMessage]=useState("");
 const equal=(a:PlanContent,b:PlanContent)=>JSON.stringify(a)===JSON.stringify(b);
 const flush=useCallback(async ():Promise<number>=>{
  if(busy.current){await busy.current;return flush();}
  if(!enabled||equal(current.current,saved.current.content))return saved.current.version;
  if(blocked.current)throw new Error(message||"The latest changes are not saved.");
  const sent=current.current; if(alive.current)setStatus("saving");
  const job=savePlan(tenantId,record.id,saved.current.version,sent);busy.current=job;
  try{const version=await job;saved.current={version,content:sent};if(alive.current){setStatus(equal(current.current,sent)?"saved":"pending");setMessage("");}onSaved?.();return version;}
  catch(e){blocked.current=true;if(alive.current){setStatus(isStale(e)?"conflict":"error");setMessage(friendlyError(e));}throw e;}
  finally{busy.current=null;}
 },[tenantId,record.id,enabled,message,onSaved]);
 const retry=useCallback(async()=>{blocked.current=false;setMessage("");return flush();},[flush]);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 useEffect(()=>{
  if(!enabled||blocked.current||equal(content,saved.current.content))return;
  setStatus("pending");const timer=setTimeout(()=>void flush().catch(()=>{}),700);return()=>clearTimeout(timer);
 },[content,enabled,flush]);
 useEffect(()=>{const guard=(e:BeforeUnloadEvent)=>{if(enabled&&!equal(current.current,saved.current.content)){e.preventDefault();e.returnValue="";}};window.addEventListener("beforeunload",guard);return()=>window.removeEventListener("beforeunload",guard);},[enabled]);
 return {status,message,flush,retry,version:()=>saved.current.version,dirty:()=>!equal(current.current,saved.current.content)};
}
