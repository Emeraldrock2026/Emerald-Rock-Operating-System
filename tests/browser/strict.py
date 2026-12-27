"""Fully mocked page checks: every data request the browser makes is answered here from made-up records.
The handler is installed before the first navigation. Nothing is forwarded to the database: an unmocked read is answered
empty and listed, an unmocked save is refused and listed, and server functions are stopped. Sign-in is synthetic too. Only the app's own pages and code from the local dev server go through. Uses a made-up business id."""
import json, re, uuid, base64, time, inspect
from urllib.parse import urlparse, parse_qs
B="http://localhost:8080"
DRAFT="/_port_8001"
T="00000000-0000-4000-8000-00000000f900"
U=lambda n:str(uuid.UUID(int=0xF900+n))
WRITE_RPC=re.compile(r"^(save_|log_|set_|confirm_|finalise_|reserve_|receive_|complete_|submit_|verify_|record_|add_|remove_|assign_|register_|decide_|move_|create_|revoke_|approve_|return_|issue_|close_|cancel_|generate_)")
STAGES=["enquiry","onboarding","proposal","appointment","mobilisation","delivery","closeout","archive"]
GUIDANCE={k:{"version":0,"content":{"guidance":f"Guidance for {k}.","example":f"Example for {k}.","pitfalls":[f"Pitfall for {k}"],"checklist":[{"key":f"{k}_must","text":f"Mandatory check for {k}","mandatory":True},{"key":f"{k}_may","text":f"Recommended check for {k}","mandatory":False}]}} for k in STAGES}
# Made-up master settings in the shape the database returns. The rate card figures are the ones Dan gave on 23/12/2026.
MASTER={"grades":[{"grade":"Managing Director","rate":9900,"max":None},{"grade":"Planning Consultant","rate":7700,"max":None},{"grade":"Forensic Planning","rate":9200,"max":11650}],"founder_rate":7500,
 "options":{"software":["Primavera P6","Asta Powerproject","Other"]},"contracts":[{"key":"nec","label":"NEC","terms":["Clause 31 – first programme for acceptance","Clause 62 – quotation support for compensation events"],"note":"The client's construction contract."},{"key":"jct","label":"JCT","terms":["Contract Programme"],"note":""}],
 "defaults":{"invoice":"last_thursday","invoice_detail":"","payment_days":14,"valid_days":14,"vat":"add_20","day_qty":800,"lunch_minutes":60,"overtime":"Hours beyond 8 in a day are overtime, subject to the client's requirements.","mileage_pence":55,"expenses":"Other expenses are charged at cost, with receipts provided."},"services":{}}
def state(stage, **over):
    d={"id":U(700),"version":1,"stage":stage,"opportunity_id":None,"project_id":None,"onboarding_id":None,"on_hold":False,"hold_reason":"","action":"","action_owner_id":None,"action_due":None,"evidence":"",
       "facts":{},"missing":[],"checks_missing":[f"check:{stage}_must"],"ticked":[],"events":[],"can_act":True,"director":True,"pipeline":True}
    d.update(over); return d
PGRST116={"code":"PGRST116","details":"The result contains 0 rows","hint":None,"message":"JSON object requested, multiple (or no) rows returned"}
def refusal(code,msg): return {"code":"P0001","message":f"{code}: {msg}","details":None,"hint":None}
class Refuse(Exception):
    def __init__(s, body, status=400): s.body=body; s.status=status
# A fabricated, origin-scoped session. No account is created or authenticated against the real service.
FAKE_USER = {"id": U(91), "email": "owner@fictional.test", "aud": "authenticated", "role": "authenticated", "app_metadata": {}, "user_metadata": {}, "created_at": "2026-12-23T00:00:00Z"}
def fake_session():
    enc=lambda d:base64.urlsafe_b64encode(json.dumps(d).encode()).decode().rstrip("=")
    return {"access_token": enc({"alg":"HS256","typ":"JWT"})+"."+enc({"sub":U(91),"exp":int(time.time())+3600,"role":"authenticated"})+".fictional-signature", "refresh_token":"fictional-refresh", "expires_in":3600,"expires_at":int(time.time())+3600,"token_type":"bearer","user":FAKE_USER}
async def auth_reply(route):
    result = FAKE_USER if route.request.url.endswith("/user") else fake_session()
    await route.fulfill(content_type="application/json", body=json.dumps(result))
async def isolated_context(browser, **options):
    ctx=await browser.new_context(**options)
    session=json.dumps(fake_session())
    await ctx.add_init_script("""(() => { if (location.origin !== 'http://localhost:8080') return; const old = Storage.prototype.getItem; const s = %s; Storage.prototype.getItem = function(k) { return k.startsWith('sb-') && k.endsWith('-auth-token') ? JSON.stringify(s) : old.call(this,k); }; })();""" % session)
    # A second safety boundary, before navigation: no outside host and no server-side call can pass an incomplete page mock.
    async def guard(route):
        u=urlparse(route.request.url)
        if u.hostname in ("localhost","127.0.0.1") and (u.port or 80)==8080 and "/_serverFn/" not in u.path: return await route.continue_()
        if u.path.removeprefix(DRAFT).startswith("/auth/v1/"): return await auth_reply(route)
        return await route.abort()
    await ctx.route("**/*",guard)
    return ctx
