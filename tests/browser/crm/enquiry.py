"""Enquiries, proposals, references and onboarding approval: fully mocked page checks.
Every data request is answered from the made-up records below (see ../strict.py); nothing is read from or written to the
database, and the handler is installed before the first page is opened.
Run: python3 tests/browser/crm/enquiry.py [width] (1280 by default, 390 for a phone)."""
import asyncio, sys, os, re, json, copy
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from playwright.async_api import async_playwright, expect
from strict import isolated_context as signed_in_context
from strict import Strict, Refuse, refusal, T, B, U
W=int(sys.argv[1]) if len(sys.argv)>1 else 1280
ok=0
def passed(m):
    global ok; ok+=1; print("PASS",m)
E1=U(11); C1,C2=U(21),U(22); K1=U(31); P2=U(41); O2,O3,O4=U(52),U(53),U(54); N1=U(61); A1,A2=U(71),U(72)
PEOPLE=[{"id":E1,"full_name":"ZZ Alex Owner","job_title":"ZZ Director","email":None,"active":True,"user_id":U(91),"version":1}]
CLIENT=lambda i,name:{"id":i,"tenant_id":T,"name":name,"contact_name":"","contact_email":None,"active":True,"version":1,"profile":{},"group_id":None,"client_reference":None,"display_reference":"ZZ-CLI","verified_at":None,"verification_source":None}
OPP=lambda i,title,stage,c,**k:{"id":i,"client_id":c,"contact_id":None,"owner_employee_id":E1,"title":title,"scope":"","stage":stage,"submission_deadline":None,"decision_date":None,"delivery_start":None,"delivery_end":None,"fee":None,"estimated_hours":None,"win_probability":None,"next_action":"","next_action_date":None,"close_reason":"","closed_on":None,"project_id":None,"final_fee":None,"final_budget_hours":None,"version":1,"created_at":"2026-11-01T09:00:00+00:00","reference":None,**k}
FORM={"entity":{"invoiced_name":"ZZ Northgate Ltd","trading_name":"","parent_company":"","company_number":"87654321","registered_address":"1 High Street","trading_same":True,"trading_address":"","vat_number":"","supplier_ref":"","website":"https://zz.test"},
 "contacts":[{"roles":["primary","signer"],"name":"Pat Lee","role":"Director","email":"pat@zz-northgate.test","phone":""}],
 "project":{"name":"ZZ Station tender","client_ref":"","location":"York","postcode":"","description":"","end_client":"","main_contractor":"","sector":"RAI","value":"","stage":"","contract_form":"","contract_option":"","start_date":"2027-02-01","start_tbc":False,"finish_date":"","finish_tbc":True,"tender_deadline":"","software":"","services":["TND"],"scope_request":"Tender planning support","deliverables":"","milestones":"","resources":"","site":"","reporting":""},
 "commercial":{"po_required":"pending","po_number":"","po_due":"","po_on_invoices":True,"payment_terms_days":14,"invoice_frequency":"","invoice_cutoff":"","invoice_portal":"","invoice_emails":"","timesheet_evidence":"","expenses_evidence":"","special_instructions":"","supplier_setup":"","terms":"erc","terms_note":""},
 "declaration":{"name":"Pat Lee","role":"Director","date":"2026-12-20","accurate":True,"authorised":True,"privacy":True}}
ONB=lambda i,company:{"id":i,"kind":"commission","client_id":C1,"invitee_name":"Pat Lee","invitee_company":company,"invitee_email":"pat@zz-northgate.test","expires_at":"2027-01-03T12:00:00+00:00","status":"submitted","submission":FORM,"submission_no":1,"submitted_at":"2026-12-20T12:30:00+00:00","correction_note":"","revoke_reason":"","result_client_id":None,"result_opportunity_id":None,"approved_at":None,"created_at":"2026-12-20T12:00:00+00:00","version":2}

