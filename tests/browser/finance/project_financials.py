"""Project financials, WIP and director overview: page checks with made-up figures. Reads of project_financials are mocked, the estimate save is mocked, nothing reaches the database."""
import asyncio, sys, json, re, uuid
from urllib.parse import urlparse
from playwright.async_api import async_playwright, expect
from lovable_playwright_defaults import signed_in_context
W=int(sys.argv[1]) if len(sys.argv)>1 else 1280
T="9dc6a64c-5c2c-4b23-885c-a1fed0adc2a7"; B="http://localhost:8080"
PD=str(uuid.uuid4()); PF=str(uuid.uuid4()); PU=str(uuid.uuid4()); C=str(uuid.uuid4())
ok=0
def passed(m):
    global ok; ok+=1; print("PASS",m)
def proj(i,ref,name,**o):
    p={"project_id":i,"reference":ref,"name":name,"status":"active","client_id":C,"client_name":"ZZ Acme Developments",
     "fee":{"basis":"day","original_fee":6000,"original_hours":80,"agreed_fee":6000,"budget_hours":80,"unit_rate":600,"hours_per_day":8,"monthly_amount":None,"agreement_reference":"PO-1","approved":{"count":0,"fee":0,"hours":0},"pending":{"count":0,"fee":0,"hours":0,"unpriced":0}},
     "time":{"approved_hours":40,"chargeable_hours":40,"labour_cost":1200,"unrated_hours":0,"value_standard":3600,"unrated_chargeable_hours":0,"value_agreed":3000,"last_approved_date":"2026-12-10"},
     "expenses":{"count":1,"cost":100,"vat_unknown":0,"recharge":120,"unpriced":0},"budget":{"basis":"cost","current":3000},"planned":{"hours":20,"cost":600,"unrated_hours":0},"estimate":None,
     "charges":{"milestone_reached":0,"milestone_total":0,"milestone_open":0,"retainer_ended":0,"retainer_total":0,"instalment_total":0,"instalment_count":0},
     "drafts":{"count":1,"time":500,"fees":0,"expenses":0,"vat":100,"vat_unstated":0},
     "issued":{"count":1,"gross":2544,"net_time":2000,"net_fees":0,"net_expenses":120,"mismatch":0,"vat_unstated":0,"received":1000,"outstanding":1544,"overdue":544,"next_due":"2026-12-01","reversed_count":1,"reversed":250,"cancelled_count":1,"cancelled_gross":900}}
    for k,v in o.items(): p[k]={**p[k],**v} if isinstance(v,dict) and isinstance(p.get(k),dict) else v
    return p
class S: estimates=[]; calls=[]; blocked=[]
def fixed():
    cur=S.estimates[0] if S.estimates else None
    return proj(PF,"ZZ-26-0002","ZZ Fixed job",fee={"basis":"fixed","original_fee":8000,"agreed_fee":10000,"original_hours":100,"budget_hours":110,"unit_rate":None,"hours_per_day":None,"approved":{"count":1,"fee":2000,"hours":10},"pending":{"count":1,"fee":900,"hours":12,"unpriced":0}},
      time={"value_agreed":None},issued={"net_time":0,"net_fees":4000,"net_expenses":0,"gross":4800,"received":4800,"outstanding":0,"overdue":0,"next_due":None,"reversed_count":0,"reversed":0,"cancelled_count":0,"cancelled_gross":0},
      drafts={"count":0,"time":0,"vat":0},budget={"basis":"revenue","current":None},estimate=cur)
def projects():
    return [proj(PD,"ZZ-26-0001","ZZ Day rate job"), fixed(),
      proj(PU,"ZZ-26-0003","ZZ Unrated job",fee={"basis":None,"original_fee":None,"original_hours":None,"agreed_fee":1000,"unit_rate":None,"hours_per_day":None,"agreement_reference":""},
        time={"labour_cost":None,"unrated_hours":6,"value_standard":None,"unrated_chargeable_hours":6,"value_agreed":None},issued={"count":0,"gross":0,"net_time":0,"net_expenses":0,"received":0,"outstanding":0,"overdue":0,"next_due":None,"reversed_count":0,"reversed":0,"cancelled_count":0,"cancelled_gross":0},drafts={"count":0,"time":0,"vat":0})]