class Strict:
    def __init__(s, role="owner_admin", commercial=True, modules=("clients_projects","resource_planning","commercial")):
        s.role=role; s.commercial=commercial; s.modules=list(modules)
        s.tables={}; s.rpcs={}; s.posts={}; s.patches={}   # name -> handler; see handle()
        s.urls=[]   # every read as "table?query", to check which columns a page asked for
        s.plansure_state="not_configured"; s.plansure_read=None
        s.serverfn=None; s.calls=[]; s.empty=[]; s.refused=[]; s.forwarded=[]; s.stopped=[]; s.reads=[]
        # The commission workflow is on every enquiry and project page, so it has made-up answers unless a check supplies its own.
        s.rpcs["commission_state"]=s.default_state; s.rpcs["workflow_guidance_current"]=lambda b: GUIDANCE
        s.rpcs["commission_settings_current"]=lambda b: {"settings":MASTER,"version":1}
    def default_state(s, b):
        director=s.role=="owner_admin" and s.commercial
        if not director and not b.get("_project"): raise Refuse(refusal("NOT_AUTHORISED","enquiries are for Owner/Admins"))
        return state("appointment" if b.get("_opportunity") else "delivery", opportunity_id=b.get("_opportunity") if director else None, project_id=b.get("_project"), pipeline=director, director=s.role=="owner_admin", can_act=s.role!="employee")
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
        if host in("localhost","127.0.0.1") and (pu.port or 80)!=8080: s.stopped.append(f"{host}:{pu.port}"); return await route.abort()
        if host in("localhost","127.0.0.1"):
            if "/_serverFn/" in pu.path:
                # PlanSure's two server calls, made only from its own page. By default the reader is "not deployed", as it is today;
                # a check may say otherwise and supply the reader's answer. The real reader and the real server are never reached.
                if urlparse(r.headers.get("referer") or "").path.endswith("/integrity"):
                    try: raw=r.post_data or ""
                    except Exception: raw=(r.post_data_buffer or b"").decode("latin-1")
                    done=lambda v: route.fulfill(status=200, content_type="application/json", body=json.dumps({"result":v,"error":None,"context":{}}))
                    if 'name="file"' in raw:
                        s.calls.append(("plansure_read",raw))
                        value=s.plansure_read(raw) if s.plansure_read else {"ok":False,"code":"not_configured"}
                        if inspect.isawaitable(value): value=await value
                        return await done(value)
                    if '"tenantId"' in raw and '"messages"' not in raw:
                        s.calls.append(("plansure_status",raw)); return await done({"state":s.plansure_state})
                # A check may supply a stand-in for the server side; otherwise the call is stopped. Either way nothing reaches the server.
                if s.serverfn:
                    raw=r.post_data or ""; s.calls.append(("serverfn",raw))
                    return await route.fulfill(status=200, content_type="application/json", body=json.dumps({"result":s.serverfn(raw),"error":None,"context":{}}))
                s.stopped.append(pu.path[:60]); return await route.abort()
            return await route.continue_()
        # In a draft the app's backend is the preview host under /_port_8001; it is answered here like any other backend, never forwarded.
        if pu.path.startswith(DRAFT+"/"): pu=pu._replace(path=pu.path[len(DRAFT):])
        elif "supabase.co" not in host and not host.endswith(".lovable.cloud"):
            if host.endswith("googleapis.com") or host.endswith("gstatic.com"): s.stopped.append(host); return await route.abort()
            s.stopped.append(host); return await route.abort()
        if pu.path.startswith("/auth/"): return await auth_reply(route)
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
                if name in ("leave_policy","river_access") and name in s.rpcs: return await js(s.rpcs[name](body))
                if name=="leave_policy" and name not in s.rpcs: return await js({"code":"PGRST202","message":"Function not in old schema"},404)
                if name=="river_access" and name not in s.rpcs: return await js({"ready":False,"owner":False,"ownerEstablished":False,"allowed":False,"emergencyOff":False,"scopes":[]})
                if name in("is_platform_admin","claim_platform_admin"): return await js(False)
                if name in s.rpcs:
                    s.calls.append((name,body)); return await js(s.rpcs[name](body))
                if WRITE_RPC.match(name): s.refused.append((m,name)); return await js(refusal("NOT_IN_CHECK","this save is not part of the check"),400)
                s.empty.append(name); return await js(None)
            if m in("GET","HEAD"):
                s.reads.append(tail); s.urls.append(tail+"?"+pu.query); v=s.session(tail,u,one)
                if v is not None: return await answer(v)
                if tail in s.tables:
                    h=s.tables[tail]; return await answer(h(q,u) if callable(h) else h)
                s.empty.append(tail); return await answer([])
            if m=="POST" and tail in s.posts:
                s.calls.append((tail,body)); row=s.posts[tail](body)
                rep="return=representation" in (r.headers.get("prefer") or "")
                return await js((row if one else [row]) if rep else None,201)
            if m=="PATCH" and tail in s.patches:
                s.calls.append((tail,{"query":{k:v[0] for k,v in q.items()},"body":body})); return await js(s.patches[tail](q,body))
            s.refused.append((m,tail)); return await js({"message":"this save is not part of the check"},400)
        except Refuse as e:
            return await js(e.body,e.status)
    def report(s):
        print("forwarded to the database:",s.forwarded,"| unexpected saves refused:",s.refused,"| server functions and other hosts stopped:",sorted(set(s.stopped)))
        print("reads answered empty (not needed by the check):",sorted(set(s.empty)))
        return not s.forwarded and not s.refused
