"""Fee billing page checks with made-up data: every write is mocked, nothing reaches the database.
Covers: single draft preview at an agreed day rate (600 a day, 8 hour day, 4 hours = 300), time on a fixed fee project shown as covered and not draftable,
bulk billing at the agreed rate with covered time unticked, and an agreed-charge draft through evidence pack, blocked CSV and final invoice PDF."""
import asyncio, sys, json, re, uuid, io
from urllib.parse import urlparse
from playwright.async_api import async_playwright, expect
from lovable_playwright_defaults import signed_in_context
from pypdf import PdfReader
W=int(sys.argv[1]) if len(sys.argv)>1 else 1280
T="9dc6a64c-5c2c-4b23-885c-a1fed0adc2a7"; B="http://localhost:8080"
D5=str(uuid.uuid4()); NEW=str(uuid.uuid4()); C=str(uuid.uuid4()); PD=str(uuid.uuid4()); PF=str(uuid.uuid4()); PL=str(uuid.uuid4()); E=str(uuid.uuid4())
LD=str(uuid.uuid4()); LF=str(uuid.uuid4()); LL=str(uuid.uuid4()); XF=str(uuid.uuid4())
ok=0
def passed(m):
    global ok; ok+=1; print("PASS",m)
DRAFT={"id":D5,"reference":"DRAFT-9105","project_id":PF,"client_id":C,"project_reference":"ZZ-26-0002-BUI-TND","project_name":"ZZ Fixed job","client_name":"ZZ Acme Developments","period_from":"2026-12-18","period_to":"2026-12-18","invoice_date":"2026-12-18","due_date":"2027-01-01","po_reference":"PO-12","note":"INTERNAL-NOTE do not share","status":"reviewed","line_count":0,"total_hours":0,"total_value":0,"void_reason":None,"voided_at":None,"reviewed_at":"2026-12-19T10:00:00+00:00","created_at":"2026-12-19T09:00:00+00:00","version":2,"expense_total":0,"vat_rate":20,"fee_total":600}
CHARGES=[{"id":str(uuid.uuid4()),"kind":"instalment","label":"Stage 1 on appointment","amount":400,"active":True},{"id":str(uuid.uuid4()),"kind":"instalment","label":"VAR-0001 Extra survey","amount":200,"active":True}]
SETTINGS={"legal_name":"ZZ Consulting Ltd","address":"1 High Street\nYork YO1 1AA","company_number":"01234567","vat_number":"GB 000 0000 00","payment_details":"Sort code 00-00-00","terms":"","number_prefix":"ZZT","next_number":51,"numbering_confirmed_at":"2026-12-20T10:00:00+00:00","version":3}
def tline(i,d,h,rate,val,basis,note): return {"line_id":i,"employee_id":E,"employee_name":"ZZ Employee","work_date":d,"hours":h,"rate":rate,"narrative":note,"exported_before":False,"value":val,"rate_basis":basis}
def proj(i,ref,name,rule,lines,fee=None): return {"project_id":i,"reference":ref,"name":name,"client_id":C,"client_name":"ZZ Acme Developments","agreed_fee":fee,"drafted_value":0,"time_rule":rule,"lines":lines}
ELIGIBLE={"time_enabled":True,"projects":[
  proj(PD,"ZZ-26-0001-BUI-TND","ZZ Day rate job",{"mode":"agreed_day","basis":"day","unit_rate":600,"hours_per_day":8},[tline(LD,"2026-11-30",4,75,300,"agreed_day","Half day on site")]),
  proj(PF,"ZZ-26-0002-BUI-TND","ZZ Fixed job",{"mode":"blocked","basis":"fixed","unit_rate":None,"hours_per_day":None},[tline(LF,"2026-12-01",5,90,450,"employee","Fixed work")],1000),
  proj(PL,"ZZ-26-0003-BUI-TND","ZZ Legacy job",None,[tline(LL,"2026-12-02",2,90,180,"employee","Legacy work")])]}
def btime(i,d,h,rate,val,basis,note): return {"id":i,"employee_id":E,"person":"ZZ Employee","date":d,"hours":h,"rate":rate,"value":val,"rate_basis":basis,"narrative":note,"activity":"","held":False}
def bproj(p,time,exps=[]): return {"project_id":p["project_id"],"reference":p["reference"],"name":p["name"],"client_id":C,"client_name":"ZZ Acme Developments","po_reference":"","time_rule":p["time_rule"],"time":time,"expenses":exps}
CAND={"time_enabled":True,"projects":[bproj(ELIGIBLE["projects"][0],[btime(LD,"2026-11-30",4,75,300,"agreed_day","Half day on site")]),
  bproj(ELIGIBLE["projects"][1],[btime(LF,"2026-12-01",5,90,450,"employee","Fixed work")],[{"id":XF,"person":"ZZ Employee","date":"2026-12-01","category":"travel","details":"Rail ticket","amount":100,"has_receipt":False,"held":False}]),
  bproj(ELIGIBLE["projects"][2],[btime(LL,"2026-12-02",2,90,180,"employee","Legacy work")])]}
