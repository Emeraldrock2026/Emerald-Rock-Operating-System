"""Menu, tabs and the Project Register: page checks with made-up enquiries, projects, clients and people.
Every business read is answered here (unknown reads come back empty) and any save is refused and counted, so nothing real
is shown or changed. Run: python3 tests/browser/nav/register.py [width] (1280 by default, 390 for a phone)."""
import asyncio, sys, json, re, uuid
from urllib.parse import urlparse, parse_qs
from playwright.async_api import async_playwright, expect
from lovable_playwright_defaults import signed_in_context
W=int(sys.argv[1]) if len(sys.argv)>1 else 1280
PHONE=W<1024
T="9dc6a64c-5c2c-4b23-885c-a1fed0adc2a7"; B="http://localhost:8080"
U=lambda n:str(uuid.UUID(int=0xF700+n))
E1,E2,E3,E4=U(1),U(2),U(3),U(4); C1,C2=U(11),U(12); P1,P2=U(21),U(22); O1,O2,O3=U(31),U(32),U(33)
ok=0
def passed(m):
    global ok; ok+=1; print("PASS",m)
class S: role=None; commercial=False; calls=[]; writes=[]; team=[]; team_calls=[]
SESSION={"tenant_memberships","tenants","tenant_modules","modules","user_preferences","platform_admins"}
PEOPLE=[{"id":E1,"full_name":"ZZ Alex Owner","job_title":"ZZ Director","email":None,"active":True,"user_id":U(91),"version":1},{"id":E2,"full_name":"ZZ Bea Manager","job_title":"ZZ Planner","email":None,"active":True,"user_id":U(92),"version":1},
        {"id":E3,"full_name":"ZZ Cy Nologin","job_title":"ZZ Planner","email":None,"active":True,"user_id":None,"version":1},{"id":E4,"full_name":"ZZ Dee Inactive","job_title":"ZZ Planner","email":None,"active":False,"user_id":U(94),"version":1}]
CLIENTS=[{"id":C1,"name":"ZZ Harbour Homes","contact_name":"","contact_email":None,"active":True,"version":1},{"id":C2,"name":"ZZ Quay Estates","contact_name":"","contact_email":None,"active":True,"version":1}]
PROJ=lambda i,ref,name,c,st,pm:{"id":i,"reference":ref,"name":name,"client_id":c,"project_manager_id":pm,"status":st,"start_date":"2026-01-05","planned_finish_date":"2027-01-29","scope":"","version":1,"number_id":None,"sector_code":None,"service_code":None}
PROJECTS=[PROJ(P1,"ERC-26-9001-RES-PLN","ZZ Quayside planning",C1,"active",E2),PROJ(P2,"ZZ-LEGACY-7","ZZ Old mill programme",C2,"archived",None)]
OPP=lambda i,title,stage,c,**k:{"id":i,"client_id":c,"contact_id":None,"owner_employee_id":E1,"title":title,"scope":"","stage":stage,"submission_deadline":None,"decision_date":None,"delivery_start":None,"delivery_end":None,"fee":None,"estimated_hours":None,"win_probability":None,"next_action":"","next_action_date":None,"close_reason":"","closed_on":None,"project_id":None,"final_fee":None,"final_budget_hours":None,"version":1,"created_at":"2026-11-01T09:00:00+00:00","reference":None,**k}
OPPS=[OPP(O1,"ZZ Quayside enquiry","won",C1,project_id=P1,reference="ERC-26-9001-RES-PLN",closed_on="2026-01-02"),
      OPP(O2,"ZZ Dock road tender","pricing",C2,next_action="ZZ Call the client",next_action_date="2026-01-06"),
      OPP(O3,"ZZ Canal wharf bid","lost",C1,close_reason="ZZ Price",closed_on="2026-03-03")]