def world():
    mk=Strict()
    mk.clients=[CLIENT(C1,"ZZ Harbour Homes"),CLIENT(C2,"ZZ Quay Estates")]; mk.contacts=[]; mk.drafts={}; mk.next=9002; mk.fail={}
    mk.opps=[OPP(O2,"ZZ Dock road tender","pricing",C2,reference="ZZT-26-9001-RES-TND"),OPP(O3,"ZZ Canal wharf bid","lost",C1,close_reason="ZZ Price",closed_on="2026-03-03"),
             OPP(O4,"ZZ Old mill enquiry","won",C2,project_id=P2,closed_on="2025-06-01",final_fee=1000,final_budget_hours=10)]
    mk.projects=[{"id":P2,"reference":"ZZ-LEGACY-7","name":"ZZ Old mill programme","client_id":C2,"project_manager_id":None,"status":"archived","start_date":"2025-06-05","planned_finish_date":"2025-12-19","scope":"","version":1,"number_id":None,"sector_code":None,"service_code":None}]
    mk.numbers=[{"id":N1,"number":300,"year2":24,"sector":"RES","service":"ADV","reference":"ZZT-24-0300-RES-ADV","source":"historic","title":"ZZ earlier tender","note":"","project_id":None,"opportunity_id":None,"created_at":"2026-12-01T09:00:00+00:00"}]
    mk.onb=[ONB(A1,"ZZ Northgate Ltd"),ONB(A2,"ZZ Second Co")]
    def fail(key):
        if key in mk.fail: raise Refuse(mk.fail[key])
    mk.tables.update({
        "employees":lambda q,u:({**PEOPLE[0],"user_id":q["user_id"][0][3:]} if "user_id" in q else PEOPLE),
        "clients":lambda q,u:mk.clients, "opportunities":lambda q,u:mk.opps, "projects":lambda q,u:mk.projects,
        "client_contacts":lambda q,u:[c for c in mk.contacts if "client_id" not in q or c["client_id"]==q["client_id"][0][3:]],
        "project_numbering_settings":lambda q,u:{"reserved_through":559,"next_number":mk.next,"confirmed_at":"2026-12-01T09:00:00Z" if mk.next else None,"version":2},
        "project_numbers":lambda q,u:mk.numbers, "client_onboardings":lambda q,u:mk.onb,
        "client_onboarding_events":lambda q,u:[{"id":"e1","action":"created","occurred_at":"2026-12-20T12:00:00+00:00","detail":{}},{"id":"e2","action":"submitted","occurred_at":"2026-12-20T12:30:00+00:00","detail":{}}],
        "opportunity_proposals":lambda q,u:(mk.drafts.get(q["opportunity_id"][0][3:]) if "opportunity_id" in q and q["opportunity_id"][0].startswith("eq.") else [{"opportunity_id":k} for k in mk.drafts]),
    })
    def add_client(b):
        fail("clients"); row={**CLIENT(U(200+len(mk.clients)),b["name"])}; mk.clients.append(row); return row
    def add_contact(b):
        row={"id":U(300+len(mk.contacts)),"tenant_id":T,"active":True,"version":1,"position":"","telephone":"","division":"","roles":[],**b}; mk.contacts.append(row); return row
    mk.posts.update({"clients":add_client,"client_contacts":add_contact})
    def receive(b):
        fail("receive_enquiry"); assert b["_tenant"]==T
        ref=f"ZZT-26-{mk.next}-{b['_sector']}-{b['_service']}" if not b.get("_number") else next(n["reference"] for n in mk.numbers if n["id"]==b["_number"])
        if not b.get("_number"): mk.next+=1
        o={**OPP(U(400+len(mk.opps)),"","enquiry",None,owner_employee_id=None),**b["_data"]}; o.update(reference=ref,version=2,created_at="2026-12-22T10:00:00+00:00"); mk.opps.insert(0,o)
        return {"id":o["id"],"reference":ref}
    def reserve(b):
        fail("reserve_opportunity_number"); o=next(x for x in mk.opps if x["id"]==b["_opportunity"]); assert b["_expected_version"]==o["version"]
        ref=f"ZZT-26-{mk.next}-{b['_sector']}-{b['_service']}"; mk.next+=1; o.update(reference=ref,version=o["version"]+1); return ref
    def approve(b):
        o=next(x for x in mk.onb if x["id"]==b["_onboarding"]); d=b["_decision"]; oid=U(500+len(mk.opps)) if d["create_opportunity"] else None; ref=None
        if oid: ref=f"ZZT-26-{mk.next}-{d['sector']}-{d['service']}"; mk.next+=1
        o.update(status="approved",approved_at="2026-12-22T13:00:00+00:00",result_client_id=C1,result_opportunity_id=oid,version=o["version"]+1)
        return {"client_id":C1,"client_created":False,"opportunity_id":oid,"reference":ref,"contacts_added":1,"contacts_existing":0,"fields_applied":[]}
    def draft(b):
        oid=b["_opportunity"]; cur=mk.drafts.get(oid)
        if (cur["version"] if cur else None)!=b.get("_expected_version"): raise Refuse(refusal("STALE_RECORD","changed by someone else"))
        v=(cur["version"] if cur else 0)+1; mk.drafts[oid]={"content":b["_content"],"version":v,"updated_at":"2026-12-22T10:05:00+00:00","resume_step":b.get("_step",0),"opportunity_id":oid}; return v
    mk.rpcs.update({"receive_enquiry":receive,"reserve_opportunity_number":reserve,"approve_client_onboarding":approve,"save_proposal_draft":draft,"client_onboarding_matches":lambda b:[],
        "my_project_client_names":lambda b:[{"project_id":P2,"client_name":"ZZ Quay Estates"}],"approval_summary":lambda b:{"approver":True,"admin":mk.role=="owner_admin","time_on":True,"timesheets":0,"leave":0},
        "training_matrix":lambda b:{"scope":"none","people":[],"records":[]},"employee_onboarding":lambda b:{"role":"none","plans":[],"mine":None}})
    return mk

