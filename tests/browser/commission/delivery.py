"""Default fee schedule on every proposal route (earlier drafts converted, stage and hold locks), a fictional proposal PDF, launch pack issue,
programme document links and integrity review, delivery changes, close-out controls, master service templates and the cross-project benchmark.
Fully mocked: every data request is answered from made-up records (../strict.py, ../crm/enquiry.py, workflow.py); the handler is installed
before the first page is opened and nothing is read from or written to the database. Run: python3 tests/browser/commission/delivery.py [width]."""
import asyncio, sys, os, re, json, copy
HERE=os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..")); sys.path.insert(0, os.path.join(HERE, "..", "crm")); sys.path.insert(0, HERE)
from playwright.async_api import async_playwright, expect
from strict import isolated_context as signed_in_context
import strict
from strict import Refuse, refusal, T, B, U, state
import enquiry as crm
import workflow as wfm
W=int(sys.argv[1]) if len(sys.argv)>1 else 1280
SHOTS="/tmp/browser/shots"; os.makedirs(SHOTS, exist_ok=True)
O2,P2,E1=crm.O2,crm.P2,crm.E1; F1,F2,R1,ACT=U(911),U(912),U(901),U(921)
ok=0; clean=True
ST=lambda label,title,qty,inc=True:{"included":inc,"label":label,"title":title,"objective":f"ZZ {title} objective.","actions":f"ZZ {title} actions.","deliverables":f"ZZ {title} output.","resource":"","qty":qty*100,"rate":7500}
TENDER={"timesheet_contact":"ZZ Site lead","invoice_contact":"ZZ Accounts","hours_of_work":"8-hour day.","disbursements":"Travel will be charged at 45p per mile.","payment_terms":"Invoices will be submitted bi-weekly.","facilities":"","insurance":"","introduction":"",
 "project_summary":"ZZ new teaching block.","procurement_route":"","form_of_contract":"JCT","end_client":"","key_reviews":"","fee_note":"","timeline":"","agreement":"","commencement":"2027-01-11","completion":"2027-02-05","return_date":"2027-02-05","return_time":"12:00","fee_basis":"estimate",
 "stages":[ST("Stage 0","Project setup and contractual engagement",4),ST("Stage 1","Review",12),ST("Stage 2","Programme",48),ST("Stage 3","Assurance",16),ST("Stage 4","Final issue",8)],"extras":[],"client_info":[{"included":True,"text":"ZZ tender pack."}],"exclusions":[{"included":True,"text":"ZZ 4D modelling."}]}
BASE={"kind":"proposal","title":"ZZ Dock road tender","attention":"","client_address":"","author_name":"ZZ Alex Owner","author_role":"","scope":"","deliverables":"","assumptions":"","exclusions":"","programme":"","issue_date":"2026-12-19","valid_days":14,"vat":"excluded","vat_note":"","terms":""}
LEGACY_TENDER={**BASE,"lines":[{"description":f"{s['label']} – {s['title']}","kind":"time","qty":s["qty"],"rate":s["rate"]} for s in TENDER["stages"]],"tender":TENDER}
LEGACY_MANUAL={**BASE,"scope":"ZZ planning support.","lines":[{"description":"ZZ Planner","kind":"time","qty":4000,"rate":9500},{"description":"ZZ Workshop","kind":"fixed","amount":125000}]}
FILES=[{"id":F1,"title":"ZZ Programme PDF","current_version":2,"project_file_versions":[{"version_no":1,"file_name":"zz-prog.pdf"},{"version_no":2,"file_name":"zz-prog.pdf"}]},{"id":F2,"title":"ZZ Narrative","current_version":1,"project_file_versions":[{"version_no":1,"file_name":"zz-narrative.docx"}]}]
ALLOK=["logic_complete","constraints_justified","calendars_checked","critical_path","progress_to_data_date","key_dates_match","narrative_agrees","files_match"]
BENCH=lambda eh,ah:{"estimated_hours":eh,"estimated_fee":1000,"actual_hours":ah,"invoiced_net":None,"approved_variation_hours":2,"outcome":"won","frozen_on":"2027-03-01"}

