import asyncio, sys, json, re, uuid
from urllib.parse import urlparse
from playwright.async_api import async_playwright, expect
from lovable_playwright_defaults import signed_in_context
W=int(sys.argv[1]) if len(sys.argv)>1 else 1280
T="9dc6a64c-5c2c-4b23-885c-a1fed0adc2a7"; B="http://localhost:8080"
ok=0
def passed(m):
    global ok; ok+=1; print("PASS",m)
FORM={"entity":{"invoiced_name":"ZZ Northgate Ltd","trading_name":"","parent_company":"","company_number":"87654321","registered_address":"1 High Street","trading_same":True,"trading_address":"","vat_number":"","supplier_ref":"","website":"https://zz.test"},
 "contacts":[{"roles":["primary","signer"],"name":"Pat Lee","role":"Director","email":"pat@zz-northgate.test","phone":""}],
 "project":{"name":"ZZ Station tender","client_ref":"","location":"York","postcode":"","description":"","end_client":"","main_contractor":"","sector":"RAI","value":"","stage":"","contract_form":"","contract_option":"","start_date":"2027-02-01","start_tbc":False,"finish_date":"","finish_tbc":True,"tender_deadline":"","software":"","services":["TND"],"scope_request":"Tender planning support","deliverables":"","milestones":"","resources":"","site":"","reporting":""},
 "commercial":{"po_required":"pending","po_number":"","po_due":"","po_on_invoices":True,"payment_terms_days":14,"invoice_frequency":"","invoice_cutoff":"","invoice_portal":"","invoice_emails":"","timesheet_evidence":"","expenses_evidence":"","special_instructions":"","supplier_setup":"","terms":"erc","terms_note":""},
 "declaration":{"name":"Pat Lee","role":"Director","date":"2026-12-20","accurate":True,"authorised":True,"privacy":True}}
