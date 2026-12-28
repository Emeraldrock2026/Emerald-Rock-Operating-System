"""Resource Planner: page checks with made-up people, projects and bookings. Every planner read is mocked, every write is kept in this
script's memory and sign-in is made up, so nothing reaches the database and no real account is used. Run: python3 tests/browser/planner/planner.py [width] (1280 by default, 390 for a phone)."""
import asyncio, sys, json, re, uuid
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
from urllib.parse import urlparse, parse_qs
from playwright.async_api import async_playwright, expect
import pathlib
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]))
from strict import Strict, isolated_context, T as STRICT_T
W=int(sys.argv[1]) if len(sys.argv)>1 else 1280
PHONE=W<768
T=STRICT_T; B="http://localhost:8080"
# Sign-in and the business are made up (tests/browser/strict.py): whatever this script does not answer itself is answered empty there, never by the database.
ST=Strict(role="owner_admin",commercial=False,modules=("clients_projects","resource_planning"))
TD=datetime.now(ZoneInfo("Europe/London")).date(); M=TD-timedelta(days=TD.weekday())
d=lambda n:(M+timedelta(days=n)).isoformat(); uk=lambda n:(M+timedelta(days=n)).strftime("%d/%m/%Y")
DOW=["Mon","Tue","Wed","Thu","Fri","Sat","Sun"]
E1,E2,E3,E4=[str(uuid.UUID(int=0xE00+i)) for i in range(4)]; P1,P2,P3=[str(uuid.UUID(int=0xA00+i)) for i in range(3)]
PEOPLE=[(E1,"ZZ Alex Planner"),(E2,"ZZ Bea Parttime"),(E3,"ZZ Cy Nopattern"),(E4,"ZZ Dee Full")]
PATTERNS={E1:[8,8,8,8,8,0,0],E2:[6,6,6,4,0,0,0],E4:[8,8,8,8,8,0,0]}
PROJECTS=[(P1,"ZZ-26-0001-RES-PLN","ZZ Tower Wharf","active"),(P2,"ZZ-26-0002-RES-PLN","ZZ Mill Lane","active"),(P3,"ZZ-26-0003-RES-PLN","ZZ Old job","completed")]
ok=0
def passed(m):
    global ok; ok+=1; print("PASS",m)
class S: role=None; work=[]; internal=[]; writes=[]; blocked=[]; reads=[]; confirms=[]
def seed():
    a=lambda e,p,n,h,note=None:{"id":str(uuid.uuid4()),"employee_id":e,"project_id":p,"allocation_date":d(n),"hours":h,"note":note,"needs_review":False,"version":1}
    S.work=[a(E1,P2,-1,2),a(E1,P1,0,5),a(E1,P1,1,6),a(E1,P2,1,4),a(E1,P2,3,3),a(E2,P2,0,6),a(E2,P3,3,4),a(E1,P1,7,8),a(E4,P2,7,3)]+[a(E4,P1,n,8) for n in range(4)]
    S.internal=[{"id":str(uuid.uuid4()),"employee_id":E2,"activity":"training","allocation_date":d(1),"hours":2,"note":"ZZ course","needs_review":False,"version":1}]
def ranged(rows,q):
    lo=hi=None
    for v in q.get("allocation_date",[]):
        if v.startswith("gte."): lo=v[4:]
        if v.startswith("lte."): hi=v[4:]
    out=[r for r in rows if (lo is None or r["allocation_date"]>=lo) and (hi is None or r["allocation_date"]<=hi)]
    if S.role=="employee": out=[r for r in out if r["employee_id"]==E1]
    return out if q.get("offset",["0"])[0]=="0" else []
