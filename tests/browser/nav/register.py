"""Menu, tabs and the Project Register: page checks with made-up enquiries, projects, clients and people.
Every data read, the signed-in person's business and module switches included, is answered here from made-up records
(unknown reads come back empty), any save is refused and counted, and server functions are stopped, so nothing is read from
or written to the database. The handler is installed before the first page is opened. Run: python3 tests/browser/nav/register.py [width] (1280 by default, 390 for a phone)."""
import asyncio, sys, os, json, re, uuid
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from urllib.parse import urlparse, parse_qs
from playwright.async_api import async_playwright, expect
from strict import isolated_context as signed_in_context
from strict import Strict, T as MADE_UP
import strict
W=int(sys.argv[1]) if len(sys.argv)>1 else 1280
PHONE=W<1024
T=MADE_UP; B="http://localhost:8080"; SES=Strict(modules=("clients_projects","resource_planning","commercial","photos")); STOPPED=[]
U=lambda n:str(uuid.UUID(int=0xF700+n))
E1,E2,E3,E4=U(1),U(2),U(3),U(4); C1,C2=U(11),U(12); P1,P2=U(21),U(22); O1,O2,O3=U(31),U(32),U(33)
ok=0
def passed(m):
    global ok; ok+=1; print("PASS",m)
class S: role=None; commercial=False; calls=[]; writes=[]; team=[]; team_calls=[]; enquiries=[]; pmods=[{"module_id":"photos","enabled":True}]
PH=lambda n,title,*at:{"id":U(80+n),"title":title,"caption":"","tags":[],"folder_id":None,"current_version":len(at),"updated_at":at[-1],"version":1,"project_file_versions":[{"id":U(100+n*10+i),"version_no":i+1,"storage_path":f"zz/{n}/{i}.jpg","file_name":f"zz{n}.jpg","mime_type":"image/jpeg","size_bytes":10,"note":"","uploaded_at":a} for i,a in enumerate(at)]}
PHOTOS=[PH(1,"ZZ Photo early","2026-12-01T10:00:00Z"),PH(2,"ZZ Photo late","2026-12-03T09:00:00Z"),PH(3,"ZZ Photo replaced","2026-12-01T16:00:00Z","2026-12-20T09:00:00Z")]
SESSION={"tenant_memberships","tenants","tenant_modules","modules","user_preferences","platform_admins"}
PEOPLE=[{"id":E1,"full_name":"ZZ Alex Owner","job_title":"ZZ Director","email":None,"active":True,"user_id":U(91),"version":1},{"id":E2,"full_name":"ZZ Bea Manager","job_title":"ZZ Planner","email":None,"active":True,"user_id":U(92),"version":1},
        {"id":E3,"full_name":"ZZ Cy Nologin","job_title":"ZZ Planner","email":None,"active":True,"user_id":None,"version":1},{"id":E4,"full_name":"ZZ Dee Inactive","job_title":"ZZ Planner","email":None,"active":False,"user_id":U(94),"version":1}]
CLIENTS=[{"id":C1,"name":"ZZ Harbour Homes","contact_name":"","contact_email":None,"active":True,"version":1},{"id":C2,"name":"ZZ Quay Estates","contact_name":"","contact_email":None,"active":True,"version":1}]
PROJ=lambda i,ref,name,c,st,pm:{"id":i,"reference":ref,"name":name,"client_id":c,"project_manager_id":pm,"status":st,"start_date":"2026-01-05","planned_finish_date":"2027-01-29","scope":"","version":1,"number_id":None,"sector_code":None,"service_code":None}
PROJECTS=[PROJ(P1,"ERC-26-9001-RES-TND","ZZ Quayside planning",C1,"active",E2),PROJ(P2,"ZZ-LEGACY-7","ZZ Old mill programme",C2,"archived",None)]
OPP=lambda i,title,stage,c,**k:{"id":i,"client_id":c,"contact_id":None,"owner_employee_id":E1,"title":title,"scope":"","stage":stage,"submission_deadline":None,"decision_date":None,"delivery_start":None,"delivery_end":None,"fee":None,"estimated_hours":None,"win_probability":None,"next_action":"","next_action_date":None,"close_reason":"","closed_on":None,"project_id":None,"final_fee":None,"final_budget_hours":None,"version":1,"created_at":"2026-11-01T09:00:00+00:00","reference":None,**k}
OPPS=[OPP(O1,"ZZ Quayside enquiry","won",C1,project_id=P1,reference="ERC-26-9001-RES-TND",closed_on="2026-01-02"),
      OPP(O2,"ZZ Dock road tender","pricing",C2,next_action="ZZ Call the client",next_action_date="2026-01-06"),
      OPP(O3,"ZZ Canal wharf bid","lost",C1,close_reason="ZZ Price",closed_on="2026-03-03")]
