"""Diary, My Team and My Space: page checks with made-up people, projects, bookings, whereabouts, flags and training. Every read these pages
make is mocked and every write is kept in this script's memory, so nothing reaches the database.
Run: python3 tests/browser/diary/diary.py [width] (1280 by default, 390 for a phone)."""
import asyncio, sys, json, re, uuid
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
from urllib.parse import urlparse, parse_qs
from playwright.async_api import async_playwright, expect
from lovable_playwright_defaults import signed_in_context
W=int(sys.argv[1]) if len(sys.argv)>1 else 1280
PHONE=W<768
T="9dc6a64c-5c2c-4b23-885c-a1fed0adc2a7"; B="http://localhost:8080"
TD=datetime.now(ZoneInfo("Europe/London")).date()
dt=lambda n:TD+timedelta(days=n); d=lambda n:dt(n).isoformat(); uk=lambda n:dt(n).strftime("%d/%m/%Y")
DOW=["Mon","Tue","Wed","Thu","Fri","Sat","Sun"]; lab=lambda n:f"{DOW[dt(n).weekday()]} {uk(n)}"
mon=lambda n:(dt(n)-timedelta(days=dt(n).weekday())); muk=lambda n,add=0:(mon(n)+timedelta(days=add)).strftime("%d/%m/%Y")
E1,E2,E3,E4=[str(uuid.UUID(int=0xE10+i)) for i in range(4)]; P1,P2=[str(uuid.UUID(int=0xA10+i)) for i in range(2)]
PEOPLE=[(E1,"ZZ Alex Planner"),(E2,"ZZ Bea Parttime"),(E3,"ZZ Cy Nopattern"),(E4,"ZZ Dee Full")]
PATTERNS={E1:[8]*7,E2:[6]*7,E4:[8]*7}
PROJECTS=[(P1,"ZZ-26-0001-RES-PLN","ZZ Tower Wharf","active"),(P2,"ZZ-26-0002-RES-PLN","ZZ Mill Lane","active")]
PRIVATE="ZZ private thought nobody else reads"
ok=0
def passed(m):
    global ok; ok+=1; print("PASS",m)
class S: role=None; work=[]; internal=[]; where=[]; notes=[]; myflags=[]; inbox=[]; manager=None; writes=[]; blocked=[]; reads=[]; sent=[]
def seed():
    a=lambda e,p,n,h:{"id":str(uuid.uuid4()),"employee_id":e,"project_id":p,"allocation_date":d(n),"hours":h,"note":None,"needs_review":False,"version":1}
    S.work=[a(E1,P1,0,5),a(E1,P1,1,6),a(E1,P2,1,4),a(E1,P2,2,3),a(E2,P2,0,6),a(E4,P1,0,8),a(E4,P1,1,8)]
    S.internal=[{"id":str(uuid.uuid4()),"employee_id":E1,"activity":"training","allocation_date":d(0),"hours":1,"note":"ZZ course","needs_review":False,"version":1}]
    S.where=[{"employee_id":E2,"day":d(0),"place":"office","detail":""},{"employee_id":E4,"day":d(1),"place":"on_site","detail":""}]
    S.inbox=[{"id":str(uuid.uuid4()),"from":"ZZ Bea Parttime","flag_date":d(0),"message":"ZZ lift is out of order","status":"open","raised_at":datetime.now().isoformat()+"Z","resolved_at":None,"resolved_by_me":False,"resolution_note":"","version":1}]
TR=lambda i,e,title,kind,status,exp:{"id":str(uuid.UUID(int=0xC10+i)),"employee_id":e,"kind":kind,"title":title,"provider":"","status":status,"target_on":None,"completed_on":d(-200) if status=="completed" else None,"expires_on":exp,"notes":"","version":1}
TRAINING=[TR(1,E1,"ZZ First aid","certification","completed",d(-20)),TR(2,E1,"ZZ SMSTS","certification","completed",d(10)),TR(3,E1,"ZZ CSCS card","certification","completed",None),TR(4,E1,"ZZ Excel","course","planned",None),TR(5,E4,"ZZ IPAF","certification","completed",d(-3)),TR(6,E1,"ZZ First aid","certification","completed",None)]
def ranged(rows,q,col):
    lo=hi=None
    for v in q.get(col,[]):
        if v.startswith("gte."): lo=v[4:]
        if v.startswith("lte."): hi=v[4:]
    out=[r for r in rows if (lo is None or r[col]>=lo) and (hi is None or r[col]<=hi)]
    if S.role=="employee": out=[r for r in out if r["employee_id"]==E1]
    return out if q.get("offset",["0"])[0]=="0" else []
