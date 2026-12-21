"""Training & Competence matrix: page checks with made-up people and training records. Every read the pages make is mocked and
the one save (a renewal's expiry date on the person's own training screen) is kept in this script's memory, so nothing reaches the database.
Run: python3 tests/browser/people/training_matrix.py [width] (1280 by default, 390 for a phone)."""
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
d=lambda n:(TD+timedelta(days=n)).isoformat(); uk=lambda n:(TD+timedelta(days=n)).strftime("%d/%m/%Y")
E1,E2,E3,E4=[str(uuid.UUID(int=0xE30+i)) for i in range(4)]
PEOPLE=[(E1,"ZZ Alex Planner"),(E2,"ZZ Bea Parttime"),(E3,"ZZ Cy Nopattern"),(E4,"ZZ Dee Full")]
SECRET="ZZ private note nobody else reads"
ok=0
def passed(m):
    global ok; ok+=1; print("PASS",m)
class S: role=None; scope="all"; fail=False; training=[]; writes=[]; blocked=[]; calls=0
def TR(i,e,title,kind,status,exp):
    return {"id":str(uuid.UUID(int=0xC30+i)),"employee_id":e,"kind":kind,"title":title,"provider":"ZZ Provider Ltd","status":status,"target_on":None,"completed_on":d(-200) if status=="completed" else None,"expires_on":exp,"notes":SECRET,"version":1}
def seed():
    S.training=[TR(1,E1,"ZZ Site card","certification","completed",d(-1)),TR(2,E1,"zz site CARD ","certification","completed",None),
        TR(3,E1,"ZZ First aid","certification","completed",d(10)),TR(4,E1,"ZZ First aid","certification","in_progress",None),TR(5,E1,"ZZ Excel","course","completed",None),
        TR(6,E2,"ZZ First aid","certification","completed",d(200)),TR(7,E2,"ZZ IPAF","certification","completed",d(-40)),TR(8,E3,"ZZ Site card","certification","planned",None),
        TR(9,E1,"ZZ Lead a team","goal","planned",None),TR(10,E2,"ZZ Dropped","course","cancelled",None)]
def matrix():
    """What the database function returns: scope decided there, goals and cancelled records left out. Notes are added here only to prove the page never shows them."""
    ids=[i for i,_ in PEOPLE] if S.scope=="all" else [E2] if S.scope=="reports" else []
    return {"scope":S.scope if ids else "none","can_edit":S.scope=="all","me":E1,"people":[{"id":i,"full_name":n,"job_title":"ZZ Planner"} for i,n in PEOPLE if i in ids],
        "records":[{k:t[k] for k in("id","employee_id","kind","title","status","completed_on","expires_on","notes")} for t in S.training if t["employee_id"] in ids and t["kind"]!="goal" and t["status"]!="cancelled"]}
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
        if tail=="working_patterns": return await js([])
        if tail=="training_records": return await js([t for t in S.training if t["employee_id"]==eq("employee_id")] if "employee_id" in q else [])
        if tail in("check_ins","check_in_actions","performance_reviews","timesheets","leave_requests","leave_periods","diary_entries","allocations","internal_allocations","diary_whereabouts","calendar_closures"): return await js([])
        if tail=="tenant_memberships" and S.role and "commercial_access" in u and "role" in u and "email" not in u: return await js({"id":str(uuid.UUID(int=400)),"role":S.role,"status":"active","commercial_access":False})
        return await route.continue_()
    body=r.post_data_json if r.post_data else None
    if name=="training_matrix":
        S.calls+=1; assert body=={"_tenant":T}, body
        if S.fail: return await js({"message":"boom","code":"XX000"},500)
        return await js(matrix())
    if name=="approval_summary": return await js({"approver":False,"admin":S.role!="employee","time_on":True,"timesheets":0,"leave":0})
    if name=="approval_inbox": return await js({"admin":S.role!="employee","time_on":True,"leave":[],"timesheets":[]})
    if name in("my_manager_flags","manager_flag_inbox","availability_blocks","my_project_client_names"): return await js([])
    if name=="employee_onboarding": return await js({"role":"none","me":E1,"plans":[],"mine":None})
    if name=="employee_hr_documents": return await js({"items":[]})
    if name=="my_line_manager": return await js(None)
    if tail=="training_records" and m=="PATCH":
        hit=[t for t in S.training if t["id"]==eq("id") and str(t["version"])==eq("version")]
        assert hit and hit[0]["employee_id"]==E1, "only the signed-in person's own record is updated here"
        hit[0].update(**body,version=hit[0]["version"]+1); S.writes.append(body); return await js([{"id":hit[0]["id"]}])
    if m in("PATCH","DELETE","PUT") or (m=="POST" and (not tail.startswith("rpc/") or re.match(r"(set|record|create|confirm|generate|issue|cancel|save|reverse|update|delete|remove|add|move|decide|request|raise|resolve)_",name))): S.blocked.append((m,tail)); return await route.abort()
    return await route.continue_()
