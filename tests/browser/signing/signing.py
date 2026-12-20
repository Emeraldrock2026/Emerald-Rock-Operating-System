import asyncio, sys, json, re, uuid
from urllib.parse import urlparse
from playwright.async_api import async_playwright, expect
from lovable_playwright_defaults import signed_in_context
W=int(sys.argv[1]) if len(sys.argv)>1 else 1280
T="9dc6a64c-5c2c-4b23-885c-a1fed0adc2a7"; B="http://localhost:8080"
OPP=str(uuid.uuid4()); OPP2=str(uuid.uuid4()); OPP3=str(uuid.uuid4()); REV=str(uuid.uuid4())
ok=0
def passed(m):
    global ok; ok+=1; print("PASS",m)
def opp(i,title): return {"id":i,"client_id":str(uuid.uuid4()),"contact_id":None,"owner_employee_id":None,"title":title,"scope":"","stage":"submitted","submission_deadline":None,"decision_date":None,"delivery_start":None,"delivery_end":None,"fee":None,"estimated_hours":None,"win_probability":None,"next_action":"","next_action_date":None,"close_reason":"","closed_on":None,"project_id":None,"final_fee":None,"final_budget_hours":None,"version":1,"created_at":"2026-12-20T10:00:00+00:00","reference":"ZZ-26-0001-RAI-TND"}
def sig(**k):
    r={"id":str(uuid.uuid4()),"opportunity_id":OPP2,"revision_id":str(uuid.uuid4()),"revision_code":"A","reference":"ZZ-26-0002-RAI-TND","title":"ZZ other tender","client_name":"ZZ Other Ltd","total_pence":125050,"valid_until":"2026-12-01","status":"issued","method":"manual","signer_name":"Sam Roe","signer_email":"sam@zz-other.test","review_note":"","issued_on":"2026-11-20","issue_note":"","reminder_on":"2026-12-10","signed_on":None,"signed_name":None,"verified":False,"demo":False,"signed_pdf_path":None,"certificate_path":None,"close_reason":"","po_state":"pending","po_number":"","envelope_status":None,"envelope_synced_at":None,"created_at":"2026-11-20T10:00:00+00:00","version":3,"revision":{"revision_no":1,"storage_path":"x/y/z.pdf"}}
    r.update(k); return r
