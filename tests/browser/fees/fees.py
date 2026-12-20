# Fee management and variation control, checked on the real screens with made-up answers. Every save is intercepted
# here and never reaches the database; reads of the signed-in business pass through unchanged.
# Run: python3 tests/browser/fees/fees.py [width]   (1280 by default, 390 for a phone)
import asyncio, sys, json, re, uuid, io
from urllib.parse import urlparse
from playwright.async_api import async_playwright, expect
from lovable_playwright_defaults import signed_in_context
from pypdf import PdfReader
W=int(sys.argv[1]) if len(sys.argv)>1 else 1280
T="9dc6a64c-5c2c-4b23-885c-a1fed0adc2a7"; B="http://localhost:8080"; P="688ec392-7e80-4bca-b9e7-34cd7d2c6270"
ok=0
def passed(m):
    global ok; ok+=1; print("PASS",m)
class S: agreement=None; fee=None; hours=None; vars=[]; charges=[]; on_draft={}; calls=[]; blocked=[]; time=450
WRITES={"set_fee_agreement","save_fee_variation","move_fee_variation","save_fee_charge","update_fee_charge","create_fee_charge_draft"}
def position():
    ap=[v for v in S.vars if v["status"]=="approved"]; pe=[v for v in S.vars if v["status"] in("draft","submitted")]
    return {"project_id":P,"reference":"ZZ-26-0001","name":"ZZ York Central","status":"active","client_name":"ZZ Acme Developments","agreement":S.agreement,"agreed_fee":S.fee,"budget_hours":S.hours,
      "approved":{"count":len(ap),"fee":sum(v["approved_price"] or 0 for v in ap),"hours":sum(v["approved_hours"] or 0 for v in ap)},
      "pending":{"count":len(pe),"fee":sum(v["price"] or 0 for v in pe),"hours":sum(v["extra_hours"] or 0 for v in pe),"unpriced":len([v for v in pe if v["price"] is None]),"submitted":len([v for v in pe if v["status"]=="submitted"])},
      "billing":{"time":S.time,"charges":sum(c["amount"] for c in S.charges if c["id"] in S.on_draft),"expenses":0,"invoiced":0},"work":{"time_enabled":True,"approved_hours":9,"chargeable_value":S.time,"unrated_hours":0}}