def world(stage, role="owner_admin", commercial=True, **st):
    mk=wfm.world(role, commercial); mk.projects[0].update(status="active", scope="ZZ tender planning")
    mk.modules=["clients_projects","resource_planning","commercial","programmes","documents"]
    mk.st=state(stage, opportunity_id=O2 if stage in("enquiry","onboarding","proposal") else None, project_id=None if stage in("enquiry","onboarding","proposal") else P2, **st)
    mk.master={"settings":copy.deepcopy(strict.MASTER),"version":1}; mk.rec=None; mk.reviews=[]; mk.close=None; mk.actions=[]; mk.note=""; mk.delivery={"original_hours":88,"original_fee":6600,"actual_hours":91.5,"changes":[]}
    def patch_record(q,b):
        if b.get("fields") is not None: mk.rec["fields"]=b["fields"]
        for k in("title","description","status"):
            if k in b: mk.rec[k]=b[k]
        mk.rec["version"]+=1; return [{"id":mk.rec["id"]}]
    def review(b):
        mk.reviews.insert(0,{"id":U(931+len(mk.reviews)),"record_id":b["_record"],"record_version":b["_expected_version"],"checklist":b["_checklist"],"outcome":"approved" if b["_approve"] else "returned","note":b["_note"],"self_review":True,"reviewed_at":"2026-12-23T12:00:00+00:00"}); return mk.reviews[0]["id"]
    def issue(b):
        mk.pack={"id":wfm.PACK,"version_no":b["_expected_version_no"]+1,"content":b["_content"],"issued_at":"2026-12-23T09:00:00+00:00"}; return mk.pack["version_no"]
    def save_close(b):
        d=b["_data"]; mk.close={"version":b["_expected_version"]+1,"handover":d["handover"],"feedback_requested_on":d["feedback_requested_on"] or None,"feedback_note":d["feedback_note"],"testimonial":d["testimonial"],"testimonial_note":d["testimonial_note"],"debrief":d["debrief"],"commercial_closed_at":None,"archived_at":None}; return mk.close["version"]
    def add_action(b): mk.actions.append({"id":ACT,"text":b["_text"],"owner_employee_id":b["_owner"],"due_on":b["_due"],"done_at":None}); return ACT
    def done(b): mk.actions[0]["done_at"]="2026-12-23T13:00:00+00:00" if b["_done"] else None
    def close(b): mk.close.update(commercial_closed_at="2026-12-23T14:00:00+00:00",version=mk.close["version"]+1); mk.note=b["_note"]; return mk.close["version"]
    def save_master(b): mk.master={"settings":b["_settings"],"version":b["_expected_version"]+1}; return mk.master["version"]
    mk.rpcs.update({"review_programme":review,"issue_launch_pack":issue,"save_closeout":save_close,"save_closeout_action":add_action,"set_closeout_action_done":done,"close_commercial":close,
        "commission_benchmark_read":lambda b:{"commercial_note":mk.note,"frozen":None,"live":BENCH(88,91.5)},"commission_delivery":lambda b:mk.delivery,"save_commission_settings":save_master,"commission_settings_current":lambda b:mk.master,
        "commission_benchmarks":lambda b:[{"project_id":P2,"reference":"ZZT-26-9001-RES-TND","name":"ZZ School tender","client":"ZZ Quay Estates","sector":"RES","service":"TND","archived_at":"2027-03-01T10:00:00+00:00","benchmark":BENCH(88,95)},
            {"project_id":U(42),"reference":"ZZT-26-9002-RAI-BAS","name":"ZZ Bridge baseline","client":"ZZ Harbour Homes","sector":"RAI","service":"BAS","archived_at":"2027-03-02T10:00:00+00:00","benchmark":BENCH(None,40)}]})
    mk.tables.update({"project_modules":lambda q,u:[{"module_id":"programmes","enabled":True},{"module_id":"documents","enabled":True}],"project_records":lambda q,u:[mk.rec] if mk.rec and "programmes" in u else [],
        "project_files":lambda q,u:FILES,"programme_reviews":lambda q,u:mk.reviews,"commission_closeouts":lambda q,u:mk.close,"commission_actions":lambda q,u:mk.actions})
    mk.patches["project_records"]=patch_record
    return mk