async def main():
    seed()
    async with async_playwright() as p:
        b=await p.chromium.launch(headless=True); ctx=await signed_in_context(b, viewport={"width":W,"height":1800 if not PHONE else 900}); page=await ctx.new_page()
        await page.route("**/*", handle)
        page.on("pageerror", lambda e: print("PAGEERROR", str(e)[:400])); page.on("console", lambda m: print("CONSOLE", m.text[:300]) if m.type=="error" and "404" not in m.text and "400" not in m.text and "500" not in m.text else None)
        main_=page.locator("main")
        shot=lambda n: page.screenshot(path=f"/tmp/browser/training_matrix/{n}_{W}.png")
        flt=page.get_by_role("group",name="Filter by status"); pri=page.get_by_role("region",name="Expiry priorities"); grid=page.get_by_role("region",name="People and qualifications")
        rows=(grid.get_by_role("list",name="Training and competence by person").locator("> li") if PHONE else grid.locator("tbody tr")).filter(visible=True)
        who=lambda n: rows.filter(has_text=n)
        chip=lambda label,n: flt.get_by_role("button",name=f"{label} {n}",exact=True)
        try:
            # ===== Owner/Admin: everyone =====
            await page.goto(f"{B}/t/{T}/people/training"); await expect(page.get_by_role("heading",name="Training & competence",level=1)).to_be_visible(timeout=40000)
            await expect(chip("Expired",2)).to_be_visible(timeout=40000); await shot("all")
            await expect(main_).to_contain_text(f"Every active person in this business. Courses and certificates from each person's own training records, as at {uk(0)}."); await expect(main_).not_to_contain_text("Read-only for you")
            for label,n in [("Due soon",1),("In date",1),("No expiry date",1),("In progress",1),("No record",10)]: await expect(chip(label,n)).to_be_visible()
            await expect(main_).to_contain_text("among 4 people and 4 qualifications")
            await expect(pri).to_contain_text("2 expired · 1 due within 30 days. Longest overdue first.")
            items=pri.get_by_role("listitem"); await expect(items).to_have_count(3)
            await expect(items.nth(0)).to_contain_text("ZZ Bea Parttime · ZZ IPAF"); await expect(items.nth(0)).to_contain_text(f"40 days overdue · expired {uk(-40)}")
            await expect(items.nth(1)).to_contain_text("ZZ Alex Planner · ZZ Site card"); await expect(items.nth(1)).to_contain_text(f"1 day overdue · expired {uk(-1)} · Another record of this title has no expiry date")
            await expect(items.nth(2)).to_contain_text("ZZ Alex Planner · ZZ First aid"); await expect(items.nth(2)).to_contain_text(f"10 days left · expires {uk(10)} · Renewal in progress")
            await expect(rows).to_have_count(4)
            for t in ["Expired","Due soon","No expiry date","Renewal in progress","Another record of this title has no expiry date"]: await expect(who("ZZ Alex Planner")).to_contain_text(t)
            await expect(who("ZZ Bea Parttime")).to_contain_text("In date"); await expect(who("ZZ Bea Parttime")).to_contain_text(uk(200)); await expect(who("ZZ Cy Nopattern")).to_contain_text("In progress"); await expect(who("ZZ Cy Nopattern")).to_contain_text("Planned, not started")
            await expect(who("ZZ Dee Full")).to_contain_text("No record"); await expect(who("ZZ Dee Full")).not_to_contain_text("Expired")
            if PHONE:
                await expect(who("ZZ Dee Full")).to_contain_text("No record: ZZ Excel, ZZ First aid, ZZ IPAF, ZZ Site card"); await expect(grid.locator("table")).to_be_hidden()
            else:
                await expect(grid.get_by_role("columnheader")).to_have_text(["Person","ZZ Excel","ZZ First aid","ZZ IPAF","ZZ Site card"]); await expect(who("ZZ Dee Full").get_by_role("cell")).to_have_count(4)
                await expect(who("ZZ Alex Planner").get_by_role("cell").nth(3)).to_contain_text(f"{uk(-1)} · 1 day overdue")
            for t in [SECRET,"ZZ Provider Ltd","ZZ Lead a team","ZZ Dropped","Verified","Required","Competent"]: await expect(main_).not_to_contain_text(t)
            await expect(main_).to_contain_text("it is not a check of competence"); await expect(main_).to_contain_text("it doesn't mean the qualification is required")
            passed("Owner/Admin: every active person against the recorded titles, six states told apart with counts, the undated duplicate still shows Expired, priorities longest overdue first with days, no notes, providers, goals or cancelled records")

            # ===== search and filter, kept in the address =====
            await page.get_by_role("searchbox",name="Person").fill("bea"); await expect(rows).to_have_count(1); await expect(chip("Expired",1)).to_be_visible(); await expect(chip("No record",2)).to_be_visible(); await expect(pri.get_by_role("listitem")).to_have_count(1)
            await expect(page).to_have_url(re.compile("person=bea")); await page.reload(); await expect(chip("Expired",1)).to_be_visible(timeout=40000); await expect(page.get_by_role("searchbox",name="Person")).to_have_value("bea"); await expect(rows).to_have_count(1)
            await page.get_by_role("searchbox",name="Qualification").fill("FIRST"); await expect(chip("In date",1)).to_be_visible(); await expect(chip("Expired",0)).to_be_visible(); await expect(main_).to_contain_text("among 1 person and 1 qualification"); await expect(pri).to_contain_text("Nothing recorded as expired or due within 30 days in this search")
            await page.get_by_role("searchbox",name="Person").fill("zz nobody"); await expect(grid).to_contain_text("Nothing matches this search or status"); await grid.get_by_role("button",name="Clear the search").click(); await expect(rows).to_have_count(4); await expect(page).not_to_have_url(re.compile("person="))
            await chip("Expired",2).click(); await expect(chip("Expired",2)).to_have_attribute("aria-pressed","true"); await expect(rows).to_have_count(2); await expect(who("ZZ Cy Nopattern")).to_have_count(0); await expect(page).to_have_url(re.compile("status=expired")); await shot("expired")
            if PHONE: await expect(who("ZZ Alex Planner")).not_to_contain_text("ZZ First aid")
            else: await expect(grid.get_by_role("columnheader")).to_have_text(["Person","ZZ IPAF","ZZ Site card"])
            await chip("No record",10).click(); await expect(rows).to_have_count(4); await chip("No expiry date",1).click(); await expect(rows).to_have_count(1); await expect(who("ZZ Alex Planner")).to_contain_text("ZZ Excel" if PHONE else "No expiry date")
            await flt.get_by_role("button",name="All statuses").click(); await expect(rows).to_have_count(4); await expect(page).not_to_have_url(re.compile("status="))
            passed("search by person and by qualification narrows the grid, counts and priorities and survives a reload; status chips filter to the people and titles that have one; nothing-matches message clears")

            # ===== opening the right existing training screen, saving a renewal date, and coming back =====
            await expect(who("ZZ Bea Parttime").get_by_role("link",name="Update ZZ Bea Parttime's training")).to_have_attribute("href",re.compile(f"/people/{E2}\\?section=training$"))
            await expect(pri.get_by_role("listitem").nth(0).get_by_role("link")).to_have_attribute("href",re.compile(f"/people/{E2}\\?section=training$"))
            before=S.calls; await who("ZZ Alex Planner").get_by_role("link",name="Update ZZ Alex Planner's training").click(); await expect(page).to_have_url(re.compile(r"/people/me\?section=training$"))
            card=page.get_by_role("listitem").filter(has_text=re.compile("site card",re.I)).filter(has_not_text="Expired"); await expect(card).to_have_count(1,timeout=40000)
            await card.get_by_text("Update",exact=True).click(); await card.get_by_label("Expires on").fill(d(300)); await card.get_by_role("button",name="Save").click()
            await expect(page.get_by_role("listitem").filter(has_text=re.compile("site card",re.I)).filter(has_text=f"Expires {uk(300)}")).to_have_count(1)
            assert len(S.writes)==1 and S.writes[0]["expires_on"]==d(300), S.writes
            assert len([t for t in S.training if t["employee_id"]==E1 and "site" in t["title"].lower()])==2, "the expired record is kept as history"
            await page.go_back(); await expect(chip("Expired",1)).to_be_visible(timeout=40000); assert S.calls>before, "the matrix is read again on return"
            await expect(chip("In date",2)).to_be_visible(); await expect(pri.get_by_role("listitem")).to_have_count(2); await expect(pri).not_to_contain_text("ZZ Site card"); await expect(who("ZZ Alex Planner")).to_contain_text(uk(300)); await shot("renewed")
            passed("Update opens the person's existing training screen (own in My Space, others in People); a later known expiry saved there shows In date on return without a reload, with the expired record kept as history")

            # ===== loading failure =====
            S.fail=True; await page.reload(); await expect(page.get_by_role("alert").filter(has_text="The training matrix didn't load. Nothing has been changed.")).to_be_visible(timeout=60000)
            S.fail=False; await page.get_by_role("button",name="Try again").click(); await expect(chip("Expired",1)).to_be_visible(timeout=40000)
            passed("a failed read shows an error with Try again, which recovers")

            # ===== a line manager with the employee role: direct reports only, read-only =====
            S.role="employee"; S.scope="reports"
            await page.goto(f"{B}/t/{T}/people"); link=page.get_by_role("link",name="Training & competence matrix"); await expect(link).to_be_visible(timeout=40000); await link.click()
            await expect(chip("Expired",1)).to_be_visible(timeout=40000); await shot("reports")
            await expect(main_).to_contain_text("The people who currently report to you."); await expect(main_).to_contain_text("Read-only for you: records are updated by the person in My Space or by an Owner/Admin.")
            await expect(rows).to_have_count(1); await expect(who("ZZ Bea Parttime")).to_contain_text("Expired"); await expect(main_).not_to_contain_text("ZZ Alex Planner"); await expect(main_).not_to_contain_text("ZZ Site card")
            await expect(main_.get_by_role("link",name=re.compile("^Update"))).to_have_count(0); await expect(main_).not_to_contain_text(SECRET)
            passed("line manager: reached from People, sees only the current direct report, read-only with no Update links")

            # ===== nobody reports to them =====
            S.scope="none"; await page.goto(f"{B}/t/{T}/people/training"); await expect(main_).to_contain_text("Nobody to show here",timeout=40000)
            await expect(main_.get_by_role("link",name="Open your own training in My Space")).to_have_attribute("href",re.compile(r"/people/me\?section=training$")); await expect(main_).not_to_contain_text("ZZ Bea Parttime")
            await page.goto(f"{B}/t/{T}/people"); await expect(page.get_by_role("heading",name="My hours",level=1)).to_be_visible(timeout=40000); await expect(page.get_by_text("ZZ Alex Planner").first).to_be_visible(); await expect(page.get_by_role("link",name="Training & competence matrix")).to_have_count(0)
            passed("no reports: a clear message with a link to the person's own training, nobody else shown, and no matrix link on People")
            assert not S.blocked, S.blocked; assert len(S.writes)==1; passed("only the one renewal save was made, and it stayed in this script")
        except Exception as e:
            print("FAIL", type(e).__name__, str(e)[:1800]); print((await page.locator("body").aria_snapshot())[:6000]); await page.screenshot(path="/tmp/browser/training_matrix/failure.png"); await b.close(); sys.exit(1)
        await b.close(); print(f"RESULT {ok} passed at {W}px")
asyncio.run(main())
