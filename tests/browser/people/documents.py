"""Documents & policies: page checks with made-up people, documents and a made-up PDF. Every read the pages make is mocked and every
save (upload, issue, add people, acknowledge) is kept in this script's memory, so nothing reaches the database or file storage.
Run: python3 tests/browser/people/documents.py [width] (1280 by default, 390 for a phone)."""
import asyncio, sys, json, re, uuid
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
from urllib.parse import urlparse, parse_qs
from playwright.async_api import async_playwright, expect
from lovable_playwright_defaults import signed_in_context
W=int(sys.argv[1]) if len(sys.argv)>1 else 1280
PHONE=W<768
T="9dc6a64c-5c2c-4b23-885c-a1fed0adc2a7"; B="http://localhost:8080"
TD=datetime.now(ZoneInfo("Europe/London")).date()
d=lambda n:(TD+timedelta(days=n)).isoformat(); uk=lambda n:(TD+timedelta(days=n)).strftime("%d/%m/%Y")
E1,E2,E3,E4=[str(uuid.UUID(int=0xE50+i)) for i in range(4)]
PEOPLE=[(E1,"ZZ Alex Planner",True),(E2,"ZZ Bea Parttime",True),(E3,"ZZ Cy Nologin",False),(E4,"ZZ Dee Full",True)]
NAME={i:n for i,n,_ in PEOPLE}
F1=str(uuid.UUID(int=0xF50)); PDF=b"%PDF-1.4\n% made-up test file\n"
ok=0
def passed(m):
    global ok; ok+=1; print("PASS",m)