async def step(b, title, mk, fn):
    """One check in its own signed-in context, with its own made-up world; the handler is installed before the first page is opened."""
    global ok, clean
    ctx=await signed_in_context(b, viewport={"width":W,"height":1800 if W>500 else 900}, accept_downloads=True); page=await ctx.new_page()
    await page.route("**/*", mk.handle); page.on("pageerror", lambda e: print("PAGEERROR", str(e)[:300]))
    try:
        await fn(page, mk); ok+=1; print("PASS", title)
    except Exception as e:
        print("FAIL", title, "::", str(e)[:1500]); snap=await page.locator("main").aria_snapshot(); print(snap[-3500:] if os.environ.get("TAIL") else snap[:2500])
    if not mk.report(): clean=False
    await page.unroute_all(behavior="ignoreErrors"); await ctx.close()

async def legacy(page, mk):
    mk.drafts[O2]={"content":LEGACY_TENDER,"version":3,"updated_at":"2026-12-19T10:05:00+00:00","resume_step":2,"opportunity_id":O2}
    await page.goto(f"{B}/t/{T}/opportunities/{O2}/proposal"); note=page.get_by_role("status",name="Converted draft"); await expect(note).to_be_visible(timeout=60000)
    await expect(note).to_contain_text("Stage 0 (4 h) is replaced by the fixed two-hour set-up"); await expect(note).to_contain_text("The stored draft is unchanged until you save")
    sch=page.get_by_role("region",name="Fee schedule")
    await expect(sch.get_by_role("listitem",name="Stage 0 – Contractual engagement and project set-up")).to_have_count(1); await expect(sch.get_by_label("Total hours (includes 2 set-up hours)")).to_have_value("88")
    await expect(sch.get_by_role("status",name="Hours allowance")).to_contain_text("allocated 84 h · remaining 2 h"); await expect(sch.get_by_role("list",name="Schedule checks")).to_contain_text("does not add up to the total hours yet")
    await expect(sch.get_by_label("Commencement")).to_have_value("2027-01-11"); await expect(sch.get_by_label("Mileage (pence per mile)")).to_have_value("55"); await expect(sch.get_by_label("Invoices")).to_have_value("last_thursday")
    for stale in ["bi-weekly","45p"]: await expect(page.locator("main")).not_to_contain_text(stale)
    for gone in ["Use ERC tender planning steps","Back to the general form","Add fee line"]: await expect(page.get_by_role("button",name=gone)).to_have_count(0)
    await expect(page.get_by_role("button",name=re.compile("^Finalise as Rev"))).to_be_disabled()
    await page.get_by_role("button",name="Save draft").click(); await expect(page.get_by_text("Draft saved. Nothing has been sent.")).to_be_visible(timeout=40000)
    call=mk.called("save_proposal_draft")[-1]; c=call["_content"]
    assert call["_expected_version"]==3 and "tender" not in c and c["lines"][0]=={"description":"Stage 0 – Contractual engagement and project set-up","kind":"time","qty":200,"rate":7500}, c["lines"]
    assert sum(l["qty"] for l in c["lines"])==8800 and sum(1 for l in c["lines"] if l["description"].startswith("Stage 0"))==1 and "bi-weekly" not in json.dumps(c) and c["commission"]["terms"]["mileage_pence"]==55
    await expect(note).to_have_count(0,timeout=40000)   # once saved it is an ordinary schedule draft
    mk.drafts[O2]={"content":LEGACY_MANUAL,"version":1,"updated_at":"2026-12-19T10:05:00+00:00","resume_step":0,"opportunity_id":O2}
    await page.reload(); await expect(note).to_contain_text("ZZ Planner £3,800.00; ZZ Workshop £1,250.00",timeout=60000); await expect(note).to_contain_text("fixed amounts are not carried over")
    await expect(sch.get_by_label("Total hours (includes 2 set-up hours)")).to_have_value("40"); await expect(sch.get_by_label("Agreed hourly rate (£)")).to_have_value("95.00")
    await expect(page.get_by_label("Project summary (optional)")).to_have_value("ZZ planning support.")