BLOCKERS={"submitted_timesheets":0,"returned_timesheets":0,"submitted_expenses":0,"unpriced_expenses":0,"open_client_reviews":0,"unreimbursed":{"count":0,"amount":0}}
class S: finals=[]; calls=[]; blocked=[]
async def handle(route):
    r=route.request; u=r.url
    if "supabase.co" not in u or "/auth/" in u: return await route.continue_()
    path=urlparse(u).path; m=r.method; tail=path.split("/v1/")[-1]
    js=lambda body,status=200: route.fulfill(status=status, content_type="application/json", body=json.dumps(body))
    q=lambda k: (re.search(r"[?&]"+k+r"=eq\.([0-9a-f-]{36})",u) or [None,None])[1]
    if m=="GET":
        if tail=="invoice_drafts": i=q("id"); return await js([DRAFT] if i in (D5,None) else [])
        if tail=="invoice_draft_lines" or tail=="invoice_draft_expenses" or tail=="invoice_draft_exports": return await js([])
        if tail=="invoice_draft_charges": return await js(CHARGES if q("draft_id")==D5 else [])
        if tail=="invoice_draft_events": return await js([{"id":"1","action":"created","reason":"","occurred_at":"2026-12-19T09:00:00+00:00"}])
        if tail=="invoice_settings": return await js([SETTINGS])
        if tail=="final_invoices": return await js([f for f in S.finals if f["draft_id"]==q("draft_id")])
        if tail=="issued_invoices" and "draft_id=eq" in u: return await js([])
        if tail=="clients" and "select=profile" in u: return await js([{"profile":{"legal_name":"ZZ Acme Developments Ltd","registered_address":"2 Low Street\nLeeds LS1 1AA"}}])
        return await route.continue_()
    if m=="HEAD": return await route.continue_()
    body=None
    try: body=r.post_data_json
    except Exception: pass
    name=tail.replace("rpc/","")
    if name=="invoice_eligible": return await js(ELIGIBLE)
    if name=="billing_candidates": return await js(CAND)
    if name=="billing_blockers": return await js(BLOCKERS)
    if name=="confirm_invoice_draft": S.calls.append((name,body)); return await js(NEW)
    if name=="create_invoice_batch": S.calls.append((name,body)); return await js({"batch_id":str(uuid.uuid4()),"repeat":False,"drafts":[NEW,str(uuid.uuid4())]})
    if name=="generate_final_invoice":
        S.calls.append((name,body)); num=f'{SETTINGS["number_prefix"]}-{SETTINGS["next_number"]:05d}'
        if abs(720-body["_expected_gross"])>0.001: return await js({"message":"FINAL_MISMATCH: x","code":"P0001"},400)
        sn={"invoice_number":num,"draft_reference":DRAFT["reference"],"issue_date":DRAFT["invoice_date"],"due_date":DRAFT["due_date"],
          "business":{"name":"ZZ","legal_name":SETTINGS["legal_name"],"address":SETTINGS["address"],"company_number":SETTINGS["company_number"],"vat_number":SETTINGS["vat_number"],"payment_details":SETTINGS["payment_details"],"terms":""},
          "bill_to":{"client_name":DRAFT["client_name"],"address":body["_bill_to"]},"project":{"reference":DRAFT["project_reference"],"name":DRAFT["project_name"]},"po_reference":"PO-12","period_from":DRAFT["period_from"],"period_to":DRAFT["period_to"],
          "lines":[],"expenses":[],"charges":[{"label":c["label"],"kind":c["kind"],"amount":c["amount"]} for c in CHARGES],"money":{"labour":0,"expenses":0,"fees":600,"net":600,"vat_rate":20,"vat":120,"gross":720}}
        SETTINGS["next_number"]+=1
        S.finals.insert(0,{"id":body["_request_id"],"draft_id":D5,"invoice_number":num,"issue_date":DRAFT["invoice_date"],"due_date":DRAFT["due_date"],"net":600,"vat_rate":20,"vat":120,"gross":720,"generated_at":"2026-12-20T10:05:00+00:00","issued_invoice_id":None,"issued_at":None,"cancelled_at":None,"cancel_reason":None,"snapshot":sn})
        return await js({"id":body["_request_id"],"invoice_number":num,"repeat":False})
    if m in("PATCH","DELETE","PUT") or (m=="POST" and (not tail.startswith("rpc/") or re.match(r"(set|record|create|confirm|generate|issue|cancel|save|reverse|update|delete|remove|add|move)_",name))): S.blocked.append((m,tail)); return await route.abort()
    return await route.continue_()