async def handle(route):
    r=route.request; u=r.url
    if "supabase.co" not in u or "/auth/" in u: return await route.continue_()
    m=r.method; pu=urlparse(u); tail=pu.path.split("/v1/")[-1]; q=parse_qs(pu.query); name=tail.replace("rpc/","")
    js=lambda body,status=200: route.fulfill(status=status, content_type="application/json", body=json.dumps(body), headers={"content-range":"0-0/*"})
    one="vnd.pgrst.object" in (r.headers.get("accept") or "")
    if "/storage/" in u: return await js([])
    if m in("GET","HEAD"):
        S.calls.append(tail)
        if tail=="tenant_memberships" and S.role and "commercial_access" in u and "role" in u and "email" not in u: return await js({"id":str(uuid.UUID(int=400)),"role":S.role,"status":"active","commercial_access":S.commercial})
        if tail in SESSION: return await route.continue_()
        if tail=="employees":
            if "user_id" in q: return await js({**PEOPLE[0],"user_id":q["user_id"][0][3:]})
            return await js(PEOPLE if S.role!="employee" else PEOPLE[:1])
        if tail=="clients": return await js(CLIENTS)
        # As the database now does: only an Owner/Admin gets every project; everyone else only the one they were added to.
        if tail=="projects":
            if "description" in u: return await js({"id":P1,"description":"","site_address":"","contract_form":"","contract_reference":"","contract_notes":"","template_id":None,"version":1})
            return await js(PROJECTS if S.role is None else PROJECTS[:1])
        if tail=="project_team": return await js(S.team)
        if tail=="opportunities": return await js(OPPS)
        if one: return await js({"code":"PGRST116","details":"The result contains 0 rows","hint":None,"message":"no rows"},406)
        return await js([])
    if tail.startswith("rpc/"):
        S.calls.append(name)
        if name=="my_project_client_names": return await js([{"project_id":P1,"client_name":"ZZ Harbour Homes"},{"project_id":P2,"client_name":"ZZ Quay Estates"}])
        if name=="approval_summary": return await js({"approver":S.role!="employee","admin":S.role is None,"time_on":True,"timesheets":0,"leave":0})
        if name in("training_matrix",): return await js({"scope":"all" if S.role is None else "none","people":[],"records":[]})
        if name=="employee_onboarding": return await js({"role":"admin" if S.role is None else "none","plans":[],"mine":None})
        if name=="project_role_of": return await js(None if S.role is None else "member")
        return await js(None)
    if tail=="project_team" and m=="POST":
        body=r.post_data_json; S.team_calls.append(("add",body)); who=next(x for x in PEOPLE if x["id"]==body["employee_id"])
        S.team.append({"id":U(60+len(S.team_calls)),"employee_id":body["employee_id"],"project_role":body["project_role"],"version":1,"employees":{"full_name":who["full_name"],"job_title":who["job_title"]}}); return await js(None,201)
    if tail=="project_team" and m=="DELETE":
        i=q["id"][0][3:]; S.team_calls.append(("remove",i)); S.team[:]=[x for x in S.team if x["id"]!=i]; return await js(None,204)
    S.writes.append((m,tail)); return await js({"message":"writes are not allowed in this check"},400)