async def locks(page, mk):
    await page.goto(f"{B}/t/{T}/opportunities/{O2}/proposal"); lock=page.get_by_role("status",name="Proposal locked"); await expect(lock).to_be_visible(timeout=60000)
    await expect(lock).to_contain_text("The proposal is not open yet"); await expect(lock).to_contain_text("This commission is at Enquiry")
    for n in ["Save draft","Preview draft PDF"]: await expect(page.get_by_role("button",name=n)).to_have_count(0)
    await expect(page.get_by_role("region",name="Fee schedule")).to_have_count(0)
    mk.st=state("proposal", opportunity_id=O2, on_hold=True, hold_reason="ZZ client paused the tender"); await page.reload()
    await expect(lock).to_contain_text("This commission is on hold",timeout=60000); await expect(lock).to_contain_text("ZZ client paused the tender"); await expect(page.get_by_role("button",name="Save draft")).to_have_count(0)
    # A stale page that is still open: the save itself is refused by the database and explained
    mk.st=state("proposal", opportunity_id=O2); await page.reload(); await expect(page.get_by_role("region",name="Fee schedule")).to_be_visible(timeout=60000)
    def refuse(b): raise Refuse(refusal("PROPOSAL_STAGE","the proposal opens when the commission reaches the Proposal stage"))
    mk.rpcs["save_proposal_draft"]=refuse
    await page.get_by_role("button",name="Save draft").click(); await expect(page.get_by_text("The proposal opens when the commission reaches the Proposal stage.",exact=False).first).to_be_visible(timeout=40000)
    assert not mk.drafts and "opportunity_proposals" in mk.reads

async def pdf(page, mk):
    await page.goto(f"{B}/t/{T}/opportunities/{O2}/proposal"); sch=page.get_by_role("region",name="Fee schedule"); await expect(sch).to_be_visible(timeout=60000)
    await page.get_by_label("Project summary (optional)").fill("ZZ fictional scheme: tender planning for a new dock road, made up for this check.")
    await sch.get_by_label("Commencement").fill("2027-01-04"); await sch.get_by_label("Completion").fill("2027-02-12")
    await sch.get_by_label("Total hours (includes 2 set-up hours)").fill("88"); await sch.get_by_label("Or take a rate from the rate card").select_option(label="Founder negotiated rate · £75.00")
    await sch.get_by_role("checkbox",name="TND · Tender Planning").check(); await sch.get_by_role("button",name="Fill stages from the chosen services").click()
    await sch.get_by_role("checkbox",name=re.compile("Include “ZZ Agreement”")).check()
    await page.get_by_label("Assumptions").fill("ZZ information is issued on time\nZZ one round of comments")
    await page.get_by_role("button",name="Preview draft PDF").first.click(); dl=page.get_by_role("dialog"); await expect(dl).to_be_visible(timeout=40000)
    async with page.expect_download() as di: await dl.get_by_role("link",name="Download draft PDF").click()
    f=await di.value; out=os.path.join(SHOTS,f"zz-proposal-{W}.pdf"); await f.save_as(out)
    assert os.path.getsize(out)>3000 and f.suggested_filename.startswith("DRAFT-") and not mk.called("save_proposal_draft") and not mk.called("finalise_proposal"), f.suggested_filename
    print("   fictional draft PDF saved for inspection:", out)

async def launch(page, mk):
    mk.pack=None
    await page.goto(f"{B}/t/{T}/projects/{P2}?tab=workflow"); lp=page.get_by_role("region",name="Launch pack"); await expect(lp).to_contain_text("No launch pack has been issued",timeout=60000)
    await lp.get_by_role("button",name="Issue launch pack").click(); dlg=page.get_by_role("dialog"); await expect(dlg.get_by_label("Scope")).to_have_value("ZZ tender planning")
    await dlg.get_by_label("Scope").fill(""); await dlg.get_by_role("button",name="Issue launch pack").click()
    await expect(dlg.get_by_text("Describe the scope.")).to_be_visible(); await expect(dlg.get_by_text("List the deliverables.")).to_be_visible(); assert not mk.called("issue_launch_pack")
    await dlg.get_by_label("Scope").fill("ZZ tender programme for the dock road"); await dlg.get_by_label("Deliverables").fill("ZZ programme\nZZ narrative"); await dlg.get_by_label("Hours budget").fill("88")
    await dlg.get_by_label("Risks").fill("ZZ late information"); await dlg.get_by_role("button",name="Issue launch pack").click(); await expect(dlg).to_have_count(0,timeout=40000)
    c=mk.called("issue_launch_pack")[-1]; assert c["_project"]==P2 and c["_expected_version_no"]==0 and c["_content"]["budget_qty"]==8800 and c["_content"]["scope"].startswith("ZZ tender programme") and "fee" not in json.dumps(c["_content"]).lower(), c
    await expect(lp).to_contain_text("version 1"); await expect(lp).to_contain_text("88 hours"); await expect(lp).not_to_contain_text("£")
    await expect(lp.get_by_role("list",name="Acknowledgements")).to_contain_text("ZZ Alex Owner · not yet acknowledged"); await expect(lp.get_by_role("button",name="Issue a new version")).to_be_visible()