async def pick(scope, label, value):
    await scope.get_by_label(label, exact=True).select_option(value)

async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(headless=True); ctx=await signed_in_context(b, viewport={"width":W,"height":1800 if W>500 else 900}, accept_downloads=True); page=await ctx.new_page()
        mk=world(); await page.route("**/*", mk.handle)   # before any page is opened
        page.on("pageerror", lambda e: print("PAGEERROR", str(e)[:400]))
        main_=page.get_by_role("main")
        try:
            # 1. A new enquiry with a brand-new client and contact: refusals explained, sector and service asked for, reference issued by the server step
            await page.goto(f"{B}/t/{T}/opportunities"); await main_.get_by_role("button",name="New Projects").click(timeout=60000)
            d=page.get_by_role("dialog",name="New Enquiry"); await expect(d.get_by_role("button",name="New Contact")).to_be_disabled()
            await d.get_by_role("button",name="New Client").click()
            mk.fail["clients"]={"code":"23505","message":'duplicate key value violates unique constraint "clients_tenant_name_idx"',"details":None,"hint":None}
            await d.get_by_label("Name").fill("ZZ Harbour Homes"); await d.get_by_role("button",name="Add Client").click()
            await expect(d.get_by_role("alert")).to_contain_text("A client with that name already exists."); mk.fail.clear()
            await d.get_by_label("Name").fill("ZZ Quick Client"); await d.get_by_role("button",name="Add Client").click()
            await expect(d.locator("#opp-client option:checked")).to_have_text("ZZ Quick Client", timeout=15000); cid=mk.clients[-1]["id"]
            await d.get_by_role("button",name="New Contact").click(); await d.get_by_label("Name").fill("ZZ New Contact"); await d.get_by_label("Email (Optional)").fill("bad@nowhere")
            await d.get_by_role("button",name="Add Contact").click(); await expect(d.get_by_role("alert")).to_contain_text("full email address"); assert not mk.called("client_contacts")
            await d.get_by_label("Email (Optional)").fill("zz@example.com"); await d.get_by_label("Email (Optional)").press("Enter")
            await expect(d.locator("#opp-contact option:checked")).to_have_text("ZZ New Contact", timeout=15000); kid=mk.contacts[-1]["id"]
            assert mk.called("client_contacts")[-1]["client_id"]==cid and not mk.called("receive_enquiry")
            passed("a new client and contact are added from the form; a duplicate name and a bad email are explained and nothing else is saved")
            add=d.get_by_role("button",name="Log Enquiry",exact=True)
            await add.click(); await expect(d.get_by_text("Give the opportunity a title.")).to_be_visible()
            await d.get_by_label("Title").fill("ZZ quick tender"); await add.click()
            await expect(d.get_by_text("Choose a sector.")).to_be_visible(); await expect(d.get_by_text("Choose a service.")).to_be_visible(); assert not mk.called("receive_enquiry")
            await pick(d,"Sector","RES"); await pick(d,"Service","TND"); await expect(d.get_by_text(re.compile(r"Reference preview: ZZT-\d\d-9002-RES-TND"))).to_be_visible()
            mk.fail["receive_enquiry"]=refusal("OPP_CONTACT","contact does not belong"); await add.click()
            await expect(page.get_by_text("That contact doesn't belong to this client.")).to_be_visible(timeout=15000); await expect(d).to_be_visible(); mk.fail.clear()
            await add.click(); await expect(page.get_by_role("dialog")).to_have_count(0,timeout=20000)
            sent=mk.called("receive_enquiry"); assert len(sent)==2 and sent[-1]["_sector"]=="RES" and sent[-1]["_service"]=="TND" and sent[-1]["_data"]["client_id"]==cid and sent[-1]["_data"]["contact_id"]==kid and "reference" not in sent[-1]["_data"] and sent[0]["_request_id"]==sent[1]["_request_id"], sent
            assert not mk.called("save_opportunity") and not [x for x in mk.refused if "save_opportunity" in x[1]]
            await expect(page.get_by_role("list",name="Opportunities").get_by_text("ZZ Quick Client")).to_be_visible(timeout=15000); new=mk.opps[0]["id"]
            passed("a new enquiry needs a title, sector and service, shows a refusal in plain words, retries with the same request, and is logged with its reference in one step")
            # 2. Proposal: chooser, prefilled editor, draft save, preview PDF made in the browser, resume
            await main_.get_by_role("button",name="Create Proposal").click(); ch=page.get_by_role("dialog")
            await expect(ch.get_by_role("link",name="Start proposal: ZZ Dock road tender")).to_be_visible(); await ch.get_by_role("link",name="Start proposal: ZZ quick tender").click()
            await expect(page).to_have_url(re.compile(f"/opportunities/{new}/proposal$"),timeout=20000)
            await expect(page.get_by_role("region",name="Opportunity")).to_contain_text("ZZ Quick Client · ZZ New Contact",timeout=30000); await expect(page.get_by_label("For The Attention Of (Optional)")).to_have_value("ZZ New Contact")
            # Every new proposal starts on the fee schedule: no manual fee lines and no separate tender steps to choose instead.
            sch=page.get_by_role("region",name="Fee schedule"); await expect(sch.get_by_role("listitem",name="Stage 0 – Contractual engagement and project set-up")).to_have_count(1)
            for gone in ["Add fee line","Use ERC tender planning steps","Go back to manual fee lines","Use the fee schedule (set-up, stages and total hours)"]: await expect(page.get_by_role("button",name=gone)).to_have_count(0)
            await expect(sch.get_by_label("Total Hours (Includes 2 Set-up Hours)")).to_have_value("2"); await expect(sch.get_by_label("Agreed Hourly Rate (£)")).to_have_value("0.00"); await expect(sch.get_by_label("Mileage (Pence Per Mile)")).to_have_value("55")
            await expect(sch.get_by_label("Invoices")).to_have_value("last_thursday"); await expect(page.get_by_label("VAT Rate (%)")).to_have_value("20")
            await page.get_by_label("Project Summary (Optional)").fill("ZZ tender programme and narrative")
            await page.get_by_role("button",name="Save Draft").click(); await expect(page.get_by_text("Draft saved. Nothing has been sent.")).to_be_visible(timeout=15000)
            await expect(page.get_by_role("button",name="Save Draft")).to_be_disabled(); assert len(mk.called("save_proposal_draft"))==1 and mk.called("save_proposal_draft")[0]["_opportunity"]==new
            c0=mk.called("save_proposal_draft")[0]["_content"]
            assert c0["lines"]==[{"description":"Stage 0 – Contractual engagement and project set-up","kind":"time","qty":200,"rate":0}] and c0["commission"]["terms"]["mileage_pence"]==55 and c0["commission"]["terms"]["invoice"]=="last_thursday" and c0["vat_rate"]==2000 and "tender" not in c0 and "_step" not in mk.called("save_proposal_draft")[0], c0
            await page.get_by_role("button",name="Preview Draft PDF").click(); dl=page.get_by_role("dialog"); await expect(dl).to_be_visible(timeout=30000)
            async with page.expect_download() as di: await dl.get_by_role("link",name="Download Draft PDF").click()
            f=await di.value; assert os.path.getsize(await f.path())>1000 and f.suggested_filename.lower().endswith(".pdf")
            await page.goto(f"{B}/t/{T}/opportunities"); await main_.get_by_role("button",name="Create Proposal").click(timeout=60000)
            await page.get_by_role("dialog").get_by_role("link",name="Resume draft: ZZ quick tender").click()
            await expect(page.get_by_label("Project Summary (Optional)")).to_have_value("ZZ tender programme and narrative",timeout=30000)
            passed("the proposal editor opens prefilled, saves a draft once, makes a preview PDF in the browser and resumes the saved draft")
            # 3. Register filters survive a refresh on the detail page; the return state is only ever register filters
            await page.goto(f"{B}/t/{T}/projects?show=unsuccessful&q=canal"); reg=page.get_by_role("list",name="Project Register",exact=True)
            await expect(reg.get_by_role("listitem")).to_have_count(1,timeout=60000)
            await reg.get_by_role("link",name="ZZ Canal wharf bid",exact=True).click(); await expect(page).to_have_url(re.compile(f"/opportunities/{O3}\\?from="),timeout=20000)
            await expect(page.get_by_role("heading",name="ZZ Canal wharf bid",level=1)).to_be_visible(timeout=30000)
            await page.reload(); await expect(page.get_by_role("heading",name="ZZ Canal wharf bid",level=1)).to_be_visible(timeout=60000)
            back=page.get_by_role("link",name="Back to Project Register"); href=await back.get_attribute("href"); assert "show=unsuccessful" in href and "q=canal" in href, href
            wf=page.get_by_role("region",name="Workflow"); assert "from=" in await wf.get_by_role("link",name="View Proposal Copies").get_attribute("href")
            await back.click(); await expect(page).to_have_url(re.compile(r"/projects\?(?=.*show=unsuccessful)(?=.*q=canal)"),timeout=20000); await expect(reg.get_by_role("listitem")).to_have_count(1)
            await page.goto(f"{B}/t/{T}/opportunities/{O3}?from="+"to%3D%2F%2Fevil.example%26show%3Dlive%26client%3Dnot-an-id"); await expect(back).to_be_visible(timeout=60000)
            href=await back.get_attribute("href"); assert "show=live" in href and "evil" not in href and "not-an-id" not in href and href.startswith(f"/t/{T}/projects"), href
            assert "evil" not in page.url
            await page.goto(f"{B}/t/{T}/projects?show=closed"); await expect(reg.get_by_role("listitem")).to_have_count(1,timeout=60000)
            await reg.get_by_role("link",name="ZZ Old mill programme",exact=True).click(); await expect(page).to_have_url(re.compile(f"/projects/{P2}\\?from="),timeout=20000)
            sec=page.get_by_role("navigation",name="ZZ-LEGACY-7"); await sec.get_by_role("button",name="Details").click(timeout=60000); await expect(page).to_have_url(re.compile(r"tab=details"))
            await page.reload(); await expect(sec.get_by_role("button",name="Details")).to_have_attribute("aria-current","page",timeout=60000)
            await back.click(); await expect(page).to_have_url(re.compile(r"/projects\?show=closed$"),timeout=20000)
            passed("register filters come back from an enquiry or a project section after a refresh; anything that is not a register filter is dropped")
            # 4. A closed enquiry takes its missing reference without being reopened; a won one takes its project's
            await page.goto(f"{B}/t/{T}/opportunities/{O3}"); await expect(wf).to_contain_text("can be assigned without reopening it",timeout=60000)
            await wf.get_by_role("button",name="Assign Reference").click(); d=page.get_by_role("dialog",name="Assign Reference"); await expect(d).to_contain_text("it is not reopened and its outcome does not change")
            await d.get_by_role("button",name="Assign Reference").click(); await expect(d.get_by_text("Choose a sector.")).to_be_visible(); assert not mk.called("reserve_opportunity_number")
            await pick(d,"Sector","COM"); await pick(d,"Service","ADV"); await d.get_by_role("button",name="Assign Reference").click(); await expect(page.get_by_role("dialog")).to_have_count(0,timeout=20000)
            r=mk.called("reserve_opportunity_number"); assert len(r)==1 and r[0]["_opportunity"]==O3 and r[0]["_expected_version"]==1 and r[0]["_sector"]=="COM" and r[0]["_service"]=="ADV" and not r[0].get("_number"), r
            await expect(page.get_by_role("heading",level=1)).to_contain_text("-COM-ADV · ZZ Canal wharf bid",timeout=20000); await expect(wf.get_by_role("button",name="Assign Reference")).to_have_count(0)
            await expect(wf.get_by_role("button",name="Reopen")).to_be_visible(); assert next(x for x in mk.opps if x["id"]==O3)["stage"]=="lost" and not [x for x in mk.refused if "stage" in x[1]]
            await page.goto(f"{B}/t/{T}/opportunities/{O4}"); await wf.get_by_role("button",name="Assign Reference").click(timeout=60000); d=page.get_by_role("dialog",name="Assign Reference")
            await expect(d).to_contain_text("takes exactly the reference its project already holds"); await expect(d.get_by_label("Sector",exact=True)).to_have_count(0)
            mk.fail["reserve_opportunity_number"]=refusal("NUMBERING_PROJECT_FIRST","give the project its registered reference first")
            await d.get_by_role("button",name="Assign Reference").click(); await expect(page.get_by_text("Give the project its registered reference in Settings > Project numbering first.")).to_be_visible(timeout=15000); mk.fail.clear()
            assert next(x for x in mk.opps if x["id"]==O4)["reference"] is None and mk.next==9004
            await page.keyboard.press("Escape")
            passed("a lost enquiry takes a reference without reopening or changing its outcome; a won enquiry asks for no codes and waits for its project's reference")
            # 5. Onboarding approval: the enquiry it creates is numbered in the same step; approving without one still works
            await page.goto(f"{B}/t/{T}/onboarding"); li=page.get_by_role("listitem").filter(has_text="ZZ Northgate Ltd"); await li.get_by_role("button",name="Review Form").click(timeout=60000)
            rd=page.get_by_role("dialog",name="ZZ Northgate Ltd"); await rd.get_by_label(re.compile("^Create a new enquiry for new work")).click(); grp=rd.get_by_role("group",name="Official Reference"); await expect(grp).to_be_visible(timeout=20000)
            await rd.get_by_label("I have reviewed this form and want to approve it.").click(); await rd.get_by_role("button",name="Approve",exact=True).click()
            await expect(rd.get_by_role("alert")).to_contain_text("Choose a sector and a service"); assert not mk.called("approve_client_onboarding")
            await pick(grp,"Sector","RAI"); await pick(grp,"Service","TND"); await expect(grp.get_by_text(re.compile(r"Reference preview: ZZT-\d\d-9004-RAI-TND"))).to_be_visible()
            await rd.get_by_role("button",name="Approve",exact=True).click(); await expect(rd.get_by_text(re.compile(r"an enquiry was created .*\(reference ZZT-26-9004-RAI-TND\)"))).to_be_visible(timeout=15000)
            a=mk.called("approve_client_onboarding"); assert len(a)==1 and a[0]["_decision"]["create_opportunity"] is True and a[0]["_decision"]["sector"]=="RAI" and a[0]["_decision"]["service"]=="TND" and "number_id" not in a[0]["_decision"], a
            await page.keyboard.press("Escape"); await expect(page.get_by_role("dialog")).to_have_count(0)
            mk.next=None; await page.reload()   # the next number is not confirmed
            li2=page.get_by_role("listitem").filter(has_text="ZZ Second Co"); await li2.get_by_role("button",name="Review Form").click(timeout=60000); rd=page.get_by_role("dialog",name="ZZ Second Co"); await rd.get_by_label(re.compile("^Create a new enquiry for new work")).click(); grp=rd.get_by_role("group",name="Official Reference")
            await expect(grp.get_by_role("status")).to_contain_text("No new number can be issued yet",timeout=20000); await expect(grp.get_by_label("Sector",exact=True)).to_have_count(0)
            await rd.get_by_label("I have reviewed this form and want to approve it.").click(); await rd.get_by_role("button",name="Approve",exact=True).click()
            await expect(rd.get_by_role("alert")).to_contain_text("No reference can be issued until the next project number is confirmed"); assert len(mk.called("approve_client_onboarding"))==1
            await rd.get_by_label(re.compile("^Create a new enquiry for new work")).click(); await expect(grp).to_have_count(0); await rd.get_by_role("button",name="Approve",exact=True).click()
            await expect(rd.get_by_text(re.compile("^Approved\\."))).to_be_visible(timeout=15000); a=mk.called("approve_client_onboarding")
            assert len(a)==2 and a[1]["_decision"]["create_opportunity"] is False and not {"sector","service","number_id"}&set(a[1]["_decision"]), a
            await expect(rd.get_by_role("link",name="Create Proposal")).to_have_count(0)
            passed("approving a form asks for the sector and service before creating an enquiry, shows its reference, and can still approve without creating one when no number can be issued")
            # 6. Not an Owner/Admin: no enquiry page and no enquiry is requested
            await page.keyboard.press("Escape"); mk.role="resource_manager"; mk.reads.clear()
            await page.goto(f"{B}/t/{T}/opportunities/{O3}"); await expect(main_.get_by_text("Enquiries Are For Owner/Admins")).to_be_visible(timeout=60000)
            assert "opportunities" not in mk.reads and "client_onboardings" not in mk.reads, mk.reads
            passed("a manager with commercial access gets no enquiry page and no enquiry is requested")
        except Exception as e:
            print("FAIL", str(e).split("Call log")[0][:700]); print((await page.locator("body").aria_snapshot())[:3500])
        clean=mk.report(); print(f"width {W}: {ok} passed of 7;", "nothing reached the database" if clean else "CHECK THE LISTS ABOVE")
        await page.unroute_all(behavior="ignoreErrors"); await b.close()
        assert clean and ok == 7, f"{ok} checks passed"
if __name__=="__main__": asyncio.run(main())