async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(headless=True); ctx=await signed_in_context(b, viewport={"width":W,"height":1800 if not PHONE else 900}); page=await ctx.new_page()
        await page.route("**/*", handle)
        async def menu():
            """The primary menu: the fixed rail on a wide screen, the drawer behind Menu on a phone."""
            if PHONE: await page.get_by_role("button",name="Menu",exact=True).click()
            return page.get_by_role("navigation",name="Main").filter(visible=True)
        async def close():
            if PHONE: await page.keyboard.press("Escape"); await expect(page.get_by_role("dialog")).to_have_count(0)
        try:
            reg=page.get_by_role("list",name="Project Register",exact=True); rows=reg.get_by_role("listitem")
            tabs=page.get_by_role("navigation",name="Projects tabs")
            # 1. Director: six areas, Projects highlighted, tabs under the heading
            await page.goto(f"{B}/t/{T}/projects"); await expect(page.get_by_role("heading",name="Project Register",level=1)).to_be_visible(timeout=60000)
            nav=await menu(); await expect(nav.get_by_role("link")).to_have_text(["Home","Projects","Resources","People","My Space","Business"])
            await expect(nav.get_by_role("link",name="Projects",exact=True)).to_have_attribute("aria-current","page"); await close()
            await expect(tabs.get_by_role("link")).to_have_text(["Project Register","Pipeline","Clients","Client onboarding","Approval & signing","Workload forecast"])
            await expect(tabs.get_by_role("link",name="Project Register")).to_have_attribute("aria-current","page")
            passed("director sees six areas with Projects highlighted and its tabs under the heading")
            # 2. One row per record: enquiry and its project joined by the real link only
            await expect(rows).to_have_count(4)
            linked=rows.filter(has_text="ZZ Quayside planning"); await expect(linked).to_contain_text("ERC-26-9001-RES-PLN"); await expect(linked).to_contain_text("From enquiry: won"); await expect(linked).to_contain_text("Owner: ZZ Bea Manager")
            await expect(rows.filter(has_text="ZZ Quayside enquiry")).to_have_count(0)
            await expect(linked.get_by_role("link",name="Open project ZZ Quayside planning")).to_have_attribute("href",re.compile(f"/projects/{P1}$"))
            await expect(linked.get_by_role("link",name="Open enquiry ZZ Quayside planning")).to_have_attribute("href",re.compile(f"open={O1}"))
            passed("a won enquiry and its project are one row, with both the project and the enquiry history one click away")
            open_=rows.filter(has_text="ZZ Dock road tender"); await expect(open_).to_contain_text("Pricing"); await expect(open_).to_contain_text("ZZ Call the client"); await expect(open_).to_contain_text("Overdue: 06/01/2026"); await expect(open_).to_contain_text("Owner: ZZ Alex Owner"); await expect(open_).to_contain_text("No reference yet")
            lost=rows.filter(has_text="ZZ Canal wharf bid"); await expect(lost).to_contain_text("Lost"); await expect(lost).to_contain_text("Closed: ZZ Price")
            legacy=rows.filter(has_text="ZZ Old mill programme"); await expect(legacy).to_contain_text("Archived"); await expect(legacy).to_contain_text("ZZ-LEGACY-7"); await expect(legacy).to_contain_text("Owner: Not assigned"); await expect(legacy.get_by_role("link",name=re.compile("Open enquiry"))).to_have_count(0)
            passed("open, lost and legacy archived records all show with stage, owner and next step")
            # 3. Search and filters live in the address
            await page.get_by_label("Search the register").fill("zz price"); await expect(rows).to_have_count(1); await expect(page).to_have_url(re.compile("q=zz"))
            await page.get_by_role("button",name="Clear filters").click(); await expect(rows).to_have_count(4)
            await page.get_by_role("combobox",name="Stage").click(); await page.get_by_role("option",name="Unsuccessful (1)").click(); await expect(rows).to_have_count(1); await expect(rows).to_contain_text("ZZ Canal wharf bid"); await expect(page).to_have_url(re.compile("show=unsuccessful"))
            await page.goto(f"{B}/t/{T}/projects?show=closed&client={C2}"); await expect(rows).to_have_count(1,timeout=40000); await expect(rows).to_contain_text("ZZ Old mill programme")
            await page.goto(f"{B}/t/{T}/projects?client={C1}"); await expect(rows).to_have_count(2,timeout=40000)
            passed("search, stage and client filters narrow the register and survive a direct link")
            # 4. New enquiry is the primary action and opens the existing form
            await page.goto(f"{B}/t/{T}/projects"); await expect(rows).to_have_count(4,timeout=40000)
            await page.get_by_role("link",name="New enquiry").click(); await expect(page.get_by_role("dialog")).to_be_visible(timeout=40000)
            await expect(page.get_by_role("dialog").get_by_role("heading",name="Add opportunity")).to_be_visible(); await expect(page).not_to_have_url(re.compile("act=new"))
            await page.keyboard.press("Escape"); await expect(page.get_by_role("dialog")).to_have_count(0)
            await expect(tabs.get_by_role("link",name="Pipeline")).to_have_attribute("aria-current","page")
            passed("New enquiry opens the existing enquiry form on the Pipeline tab")
            # 5. An enquiry row opens its workflow; a project page keeps the tab and offers a way back
            await page.goto(f"{B}/t/{T}/projects"); await expect(rows).to_have_count(4,timeout=40000)
            await open_.get_by_role("link",name="ZZ Dock road tender",exact=True).click(); await expect(page).to_have_url(re.compile(f"/opportunities\\?.*open={O2}"),timeout=40000)
            await expect(page.get_by_role("main").get_by_text("ZZ Dock road tender").first).to_be_visible(timeout=40000)
            await page.goto(f"{B}/t/{T}/projects/{P1}"); backl=page.get_by_role("link",name="Back to Project Register"); await expect(backl).to_be_visible(timeout=40000)
            await expect(tabs.get_by_role("link",name="Project Register")).to_have_attribute("aria-current","page")
            await backl.click(); await expect(rows).to_have_count(4,timeout=40000)
            passed("an enquiry opens its workflow, and a project page shows where it sits and the way back")
            # 6. Bell and account menu replace the old menu entries
            await expect(page.get_by_role("link",name=re.compile("^Notifications")).filter(visible=True)).to_have_attribute("href",re.compile("/approvals$"))
            nav=await menu(); await expect(nav.get_by_role("link",name=re.compile("Approvals|Notifications|Settings|Exports|Clients|Timesheets"))).to_have_count(0)
            await page.get_by_role("button",name=re.compile("^Account menu")).filter(visible=True).click(); await page.get_by_role("menuitem",name="Settings").click()
            await expect(page.get_by_role("navigation",name="Settings tabs").get_by_role("link",name="All settings")).to_have_attribute("aria-current","page",timeout=40000)
            passed("notifications sit behind the bell and Settings in the account menu, with its own tabs")
            # 7. Other areas: Resources, People and Business group their pages; My Space clusters its sections
            await page.goto(f"{B}/t/{T}/team"); rt=page.get_by_role("navigation",name="Resources tabs"); await expect(rt.get_by_role("link",name="Team workload")).to_have_attribute("aria-current","page",timeout=40000); await expect(rt.get_by_role("link",name="Planner")).to_be_visible()
            await page.goto(f"{B}/t/{T}/people"); pt=page.get_by_role("navigation",name="People tabs"); await expect(pt.get_by_role("link",name="Directory")).to_have_attribute("aria-current","page",timeout=40000)
            for n in ["Leave & absence","Training","Onboarding","Performance","Documents"]: await expect(pt.get_by_role("link",name=n,exact=True)).to_be_visible(timeout=40000)
            await page.get_by_label("Search people").fill("bea"); await expect(page.get_by_role("main").get_by_role("link",name="ZZ Bea Manager")).to_be_visible(); await expect(page.get_by_role("main").get_by_role("link",name="ZZ Alex Owner")).to_have_count(0)
            await page.goto(f"{B}/t/{T}/exports"); bt=page.get_by_role("navigation",name="Business tabs"); await expect(bt.get_by_role("link",name="Exports")).to_have_attribute("aria-current","page",timeout=40000); await expect(bt.get_by_role("link")).to_have_text(["Overview","Finance","Exports"])
            await page.goto(f"{B}/t/{T}/people/me?section=leave"); sp=page.get_by_role("navigation",name="My space"); await expect(sp.get_by_role("button",name="Annual leave")).to_have_attribute("aria-current","page",timeout=40000)
            for n in ["Day to day","Development","Records"]: await expect(sp.get_by_text(n,exact=True)).to_be_visible()
            await sp.get_by_role("button",name="My diary").click(); await expect(page).to_have_url(re.compile("section=diary")); await expect(sp.get_by_role("button",name="My diary")).to_have_attribute("aria-current","page")
            nav=await menu(); await expect(nav.get_by_role("link",name="My Space")).to_have_attribute("aria-current","page"); await close()
            passed("Resources, People and Business hold their pages as tabs; the directory searches; My Space clusters its sections")
            # 8. Owner/Admin decides the project team: only active people with a login are offered; access is given and taken away
            await page.goto(f"{B}/t/{T}/projects/{P1}"); sec=page.get_by_role("navigation",name="ERC-26-9001-RES-PLN"); await sec.get_by_role("button",name="Project team").click(timeout=60000)
            main_=page.get_by_role("main"); await expect(main_.get_by_text("No one has been given access yet. Only Owner/Admins can see this project.")).to_be_visible(timeout=40000)
            await expect(main_.get_by_text("Being booked on the project in the planner does not give access.")).to_be_visible()
            await main_.get_by_role("combobox",name="Person to add").click()
            await expect(page.get_by_role("option")).to_have_text(["ZZ Alex Owner","ZZ Bea Manager"]); await page.get_by_role("option",name="ZZ Bea Manager").click()
            await main_.get_by_role("button",name="Give access").click(); await expect(main_.get_by_role("listitem").filter(has_text="ZZ Bea Manager")).to_be_visible(timeout=40000)
            assert S.team_calls==[("add",{"tenant_id":T,"project_id":P1,"employee_id":E2,"project_role":"member"})], S.team_calls
            page.once("dialog", lambda d: asyncio.ensure_future(d.accept())); await main_.get_by_role("button",name="Remove").click()
            await expect(main_.get_by_text("No one has been given access yet.")).to_be_visible(timeout=40000); assert S.team_calls[-1][0]=="remove" and len(S.team_calls)==2, S.team_calls
            passed("an Owner/Admin gives and removes project access on the Project team tab; people without a login or inactive are not offered")
            # 9. Manager, even with commercial access: assigned projects only, no pipeline, cannot create projects or change a team
            S.role="resource_manager"; S.commercial=True; S.calls.clear(); S.team.append({"id":U(70),"employee_id":E2,"project_role":"member","version":1,"employees":{"full_name":"ZZ Bea Manager","job_title":"ZZ Planner"}})
            await page.goto(f"{B}/t/{T}/projects"); await expect(page.get_by_role("heading",name="My projects",level=1)).to_be_visible(timeout=60000); await expect(rows).to_have_count(1)
            await expect(tabs.get_by_role("link")).to_have_text(["Project Register","Clients"]); await expect(page.get_by_role("link",name="New enquiry")).to_have_count(0); await expect(page.get_by_role("button",name="New project")).to_have_count(0)
            await expect(rows.filter(has_text="From enquiry")).to_have_count(0); assert "opportunities" not in S.calls, S.calls
            nav=await menu(); await expect(nav.get_by_role("link")).to_have_text(["Home","My Projects","Resources","People","My Space","Business"]); await close()
            await page.goto(f"{B}/t/{T}/opportunities"); await expect(page.get_by_role("main").get_by_text("The pipeline is for Owner/Admins")).to_be_visible(timeout=40000); assert "opportunities" not in S.calls, S.calls
            await page.goto(f"{B}/t/{T}/projects/{P1}"); await sec.get_by_role("button",name="Project team").click(timeout=60000)
            await expect(main_.get_by_role("listitem").filter(has_text="ZZ Bea Manager")).to_be_visible(timeout=40000); await expect(main_.get_by_role("button",name="Give access")).to_have_count(0); await expect(main_.get_by_role("button",name="Remove")).to_have_count(0)
            await page.goto(f"{B}/t/{T}/projects/{P2}"); await expect(page.get_by_role("heading",name="Project not found",level=1)).to_be_visible(timeout=40000)
            passed("a manager with commercial access sees only assigned projects, no pipeline, cannot create projects or change a team, and a direct link to another project shows nothing")
            # 10. Employee: own areas only, own projects, nothing about clients, people or the pipeline requested
            S.role="employee"; S.calls.clear()
            await page.goto(f"{B}/t/{T}/projects"); await expect(page.get_by_role("heading",name="My projects",level=1)).to_be_visible(timeout=60000); await expect(rows).to_have_count(1)
            nav=await menu(); await expect(nav.get_by_role("link")).to_have_text(["Home","My Projects","My Work","My Space"]); await close()
            await expect(tabs).to_have_count(0); await expect(page.get_by_role("link",name="New enquiry")).to_have_count(0); await expect(page.get_by_role("button",name="New project")).to_have_count(0)
            assert "opportunities" not in S.calls and "clients" not in S.calls, S.calls
            await page.goto(f"{B}/t/{T}/planner"); wt=page.get_by_role("navigation",name="Resources tabs"); await expect(wt.get_by_role("link",name="My plan")).to_have_attribute("aria-current","page",timeout=40000); await expect(wt.get_by_role("link",name="Team workload")).to_have_count(0)
            passed("an employee sees Home, My Projects, My Work and My Space, and only their own projects")
            # 11. My Business loads at this width even when the cash reply carries no date
            S.role=None; S.commercial=False
            await page.goto(f"{B}/t/{T}/overview"); bt2=page.get_by_role("navigation",name="Business tabs"); await expect(bt2.get_by_role("link",name="Overview")).to_have_attribute("aria-current","page",timeout=60000)
            await expect(page.get_by_role("heading",name="This business didn't load")).to_have_count(0); await expect(page.get_by_role("main").get_by_role("heading",level=1)).to_be_visible()
            passed("My Business opens with its tabs instead of failing")
            assert S.writes==[], S.writes; assert len(S.team_calls)==2, S.team_calls; passed("only the two project team changes were made, and they stayed in this script")
        except Exception:
            print(await page.locator("body").aria_snapshot()); raise
        finally:
            await b.close()
    print(f"{ok} passed at {W}")
asyncio.run(main())