async def programme(page, mk):
    mk.rec={"id":R1,"reference":"ZZ-LEGACY-7-PRG-0001","title":"ZZ Accepted programme","description":"","status":"draft","is_closed":False,"due_date":None,"completed_on":None,"created_at":"2026-12-20T09:00:00+00:00","version":4,
            "fields":{"kind":"accepted","programme_id":"ZZ-PRG-1","revision":"A","planned_completion":"2027-06-30","narrative_ref":"ZZ see email of 3 Dec","file_id":U(913),"file_version":1,"file_name":"zz.xer"}}
    await page.goto(f"{B}/t/{T}/projects/{P2}?tab=programmes"); await page.get_by_role("button",name=re.compile("ZZ Accepted programme")).click(timeout=60000); dlg=page.get_by_role("dialog")
    pick=dlg.get_by_label("PDF copy",exact=True); await expect(pick.get_by_role("option")).to_have_count(4,timeout=40000)   # none + three stored versions
    await expect(dlg.get_by_text("Typed earlier: ZZ see email of 3 Dec")).to_be_visible()
    review=dlg.get_by_role("region",name="Integrity review"); await expect(review).to_contain_text("Not reviewed yet")
    await pick.select_option(label="ZZ Programme PDF · zz-prog.pdf · version 2"); await dlg.get_by_label("Narrative",exact=True).select_option(label="ZZ Narrative · zz-narrative.docx · version 1")
    await expect(review.get_by_text("Save your changes before reviewing.")).to_be_visible(); await dlg.get_by_role("button",name="Save",exact=True).click()
    await expect(review.get_by_text("Save your changes before reviewing.")).to_have_count(0,timeout=40000)
    p=mk.called("project_records")[-1]; assert p["query"]["id"]==f"eq.{R1}" and p["query"]["version"]=="eq.4" and p["body"]["fields"]["pdf_doc"]==f"{F1}:2" and p["body"]["fields"]["narrative_doc"]==f"{F2}:1" and p["body"]["fields"]["narrative_ref"]=="ZZ see email of 3 Dec", p
    await expect(dlg.get_by_role("button",name="Open pdf copy")).to_be_visible()
    await expect(review.get_by_role("button",name="Approve review")).to_be_disabled()
    boxes=review.get_by_role("list",name="Integrity checklist").get_by_role("checkbox"); await expect(boxes).to_have_count(8)
    for i in range(8): await boxes.nth(i).check()
    await review.get_by_role("button",name="Approve review").click(); await expect(review).to_contain_text("Approved 23/12/2026",timeout=40000)
    r=mk.called("review_programme")[-1]; assert r["_record"]==R1 and r["_expected_version"]==5 and r["_approve"] is True and r["_checklist"]=={k:True for k in ALLOK}, r
    await dlg.get_by_role("button",name="Mark submitted").click(); await expect(dlg.get_by_text("Submitted",exact=True).first).to_be_visible(timeout=40000)
    assert mk.called("project_records")[-1]["body"]=={"status":"submitted"}, mk.called("project_records")[-1]   # the status alone, exactly what was reviewed

