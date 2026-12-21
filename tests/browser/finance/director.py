"""Director's business dashboard on My Business: page checks with made-up figures. Every finance, pipeline, capacity and approvals read is mocked,
every write is refused, nothing reaches the database. Run: python3 tests/browser/finance/director.py [width] (1280 by default, 390 for a phone)."""
import asyncio, sys, json, re, uuid
from datetime import datetime, timedelta, date
from zoneinfo import ZoneInfo
from urllib.parse import urlparse
from playwright.async_api import async_playwright, expect
from lovable_playwright_defaults import signed_in_context
W=int(sys.argv[1]) if len(sys.argv)>1 else 1280
T="9dc6a64c-5c2c-4b23-885c-a1fed0adc2a7"; B="http://localhost:8080"
PD=str(uuid.uuid4()); PF=str(uuid.uuid4()); PU=str(uuid.uuid4()); PB=str(uuid.uuid4()); C=str(uuid.uuid4())
TD=datetime.now(ZoneInfo("Europe/London")).date(); d=lambda n:(TD+timedelta(days=n)).isoformat(); uk=lambda n:(TD+timedelta(days=n)).strftime("%d/%m/%Y")
ok=0
def passed(m):
    global ok; ok+=1; print("PASS",m)
def proj(i,ref,name,**o):
    p={"project_id":i,"reference":ref,"name":name,"status":"active","client_id":C,"client_name":"ZZ Acme Developments",
     "fee":{"basis":"day","original_fee":6000,"original_hours":80,"agreed_fee":6000,"budget_hours":80,"unit_rate":600,"hours_per_day":8,"monthly_amount":None,"agreement_reference":"PO-1","approved":{"count":0,"fee":0,"hours":0},"pending":{"count":0,"fee":0,"hours":0,"unpriced":0}},
     "time":{"approved_hours":40,"chargeable_hours":40,"labour_cost":1200,"unrated_hours":0,"value_standard":3600,"unrated_chargeable_hours":0,"value_agreed":3000,"last_approved_date":d(-10)},
     "expenses":{"count":1,"cost":100,"vat_unknown":0,"recharge":120,"unpriced":0},"budget":{"basis":None,"current":None},"planned":{"hours":20,"cost":600,"unrated_hours":0,"blocked_hours":0,"blocked_cost":0},"estimate":None,
     "charges":{"milestone_reached":0,"milestone_total":0,"milestone_open":0,"retainer_ended":0,"retainer_total":0,"instalment_total":0,"instalment_count":0},
     "drafts":{"count":1,"time":500,"fees":0,"expenses":0,"vat":100,"vat_unstated":0},
     "issued":{"count":1,"gross":2544,"net_time":2000,"net_fees":0,"net_expenses":120,"mismatch":0,"vat_unstated":0,"received":1000,"outstanding":1544,"overdue":1544,"next_due":d(-10),"reversed_count":0,"reversed":0,"cancelled_count":0,"cancelled_gross":0}}
    for k,v in o.items(): p[k]={**p[k],**v} if isinstance(v,dict) and isinstance(p.get(k),dict) else v
    return p
NONE_ISSUED={"count":0,"gross":0,"net_time":0,"net_fees":0,"net_expenses":0,"received":0,"outstanding":0,"overdue":0,"next_due":None}
UNRATED=dict(fee={"basis":None,"original_fee":None,"original_hours":None,"agreed_fee":1000,"unit_rate":None,"hours_per_day":None,"agreement_reference":""},
  time={"labour_cost":None,"unrated_hours":6,"value_standard":None,"unrated_chargeable_hours":6,"value_agreed":None},issued=NONE_ISSUED,drafts={"count":0,"time":0,"vat":0},expenses={"count":0,"cost":0,"recharge":0})