UNLINKED={"count":1,"gross":1200,"outstanding":1200,"items":[{"id":str(uuid.uuid4()),"invoice_number":"ZZ-MAN-1","client_id":C,"client_name":"ZZ Acme Developments","issue_date":"2026-12-05","due_date":"2026-12-19","gross":1200,"outstanding":1200}]}
async def handle(route):
    r=route.request; u=r.url
    if "supabase.co" not in u or "/auth/" in u: return await route.continue_()
    m=r.method; tail=urlparse(u).path.split("/v1/")[-1]; name=tail.replace("rpc/","")
    js=lambda body,status=200: route.fulfill(status=status, content_type="application/json", body=json.dumps(body))
    if m in("GET","HEAD"): return await route.continue_()
    body=None
    try: body=r.post_data_json
    except Exception: pass
    if name=="project_financials":
        one=(body or {}).get("_project"); ps=[p for p in projects() if not one or p["project_id"]==one]
        if one==PF: ps[0]["estimate_history"]=S.estimates
        return await js({"today":"2026-12-20","time_enabled":True,"projects":ps,"unlinked":UNLINKED})
    if name=="set_project_estimate":
        S.calls.append(body); d=body["_data"]
        if not any(e["_rid"]==body["_request_id"] for e in S.estimates):
            S.estimates.insert(0,{"_rid":body["_request_id"],"revision":len(S.estimates)+1,"as_at":d["as_at"],"progress_percent":d["progress_percent"],"cost_to_complete":d["cost_to_complete"],"note":d["note"],"recorded_at":"2026-12-20T10:00:00+00:00"})
        return await js(str(uuid.uuid4()))
    if m in("PATCH","DELETE","PUT") or (m=="POST" and (not tail.startswith("rpc/") or re.match(r"(set|record|create|confirm|generate|issue|cancel|save|reverse|update|delete|remove|add|move)_",name))): S.blocked.append((m,tail)); return await route.abort()
    return await route.continue_()
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(headless=True); ctx=await signed_in_context(b, viewport={"width":W,"height":1800 if W>500 else 900}); page=await ctx.new_page()
        await page.route("**/*", handle)
        page.on("pageerror", lambda e: print("PAGEERROR", str(e)[:400])); page.on("console", lambda m: print("CONSOLE", m.text[:300]) if m.type=="error" and "404" not in m.text else None)
        try:
            # --- director overview
            await page.goto(f"{B}/t/{T}/finance?view=dashboard"); ov=page.get_by_role("region",name="Director overview"); await expect(ov).to_be_visible(timeout=30000)
            # day rate: earned 3000, WIP 1000; fixed with no progress and unrated: earned unknown. Forecast: day rate 6120 income / 1900 cost, fixed 10120 / 1900; unrated left out. 12440 / 16240 = 76.6%.
            for x in ["£3,000.00","2 unknown, not included","£1,000.00","£16,240.00 known for 2 of 3 projects; 1 unknown, not included","£3,800.00 known for 2 of 3","£12,440.00 known for 2 of 3","Margin, complete projects only","76.6%","2 of 3 projects; total profit over total income","£7,344.00","£5,800.00","£1,544.00","£544.00 overdue"]: await expect(ov).to_contain_text(x)
            wn=page.get_by_role("region",name="Incomplete information")
            for x in ["1 of 3 projects is left out of forecast profit and margin","Earned value and WIP are unknown for 2 projects","Cost so far is unknown for 1 project","1 invoice recorded by hand (£1,200.00 incl. VAT, £1,200.00 outstanding) has no draft behind it"]: await expect(wn).to_contain_text(x)
            passed("director overview: totals only from known figures, weighted margin 76.6% from totals, incomplete projects and the unlinked invoice called out")
            lst=page.get_by_role("region",name="Projects",exact=True); row=lst.get_by_role("listitem").filter(has_text="ZZ Unrated job"); await expect(row).to_contain_text("Withheld"); await expect(row).to_contain_text("No fee agreement recorded"); await expect(row).not_to_contain_text("£0.00 overdue")
            fx=lst.get_by_role("listitem").filter(has_text="ZZ Fixed job"); await expect(fx).to_contain_text("£10,000.00"); await expect(fx).to_contain_text("£900.00 pending"); await expect(fx).to_contain_text("Watch"); passed("project rows: missing rates show as withheld, never zero; pending requests beside the revised fee")
            # --- drill-down: day rate
            await lst.get_by_role("link",name="Open financials for ZZ-26-0001 ZZ Day rate job").click(); await expect(page).to_have_url(re.compile("project="+PD)); ev=page.get_by_role("region",name="Earned value and work in progress"); await expect(ev).to_be_visible(timeout=30000)
            for x in ["£3,000.00","agreed day rate of £600.00 for a day of 8 hours, pro rata","£2,000.00","£1,000.00","Earned less net issued"]: await expect(ev).to_contain_text(x)
            co=page.get_by_role("region",name="Cost and forecast")
            for x in ["£1,200.00","£100.00","£1,300.00","£3,000.00","£1,700.00 not yet spent","£600.00","From planner bookings; no estimate entered","£1,900.00","£6,120.00","£4,220.00","69%"]: await expect(co).to_contain_text(x)
            ca=page.get_by_role("region",name="Invoices and cash")
            for x in ["£500.00","VAT £100.00","£120.00","£424.00","£2,544.00","After 1 reversed receipt (£250.00)","£1,544.00","£544.00","£1,000.00 not yet due","1 cancelled invoice (£900.00) is kept in Cash and not counted here"]: await expect(ca).to_contain_text(x)
            un=ca.get_by_role("status",name="Invoices with no project"); await expect(un).to_contain_text("ZZ-MAN-1"); await expect(un).to_contain_text("is left out of the figures above")
            await expect(page.get_by_role("list",name="Risk indicators")).to_contain_text("£544.00 is overdue from the client"); await expect(page.get_by_role("region",name="Missing or incomplete information")).to_contain_text("No cost-to-complete estimate is recorded")
            passed("day-rate project: earned at the agreed rate, WIP £1,000, recharges and VAT apart, reversal, cancelled and unlinked invoices shown, cost and margin with their basis")
            # --- drill-down: fixed fee, estimate
            await page.goto(f"{B}/t/{T}/finance?view=dashboard&project={PF}"); await expect(ev).to_be_visible(timeout=30000); fe=page.get_by_role("region",name="Fee and hours")
            for x in ["£8,000.00","+£2,000.00","1 approved","£10,000.00","+£900.00","not in the fee"]: await expect(fe).to_contain_text(x)
            await expect(ev).to_contain_text("Hours and invoices are not treated as progress"); await expect(ev).to_contain_text("Withheld"); await expect(ev).not_to_contain_text("£3,600.00"); passed("fixed fee with no progress stated: earned and WIP withheld; approved variation once, pending apart")
            await co.get_by_role("button",name="Record an estimate").click(); dg=page.get_by_role("dialog",name="Estimate for ZZ-26-0002"); await dg.get_by_label("Progress on the fee (%)").fill("130"); await dg.get_by_role("button",name="Record estimate").click()
            await expect(dg).to_contain_text("Enter a percentage from 0 to 100"); assert not S.calls
            await dg.get_by_label("Progress on the fee (%)").fill("30"); await dg.get_by_label("Cost still to come (£)").fill("12,50"); await dg.get_by_role("button",name="Record estimate").click(); await expect(dg).to_contain_text("such as 1,250 or 12.50"); assert not S.calls
            await dg.get_by_label("Cost still to come (£)").fill("£2,500.00"); await dg.get_by_label("Note (optional)").fill("After the workshop"); await dg.get_by_role("button",name="Record estimate").click(); await expect(dg).to_be_hidden(timeout=15000)
            c=S.calls[-1]; assert len(S.calls)==1 and c["_project"]==PF and c["_data"]=={"progress_percent":30,"cost_to_complete":2500,"as_at":"2026-12-20","note":"After the workshop"}, c
            for x in ["£3,000.00","30% progress stated as at 20/12/2026","£4,000.00","£1,000.00","Invoiced ahead of earned"]: await expect(ev).to_contain_text(x)
            await expect(co).to_contain_text("Your estimate as at 20/12/2026"); await expect(co).to_contain_text("£3,800.00"); await expect(page.get_by_role("list",name="Risk indicators")).to_contain_text("Invoiced £1,000.00 ahead of what has been earned")
            passed("recording 30% progress and £2,500 to complete: earned £3,000, overbilling £1,000 shown apart, final cost £3,800 from the estimate")
            await co.get_by_role("button",name="Update estimate").click(); await dg.get_by_label("Progress on the fee (%)").fill("45"); await dg.get_by_role("button",name="Record estimate").click(); await expect(dg).to_be_hidden(timeout=15000)
            await expect(page.get_by_test_id("current-estimate")).to_contain_text("45% progress"); await co.get_by_text("Estimate history (2)").click(); h=co.get_by_role("list",name="Estimate history").get_by_role("listitem")
            await expect(h.nth(0)).to_contain_text("Current: No. 2"); await expect(h.nth(0)).to_contain_text("45% progress"); await expect(h.nth(1)).to_contain_text("No. 1"); await expect(h.nth(1)).to_contain_text("30% progress"); await expect(ev).to_contain_text("£4,500.00")
            passed("a second estimate becomes current and the first stays in the history, newest first")
            # --- project page
            await page.goto(f"{B}/t/{T}/finance?view=dashboard&project={PU}"); await expect(ev).to_contain_text("Withheld",timeout=30000); await expect(page.get_by_role("region",name="Missing or incomplete information")).to_contain_text("6 h of approved time has no cost rate"); await expect(co).not_to_contain_text("£0.00 to complete")
            passed("missing rates: cost, profit and earned value withheld with the reason")
            assert not S.blocked, S.blocked; passed("no other write reached the database")
        except Exception as e:
            print("FAIL", str(e)[:1500]); print((await page.locator("body").aria_snapshot())[:6000]); print(f"width {W}: {ok} passed"); await b.close(); raise
        print(f"width {W}: {ok} passed"); await b.close()
asyncio.run(main())