class Mock:
    def __init__(s): s.rows=[]; s.calls=[]; s.blocked=[]; s.matches=[]; s.tokens=[]
    def row(s,**k):
        r={"id":str(uuid.uuid4()),"kind":"prospect","client_id":None,"invitee_name":"Pat Lee","invitee_company":"ZZ Northgate Ltd","invitee_email":"pat@zz-northgate.test","expires_at":"2027-01-03T12:00:00+00:00","status":"invited","submission":None,"submission_no":0,"submitted_at":None,"correction_note":"","revoke_reason":"","result_client_id":None,"result_opportunity_id":None,"approved_at":None,"created_at":"2026-12-20T12:00:00+00:00","version":1,**k}
        s.rows.insert(0,r); return r
    def link(s,i):
        t=uuid.uuid4().hex+uuid.uuid4().hex; s.tokens.append(t); return {"id":i,"token":t,"expires_at":"2027-01-03T12:00:00+00:00"}
    async def handle(s, route):
        r=route.request; u=r.url
        if "supabase.co" not in u or "/auth/" in u: return await route.continue_()
        path=urlparse(u).path; m=r.method; tail=path.split("/v1/")[-1]
        js=lambda body,status=200: route.fulfill(status=status, content_type="application/json", body=json.dumps(body))
        if m=="GET" and tail=="client_onboardings": return await js(s.rows)
        if m=="GET" and tail=="client_onboarding_events": return await js([{"id":"e1","action":"created","occurred_at":"2026-12-20T12:00:00+00:00","detail":{}},{"id":"e2","action":"submitted","occurred_at":"2026-12-20T12:30:00+00:00","detail":{}}])
        if m=="GET" or m=="HEAD": return await route.continue_()
        body=None
        try: body=r.post_data_json
        except Exception: pass
        name=tail.replace("rpc/","")
        find=lambda: next(x for x in s.rows if x["id"]==body["_onboarding"])
        if name=="create_client_onboarding":
            s.calls.append((name,body)); o=s.row(kind=body["_kind"],client_id=body.get("_client"),invitee_name=body["_name"],invitee_company=body["_company"],invitee_email=body["_email"]); return await js(s.link(o["id"]))
        if name=="issue_onboarding_link": s.calls.append((name,body)); o=find(); o["version"]+=1; return await js(s.link(o["id"]))
        if name=="revoke_client_onboarding": s.calls.append((name,body)); o=find(); o.update(status="revoked",revoke_reason=body["_reason"]); return await js(None,204)
        if name=="return_client_onboarding": s.calls.append((name,body)); o=find(); o.update(status="corrections",correction_note=body["_note"]); return await js(s.link(o["id"]))
        if name=="client_onboarding_matches": return await js(s.matches)
        if name=="approve_client_onboarding":
            s.calls.append((name,body)); o=find()
            if o["status"]=="approved": return await js({"code":"P0001","message":"ONBOARD_DONE: this form has already been approved","details":None,"hint":None},400)
            o.update(status="approved",approved_at="2026-12-20T13:00:00+00:00"); return await js({"client_id":str(uuid.uuid4()),"client_created":True,"opportunity_id":str(uuid.uuid4()),"contacts_added":1,"contacts_existing":0,"fields_applied":[]})
        if m in("POST","PATCH","DELETE","PUT") and (("/rest/v1/" in path and "/rpc/" not in path) or re.search(r"rpc/(save_|log_|set_|confirm_|finalise_|reserve_|complete_|submit_|record_|add_|remove_|assign_|register_|decide_|move_|create_|revoke_|approve_|return_|issue_)",tail)):
            s.blocked.append((m,tail)); return await route.abort()
        return await route.continue_()
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(headless=True); ctx=await signed_in_context(b, viewport={"width":W,"height":1800 if W>500 else 900}, accept_downloads=True); page=await ctx.new_page()
        mk=Mock(); await page.route("**/*", mk.handle)
        page.on("pageerror", lambda e: print("PAGEERROR", str(e)[:400]))
        try:
            for path,where in [("overview","My Business"),("opportunities","Opportunities"),("clients","Clients")]:
                await page.goto(f"{B}/t/{T}/{path}")
                l=page.get_by_role("main").get_by_role("link",name="Client onboarding"); await expect(l).to_be_visible(timeout=25000)
            await l.click(); await expect(page.get_by_role("heading",name="Client onboarding",level=1)).to_be_visible(timeout=20000); passed("reachable from My Business, Opportunities and Clients")
            await expect(page.get_by_text("No onboarding has been started yet.")).to_be_visible()
            await page.get_by_role("button",name="Start onboarding").click()
            d=page.get_by_role("dialog",name="Start onboarding")
            await d.get_by_label("Person's name").fill("Pat Lee"); await d.get_by_label("Email").fill("pat@")
            await d.get_by_role("button",name="Make the link").click()
            await expect(d.get_by_role("alert")).to_contain_text("Enter their company."); await d.get_by_label("Company").fill("ZZ Northgate Ltd")
            await d.get_by_role("button",name="Make the link").click(); await expect(d.get_by_role("alert")).to_contain_text("complete email address"); assert not mk.calls; passed("a prospect needs only name, company and a complete email; nothing is saved until then")
            await d.get_by_label("Email").fill("pat@zz-northgate.test"); await d.get_by_role("button",name="Make the link").click()
            ld=page.get_by_role("dialog",name="Share this link with Pat Lee"); await expect(ld).to_be_visible(timeout=10000)
            c=mk.calls[-1][1]; assert c["_kind"]=="prospect" and "_client" not in c and c["_tenant"]==T and c["_days"]==14, c
            tok=mk.tokens[-1]; await expect(ld.get_by_label("Personal onboarding link")).to_have_value(f"{B}/onboarding/{tok}")
            href=await ld.get_by_role("link",name="Open an email draft").get_attribute("href"); assert href.startswith("mailto:pat%40zz-northgate.test?") and tok in href; passed("the link is shown once with copy and an email draft; nothing is sent")
            await ld.get_by_role("button",name="Done").click()
            li=page.get_by_role("list",name="Onboarding tracker").get_by_role("listitem").filter(has_text="ZZ Northgate Ltd")
            await expect(li).to_contain_text("Waiting for the client"); await expect(li).to_contain_text("link expires 03/01/2027")
            assert tok not in await page.content(); passed("the tracker shows the invitation and never the link again")
            await li.get_by_role("button",name="Make a new link").click()
            ld=page.get_by_role("dialog",name="Share this link with Pat Lee"); await expect(ld).to_be_visible(timeout=10000); assert mk.tokens[-1]!=tok and mk.calls[-1][0]=="issue_onboarding_link"; await ld.get_by_role("button",name="Done").click(); passed("a lost link is replaced by a new one")
            # the client submits (stand-in)
            o=mk.rows[0]; o.update(status="submitted",submission=FORM,submission_no=1,submitted_at="2026-12-20T12:30:00+00:00",version=3)
            mk.matches=[{"id":str(uuid.uuid4()),"name":"ZZ Northgate Limited","active":True,"verified":False,"reasons":["company_number","email"]}]
            await page.reload(); li=page.get_by_role("list",name="Onboarding tracker").get_by_role("listitem").filter(has_text="ZZ Northgate Ltd")
            await expect(li).to_contain_text("Submitted, to review",timeout=25000); await expect(page.get_by_text("1 form is waiting for your review.")).to_be_visible()
            await li.get_by_role("button",name="Review form").click()
            rd=page.get_by_role("dialog",name="ZZ Northgate Ltd"); await expect(rd.get_by_role("region",name="Project")).to_contain_text("ZZ Station tender",timeout=10000)
            await expect(rd.get_by_role("region",name="Project")).to_contain_text("Rail"); await expect(rd.get_by_role("region",name="Project")).to_contain_text("To be confirmed")
            await expect(rd.get_by_role("region",name="Contacts")).to_contain_text("Primary / project contact, Authorised signatory")
            await expect(rd.get_by_role("region",name="Purchase order, invoicing and terms")).to_contain_text("Required, but not raised yet"); await expect(rd.get_by_role("region",name="History")).to_contain_text("Form submitted by the client"); passed("the review shows the submitted answers and history")
            async with page.expect_download() as dl: await rd.get_by_role("button",name="Download as PDF").click()
            f=await dl.value; assert f.suggested_filename=="ZZ-Northgate-Ltd-onboarding-form-submission-1.pdf"; data=open(await f.path(),"rb").read(); assert data[:5]==b"%PDF-" and len(data)>1500; passed("the submitted form downloads as a PDF")
            await expect(rd.get_by_text("Possible duplicate found")).to_be_visible(); await expect(rd.get_by_text("ZZ Northgate Limited: same company number, a contact with the same email")).to_be_visible()
            await rd.get_by_role("button",name="Approve",exact=True).click(); await expect(rd.get_by_role("alert")).to_contain_text("An existing client looks like this company")
            await rd.get_by_label("I have checked: this is a different company").click(); await rd.get_by_role("button",name="Approve",exact=True).click()
            await expect(rd.get_by_role("alert")).to_contain_text("Tick the box to confirm"); assert not [x for x in mk.calls if x[0]=="approve_client_onboarding"]; passed("approval is held until the duplicate is dealt with and the review is confirmed")
            await expect(rd.get_by_label("Opportunity title")).to_have_value("ZZ Station tender")
            await rd.get_by_label("I have reviewed this form and want to approve it.").click(); await rd.get_by_role("button",name="Approve",exact=True).click()
            await expect(rd.get_by_text("Approved. A new client was created, 1 contact was added, and an opportunity was created")).to_be_visible(timeout=10000)
            a=[x for x in mk.calls if x[0]=="approve_client_onboarding"]; assert len(a)==1; a=a[0][1]
            assert a["_expected_version"]==3 and a["_confirmed"] is True and a["_decision"]=={"create_opportunity":True,"opportunity_title":"ZZ Station tender","client_name":"ZZ Northgate Ltd","accept_duplicates":True}, a
            href=await rd.get_by_role("link",name="Create proposal").get_attribute("href"); assert re.search(r"/opportunities/[0-9a-f-]{36}/proposal$",href); passed("approval is sent once with the reviewer's choices and leads to the proposal generator")
            await rd.get_by_role("button",name="Close").first.click()
            await expect(li).to_contain_text("Approved",timeout=10000); await expect(li.get_by_role("button",name="Review form")).to_have_count(0); passed("an approved form can't be approved again")
            # corrections on a second submitted form
            o2=mk.row(invitee_company="ZZ Second Co",status="submitted",submission={**FORM,"entity":{**FORM["entity"],"invoiced_name":"ZZ Second Co"}},submission_no=1,submitted_at="2026-12-20T12:40:00+00:00",version=2); mk.matches=[]
            await page.reload(); li2=page.get_by_role("list",name="Onboarding tracker").get_by_role("listitem").filter(has_text="ZZ Second Co")
            await li2.get_by_role("button",name="Review form").click(timeout=25000); rd=page.get_by_role("dialog",name="ZZ Second Co")
            await expect(rd.get_by_text("No existing client matches")).to_be_visible(timeout=10000)
            await rd.get_by_role("button",name="Request corrections").click(); await rd.get_by_role("button",name="Send back and make a new link").click()
            await expect(rd.get_by_role("alert")).to_contain_text("Say what needs correcting."); await rd.get_by_label("What needs correcting?").fill("Please add the VAT number.")
            await rd.get_by_role("button",name="Send back and make a new link").click()
            ld=page.get_by_role("dialog",name="Share this link with Pat Lee"); await expect(ld).to_be_visible(timeout=10000)
            c=mk.calls[-1]; assert c[0]=="return_client_onboarding" and c[1]["_note"]=="Please add the VAT number." and c[1]["_expected_version"]==2; await ld.get_by_role("button",name="Done").click()
            await expect(li2).to_contain_text("Corrections requested"); await expect(li2).to_contain_text("Asked to correct: Please add the VAT number."); passed("corrections go back with a note and a fresh single-use link")
            await li2.get_by_role("button",name="Withdraw").click(); wd=page.get_by_role("dialog",name="Withdraw this onboarding?")
            await wd.get_by_role("button",name="Withdraw").click(); await expect(wd.get_by_role("alert")).to_contain_text("Say why")
            await wd.get_by_label("Reason").fill("Sent to the wrong person"); await wd.get_by_role("button",name="Withdraw").click()
            await expect(li2).to_contain_text("Withdrawn: Sent to the wrong person",timeout=10000); await expect(li2.get_by_role("button",name="Make a new link")).to_have_count(0); passed("withdrawing needs a reason and closes the link")
            ov=await page.evaluate("document.documentElement.scrollWidth - window.innerWidth"); assert ov<=1, ov; passed(f"no sideways scrolling at {W}px")
            assert not mk.blocked, mk.blocked; passed("no unexpected write was attempted")
        except Exception as e:
            print("FAIL", str(e)[:700]); print((await page.locator("body").aria_snapshot())[-700:])
        print(f"width {W}: {ok} passed")
        await b.close()
asyncio.run(main())