def projects():
    if S.mode=="missing": return [proj(PU,"ZZ-26-0003","ZZ Unrated job",**UNRATED)]
    first=proj(PU,"ZZ-26-0003","ZZ Unrated job",**UNRATED) if S.mode=="full" else proj(PB,"ZZ-26-0004","ZZ Budget only job",fee={"basis":None,"original_fee":None,"original_hours":None,"agreed_fee":None,"budget_hours":None,"unit_rate":None,"hours_per_day":None,"agreement_reference":""},
      time={"approved_hours":0,"chargeable_hours":0,"labour_cost":0,"value_standard":0,"value_agreed":None,"last_approved_date":None},expenses={"count":0,"cost":0,"recharge":0},budget={"basis":"cost","current":5000},planned={"hours":0,"cost":0},issued=NONE_ISSUED,drafts={"count":0,"time":0,"vat":0})
    return [first,
      # day rate: earned 3000, net issued 2000 -> WIP 1000; 6 h of bookings on leave or closure days; one agreed charge for extra work that nothing counts as earned
      proj(PD,"ZZ-26-0001","ZZ Day rate job",planned={"blocked_hours":6,"blocked_cost":172.5},charges={"instalment_count":1,"instalment_total":500}),
      # fixed 10000 at 30% -> earned 3000, 4000 net issued -> overbilled 1000; 9500 still to spend -> final cost 10800 against 10120 income: loss 680
      proj(PF,"ZZ-26-0002","ZZ Fixed job",fee={"basis":"fixed","original_fee":8000,"agreed_fee":10000,"original_hours":100,"budget_hours":110,"unit_rate":None,"hours_per_day":None,"approved":{"count":1,"fee":2000,"hours":10},"pending":{"count":1,"fee":900,"hours":4,"unpriced":0}},
        time={"value_agreed":None},issued={**NONE_ISSUED,"count":1,"net_fees":4000,"gross":4800,"received":4800},drafts={"count":0,"time":0,"vat":0},
        estimate={"as_at":d(-1),"progress_percent":30,"cost_to_complete":9500,"note":"","recorded_at":"2026-12-19T10:00:00+00:00","revision":1})]
def cash():
    if S.mode=="missing": return {"today":d(0),"opening":None,"reserve":None,"reserve_version":None,"actual_in":[],"actual_out":[],"open_invoices":[],"xero":None,"planned_out":[]}
    inv=lambda n,num,due,gross,rec:{"id":str(uuid.UUID(int=n)),"invoice_number":num,"client_id":C,"client_name":"ZZ Acme Developments","issue_date":d(-30),"due_date":due,"gross_total":gross,"received":rec,"outstanding":gross-rec,"expected_date":None,"follow_up_note":"","last_received_on":None,"version":1}
    return {"today":d(0),"opening":{"balance_date":d(0),"amount":5000,"note":"","recorded_at":"2026-12-20T09:00:00+00:00"},"reserve":4000,"reserve_version":1,"actual_in":[],"actual_out":[],
      "open_invoices":[inv(1,"ZZ-INV-1",d(-10),2544,1000),inv(2,"ZZ-INV-2",d(7),1200,0)],"xero":None,"planned_out":[{"id":str(uuid.UUID(int=9)),"planned_date":d(9),"description":"ZZ Rent","amount":2500,"version":1}]}
def opp(n,title,**o):
    r={"id":str(uuid.UUID(int=100+n)),"client_id":C,"contact_id":None,"owner_employee_id":None,"title":title,"scope":"","stage":"pricing","submission_deadline":None,"decision_date":None,"delivery_start":d(30),"delivery_end":d(90),
       "fee":10000,"estimated_hours":100,"win_probability":50,"next_action":"","next_action_date":None,"close_reason":"","closed_on":None,"project_id":None,"final_fee":None,"final_budget_hours":None,"version":1,"created_at":"2026-12-01T10:00:00+00:00","reference":None}
    r.update(o); return r
OPPS=[opp(1,"ZZ Tender A",submission_deadline=d(5)),opp(2,"ZZ Tender B",fee=None,win_probability=25,estimated_hours=None,delivery_start=None,delivery_end=None,next_action="Chase the client",next_action_date=d(-2)),
      opp(3,"ZZ Won job",stage="won",project_id=PD,fee=99999,win_probability=100)]
def workload():
    months=[]; y,m=TD.year,TD.month
    for i in range(6):
        first=date(y,m,1); nxt=date(y+(m==12),m%12+1,1); known=S.mode!="missing"
        months.append({"month":first.strftime("%Y-%m"),"from":(TD if i==0 else first).isoformat(),"to":(nxt-timedelta(days=1)).isoformat(),"pattern_hours":600 if known else None,"closure_hours":0 if known else None,"leave_hours":0 if known else None,
          "capacity_hours":(100 if i==0 else 600) if known else None,"people_without_pattern":0 if known else None,"booked_hours":(120 if i==0 else 400) if known else None,"clash_hours":0 if known else None,"inactive_hours":0 if known else None})
        y,m=nxt.year,nxt.month
    return {"today":d(0),"to":months[-1]["to"],"planning_on":S.mode!="missing","timesheets_on":True,"people":2,"months":months,"secured":{"projects":0,"without_budget":0,"unallocated_hours":0,"list":[]}}