PERSON=lambda i,n:{"id":i,"full_name":n,"job_title":"ZZ Planner","email":None,"active":True,"user_id":None,"version":1}
async def handle(route):
    r=route.request; u=r.url
    if "supabase.co" not in u or "/auth/" in u: return await route.continue_()
    m=r.method; pu=urlparse(u); tail=pu.path.split("/v1/")[-1]; q=parse_qs(pu.query); name=tail.replace("rpc/","")
    js=lambda body,status=200: route.fulfill(status=status, content_type="application/json", body=json.dumps(body))
    eq=lambda k:q.get(k,["eq."])[0][3:]
    if m in("GET","HEAD"):
        S.reads.append((tail,"employee_id" in q))
        if tail=="employees":
            if "user_id" in q: return await js({**PERSON(E1,"ZZ Alex Planner"),"user_id":eq("user_id")})
            return await js([PERSON(i,n) for i,n in PEOPLE if S.role!="employee" or i==E1])
        if tail=="working_patterns": return await js([{"id":str(uuid.uuid4()),"employee_id":e,"effective_from":"2020-01-06",**{k+"_hours":h for k,h in zip(["mon","tue","wed","thu","fri","sat","sun"],hs)}} for e,hs in PATTERNS.items()])
        if tail=="projects" and "number_id" in u: return await js([{"id":i,"reference":ref,"name":nm,"client_id":None,"project_manager_id":None,"status":st,"start_date":d(-200),"planned_finish_date":d(400),"scope":"","version":1,"number_id":None,"sector_code":None,"service_code":None} for i,ref,nm,st in PROJECTS])
        if tail=="project_reference_aliases": return await js([])
        if tail=="calendar_closures": return await js([{"id":str(uuid.uuid4()),"kind":"shutdown","name":"ZZ Shutdown","starts_on":d(3),"ends_on":d(3)}])
        if tail=="allocations": return await js(ranged(S.work,q,"allocation_date"))
        if tail=="internal_allocations": return await js(ranged(S.internal,q,"allocation_date"))
        if tail=="diary_whereabouts": return await js(ranged(S.where,q,"day"))
        if tail=="diary_entries": return await js(S.notes)
        if tail=="leave_periods": return await js([])
        if tail=="leave_requests": return await js([{"id":str(uuid.UUID(int=0xD10)),"period_id":str(uuid.UUID(int=0xD11)),"starts_on":d(2),"ends_on":d(2),"hours":8,"status":"approved","note":"ZZ private reason","decision_note":"","requested_at":None,"decided_at":None,"version":1}] if eq("employee_id")==E1 else [])
        if tail=="training_records": return await js([t for t in TRAINING if ("employee_id" not in q and S.role!="employee") or t["employee_id"]==eq("employee_id")] if q.get("offset",["0"])[0]=="0" else [])
        if tail in("check_ins","check_in_actions","performance_reviews","timesheets"): return await js([])
        if tail=="tenant_memberships" and S.role and "commercial_access" in u and "role" in u and "email" not in u: return await js({"id":str(uuid.UUID(int=400)),"role":S.role,"status":"active","commercial_access":False})
        return await route.continue_()
    body=r.post_data_json if r.post_data else None
    if name=="my_project_client_names": return await js([])
    if name=="availability_blocks": return await js([{"employee_id":E1,"day":d(2)}] if body["_from"]<=d(2)<=body["_to"] else [])
    if name=="approval_summary": return await js({"approver":False,"admin":S.role!="employee","time_on":True,"timesheets":0,"leave":0})
    if name=="approval_inbox": return await js({"admin":S.role!="employee","time_on":True,"leave":[],"timesheets":[]})
    if name=="training_matrix": return await js({"scope":"all" if S.role!="employee" else "reports","can_edit":S.role!="employee","me":E1,"people":[{"id":E2,"full_name":"ZZ Bea Parttime","job_title":""}],"records":[]})
    if name=="employee_onboarding": return await js({"role":"none","me":E1,"plans":[],"mine":None})
    if name=="employee_hr_documents": return await js({"items":[]})
    if name=="my_line_manager": return await js(S.manager)
    if name=="my_manager_flags": return await js(S.myflags)
    if name=="manager_flag_inbox": return await js(S.inbox)
    if name=="raise_manager_flag":
        S.sent.append(body)
        if not S.manager: return await js({"message":"FLAG_NO_MANAGER: you have no active line manager to flag this to","code":"P0001"},400)
        if not any(f["request"]==body["_request_id"] for f in S.myflags):
            S.myflags.insert(0,{"id":str(uuid.uuid4()),"request":body["_request_id"],"flag_date":body["_date"],"message":body["_message"],"status":"open","raised_at":datetime.now().isoformat()+"Z","resolved_at":None,"resolved_by_me":False,"resolution_note":"","recipient":S.manager["name"],"recipient_current":True,"version":1})
        S.writes.append(("flag",body)); return await js(S.myflags[0]["id"])
    if name=="resolve_manager_flag":
        hit=[f for f in S.myflags+S.inbox if f["id"]==body["_flag"] and f["version"]==body["_expected_version"] and f["status"]=="open"]
        if not hit: return await js({"message":"STALE_RECORD: changed by someone else","code":"P0001"},400)
        hit[0].update(status="resolved",resolved_at=datetime.now().isoformat()+"Z",resolved_by_me=True,resolution_note=body["_note"],version=hit[0]["version"]+1); S.writes.append(("resolve",body)); return await js(hit[0]["version"])
    if tail=="diary_whereabouts":
        if m=="POST":
            assert body["employee_id"]==E1, "only the person's own whereabouts may be written"
            S.where=[w for w in S.where if not (w["employee_id"]==E1 and w["day"]==body["day"])]+[{k:body[k] for k in("employee_id","day","place","detail")}]
            S.writes.append(("where",body)); return await route.fulfill(status=201, content_type="application/json", body="")
        if m=="DELETE":
            assert eq("employee_id")==E1
            S.where=[w for w in S.where if not (w["employee_id"]==E1 and w["day"]==eq("day"))]; S.writes.append(("where-clear",eq("day"))); return await route.fulfill(status=204, body="")
    if tail=="diary_entries" and m=="POST":
        S.notes.append({**body,"id":str(uuid.uuid4()),"version":1}); S.writes.append(("note",body)); return await route.fulfill(status=201, content_type="application/json", body="")
    if m in("PATCH","DELETE","PUT") or (m=="POST" and (not tail.startswith("rpc/") or re.match(r"(set|record|create|confirm|generate|issue|cancel|save|reverse|update|delete|remove|add|move|decide|request|raise|resolve)_",name))): S.blocked.append((m,tail)); return await route.abort()
    return await route.continue_()