async def handle(route):
    r=route.request; u=r.url
    if "supabase.co" not in u or "/auth/" in u: return await route.continue_()
    path=urlparse(u).path; m=r.method; tail=path.split("/v1/")[-1]
    js=lambda body,status=200: route.fulfill(status=status, content_type="application/json", body=json.dumps(body))
    if m=="GET":
        if tail=="projects" and "status=neq.archived" in u and "select=id%2Creference%2Cname" in u: return await js([{"id":P,"reference":"ZZ-26-0001","name":"ZZ York Central"}])
        if tail=="project_fee_agreements": return await js([{"project_id":P}] if S.agreement else [])
        if tail=="fee_variations": return await js(list(reversed(S.vars)))
        if tail=="fee_variation_events": return await js([{"id":"1","action":"created","detail":{},"occurred_at":"2026-12-20T09:00:00+00:00"}])
        if tail=="fee_charges": return await js(S.charges)
        if tail=="invoice_draft_charges": return await js([{"charge_id":c,"invoice_drafts":d} for c,d in S.on_draft.items()])
        if tail=="project_appointments" and "select=id%2Ctitle" in u: return await js([])
        if tail=="project_records" and "module_id=eq.change_control" in u and "select=id%2Creference%2Ctitle" in u: return await js([])
        return await route.continue_()
    if m=="HEAD": return await route.continue_()
    body=None
    try: body=r.post_data_json
    except Exception: pass
    name=tail.replace("rpc/","")
    if name=="fee_position": return await js(([position()] if S.agreement else []) if not (body or {}).get("_project") else [position()])
    if not tail.startswith("rpc/"): S.blocked.append((m,tail)); return await route.abort()
    if name not in WRITES: return await route.continue_()
    S.calls.append((name,body)); d=body.get("_data") or {}
    if name=="set_fee_agreement":
        S.agreement={**d,"version":(S.agreement or {}).get("version",0)+1}
        if not [v for v in S.vars if v["status"]=="approved"]: S.fee=d["original_fee"]; S.hours=d["original_hours"]
        return await js(S.agreement["version"])
    if name=="save_fee_variation":
        ex=[v for v in S.vars if v["request_id"]==body["_request_id"]]
        if ex: return await js({"id":ex[0]["id"],"reference":ex[0]["reference"],"version":ex[0]["version"],"repeat":True})
        v={"id":str(uuid.uuid4()),"request_id":body["_request_id"],"reference":f"VAR-{9001+len(S.vars)}","status":"draft","submitted_on":None,"submitted_to":"","decided_on":None,"authoriser":"","evidence_reference":"","decision_note":"",
           "approved_price":None,"approved_hours":None,"version":1,"created_at":"2026-12-20T09:00:00+00:00",**d}
        S.vars.append(v); return await js({"id":v["id"],"reference":v["reference"],"version":1,"repeat":False})
    if name=="move_fee_variation":
        v=next(x for x in S.vars if x["id"]==body["_variation"]); a=body["_action"]
        if a=="approve" and v["status"]=="approved" and v.get("rq")==body["_request_id"]: return await js({"repeat":True})
        if v["version"]!=body["_expected_version"]: return await js({"message":"STALE_RECORD: changed by someone else","code":"P0001"},400)
        if a=="submit": v.update(status="submitted",submitted_on=d["on"],submitted_to=d["submitted_to"])
        elif a=="approve":
            if len(d.get("evidence_reference",""))<2: return await js({"message":"VARIATION_EVIDENCE: x","code":"P0001"},400)
            v.update(status="approved",decided_on=d["on"],authoriser=d["authoriser"],evidence_reference=d["evidence_reference"],approved_price=v["price"],approved_hours=v["extra_hours"],rq=body["_request_id"])
            S.fee+=v["price"] or 0; S.hours+=v["extra_hours"] or 0
        v["version"]+=1; return await js({"repeat":False})
    if name=="save_fee_charge":
        S.charges.append({"id":str(uuid.uuid4()),"status":"planned","cancel_reason":"","achieved_on":None,"version":1,**d}); return await js(S.charges[-1]["id"])
    if name=="create_fee_charge_draft":
        did=str(uuid.uuid4())
        for c in body["_charge_ids"]: S.on_draft[c]={"id":did,"reference":"DRAFT-9100","status":"draft"}
        return await js({"id":did,"repeat":False})
    return await js({"message":"NOT_AUTHORISED: x","code":"P0001"},400)