async def handle(route):
    r=route.request; u=r.url
    if "/_serverFn/" in u: STOPPED.append(u[-40:]); return await route.abort()
    if "/auth/v1/" in u: return await strict.auth_reply(route)
    if urlparse(u).hostname in ("localhost","127.0.0.1"): return await route.continue_()
    if "supabase.co" not in u and not urlparse(u).hostname.endswith(".lovable.cloud"): STOPPED.append(urlparse(u).hostname); return await route.abort()
    m=r.method; pu=urlparse(u); tail=pu.path.split("/v1/")[-1]; q=parse_qs(pu.query); name=tail.replace("rpc/","")
    js=lambda body,status=200: route.fulfill(status=status, content_type="application/json", body=json.dumps(body), headers={"content-range":"0-0/*"})
    one="vnd.pgrst.object" in (r.headers.get("accept") or "")
    if "/storage/" in u: return await js([])
    if m in("GET","HEAD"):
        S.calls.append(tail)
        if tail=="tenant_memberships" and S.role and "commercial_access" in u and "role" in u and "email" not in u: return await js({"id":str(uuid.UUID(int=400)),"role":S.role,"status":"active","commercial_access":S.commercial})
        if tail in SESSION:
            # The signed-in person's business, role and module switches are made up too (Photos on for this check).
            v=SES.session(tail,u,one)
            if v is None or (one and v==[]): return await js({"code":"PGRST116","details":"The result contains 0 rows","hint":None,"message":"no rows"},406) if one else await js([])
            return await js(v)
        if tail=="project_key_dates":
            if "project_id" in q: return await js([{"id":U(51),"label":"ZZ Baseline issue","due_on":"2026-01-20","achieved_on":None,"version":1}] if P1 in q["project_id"][0] else [])
            return await js([{"id":U(51),"project_id":P1,"label":"ZZ Baseline issue","due_on":"2026-01-20"}])
        if tail=="project_numbering_settings": return await js({"reserved_through":559,"next_number":9002,"confirmed_at":"2026-12-01T09:00:00Z","version":2} if S.role is None else None)
        if tail=="project_modules": return await js(S.pmods)
        if tail=="project_files": return await js(PHOTOS if "photos" in u else [])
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
        if name in("is_platform_admin","claim_platform_admin"): return await js(False)
        if name=="workflow_guidance_current": return await js(strict.GUIDANCE)
        if name=="commission_state":
            b=r.post_data_json or {}; director=S.role is None
            if not director and not b.get("_project"): return await js({"code":"P0001","message":"NOT_AUTHORISED: enquiries are for Owner/Admins"},400)
            return await js(strict.state("appointment" if b.get("_opportunity") else "delivery",id=None,opportunity_id=b.get("_opportunity") if director else None,project_id=b.get("_project"),pipeline=director,director=director,can_act=S.role!="employee"))
        if name=="my_project_client_names": return await js([{"project_id":P1,"client_name":"ZZ Harbour Homes"},{"project_id":P2,"client_name":"ZZ Quay Estates"}])
        if name=="approval_summary": return await js({"approver":S.role!="employee","admin":S.role is None,"time_on":True,"timesheets":0,"leave":0})
        if name in("training_matrix",): return await js({"scope":"all" if S.role is None else "none","people":[],"records":[]})
        if name=="employee_onboarding": return await js({"role":"admin" if S.role is None else "none","plans":[],"mine":None})
        if name=="receive_enquiry":
            S.enquiries.append(r.post_data_json); return await js({"id":O2,"reference":"ERC-26-9002-RES-TND"})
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
            # 1. Director: six areas, Projects highlighted, one register with no competing tab strip; other tools behind More
            await page.goto(f"{B}/t/{T}/projects"); await expect(page.get_by_role("heading",name="Project Register",level=1)).to_be_visible(timeout=60000)
            nav=await menu(); await expect(nav.get_by_role("link")).to_have_text(["Home","Opportunities","Projects","Resources","Plan","Finance","People","Library","My Space"])
            await expect(nav.get_by_role("link",name="Projects",exact=True)).to_have_attribute("aria-current","page"); await close()
            await expect(tabs).to_have_count(0); main_=page.get_by_role("main")
            await expect(main_.get_by_role("button",name="New Projects")).to_have_count(1); await expect(main_.get_by_role("button",name="New Project",exact=True)).to_have_count(0)
            await main_.get_by_role("button",name="More project tools").click()
            await expect(page.get_by_role("menuitem")).to_have_text(["Pipeline Totals And Follow-ups","Clients","Client Onboarding","Approval & Signing","Workload Forecast","Commission Benchmark","New Project Without An Enquiry","Project Numbering"])
            await page.keyboard.press("Escape"); await expect(page.get_by_role("menu")).to_have_count(0)
            passed("director sees six areas, one register with no tab strip, one New enquiry button and the other tools behind More")
            # 2. One row per record with reference, project, client, stage, next action, lead and work type
            await expect(rows).to_have_count(4)
            linked=rows.filter(has_text="ZZ Quayside planning"); await expect(linked).to_contain_text("ERC-26-9001-RES-TND"); await expect(linked).to_contain_text("ZZ Harbour Homes"); await expect(linked).to_contain_text("ZZ Bea Manager")
            await expect(linked).to_contain_text("ZZ Baseline issue"); await expect(linked).to_contain_text("Overdue: 20/01/2026"); await expect(linked).to_contain_text("TND · Tender Planning"); await expect(linked).to_contain_text("RES · Residential"); await expect(linked).not_to_contain_text("Delivery under way")
            await expect(rows.filter(has_text="ZZ Quayside enquiry")).to_have_count(0)
            await expect(linked.get_by_role("link",name="ZZ Quayside planning",exact=True)).to_have_attribute("href",re.compile(f"/projects/{P1}$"))
            await expect(linked.get_by_role("link",name="Open the enquiry behind ZZ Quayside planning")).to_have_attribute("href",re.compile(f"/opportunities/{O1}$"))
            open_=rows.filter(has_text="ZZ Dock road tender"); await expect(open_).to_contain_text("Pricing"); await expect(open_).to_contain_text("ZZ Call the client"); await expect(open_).to_contain_text("Overdue: 06/01/2026"); await expect(open_).to_contain_text("ZZ Alex Owner"); await expect(open_).to_contain_text("No official reference")
            lost=rows.filter(has_text="ZZ Canal wharf bid"); await expect(lost).to_contain_text("Lost"); await expect(lost).to_contain_text("Closed: ZZ Price")
            legacy=rows.filter(has_text="ZZ Old mill programme"); await expect(legacy).to_contain_text("Archived"); await expect(legacy).to_contain_text("ZZ-LEGACY-7"); await expect(legacy).to_contain_text("Not on the numbering standard"); await expect(legacy).to_contain_text("Archived: no further action")
            passed("a won enquiry and its project are one row; open, lost and legacy archived records show reference, client, stage, next action, lead and work type")
            # 3. Win rate and filters: real counts only, in the address
            rate=page.get_by_role("status",name="Win rate"); await expect(rate).to_have_text("Win rate 50% · 1 won, 1 lost")
            await page.get_by_label("Search the register").fill("zz price"); await expect(rows).to_have_count(1); await expect(page).to_have_url(re.compile("q=zz"))
            await page.get_by_role("button",name="Clear Filters").click(); await expect(rows).to_have_count(4)
            await page.get_by_role("combobox",name="Stage",exact=True).click(); await page.get_by_role("option",name="Enquiry: Pricing").click(); await expect(rows).to_have_count(1); await expect(rows).to_contain_text("ZZ Dock road tender"); await expect(page).to_have_url(re.compile("show=e(%3A|:)pricing"))
            await expect(rate).to_have_text("Win rate: no won or lost enquiries in this view")
            await page.goto(f"{B}/t/{T}/projects?show=closed&client={C2}"); await expect(rows).to_have_count(1,timeout=40000); await expect(rows).to_contain_text("ZZ Old mill programme")
            await page.goto(f"{B}/t/{T}/projects?client={C1}"); await expect(rows).to_have_count(2,timeout=40000); await expect(rate).to_have_text("Win rate 50% · 1 won, 1 lost in this view")
            await page.goto(f"{B}/t/{T}/projects?lead={E2}"); await expect(rows).to_have_count(1,timeout=40000); await expect(rows).to_contain_text("ZZ Quayside planning"); await expect(rate).to_have_text("Win rate 100% · 1 won, 0 lost in this view")
            await page.goto(f"{B}/t/{T}/projects?service=TND&sector=RES"); await expect(rows).to_have_count(1,timeout=40000); await expect(rows).to_contain_text("ZZ Quayside planning")
            await page.goto(f"{B}/t/{T}/projects"); await expect(rows).to_have_count(4,timeout=40000)
            await expect(main_.get_by_text("3 records have no official reference.")).to_be_visible(); await main_.get_by_role("button",name="Show Them").click(); await expect(rows).to_have_count(3); await expect(page).to_have_url(re.compile("ref=missing")); await expect(rows.filter(has_text="ZZ Quayside planning")).to_have_count(0)
            passed("the win rate counts won and lost enquiries in view only; search, exact stage, client, lead, sector, work type and missing-reference filters work from the address")
            # 4. New enquiry is the one primary action and reserves the official reference when it is logged
            await page.goto(f"{B}/t/{T}/projects"); await expect(rows).to_have_count(4,timeout=40000)
            await main_.get_by_role("button",name="New Projects").click(); dlg=page.get_by_role("dialog"); await expect(dlg.get_by_role("heading",name="New Enquiry")).to_be_visible(timeout=40000); await expect(page).not_to_have_url(re.compile("act=new"))
            await expect(dlg.get_by_role("group",name="Official Reference")).to_be_visible(timeout=40000)
            await dlg.get_by_label("Title",exact=True).fill("ZZ Mill lane enquiry"); await dlg.get_by_label("Client",exact=True).select_option(C1)
            await dlg.get_by_role("button",name="Log Enquiry").click(); await expect(dlg.get_by_text("Choose a sector.")).to_be_visible(); assert S.enquiries==[], S.enquiries
            await dlg.get_by_label("Sector",exact=True).select_option("RES"); await dlg.get_by_label("Service",exact=True).select_option("TND")
            await expect(dlg.get_by_text(re.compile(r"Reference preview: \S+-9002-RES-TND"))).to_be_visible()
            await dlg.get_by_role("button",name="Log Enquiry").click(); await expect(page.get_by_role("dialog")).to_have_count(0,timeout=40000)
            assert len(S.enquiries)==1 and S.enquiries[0]["_sector"]=="RES" and S.enquiries[0]["_service"]=="TND" and S.enquiries[0]["_tenant"]==T and S.enquiries[0]["_data"]["title"]=="ZZ Mill lane enquiry" and "reference" not in S.enquiries[0]["_data"], S.enquiries
            await expect(tabs).to_have_count(0); await expect(page.get_by_role("link",name="Back to Project Register")).to_be_visible()
            passed("New enquiry asks for sector and service and logs the enquiry with its reference in one checked step; the number is never typed or guessed in the browser")
            # 5. A register row opens the enquiry's own page and workflow; back returns to the same filtered register
            await page.goto(f"{B}/t/{T}/projects?show=enquiry"); await expect(rows).to_have_count(1,timeout=40000)
            await open_.get_by_role("link",name="ZZ Dock road tender",exact=True).click(); await expect(page).to_have_url(re.compile(f"/opportunities/{O2}\\?from=show"),timeout=40000)
            await expect(page.get_by_role("heading",name="ZZ Dock road tender",level=1)).to_be_visible(timeout=40000); wf=page.get_by_role("region",name="Workflow")
            for n in ["Assign Reference","Change Stage Or Record Outcome","Confirm Appointment"]: await expect(wf.get_by_role("button",name=n)).to_be_visible()
            await expect(wf.get_by_role("link",name="Open Proposal")).to_have_attribute("href",re.compile(f"/opportunities/{O2}/proposal\\?from=show")); await expect(wf.get_by_role("link",name="Client Onboarding For This Enquiry",exact=True)).to_be_visible()
            await expect(page.get_by_role("list",name="Opportunities")).to_have_count(0); await expect(page.get_by_role("dialog")).to_have_count(0)
            await wf.get_by_role("button",name="Confirm Appointment").click(); await expect(page.get_by_role("dialog").get_by_role("heading",name="Confirm Appointment")).to_be_visible(); await page.keyboard.press("Escape"); await expect(page.get_by_role("dialog")).to_have_count(0)
            await page.get_by_role("link",name="Back to Project Register").click(); await expect(page).to_have_url(re.compile("show=enquiry"),timeout=40000); await expect(rows).to_have_count(1)
            await page.goto(f"{B}/t/{T}/opportunities/{O1}"); await expect(page.get_by_role("heading",name="ERC-26-9001-RES-TND · ZZ Quayside enquiry",level=1)).to_be_visible(timeout=40000)
            await expect(page.get_by_role("region",name="Workflow").get_by_role("link",name="Open Project")).to_have_attribute("href",re.compile(f"/projects/{P1}$"))
            passed("an enquiry opens on its own page with working next actions and no second list; back keeps the register's filters; a won enquiry links to its project")
            # 5b. Project page: a small header, and each section is its own full-width page in the address
            await page.goto(f"{B}/t/{T}/projects/{P1}"); await expect(page.get_by_role("heading",name="ERC-26-9001-RES-TND · ZZ Quayside planning",level=1)).to_be_visible(timeout=60000)
            sec=page.get_by_role("navigation",name="ERC-26-9001-RES-TND"); ess=page.get_by_role("region",name="Project essentials"); await expect(ess).to_contain_text("ZZ Baseline issue",timeout=40000); await expect(ess).to_contain_text("Overdue: 20/01/2026")
            await expect(page.get_by_role("link",name="Back to Project Register")).to_be_visible(); await expect(sec.get_by_role("button",name="Dashboard")).to_have_attribute("aria-current","page")
            for gone in ["Project overview","Fees, budget and financials","Detailed analytics"]: await expect(page.get_by_role("region",name=gone)).to_have_count(0)
            await expect(main_.get_by_text("Change status:")).to_have_count(0); await expect(main_.get_by_text("ZZ Photo")).to_have_count(0)
            await main_.get_by_role("button",name="Show Detailed Analytics").click(); await expect(page).to_have_url(re.compile("more=true")); await expect(page.get_by_role("region",name="Detailed analytics")).to_be_visible(); await expect(main_.get_by_text("ZZ Photo")).to_have_count(0)
            await sec.get_by_role("button",name="Project Team").click(); await expect(page).to_have_url(re.compile(r"\?tab=team$")); await expect(main_.get_by_role("heading",name=re.compile("^Project Team"),level=2)).to_be_visible(timeout=40000)
            await expect(ess).to_have_count(0); await expect(main_.get_by_text("Being booked on the project in the planner does not give access.")).to_be_visible(timeout=40000); assert await page.evaluate("window.scrollY")==0
            await page.reload(); await expect(main_.get_by_role("heading",name=re.compile("^Project Team"),level=2)).to_be_visible(timeout=60000); await expect(sec.get_by_role("button",name="Project Team")).to_have_attribute("aria-current","page"); await expect(ess).to_have_count(0)
            await sec.get_by_role("button",name="Appointments").click(); await expect(page).to_have_url(re.compile(r"\?tab=appointments$")); await expect(page.get_by_role("region",name="Appointments")).to_be_visible(timeout=40000)
            await expect(main_.get_by_text("Being booked on the project in the planner does not give access.")).to_have_count(0)
            await sec.get_by_role("button",name="Photos").click(); await expect(page).to_have_url(re.compile(r"\?tab=photos$")); days=main_.get_by_role("heading",level=3)
            await expect(days).to_have_text(["03/12/2026","01/12/2026"],timeout=40000); await expect(page.get_by_role("region",name="Photos added 01/12/2026").get_by_role("listitem")).to_have_text([re.compile("ZZ Photo replaced"),re.compile("ZZ Photo early")])
            await main_.get_by_role("button",name=re.compile("^Newest First")).click(); await expect(days).to_have_text(["01/12/2026","03/12/2026"]); await expect(page.get_by_role("region",name="Photos added 01/12/2026").get_by_role("listitem")).to_have_text([re.compile("ZZ Photo early"),re.compile("ZZ Photo replaced")])
            await expect(page.get_by_role("region",name="Appointments")).to_have_count(0)
            await page.go_back(); await expect(page.get_by_role("region",name="Appointments")).to_be_visible(timeout=40000); await page.go_back(); await expect(main_.get_by_role("heading",name=re.compile("^Project Team"),level=2)).to_be_visible(timeout=40000)
            await sec.get_by_role("button",name="Details").click(); await expect(page.get_by_role("region",name="Project overview")).to_be_visible(timeout=40000); await expect(main_.get_by_text("Change status:")).to_be_visible()
            await expect(page.get_by_role("region",name="Project overview").get_by_role("link",name="Open the enquiry this project came from")).to_have_attribute("href",re.compile(f"/opportunities/{O1}$"))
            await sec.get_by_role("button",name="Financials").click(); await expect(page.get_by_role("region",name="Fees, budget and financials")).to_be_visible(timeout=40000); await expect(page.get_by_role("region",name="Project overview")).to_have_count(0)
            passed("the project page keeps a small header and section tabs; Team, Appointments, Photos, Details and Financials each open alone, at the top, and survive refresh and back; photos sit only under Photos in date order and reverse")
            # PWR07. Switched-off sections are hidden even for an Owner/Admin; a direct old link explains the restriction.
            S.pmods=[]
            await page.goto(f"{B}/t/{T}/projects/{P1}?tab=photos"); await expect(main_.get_by_role("region",name="Section not available",exact=True)).to_be_visible()
            await expect(sec.get_by_role("button",name="Photos",exact=True)).to_have_count(0); await expect(ess).to_have_count(0)
            passed("a switched-off section is hidden for an Owner/Admin too, with a clear direct-link restriction")
            # 6. Bell and account menu replace the old menu entries
            await page.get_by_role("button",name=re.compile("^Action Centre")).filter(visible=True).click(); await expect(page.get_by_role("region",name="Action Centre",exact=True).get_by_role("link",name=re.compile("^Open (All )?Notifications"))).to_have_attribute("href",re.compile("/approvals$")); await page.keyboard.press("Escape")
            nav=await menu(); await expect(nav.get_by_role("link",name=re.compile("Approvals|Notifications|Settings|Exports|Clients|Timesheets"))).to_have_count(0)
            await page.get_by_role("button",name=re.compile("^Account menu")).filter(visible=True).click(); await page.get_by_role("menuitem",name="Settings").click()
            await expect(page.get_by_role("navigation",name="Settings tabs").get_by_role("link",name="All Settings")).to_have_attribute("aria-current","page",timeout=40000)
            passed("notifications sit behind the bell and Settings in the account menu, with its own tabs")
            # 7. Other areas: Resources, People and Business group their pages; My Space clusters its sections
            await page.goto(f"{B}/t/{T}/team"); rt=page.get_by_role("navigation",name="Resources tabs"); await expect(rt.get_by_role("link",name="Team Workload")).to_have_attribute("aria-current","page",timeout=40000); await expect(rt.get_by_role("link",name="Planner")).to_be_visible()
            await page.goto(f"{B}/t/{T}/people"); pt=page.get_by_role("navigation",name="People tabs"); await expect(pt.get_by_role("link",name="Directory")).to_have_attribute("aria-current","page",timeout=40000)
            for n in ["Leave & Absence","Training","Onboarding","Performance","Documents"]: await expect(pt.get_by_role("link",name=n,exact=True)).to_be_visible(timeout=40000)
            await page.get_by_label("Search people").fill("bea"); await expect(page.get_by_role("main").get_by_role("link",name="ZZ Bea Manager")).to_be_visible(); await expect(page.get_by_role("main").get_by_role("link",name="ZZ Alex Owner")).to_have_count(0)
            await page.goto(f"{B}/t/{T}/exports"); bt=page.get_by_role("navigation",name="Business tabs"); await expect(bt.get_by_role("link",name="Exports")).to_have_attribute("aria-current","page",timeout=40000); await expect(bt.get_by_role("link")).to_have_text(["Overview","Finance","Exports"])
            await page.goto(f"{B}/t/{T}/people/me?section=leave"); sp=page.get_by_role("navigation",name="My Space"); await expect(sp.get_by_role("button",name="Leave",exact=True)).to_have_attribute("aria-current","page",timeout=40000)
            for n in ["Day To Day","Development","Records"]: await expect(sp.get_by_text(n,exact=True)).to_be_visible()
            await sp.get_by_role("button",name="My Diary").click(); await expect(page).to_have_url(re.compile("section=diary")); await expect(sp.get_by_role("button",name="My Diary")).to_have_attribute("aria-current","page")
            nav=await menu(); await expect(nav.get_by_role("link",name="My Space")).to_have_attribute("aria-current","page"); await close()
            passed("Resources, People and Business hold their pages as tabs; the directory searches; My Space clusters its sections")
            # 8. Owner/Admin decides the project team: only active people with a login are offered; access is given and taken away
            await page.goto(f"{B}/t/{T}/projects/{P1}"); await sec.get_by_role("button",name="Project Team").click(timeout=60000)
            await expect(main_.get_by_text("No one has been given access yet. Only Owner/Admins can see this project.")).to_be_visible(timeout=40000)
            await expect(main_.get_by_text("Being booked on the project in the planner does not give access.")).to_be_visible()
            await main_.get_by_role("combobox",name="Person to add").click()
            await expect(page.get_by_role("option")).to_have_text(["ZZ Alex Owner","ZZ Bea Manager"]); await page.get_by_role("option",name="ZZ Bea Manager").click()
            await main_.get_by_role("button",name="Give Access").click(); await expect(main_.get_by_role("listitem").filter(has_text="ZZ Bea Manager")).to_be_visible(timeout=40000)
            assert S.team_calls==[("add",{"tenant_id":T,"project_id":P1,"employee_id":E2,"project_role":"member"})], S.team_calls
            page.once("dialog", lambda d: asyncio.ensure_future(d.accept())); await main_.get_by_role("button",name="Remove").click()
            await expect(main_.get_by_text("No one has been given access yet.")).to_be_visible(timeout=40000); assert S.team_calls[-1][0]=="remove" and len(S.team_calls)==2, S.team_calls
            passed("an Owner/Admin gives and removes project access on the Project team tab; people without a login or inactive are not offered")
            # 9. Manager, even with commercial access: assigned projects only, no pipeline, cannot create projects or change a team
            S.role="resource_manager"; S.commercial=True; S.calls.clear(); S.team.append({"id":U(70),"employee_id":E2,"project_role":"member","version":1,"employees":{"full_name":"ZZ Bea Manager","job_title":"ZZ Planner"}})
            await page.goto(f"{B}/t/{T}/projects"); await expect(page.get_by_role("heading",name="My Projects",level=1)).to_be_visible(timeout=60000); await expect(rows).to_have_count(1)
            await expect(tabs).to_have_count(0); await main_.get_by_role("button",name="More project tools").click(); await expect(page.get_by_role("menuitem")).to_have_text(["Clients"]); await page.keyboard.press("Escape"); await expect(page.get_by_role("menu")).to_have_count(0)
            await expect(page.get_by_role("status",name="Win rate")).to_have_count(0); await expect(page.get_by_role("button",name="New Projects")).to_have_count(0); await expect(page.get_by_role("button",name="New Project",exact=True)).to_have_count(0)
            await expect(rows.filter(has_text="From enquiry")).to_have_count(0); assert "opportunities" not in S.calls, S.calls
            nav=await menu(); await expect(nav.get_by_role("link")).to_have_text(["Home","My Projects","Resources","Plan","Business","People","Library","My Space"]); await close()
            await page.goto(f"{B}/t/{T}/opportunities"); await expect(page.get_by_role("main").get_by_text("The Pipeline Is For Owner/Admins")).to_be_visible(timeout=40000); assert "opportunities" not in S.calls, S.calls
            await page.goto(f"{B}/t/{T}/opportunities/{O2}"); await expect(page.get_by_role("main").get_by_text("Enquiries Are For Owner/Admins")).to_be_visible(timeout=40000); assert "opportunities" not in S.calls and "receive_enquiry" not in S.calls, S.calls
            await page.goto(f"{B}/t/{T}/projects/{P1}"); await sec.get_by_role("button",name="Project Team").click(timeout=60000)
            await expect(main_.get_by_role("listitem").filter(has_text="ZZ Bea Manager")).to_be_visible(timeout=40000); await expect(main_.get_by_role("button",name="Give Access")).to_have_count(0); await expect(main_.get_by_role("button",name="Remove")).to_have_count(0)
            await page.goto(f"{B}/t/{T}/projects/{P2}"); await expect(page.get_by_role("heading",name="Project Not Found",level=1)).to_be_visible(timeout=40000)
            passed("a manager with commercial access sees only assigned projects, no pipeline, cannot create projects or change a team, and a direct link to another project shows nothing")
            # 10. Employee: own areas only, own projects, nothing about clients, people or the pipeline requested
            S.role="employee"; S.calls.clear()
            await page.goto(f"{B}/t/{T}/projects"); await expect(page.get_by_role("heading",name="My Projects",level=1)).to_be_visible(timeout=60000); await expect(rows).to_have_count(1)
            nav=await menu(); await expect(nav.get_by_role("link")).to_have_text(["Home","My Projects","My Work","Plan","Library","My Space"]); await close()
            await expect(tabs).to_have_count(0); await expect(page.get_by_role("button",name="New Projects")).to_have_count(0); await expect(page.get_by_role("button",name="New Project",exact=True)).to_have_count(0)
            assert "opportunities" not in S.calls and "clients" not in S.calls, S.calls
            # Photos is still off for this project: no tab for a team member, and a direct link says so instead of showing photos
            await page.goto(f"{B}/t/{T}/projects/{P1}?tab=photos"); await expect(page.get_by_role("region",name="Section not available")).to_be_visible(timeout=60000)
            await expect(sec.get_by_role("button",name="Photos")).to_have_count(0); await expect(main_.get_by_text("ZZ Photo")).to_have_count(0); await expect(sec.get_by_role("button",name="Financials")).to_have_count(0)
            await main_.get_by_role("button",name="Go To The Project Dashboard").click(); await expect(ess).to_be_visible(timeout=40000); await expect(page).not_to_have_url(re.compile("tab="))
            await page.goto(f"{B}/t/{T}/projects/{P1}?tab=financials"); await expect(page.get_by_role("region",name="Section not available")).to_be_visible(timeout=60000); await expect(page.get_by_role("region",name="Fees, budget and financials")).to_have_count(0)
            await page.goto(f"{B}/t/{T}/planner"); wt=page.get_by_role("navigation",name="Resources tabs"); await expect(page.get_by_role("main").get_by_role("heading",level=1).first).to_be_visible(timeout=40000); await expect(wt).to_have_count(0)
            passed("an employee sees Home, My Projects, My Work and My Space, and only their own projects")
            # 11. My Business loads at this width even when the cash reply carries no date
            S.role=None; S.commercial=False
            await page.goto(f"{B}/t/{T}/overview"); bt2=page.get_by_role("navigation",name="Business tabs"); await expect(bt2.get_by_role("link",name="Overview")).to_have_attribute("aria-current","page",timeout=60000)
            await expect(page.get_by_role("heading",name="This Business Didn't Load")).to_have_count(0); await expect(page.get_by_role("main").get_by_role("heading",level=1)).to_be_visible()
            passed("My Business opens with its tabs instead of failing")
            assert S.writes==[], S.writes; assert len(S.team_calls)==2, S.team_calls; assert len(S.enquiries)==1, S.enquiries; passed("only the two project team changes and the one new enquiry were made, and they stayed in this script")
        except Exception:
            print(await page.locator("body").aria_snapshot()); raise
        finally:
            await b.close()
    print(f"{ok} passed at {W}")
asyncio.run(main())
