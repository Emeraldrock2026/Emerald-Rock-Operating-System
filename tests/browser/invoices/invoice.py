import asyncio, sys, json, re, uuid, base64, io
from urllib.parse import urlparse
from playwright.async_api import async_playwright, expect
from lovable_playwright_defaults import signed_in_context
from pypdf import PdfReader
W=int(sys.argv[1]) if len(sys.argv)>1 else 1280
T="9dc6a64c-5c2c-4b23-885c-a1fed0adc2a7"; B="http://localhost:8080"
D1=str(uuid.uuid4()); D2=str(uuid.uuid4()); D3=str(uuid.uuid4()); D4=str(uuid.uuid4()); C=str(uuid.uuid4()); P=str(uuid.uuid4())
PNG=base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==")
ok=0
def passed(m):
    global ok; ok+=1; print("PASS",m)
def draft(i,ref,tv,et,vat,status="reviewed",lines=2):
    return {"id":i,"reference":ref,"project_id":P,"client_id":C,"project_reference":"ZZ-26-0001-BUI-TND","project_name":"ZZ York Central","client_name":"ZZ Acme Developments","period_from":"2026-11-30","period_to":"2026-12-01","invoice_date":"2026-12-18","due_date":"2027-01-01","po_reference":"PO-9","note":"INTERNAL-NOTE do not share","status":status,"line_count":lines,"total_hours":7 if tv else 0,"total_value":tv,"void_reason":None,"voided_at":None,"reviewed_at":"2026-12-19T10:00:00+00:00","created_at":"2026-12-19T09:00:00+00:00","version":2,"expense_total":et,"vat_rate":vat}
DRAFTS={D1:draft(D1,"DRAFT-9001",630,165,20),D2:draft(D2,"DRAFT-9002",0,165,None,lines=0),D3:draft(D3,"DRAFT-9003",630,0,None),D4:draft(D4,"DRAFT-9004",600,165,20)}
LINES=[{"id":str(uuid.uuid4()),"employee_id":str(uuid.uuid4()),"employee_name":"ZZ Employee","work_date":"2026-11-30","hours":4,"standard_rate":90,"rate":90,"rate_overridden":False,"value":360,"narrative":"Survey of the programme"},
       {"id":str(uuid.uuid4()),"employee_id":str(uuid.uuid4()),"employee_name":"ZZ Employee","work_date":"2026-12-01","hours":3,"standard_rate":90,"rate":90,"rate_overridden":False,"value":270,"narrative":"Report"}]
EXP=[{"id":str(uuid.uuid4()),"expense_date":"2026-11-30","category":"travel","details":"Site visit taxi","person":"ZZ Employee","amount":55,"receipt_path":"t/e/x/good.png","active":True},
     {"id":str(uuid.uuid4()),"expense_date":"2026-12-01","category":"travel","details":"Rail ticket","person":"ZZ Employee","amount":110,"receipt_path":"t/e/x/missing.png","active":True},
     {"id":str(uuid.uuid4()),"expense_date":"2026-12-01","category":"other","details":"Printing","person":"ZZ Employee","amount":0,"receipt_path":None,"active":True}]
def snap(d,number,bill,rate):
    net=d["total_value"]+d["expense_total"]; vat=round(net*rate/100,2)
    return {"invoice_number":number,"draft_reference":d["reference"],"issue_date":d["invoice_date"],"due_date":d["due_date"],
      "business":{"name":"ZZ","legal_name":S.settings["legal_name"],"address":S.settings["address"],"company_number":S.settings["company_number"],"vat_number":S.settings["vat_number"],"payment_details":S.settings["payment_details"],"terms":S.settings["terms"]},
      "bill_to":{"client_name":d["client_name"],"address":bill},"project":{"reference":d["project_reference"],"name":d["project_name"]},"po_reference":d["po_reference"],"period_from":d["period_from"],"period_to":d["period_to"],
      "lines":[{"date":l["work_date"],"person":l["employee_name"],"hours":l["hours"],"rate":l["rate"],"value":l["value"],"narrative":l["narrative"]} for l in (LINES if d["total_value"] else [])],
      "expenses":[{"date":e["expense_date"],"category":e["category"],"details":e["details"],"amount":e["amount"]} for e in (EXP if d["expense_total"] else [])],
      "money":{"labour":d["total_value"],"expenses":d["expense_total"],"net":net,"vat_rate":rate,"vat":vat,"gross":net+vat}}
