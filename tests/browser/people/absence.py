"""Leave & absence: page checks with made-up people, holiday and sickness. Every read the pages make is mocked and every save
(reporting, changing and cancelling sickness) is kept in this script's memory, so nothing reaches the database.
Run: python3 tests/browser/people/absence.py [width] (1280 by default, 390 for a phone)."""
import asyncio, sys, json, re, uuid
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
from urllib.parse import urlparse, parse_qs
from playwright.async_api import async_playwright, expect
from lovable_playwright_defaults import signed_in_context
W=int(sys.argv[1]) if len(sys.argv)>1 else 1280
PHONE=W<768
T="9dc6a64c-5c2c-4b23-885c-a1fed0adc2a7"; B="http://localhost:8080"
TD=datetime.now(ZoneInfo("Europe/London")).date(); MON=TD-timedelta(days=TD.weekday())
d=lambda n:(TD+timedelta(days=n)).isoformat(); uk=lambda n:(TD+timedelta(days=n)).strftime("%d/%m/%Y")
wd=lambda n,w=0:(MON+timedelta(days=n+7*w)).isoformat(); wuk=lambda n,w=0:(MON+timedelta(days=n+7*w)).strftime("%d/%m/%Y"); wlab=lambda n,w=0:(MON+timedelta(days=n+7*w)).strftime("%a %d/%m")
E1,E2,E3,E4=[str(uuid.UUID(int=0xE40+i)) for i in range(4)]
PEOPLE=[(E1,"ZZ Alex Planner"),(E2,"ZZ Bea Parttime"),(E3,"ZZ Cy Nopattern"),(E4,"ZZ Dee Full")]
P1=str(uuid.UUID(int=0xA40))
ok=0
def passed(m):
    global ok; ok+=1; print("PASS",m)
class S: role=None; scope="all"; fail=False; fail_record=False; sick=[]; events=[]; calls=[]; blocked=[]; cal=[]
PERIOD={"id":P1,"starts_on":d(-200),"ends_on":d(160),"entitlement_hours":200,"note":"","version":1}
REQ=lambda i,a,b,h,st:{"id":str(uuid.UUID(int=0xB40+i)),"period_id":P1,"starts_on":d(a),"ends_on":d(b),"hours":h,"status":st,"note":"","decision_note":"","requested_at":"2026-01-01T09:00:00Z","decided_at":None,"version":1}
REQUESTS=[REQ(1,-14,-10,37.5,"approved"),REQ(2,-7,-6,15,"pending"),REQ(3,-20,-20,7.5,"declined")]
# The week on the calendar: Bea on holiday Monday and Tuesday, Alex off sick Wednesday, Dee waiting on a request for Wednesday, everyone closed Friday.
CAL=[(E2,0,"leave"),(E2,1,"leave"),(E1,2,"sickness"),(E4,2,"pending")]
def calendar(a,b):
    ids=[i for i,_ in PEOPLE] if S.scope=="all" else [E1,E2] if S.scope=="reports" else [E1]
    days=[{"employee_id":e,"day":wd(n),"kind":k if (S.scope=="all" or e==E1) else "unavailable"} for e,n,k in CAL if e in ids and a<=wd(n)<=b and (k!="pending" or S.scope=="all" or e==E1)]
    return {"scope":S.scope,"me":E1,"people":[{"id":i,"full_name":n} for i,n in PEOPLE if i in ids],"days":days}
def ev(rec,action,prev=None,self_=True):
    S.events.insert(0,{"id":str(uuid.uuid4()),"absence_id":rec["id"],"action":action,"starts_on":rec["starts_on"],"ends_on":rec["ends_on"],"previous_starts_on":prev[0] if prev else None,"previous_ends_on":prev[1] if prev else None,"actor_name":"ZZ Alex Planner" if self_ else "ZZ Owner","by_self":self_,"created_at":"2026-12-21T10:00:00Z"})