class S: role=None; fail=False; fail_issue=False; versions=[]; assign=[]; uploads=[]; downloads=[]; calls=[]; blocked=[]
PERSON=lambda i,n,l:{"id":i,"full_name":n,"job_title":"ZZ Planner","email":None,"active":True,"user_id":str(uuid.UUID(int=int(uuid.UUID(i))+0x1000)) if l else None,"version":1}
def vrow(v): return {**v,"latest":not any(x["document_id"]==v["document_id"] and x["version_no"]>v["version_no"] for x in S.versions)}
async def handle(route):
    r=route.request; u=r.url
    if "supabase.co" not in u or "/auth/" in u: return await route.continue_()
    m=r.method; pu=urlparse(u); tail=pu.path.split("/v1/")[-1]; q=parse_qs(pu.query); name=tail.replace("rpc/","")
    js=lambda body,status=200: route.fulfill(status=status, content_type="application/json", body=json.dumps(body))
    eq=lambda k:q.get(k,["eq."])[0][3:]
    if "/storage/v1/" in pu.path:
        path=re.sub(r"^object/(authenticated/|public/)?","",tail)
        assert path.startswith("hr-documents/"+T+"/") or path.startswith("employee-documents/"+T+"/"), path
        if m=="POST": S.uploads.append(path); return await js({"Key":path,"Id":str(uuid.uuid4())})
        if m=="GET": S.downloads.append(path); return await route.fulfill(status=200, content_type="application/pdf", body=PDF)
        S.blocked.append((m,tail)); return await route.abort()
    if m in("GET","HEAD"):
        if tail=="employees":
            if "user_id" in q: return await js({**PERSON(E1,"ZZ Alex Planner",True),"user_id":eq("user_id")})
            return await js([PERSON(i,n,l) for i,n,l in PEOPLE if S.role!="employee" or i==E1])
        if tail=="employee_documents":
            if eq("employee_id")==E2 and eq("kind")=="contract": return await js([{"id":F1,"kind":"contract","title":"","period_start":None,"period_end":None,"effective_on":"2026-01-05","storage_path":f"{T}/{E2}/contract/{F1}.pdf","file_name":"zz-bea-contract.pdf","size_bytes":2048,"uploaded_at":"2026-01-02T09:00:00Z","voided_at":None,"void_reason":""}])
            return await js([])
        if tail in("working_patterns","training_records","check_ins","check_in_actions","performance_reviews","timesheets","diary_entries","allocations","internal_allocations","diary_whereabouts","line_managers","employee_private_profiles","leave_periods","leave_requests","calendar_closures"): return await js([])
        if tail=="tenant_memberships" and S.role and "commercial_access" in u and "role" in u and "email" not in u: return await js({"id":str(uuid.UUID(int=400)),"role":S.role,"status":"active","commercial_access":False})
        return await route.continue_()
    body=r.post_data_json if r.post_data else None
    if name=="hr_document_register":
        assert body=={"_tenant":T}, body; S.calls.append(("register",))
        if S.fail: return await js({"message":"boom","code":"XX000"},500)
        return await js({"versions":[vrow(v) for v in S.versions],"assignments":[{**a,"full_name":NAME[a["employee_id"]],"active":True,"linked":a["employee_id"]!=E3} for a in S.assign]})
    if name=="employee_hr_documents":
        assert body["_tenant"]==T, body; e=body["_employee"]
        return await js({"items":[{**vrow(v),"assignment_id":a["id"],"assigned_at":a["assigned_at"],"acknowledged_at":a["acknowledged_at"]} for a in S.assign if a["employee_id"]==e for v in S.versions if v["version_id"]==a["version_id"]]})
    if name=="issue_hr_document":
        assert set(body)=={"_tenant","_request","_document","_version","_kind","_title","_version_label","_file_name","_employee_document","_acknowledge_by","_review_on","_recipients","_expected_versions"} and body["_tenant"]==T and uuid.UUID(body["_request"]) and body["_recipients"], body
        S.calls.append(("issue",body["_request"],body["_version_label"],tuple(body["_recipients"]),body["_expected_versions"],body["_employee_document"]))
        if not any(v["request_id"]==body["_request"] for v in S.versions):
            have=[v for v in S.versions if v["document_id"]==body["_document"]]
            if len(have)!=body["_expected_versions"]: return await js({"message":"STALE_RECORD: another version was issued since this was opened","code":"P0001"},400)
            contract=body["_kind"]=="contract"; path=f"{T}/{body['_document']}/{body['_version']}.pdf"
            if contract: assert body["_employee_document"]==F1 and body["_recipients"]==[E2], body
            else: assert body["_employee_document"] is None and "hr-documents/"+path in S.uploads, (body,S.uploads)
            S.versions.append({"version_id":body["_version"],"document_id":body["_document"],"kind":have[0]["kind"] if have else body["_kind"],"title":have[0]["title"] if have else body["_title"],"employee_id":E2 if contract else None,"version_no":len(have)+1,"version_label":body["_version_label"],"file_name":"zz-bea-contract.pdf" if contract else body["_file_name"],"size_bytes":2048,"acknowledge_by":body["_acknowledge_by"],"review_on":body["_review_on"],"issued_at":"2026-12-21T10:00:00Z","issued_by_name":"ZZ Owner","bucket":"employee-documents" if contract else "hr-documents","path":f"{T}/{E2}/contract/{F1}.pdf" if contract else path,"request_id":body["_request"]})
            for e in body["_recipients"]: S.assign.append({"id":str(uuid.uuid4()),"version_id":body["_version"],"employee_id":e,"assigned_at":"2026-12-21T10:00:00Z","acknowledged_at":None})
        if S.fail_issue: S.fail_issue=False; return await js({"message":"boom","code":"XX000"},500)  # saved, but the reply is lost
        return await js(body["_version"])
    if name=="add_hr_document_recipients":
        assert set(body)=={"_tenant","_version","_recipients"}, body; S.calls.append(("add",tuple(body["_recipients"])))
        for e in body["_recipients"]:
            if not any(a["version_id"]==body["_version"] and a["employee_id"]==e for a in S.assign): S.assign.append({"id":str(uuid.uuid4()),"version_id":body["_version"],"employee_id":e,"assigned_at":"2026-12-21T10:30:00Z","acknowledged_at":None})
        return await js(len(body["_recipients"]))
    if name=="acknowledge_hr_document":
        assert set(body)=={"_tenant","_assignment","_version"}, body
        a=[x for x in S.assign if x["id"]==body["_assignment"]][0]; assert a["version_id"]==body["_version"] and a["employee_id"]==E1 and a["acknowledged_at"] is None, (body,a)
        a["acknowledged_at"]="2026-12-21T11:30:00Z"; S.calls.append(("ack",a["id"],body["_version"])); return await js(None)
    if name=="approval_summary": return await js({"approver":S.role!="employee","admin":S.role!="employee","time_on":True,"timesheets":0,"leave":0})
    if name=="approval_inbox": return await js({"admin":S.role!="employee","time_on":True,"leave":[],"timesheets":[]})
    if name in("my_manager_flags","manager_flag_inbox","availability_blocks","my_project_client_names","leave_calendar_conflicts"): return await js([])
    if name=="employee_onboarding": return await js({"role":"none","me":E1,"plans":[],"mine":None})
    if name=="training_matrix": return await js({"scope":"none","can_edit":False,"me":E1,"people":[],"records":[]})
    if name=="sickness_records": return await js({"records":[],"events":[]})
    if name=="my_line_manager": return await js(None)
    if m in("PATCH","DELETE","PUT") or (m=="POST" and (not tail.startswith("rpc/") or re.match(r"(set|record|create|confirm|generate|issue|cancel|save|reverse|update|delete|remove|add|move|decide|request|raise|resolve|start|change|withdraw|acknowledge|register|void)_",name))): S.blocked.append((m,tail)); return await route.abort()
    return await route.continue_()
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(headless=True); ctx=await signed_in_context(b, viewport={"width":W,"height":1800 if not PHONE else 900}); page=await ctx.new_page()
        await page.route("**/*", handle)
        page.on("pageerror", lambda e: print("PAGEERROR", str(e)[:400])); page.on("console", lambda m: print("CONSOLE", m.text[:300]) if m.type=="error" and "404" not in m.text and "400" not in m.text and "500" not in m.text else None)
        main_=page.locator("main")
        shot=lambda n: page.screenshot(path=f"/tmp/browser/documents/{n}_{W}.png")
        totals=page.get_by_role("region",name="Acknowledgement totals"); attn=page.get_by_role("region",name="Needs attention"); rev=page.get_by_role("region",name="Review before issuing")
        art=lambda t: page.get_by_role("article",name=t,exact=True)
        tick=lambda scope,n: scope.get_by_role("checkbox",name=n).click()
        pdf=lambda n:{"name":n,"mimeType":"application/pdf","buffer":PDF}
        issues=lambda:[c for c in S.calls if c[0]=="issue"]
        try:
            # ===== Owner/Admin: empty register, checks before anything is sent =====
            await page.goto(f"{B}/t/{T}/people/documents"); await expect(main_.get_by_text("No documents have been issued yet.")).to_be_visible(timeout=40000)
            for x in ["Pending0","Overdue0","Acknowledged0","Expired0","Due in 30 days0"]: await expect(totals).to_contain_text(x)
            await expect(attn).to_contain_text("Nothing is overdue, expired or due within 30 days."); await expect(attn).to_contain_text("No emails or messages are sent.")
            await main_.get_by_role("button",name="Issue a document").click(); form=page.get_by_role("form",name="Issue a document"); go=form.get_by_role("button",name="Review before issuing")
            await go.click()
            for x in ["Give the document a title.","Give the version, for example v1.0 or 2026.","Choose the PDF file.","Choose at least one person."]: await expect(form.get_by_role("alert")).to_contain_text(x)
            await expect(form).to_contain_text("Who receives it (0 chosen)"); await expect(form.get_by_role("checkbox",name="ZZ Cy Nologin (no login yet)")).to_be_visible()
            for n in ["ZZ Alex Planner","ZZ Bea Parttime","ZZ Dee Full"]: await expect(form.get_by_role("checkbox",name=n)).not_to_be_checked()
            await form.get_by_label("Title").fill("ZZ Expenses policy"); await form.get_by_label("Version").fill("v1.0"); await form.get_by_label("PDF file").set_input_files({"name":"notes.txt","mimeType":"text/plain","buffer":b"hello"})
            await tick(form,"ZZ Alex Planner"); await form.get_by_label("Acknowledge by (optional)").fill(d(-1)); await go.click()
            await expect(form.get_by_role("alert")).to_contain_text("Choose a PDF file."); await expect(form.get_by_role("alert")).to_contain_text("The acknowledge-by date must be today or later."); await expect(rev).to_have_count(0)
            assert not S.uploads and not issues(), (S.uploads,S.calls); passed("register starts empty; a missing title, version, file or person, a non-PDF and a past date are refused on screen, nobody is pre-chosen and nothing is sent")

            # ===== Review, then issue with a lost reply and a retry =====
            await form.get_by_label("PDF file").set_input_files(pdf("expenses.pdf")); await form.get_by_label("Acknowledge by (optional)").fill(d(10)); await form.get_by_label("Expiry or review date (optional)").fill(d(200)); await tick(form,"ZZ Bea Parttime")
            await expect(form).to_contain_text("Who receives it (2 chosen)"); await go.click(); await expect(rev).to_be_visible()
            for x in ["ZZ Expenses policy · Policy","v1.0","expenses.pdf",uk(10),uk(200),"Going to 2 people","Nothing is emailed","must acknowledge it themselves"]: await expect(rev).to_contain_text(x)
            await expect(rev.get_by_role("list",name="People who will receive this").get_by_role("listitem")).to_have_text(["ZZ Alex Planner","ZZ Bea Parttime"])
            assert not S.uploads and not issues(), "nothing may be sent before the review is confirmed"; await shot("review")
            S.fail_issue=True; await rev.get_by_role("button",name="Issue to 2 people").click(); await expect(page.get_by_text("boom").first).to_be_visible()
            await rev.get_by_role("button",name="Issue to 2 people").click(); await expect(rev).to_have_count(0)
            a1=art("ZZ Expenses policy"); await expect(a1).to_contain_text("0 acknowledged · 2 pending · 0 overdue")
            i=issues(); assert len(i)==2 and i[0][1]==i[1][1] and i[0][3]==(E1,E2) and i[0][4]==0 and len(S.versions)==1 and len(S.assign)==2 and len(S.uploads)==1, (i,S.uploads)
            await expect(a1).to_contain_text("Policy · current version v1.0 · issued 21/12/2026 10:00 by ZZ Owner"); await expect(a1).to_contain_text(f"Acknowledge by {uk(10)} · expiry or review {uk(200)}"); await expect(totals).to_contain_text("Pending2")
            await page.reload(); await expect(art("ZZ Expenses policy")).to_contain_text("2 pending", timeout=40000)
            passed("the review names the document, version, file, dates and exactly the chosen people; nothing is uploaded or issued before it is confirmed; a lost reply and a retry issue one version once, still there after a refresh")
            async with page.expect_download() as dl: await a1.get_by_role("button",name="Open PDF").click()
            assert (await dl.value).suggested_filename=="expenses.pdf" and S.downloads==[S.uploads[0]], S.downloads
            passed("the Owner/Admin opens the issued PDF through the signed-in private download, not a link")

            # ===== The person: sees it in My Space, opens it, and acknowledges that exact version themselves =====
            await page.goto(f"{B}/t/{T}/people/me"); card=page.get_by_role("region",name="Documents to acknowledge"); await expect(card).to_contain_text("1 document to acknowledge", timeout=40000); await expect(card).to_contain_text("ZZ Expenses policy (v1.0)")
            await card.get_by_role("button",name="Open documents").click(); await expect(page).to_have_url(re.compile(r"section=documents$"))
            lst=page.get_by_role("list",name="Issued documents"); row=lst.get_by_role("listitem").filter(has_text="version v1.0")
            await expect(row).to_contain_text("ZZ Expenses policy · Policy · version v1.0"); await expect(row).to_contain_text(f"acknowledge by {uk(10)}"); await expect(row).to_contain_text("Pending")
            await expect(main_).to_contain_text("It is not a signature, and a new version needs acknowledging again.")
            ackb=row.get_by_role("button",name="Acknowledge receipt"); await expect(ackb).to_be_disabled()
            async with page.expect_download() as dl: await row.get_by_role("button",name="Open PDF").click()
            assert (await dl.value).suggested_filename=="expenses.pdf"; await expect(ackb).to_be_disabled()
            assert all(a["acknowledged_at"] is None for a in S.assign), "opening the PDF must not acknowledge it"
            await tick(row,"I have received ZZ Expenses policy, version v1.0"); await ackb.click()
            await expect(row).to_contain_text("Acknowledged 21/12/2026 11:30"); await expect(row.get_by_role("button",name="Acknowledge receipt")).to_have_count(0)
            mine=[a for a in S.assign if a["employee_id"]==E1][0]; assert [c for c in S.calls if c[0]=="ack"]==[("ack",mine["id"],S.versions[0]["version_id"])], S.calls
            await page.reload(); await expect(row).to_contain_text("Acknowledged 21/12/2026 11:30", timeout=40000)
            await page.goto(f"{B}/t/{T}/people/me"); await expect(page.get_by_role("region",name="Today")).to_be_visible(timeout=40000); await expect(card).to_have_count(0)
            await shot("my_space"); passed("My Space shows the document to acknowledge; opening the PDF does not acknowledge it; the person ticks and confirms for that exact version, it is timestamped, kept after a refresh and the reminder goes")

            # ===== Register after the acknowledgement =====
            await page.goto(f"{B}/t/{T}/people/documents"); a1=art("ZZ Expenses policy"); await expect(a1).to_contain_text("1 acknowledged · 1 pending · 0 overdue", timeout=40000)
            v1=a1.get_by_role("list",name="ZZ Expenses policy version v1.0"); rows=v1.get_by_role("listitem")
            await expect(rows.filter(has_text="ZZ Alex Planner")).to_contain_text("AcknowledgedAcknowledged 21/12/2026 11:30"); await expect(rows.filter(has_text="ZZ Bea Parttime")).to_contain_text("PendingAssigned 21/12/2026 10:00, not acknowledged")
            await expect(rows.first).to_contain_text("ZZ Bea Parttime"); await expect(totals).to_contain_text("Pending1"); await expect(totals).to_contain_text("Acknowledged1")
            passed("the register lists each person against the version with pending first, and the acknowledgement with its date and time")

            # ===== A new version needs fresh acknowledgement; history kept =====
            await a1.get_by_role("button",name="Issue new version").click(); nf=page.get_by_role("form",name="Issue a new version of ZZ Expenses policy"); ngo=nf.get_by_role("button",name="Review before issuing")
            await expect(nf.get_by_label("Title")).to_be_disabled(); await expect(nf.get_by_label("Type")).to_be_disabled(); await expect(nf).to_contain_text("Who receives it (0 chosen)")
            await nf.get_by_label("Version").fill(" V1.0 "); await nf.get_by_label("PDF file").set_input_files(pdf("expenses-v2.pdf")); await tick(nf,"ZZ Dee Full"); await ngo.click()
            await expect(nf.get_by_role("alert")).to_contain_text("Version V1.0 has already been issued for this document."); await expect(rev).to_have_count(0)
            await nf.get_by_label("Version").fill("v2.0"); await nf.get_by_role("button",name="Choose the people on version v1.0").click(); await expect(nf).to_contain_text("Who receives it (2 chosen)"); await tick(nf,"ZZ Dee Full"); await ngo.click()
            await expect(rev).to_contain_text("Acknowledge byNo date set"); await rev.get_by_role("button",name="Issue to 3 people").click(); await expect(rev).to_have_count(0)
            a1=art("ZZ Expenses policy"); await expect(a1).to_contain_text("current version v2.0"); await expect(a1).to_contain_text("0 acknowledged · 3 pending · 0 overdue")
            assert issues()[-1][2:5]==("v2.0",(E1,E2,E4),1) and len(S.uploads)==2, issues()[-1]
            await a1.get_by_text("Earlier versions (1)").click(); old=a1.get_by_role("list",name="ZZ Expenses policy version v1.0").get_by_role("listitem")
            await expect(old.filter(has_text="ZZ Alex Planner")).to_contain_text("Acknowledged 21/12/2026 11:30"); await expect(old.filter(has_text="ZZ Bea Parttime")).to_contain_text("Not acknowledged (superseded)")
            await page.goto(f"{B}/t/{T}/people/me?section=documents"); items=page.get_by_role("list",name="Issued documents").get_by_role("listitem"); await expect(items).to_have_count(2, timeout=40000)
            await expect(items.nth(0)).to_contain_text("version v2.0"); await expect(items.nth(0).get_by_role("button",name="Acknowledge receipt")).to_be_disabled(); await expect(items.nth(0).get_by_role("checkbox",name="I have received ZZ Expenses policy, version v2.0")).not_to_be_checked()
            await expect(items.nth(1)).to_contain_text("version v1.0"); await expect(items.nth(1)).to_contain_text("Acknowledged 21/12/2026 11:30"); await expect(items.nth(1).get_by_role("button",name="Acknowledge receipt")).to_have_count(0)
            await shot("versions"); passed("a repeated version name is refused; version two goes only to the people chosen and starts with nobody acknowledged; the earlier acknowledgement stays in history and the person is asked again for the new version")

            # ===== Add people to the current version; overdue, due and expired reminders =====
            await page.goto(f"{B}/t/{T}/people/documents"); a1=art("ZZ Expenses policy"); await a1.get_by_role("button",name="Add people").click(timeout=40000); grp=a1.get_by_role("group",name="Add people to ZZ Expenses policy")
            await expect(grp.get_by_role("checkbox")).to_have_count(1); await expect(grp.get_by_role("button",name="Add 0 people")).to_be_disabled(); await tick(grp,"ZZ Cy Nologin (no login yet)"); await grp.get_by_role("button",name="Add 1 person").click()
            await expect(a1).to_contain_text("0 acknowledged · 4 pending · 0 overdue"); await expect(a1).to_contain_text("ZZ Cy Nologin · no login yet"); assert [c for c in S.calls if c[0]=="add"]==[("add",(E3,))], S.calls
            S.versions[1]["acknowledge_by"]=d(-1); S.versions[1]["review_on"]=d(12); await page.reload()
            await expect(attn).to_contain_text(f"ZZ Expenses policy (v2.0) reaches its expiry or review date on {uk(12)}.", timeout=40000); await expect(attn).to_contain_text(f"ZZ Expenses policy (v2.0): 4 people have not acknowledged it by {uk(-1)}")
            for x in ["Pending0","Overdue4","Expired0","Due in 30 days1"]: await expect(totals).to_contain_text(x)
            await expect(art("ZZ Expenses policy")).to_contain_text("Expiry or review within 30 days"); await expect(art("ZZ Expenses policy").get_by_role("list",name="ZZ Expenses policy version v2.0").get_by_role("listitem").first).to_contain_text("Overdue")
            S.versions[1]["review_on"]=d(-3); await page.reload(); await expect(attn).to_contain_text(f"ZZ Expenses policy (v2.0) passed its expiry or review date on {uk(-3)}.", timeout=40000)
            for x in ["Expired1","Due in 30 days0"]: await expect(totals).to_contain_text(x)
            await expect(art("ZZ Expenses policy")).to_contain_text("Expiry or review date passed"); await shot("register")
            await page.goto(f"{B}/t/{T}/people/me"); await expect(page.get_by_role("region",name="Documents to acknowledge")).to_contain_text("1 document to acknowledge · 1 overdue", timeout=40000)
            passed("only people not already on the version can be added; overdue acknowledgements, a review date within 30 days and a passed date each show as in-app reminders and totals, and the person sees theirs as overdue")

            # ===== Contract: one person, their stored contract, never in bulk =====
            await page.goto(f"{B}/t/{T}/people/documents"); await main_.get_by_role("button",name="Issue a document").click(timeout=40000); form=page.get_by_role("form",name="Issue a document"); go=form.get_by_role("button",name="Review before issuing")
            await form.get_by_label("Type").select_option("contract"); await expect(form.get_by_role("checkbox")).to_have_count(0); await expect(form.get_by_label("PDF file")).to_have_count(0); await expect(form).to_contain_text("Contracts are never issued in bulk.")
            await form.get_by_label("Title").fill("ZZ Contract of employment"); await form.get_by_label("Version").fill("2026"); await go.click(); await expect(form.get_by_role("alert")).to_contain_text("A contract is issued to one person.")
            await form.get_by_label("Person").select_option(E2); await go.click(); await expect(form.get_by_role("alert")).to_contain_text("Choose the contract already stored for that person.")
            await form.get_by_label("Stored contract").select_option(F1); await go.click(); await expect(rev).to_contain_text("zz-bea-contract.pdf"); await expect(rev.get_by_role("list",name="People who will receive this").get_by_role("listitem")).to_have_text(["ZZ Bea Parttime"])
            await rev.get_by_role("button",name="Issue to ZZ Bea Parttime").click(); a2=art("ZZ Contract of employment"); await expect(a2).to_contain_text("Employment contract · current version 2026")
            await expect(a2).to_contain_text("0 acknowledged · 1 pending · 0 overdue"); await expect(a2.get_by_role("button",name="Add people")).to_have_count(0)
            assert issues()[-1][3:]==((E2,),0,F1) and len(S.uploads)==2, issues()[-1]
            passed("a contract goes to one chosen person using the contract already stored for them: no people list, no second upload and no way to add others")

            # ===== Who can see what =====
            await page.goto(f"{B}/t/{T}/people/{E2}?section=documents"); other=page.get_by_role("list",name="Issued documents"); await expect(other.get_by_role("listitem")).to_have_count(3, timeout=40000)
            await expect(main_).to_contain_text("Only ZZ Bea Parttime can acknowledge them; nobody can do it on their behalf."); await expect(other.get_by_role("button",name="Acknowledge receipt")).to_have_count(0); await expect(other.get_by_role("checkbox")).to_have_count(0)
            S.fail=True; await page.goto(f"{B}/t/{T}/people/documents"); await expect(main_.get_by_role("alert")).to_contain_text("The documents register didn't load. Nothing has been changed.", timeout=40000)
            S.fail=False; await main_.get_by_role("button",name="Try again").click(); await expect(art("ZZ Contract of employment")).to_be_visible()
            await page.goto(f"{B}/t/{T}/people"); await expect(page.get_by_role("link",name="Documents & policies")).to_have_attribute("href",re.compile(r"/people/documents$"), timeout=40000)
            S.role="employee"; n=len([c for c in S.calls if c[0]=="register"]); await page.goto(f"{B}/t/{T}/people/documents"); await expect(main_).to_contain_text("Documents & policies is for Owner/Admins", timeout=40000)
            await expect(main_).to_contain_text("Documents issued to you are in My Space"); await expect(main_.get_by_role("button",name="Issue a document")).to_have_count(0)
            await page.goto(f"{B}/t/{T}/people"); await expect(main_.get_by_role("link",name="Leave & absence calendar")).to_be_visible(timeout=40000); await expect(page.get_by_role("link",name="Documents & policies")).to_have_count(0)
            assert len([c for c in S.calls if c[0]=="register"])==n, "an employee's page must not ask for the register"
            await page.goto(f"{B}/t/{T}/people/me?section=documents"); await expect(page.get_by_role("list",name="Issued documents").get_by_role("listitem")).to_have_count(2, timeout=40000)
            passed("an Owner/Admin can read a person's issued documents but cannot acknowledge for them; a failed register load can be retried; an employee gets no register, no link and no issue button, only their own documents in My Space")
            assert not S.blocked, S.blocked; assert [c[0] for c in S.calls if c[0]!="register"]==["issue","issue","ack","issue","add","issue"], S.calls; passed("only the expected saves were made, and they stayed in this script")
        except Exception as e:
            print("FAIL", type(e).__name__, str(e)[:1800]); print((await page.locator("body").aria_snapshot())[:6000]); await page.screenshot(path="/tmp/browser/documents/failure.png"); await b.close(); sys.exit(1)
        await b.close(); print(f"RESULT {ok} passed at {W}px")
asyncio.run(main())