def call(n): return [b for (x,b) in S.calls if x==n]
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(headless=True); ctx=await signed_in_context(b, viewport={"width":W,"height":1800 if W>500 else 900}, accept_downloads=True); page=await ctx.new_page()
        await page.route("**/*", handle)
        try:
            await page.goto(f"{B}/t/{T}/finance?view=fees")
            await expect(page.get_by_role("heading",name="Fees and variations",level=1)).to_be_visible(timeout=30000)
            await expect(page.get_by_role("region",name="Projects under fee management")).to_contain_text("No project is under fee management yet")
            passed("Finance shows Fees and variations, with nothing opted in")
            await page.get_by_label("Project",exact=True).select_option(P)
            panel=page.get_by_role("region",name="Fee management and variations")
            await expect(panel).to_contain_text("This project is not under fee management."); await expect(panel).to_contain_text("keeps its fee and budget hours as they are")
            assert not S.calls; passed("an untouched project stays as it was until someone opts in")
            await panel.get_by_role("button",name="Set up fee management").click(); dlg=page.get_by_role("dialog")
            await dlg.get_by_role("button",name="Turn on fee management").click(); await expect(dlg).to_contain_text("Choose how the fee is charged.")
            await dlg.get_by_label("How the fee is charged").select_option("capped"); await dlg.get_by_label("Original agreed fee (£, ex VAT)").fill("")
            await dlg.get_by_role("button",name="Turn on fee management").click(); await expect(dlg).to_contain_text("This fee basis needs the agreed fee.")
            await dlg.get_by_label("How the fee is charged").select_option("day"); await expect(dlg.get_by_label("Hours in a day")).to_be_visible(); await expect(dlg.get_by_label("Agreed day rate (£)")).to_be_visible()
            await dlg.get_by_label("How the fee is charged").select_option("retainer"); await expect(dlg.get_by_label("Monthly amount (£, ex VAT)")).to_be_visible()
            await dlg.get_by_label("How the fee is charged").select_option("capped"); assert not S.calls
            await dlg.get_by_label("Original agreed fee (£, ex VAT)").fill("500"); await dlg.get_by_label("Original budget hours").fill("100"); await dlg.get_by_label("Agreement or PO reference").fill("PO-1")
            await dlg.get_by_role("button",name="Turn on fee management").click(); await expect(dlg).to_be_hidden()
            c=call("set_fee_agreement")[0]; assert c["_expected_version"] is None and c["_data"]["basis"]=="capped" and c["_data"]["original_fee"]==500 and c["_data"]["original_hours"]==100 and c["_project"]==P, c
            passed("fee basis form: each basis asks for what it needs, nothing saved until valid, then one save")
            fee=panel.get_by_role("group",name="Fee") if False else panel.locator("dl[aria-label='Fee']")
            for x in ["Capped fee","Close to the fee","Ref PO-1"]: await expect(panel).to_contain_text(x)
            for x in ["Original fee","£500.00","Revised fee","100 h","On invoice drafts, ex VAT","£450.00","Fee left to invoice","£50.00","Approved hours used","9 h"]: await expect(fee).to_contain_text(x)
            await expect(panel.get_by_role("list",name="Fee warnings")).to_contain_text("£50.00 of the agreed fee is left to invoice")
            await expect(page.get_by_role("region",name="Projects under fee management")).to_contain_text("ZZ-26-0001 ZZ York Central")
            passed("position: original, revised, drafted, remaining, hours used, cap status and warning")
            await panel.get_by_role("button",name="New request").click(); dlg=page.get_by_role("dialog")
            await dlg.get_by_role("button",name="Create request").click(); await expect(dlg).to_contain_text("Give the request a short title.")
            await dlg.get_by_label("What is being asked for").fill("Extra survey"); await dlg.get_by_label("Request or instruction details").fill("Second survey of the north yard.")
            await dlg.get_by_label("Quoted price (£, ex VAT)").fill("400"); await dlg.get_by_label("Extra hours").fill("5"); await dlg.get_by_label("Programme effect (days)").fill("5")
            await dlg.get_by_role("button",name="Create request").click(); await expect(dlg).to_be_hidden()
            row=panel.get_by_role("listitem").filter(has_text="VAR-9001"); await expect(row).to_contain_text("Being prepared"); await expect(row).to_contain_text("+£400.00")
            await expect(fee).to_contain_text("Pending, not approved"); await expect(fee).to_contain_text("Exposure only; not part of the fee"); await expect(fee).not_to_contain_text("£900.00")
            assert len(call("save_fee_variation"))==1 and call("save_fee_variation")[0]["_data"]["price"]==400
            passed("a new request gets a reference and shows as pending exposure; the fee is unchanged")
            async with page.expect_download() as dl: await row.get_by_role("button",name="Quotation PDF").click()
            d=await dl.value; assert d.suggested_filename=="VAR-9001-quotation.pdf"; txt="\n".join(pg.extract_text() for pg in PdfReader(io.BytesIO(open(await d.path(),"rb").read())).pages)
            for x in ["VAR-9001","Extra survey","£400.00","Price, excluding VAT","ZZ Acme Developments","not an instruction to proceed"]: assert x in txt, x
            for x in ["5 hours","£500.00","£450.00","budget"]: assert x not in txt, x
            passed("quotation PDF: request, price ex VAT and programme effect only; no hours, fee, or billing figures")
            await row.get_by_role("button",name="Record as sent").click(); dlg=page.get_by_role("dialog"); await dlg.get_by_label("Sent to").fill("J Client")
            await dlg.get_by_role("button",name="Record as sent").click(); await expect(dlg).to_be_hidden(); await expect(row).to_contain_text("Sent, awaiting decision"); await expect(row).to_contain_text("The fee is unchanged until an approval is recorded")
            await expect(row.get_by_role("button",name="Edit")).to_have_count(0)
            await row.get_by_role("button",name="Record approval").click(); dlg=page.get_by_role("dialog")
            await expect(dlg).to_contain_text("£500.00"); await expect(dlg).to_contain_text("£900.00"); await expect(dlg).to_contain_text("105 h")
            await dlg.get_by_role("button",name="Record approval").click(); await expect(dlg).to_contain_text("Say who authorised it."); await expect(dlg).to_contain_text("Give the reference of their instruction")
            await dlg.get_by_label("Authorised by (name and role)").fill("J Client, Director"); await dlg.get_by_label("Evidence reference").fill("EMAIL-1")
            await dlg.get_by_role("button",name="Record approval").click(); await expect(page.get_by_text("Tick the confirmation to record the approval.")).to_be_visible()
            assert not [c for c in call("move_fee_variation") if c["_action"]=="approve"]
            await dlg.get_by_role("checkbox").check(); await dlg.get_by_role("button",name="Record approval").click(); await expect(dlg).to_be_hidden()
            ap=[c for c in call("move_fee_variation") if c["_action"]=="approve"]; assert len(ap)==1 and ap[0]["_request_id"] and ap[0]["_data"]["authoriser"]=="J Client, Director" and ap[0]["_data"]["evidence_reference"]=="EMAIL-1" and ap[0]["_expected_version"]==2, ap
            await expect(row).to_contain_text("Approved"); await expect(row).to_contain_text("Authorised by J Client, Director"); await expect(row).to_contain_text("reference EMAIL-1")
            for x in ["£900.00","+£400.00","105 h","Fee left to invoice","£450.00"]: await expect(fee).to_contain_text(x)
            await expect(fee).to_contain_text("Original fee"); await expect(panel).to_contain_text("Within the fee"); await expect(row.get_by_role("button",name="Record approval")).to_have_count(0)
            passed("approval needs authoriser, date, evidence and a tick; one approval moves the fee to £900 and hours to 105, original kept")
            await panel.get_by_role("button",name="Add charge").click(); dlg=page.get_by_role("dialog")
            await dlg.get_by_label("Description on the invoice").fill("Extra survey, fixed price"); await dlg.get_by_label("Amount (£, ex VAT)").fill("400")
            await dlg.get_by_role("button",name="Add charge").click(); await expect(dlg).to_be_hidden()
            assert call("save_fee_charge")[0]["_data"]["variation_id"]==S.vars[0]["id"] and call("save_fee_charge")[0]["_data"]["kind"]=="instalment"
            ch=panel.get_by_role("listitem").filter(has_text="Extra survey, fixed price"); await expect(ch).to_contain_text("Ready to draft")
            await expect(panel.get_by_role("button",name="Draft invoice for selected")).to_be_disabled(); await ch.get_by_role("checkbox").check()
            await panel.get_by_role("button",name="Draft invoice for selected (£400.00)").click(); dlg=page.get_by_role("dialog")
            await expect(dlg).to_contain_text("It is not an invoice yet"); await expect(dlg).to_contain_text("Not stated"); await dlg.get_by_label("VAT",exact=True).select_option("20")
            for x in ["£400.00","£80.00","£480.00"]: await expect(dlg).to_contain_text(x)
            await dlg.get_by_role("button",name="Create internal draft").click(); await expect(dlg).to_be_hidden()
            cd=call("create_fee_charge_draft")[0]; assert cd["_expected_value"]==400 and cd["_vat_rate"]==20 and len(cd["_charge_ids"])==1 and cd["_request_id"], cd
            await expect(ch).to_contain_text("On an invoice draft"); await expect(ch.get_by_role("link",name="DRAFT-9100")).to_be_visible(); await expect(ch.get_by_role("checkbox")).to_have_count(0)
            await expect(panel.get_by_role("link",name="Open it in Invoice preparation")).to_be_visible(); await expect(fee).to_contain_text("£850.00")
            passed("agreed charge for the approved variation: drafted once at £400 + 20% VAT, then locked to its draft and counted against the fee")
            sw=await page.evaluate("document.scrollingElement.scrollWidth - window.innerWidth"); assert sw<=1, sw; passed(f"no sideways scroll at {W}px")
            await page.goto(f"{B}/t/{T}/projects/{P}")
            pp=page.get_by_role("region",name="Fee management and variations"); await expect(pp).to_be_visible(timeout=30000)
            await expect(pp).to_contain_text("Capped fee"); await expect(pp.get_by_role("listitem").filter(has_text="VAR-9001")).to_contain_text("Approved")
            await expect(page.get_by_role("region",name="Fee and budget hours")).to_contain_text("under fee management"); await expect(page.get_by_role("region",name="Fee and budget hours").get_by_role("button",name="Edit")).to_have_count(0)
            passed("the project page shows the same fee panel, and direct fee editing is withdrawn")
            assert not S.blocked, S.blocked; passed("nothing else tried to save")
        except Exception as e:
            print("FAIL",repr(e)[:1500]); print((await page.locator("body").aria_snapshot())[:6000])
        print(f"RESULT {ok} passed at {W}px"); await b.close()
asyncio.run(main())