PERSON=lambda i,n:{"id":i,"full_name":n,"job_title":"ZZ Planner","email":None,"active":True,"user_id":None,"version":1}
async def handle(route):
    r=route.request; u=r.url
    if "supabase.co" not in u or "/auth/" in u: return await route.continue_()
    m=r.method; pu=urlparse(u); tail=pu.path.split("/v1/")[-1]; q=parse_qs(pu.query); name=tail.replace("rpc/","")
    js=lambda body,status=200: route.fulfill(status=status, content_type="application/json", body=json.dumps(body))
    eq=lambda k:q.get(k,["eq."])[0][3:]
    if m in("GET","HEAD"):
        if tail=="employees":
            if "user_id" in q: return await js({**PERSON(E1,"ZZ Alex Planner"),"user_id":eq("user_id")})
            return await js([PERSON(i,n) for i,n in PEOPLE if S.role!="employee" or i==E1])
        if tail=="leave_periods": return await js([PERIOD] if eq("employee_id")==E1 else [])
        if tail=="leave_requests": return await js(REQUESTS if eq("employee_id")==E1 else [])
        if tail=="calendar_closures": return await js([{"id":str(uuid.UUID(int=0xD40)),"kind":"shutdown","name":"ZZ Shutdown","starts_on":wd(4),"ends_on":wd(4)}])
        if tail in("working_patterns","training_records","check_ins","check_in_actions","performance_reviews","timesheets","diary_entries","allocations","internal_allocations","diary_whereabouts","line_managers","employee_documents","employee_private_profiles"): return await js([])
        if tail=="tenant_memberships" and S.role and "commercial_access" in u and "role" in u and "email" not in u: return await js({"id":str(uuid.UUID(int=400)),"role":S.role,"status":"active","commercial_access":False})
        return await route.continue_()
    body=r.post_data_json if r.post_data else None
    if name=="absence_calendar":
        assert body["_tenant"]==T and datetime.fromisoformat(body["_from"]).weekday()==0 and (datetime.fromisoformat(body["_to"])-datetime.fromisoformat(body["_from"])).days==6, body
        S.calls.append(("calendar",body["_from"]))
        if S.fail: return await js({"message":"boom","code":"XX000"},500)
        return await js(calendar(body["_from"],body["_to"]))
    if name=="sickness_records":
        e=body["_employee"]; return await js({"records":[{k:x[k] for k in("id","starts_on","ends_on","status","version","recorded_for_self","created_at")} for x in S.sick if x["employee_id"]==e],"events":[x for x in S.events if any(s["id"]==x["absence_id"] and s["employee_id"]==e for s in S.sick)]})
    if name=="record_sickness":
        assert set(body)=={"_tenant","_employee","_from","_to","_request"} and uuid.UUID(body["_request"]), body
        S.calls.append(("record",body["_request"]))
        hit=[x for x in S.sick if x["request_id"]==body["_request"]]
        if not hit:
            rec={"id":str(uuid.uuid4()),"employee_id":body["_employee"],"starts_on":body["_from"],"ends_on":body["_to"],"status":"recorded","version":1,"recorded_for_self":body["_employee"]==E1,"created_at":"2026-12-21T10:00:00Z","request_id":body["_request"]}
            S.sick.insert(0,rec); ev(rec,"recorded",self_=rec["recorded_for_self"])
        if S.fail_record: S.fail_record=False; return await js({"message":"boom","code":"XX000"},500)  # saved, but the reply is lost
        return await js(S.sick[0]["id"])
    if name=="change_sickness":
        rec=[x for x in S.sick if x["id"]==body["_absence"]][0]; assert rec["version"]==body["_version"], body
        prev=(rec["starts_on"],rec["ends_on"]); rec.update(starts_on=body["_from"],ends_on=body["_to"],version=rec["version"]+1); ev(rec,"changed",prev); S.calls.append(("change",rec["id"])); return await js(None)
    if name=="cancel_sickness":
        rec=[x for x in S.sick if x["id"]==body["_absence"]][0]; assert rec["version"]==body["_version"], body
        rec.update(status="cancelled",version=rec["version"]+1); ev(rec,"cancelled"); S.calls.append(("cancel",rec["id"])); return await js(None)
    if name=="approval_summary": return await js({"approver":S.role!="employee","admin":S.role!="employee","time_on":True,"timesheets":0,"leave":2 if S.role!="employee" else 0})
    if name=="approval_inbox": return await js({"admin":S.role!="employee","time_on":True,"leave":[],"timesheets":[]})
    if name in("my_manager_flags","manager_flag_inbox","availability_blocks","my_project_client_names","leave_calendar_conflicts"): return await js([])
    if name=="employee_onboarding": return await js({"role":"none","me":E1,"plans":[],"mine":None})
    if name=="training_matrix": return await js({"scope":"none","can_edit":False,"me":E1,"people":[],"records":[]})
    if name=="employee_hr_documents": return await js({"items":[]})
    if name=="my_line_manager": return await js(None)
    if m in("PATCH","DELETE","PUT") or (m=="POST" and (not tail.startswith("rpc/") or re.match(r"(set|record|create|confirm|generate|issue|cancel|save|reverse|update|delete|remove|add|move|decide|request|raise|resolve|start|change|withdraw)_",name))): S.blocked.append((m,tail)); return await route.abort()
    return await route.continue_()
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(headless=True); ctx=await signed_in_context(b, viewport={"width":W,"height":1800 if not PHONE else 900}); page=await ctx.new_page()
        await page.route("**/*", handle)
        page.on("pageerror", lambda e: print("PAGEERROR", str(e)[:400])); page.on("console", lambda m: print("CONSOLE", m.text[:300]) if m.type=="error" and "404" not in m.text and "400" not in m.text and "500" not in m.text else None)
        page.on("dialog", lambda dlg: asyncio.ensure_future(dlg.accept()))
        main_=page.locator("main")
        shot=lambda n: page.screenshot(path=f"/tmp/browser/absence/{n}_{W}.png")
        allow=page.get_by_role("region",name="Holiday allowance"); sick=page.get_by_role("region",name="Sickness")
        form=sick.get_by_role("form",name="Report sickness"); recs=sick.get_by_role("list",name="Sickness records")
        async def dates(f,a,z):
            await f.get_by_label("First day off sick").fill(a); await f.get_by_label("Last day off sick").fill(z)
        try:
            # ===== My Space > Annual leave: allowance and ways on =====
            await page.goto(f"{B}/t/{T}/people/me?section=leave"); await expect(allow).to_be_visible(timeout=40000)
            for x in ["Entitlement200 h","Approved37.5 h","Pending15 h","Remaining147.5 h","Sickness is never taken from this allowance"]: await expect(allow).to_contain_text(x)
            await expect(allow).to_contain_text(f"Current leave period: {uk(-200)} – {uk(160)}")
            await expect(allow.get_by_role("link",name="Request leave")).to_have_attribute("href","#request-leave"); await expect(allow.get_by_role("link",name="Report sickness")).to_have_attribute("href","#sickness")
            await expect(allow.get_by_role("link",name="Leave & absence calendar")).to_have_attribute("href",re.compile(r"/people/absence$")); await expect(allow.get_by_role("link",name="Leave approvals (2 waiting)")).to_have_attribute("href",re.compile(r"/approvals$"))
            await shot("leave"); passed("My Space leave: entitlement, approved, pending and remaining for the current period, with links to request, sickness, the calendar and approvals")

            # ===== Sickness: actionable refusals before anything is sent =====
            await expect(sick).to_contain_text("No sickness has been recorded."); await expect(sick).to_contain_text("No reason or medical detail is asked for or kept")
            go=form.get_by_role("button",name="Report sickness")
            await dates(form,d(-6),d(-5)); await expect(form.get_by_role("alert")).to_have_text(f"A holiday request for {uk(-7)} to {uk(-6)} is waiting for a decision. Withdraw it first, then record the sickness."); await expect(go).to_be_disabled()
            await dates(form,d(-10),d(-9)); await expect(form.get_by_role("alert")).to_contain_text(f"Holiday is booked for {uk(-14)} to {uk(-10)}. An Owner/Admin must cancel that holiday first"); await expect(go).to_be_disabled()
            await dates(form,d(3),d(3)); await expect(form.get_by_role("alert")).to_contain_text("Sickness can start tomorrow at the latest"); await expect(go).to_be_disabled()
            await dates(form,d(-1),d(-2)); await expect(form.get_by_role("alert")).to_contain_text("with the last day on or after the first")
            assert not S.calls or all(c[0]!="record" for c in S.calls); passed("sickness over pending or booked holiday, in the future or with bad dates is refused on screen with what to do, and nothing is sent")

            # ===== Report, with a lost reply and a retry =====
            await dates(form,d(-2),d(-1)); await expect(form.get_by_role("status")).to_contain_text(f"This records you as off sick for {uk(-2)} to {uk(-1)}")
            S.fail_record=True; await go.click(); await expect(page.get_by_text("boom").first).to_be_visible()
            await page.reload(); await expect(recs).to_contain_text(f"{uk(-2)} to {uk(-1)} · Recorded", timeout=40000); await expect(recs).to_contain_text("Reported by you")
            rec=[c for c in S.calls if c[0]=="record"]; assert len(rec)==1 and len(S.sick)==1 and S.sick[0]["employee_id"]==E1, (rec,S.sick)
            passed("sickness is recorded at once for the signed-in person and is still there after a refresh, even when the reply was lost")
            await dates(form,d(-2),d(-1)); await expect(form.get_by_role("alert")).to_contain_text(f"Sickness is already recorded for {uk(-2)} to {uk(-1)}. Change the dates on that record"); await expect(go).to_be_disabled()
            lf=page.get_by_role("form",name="Request leave"); await lf.get_by_label("First day").fill(d(-1))
            await expect(lf.get_by_role("alert")).to_contain_text(f"Sickness is recorded for {uk(-2)} to {uk(-1)}. Holiday can't be requested over it"); await expect(lf.get_by_role("button",name="Request leave")).to_be_disabled()
            passed("a duplicate sickness record and holiday over recorded sickness are both refused, naming the dates")

            # ===== Extend, then cancel, with history =====
            await recs.get_by_role("button",name="Change dates").click(); cf=sick.get_by_role("form",name="Change sickness dates")
            await expect(cf.get_by_role("button",name="Save dates")).to_be_disabled(); await cf.get_by_label("Last day off sick").fill(d(0)); await cf.get_by_role("button",name="Save dates").click()
            await expect(recs).to_contain_text(f"{uk(-2)} to {uk(0)} · Recorded"); await expect(cf).to_have_count(0)
            await sick.get_by_text("History (2)").click(); await expect(sick.get_by_role("list",name="Sickness history")).to_contain_text(f"changed the dates from {uk(-2)} to {uk(-1)} to {uk(-2)} to {uk(0)}")
            await recs.get_by_role("button",name="Cancel record").click(); await expect(recs).to_contain_text(f"{uk(-2)} to {uk(0)} · Cancelled"); await expect(recs.get_by_role("button")).to_have_count(0)
            await expect(sick.get_by_text("History (3)")).to_be_visible(); await page.reload(); await expect(recs).to_contain_text("Cancelled", timeout=40000)
            await dates(form,d(-2),d(-1)); await expect(form.get_by_role("status")).to_contain_text("This records you as off sick")
            assert [c[0] for c in S.calls if c[0] in("record","change","cancel")]==["record","change","cancel"], S.calls
            await shot("sickness"); passed("dates are extended and the record cancelled with the earlier dates kept in history; the cancelled days can be used again after a refresh")

            # ===== Owner/Admin records on someone's behalf =====
            await page.goto(f"{B}/t/{T}/people/{E2}?section=leave"); bf=sick.get_by_role("form",name="Record sickness"); await expect(bf).to_be_visible(timeout=40000)
            await expect(sick).to_contain_text("Give the first and last full day this person was off sick"); await dates(bf,d(0),d(1)); await bf.get_by_role("button",name="Record sickness").click()
            await expect(recs).to_contain_text(f"{uk(0)} to {uk(1)} · Recorded"); await expect(recs).to_contain_text("Recorded by an Owner/Admin"); assert S.sick[0]["employee_id"]==E2 and not S.sick[0]["recorded_for_self"]
            passed("an Owner/Admin records sickness on a person's behalf from their page in People, and it is marked as such")

            # ===== Team calendar: Owner/Admin sees everyone, with kinds =====
            cell=lambda n,i,w=0: page.get_by_role("cell",name=f"{n}, {wlab(i,w)}: ")
            card=lambda n: page.get_by_role("list",name="Leave and absence by person").get_by_role("listitem",name=n,exact=True)
            await page.goto(f"{B}/t/{T}/people/absence"); await expect(page.get_by_role("heading",name="Leave & absence",level=1)).to_be_visible(timeout=40000)
            await expect(main_.get_by_role("status")).to_contain_text("2 of 4 people listed are off at some point this week.", timeout=40000); await expect(main_).to_contain_text(f"Week of {wuk(0)} to {wuk(6)}")
            await expect(main_).to_contain_text("Everyone active in the business."); await expect(main_.get_by_role("button",name="Today")).to_be_disabled()
            if PHONE:
                await expect(card("ZZ Bea Parttime")).to_contain_text(f"{wlab(0)} – {wlab(1)}Holiday"); await expect(card("ZZ Bea Parttime")).to_contain_text(f"{wlab(4)}Closed: ZZ Shutdown")
                await expect(card("ZZ Alex Planner")).to_contain_text(f"{wlab(2)}Sickness"); await expect(card("ZZ Dee Full")).to_contain_text(f"{wlab(2)}Holiday requested"); await expect(card("ZZ Cy Nopattern")).to_contain_text(f"{wlab(4)}Closed: ZZ Shutdown")
                await expect(page.get_by_role("table")).to_be_hidden()
            else:
                for n,i,t in [("ZZ Bea Parttime",0,"Holiday"),("ZZ Bea Parttime",1,"Holiday"),("ZZ Bea Parttime",2,"nothing recorded"),("ZZ Alex Planner",2,"Sickness"),("ZZ Dee Full",2,"Holiday requested"),("ZZ Cy Nopattern",4,"Closed: ZZ Shutdown"),("ZZ Bea Parttime",4,"Closed: ZZ Shutdown")]:
                    await expect(cell(n,i)).to_have_accessible_name(f"{n}, {wlab(i)}: {t}")
            await expect(main_.get_by_role("link",name="ZZ Bea Parttime").filter(visible=True)).to_have_attribute("href",re.compile(rf"/people/{E2}\?section=leave$")); await expect(main_).to_contain_text("ZZ Alex Planner (you)")
            await expect(main_.get_by_role("link",name="Leave approvals (2 waiting)")).to_be_visible(); await shot("calendar_all")
            passed("team calendar for an Owner/Admin: every active person by name and date, holiday, sickness and waiting requests told apart, the closure shown once for everyone")

            # ===== Week navigation and Today =====
            await main_.get_by_role("button",name="Next week").click(); await expect(main_).to_contain_text(f"Week of {wuk(0,1)} to {wuk(6,1)}"); await expect(main_.get_by_role("status")).to_contain_text("Nobody listed is off this week.")
            await expect(page).to_have_url(re.compile(rf"from={wd(0,1)}$")); assert S.calls[-1]==("calendar",wd(0,1)), S.calls[-1]
            await main_.get_by_role("button",name="Today").click(); await expect(main_).to_contain_text(f"Week of {wuk(0)} to {wuk(6)}"); await main_.get_by_role("button",name="Previous week").click(); await expect(main_).to_contain_text(f"Week of {wuk(0,-1)} to {wuk(6,-1)}")
            await page.goto(f"{B}/t/{T}/people/absence?from={wd(3)}"); await expect(main_).to_contain_text(f"Week of {wuk(0)} to {wuk(6)}", timeout=40000)
            passed("previous week, next week and Today move a Monday-based week, the address names it, and a mid-week date opens its own week")

            # ===== Line manager: direct reports only, as unavailable =====
            S.role="employee"; S.scope="reports"; await page.goto(f"{B}/t/{T}/people/absence"); await expect(main_.get_by_role("status")).to_contain_text("2 of 2 people listed are off at some point this week.", timeout=40000)
            await expect(main_).to_contain_text("Their days show only as unavailable"); await expect(main_).not_to_contain_text("ZZ Dee Full"); await expect(main_).not_to_contain_text("ZZ Cy Nopattern")
            if PHONE:
                await expect(card("ZZ Bea Parttime")).to_contain_text(f"{wlab(0)} – {wlab(1)}Unavailable"); await expect(card("ZZ Bea Parttime")).not_to_contain_text("Holiday"); await expect(card("ZZ Alex Planner")).to_contain_text("Sickness")
            else:
                await expect(cell("ZZ Bea Parttime",0)).to_have_accessible_name(f"ZZ Bea Parttime, {wlab(0)}: Unavailable"); await expect(cell("ZZ Bea Parttime",1)).to_have_accessible_name(f"ZZ Bea Parttime, {wlab(1)}: Unavailable"); await expect(cell("ZZ Alex Planner",2)).to_have_accessible_name(f"ZZ Alex Planner, {wlab(2)}: Sickness")
            await expect(main_.get_by_role("link",name="ZZ Bea Parttime")).to_have_count(0); await expect(main_.get_by_role("link",name=re.compile("Leave approvals"))).to_have_count(0); await shot("calendar_reports")
            passed("team calendar for a line manager: themselves and direct reports only, a report's days only as unavailable with no reason and no link into their record")

            # ===== Employee: own days only; links from My Space and People; error and retry =====
            S.scope="own"; await page.goto(f"{B}/t/{T}/people/absence"); await expect(main_.get_by_role("status")).to_contain_text("1 of 1 person listed is off at some point this week.", timeout=40000)
            await expect(main_).to_contain_text("Only your own days."); await expect(main_).not_to_contain_text("ZZ Bea Parttime")
            await expect(main_.get_by_role("link",name="Your holiday and sickness")).to_have_attribute("href",re.compile(r"/people/me\?section=leave$"))
            S.fail=True; await page.reload(); await expect(main_.get_by_role("alert")).to_contain_text("The leave and absence calendar didn't load. Nothing has been changed.", timeout=40000)
            S.fail=False; await main_.get_by_role("button",name="Try again").click(); await expect(main_.get_by_role("status")).to_contain_text("1 of 1 person listed")
            await page.goto(f"{B}/t/{T}/people/me"); await expect(page.get_by_role("link",name="Leave & absence calendar").first).to_have_attribute("href",re.compile(r"/people/absence$"), timeout=40000)
            await page.get_by_role("button",name="Report sickness").click(); await expect(sick.get_by_role("form",name="Report sickness")).to_be_visible(); await expect(allow.get_by_role("link",name=re.compile("Leave approvals"))).to_have_count(0)
            await page.goto(f"{B}/t/{T}/people"); await expect(page.get_by_role("link",name="Leave & absence calendar")).to_have_attribute("href",re.compile(r"/people/absence$"), timeout=40000)
            passed("an employee sees only their own days, a failed load can be retried, and the calendar and sickness are linked from My Space and People")
            assert not S.blocked, S.blocked; assert [c[0] for c in S.calls if c[0]!="calendar"]==["record","change","cancel","record"], S.calls; passed("only the four sickness saves were made, and they stayed in this script")
        except Exception as e:
            print("FAIL", type(e).__name__, str(e)[:1800]); print((await page.locator("body").aria_snapshot())[:6000]); await page.screenshot(path="/tmp/browser/absence/failure.png"); await b.close(); sys.exit(1)
        await b.close(); print(f"RESULT {ok} passed at {W}px")
asyncio.run(main())