def util():
    known=S.mode!="missing"
    person=lambda n,planned,ch:{"employee_id":str(uuid.UUID(int=200+n)),"full_name":f"ZZ Person {n}","job_title":"","active":True,"unknown_days":0,"pattern_hours":160,"closure_hours":0,"leave_hours":0,"available":160,"available_elapsed":100,
      "planned":planned,"planned_blocked":0,"overload":0,"free":160-planned,"chargeable":ch if known else None,"non_chargeable":0 if known else None,"internal":0 if known else None,"submitted":0 if known else None,"unsubmitted":0 if known else None,
      "weeks_due":3 if known else None,"weeks_approved":3 if known else None,"weeks_submitted":0 if known else None,"weeks_missing":0 if known else None}
    return {"month_start":TD.replace(day=1).isoformat(),"month_end":d(0),"today":d(0),"elapsed_to":d(-1),"time_enabled":known,"planner_enabled":True,"people":[person(1,120,70),person(2,100,50)]}
class S: mode="full"; role=None; calls=[]; blocked=[]
FINANCE={"project_financials","cash_position","finance_utilisation","workload_forecast"}
async def handle(route):
    r=route.request; u=r.url
    if "supabase.co" not in u or "/auth/" in u: return await route.continue_()
    m=r.method; tail=urlparse(u).path.split("/v1/")[-1]; name=tail.replace("rpc/","")
    js=lambda body,status=200: route.fulfill(status=status, content_type="application/json", body=json.dumps(body))
    if m in("GET","HEAD"):
        if tail=="opportunities": return await js(OPPS)
        if tail=="project_key_dates": return await js([{"id":str(uuid.UUID(int=300)),"project_id":PD,"label":"ZZ Planning submission","due_on":d(3)},{"id":str(uuid.UUID(int=301)),"project_id":PF,"label":"ZZ Closed job date","due_on":d(-40)}])
        if tail=="projects" and "number_id" in u: return await js([{"id":i,"reference":ref,"name":nm,"client_id":C,"project_manager_id":None,"status":st,"start_date":d(-60),"planned_finish_date":d(200),"scope":"","version":1,"number_id":None,"sector_code":None,"service_code":None} for i,ref,nm,st in [(PD,"ZZ-26-0001","ZZ Day rate job","active"),(PF,"ZZ-26-0002","ZZ Fixed job","completed")]])
        if tail=="tenant_memberships" and S.role and "commercial_access" in u and "role" in u and "email" not in u: return await js({"id":str(uuid.UUID(int=400)),"role":S.role,"status":"active","commercial_access":True})
        return await route.continue_()
    if name in FINANCE or name in("approval_summary","expense_inbox"): S.calls.append(name)
    if name=="project_financials": return await js({"today":d(0),"time_enabled":True,"projects":projects(),"unlinked":{"count":1,"gross":1200,"outstanding":1200,"items":[]} if S.mode in("full","known") else {"count":0,"gross":0,"outstanding":0,"items":[]}})
    if name=="cash_position": return await js(cash())
    if name=="workload_forecast": return await js(workload())
    if name=="finance_utilisation": return await js(util())
    if name=="approval_summary": return await (js({"message":"ZZ mock failure"},500) if S.mode=="missing" else js({"approver":True,"admin":True,"time_on":True,"timesheets":3,"leave":1}))
    if name=="expense_inbox": return await js([{"id":str(uuid.UUID(int=500+i)),"version":1,"person":"ZZ Person","own":False,"expense_date":d(-3),"category":"travel","details":"ZZ","from_place":"","to_place":"","miles":None,"paid_by":"employee","cost_amount":20,"vat_amount":None,"reimburse_amount":20,"rechargeable":False,"recharge_amount":None,"receipt_path":None,"project":None} for i in range(2)])
    if m in("PATCH","DELETE","PUT") or (m=="POST" and (not tail.startswith("rpc/") or re.match(r"(set|record|create|confirm|generate|issue|cancel|save|reverse|update|delete|remove|add|move|decide)_",name))): S.blocked.append((m,tail)); return await route.abort()
    return await route.continue_()
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(headless=True); ctx=await signed_in_context(b, viewport={"width":W,"height":1800 if W>500 else 900}); page=await ctx.new_page()
        await page.route("**/*", handle)
        page.on("pageerror", lambda e: print("PAGEERROR", str(e)[:400])); page.on("console", lambda m: print("CONSOLE", m.text[:300]) if m.type=="error" and "404" not in m.text and "500" not in m.text else None)
        R=lambda n: page.get_by_role("region",name=n,exact=True)
        try:
            await page.goto(f"{B}/t/{T}/overview"); await expect(page.get_by_role("heading",name="Director overview")).to_be_visible(timeout=40000)
            top=page.get_by_role("region",name="Director overview"); await expect(top).to_contain_text(f"As at {uk(0)}, in pounds sterling"); await expect(top).to_contain_text("invoiced amounts are not income received")
            pr=R("Projects, WIP and margin"); await expect(pr).to_contain_text("£3,540.00 known for 2 of 3 projects; 1 unknown, not included",timeout=30000)
            # WIP 1000 (one unknown), overbilling 1000 apart, forecast over the two complete projects: 16240 income, 12700 cost, 3540 profit, 21.8%
            for x in ["£1,000.00 known for 2 of 3 projects; 1 unknown, not included","£6,000.00 known for 2 of 3 projects; 1 unknown, not included","Margin, complete projects only","21.8%","2 of 3 projects; total profit over total income","1 of 3","Excl. VAT"]: await expect(pr).to_contain_text(x)
            fig=lambda reg,lab: reg.locator("div").filter(has=page.get_by_text(lab,exact=True)).last
            for lab in ["Work in progress","Overbilling","Earned to date","Forecast profit"]: await expect(fig(pr,lab).locator("dd").first).to_have_text("Withheld")
            notes=pr.get_by_role("list",name="Projects, WIP and margin: missing or left out")
            for x in ["1 of 3 projects is left out of forecast profit and margin","6 h of planner bookings on 1 project fall on closure days or approved leave","£500.00 of agreed charges for approved extra work on 1 project is in no earned or WIP figure","1 invoice recorded by hand"]: await expect(notes).to_contain_text(x)
            passed("projects: WIP and overbilling apart, weighted margin 21.8% from totals over complete projects only, non-working-day bookings and uncounted extra work flagged")
            sec=R("Secured work and open opportunities")
            # secured: (6000-3000) + (10000-3000) = 10000 over 2 of 3 live projects; pending 900 not in it. Open pipeline: 10000 x 50% = 5000; the won 99999 job is not in it.
            for x in ["£10,000.00 known for 2 of 3 live projects; 1 unknown, not included","£16,000.00","£6,000.00 earned to date","£5,000.00","2 open, fee × win probability","If every one were won; not a forecast","The two are never added together","Pending requests, recharged expenses, VAT and open opportunities are left out","Won opportunities are counted once, as projects in secured work",
                      "1 live project has no earned value yet and is left out of secured work","1 open opportunity has no fee or no win probability and is left out of the weighted figure","1 open opportunity has no fee entered"]: await expect(sec).to_contain_text(x)
            for x in ["99,999","£900.00","£15,000.00","£21,000.00"]: await expect(sec).not_to_contain_text(x)
            passed("secured work £10,000 with its definition beside weighted opportunities £5,000: never added, won work counted once, missing fees named")
            iv=R("Invoices outstanding")
            for x in ["Gross, incl. VAT","£2,744.00","1 part paid","£1,544.00","1 invoice past the due date","£500.00","£5,800.00","Of £7,344.00 invoiced, incl. VAT","1 invoice recorded by hand has no draft behind it (£1,200.00 outstanding), so it belongs to no project"]: await expect(iv).to_contain_text(x)
            cf=R("Cash forecast")
            for x in [f"13 weeks, {uk(0)} to","£3,700.00","£300.00 below","Reserve £4,000.00","£5,000.00","1 overdue invoice (£1,544.00) has no new expected date and is left out of the forecast, not assumed collected"]: await expect(cf).to_contain_text(x)
            passed("invoices outstanding gross with overdue, and the lowest cash balance £3,700 shown £300 below the reserve with the overdue invoice left out")
            ut=R("Utilisation and forward capacity")
            for x in ["60%","120 h approved of 200 h available to yesterday","68.8%","220 h of 320 h available","980 h","2,120 h booked of 3,100 h","930 h","50 h weighted opportunity hours","Hours."]: await expect(ut).to_contain_text(x)
            ap=R("Approvals waiting"); 
            for lab,val in [("Timesheets","3"),("Leave requests","1"),("Expenses","2"),("Additional scope requests","1")]: await expect(ap.locator("div").filter(has=page.get_by_text(lab,exact=True)).last).to_contain_text(val)
            dl=R("Upcoming deadlines").get_by_role("list",name="Deadlines").get_by_role("listitem")
            await expect(dl).to_have_count(4); await expect(dl.nth(0)).to_contain_text(uk(-2)); await expect(dl.nth(0)).to_contain_text("Opportunity action · overdue"); await expect(dl.nth(0)).to_contain_text("ZZ Tender B"); await expect(dl.nth(0)).to_contain_text("Chase the client")
            await expect(dl.nth(1)).to_contain_text("ZZ-26-0001 ZZ Day rate job: ZZ Planning submission"); await expect(R("Upcoming deadlines")).not_to_contain_text("ZZ Closed job date"); await expect(dl.nth(2)).to_contain_text("Tender deadline"); await expect(dl.nth(2)).to_contain_text(uk(5)); await expect(dl.nth(3)).to_contain_text("ZZ-INV-2"); await expect(dl.nth(3)).to_contain_text("£1,200.00 outstanding incl. VAT")
            await expect(R("Upcoming deadlines")).not_to_contain_text("ZZ-INV-1"); await expect(R("Upcoming deadlines")).not_to_contain_text("ZZ Won job")
            passed("utilisation 60% chargeable, 980 h capacity ahead and 930 h after weighted opportunities; approvals counted; deadlines in date order with the missed one first")
            at=R("Needs attention")
            for x in ["1 project is at risk on cost, hours or forecast profit","£1,000.00 or more has been invoiced ahead of what is earned","£1,544.00 incl. VAT is overdue on 1 invoice","falls £300.00 below the reserve","More hours are booked than there is capacity in","6 h of planner bookings on 1 project fall on closure days or approved leave","£500.00 of agreed charges for approved extra work is in no earned or WIP figure","1 deadline has passed without being closed"]: await expect(at).to_contain_text(x)
            rk=R("Projects ranked by risk").get_by_role("listitem")
            await expect(rk).to_have_count(3); await expect(rk.nth(0)).to_contain_text("ZZ-26-0002 ZZ Fixed job"); await expect(rk.nth(0)).to_contain_text("At risk"); await expect(rk.nth(0)).to_contain_text("Forecast loss of £680.00"); await expect(rk.nth(0)).to_contain_text("£1,000.00 overbilled"); await expect(rk.nth(0)).to_contain_text("£7,000.00")
            await expect(rk.nth(1)).to_contain_text("ZZ-26-0001 ZZ Day rate job"); await expect(rk.nth(1)).to_contain_text("Watch"); await expect(rk.nth(1)).to_contain_text("69%"); await expect(rk.nth(1)).to_contain_text("£1,544.00 overdue, incl. VAT")
            await expect(rk.nth(2)).to_contain_text("ZZ-26-0003 ZZ Unrated job"); await expect(rk.nth(2)).to_contain_text("Incomplete"); await expect(rk.nth(2)).to_contain_text("Withheld")
            passed("needs attention lists each problem with its link; projects ranked: forecast loss first, then watch, then incomplete with figures withheld")
            body=(await page.locator("main").inner_text()).lower()
            for wd in ["turnover","revenue"]: assert wd not in body.replace("not invoices, revenue","").replace("invoices, revenue or cash",""), wd
            hrefs={"Cash flow":("Needs attention","view=cash"),"Pipeline":("Secured work and open opportunities","/opportunities"),"Utilisation":("Utilisation and forward capacity","view=utilisation"),"Workload forecast":("Utilisation and forward capacity","/opportunities/forecast"),
                   "Forecast and hiring scenario":("Utilisation and forward capacity","view=forecast"),"Approvals":("Approvals waiting","/approvals"),"Project financials and WIP":("Projects, WIP and margin","view=dashboard"),"Planner":("Needs attention","/planner")}
            for nm,(reg,frag) in hrefs.items():
                h=await R(reg).get_by_role("link",name=nm,exact=True).first.get_attribute("href"); assert h and frag in h and f"/t/{T}/" in h, (nm,h)
            await cf.get_by_role("link",name="Cash flow and payments").click(); await expect(page).to_have_url(re.compile("view=cash")); await expect(page.get_by_role("heading",name="Cash flow and payments",level=1)).to_be_visible(timeout=30000)
            await page.goto(f"{B}/t/{T}/overview"); await R("Projects ranked by risk").get_by_role("link",name="Open financials for ZZ-26-0002 ZZ Fixed job").click(); await expect(page).to_have_url(re.compile("project="+PF)); await expect(page.get_by_role("region",name="Earned value and work in progress")).to_be_visible(timeout=30000)
            passed("never says turnover; drill-through links reach cash, pipeline, utilisation, workload forecast, hiring forecast, approvals and the project's WIP")
            # --- mixed missing data
            S.mode="missing"; await page.goto(f"{B}/t/{T}/overview"); await expect(R("Cash forecast")).to_contain_text("No opening balance entered",timeout=40000)
            for x in ["Withheld","No reserve set","No opening bank balance is entered, so the forecast balance and its lowest point are withheld","No cash reserve is set"]: await expect(R("Cash forecast")).to_contain_text(x)
            pr=R("Projects, WIP and margin"); await expect(pr).to_contain_text("Unknown for the one project"); await expect(pr).not_to_contain_text("£0.00")
            sec=R("Secured work and open opportunities"); await expect(sec).to_contain_text("Unknown for the one live project"); await expect(sec.locator("div").filter(has=page.get_by_text("Remaining secured work",exact=True)).last).to_contain_text("Withheld")
            ut=R("Utilisation and forward capacity"); await expect(ut).to_contain_text("Not available"); await expect(ut).to_contain_text("Timesheets is switched off, so chargeable utilisation is not available"); await expect(ut).not_to_contain_text("0%")
            await expect(R("Approvals waiting").get_by_role("alert")).to_contain_text("This didn't load, so no figure is shown",timeout=30000); await expect(R("Needs attention")).not_to_contain_text("at risk")
            passed("mixed missing data: no opening balance, no reserve, unknown rates, Timesheets off and a failed read are withheld or named, never shown as nought")
            # --- every project known: totals are shown, and a true nought stays £0.00; a budget-only project is listed with nothing invented
            S.mode="known"; await page.goto(f"{B}/t/{T}/overview"); pr=R("Projects, WIP and margin"); await expect(R("Projects ranked by risk")).to_contain_text("ZZ Budget only job",timeout=40000)
            await expect(fig(pr,"Work in progress").locator("dd").first).to_have_text("£1,000.00"); await expect(fig(pr,"Work in progress")).to_contain_text("Earned, not yet invoiced"); await expect(fig(pr,"Overbilling").locator("dd").first).to_have_text("£1,000.00"); await expect(fig(pr,"Earned to date").locator("dd").first).to_have_text("£6,000.00")
            await expect(fig(pr,"Forecast profit")).to_contain_text("£3,540.00 known for 2 of 3 projects"); await expect(fig(R("Secured work and open opportunities"),"Remaining secured work")).to_contain_text("£10,000.00 known for 2 of 3 live projects")
            bo=R("Projects ranked by risk").get_by_role("listitem").filter(has_text="ZZ Budget only job"); await expect(bo).to_contain_text("No fee set"); await expect(fig(bo,"WIP").locator("dd").first).to_have_text("£0.00"); await expect(fig(bo,"Forecast margin").locator("dd").first).to_have_text("Withheld"); await expect(bo).to_contain_text("£0.00")
            passed("all known: WIP and overbilling shown as totals; a budget-only project is listed with true £0.00 WIP and no invented fee or margin")
            # --- role restriction: a Resource Manager with commercial access keeps My Business but gets no director overview and no finance read
            S.mode="full"; S.role="resource_manager"; S.calls.clear(); await page.goto(f"{B}/t/{T}/overview"); await expect(page.get_by_role("heading",name="Business overview")).to_be_visible(timeout=40000)
            await expect(page.get_by_role("heading",name="Fees on active and on-hold projects")).to_be_visible(timeout=30000); await expect(page.get_by_role("heading",name="Director overview")).to_have_count(0); await expect(page.get_by_role("link",name="Finance",exact=True)).to_have_count(0)
            assert not (set(S.calls)&FINANCE), S.calls
            S.role="employee"; await page.goto(f"{B}/t/{T}/overview"); await expect(page.get_by_text("My Business isn't part of your role")).to_be_visible(timeout=40000); assert not (set(S.calls)&FINANCE), S.calls
            passed("role restriction: a Resource Manager with commercial access and an employee get no director overview and no finance figures are requested")
            assert not S.blocked, S.blocked; passed("no write reached the database")
        except Exception as e:
            print("FAIL", type(e).__name__, str(e)[:1500]); print((await page.locator("main").aria_snapshot())[:6000]); await b.close(); sys.exit(1)
        await b.close(); print(f"RESULT {ok} passed at {W}px")
asyncio.run(main())