async def handle(route):
    r=route.request; u=r.url
    if "/rest/v1/" not in u: return await ST.handle(route)   # pages, sign-in and anything else: the made-up stand-in
    m=r.method; pu=urlparse(u); tail=pu.path.split("/v1/")[-1]; q=parse_qs(pu.query); name=tail.replace("rpc/","")
    js=lambda body,status=200: route.fulfill(status=status, content_type="application/json", body=json.dumps(body))
    store={"allocations":S.work,"internal_allocations":S.internal}.get(tail)
    if m in("GET","HEAD"):
        S.reads.append(tail)
        if tail=="employees": return await js([{"id":i,"full_name":n,"job_title":"ZZ Planner","email":None,"active":True,"user_id":None,"version":1} for i,n in PEOPLE if S.role!="employee" or i==E1])
        if tail=="working_patterns": return await js([{"id":str(uuid.uuid4()),"employee_id":e,"effective_from":"2020-01-06",**{k+"_hours":h for k,h in zip(["mon","tue","wed","thu","fri","sat","sun"],hs)}} for e,hs in PATTERNS.items()])
        if tail=="projects" and "number_id" in u: return await js([{"id":i,"reference":ref,"name":nm,"client_id":None,"project_manager_id":None,"status":st,"start_date":d(-200),"planned_finish_date":d(400),"scope":"","version":1,"number_id":None,"sector_code":None,"service_code":None} for i,ref,nm,st in PROJECTS])
        if tail=="project_reference_aliases": return await js([])
        if tail=="calendar_closures": return await js([{"id":str(uuid.uuid4()),"kind":"shutdown","name":"ZZ Shutdown","starts_on":d(4),"ends_on":d(4)}])
        if store is not None: return await js(ranged(store,q))
        if tail=="tenant_memberships" and S.role and "commercial_access" in u and "role" in u and "email" not in u: return await js({"id":str(uuid.UUID(int=400)),"role":S.role,"status":"active","commercial_access":False})
        return await ST.handle(route)
    if name=="my_project_client_names": return await js([])
    if name=="availability_blocks":
        b=r.post_data_json; return await js([{"employee_id":E1,"day":d(3)}] if b["_from"]<=d(3)<=b["_to"] else [])
    if store is not None and S.role!="employee":
        idq=q.get("id",["eq."])[0][3:]; vq=q.get("version",["eq.0"])[0][3:]
        if m=="POST":
            row={**r.post_data_json,"id":str(uuid.uuid4()),"version":1,"needs_review":False}; store.append(row); S.writes.append((m,tail,row)); return await route.fulfill(status=201, content_type="application/json", body="")
        hit=[x for x in store if x["id"]==idq and str(x["version"])==vq]
        if m=="PATCH":
            for x in hit: x.update(r.post_data_json); x["version"]+=1
            S.writes.append((m,tail,r.post_data_json)); return await js([{"id":x["id"]} for x in hit])
        if m=="DELETE":
            for x in hit: store.remove(x)
            S.writes.append((m,tail,idq)); return await js([{"id":x["id"]} for x in hit])
    if m in("PATCH","DELETE","PUT") or (m=="POST" and (not tail.startswith("rpc/") or re.match(r"(set|record|create|confirm|generate|issue|cancel|save|reverse|update|delete|remove|add|move|decide|request)_",name))): S.blocked.append((m,tail)); return await route.abort()
    return await ST.handle(route)