async def main():
    seed()
    async with async_playwright() as p:
        b=await p.chromium.launch(headless=True); ctx=await signed_in_context(b, viewport={"width":W,"height":1800 if not PHONE else 900}); page=await ctx.new_page()
        await page.route("**/*", handle)
        page.on("pageerror", lambda e: print("PAGEERROR", str(e)[:400])); page.on("console", lambda m: print("CONSOLE", m.text[:300]) if m.type=="error" and "404" not in m.text and "400" not in m.text else None)
        dlg=page.get_by_role("dialog"); main_=page.locator("main")
        shot=lambda n: page.screenshot(path=f"/tmp/browser/diary/{n}_{W}.png")
        try:
            # ===== My Team: read-only workload =====
            tsum=page.get_by_role("status",name="Workload summary"); look=page.get_by_role("group",name="Lookahead"); key=page.get_by_role("region",name="Colour key")
            tday=lambda who,n: page.get_by_role("button",name=f"{who}, {lab(n)}").filter(visible=True)
            rowsel="tbody tr" if not PHONE else "ul[aria-label^='Plan from'] > li"; rows=page.locator(rowsel).filter(visible=True); alex=rows.filter(has_text="ZZ Alex Planner")
            await page.goto(f"{B}/t/{T}/team"); await expect(tsum).to_contain_text("h booked",timeout=40000)
            await expect(page.get_by_role("heading",name="Team workload",level=1)).to_be_visible(); await shot("team4")
            await expect(tsum).to_contain_text(f"{muk(0)} to {muk(0,27)}"); await expect(tsum).to_contain_text("4 weeks, Monday to Sunday"); await expect(look.get_by_role("button",name="4 weeks")).to_have_attribute("aria-pressed","true")
            await expect(alex.get_by_role("button",name=re.compile("^Open the week of")).filter(visible=True) if PHONE else page.get_by_role("columnheader",name=re.compile("^Open the week of"))).to_have_count(4)
            await expect(alex).to_contain_text(re.compile(r"\d+ of \d+ h")); await expect(alex.get_by_role("img",name=re.compile("^Mix of work: .*26-0001.*TRAIN 1 h"))).to_be_visible()
            await expect(tsum).to_contain_text("1 clash day on leave or closure days"); await expect(tsum).to_contain_text("2 h over-booked")
            await expect(key.get_by_role("button")).to_have_count(0); await expect(key.get_by_text("ZZ Tower Wharf")).to_be_visible(); await expect(page.get_by_text("Drag a chip")).to_have_count(0)
            await look.get_by_role("button",name="8 weeks").click(); await expect(tsum).to_contain_text(f"{muk(0)} to {muk(0,55)}"); await page.get_by_role("button",name="Next 4 weeks").click(); await expect(tsum).to_contain_text(f"{muk(28)} to {muk(28,55)}")
            await page.get_by_role("button",name="Today",exact=True).click(); await expect(tsum).to_contain_text(f"{muk(0)} to {muk(0,55)}")
            await look.get_by_role("button",name="1 week").click(); await expect(tsum).to_contain_text(f"{muk(0)} to {muk(0,6)}"); await expect(page).to_have_url(re.compile("weeks=1")); await shot("team1")
            c=tday("ZZ Alex Planner",0); await expect(c).to_have_accessible_name(re.compile("6 of 8 hours booked, 2 hours free$")); await expect(c).to_contain_text("26-0001"); await expect(c).to_contain_text("TRAIN"); await expect(c).to_contain_text("2 h free")
            await expect(tday("ZZ Bea Parttime",0)).to_have_accessible_name(re.compile("working: Office$")); await expect(tday("ZZ Bea Parttime",0)).to_contain_text("Office")
            await page.get_by_label("Start from (Monday of)").fill(d(2)); await expect(tsum).to_contain_text(f"{muk(2)} to {muk(2,6)}")
            await expect(tday("ZZ Alex Planner",2)).to_have_accessible_name(re.compile("unavailable, 3 of 0 hours booked, clash: work booked here needs moving$"))
            await tday("ZZ Alex Planner",2).click(); await expect(dlg).to_contain_text(f"ZZ Alex Planner · {lab(2)}"); await expect(dlg).to_contain_text("Unavailable"); await expect(dlg).to_contain_text("Clash"); await expect(dlg).to_contain_text("ZZ Mill Lane"); await expect(dlg).to_contain_text("Whereabouts not set by this person")
            await expect(dlg).not_to_contain_text("ZZ private reason"); await expect(dlg.get_by_role("button",name=re.compile("Add|Save|Confirm|Remove|Fill"))).to_have_count(0); await expect(dlg.get_by_role("link",name="Edit in the Planner")).to_be_visible(); await expect(dlg.locator("input,select,textarea")).to_have_count(0)
            await dlg.get_by_role("button",name="Close").first.click(); await expect(dlg).to_have_count(0)
            await page.get_by_label("Start from (Monday of)").fill(d(3)); await expect(tday("ZZ Dee Full",3)).to_have_accessible_name(re.compile("closed: ZZ Shutdown, 0 of 0 hours booked$"))
            await page.get_by_role("button",name="Gaps only").click(); await expect(rows.filter(has_text="ZZ Cy Nopattern")).to_have_count(0); await expect(alex).to_have_count(1); await page.reload(); await expect(tsum).to_contain_text("h booked",timeout=40000); await expect(page.get_by_role("button",name="Gaps only")).to_have_attribute("aria-pressed","true"); await expect(rows.filter(has_text="ZZ Cy Nopattern")).to_have_count(0)
            tr=page.get_by_role("region",name="Training and qualifications"); await expect(tr).to_contain_text("2 expired · 1 due within 30 days · 2 with no expiry date")
            await expect(tr.get_by_role("link",name="Open training matrix")).to_have_attribute("href",re.compile("/people/training$"))
            for t in ["ZZ Dee Full · ZZ IPAF","ZZ Alex Planner · ZZ First aid","Expired 3 days ago","Due soon",f"Expires in 10 days · {uk(10)}","ZZ Alex Planner · ZZ CSCS card","No expiry date recorded"]: await expect(tr).to_contain_text(t)
            await expect(tr).not_to_contain_text("ZZ Excel"); await expect(page.get_by_role("region",name="Needs attention")).to_contain_text("ZZ Alex Planner")
            assert not S.writes, S.writes
            passed("My Team: opens on 4 weeks from Monday with weekly booked/available, free hours, clash and over-booking totals and each person's colour mix; 1/8 weeks, Next, Today and the date picker; day drill-in is read-only with leave shown without its reason, closures apart and whereabouts; Gaps only survives a reload; no chips to drag; training expiry lists expired, due soon and missing dates apart; nothing written")

            # ===== Diary: own week, whereabouts, private notes, flags =====
            wsum=page.get_by_role("status",name="Week summary"); dday=lambda n: page.get_by_role("listitem",name=lab(n),exact=True)
            where=lambda n: page.get_by_role("combobox",name=f"Where I'm working on {lab(n)}")
            async def diary(n=0):
                await page.goto(f"{B}/t/{T}/people/me?section=diary"); await expect(wsum).to_contain_text("planned",timeout=40000)
                if mon(n)!=mon(0): await page.get_by_label("Start from (Monday of)").fill(d(n)); await expect(wsum).to_contain_text(f"{muk(n)} to {muk(n,6)}")
            lr=len([x for x in S.reads if x[0]=="leave_requests"]); await diary(); await shot("diary")
            for t in ["26-0001","TRAIN","6 of 8 h planned","2 h free","ZZ Tower Wharf","Training"]: await expect(dday(0)).to_contain_text(t)
            await expect(dday(0)).to_have_attribute("aria-current","date")
            await expect(page.get_by_label(f"Planned work on {lab(0)}").get_by_role("button")).to_have_count(0); await expect(main_.locator("[draggable=true]")).to_have_count(0)
            await diary(1); await expect(dday(1)).to_contain_text("Over 2 h"); await expect(dday(1)).to_contain_text("26-0002")
            await diary(2); await expect(dday(2)).to_contain_text("Leave"); await expect(dday(2)).to_contain_text("Clash"); await expect(main_).not_to_contain_text("ZZ private reason")
            await diary(3); await expect(dday(3)).to_contain_text("Closed"); await expect(dday(3)).not_to_contain_text("free")
            assert len([x for x in S.reads if x[0]=="leave_requests"])==lr, "the Diary week must use availability, not leave records"
            await diary(); await expect(where(0)).to_contain_text("Not set"); await where(0).click(); await page.get_by_role("option",name="On site",exact=True).click()
            await expect(where(0)).to_contain_text("On site"); assert {"employee_id":E1,"day":d(0),"place":"on_site","detail":""} in S.where, S.where
            await page.reload(); await expect(wsum).to_contain_text("planned",timeout=40000); await expect(where(0)).to_contain_text("On site")
            await where(0).click(); await expect(page.get_by_role("option")).to_have_text(["Not set","On site","Remote","Office","Client's office","Training centre","Other"]); await page.get_by_role("option",name="Other",exact=True).click()
            det=page.get_by_label(f"Where, on {lab(0)}"); await det.fill("ZZ Leeds depot"); await det.press("Enter"); await expect(page.get_by_text("Whereabouts saved.").last).to_be_visible()
            assert {"employee_id":E1,"day":d(0),"place":"other","detail":"ZZ Leeds depot"} in S.where, S.where
            await where(0).click(); await page.get_by_role("option",name="Not set",exact=True).click(); await expect(where(0)).to_contain_text("Not set"); await expect(page.get_by_text("Whereabouts cleared.").last).to_be_visible()
            assert not [w for w in S.where if w["employee_id"]==E1], S.where
            await where(0).click(); await page.get_by_role("option",name="Remote",exact=True).click(); await expect(where(0)).to_contain_text("Remote")
            passed("Diary week: the Planner's own bookings with the same codes, colours, gap, over-booking and clash, read-only; leave shown without its reason and closure apart; whereabouts set, kept after a reload, changed to Other with a detail, cleared and set again from the six places")
            await page.get_by_role("button",name=f"New private note on {lab(0)}").click(); await page.get_by_label("Entry").fill(PRIVATE); await page.get_by_role("button",name="Save entry").click()
            await expect(dday(0)).to_contain_text(PRIVATE); assert len(S.notes)==1 and S.notes[0]["entry_date"]==d(0)
            fp=page.get_by_role("region",name="Flag an issue to my line manager"); await expect(fp).to_contain_text("No line manager is assigned to you"); await expect(fp.get_by_role("button",name="Flag an issue")).to_be_disabled(); await expect(fp).to_contain_text("You haven't flagged anything.")
            S.manager={"name":"ZZ Morgan Lead","approve_leave":False,"approve_timesheets":False,"active":False}; await page.reload(); await expect(fp).to_contain_text("currently inactive",timeout=40000); await expect(fp.get_by_role("button",name="Flag an issue")).to_be_disabled()
            S.manager["active"]=True; await diary(1); await expect(fp).to_contain_text("A flag goes only to ZZ Morgan Lead, your line manager"); await expect(fp).to_contain_text("No email is sent")
            await page.get_by_role("button",name=f"Flag an issue about {lab(1)} to my line manager").click(); await expect(dlg).to_contain_text("Flag an issue to ZZ Morgan Lead"); await expect(dlg).to_contain_text("Only ZZ Morgan Lead, your line manager, will be able to read this")
            await expect(dlg.get_by_label("Date it is about")).to_have_value(d(1)); await dlg.get_by_label("Message").fill("ZZ site access problem"); await shot("flag"); await dlg.get_by_role("button",name="Send to ZZ Morgan Lead").click(); await expect(dlg).to_have_count(0)
            for t in ["1 open · 0 resolved","ZZ site access problem",f"About {uk(1)}","Sent to ZZ Morgan Lead, your line manager","Open"]: await expect(fp).to_contain_text(t)
            assert len(S.sent)==1 and S.sent[0]["_date"]==d(1) and S.sent[0]["_message"]=="ZZ site access problem" and PRIVATE not in json.dumps(S.sent), S.sent
            await page.reload(); await expect(fp).to_contain_text("ZZ site access problem",timeout=40000)
            await fp.get_by_role("button",name="Mark as resolved").click(); await expect(fp).to_contain_text("0 open · 1 resolved"); await expect(fp).to_contain_text("Resolved by you")
            S.myflags.insert(0,{**S.myflags[0],"id":str(uuid.uuid4()),"status":"open","resolved_at":None,"resolved_by_me":False,"message":"ZZ older flag","recipient":"ZZ Old Manager","recipient_current":False,"version":1}); await page.reload()
            await expect(fp).to_contain_text("ZZ Old Manager is no longer your line manager and can no longer see this",timeout=40000)
            assert PRIVATE not in json.dumps([w for w in S.writes if w[0]!="note"]), "a private note must never travel with a flag or whereabouts"
            passed("Diary notes and flags: a private note saves to its day and never leaves with a flag; with no or an inactive line manager the flag button is off with the reason; with one, the dated message names the single recipient, is sent once, survives a reload, shows open then resolved, and says when the recipient is no longer the manager")

            # ===== My Space: employee dashboard =====
            await page.goto(f"{B}/t/{T}/people/me"); dash=page.get_by_label("My dashboard"); tod=dash.get_by_role("region",name="Today"); await expect(tod).to_contain_text("6 of 8 h planned",timeout=40000); await shot("space")
            for t in ["2 h free","26-0001","ZZ Tower Wharf","TRAIN","Working: Remote","Change in Diary"]: await expect(tod).to_contain_text(t)
            wk=dash.get_by_role("region",name="Week ahead"); await expect(wk.get_by_role("listitem")).to_have_count(7); await expect(wk).to_contain_text(f"{uk(0)} to {uk(6)}")
            await expect(wk.get_by_role("listitem",name=lab(0),exact=True)).to_contain_text("Remote"); await expect(wk.get_by_role("listitem",name=lab(1),exact=True)).to_contain_text("Over 2 h")
            await expect(wk.get_by_role("listitem",name=lab(2),exact=True)).to_contain_text("Leave"); await expect(wk.get_by_role("listitem",name=lab(3),exact=True)).to_contain_text("Closed"); await expect(wk.get_by_role("listitem",name=lab(4),exact=True)).to_contain_text("8 h free")
            act=dash.get_by_role("region",name="Action items")
            for t in ["1 issue flagged to you by your team","ZZ First aid","Expired 20 days ago","ZZ SMSTS","1 open flag with your line manager"]: await expect(act).to_contain_text(t)
            tr=dash.get_by_role("region",name="Training and qualifications"); await expect(tr).to_contain_text("1 expired · 1 due within 30 days · 2 with no expiry date")
            for t in ["ZZ First aid","Expired","ZZ SMSTS","Due soon","ZZ CSCS card","No expiry date"]: await expect(tr).to_contain_text(t)
            await expect(tr.get_by_role("link",name="Training & competence matrix")).to_have_attribute("href",re.compile("/people/training$"))
            await expect(tr).not_to_contain_text("ZZ IPAF"); await expect(main_.get_by_role("region",name="Profile and annual leave")).to_be_visible(); await expect(main_.get_by_role("button",name="Payslips")).to_be_visible()
            ql=dash.get_by_role("region",name="Quick links"); await expect(ql.get_by_role("link",name="Timesheet")).to_be_visible(); await expect(ql.get_by_role("link",name="Notifications")).to_be_visible(); await expect(ql.get_by_role("button",name="Book leave")).to_be_visible()
            if PHONE: await page.get_by_role("button",name=re.compile("menu",re.I)).first.click()
            await expect(page.get_by_role("link",name="My Space",exact=True).filter(visible=True)).to_have_attribute("aria-current","page")
            if PHONE: await page.keyboard.press("Escape")
            await ql.get_by_role("button",name="My diary").click(); await expect(page).to_have_url(re.compile("section=diary")); await expect(wsum).to_be_visible()
            passed("My Space dashboard: today's work and whereabouts, the week ahead with whereabouts, leave, closure and gaps, action items including flags, own training expiry with expired, due soon and missing dates apart, the existing records below, quick links, and its own menu entry")

            # ===== a line manager with no team rights =====
            S.role="employee"; team_reads=len([x for x in S.reads if x==("training_records",False)])
            await page.goto(f"{B}/t/{T}/approvals"); fl=page.get_by_role("region",name=re.compile("^Flagged to you by your team")); await expect(fl).to_contain_text("(1 open)",timeout=40000); await shot("inbox")
            for t in ["ZZ Bea Parttime","ZZ lift is out of order",f"About {uk(0)}","Only you can read these"]: await expect(fl).to_contain_text(t)
            await fl.get_by_role("button",name="Resolve").click(); await fl.get_by_label("Note for ZZ Bea Parttime (optional)").fill("ZZ engineer booked"); await fl.get_by_role("button",name="Mark as resolved").click()
            await expect(fl).to_contain_text("(0 open)"); await expect(fl).to_contain_text("Resolved by you: ZZ engineer booked"); await page.reload(); await expect(fl).to_contain_text("Resolved by you: ZZ engineer booked",timeout=40000)
            await page.goto(f"{B}/t/{T}/team"); await expect(page.get_by_text("My Team isn't part of your role")).to_be_visible(timeout=40000); await expect(page.get_by_text("ZZ Bea Parttime")).to_have_count(0)
            await page.goto(f"{B}/t/{T}/people/me"); await expect(page.get_by_label("My dashboard").get_by_role("region",name="Today")).to_contain_text("6 of 8 h planned",timeout=40000); await expect(page.get_by_label("My dashboard")).not_to_contain_text("ZZ IPAF")
            assert len([x for x in S.reads if x==("training_records",False)])==team_reads, "an employee's pages must not ask for the team's training"
            passed("restricted: an employee-role line manager reads and resolves a flag on Notifications with a note that survives a reload, is refused My Team, and their own dashboard never asks for the team's training")
            assert not S.blocked, S.blocked; passed("no write reached the database")
        except Exception as e:
            print("FAIL", type(e).__name__, str(e)[:1500]); print((await page.locator("main").aria_snapshot())[:6000]); await page.screenshot(path="/tmp/browser/diary/failure.png"); await b.close(); sys.exit(1)
        await b.close(); print(f"RESULT {ok} passed at {W}px")
asyncio.run(main())