async def delivery(page, mk):
    ch=lambda i,st,ah,ap:{"id":U(940+i),"reference":f"ZZ-FV-00{i}","title":f"ZZ Change {i}","reason":"ZZ client asked for a second phasing option after the workshop." if i==1 else "ZZ extra meeting.","requested_by":"ZZ Pat Lee","requested_on":"2027-01-20","status":st,"price":600,"hours":8,"approved_price":ap,"approved_hours":ah,"decided_on":"2027-01-22" if ah else None,"decision_note":"","programme_days":3 if i==1 else None}
    mk.delivery={"original_hours":88,"original_fee":6600,"actual_hours":91.5,"changes":[ch(1,"approved",8,600),ch(2,"submitted",None,None)]}
    await page.goto(f"{B}/t/{T}/projects/{P2}?tab=workflow"); d=page.get_by_role("region",name="Delivery changes"); await expect(d).to_be_visible(timeout=60000)
    pos=d.get_by_label("Delivery position")
    for want in ["Agreed hours88 h","Approved variation hours+8 h","Approved hours budget96 h","Hours worked91.5 h (95.3%)","Approved fee£7,200.00","Hours remaining4.5 h"]: await expect(pos).to_contain_text(want)
    await expect(d).to_contain_text("Reason: ZZ client asked for a second phasing option after the workshop."); await expect(d).to_contain_text("approved 8 h and £600.00 on 22/01/2027"); await expect(d).to_contain_text("programme +3 days")
    await expect(d).to_contain_text("1 variation is not decided yet and is not in the budget."); await expect(d.get_by_role("alert")).to_have_count(0)
    mk.delivery["actual_hours"]=100; await page.reload(); await expect(d.get_by_role("alert")).to_contain_text("Hours worked are above the approved budget",timeout=60000); await expect(pos).to_contain_text("Over by 4 h")
    mk.delivery={"original_hours":None,"original_fee":None,"actual_hours":12,"changes":[]}; await page.reload()
    await expect(pos).to_contain_text("Agreed hoursNot recorded",timeout=60000); await expect(pos).to_contain_text("Hours remainingNot available"); await expect(d).to_contain_text("No variations have been raised on this project.")
    assert all(c["_project"]==P2 and c["_tenant"]==T for c in mk.called("commission_delivery"))

async def closeout(page, mk):
    await page.goto(f"{B}/t/{T}/projects/{P2}?tab=workflow"); ho=page.get_by_role("region",name="Handover",exact=True); await expect(ho).to_be_visible(timeout=60000)
    await ho.get_by_role("checkbox",name=re.compile("ZZ Programme PDF")).check(); await expect(ho.get_by_role("button",name="Download ZZ Programme PDF")).to_be_visible(); await expect(ho.get_by_role("button",name="Download ZZ Narrative")).to_have_count(0)
    await page.get_by_label("Feedback requested on").fill("2027-02-03"); await page.get_by_label("Testimonial consent").select_option("consented"); await page.get_by_label("Who consented, how and to what").fill("ZZ Pat Lee by email, for the website")
    await page.get_by_label("Held on").fill("2027-02-02"); await page.get_by_label("What went well").fill("ZZ early strategy workshop"); await page.get_by_label("Lessons for future commissions").fill("ZZ agree an information schedule")
    await page.get_by_role("button",name="Save close-out").click(); await expect(page.get_by_text("Close-out saved. Nothing has been sent.")).to_be_visible(timeout=40000)
    s=mk.called("save_closeout")[-1]; d=s["_data"]
    assert s["_project"]==P2 and s["_expected_version"]==1 and d["handover"]==[{"file_id":F1,"version_no":2}] and d["feedback_requested_on"]=="2027-02-03" and d["testimonial"]=="consented" and d["debrief"]["held_on"]=="2027-02-02" and d["debrief"]["went_well"].startswith("ZZ early"), s
    await page.get_by_role("button",name="Add action").click(); dlg=page.get_by_role("dialog"); await dlg.get_by_role("button",name="Add action").click(); await expect(dlg.get_by_text("Describe the action and choose its owner.")).to_be_visible(); assert not mk.called("save_closeout_action")
    await dlg.get_by_label("Action").fill("ZZ agree an information schedule at kick-off"); await dlg.get_by_label("Owner").select_option(label="ZZ Alex Owner"); await dlg.get_by_label("Due date").fill("2027-02-16")
    await dlg.get_by_role("button",name="Add action").click(); await expect(dlg).to_have_count(0,timeout=40000)
    a=mk.called("save_closeout_action")[-1]; assert a["_owner"]==E1 and a["_due"]=="2027-02-16" and a["_text"].startswith("ZZ agree"), a
    acts=page.get_by_role("list",name="Debrief actions"); box=acts.get_by_role("checkbox",name=re.compile("ZZ agree an information schedule at kick-off")); await expect(box).to_be_visible(timeout=40000)
    await box.click(); await expect(box).to_be_checked(timeout=40000); assert mk.called("set_closeout_action_done")[-1]=={"_tenant":T,"_action":ACT,"_done":True}
    cc=page.get_by_role("region",name="Commercial close"); await expect(cc).to_contain_text("Not closed."); await cc.get_by_role("button",name="Close commercial position").click()
    await dlg.get_by_role("button",name="Close commercial position").click(); await expect(dlg.get_by_text("Summarise the position and tick the confirmation.")).to_be_visible(); assert not mk.called("close_commercial")
    await dlg.get_by_label("Closing position").fill("ZZ all hours invoiced; nothing outstanding"); await dlg.get_by_role("checkbox").check(); await dlg.get_by_role("button",name="Close commercial position").click(); await expect(dlg).to_have_count(0,timeout=40000)
    c=mk.called("close_commercial")[-1]; assert c["_confirmed"] is True and c["_expected_version"]==2 and c["_note"].startswith("ZZ all hours"), c
    await expect(cc).to_contain_text("Closed. ZZ all hours invoiced; nothing outstanding",timeout=40000); await expect(cc.get_by_role("button",name="Close commercial position")).to_have_count(0)
    asked=[u for u in mk.urls if u.startswith("commission_closeouts?")]; assert asked and all("commercial_note" not in u and "benchmark" not in u for u in asked), asked   # the closing note comes only through the director's benchmark

