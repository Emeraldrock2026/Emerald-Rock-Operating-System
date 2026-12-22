"""Fully mocked page checks: every data request the browser makes is answered here from made-up records.
The handler is installed before the first navigation. Nothing is forwarded to the database: an unmocked read is answered
empty and listed, an unmocked save is refused and listed, and server functions are stopped. Only the sign-in session
itself (/auth/) and the app's own pages and code from the local dev server go through. Uses a made-up business id."""
import json, re, uuid
from urllib.parse import urlparse, parse_qs
B="http://localhost:8080"
T="00000000-0000-4000-8000-00000000f900"
U=lambda n:str(uuid.UUID(int=0xF900+n))
WRITE_RPC=re.compile(r"^(save_|log_|set_|confirm_|finalise_|reserve_|receive_|complete_|submit_|verify_|record_|add_|remove_|assign_|register_|decide_|move_|create_|revoke_|approve_|return_|issue_|close_|cancel_|generate_)")
PGRST116={"code":"PGRST116","details":"The result contains 0 rows","hint":None,"message":"JSON object requested, multiple (or no) rows returned"}
def refusal(code,msg): return {"code":"P0001","message":f"{code}: {msg}","details":None,"hint":None}
class Refuse(Exception):
    def __init__(s, body, status=400): s.body=body; s.status=status
class Strict:
    def __init__(s, role="owner_admin", commercial=True, modules=("clients_projects","resource_planning","commercial")):
        s.role=role; s.commercial=commercial; s.modules=list(modules)
        s.tables={}; s.rpcs={}; s.posts={}   # name -> handler; see handle()
        s.calls=[]; s.empty=[]; s.refused=[]; s.forwarded=[]; s.stopped=[]; s.reads=[]
    def called(s,name): return [b for n,b in s.calls if n==name]
    def session(s, tail, u, one):
        if tail=="tenant_memberships":
            if "tenants(" in u: return [{"id":U(1),"tenant_id":T,"role":s.role,"status":"active","tenants":{"display_name":"ZZ Test Business","business_name":"ZZ Test Business Ltd","status":"active","is_demo":True}}]
            if "commercial_access" in u and "email" not in u: return {"id":U(1),"role":s.role,"status":"active","commercial_access":s.commercial}
            return []
        if tail=="tenants":
            if "project_prefix" in u: return {"project_prefix":"ZZT"}
            if "timezone" in u and "brand_colour" not in u: return {"timezone":"Europe/London"}
            return {"id":T,"business_name":"ZZ Test Business Ltd","display_name":"ZZ Test Business","brand_colour":"#0f5132","accent_colour":"#c9a227","logo_path":None,"logo_dark_path":None,"default_appearance":"light","version":1,"timezone":"Europe/London","base_currency":"GBP","status":"active","is_demo":True}
        if tail=="tenant_modules": return [{"module_id":m,"enabled":True} for m in s.modules]
        return None
    async def handle(s, route):
        r=route.request; u=r.url; pu=urlparse(u); host=pu.hostname or ""
        if host in("localhost","127.0.0.1"):
            if "/_serverFn/" in pu.path: s.stopped.append(pu.path[:60]); return await route.abort()
            return await route.continue_()
        if "supabase.co" not in host:
            if host.endswith("googleapis.com") or host.endswith("gstatic.com"): return await route.continue_()
            s.stopped.append(host); return await route.abort()
        if pu.path.startswith("/auth/"): return await route.continue_()
        m=r.method; tail=pu.path.split("/v1/")[-1]; q=parse_qs(pu.query); one="vnd.pgrst.object" in (r.headers.get("accept") or "")
        async def js(body,status=200): await route.fulfill(status=status, content_type="application/json", body=json.dumps(body), headers={"content-range":"0-0/*"})
        async def answer(v):
            if one and (v is None or v==[]): return await js(PGRST116,406)
            if one and isinstance(v,list): return await js(v[0])
            return await js(v)
        body=None
        try: body=r.post_data_json
        except Exception: pass
        try:
            if "/storage/" in pu.path:
                if m in("GET","HEAD"): s.empty.append("storage"); return await js([])
                s.refused.append((m,"storage")); return await js({"message":"not in this check"},400)
            if tail.startswith("rpc/"):
                name=tail[4:]
                if name in("is_platform_admin","claim_platform_admin"): return await js(False)
                if name in s.rpcs:
                    s.calls.append((name,body)); return await js(s.rpcs[name](body))
                if WRITE_RPC.match(name): s.refused.append((m,name)); return await js(refusal("NOT_IN_CHECK","this save is not part of the check"),400)
                s.empty.append(name); return await js(None)
            if m in("GET","HEAD"):
                s.reads.append(tail); v=s.session(tail,u,one)
                if v is not None: return await answer(v)
                if tail in s.tables:
                    h=s.tables[tail]; return await answer(h(q,u) if callable(h) else h)
                s.empty.append(tail); return await answer([])
            if m=="POST" and tail in s.posts:
                s.calls.append((tail,body)); row=s.posts[tail](body)
                rep="return=representation" in (r.headers.get("prefer") or "")
                return await js((row if one else [row]) if rep else None,201)
            s.refused.append((m,tail)); return await js({"message":"this save is not part of the check"},400)
        except Refuse as e:
            return await js(e.body,e.status)
    def report(s):
        print("forwarded to the database:",s.forwarded,"| unexpected saves refused:",s.refused,"| server functions and other hosts stopped:",sorted(set(s.stopped)))
        print("reads answered empty (not needed by the check):",sorted(set(s.empty)))
        return not s.forwarded and not s.refused
