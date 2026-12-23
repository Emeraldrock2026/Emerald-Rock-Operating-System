"""Commission workflow, crib cards, fee schedule (Stage 0, 55p mileage), settings and the project workflow: fully mocked page checks.
Every data request is answered from made-up records (../strict.py and ../crm/enquiry.py); nothing is read from or written to the database,
and the handler is installed before the first page is opened. Run: python3 tests/browser/commission/workflow.py [width]."""
import asyncio, sys, os, re, json
HERE=os.path.dirname(__file__)
sys.path.insert(0, os.path.join(HERE, "..")); sys.path.insert(0, os.path.join(HERE, "..", "crm"))
from playwright.async_api import async_playwright, expect
from strict import isolated_context as signed_in_context
import strict
from strict import Refuse, refusal, T, B, U, state
import enquiry as crm
W=int(sys.argv[1]) if len(sys.argv)>1 else 1280
ok=0; TOTAL=6
def passed(m):
    global ok; ok+=1; print("PASS",m)
O2,P2,E1=crm.O2,crm.P2,crm.E1; PACK=U(801)
TERMS={"version":1,"title":"ZZ Agreement","clauses":[{"ref":"11.1","level":1,"text":"Invoices will be submitted {{invoice_frequency}}."}],"source_note":"ZZ numbering derived.","numbering_reviewed_at":None}

def world(role="owner_admin", commercial=True):
    mk=crm.world(); mk.role=role; mk.commercial=commercial
    mk.st=state("appointment", opportunity_id=O2, missing=["signed","purchase_order","project"], checks_missing=["check:appointment_must"])
    mk.pack=None; mk.acks=[]
    def tick(b):
        k=b["_key"]; mk.st["ticked"]=[t for t in mk.st["ticked"] if t["key"]!=k]+([{"stage":mk.st["stage"],"key":k,"at":"2026-12-23T10:00:00+00:00"}] if b["_done"] else [])
        mk.st["checks_missing"]=[] if b["_done"] else [f"check:{mk.st['stage']}_must"]
    def advance(b):
        if b["_expected_version"]!=mk.st["version"]: raise Refuse(refusal("STALE_RECORD","changed by someone else"))
        mk.st.update(stage=b["_to"],version=mk.st["version"]+1,missing=[],checks_missing=[f"check:{b['_to']}_must"],
            events=[{"action":"exception" if b["_exception"] else "advance","from":"appointment","to":b["_to"],"reason":b["_exception"] or b["_reason"],"detail":{"waived":["signed","purchase_order"]} if b["_exception"] else {},"at":"2026-12-23T10:05:00+00:00","by":"zz@zz.test"}])
        return {"stage":b["_to"],"version":mk.st["version"]}
    def hold(b): mk.st.update(on_hold=b["_hold"],hold_reason=b["_reason"],version=mk.st["version"]+1); return mk.st["version"]
    def ack(b): mk.acks.append({"employee_id":E1,"acknowledged_at":"2026-12-23T11:00:00+00:00"})
    mk.rpcs.update({"commission_state":lambda b: mk.st if (role=="owner_admin" or b.get("_project")) else (_ for _ in ()).throw(Refuse(refusal("NOT_AUTHORISED","enquiries are for Owner/Admins"))),
        "commission_tick":tick,"commission_advance":advance,"commission_hold":hold,"acknowledge_launch_pack":ack,"save_commission_settings":lambda b:2})
    mk.tables.update({"commission_terms":lambda q,u:TERMS,"commission_launch_packs":lambda q,u:mk.pack,"commission_launch_acks":lambda q,u:mk.acks,
        "project_team":lambda q,u:[{"id":U(811),"employee_id":E1,"project_role":"viewer","version":1,"employees":{"full_name":"ZZ Alex Owner","job_title":"ZZ Director"}}]})
    return mk

async def fresh(b, mk):
    ctx=await signed_in_context(b, viewport={"width":W,"height":1800 if W>500 else 900}); page=await ctx.new_page()
    await page.route("**/*", mk.handle)   # before any page is opened
    page.on("pageerror", lambda e: print("PAGEERROR", str(e)[:400]))
    return ctx, page