def pdf_text(path): return "\n".join(p.extract_text() for p in PdfReader(path).pages)
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(headless=True); ctx=await signed_in_context(b, viewport={"width":W,"height":1800 if W>500 else 900}, accept_downloads=True); page=await ctx.new_page()
        await page.route("**/*", handle)
        page.on("pageerror", lambda e: print("PAGEERROR", str(e)[:400])); page.on("console", lambda m: print("CONSOLE", m.text[:300]) if m.type=="error" and "404" not in m.text else None)
        main_=page.get_by_role("main")
        try:
            # --- single draft: agreed day rate
            await page.goto(f"{B}/t/{T}/finance?view=invoices"); ul=page.get_by_role("list",name="Projects with hours to draft"); await expect(ul).to_be_visible(timeout=30000)
            row=ul.get_by_role("listitem").filter(has_text="ZZ Day rate job"); await expect(row).to_contain_text("Agreed day rate £600.00, 8 h day"); await expect(row).to_contain_text("Value at the agreed rate, ex VAT"); await expect(row).to_contain_text("£300.00")
            leg=ul.get_by_role("listitem").filter(has_text="ZZ Legacy job"); await expect(leg).to_contain_text("Value at standard rates, ex VAT"); await expect(leg).to_contain_text("£180.00"); passed("project list: day-rate job valued at £300 for 4 hours; a project without a fee agreement at the person's rate")
            await row.get_by_role("button",name="Preview draft for ZZ-26-0001-BUI-TND ZZ Day rate job").click(); tr=page.get_by_test_id("time-rule"); await expect(tr).to_contain_text("agreed day rate of £600.00 for a day of 8 hours, pro rata")
            tb=page.get_by_role("region",name="Hours by person and rate"); await expect(tb).to_contain_text("Agreed rate, fixed by the fee agreement"); await expect(tb.get_by_role("textbox")).to_have_count(0); await expect(tb).to_contain_text("£300.00"); await expect(tb).not_to_contain_text("£360.00")
            await page.get_by_role("button",name="Create draft",exact=True).click(); await expect(page).to_have_url(re.compile("draft="+NEW),timeout=15000); c=S.calls[-1]
            assert c[0]=="confirm_invoice_draft" and c[1]["_expected_value"]==300 and c[1]["_expected_hours"]==4 and c[1]["_overrides"]==[] and c[1]["_expected_line_ids"]==[LD] and c[1]["_project"]==PD, c; passed("single draft at the agreed day rate: no rate box, £300 sent for 4 hours with no typed rate")
            # --- single draft: fixed fee time is covered
            await page.goto(f"{B}/t/{T}/finance?view=invoices"); await expect(ul).to_be_visible(timeout=30000); fx=ul.get_by_role("listitem").filter(has_text="ZZ Fixed job")
            await expect(fx).to_contain_text("Invoiced through agreed charges, not time"); await expect(fx).to_contain_text("Not invoiced as time"); await fx.get_by_role("button",name="Preview draft for ZZ-26-0002-BUI-TND ZZ Fixed job").click()
            await expect(tr).to_contain_text("These hours can't be drafted."); await expect(tr).to_contain_text("Fixed fee: the fee is invoiced through its agreed charges"); await expect(tr.get_by_role("link",name="Fees and variations")).to_be_visible()
            await expect(page.get_by_role("button",name="Create draft",exact=True)).to_be_disabled(); n=len(S.calls); passed("fixed fee project: its hours are explained as covered by agreed charges and can't be drafted")
            # --- bulk billing
            await page.goto(f"{B}/t/{T}/finance?view=billing"); pos=page.get_by_role("region",name="Billing position"); await expect(pos).to_contain_text("£480.00",timeout=30000); await expect(pos).to_contain_text("6 h at the project's agreed rate")
            await expect(page.get_by_role("region",name="What is holding billing up")).to_contain_text("5 h of approved time is on projects whose fee is invoiced through agreed charges")
            await expect(page.get_by_test_id(f"time-rule-{PD}")).to_contain_text("agreed day rate of £600.00"); card=main_.get_by_role("article").filter(has_text="ZZ Fixed job")
            await expect(card).to_contain_text("Covered by the agreed fee: invoiced through agreed charges, not as time"); await expect(card.get_by_role("checkbox",name="Bill 01/12/2026 ZZ Employee")).to_be_disabled(); await expect(card.get_by_role("checkbox",name="Bill expense 01/12/2026")).to_be_enabled()
            await page.get_by_role("button",name="Tick or untick everything billable").click(); await expect(card.get_by_role("checkbox",name="Bill 01/12/2026 ZZ Employee")).not_to_be_checked(); await expect(main_).to_contain_text("£580.00"); passed("bulk billing: day-rate time at £300, fixed fee time unticked and labelled, its expense still billable (£300 + £180 + £100)")
            await page.get_by_role("button",name="Review and create drafts").click(); dg=page.get_by_role("dialog"); await expect(dg).to_contain_text("£580.00"); await dg.get_by_label("I have checked the items, references and amounts for each project.").check(); await dg.get_by_role("button",name="Create drafts").click(); await expect(dg).to_be_hidden(timeout=15000)
            c=S.calls[-1]; items={i["project_id"]:i for i in c[1]["_items"]}
            assert c[0]=="create_invoice_batch" and items[PD]["expected_value"]==300 and items[PD]["line_ids"]==[LD] and items[PF]["line_ids"]==[] and items[PF]["expense_ids"]==[XF] and items[PF]["expected_value"]==100 and items[PL]["expected_value"]==180, c; passed("bulk creation sends £300 for the day-rate hours and only the expense for the fixed fee project")
            # --- agreed-charge draft: totals, CSV, pack, final invoice
            await page.goto(f"{B}/t/{T}/finance?view=invoices&draft={D5}"); await expect(page.get_by_role("heading",name="DRAFT-9105",level=2)).to_be_visible(timeout=30000); t=page.get_by_label("Draft totals")
            for x in ["Agreed fee charges","£600.00","VAT at 20%","£120.00","£720.00"]: await expect(t).to_contain_text(x)
            ch=page.get_by_role("region",name="Agreed fee charges on this draft")
            for x in ["Stage 1 on appointment","£400.00","VAR-0001 Extra survey","£200.00"]: await expect(ch).to_contain_text(x)
            passed("agreed-charge draft: £600 of charges, 20% VAT £120, £720 gross, each charge listed")
            xe=page.get_by_role("region",name="Export for Xero"); await expect(xe.get_by_role("alert")).to_contain_text("£600.00 of agreed fee charges"); await expect(page.get_by_label("Blank Xero sales invoice template (CSV)")).to_have_count(0); passed("no time-only CSV is offered for a draft with agreed charges")
            ep=page.get_by_role("region",name="Evidence pack (PDF)"); await ep.get_by_role("button",name="Build pack without receipts").click(); await expect(ep.get_by_role("status",name="Evidence pack result")).to_contain_text("0 receipts included",timeout=20000)
            async with page.expect_download() as dl: await ep.get_by_role("button",name="Download DRAFT-9105-evidence-pack.pdf").click()
            tx=pdf_text(await (await dl.value).path())
            for x in ["Invoice pack","Not a tax invoice","Agreed fees","Stage 1 on appointment","VAR-0001 Extra survey","£400.00","£200.00","Agreed fees total","£600.00","£120.00","£720.00","PO-12"]: assert x in tx, x
            assert "INTERNAL-NOTE" not in tx and "Approved time" not in tx; passed("evidence pack lists the agreed charges and totals £720, with no time lines and no internal note")
            fi=page.get_by_role("region",name="Final invoice (PDF)"); tt=fi.get_by_label("Invoice totals"); await expect(tt).to_contain_text("£720.00")
            await fi.get_by_label("Create invoice ZZT-00051 for £720.00.",exact=False).check(); await fi.get_by_role("button",name="Create final invoice").click(); card=fi.get_by_role("listitem",name="Final invoice ZZT-00051"); await expect(card).to_be_visible(timeout=15000)
            c=S.calls[-1]; assert c[0]=="generate_final_invoice" and c[1]["_expected_gross"]==720 and c[1]["_draft"]==D5 and c[1]["_confirm"] is True; await expect(card).to_contain_text("Created, not recorded as issued")
            async with page.expect_download() as dl: await card.get_by_role("button",name="Download ZZT-00051.pdf").click()
            tx=pdf_text(await (await dl.value).path())
            for x in ["ZZT-00051","Agreed fees","Stage 1 on appointment","VAR-0001 Extra survey","£600.00","VAT at 20%","£120.00","£720.00","PO-12"]: assert x in tx, x
            assert "INTERNAL-NOTE" not in tx; passed("final invoice for agreed charges: created once by explicit confirmation, not issued, PDF itemises the charges at £720")
            assert not S.blocked, S.blocked; passed("no other write reached the database")
        except Exception as e:
            print("FAIL", str(e)[:1500]); print((await page.locator("body").aria_snapshot())[:6000]); print(f"width {W}: {ok} passed"); await b.close(); raise
        print(f"width {W}: {ok} passed"); await b.close()
asyncio.run(main())