async def main():
    seed()
    async with async_playwright() as p:
        b=await p.chromium.launch(headless=True); ctx=await isolated_context(b, viewport={"width":W,"height":1800 if not PHONE else 900}); page=await ctx.new_page()
        await page.route("**/*", handle)
        page.on("pageerror", lambda e: print("PAGEERROR", str(e)[:400])); page.on("console", lambda m: print("CONSOLE", m.text[:300]) if m.type=="error" and "404" not in m.text else None)
        async def on_dialog(dl): S.confirms.append(dl.message); await dl.accept()
        page.on("dialog", on_dialog)
        day=lambda who,n: page.get_by_role("button",name=f"{who}, {DOW[n%7]} {uk(n)}").filter(visible=True)
        summary=page.get_by_role("status",name="Planner summary"); key=page.get_by_role("region",name="Colour key"); dlg=page.get_by_role("dialog")
        chip=lambda nm: key.get_by_role("button",name=nm,exact=True)
        bg=lambda loc: loc.evaluate("e=>getComputedStyle(e).backgroundColor")
        rowsel="tbody tr" if not PHONE else "ul[aria-label^='Plan from'] > li"
        people_rows=page.locator(rowsel).filter(visible=True)
        async def load(qs=""):
            await page.goto(f"{B}/t/{T}/planner?from={d(0)}{qs}"); await expect(summary).to_contain_text("unallocated",timeout=40000)
        try:
            await load()
            await expect(page.get_by_role("heading",name="Resource planner",level=1)).to_be_visible()
            await page.screenshot(path=f"/tmp/browser/planner/week_{W}.png")
            if PHONE: await people_rows.first.screenshot(path="/tmp/browser/planner/weekcards.png")
            await expect(summary).to_contain_text(f"{uk(0)} to {uk(6)}"); await expect(summary).to_contain_text("21 h unallocated across 2 people"); await expect(summary).to_contain_text("1 clash day on leave or closure days"); await expect(summary).to_contain_text("2 h over-booked")
            # part-filled day, over-booked day, free day, leave with work on it, closure, weekend; the Sunday before and the Monday after stay out of this week
            for n,frag,texts in [(0,"5 of 8 hours booked, 3 hours free",["26-0001","3 h free"]),(1,"10 of 8 hours booked, over-booked by 2 hours",["26-0001","26-0002","Over 2 h"]),(2,"0 of 8 hours booked, 8 hours free",["8 h free"]),
                                 (3,"unavailable, 3 of 0 hours booked, clash: work booked here needs moving",["Leave","Clash","26-0002"]),(4,"closed: ZZ Shutdown, 0 of 0 hours booked",["Closed"]),(5,"not a working day",[]),(6,"not a working day",[])]:
                c=day("ZZ Alex Planner",n); await expect(c).to_have_accessible_name(re.compile(re.escape(frag)+"$"))
                for t in texts: await expect(c).to_contain_text(t)
            for n in (1,3,4,5,6): await expect(day("ZZ Alex Planner",n)).not_to_contain_text("free")
            await expect(day("ZZ Bea Parttime",1)).to_contain_text("TRAIN"); await expect(day("ZZ Bea Parttime",1)).to_contain_text("4 h free"); await expect(day("ZZ Bea Parttime",3)).not_to_contain_text("free"); await expect(day("ZZ Bea Parttime",4)).not_to_contain_text("free")
            await expect(people_rows.filter(has_text="ZZ Cy Nopattern")).to_contain_text("No working pattern, so no gaps are shown"); await expect(people_rows.filter(has_text="ZZ Cy Nopattern")).not_to_contain_text("h free")
            await expect(people_rows.filter(has_text="ZZ Alex Planner")).to_contain_text("11 h free"); await expect(people_rows.filter(has_text="ZZ Dee Full")).to_contain_text("No gaps")
            assert "leave_requests" not in S.reads and "leave_periods" not in S.reads, "the planner must not read leave records"
            passed("week view: red free hours per day incl. a part-filled day (3 h), over-booking and a leave clash shown apart, never offset (11 h free); no gaps on leave, closure, weekend or with no working pattern; no leave reasons read")
            # --- stable colours
            code=lambda c,t: c.get_by_text(t,exact=True).locator("xpath=..")
            k1=await bg(chip("26-0001 ZZ Tower Wharf").locator("span").first); k2=await bg(chip("26-0002 ZZ Mill Lane").locator("span").first)
            assert k1==await bg(code(day("ZZ Alex Planner",0),"26-0001"))==await bg(code(day("ZZ Dee Full",2),"26-0001")), "one project, one colour across people and days"
            acts=[await bg(chip(n).locator("span").first) for n in ["BD Business development","ADMIN Administration","TRAIN Training","MGMT Management","OTHER Other internal"]]
            assert len(set(acts))==5 and k1 not in acts and k2 not in acts, acts
            assert await bg(code(day("ZZ Bea Parttime",1),"TRAIN"))==acts[2]
            await expect(key.get_by_text("ZZ Old job")).to_be_visible(); await expect(key.get_by_role("button",name=re.compile("ZZ Old job"))).to_have_count(0)
            await key.get_by_label("Search the colour key").fill("tower 0001"); await expect(chip("26-0001 ZZ Tower Wharf")).to_be_visible(); await expect(key.get_by_role("button")).to_have_count(1)
            await key.get_by_label("Search the colour key").fill("train"); await expect(key.get_by_role("button")).to_have_count(1); await expect(chip("TRAIN Training")).to_be_visible()
            await key.get_by_label("Search the colour key").fill("zz nothing"); await expect(key).to_contain_text("Nothing in the key matches"); await key.get_by_label("Search the colour key").fill("")
            await load(); assert k1==await bg(chip("26-0001 ZZ Tower Wharf").locator("span").first)==await bg(code(day("ZZ Alex Planner",0),"26-0001")), "colour changed on reload"
            passed("colours: a project keeps one colour in the key, across people, days and a reload; five internal activities each have their own; the key searches by code and name; a closed project is in the key but can't be booked")
            # --- filter never invents gaps; gaps only
            await page.get_by_label("Show people booked on").select_option(label="ZZ-26-0002-RES-PLN · ZZ Mill Lane")
            await expect(people_rows).to_have_count(2); await expect(day("ZZ Alex Planner",0)).to_contain_text("3 h free"); await expect(day("ZZ Bea Parttime",1)).to_contain_text("4 h free"); await expect(summary).to_contain_text("21 h unallocated across 2 people")
            assert k1==await bg(chip("26-0001 ZZ Tower Wharf").locator("span").first); await expect(summary).to_contain_text("Free hours count all of each person's work")
            await page.get_by_label("Show people booked on").select_option(label="All work"); await expect(people_rows).to_have_count(4)
            await page.get_by_role("button",name="Gaps only").click(); await expect(people_rows).to_have_count(2); await expect(page).to_have_url(re.compile("gaps=true")); await expect(page.get_by_role("button",name="Gaps only")).to_have_attribute("aria-pressed","true")
            await page.reload(); await expect(summary).to_contain_text("21 h unallocated across 2 people",timeout=40000); await expect(people_rows).to_have_count(2); await expect(people_rows.filter(has_text="ZZ Dee Full")).to_have_count(0)
            await page.get_by_role("button",name="Gaps only").click(); await expect(people_rows).to_have_count(4)
            passed("filters: a project filter keeps each day's real free hours (no false gaps); Gaps only keeps the two people with free hours and survives a reload")
            # --- drag (desktop) or select then tap (phone): prefilled with the remaining hours, nothing saved until confirmed
            n0=len(S.writes)
            if PHONE:
                await chip("TRAIN Training").click(); await expect(chip("TRAIN Training")).to_have_attribute("aria-pressed","true"); await day("ZZ Alex Planner",2).click()
            else:
                await chip("TRAIN Training").drag_to(day("ZZ Alex Planner",2))
            await expect(dlg).to_contain_text(f"ZZ Alex Planner · Wed {uk(2)}"); await expect(dlg.get_by_label("Project or internal activity")).to_have_value("internal:training"); await expect(dlg.get_by_label("Hours")).to_have_value("8")
            assert len(S.writes)==n0, "a drop or tap must not save anything"
            await dlg.get_by_label("Hours").fill("3"); await dlg.get_by_label("Note (optional)").fill("ZZ induction"); await dlg.get_by_role("button",name="Confirm and save").click()
            await expect(dlg.get_by_role("list",name="Booked on this day")).to_contain_text("Internal: Training — 3 h"); await expect(dlg).to_contain_text("ZZ induction"); await expect(dlg).to_contain_text("3 of 8 hours booked. 5 h free.")
            w=S.writes[-1]; assert w[0]=="POST" and w[1]=="internal_allocations" and w[2]["activity"]=="training" and w[2]["hours"]==3 and w[2]["employee_id"]==E1 and w[2]["allocation_date"]==d(2) and w[2]["tenant_id"]==T and "project_id" not in w[2], w
            # split the day: add project time to what is left
            await dlg.get_by_role("button",name="Add more work to this day").click(); await dlg.get_by_label("Project or internal activity").select_option(label="ZZ-26-0001-RES-PLN · ZZ Tower Wharf")
            await expect(dlg.get_by_label("Hours")).to_have_value("5"); await dlg.get_by_label("Hours").fill("1"); await dlg.get_by_role("button",name="Fill remaining 5 h").click(); await expect(dlg.get_by_label("Hours")).to_have_value("5")
            await dlg.get_by_role("button",name="Confirm and save").click(); await expect(dlg).to_contain_text("8 of 8 hours booked."); await expect(dlg.get_by_role("list",name="Booked on this day").get_by_role("listitem")).to_have_count(2)
            w=S.writes[-1]; assert w[1]=="allocations" and w[2]["project_id"]==P1 and w[2]["hours"]==5, w; assert not S.confirms, S.confirms
            # editing to more than the day holds asks first, and changes only that line
            await dlg.get_by_role("button",name="Edit TRAIN, 3 h").click(); await dlg.get_by_label("Hours").fill("4"); await dlg.get_by_role("button",name="Save changes").click(); await expect(dlg).to_contain_text("Over-booked by 1 h")
            assert len(S.confirms)==1 and "over their 8 hours" in S.confirms[0] and "by 1 h" in S.confirms[0], S.confirms
            w=S.writes[-1]; assert w[0]=="PATCH" and w[1]=="internal_allocations" and w[2]["hours"]==4 and len([x for x in S.work if x["allocation_date"]==d(2) and x["employee_id"]==E1])==1, w
            await page.keyboard.press("Escape"); await expect(dlg).to_have_count(0)
            c=day("ZZ Alex Planner",2); await expect(c).to_contain_text("TRAIN"); await expect(c).to_contain_text("26-0001"); await expect(c).to_contain_text("Over 1 h"); await expect(c).not_to_contain_text("free")
            await load(); c=day("ZZ Alex Planner",2); await expect(c).to_contain_text("TRAIN"); await expect(c).to_contain_text("Over 1 h"); await expect(summary).to_contain_text("13 h unallocated across 2 people"); await expect(summary).to_contain_text("3 h over-booked")
            passed(("select then tap" if PHONE else "drag")+": the chip prefills the day with its 8 free hours, saves only on confirm (internal time, no project), split hours fill the rest, an over-booking edit asks first; all still there after a reload")
            # --- select then tap, and keyboard
            await chip("26-0002 ZZ Mill Lane").click(); await expect(chip("26-0002 ZZ Mill Lane")).to_have_attribute("aria-pressed","true"); await expect(key.get_by_role("status")).to_contain_text("ZZ-26-0002-RES-PLN · ZZ Mill Lane selected")
            await expect(day("ZZ Bea Parttime",2)).to_have_accessible_name(re.compile("book ZZ-26-0002-RES-PLN · ZZ Mill Lane$")); await day("ZZ Bea Parttime",2).click()
            await expect(dlg.get_by_label("Project or internal activity")).to_have_value("project:"+P2); await expect(dlg.get_by_label("Hours")).to_have_value("6"); n0=len(S.writes)
            await dlg.get_by_role("button",name="Confirm and save").click(); await expect(dlg).to_contain_text("6 of 6 hours booked."); assert len(S.writes)==n0+1 and S.writes[-1][2]["project_id"]==P2 and S.writes[-1][2]["hours"]==6
            await page.keyboard.press("Escape"); await expect(dlg).to_have_count(0); await key.get_by_role("button",name="Clear selection").click(); await expect(chip("26-0002 ZZ Mill Lane")).to_have_attribute("aria-pressed","false")
            await chip("ADMIN Administration").focus(); await page.keyboard.press("Enter"); await expect(chip("ADMIN Administration")).to_have_attribute("aria-pressed","true")
            await day("ZZ Bea Parttime",1).focus(); await page.keyboard.press("Enter"); await expect(dlg.get_by_label("Project or internal activity")).to_have_value("internal:admin"); await expect(dlg.get_by_label("Hours")).to_have_value("4")
            n0=len(S.writes); await dlg.get_by_role("button",name="Cancel").click(); await page.keyboard.press("Escape"); await expect(dlg).to_have_count(0); assert len(S.writes)==n0, "cancel must not save"
            # leave and closure days take no new work, even with a chip selected
            await day("ZZ Alex Planner",3).click(); await expect(dlg.get_by_role("status")).to_contain_text("ZZ Alex Planner is unavailable on this day (leave or absence). New work can't be booked here. The work below was booked earlier and has been kept")
            await expect(dlg.get_by_role("button",name=re.compile("Add|Confirm"))).to_have_count(0); await expect(dlg.get_by_role("button",name="Remove 26-0002, 3 h")).to_be_visible(); await page.keyboard.press("Escape"); await expect(dlg).to_have_count(0)
            await day("ZZ Alex Planner",4).click(); await expect(dlg.get_by_role("status")).to_contain_text("The business is closed on this day (ZZ Shutdown)"); await expect(dlg.get_by_role("button",name=re.compile("Add|Confirm"))).to_have_count(0); await page.keyboard.press("Escape"); await expect(dlg).to_have_count(0)
            await page.keyboard.press("Escape"); await expect(key.get_by_role("status")).to_have_count(0)
            passed("select then tap books a project with the day's 6 free hours; keyboard select and Enter prefills Administration with 4 h and Cancel saves nothing; leave and closure days offer no new work and keep the old booking; Escape clears the selection")
            # --- lookahead
            look=page.get_by_role("group",name="Lookahead")
            await look.get_by_role("button",name="4 weeks").click(); await expect(page).to_have_url(re.compile("weeks=4")); await expect(summary).to_contain_text(f"{uk(0)} to {uk(27)}"); await expect(summary).to_contain_text("4 weeks, Monday to Sunday")
            wk=page.get_by_role("button",name=re.compile("^Open the week of")).filter(visible=True)
            if PHONE: await expect(people_rows.filter(has_text="ZZ Alex Planner").get_by_role("button",name=re.compile("^Open the week of"))).to_have_count(4)
            else:
                await expect(wk).to_have_count(4)
                assert await page.locator("thead th").first.evaluate("e=>getComputedStyle(e).position")=="sticky" and await page.locator("tbody th").first.evaluate("e=>getComputedStyle(e).position")=="sticky"
            alex=people_rows.filter(has_text="ZZ Alex Planner"); dee=people_rows.filter(has_text="ZZ Dee Full")
            await page.screenshot(path=f"/tmp/browser/planner/four_{W}.png")
            if PHONE: await people_rows.first.screenshot(path="/tmp/browser/planner/fourcards.png")
            # Alex: week 1 has 3 h free (Mon) with a clash and two over-booked days; week 2 has 32 h; weeks 3 and 4 have 40 h each
            for t in ["3 h free","32 h free","40 h free","115 h free"]: await expect(alex).to_contain_text(t)
            await expect(alex.get_by_text("1 clash day, over-booked by 3 h on 2 days")).to_have_count(2 if PHONE else 2)
            for t in ["No gaps","37 h free","40 h free","117 h free"]: await expect(dee).to_contain_text(t)
            await expect(day("ZZ Dee Full",7)).to_have_accessible_name(re.compile("3 of 8 hours booked, 5 hours free$")); await expect(day("ZZ Dee Full",6)).to_have_accessible_name(re.compile("not a working day$"))
            await day("ZZ Dee Full",8).click(); await expect(dlg).to_contain_text(f"ZZ Dee Full · Tue {uk(8)}"); await expect(dlg).to_contain_text("0 of 8 hours booked. 8 h free."); await dlg.get_by_role("button",name="Add work").click(); await expect(dlg.get_by_label("Hours")).to_have_value("8"); await page.keyboard.press("Escape"); await expect(dlg).to_have_count(0)
            await page.get_by_role("button",name="Next 4 weeks").click(); await expect(summary).to_contain_text(f"{uk(28)} to {uk(55)}"); await expect(page).to_have_url(re.compile("from="+d(28)))
            await page.get_by_role("button",name="Today",exact=True).click(); await expect(summary).to_contain_text(f"{d(0)[8:]}/{d(0)[5:7]}/{d(0)[:4]} to {uk(27)}")
            await look.get_by_role("button",name="8 weeks").click(); await expect(summary).to_contain_text(f"{uk(0)} to {uk(55)}"); await expect(alex.get_by_role("button",name=re.compile("^Open the week of")).filter(visible=True) if PHONE else wk).to_have_count(8)
            await page.get_by_label("Start from (Monday of)").fill(d(9)); await expect(summary).to_contain_text(f"{uk(7)} to {uk(62)}")
            await (alex if PHONE else page).get_by_role("button",name=f"Open the week of {uk(7)}").filter(visible=True).click(); await expect(summary).to_contain_text(f"{uk(7)} to {uk(13)}"); await expect(look.get_by_role("button",name="1 week")).to_have_attribute("aria-pressed","true")
            await expect(day("ZZ Alex Planner",7)).to_contain_text("26-0001"); await expect(day("ZZ Alex Planner",8)).to_contain_text("8 h free"); await page.get_by_role("button",name="Previous week").click(); await expect(summary).to_contain_text(f"{uk(0)} to {uk(6)}")
            passed("lookahead: 4 and 8 weeks from the chosen Monday with date range, each week's free hours and clashes per person, a day opens straight from the multi-week view, Next/Today/date picker/open week all land on Mondays"+("" if PHONE else "; names and headings are sticky"))
            # --- restricted view
            S.role="employee"; ST.role="employee"; n0=len(S.writes); await page.goto(f"{B}/t/{T}/planner?from={d(0)}"); await expect(page.get_by_role("heading",name="My work",level=1)).to_be_visible(timeout=40000); await expect(people_rows).to_have_count(1)
            await expect(key.get_by_role("button")).to_have_count(0); await expect(key.get_by_text("ZZ Tower Wharf")).to_be_visible(); await expect(page.get_by_label("Show people booked on")).to_have_count(0); await expect(page.get_by_role("button",name="Suggest rebalancing")).to_have_count(0)
            await day("ZZ Alex Planner",0).click(); await expect(dlg).to_contain_text("ZZ-26-0001-RES-PLN · ZZ Tower Wharf — 5 h"); await expect(dlg.get_by_role("button",name=re.compile("Add|Edit|Remove|Confirm"))).to_have_count(0); await page.keyboard.press("Escape")
            await day("ZZ Alex Planner",3).click(); await expect(dlg.get_by_role("status")).to_contain_text("You are unavailable on this day (leave or absence)"); assert len(S.writes)==n0
            passed("restricted view: an employee sees only their own row with the same colours, no booking chips, filters or edit controls, and nothing is written")
            assert not S.blocked and not ST.forwarded and not ST.refused, (S.blocked,ST.refused); passed("no write reached the database")
        except Exception as e:
            print("FAIL", type(e).__name__, str(e)[:1500]); print((await page.locator("main").aria_snapshot())[:5000]); await page.screenshot(path="/tmp/browser/planner/failure.png"); await b.close(); sys.exit(1)
        await page.goto(f"{B}/t/{T}/planner?from={d(0)}"); 
        await b.close(); print(f"RESULT {ok} passed at {W}px")
asyncio.run(main())