async def templates(page, mk):
    old=copy.deepcopy(BASE); old.update(vat="add_20",vat_rate=2000,lines=[{"description":"Stage 0 – Contractual engagement and project set-up","kind":"time","qty":200,"rate":0}])
    await page.goto(f"{B}/t/{T}/settings/commission"); st=page.get_by_role("region",name="Service templates"); await expect(st.get_by_label("Service")).to_have_value("TND",timeout=60000)
    await expect(st.get_by_role("status")).to_contain_text("The starting template is in force")
    first=st.get_by_role("listitem",name="Included stage 1"); await expect(first.get_by_label("Stage title")).to_have_value("Information review and planning strategy")
    await first.get_by_label("Stage title").fill("ZZ ERC tender review"); await expect(st.get_by_role("status")).to_contain_text("This business's own template is in force")
    await st.get_by_role("button",name="Add exclusion").click(); n=await st.get_by_role("list",name="Excluded work").get_by_role("textbox").count()
    await page.get_by_role("button",name="Save commission settings").click(); await expect(page.get_by_text(re.compile(r"Service template TND\. Describe every exclusion")).first).to_be_visible(timeout=40000); assert not mk.called("save_commission_settings")
    await st.get_by_label(f"Exclusion {n}",exact=True).fill("ZZ site attendance."); await page.get_by_role("button",name="Save commission settings").click()
    await expect(page.get_by_text("Commission settings saved. Existing proposals are not changed.")).to_be_visible(timeout=40000)
    sv=mk.called("save_commission_settings")[-1]["_settings"]["services"]; assert list(sv)==["TND"] and sv["TND"]["included"][0]["title"]=="ZZ ERC tender review" and sv["TND"]["excluded"][-1]["text"]=="ZZ site attendance." and len(sv["TND"]["included"])==4, sv
    # A draft saved earlier keeps the wording it copied; filling stages again takes the new template
    com={"services":["TND"],"mode":"simple","total_qty":200,"rate":0,"rate_label":"","stage0_scope":"","stage0_deliverable":"","stages":[{"label":"Stage 1","title":"Information review and planning strategy","scope":"ZZ old scope","deliverable":"","grade":"","qty":0,"rate":0}],
         "dates":{"commencement":"","completion":""},"terms":{k:v for k,v in strict.MASTER["defaults"].items() if k not in("valid_days","vat")},"show_rate_card":False,"rate_card":[],"client":{},"contract":{}}
    mk.drafts[O2]={"content":{**old,"commission":com},"version":1,"updated_at":"2026-12-19T10:05:00+00:00","resume_step":0,"opportunity_id":O2}; mk.st=state("proposal", opportunity_id=O2)
    await page.goto(f"{B}/t/{T}/opportunities/{O2}/proposal"); sch=page.get_by_role("region",name="Fee schedule"); s1=sch.get_by_role("listitem",name="Stage 1",exact=True)
    await expect(s1.get_by_label("Title")).to_have_value("Information review and planning strategy",timeout=60000)
    await sch.get_by_role("button",name="Replace stages from the chosen services").click(); await expect(s1.get_by_label("Title")).to_have_value("ZZ ERC tender review")
    assert mk.drafts[O2]["content"]["commission"]["stages"][0]["title"]=="Information review and planning strategy"   # nothing stored changed