class S: settings=None; finals=[]; issued=[]; calls=[]; blocked=[]; storage=[]
async def handle(route):
    r=route.request; u=r.url
    if "supabase.co" not in u or "/auth/" in u: return await route.continue_()
    path=urlparse(u).path; m=r.method; tail=path.split("/v1/")[-1]
    js=lambda body,status=200: route.fulfill(status=status, content_type="application/json", body=json.dumps(body))
    q=lambda k: (re.search(r"[?&]"+k+r"=eq\.([0-9a-f-]{36})",u) or [None,None])[1]
    if "/storage/v1/object/expense-receipts/" in path:
        S.storage.append(path)
        return await (route.fulfill(status=200,content_type="image/png",body=PNG) if path.endswith("good.png") else js({"error":"not found"},404))
    if m=="GET":
        if tail=="invoice_drafts": i=q("id"); return await js([DRAFTS[i]] if i in DRAFTS else list(DRAFTS.values()))
        if tail=="invoice_draft_lines": return await js(LINES if DRAFTS[q("draft_id")]["total_value"] else [])
        if tail=="invoice_draft_expenses": return await js(EXP if DRAFTS[q("draft_id")]["expense_total"] else [])
        if tail=="invoice_draft_events": return await js([{"id":"1","action":"created","reason":"","occurred_at":"2026-12-19T09:00:00+00:00"}])
        if tail=="invoice_draft_exports": return await js([])
        if tail=="invoice_settings": return await js([S.settings] if S.settings else [])
        if tail=="final_invoices": return await js([f for f in S.finals if f["draft_id"]==q("draft_id")])
        if tail=="issued_invoices" and "draft_id=eq" in u: return await js([i for i in S.issued if i["draft_id"]==q("draft_id")])
        if tail=="clients" and "select=profile" in u: return await js([{"profile":{"legal_name":"ZZ Acme Developments Ltd","registered_address":"2 Low Street\nLeeds LS1 1AA"}}])
        return await route.continue_()
    if m=="HEAD": return await route.continue_()
    body=None
    try: body=r.post_data_json
    except Exception: pass
    name=tail.replace("rpc/","")
    if name=="set_invoice_settings":
        S.calls.append((name,body)); v=(S.settings or {}).get("version",0)
        S.settings={**(S.settings or {"number_prefix":"INV","next_number":1,"numbering_confirmed_at":None}),"legal_name":body["_legal_name"],"address":body["_address"],"company_number":body["_company_number"],"vat_number":body["_vat_number"],"payment_details":body["_payment_details"],"terms":body["_terms"],"version":v+1}; return await js(v+1)
    if name=="confirm_invoice_numbering":
        S.calls.append((name,body)); S.settings.update(number_prefix=body["_prefix"],next_number=body["_next_number"],numbering_confirmed_at="2026-12-20T10:00:00+00:00",version=S.settings["version"]+1); return await js(S.settings["version"])
    if name=="generate_final_invoice":
        S.calls.append((name,body)); d=DRAFTS[body["_draft"]]; rate=d["vat_rate"] if d["vat_rate"] is not None else body["_vat_rate"]
        ex=[f for f in S.finals if f["id"]==body["_request_id"]]
        if ex: return await js({"id":ex[0]["id"],"invoice_number":ex[0]["invoice_number"],"repeat":True})
        num=f'{S.settings["number_prefix"]}-{S.settings["next_number"]:05d}'; sn=snap(d,num,body["_bill_to"],rate); mo=sn["money"]
        if abs(mo["gross"]-body["_expected_gross"])>0.001: return await js({"message":"FINAL_MISMATCH: x","code":"P0001"},400)
        S.settings["next_number"]+=1; S.settings["version"]+=1
        S.finals.insert(0,{"id":body["_request_id"],"draft_id":d["id"],"invoice_number":num,"issue_date":d["invoice_date"],"due_date":d["due_date"],"net":mo["net"],"vat_rate":rate,"vat":mo["vat"],"gross":mo["gross"],"generated_at":"2026-12-20T10:05:00+00:00","issued_invoice_id":None,"issued_at":None,"cancelled_at":None,"cancel_reason":None,"snapshot":sn})
        return await js({"id":body["_request_id"],"invoice_number":num,"repeat":False})
    if name=="issue_final_invoice":
        S.calls.append((name,body)); f=next(x for x in S.finals if x["id"]==body["_final"])
        if not f["issued_invoice_id"]: i=str(uuid.uuid4()); f.update(issued_invoice_id=i,issued_at="2026-12-20T10:06:00+00:00"); S.issued.append({"id":i,"draft_id":f["draft_id"],"cancelled_at":None})
        return await js(f["issued_invoice_id"])
    if name=="cancel_final_invoice":
        S.calls.append((name,body)); f=next(x for x in S.finals if x["id"]==body["_final"]); f.update(cancelled_at="2026-12-20T10:07:00+00:00",cancel_reason=body["_reason"]); return await js(None,204)
    if m in("PATCH","DELETE","PUT") or (m=="POST" and (not tail.startswith("rpc/") or re.match(r"(set|record|create|confirm|generate|issue|cancel|save|reverse|update|delete|remove|add)_",name))): S.blocked.append((m,tail)); return await route.abort()
    return await route.continue_()