class Mock:
    def __init__(s):
        s.calls=[]; s.blocked=[]; s.uploads=[]
        s.rows=[sig(), sig(reference="ZZ-26-0003-RAI-TND",title="ZZ verified tender",status="signed",method="docusign",verified=True,signed_on="2026-12-15",signed_name="Sam Roe",signed_pdf_path="a/b/c/d.pdf",certificate_path="a/b/c/e.pdf",po_state="received",po_number="PO-77",envelope_status="completed",valid_until="2027-01-10",reminder_on=None,opportunity_id=str(uuid.uuid4())), sig(reference="ZZ-26-0004-RAI-TND",title="ZZ demo tender",status="signed",method="docusign",verified=True,demo=True,signed_on="2026-12-16",signed_name="Sam Roe",signed_pdf_path="a/b/c/f.pdf",certificate_path="a/b/c/g.pdf",envelope_status="completed",valid_until="2027-01-10",reminder_on=None,opportunity_id=OPP3)]
    async def handle(s, route):
        r=route.request; u=r.url
        if "supabase.co" not in u or "/auth/" in u: return await route.continue_()
        path=urlparse(u).path; m=r.method; tail=path.split("/v1/")[-1]
        js=lambda body,status=200: route.fulfill(status=status, content_type="application/json", body=json.dumps(body))
        if "/storage/v1/object/signed-proposals/" in path and m=="POST": s.uploads.append(path.split("/signed-proposals/")[1]); return await js({"Key":"k","Id":"i"})
        if m=="GET" and tail=="proposal_signings": return await js(s.rows)
        if m=="GET" and tail=="proposal_signing_events": return await js([{"id":"1","action":"started","occurred_at":"2026-12-20T12:00:00+00:00"},{"id":"2","action":"approved","occurred_at":"2026-12-20T12:05:00+00:00"}])
        if m=="GET" and tail=="opportunity_proposal_revisions" and "opportunity_id=eq" not in u:
            return await js([{"id":REV,"opportunity_id":OPP,"revision_no":2,"revision_code":"B","reference":"ZZ-26-0001-RAI-TND","finalised_at":"2026-12-20T11:00:00+00:00","title":"ZZ Station tender","client_name":"ZZ Northgate Ltd","total":700000},
                             {"id":str(uuid.uuid4()),"opportunity_id":OPP,"revision_no":1,"revision_code":"A","reference":"ZZ-26-0001-RAI-TND","finalised_at":"2026-12-19T11:00:00+00:00","title":"ZZ Station tender","client_name":"ZZ Northgate Ltd","total":660000}])
        if m=="GET" and tail=="opportunities":
            resp=await route.fetch(); body=await resp.json(); return await js(body+[opp(OPP,"ZZ Station tender"),opp(OPP2,"ZZ other tender"),opp(OPP3,"ZZ demo tender")])
        if m=="GET" and tail=="client_onboardings":
            return await js([{"id":str(uuid.uuid4()),"kind":"prospect","client_id":None,"invitee_name":"Pat Lee","invitee_company":"ZZ Northgate Ltd","invitee_email":"pat@zz-northgate.test","expires_at":None,"status":"approved","submission_no":1,"submitted_at":"2026-12-20T09:00:00+00:00","correction_note":"","revoke_reason":"","result_client_id":None,"result_opportunity_id":OPP,"approved_at":"2026-12-20T09:30:00+00:00","created_at":"2026-12-19T09:00:00+00:00","version":3,
              "submission":{"entity":{"invoiced_name":"ZZ Northgate Ltd"},"contacts":[{"roles":["primary","signer"],"name":"Pat Lee","role":"Director","email":"pat@zz-northgate.test","phone":""}],"project":{"name":"ZZ Station tender"},"commercial":{"po_required":"pending"},"declaration":{"name":"Pat Lee","role":"Director","date":"2026-12-20","accurate":True,"authorised":True,"privacy":True}}}])
        if m in("GET","HEAD"): return await route.continue_()
        body=None
        try: body=r.post_data_json
        except Exception: pass
        name=tail.replace("rpc/","")
        find=lambda: next(x for x in s.rows if x["id"]==body["_signing"])
        if name=="bd_access": return await route.continue_()
        if name=="start_proposal_signing":
            s.calls.append((name,body)); s.rows.insert(0,sig(opportunity_id=OPP,revision_id=body["_revision"],revision_code="B",reference="ZZ-26-0001-RAI-TND",title="ZZ Station tender",client_name="ZZ Northgate Ltd",total_pence=700000,valid_until="2027-01-03",status="review",method=None,signer_name=body["_signer_name"],signer_email=body["_signer_email"],issued_on=None,reminder_on=None,version=1,revision={"revision_no":2,"storage_path":"x/y/b.pdf"})); return await js(s.rows[0]["id"])
        upd={"decide_proposal_signing":lambda o:o.update(status="approved" if body["_approve"] else "revise",review_note=body["_note"]),
             "record_signing_issue":lambda o:o.update(status="issued",method="manual",issued_on=body["_issued_on"],reminder_on=body["_reminder_on"]),
             "set_signing_po":lambda o:o.update(po_state=body["_state"],po_number=body["_number"]),
             "record_signed_copy":lambda o:o.update(status="signed",signed_on=body["_signed_on"],signed_name=body["_signed_name"],signed_pdf_path=body["_signed_path"],certificate_path=body["_cert_path"]),
             "close_proposal_signing":lambda o:o.update(status=body["_outcome"],close_reason=body["_reason"]),"set_signing_reminder":lambda o:o.update(reminder_on=body["_reminder_on"])}
        if name in upd: s.calls.append((name,body)); o=find(); upd[name](o); o["version"]+=1; return await js(None,204)
        if m in("PATCH","DELETE","PUT") or (m=="POST" and (not tail.startswith("rpc/") or re.match(r"(start|decide|record|set|close|create|confirm|save|finalise|add|approve|revoke|return|issue|update|delete|remove)_",name))): s.blocked.append((m,tail)); return await route.abort()
        return await route.continue_()
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(headless=True); ctx=await signed_in_context(b, viewport={"width":W,"height":1800 if W>500 else 900}); page=await ctx.new_page()
        mk=Mock(); await page.route("**/*", mk.handle)
        page.on("pageerror", lambda e: print("PAGEERROR", str(e)[:400])); page.on("console", lambda m: print("CONSOLE", m.text[:400]) if m.type=="error" else None)
        try:
            await page.goto(f"{B}/t/{T}/overview"); await expect(page.get_by_role("main").get_by_role("link",name="Proposal signing")).to_be_visible(timeout=25000)
            await page.goto(f"{B}/t/{T}/opportunities"); l=page.get_by_role("main").get_by_role("link",name="Approval and signing"); await expect(l).to_be_visible(timeout=25000); await l.click()
            await expect(page.get_by_role("heading",name="Proposal approval and signing",level=1)).to_be_visible(timeout=20000); passed("reachable from My Business and Opportunities")
            sm=page.get_by_label("Signing summary"); await expect(sm).to_contain_text("£1,250.50",timeout=20000); await expect(sm).to_contain_text("1 reminder due, 1 past validity"); passed("dashboard shows outstanding value, reminders due and expired validity")
            tr=page.get_by_role("list",name="Signing tracker")
            v=tr.get_by_role("listitem").filter(has_text="ZZ verified tender"); await expect(v).to_contain_text("Signed – verified by DocuSign"); await expect(v).to_contain_text("Purchase order received (PO-77)")
            ot=tr.get_by_role("listitem").filter(has_text="ZZ other tender"); await expect(ot).to_contain_text("Issued by hand, awaiting the signed copy"); await expect(ot).to_contain_text("validity has passed"); await expect(ot).to_contain_text("– due"); passed("verified and hand-issued copies are told apart, with PO, expiry and reminder")
            dm=tr.get_by_role("listitem").filter(has_text="ZZ demo tender"); await expect(dm).to_contain_text("Signed in DocuSign DEMO – test only, not a live signature"); await expect(dm).to_contain_text("DEMO · Signed"); await expect(dm).to_contain_text("demo (test) environment only")
            await expect(dm.get_by_role("link",name="Confirm appointment…")).to_have_count(0); await expect(dm.get_by_role("button",name="Withdraw")).to_be_visible(); await expect(sm).to_contain_text("Signed1"); passed("a DocuSign demo signature is labelled DEMO, is not counted as signed and offers no appointment")
            dsb=page.get_by_role("region",name="DocuSign (demo only)"); await expect(dsb).to_contain_text("Not set up.",timeout=20000)
            for k in ["DOCUSIGN_INTEGRATION_KEY","DOCUSIGN_USER_ID","DOCUSIGN_ACCOUNT_ID","DOCUSIGN_PRIVATE_KEY"]: await expect(dsb.get_by_text(k)).to_be_visible()
            await expect(page.get_by_role("button",name="Send with DocuSign DEMO")).to_have_count(0); passed("DocuSign shows its set-up steps and offers no send while not configured")
            rd=page.get_by_role("region",name="Final copies ready to put forward"); await expect(rd).to_contain_text("ZZ-26-0001-RAI-TND · Rev B"); await expect(rd.get_by_text("Rev A")).to_have_count(0)
            await rd.get_by_role("button",name="Start approval").click(); d=page.get_by_role("dialog",name="Start approval")
            await d.get_by_role("button",name="Start approval").click(); await expect(d.get_by_role("alert")).to_contain_text("authorised signer"); assert not mk.calls
            await d.get_by_role("button",name="Use Pat Lee").click(); await expect(d.get_by_label("Signer's email")).to_have_value("pat@zz-northgate.test"); await d.get_by_role("button",name="Start approval").click()
            me=tr.get_by_role("listitem").filter(has_text="ZZ Station tender"); await expect(me).to_contain_text("Internal review",timeout=10000)
            c=mk.calls[-1][1]; assert c["_revision"]==REV and c["_signer_name"]=="Pat Lee" and c["_signer_email"]=="pat@zz-northgate.test" and c["_tenant"]==T; passed("only the newest copy is offered, and the signer comes from the onboarding form")
            await expect(rd.get_by_text("Rev B")).to_have_count(0); await expect(me.get_by_role("button",name="Record issue by hand")).to_have_count(0)
            await me.get_by_role("button",name="Approve to issue").click(); d=page.get_by_role("dialog",name="Approve to issue"); await d.get_by_role("button",name="Approve to issue").click()
            await expect(me).to_contain_text("Approved internally, not yet issued",timeout=10000); assert mk.calls[-1][1]["_approve"] is True and mk.calls[-1][1]["_expected_version"]==1; passed("internal approval comes before issue")
            await me.get_by_role("button",name="Record issue by hand").click(); d=page.get_by_role("dialog",name="Record issue by hand"); await d.get_by_label("Reminder date (optional)").fill("2026-12-28"); await d.get_by_role("button",name="Record issue by hand").click()
            await expect(me).to_contain_text("Issued by hand, awaiting the signed copy",timeout=10000); await expect(me).to_contain_text("reminder 28/12/2026"); c=mk.calls[-1]; assert c[0]=="record_signing_issue" and c[1]["_reminder_on"]=="2026-12-28"; passed("a manual issue is recorded with a reminder; nothing is sent")
            await me.get_by_role("button",name="Archive signed copy").click(); d=page.get_by_role("dialog",name="Archive signed copy")
            await d.get_by_role("button",name="Archive signed copy").click(); await expect(d.get_by_role("alert")).to_contain_text("Choose the signed PDF."); assert not mk.uploads
            await d.get_by_label("Signed PDF").set_input_files({"name":"signed.pdf","mimeType":"application/pdf","buffer":b"%PDF-1.7 signed stand-in"})
            await d.get_by_label("Signing certificate or audit trail PDF (optional)").set_input_files({"name":"cert.pdf","mimeType":"application/pdf","buffer":b"%PDF-1.7 cert stand-in"})
            await d.get_by_role("button",name="Archive signed copy").click()
            await expect(me).to_contain_text("Signed copy archived by hand – not a verified e-signature",timeout=15000)
            c=mk.calls[-1]; sid=mk.rows[0]["id"]; pre=f"{T}/{OPP}/{sid}/"
            assert c[0]=="record_signed_copy" and c[1]["_signed_path"].startswith(pre) and c[1]["_cert_path"].startswith(pre) and c[1]["_signed_path"]!=c[1]["_cert_path"] and re.fullmatch(r"[0-9a-f]{64}",c[1]["_signed_sha"]) and c[1]["_signed_name"]=="Pat Lee", c
            assert sorted(mk.uploads)==sorted([c[1]["_signed_path"],c[1]["_cert_path"]]); passed("the signed PDF and certificate are stored privately against that exact copy, labelled as archived by hand")
            await expect(me.get_by_role("button",name="Signed PDF")).to_be_visible(); await expect(me.get_by_role("button",name="Certificate")).to_be_visible(); await expect(me.get_by_role("button",name="Original PDF")).to_be_visible()
            await expect(me).to_contain_text("The purchase order is still outstanding and is needed before work starts.")
            href=await me.get_by_role("link",name="Confirm appointment…").get_attribute("href"); assert f"open={OPP}" in href and "act=appoint" in href
            await me.get_by_role("button",name="Purchase order").click(); d=page.get_by_role("dialog",name="Purchase order")
            await d.locator("#sg-po").click(); await page.get_by_role("option",name="Purchase order received").click(); await d.get_by_role("button",name="Purchase order").click()
            await expect(d.get_by_role("alert")).to_contain_text("Enter the purchase order number."); await d.get_by_label("Purchase order number").fill("PO-123"); await d.get_by_role("button",name="Purchase order").click()
            await expect(me).to_contain_text("Purchase order received (PO-123)",timeout=10000); passed("purchase order readiness is recorded")
            await ot.get_by_role("button",name="Record declined").click(); d=page.get_by_role("dialog",name="Record declined"); await d.get_by_role("button",name="Record declined").click(); await expect(d.get_by_role("alert")).to_contain_text("Give a reason.")
            await d.get_by_label("Reason").fill("Fee too high"); await d.get_by_role("button",name="Record declined").click(); await expect(ot).to_contain_text("Declined by the client",timeout=10000); await expect(ot).to_contain_text("Reason: Fee too high")
            await ot.get_by_role("button",name="Withdraw").click(); d=page.get_by_role("dialog",name="Withdraw"); await d.get_by_label("Reason").fill("No longer pursued"); await d.get_by_role("button",name="Withdraw").click(); await expect(ot).to_contain_text("Withdrawn",timeout=10000); passed("decline and withdrawal need a reason and are kept")
            await me.get_by_role("button",name="History").click(); d=page.get_by_role("dialog",name="History"); await expect(d).to_contain_text("Approved internally",timeout=10000); await d.get_by_role("button",name="Close").first.click(); passed("history is time-stamped")
            await me.get_by_role("link",name="Confirm appointment…").click(); ad=page.get_by_role("dialog",name="Confirm appointment"); await expect(ad).to_be_visible(timeout=20000)
            nt=ad.get_by_role("status",name="Proposal and purchase order"); await expect(nt).to_contain_text("Proposal Rev B: Signed copy archived by hand – not a verified e-signature. Purchase order received (PO-123).",timeout=10000)
            await expect(ad.get_by_label("The client has appointed the business for this work, at this fee.")).not_to_be_checked(); assert not any(c[0].startswith("confirm") for c in mk.calls) and not mk.blocked, mk.blocked
            await expect(page).not_to_have_url(re.compile("act=appoint")); passed("the signed record opens the real appointment form with the PO status shown; nothing is confirmed until the person confirms")
            await ad.get_by_role("button",name="Close").first.click(); await page.go_back(); await expect(page.get_by_role("heading",name="Proposal approval and signing",level=1)).to_be_visible(timeout=20000)
            ov=await page.evaluate("document.documentElement.scrollWidth - window.innerWidth"); assert ov<=1, ov; passed(f"no sideways scrolling at {W}px")
            assert not mk.blocked, mk.blocked; passed("no unexpected write was attempted")
        except Exception as e:
            import traceback; print("FAIL", str(e)[:600], traceback.format_exc()[-300:]); print((await page.locator("body").aria_snapshot())[-800:])
        print(f"width {W}: {ok} passed")
        await b.close()
asyncio.run(main())