async def benchmark(page, mk):
    await page.goto(f"{B}/t/{T}/benchmark"); rows=page.get_by_role("list",name="Archived commissions").get_by_role("listitem"); await expect(rows).to_have_count(2,timeout=60000)
    tot=page.get_by_role("status",name="Benchmark totals"); await expect(tot).to_contain_text("2 of 2 archived commissions"); await expect(tot).to_contain_text("Hours: 95 worked against 90 estimated (1 with both figures)"); await expect(tot).to_contain_text("No commission in view has both fee figures")
    await expect(rows.first).to_contain_text("90 h estimated · 95 h worked · +5 h (+5.6%)"); await expect(rows.nth(1)).to_contain_text("Not recorded estimated · 40 h worked · Not available")
    await page.get_by_label("Sector").select_option("RAI"); await expect(rows).to_have_count(1); await expect(rows.first).to_contain_text("ZZ Bridge baseline"); await expect(page).to_have_url(re.compile(r"sector=RAI"))
    await page.reload(); await expect(rows).to_have_count(1,timeout=60000); await expect(page.get_by_label("Sector")).to_have_value("RAI")
    await page.get_by_label("Sector").select_option(""); await page.get_by_role("search",name="Benchmark filters").get_by_label("Search").fill("school"); await expect(rows).to_have_count(1); await expect(rows.first).to_contain_text("ZZ School tender")
    await page.get_by_role("search",name="Benchmark filters").get_by_label("Search").fill("zz nothing"); await expect(page.get_by_text("No archived commission matches these filters.")).to_be_visible()
    assert all(c=={"_tenant":T} for c in mk.called("commission_benchmarks"))

async def benchmark_manager(page, mk):
    await page.goto(f"{B}/t/{T}/benchmark"); await expect(page.get_by_role("heading",name="The benchmark is for Owner/Admins")).to_be_visible(timeout=60000)
    await page.goto(f"{B}/t/{T}/projects/{P2}?tab=workflow"); await expect(page.get_by_role("region",name="Workflow")).to_be_visible(timeout=60000)
    await expect(page.get_by_role("region",name="Delivery changes")).to_have_count(0); await expect(page.get_by_role("region",name=re.compile("Benchmark|budget"))).to_have_count(0)
    assert not mk.called("commission_benchmarks") and not mk.called("commission_delivery") and not mk.called("commission_benchmark_read")

async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(headless=True)
        steps=[("a draft from the earlier tender steps or with manual fee lines opens converted to the fee schedule: set-up once at two hours, total kept, 55p and last-Thursday terms, and saves only as a schedule",world("proposal"),legacy),
            ("a direct link to the proposal is locked before the Proposal stage and while on hold, and a save refused by the database is explained",world("enquiry"),locks),
            ("a fictional proposal builds a draft PDF in the browser without saving or issuing anything",world("proposal"),pdf),
            ("an Owner/Admin issues the launch pack through the dialog: scope and deliverables needed, hours not fees, team listed for acknowledgement",world("mobilisation",missing=["launch_pack"]),launch),
            ("a programme's PDF and narrative are picked from stored document versions, the integrity checklist is approved for the saved version and only then is it issued by a status-only change",world("delivery"),programme),
            ("delivery shows each variation's reason and the approved hours and fee against hours worked, warns when over, and works nothing out from missing figures",world("delivery"),delivery),
            ("close-out controls work: handover files ticked, feedback and testimonial, Hot Debrief, an owned action marked done, and the commercial close with its confirmation",world("closeout",missing=["debrief","commercial_close"]),closeout),
            ("a director edits a master service template; new stages use it and a draft saved earlier keeps its own wording",world("proposal"),templates),
            ("the benchmark lists archived commissions with filters kept in the address and totals only where both figures exist",world("archive"),benchmark),
            ("a manager with commercial access gets no benchmark, delivery changes or budget figures, and none is requested",world("delivery",role="resource_manager",pipeline=False,director=False),benchmark_manager)]
        only=sys.argv[2] if len(sys.argv)>2 else None
        for title,mk,fn in steps:
            if only and fn.__name__!=only: continue
            await step(b,title,mk,fn)
        print(f"width {W}: {ok} passed of {len(steps) if not only else 1};", "nothing reached the database" if clean else "CHECK THE LISTS ABOVE")
        await b.close()
        assert clean and ok == (len(steps) if not only else 1), f"{ok} checks passed"
if __name__=="__main__": asyncio.run(main())