def pdf_text(path): return "\n".join(p.extract_text() for p in PdfReader(path).pages)
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(headless=True); ctx=await signed_in_context(b, viewport={"width":W,"height":1800 if W>500 else 900}, accept_downloads=True); page=await ctx.new_page()
        await page.route("**/*", handle)
        page.on("pageerror", lambda e: print("PAGEERROR", str(e)[:400])); page.on("console", lambda m: print("CONSOLE", m.text[:300]) if m.type=="error" and "404" not in m.text else None)
        main_=page.get_by_role("main")
        async def open_(d):
            await page.goto(f"{B}/t/{T}/finance?view=invoices&draft={d}"); await expect(page.get_by_role("heading",name=DRAFTS[d]["reference"],level=2)).to_be_visible(timeout=30000)
        try:
            # --- list and mixed draft detail
            await page.goto(f"{B}/t/{T}/finance?view=invoices"); li=page.get_by_role("list",name="Invoice drafts").get_by_role("listitem").filter(has_text="DRAFT-9001"); await expect(li).to_be_visible(timeout=30000)
            await expect(li).to_contain_text("£795.00"); await expect(li).to_contain_text("£954.00")
            l2=page.get_by_role("list",name="Invoice drafts").get_by_role("listitem").filter(has_text="DRAFT-9002"); await expect(l2).to_contain_text("£165.00"); await expect(l2).to_contain_text("VAT not stated"); passed("draft list shows net of time and expenses, and gross or 'VAT not stated'")
            await open_(D1); t=page.get_by_label("Draft totals")
            for x in ["£630.00","£165.00","£795.00","VAT at 20%","£159.00","£954.00"]: await expect(t).to_contain_text(x)
            ex=page.get_by_role("region",name="Recharged expenses on this draft")
            for x in ["Site visit taxi","Rail ticket","£55.00","£110.00","Expenses total"]: await expect(ex).to_contain_text(x)
            await expect(main_).not_to_contain_text("alert-none"); passed("mixed draft: £630 time + £165 expenses = £795 net, 20% VAT £159, £954 gross, expenses itemised")
            xe=page.get_by_role("region",name="Export for Xero"); await expect(xe.get_by_role("alert")).to_contain_text("£165.00 of recharged expenses"); await expect(page.get_by_label("Blank Xero sales invoice template (CSV)")).to_have_count(0); passed("manual CSV is blocked for a draft with recharges")
            # --- evidence pack
            ep=page.get_by_role("region",name="Evidence pack (PDF)"); await expect(ep).to_contain_text("not a tax invoice" if False else "supporting document")
            boxes=ep.get_by_role("group",name="Receipts to include").get_by_role("checkbox"); await expect(boxes).to_have_count(3)
            for i in range(3): await expect(boxes.nth(i)).not_to_be_checked()
            await expect(boxes.nth(2)).to_be_disabled(); await expect(ep).to_contain_text("No receipt on file")
            await ep.get_by_role("button",name="Build pack without receipts").click(); res=ep.get_by_role("status",name="Evidence pack result"); await expect(res).to_contain_text("0 receipts included",timeout=20000); await expect(res).to_contain_text("2 receipts were left out because they were not ticked"); assert not S.storage; passed("no receipt is ticked to start with, and none is fetched unless ticked")
            await boxes.nth(0).check(); await boxes.nth(1).check(); bb=ep.get_by_role("button",name="Build pack with 2 receipts"); await expect(bb).to_be_disabled()
            await ep.get_by_label("I have checked that each ticked receipt is suitable to share with ZZ Acme Developments.").check(); await bb.click()
            await expect(res).to_contain_text("1 receipt included",timeout=20000); await expect(res).to_contain_text("Skipped files, not in the pack"); await expect(res).to_contain_text("Rail ticket (the file couldn't be opened)"); passed("ticked receipts need a suitability confirmation; an unreadable file is listed as skipped")
            async with page.expect_download() as dl: await ep.get_by_role("button",name="Download DRAFT-9001-evidence-pack.pdf").click()
            f=await (await dl.value).path(); tx=pdf_text(f)
            for x in ["Invoice pack","Not a tax invoice","Survey of the programme","Site visit taxi","£795.00","£954.00","PO-9"]: assert x in tx, x
            assert "INTERNAL-NOTE" not in tx; passed("evidence pack PDF holds client-safe lines and totals and no internal note")
            # --- final invoice set-up
            fi=page.get_by_role("region",name="Final invoice (PDF)"); await expect(fi).to_contain_text("separate from the evidence pack"); await expect(fi).to_contain_text("Not entered yet")
            gp=fi.get_by_role("status",name="Before an invoice can be created"); await expect(gp).to_contain_text("Enter the business invoice details."); await expect(gp).to_contain_text("Confirm the invoice number prefix and next number.")
            await expect(fi.get_by_role("button",name="Create final invoice")).to_be_disabled(); await expect(fi.get_by_role("button",name="Confirm numbering")).to_be_disabled()
            await expect(fi.get_by_label("Bill to: client's billing name and address")).to_have_value("ZZ Acme Developments Ltd\n2 Low Street\nLeeds LS1 1AA"); passed("final invoice is blocked until details and numbering are set; billing address is suggested from the client's profile")
            await fi.get_by_role("button",name="Enter invoice details").click(); dg=page.get_by_role("dialog",name="Business invoice details")
            await dg.get_by_role("button",name="Save invoice details").click(); await expect(dg).to_contain_text("Enter the legal name"); assert not S.calls
            await dg.get_by_label("Legal name").fill("ZZ Consulting Ltd"); await dg.get_by_label("Business address").fill("1 High Street\nYork YO1 1AA"); await dg.get_by_label("Company number (optional)").fill("01234567")
            await dg.get_by_label("How to pay (optional)").fill("Sort code 00-00-00, account 00000000"); await dg.get_by_role("button",name="Save invoice details").click(); await expect(dg).to_be_hidden(timeout=15000)
            await expect(fi).to_contain_text("No VAT number entered"); await expect(gp).to_contain_text("Add the business VAT number before charging VAT."); passed("business details are saved by an explicit form; charging VAT needs a VAT number")
            await fi.get_by_role("button",name="Change invoice details").click(); await dg.get_by_label("VAT registration number").fill("GB 000 0000 00"); await dg.get_by_role("button",name="Save invoice details").click(); await expect(dg).to_be_hidden(timeout=15000)
            assert S.calls[-1][1]["_expected_version"]==1
            await expect(fi).to_contain_text("Not confirmed yet. No invoice number has been used."); await fi.get_by_role("button",name="Confirm numbering").click(); nd=page.get_by_role("dialog",name="Invoice numbering")
            await nd.get_by_label("Prefix").fill("zzt"); await nd.get_by_label("Next number").fill("41"); await expect(nd).to_contain_text("ZZT-00041"); await nd.get_by_role("button",name="Confirm numbering").click()
            assert S.calls[-1][0]!="confirm_invoice_numbering"; await nd.get_by_label("I have checked that this number has not been used on any invoice already issued.").check(); await nd.get_by_role("button",name="Confirm numbering").click(); await expect(nd).to_be_hidden(timeout=15000)
            await expect(fi).to_contain_text("Next number ZZT-00041"); await expect(gp).to_have_count(0); passed("numbering is confirmed only with an explicit tick")
            # --- create
            cb=fi.get_by_role("button",name="Create final invoice"); await expect(cb).to_be_disabled(); n=len(S.calls)
            await fi.get_by_label("Create invoice ZZT-00041 for £954.00.",exact=False).check(); await cb.click()
            card=fi.get_by_role("listitem",name="Final invoice ZZT-00041"); await expect(card).to_be_visible(timeout=15000); c=S.calls[-1]
            assert c[0]=="generate_final_invoice" and c[1]["_expected_gross"]==954 and c[1]["_vat_rate"] is None and c[1]["_draft"]==D1 and c[1]["_expected_version"]==2 and c[1]["_confirm"] is True and len(S.calls)==n+1
            await expect(card).to_contain_text("Created, not recorded as issued"); await expect(card).to_contain_text("It has not been sent"); assert not S.issued
            await expect(fi.get_by_role("button",name="Create final invoice")).to_have_count(0); passed("invoice is created once with an explicit confirmation and is not issued by itself")
            texts=[]
            for _ in range(2):
                async with page.expect_download() as dl: await card.get_by_role("button",name="Download ZZT-00041.pdf").click()
                d=await dl.value; assert d.suggested_filename=="ZZT-00041.pdf"; texts.append(open(await d.path(),"rb").read())
            tx=pdf_text(io.BytesIO(texts[0]))
            for x in ["Invoice","ZZT-00041","ZZ Consulting Ltd","York YO1 1AA","Company number 01234567","VAT registration number GB 000 0000 00","ZZ Acme Developments","Leeds LS1 1AA","Invoice date (tax point)","18/12/2026","01/01/2027","Period of supply","30/11/2026 to 01/12/2026","PO-9","Survey of the programme","Rail ticket","£630.00","£165.00","£795.00","VAT at 20%","£159.00","£954.00","Sort code 00-00-00"]: assert x in tx, x
            for x in ["INTERNAL-NOTE","Not a tax invoice","Invoice pack","DRAFT-9001"]: assert x not in tx, x
            assert texts[0]==texts[1]; passed("final invoice PDF downloads repeatedly as the same file with VAT details, dates, supply period, PO and every line, and no internal note")
            # --- issue once
            await card.get_by_role("button",name="Record as issued in Cash…").click(); idg=page.get_by_role("dialog",name="Record ZZT-00041 as issued?"); await expect(idg).to_contain_text("£954.00 including VAT")
            await idg.get_by_role("button",name="Record as issued").click(); assert S.calls[-1][0]!="issue_final_invoice"
            await idg.get_by_label("I have sent ZZT-00041 to ZZ Acme Developments.").check(); await idg.get_by_role("button",name="Record as issued").click(); await expect(idg).to_be_hidden(timeout=15000)
            await expect(card).to_contain_text("Recorded as issued in Cash"); await expect(card.get_by_role("button",name="Record as issued in Cash…")).to_have_count(0); await expect(card.get_by_role("button",name="Cancel this invoice…")).to_have_count(0)
            await expect(card.get_by_role("link",name="Open Cash")).to_be_visible(); assert len(S.issued)==1 and len([c for c in S.calls if c[0]=="issue_final_invoice"])==1; passed("recorded as issued once, by an explicit tick; no second issue or cancel is offered")
            # --- issued record cancelled in Cash, then cancel here
            S.issued[0]["cancelled_at"]="2026-12-20T11:00:00+00:00"; await open_(D1); card=page.get_by_role("listitem",name="Final invoice ZZT-00041"); await expect(card).to_contain_text("Issued record cancelled in Cash",timeout=20000)
            await card.get_by_role("button",name="Cancel this invoice…").click(); cd=page.get_by_role("dialog",name="Cancel ZZT-00041?"); await cd.get_by_role("button",name="Cancel invoice").click(); assert S.calls[-1][0]!="cancel_final_invoice"
            await cd.get_by_label("Reason").fill("Wrong PO on the invoice"); await cd.get_by_role("button",name="Cancel invoice").click(); await expect(cd).to_be_hidden(timeout=15000)
            fi=page.get_by_role("region",name="Final invoice (PDF)"); await expect(fi).to_contain_text("Cancelled invoices from this draft"); card=fi.get_by_role("listitem",name="Final invoice ZZT-00041"); await expect(card).to_contain_text("Cancelled: Wrong PO on the invoice. The number is kept and will not be used again.")
            await expect(fi).to_contain_text("Next number ZZT-00042")
            async with page.expect_download() as dl: await card.get_by_role("button",name="Download ZZT-00041-cancelled.pdf").click()
            assert "CANCELLED" in pdf_text(await (await dl.value).path()); passed("a cancelled invoice is kept with its reason and number, downloads marked CANCELLED, and the next number moves on")
            # --- expense-only, VAT unset
            await open_(D2); await expect(main_).to_contain_text("No time on this draft. It bills expenses only."); t=page.get_by_label("Draft totals"); await expect(t).to_contain_text("Not stated"); await expect(main_).to_contain_text("It is not treated as 0%.")
            fi=page.get_by_role("region",name="Final invoice (PDF)"); gp=fi.get_by_role("status",name="Before an invoice can be created"); await expect(gp).to_contain_text("Choose the VAT rate. No rate is not the same as 0%.")
            await fi.get_by_label("VAT rate for this invoice").click(); await page.get_by_role("option",name="0% (no VAT charged)").click(); await expect(gp).to_have_count(0); tt=fi.get_by_label("Invoice totals"); await expect(tt).to_contain_text("VAT at 0%"); await expect(tt).to_contain_text("£0.00")
            await fi.get_by_label("Create invoice ZZT-00042 for £165.00.",exact=False).check(); await fi.get_by_role("button",name="Create final invoice").click(); await expect(fi.get_by_role("listitem",name="Final invoice ZZT-00042")).to_be_visible(timeout=15000)
            c=S.calls[-1][1]; assert c["_vat_rate"]==0 and c["_expected_gross"]==165; passed("expense-only draft with no VAT rate needs an explicit rate; 0% is a stated rate")
            # --- time-only old draft keeps CSV; inconsistent draft blocked
            await open_(D3); await expect(page.get_by_label("Blank Xero sales invoice template (CSV)")).to_be_visible(timeout=20000); await expect(page.get_by_role("region",name="Recharged expenses on this draft")).to_contain_text("No expenses on this draft."); passed("an older time-only draft still offers the manual CSV")
            await open_(D4); await expect(main_.get_by_role("alert").filter(has_text="These amounts don't add up")).to_contain_text("£630.00"); await expect(page.get_by_role("region",name="Export for Xero").get_by_role("alert")).to_contain_text("don't add up")
            await expect(page.get_by_role("region",name="Evidence pack (PDF)")).to_contain_text("no pack can be built"); await expect(page.get_by_role("region",name="Final invoice (PDF)").get_by_role("status",name="Before an invoice can be created")).to_contain_text("amounts don't add up"); passed("a draft whose totals differ from its lines can't be exported, packed or invoiced")
            assert not S.blocked, S.blocked; passed("no other write reached the database")
        except Exception as e:
            print("FAIL", str(e)[:1500]); print((await page.locator("body").aria_snapshot())[:5000])
        print(f"width {W}: {ok} passed"); await b.close()
asyncio.run(main())