async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(headless=True); mk=world(); ctx,page=await fresh(b,mk); clean=True
        try:
            # 1. One workflow on the enquiry: eight named stages, later ones locked with the reason, current action and blockers shown
            await page.goto(f"{B}/t/{T}/opportunities/{O2}"); wf=page.get_by_role("region",name="Workflow"); await expect(wf).to_be_visible(timeout=60000)
            stages=wf.get_by_role("list",name="Stages").get_by_role("listitem")
            await expect(stages).to_have_count(8)
            for i,n in enumerate(["Enquiry","Onboarding","Proposal","Appointment & PO","Mobilisation","Delivery","Close-out","Archive & benchmark"]): await expect(stages.nth(i)).to_contain_text(n)
            await expect(stages.nth(3)).to_have_attribute("aria-current","step"); await expect(stages.nth(2)).to_contain_text("Complete")
            await expect(stages.nth(4)).to_contain_text("Opens when Appointment & PO is complete."); await expect(stages.nth(5)).to_contain_text("Locked until Mobilisation is complete. Stages are completed in order.")
            before=wf.get_by_role("list",name="Before the next stage")
            await expect(before).to_contain_text("signed copy of the issued proposal is not on file (a demo signature does not count)"); await expect(before).to_contain_text("purchase order has not been recorded as received")
            await expect(before).to_contain_text("Mandatory check not ticked: Mandatory check for appointment")
            await expect(wf.get_by_role("button",name="Move to Mobilisation")).to_be_disabled()
            await expect(wf.get_by_role("button",name="Record director's exception")).to_have_count(0)   # the project itself cannot be waived
            await expect(stages.nth(5).get_by_role("button",name=re.compile("Programme|Change"))).to_have_count(0)
            passed("the enquiry shows one workflow of eight named stages, later stages locked with the reason, and what stands before the next stage")
            # 2. Brain crib cards are collapsed, open per stage, and mandatory checks are ticked only on the current stage
            await expect(wf.get_by_role("region",name=re.compile("^Guidance for"))).to_have_count(0)
            await wf.get_by_role("button",name="Guidance for Delivery",exact=True).click(); card=wf.get_by_role("region",name="Guidance for Delivery")
            await expect(card).to_contain_text("Guidance for delivery."); await expect(card).to_contain_text("Pitfall for delivery"); await expect(card.get_by_role("checkbox",name=re.compile("Mandatory check for delivery"))).to_be_disabled()
            await wf.get_by_role("button",name="Guidance and checks").click(); await expect(card).to_have_count(0); card=wf.get_by_role("region",name="Guidance for Appointment & PO")
            await expect(card).to_contain_text("(mandatory)"); await expect(card).to_contain_text("(recommended)")
            box=card.get_by_role("checkbox",name=re.compile("Mandatory check for appointment")); await box.click(); await expect(box).to_be_checked(timeout=40000)
            await expect(before).not_to_contain_text("Mandatory check not ticked"); assert mk.called("commission_tick")[-1]["_key"]=="appointment_must" and mk.called("commission_tick")[-1]["_done"] is True and mk.called("commission_tick")[-1]["_opportunity"]==O2
            passed("crib cards open from the brain button with guidance, pitfalls and checklist; a mandatory check is ticked through the checked action on the current stage only")
            # 3. Signed copy and purchase order missing: only a written director's exception moves on, and it is recorded; hold needs a reason
            mk.st["missing"]=["signed","purchase_order"]; await page.reload(); await expect(wf.get_by_role("button",name="Record director's exception")).to_be_visible(timeout=60000)
            await expect(wf.get_by_role("button",name="Move to Mobilisation")).to_be_disabled()
            await wf.get_by_role("button",name="Put on hold").click(); dlg=page.get_by_role("dialog"); await dlg.get_by_role("button",name="Put on hold").click(); await expect(dlg.get_by_text("Write at least 5 characters.")).to_be_visible()
            assert not mk.called("commission_hold"); await page.keyboard.press("Escape"); await expect(dlg).to_have_count(0)
            await wf.get_by_role("button",name="Record director's exception").click(); await expect(dlg).to_contain_text("without:"); await dlg.get_by_label("Why work may proceed without these").fill("ok")
            await dlg.get_by_role("button",name="Record exception and move on").click(); await expect(dlg.get_by_text("Write at least 20 characters.")).to_be_visible(); assert not mk.called("commission_advance")
            await dlg.get_by_label("Why work may proceed without these").fill("ZZ client director confirmed the start by email; order to follow."); await dlg.get_by_role("button",name="Record exception and move on").click()
            await expect(dlg).to_have_count(0,timeout=40000); a=mk.called("commission_advance")[-1]
            assert a["_to"]=="mobilisation" and a["_exception"].startswith("ZZ client director") and a["_expected_version"]==1 and a["_tenant"]==T, a
            await expect(stages.nth(4)).to_have_attribute("aria-current","step"); await wf.get_by_text(re.compile(r"^History")).click()
            await expect(wf).to_contain_text("Moved on by director's exception (Appointment & PO → Mobilisation): ZZ client director confirmed"); await expect(wf).to_contain_text("In place of:")
            passed("without the signed copy and purchase order only a director's written exception moves on to mobilisation, and the history keeps it; a hold needs its reason")
            # 4. Fee schedule in the real proposal editor: Stage 0 once, 88 h at £75 = £6,600, remaining allowance, reconcile, 55p mileage, one invoicing phrase
            await page.goto(f"{B}/t/{T}/opportunities/{O2}/proposal"); fees=page.get_by_role("region",name="Fees")
            sch=page.get_by_role("region",name="Fee schedule")
            await expect(sch.get_by_label("Total hours (includes 2 set-up hours)")).to_have_value("2",timeout=60000)   # the schedule is there from the start: nothing to opt into
            for gone in ["Use the fee schedule (set-up, stages and total hours)","Add fee line","Go back to manual fee lines","Use ERC tender planning steps"]: await expect(page.get_by_role("button",name=gone)).to_have_count(0)
            await sch.get_by_label("Commencement").fill("2027-01-04"); await sch.get_by_label("Completion").fill("2027-02-12")
            await sch.get_by_label("Total hours (includes 2 set-up hours)").fill("1"); await expect(sch.get_by_text("At least 2 hours.")).to_be_visible()
            await sch.get_by_label("Total hours (includes 2 set-up hours)").fill("88"); await sch.get_by_label("Or take a rate from the rate card").select_option(label="Founder negotiated rate · £75.00")
            await expect(sch.get_by_label("Agreed hourly rate (£)")).to_have_value("75.00")
            await expect(sch.get_by_role("status",name="Fee summary")).to_have_text("88 hours inclusive at £75.00 an hour: £6,600.00 excluding VAT, being 2 hours of set-up and 86 hours of delivery.")
            await expect(sch.get_by_role("status",name="Hours allowance")).to_have_text("Set-up 2 h · delivery allowance 86 h")
            await sch.get_by_role("checkbox",name="TND · Tender Planning").check(); await sch.get_by_role("checkbox",name="BAS · Baseline Programme").check(); await sch.get_by_role("checkbox",name="PM · Programme Management").check()
            await sch.get_by_role("button",name="Fill stages from the chosen services").click()
            await expect(sch.get_by_role("alert")).to_contain_text("normally excludes it")
            rows=sch.get_by_role("list",name="Schedule").get_by_role("listitem")
            await expect(sch.get_by_role("listitem",name="Stage 0 – Contractual engagement and project set-up")).to_have_count(1); await expect(rows.first).to_contain_text("2 h × £75.00 = £150.00")
            await expect(sch.get_by_role("listitem",name="Delivery subtotal")).to_contain_text("86 h × £75.00 = £6,450.00")
            await expect(sch.get_by_role("status",name="Fee summary")).to_contain_text("£6,600.00 excluding VAT")
            await sch.get_by_label("Delivery hours").select_option("detailed"); await expect(sch.get_by_role("status",name="Hours allowance")).to_contain_text("allocated 0 h · remaining 86 h")
            await sch.get_by_role("listitem",name="Stage 1",exact=True).get_by_label("Hours").fill("40")
            await expect(sch.get_by_role("status",name="Hours allowance")).to_contain_text("allocated 40 h · remaining 46 h"); await expect(sch.get_by_role("list",name="Schedule checks")).to_contain_text("does not add up to the total hours yet")
            await expect(sch.get_by_role("status",name="Fee summary")).to_contain_text("£6,600.00 excluding VAT")   # no double counting
            await sch.get_by_label("Delivery hours").select_option("simple"); await expect(sch.get_by_role("list",name="Schedule checks")).to_have_count(0)
            printed=sch.get_by_role("list",name="Terms as printed")
            await expect(printed).to_contain_text("Mileage is charged at 55p (£0.55) per mile."); await expect(printed).to_contain_text("monthly, on the last Thursday of each month"); await expect(printed).to_contain_text("Payment is due 14 days")
            await sch.get_by_label("Invoices").select_option("fortnightly"); await expect(printed).to_contain_text("Invoices are submitted fortnightly"); await expect(sch).not_to_contain_text("bi-weekly")
            await expect(sch.get_by_role("list",name="Rate card")).to_contain_text("£92.00 to £116.50")
            await sch.get_by_role("checkbox",name=re.compile("Include “ZZ Agreement”")).check(); await expect(sch.get_by_role("alert").filter(has_text="has not been confirmed by a director")).to_be_visible()
            tot=fees.get_by_label("Totals"); await expect(tot).to_contain_text("£6,600.00"); await expect(tot).to_contain_text("£1,320.00"); await expect(tot).to_contain_text("£7,920.00")
            # VAT is 20% unless another rate is typed for this proposal
            await page.get_by_label("VAT rate (%)").fill("12.5"); await expect(tot).to_contain_text("VAT at 12.5%"); await expect(tot).to_contain_text("£825.00"); await expect(tot).to_contain_text("£7,425.00")
            await page.get_by_label("VAT rate (%)").fill("20"); await expect(tot).to_contain_text("£7,920.00")
            await page.get_by_role("button",name="Save draft").first.click(); await expect(page.get_by_text("Draft saved. Nothing has been sent.")).to_be_visible(timeout=40000)
            c=mk.called("save_proposal_draft")[-1]["_content"]; m=c["commission"]
            assert c["lines"]==[{"description":"Stage 0 – Contractual engagement and project set-up","kind":"time","qty":200,"rate":7500},{"description":"Delivery","kind":"time","qty":8600,"rate":7500}], c["lines"]
            assert m["total_qty"]==8800 and m["rate"]==7500 and m["terms"]["mileage_pence"]==55 and m["terms"]["invoice"]=="fortnightly" and m["services"]==["TND","BAS","PM"] and m["agreement"]["version"]==1 and c["vat"]=="add_20" and c["vat_rate"]==2000 and m["dates"]=={"commencement":"2027-01-04","completion":"2027-02-12"} and "tender" not in c, m
            assert "bi-weekly" not in json.dumps(c) and not any(re.match(r"stage\s*0",s["label"],re.I) for s in m["stages"])
            passed("the fee schedule charges set-up once, 88 h at £75 gives £6,600 excluding VAT with 86 h of delivery, a split must reconcile, mileage is 55p and the draft saves exactly that")
            # 5. Commission settings: rate card, 55p default and the agreement awaiting review; a save sends the master figures unchanged
            await page.goto(f"{B}/t/{T}/settings/commission"); rc=page.get_by_role("region",name="Rate card"); await expect(rc.get_by_label("Grade 1",exact=True)).to_have_value("Managing Director",timeout=60000)
            await expect(rc.get_by_label("Hourly rate for grade 1")).to_have_value("99.00"); await expect(rc.get_by_label("Upper rate for grade 3 (ranges only)")).to_have_value("116.50"); await expect(rc.get_by_label("Founder negotiated rate (optional)")).to_have_value("75.00")
            await expect(page.get_by_label("Mileage (pence per mile)")).to_have_value("55"); await expect(page.get_by_label("Payment days")).to_have_value("14"); await expect(page.get_by_label("Proposal validity (days)")).to_have_value("14")
            ag=page.get_by_role("region",name="Agreement text"); await expect(ag).to_contain_text("Clause numbering needs a director's review"); await expect(ag.get_by_role("button",name="Confirm clause numbering")).to_be_disabled()
            await page.get_by_role("button",name="Save commission settings").click(); await expect(page.get_by_text("Commission settings saved. Existing proposals are not changed.")).to_be_visible(timeout=40000)
            sv=mk.called("save_commission_settings")[-1]; assert sv["_settings"]["grades"][0]=={"grade":"Managing Director","rate":9900,"max":None} and sv["_settings"]["defaults"]["mileage_pence"]==55 and sv["_settings"]["founder_rate"]==7500 and sv["_expected_version"]==1, sv
            clean=clean and mk.report(); await ctx.close()
            mk=world(role="resource_manager"); ctx,page=await fresh(b,mk)
            await page.goto(f"{B}/t/{T}/settings/commission"); await expect(page.get_by_role("heading",name="Commission settings are for Owner/Admins")).to_be_visible(timeout=60000)
            assert not mk.called("commission_settings_current") and "commission_terms" not in mk.reads, mk.reads
            passed("Commission settings show the rate card, 55p mileage and the agreement awaiting review to an Owner/Admin; a manager with commercial access gets nothing and nothing is requested")
            clean=clean and mk.report(); await ctx.close()
            # 6. Project workflow for an assigned team member: only project stages, launch pack acknowledged by themselves, no way to move the commission
            mk=world(role="employee", commercial=False); mk.projects[0]["status"]="active"
            mk.st=state("mobilisation", project_id=P2, pipeline=False, director=False, can_act=False, missing=["acknowledgements"], checks_missing=["check:mobilisation_must"], facts={"team":1,"pack_version":1,"acks_missing":1})
            mk.pack={"id":PACK,"version_no":1,"content":{"scope":"ZZ tender programme","deliverables":"ZZ programme and narrative","risks":"ZZ late information","standards":"","budget_qty":8800,"start":"2027-01-04","finish":"2027-02-01"},"issued_at":"2026-12-23T09:00:00+00:00"}
            ctx,page=await fresh(b,mk)
            await page.goto(f"{B}/t/{T}/projects/{P2}?tab=workflow"); wf=page.get_by_role("region",name="Workflow"); await expect(wf).to_be_visible(timeout=60000)
            stages=wf.get_by_role("list",name="Stages").get_by_role("listitem"); await expect(stages).to_have_count(4); await expect(stages.first).to_contain_text("Mobilisation")
            for hidden in ["Enquiry","Proposal","Appointment & PO","purchase order"]: await expect(wf.get_by_role("list",name="Stages")).not_to_contain_text(hidden)
            for n in ["Move to Delivery","Update action","Send back","Put on hold","Issue a new version"]: await expect(page.get_by_role("button",name=n)).to_have_count(0)
            lp=page.get_by_role("region",name="Launch pack"); await expect(lp).to_contain_text("ZZ tender programme"); await expect(lp).to_contain_text("88 hours"); await expect(lp).to_contain_text("04/01/2027 to 01/02/2027"); await expect(lp).not_to_contain_text("£")
            await expect(lp.get_by_role("list",name="Acknowledgements")).to_contain_text("not yet acknowledged")
            await lp.get_by_role("button",name="I have read and understood this launch pack").click(); await expect(lp.get_by_role("list",name="Acknowledgements")).to_contain_text("acknowledged 23/12/2026",timeout=40000)
            assert mk.called("acknowledge_launch_pack")[-1]=={"_tenant":T,"_pack":PACK} and all(c["_project"]==P2 and not c.get("_opportunity") for c in mk.called("commission_state"))
            assert "opportunities" not in mk.reads and "commission_closeouts" not in mk.reads and not mk.called("commission_benchmark_read"), mk.reads
            await expect(page.get_by_role("region",name=re.compile("Benchmark|budget"))).to_have_count(0)
            passed("an assigned team member sees only the project stages, reads the launch pack without fees and acknowledges it themselves; nothing from the enquiry or the commercial close is requested")
        except Exception as e:
            print("FAIL", str(e).split("Call log")[0][:900]); print((await page.locator("body").aria_snapshot())[:3000])
        clean=clean and mk.report(); print(f"width {W}: {ok} passed of {TOTAL};", "nothing reached the database" if clean else "CHECK THE LISTS ABOVE")
        await page.unroute_all(behavior="ignoreErrors"); await b.close()
        assert clean and ok == TOTAL, f"{ok} checks passed"
if __name__=="__main__": asyncio.run(main())
