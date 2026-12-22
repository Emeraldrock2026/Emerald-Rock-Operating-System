import asyncio, re, json, uuid
from urllib.parse import urlparse, parse_qs
T="9dc6a64c-5c2c-4b23-885c-a1fed0adc2a7"; B="http://localhost:8080"
class Mock:
    """Real reads pass through; every write is answered here and never reaches the database."""
    def __init__(s): s.clients=[]; s.contacts=[]; s.opps=[]; s.drafts={}; s.calls=[]; s.blocked=[]; s.fail={}
    async def handle(s, route):
        try: await s._handle(route)
        except Exception: pass
    async def _handle(s, route):
        r=route.request; u=r.url
        if "supabase.co" not in u or "/auth/" in u: return await route.continue_()
        path=urlparse(u).path; q=parse_qs(urlparse(u).query); m=r.method
        js=lambda body,status=200: route.fulfill(status=status, content_type="application/json", body=json.dumps(body))
        tail=path.split("/v1/")[-1]
        if m=="GET" and path.startswith("/rest/v1/"):
            table=tail
            extra=None
            if table=="clients": extra=s.clients
            elif table=="client_contacts":
                cid=(q.get("client_id") or [""])[0].replace("eq.","")
                extra=[c for c in s.contacts if not cid or c["client_id"]==cid]
            elif table=="opportunities": extra=s.opps
            fake_ids={o["id"] for o in s.opps}
            oid=(q.get("opportunity_id") or [""])[0].replace("eq.","")
            if table in("opportunity_proposals","opportunity_proposal_revisions","opportunity_events") and oid in fake_ids:
                rows=[s.drafts[oid]] if table=="opportunity_proposals" and oid in s.drafts else []
                if "vnd.pgrst.object" in (r.headers.get("accept") or ""):
                    return await (js(rows[0]) if rows else js({"code":"PGRST116","details":"The result contains 0 rows","hint":None,"message":"JSON object requested, multiple (or no) rows returned"},406))
                return await js(rows)
            if table=="opportunity_proposals" and not oid:
                resp=await route.fetch(); body=await resp.json()
                return await js(body+[{"opportunity_id":k} for k in s.drafts])
            if extra:
                resp=await route.fetch(); body=await resp.json()
                if isinstance(body,list): return await js(body+extra)
                return await route.fulfill(response=resp)
            return await route.continue_()
        body=None
        try: body=r.post_data_json
        except Exception: pass
        if tail=="rpc/receive_enquiry" and "rpc/save_opportunity" in s.fail: s.calls.append(("rpc/save_opportunity","FAILED")); return await js(s.fail["rpc/save_opportunity"],400)
        if tail in s.fail: s.calls.append((tail,"FAILED")); return await js(s.fail[tail],400)
        if m=="POST" and tail=="clients":
            row={"id":str(uuid.uuid4()),"tenant_id":T,"active":True,"version":1,"profile":{},"group_id":None,"client_reference":None,"display_reference":"CLI-9999","verified_at":None,"verification_source":None,"contact_name":None,"contact_email":None,**body}
            s.clients.append(row); s.calls.append(("clients",body)); return await js((row if "vnd.pgrst.object" in (r.headers.get("accept") or "") else [row]) if "return=representation" in (r.headers.get("prefer") or "") else None,201)
        if m=="POST" and tail=="client_contacts":
            row={"id":str(uuid.uuid4()),"active":True,"version":1,"position":"","email":None,"telephone":"","division":"","roles":[],**body}
            s.contacts.append(row); s.calls.append(("client_contacts",body)); return await js((row if "vnd.pgrst.object" in (r.headers.get("accept") or "") else [row]) if "return=representation" in (r.headers.get("prefer") or "") else None,201)
        # A new enquiry is logged through receive_enquiry (reference on receipt); it is recorded here under the same name as an edit.
        if m=="POST" and tail in("rpc/save_opportunity","rpc/receive_enquiry"):
            d=body["_data"]; s.calls.append(("save_opportunity",body))
            if body.get("_opportunity"):
                o=next(x for x in s.opps if x["id"]==body["_opportunity"]); o.update(d); o["version"]+=1; return await js(o["id"])
            o={"id":str(uuid.uuid4()),"close_reason":"","closed_on":None,"project_id":None,"final_fee":None,"final_budget_hours":None,"version":1,"created_at":"2026-12-20T10:00:00+00:00","reference":None,**d}
            s.opps.append(o); return await js({"id":o["id"],"reference":None} if tail=="rpc/receive_enquiry" else o["id"])
        if m=="POST" and tail=="rpc/save_proposal_draft":
            oid=body["_opportunity"]; cur=s.drafts.get(oid); exp=body.get("_expected_version")
            s.calls.append(("save_proposal_draft",body))
            if (cur["version"] if cur else None)!=exp: return await js({"code":"P0001","message":"STALE_RECORD: changed by someone else","details":None,"hint":None},400)
            v=(cur["version"] if cur else 0)+1
            s.drafts[oid]={"content":body["_content"],"version":v,"updated_at":"2026-12-20T10:05:00+00:00","resume_step":body.get("_step",0),"opportunity_id":oid}
            return await js(v)
        if m in("POST","PATCH","DELETE","PUT") and (("/rest/v1/" in path and "/rpc/" not in path) or re.search(r"rpc/(save_|log_|set_|confirm_|finalise_|reserve_|complete_|submit_|verify_|record_|add_|remove_|assign_|register_|decide_|move_|create_|revoke_)",tail) or ("/storage/v1/object/" in path and "/sign/" not in path and m!="GET")):
            s.blocked.append((m,tail)); return await route.abort()
        return await route.continue_()
