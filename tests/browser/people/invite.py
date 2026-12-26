"""Invite to OS on People: fully mocked page checks. Every data request is answered from the made-up people below (see ../strict.py),
the server-side invitation step is replaced by a stand-in that follows the same rules and keeps a list of the emails it would
have sent, and the handler is installed before the first page is opened. No email, login or access is created anywhere.
Run: python3 tests/browser/people/invite.py [width] (1280 by default, 390 for a phone)."""
import asyncio, sys, os, re, json
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from playwright.async_api import async_playwright, expect
from strict import isolated_context, Strict, T, B, U
W=int(sys.argv[1]) if len(sys.argv)>1 else 1280
TOTAL=9; ok=0
def passed(m):
    global ok; ok+=1; print("PASS",m)
P=lambda n,name,email=None,user=None,active=True:{"id":U(n),"full_name":name,"job_title":"ZZ Planner","email":email,"active":active,"user_id":user,"version":1}
M=lambda n,email,status,role="employee":{"id":U(n+100),"user_id":U(n),"email":email,"status":status,"role":role,"commercial_access":False,"invited_at":"2026-12-01T09:00:00+00:00","activated_at":None,"version":1}
class World(Strict):
    def __init__(s):
        super().__init__()
        s.people=[P(11,"ZZ Alex Owner","owner@fictional.test",U(91)),P(12,"ZZ Sam Profile","sam@zz-example.test"),P(13,"ZZ Ivy Pending","ivy@zz-example.test",U(213)),
                  P(14,"ZZ Sue Paused","sue@zz-example.test",U(214)),P(15,"ZZ Ian Left","ian@zz-example.test",active=False),P(16,"ZZ Noa Noemail"),
                  P(17,"ZZ Lin Existing","Lin@zz-example.test"),P(18,"ZZ Dee Elsewhere","dee@zz-example.test"),P(19,"ZZ Kit Blocked","kit@zz-example.test")]
        s.members=[M(91,"owner@fictional.test","active","owner_admin"),M(213,"ivy@zz-example.test","invited"),M(214,"sue@zz-example.test","suspended"),
                   M(217,"lin@zz-example.test","active","resource_manager"),M(219,"kit@zz-example.test","suspended")]
        s.accounts={m["email"]:m["user_id"] for m in s.members}; s.accounts["dee@zz-example.test"]=U(218)   # a login from another business
        s.sent=[]; s.mail_fails=False; s.fn=[]
        s.tables["employees"]=lambda q,u:s.people
        s.posts["employees"]=s.add; s.patches["employees"]=s.patch; s.serverfn=s.invite
    def session(s, tail, u, one):
        if tail=="tenant_memberships" and "tenants(" not in u and "email" in u: return s.members
        return super().session(tail,u,one)
    def add(s, b):
        row=P(300+len(s.people),b["full_name"],b.get("email")); row["job_title"]=b.get("job_title",""); s.people.append(row); return row
    def patch(s, q, b):
        e=next((x for x in s.people if x["id"]==q["id"][0][3:] and str(x["version"])==q["version"][0][3:]),None)
        if not e: return []
        e.update(b); e["version"]+=1; return [{"id":e["id"]}]
    def invite(s, raw):
        """The server step's rules, in the same order as src/lib/members.server.ts."""
        v=re.findall(r'"s":"([^"]*)"',raw); role=next(x for x in v if x in("owner_admin","resource_manager","employee")); mode=next(x for x in v if x in("invite","link"))
        emp=next((x for x in v if re.fullmatch(r"[0-9a-f-]{36}",x) and x!=T),None); email=next(x for x in v if "@" in x)
        s.fn.append({"employee":emp,"email":email,"role":role,"mode":mode})
        no=lambda c:{"result":"refused","code":c}
        if s.role!="owner_admin": return no("NOT_AUTHORISED")
        e=next((x for x in s.people if x["id"]==emp),None)
        if not e: return no("PERSON_NOT_FOUND")
        if not e["active"]: return no("PERSON_INACTIVE")
        if e["user_id"]: return no("ALREADY_LINKED")
        if not e["email"]: return no("EMAIL_MISSING")
        if e["email"].strip().lower()!=email: return no("EMAIL_CHANGED")
        uid=s.accounts.get(email); m=next((x for x in s.members if x["user_id"]==uid),None) if uid else None
        cur=m if m and m["status"] in("active","invited") else None
        if m and m["status"]=="suspended": return no("ACCESS_SUSPENDED")
        if cur and any(x["user_id"]==uid for x in s.people): return no("LOGIN_LINKED_ELSEWHERE")
        if mode=="link":
            if not cur: return no("NO_LOGIN_TO_LINK")
            e["user_id"]=uid; e["version"]+=1; return {"result":"linked","role":cur["role"],"linked":True,"unused":False}
        if cur: return {"result":"confirm_link","status":cur["status"],"role":cur["role"]}
        new=not uid
        if new:
            if s.mail_fails: return no("INVITE_FAILED")
            uid=U(400+len(s.sent)); s.accounts[email]=uid; s.sent.append(email)
        s.members.append(M(int(uid[-4:],16),email,"invited",role)); s.members[-1]["user_id"]=uid
        e["user_id"]=uid; e["version"]+=1; return {"result":"invited" if new else "added","role":role,"linked":True,"unused":new}

async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(headless=True); ctx=await isolated_context(b, viewport={"width":W,"height":1800 if W>500 else 900}); page=await ctx.new_page()
        mk=World(); await page.route("**/*", mk.handle)   # before any page is opened
        page.on("pageerror", lambda e: print("PAGEERROR", str(e)[:400]))
        main_=page.get_by_role("main"); row=lambda name: main_.get_by_role("row").filter(has_text=name)
        dlg=lambda name: page.get_by_role("dialog",name=f"Invite {name} To OS")
        try:
            # 1. Status on every person, and the button only where an invitation is possible
            await page.goto(f"{B}/t/{T}/people"); await expect(row("ZZ Sam Profile").get_by_text("Profile only")).to_be_visible(timeout=60000)
            await expect(row("ZZ Ivy Pending").get_by_text("Invitation pending")).to_be_visible(); await expect(row("ZZ Sue Paused").get_by_text("Login suspended")).to_be_visible()
            await expect(row("ZZ Alex Owner").get_by_text("Login active")).to_be_visible()
            for n in("ZZ Ivy Pending","ZZ Sue Paused","ZZ Alex Owner"): await expect(row(n).get_by_role("button",name="Invite To OS")).to_have_count(0)
            await main_.get_by_role("button",name=re.compile("Show 1 Inactive")).click()
            await expect(row("ZZ Ian Left").get_by_text("Profile only")).to_be_visible(); await expect(row("ZZ Ian Left").get_by_role("button",name="Invite To OS")).to_have_count(0)
            await expect(main_.get_by_role("button",name="Invite To OS")).to_have_count(5)
            if W<500: assert await page.evaluate("document.documentElement.scrollWidth<=window.innerWidth+1"), "the People page scrolls sideways on a phone"
            passed("People shows profile only, invitation pending, active and suspended, and offers Invite to OS only to active people without a login")
            # 2. Inviting an existing person: email prefilled, Employee by default, elevated roles explained, a failed email gives no access, a retry works once
            await row("ZZ Sam Profile").get_by_role("button",name="Invite To OS").click(); d=dlg("ZZ Sam Profile")
            await expect(d.get_by_label("Work Email")).to_have_value("sam@zz-example.test"); await expect(d.get_by_label("Role")).to_have_text("Employee")
            await expect(d.get_by_text("only the projects they are assigned to")).to_be_visible(); await expect(d.locator("input[type=password]")).to_have_count(0)
            await d.get_by_label("Role").click(); await page.get_by_role("option",name="Resource Manager").click(); await expect(d.get_by_text(re.compile("^Elevated access"))).to_be_visible()
            await d.get_by_label("Role").click(); await page.get_by_role("option",name="Owner/Admin").click(); await expect(d.get_by_text(re.compile("^Full access"))).to_be_visible()
            await d.get_by_label("Role").click(); await page.get_by_role("option",name="Resource Manager").click()
            mk.mail_fails=True; await d.get_by_role("button",name="Send Invitation").click()
            await expect(d.get_by_role("alert")).to_contain_text("could not be sent, so no access was given"); assert not mk.sent and len(mk.members)==5
            mk.mail_fails=False; await d.get_by_role("button",name="Send Invitation").evaluate("b => { b.click(); b.click(); }")
            await expect(d.get_by_role("status")).to_contain_text("Invitation email sent to sam@zz-example.test. ZZ Sam Profile follows the link in it to set their own password, then signs in with Resource Manager access.")
            assert mk.sent==["sam@zz-example.test"] and len(mk.fn)==2 and mk.fn[-1]=={"employee":U(12),"email":"sam@zz-example.test","role":"resource_manager","mode":"invite"}, (mk.sent,mk.fn)
            await d.get_by_role("button",name="Done").click(); await expect(row("ZZ Sam Profile").get_by_text("Invitation pending")).to_be_visible(); await expect(row("ZZ Sam Profile").get_by_role("button",name="Invite To OS")).to_have_count(0)
            passed("an existing person is invited with their email prefilled and Employee by default; a failed email gives no access and a double press sends one invitation")
            # 3. No email on the profile: it must be entered and valid, and is saved to the profile first
            await row("ZZ Noa Noemail").get_by_role("button",name="Invite To OS").click(); d=dlg("ZZ Noa Noemail")
            await expect(d.get_by_role("button",name="Send Invitation")).to_be_disabled(); await d.get_by_label("Work Email").fill("noa@"); await d.get_by_role("button",name="Send Invitation").click()
            await expect(d.get_by_role("alert")).to_contain_text("Enter a full work email address"); assert len(mk.fn)==2
            await d.get_by_label("Work Email").fill(" Noa@ZZ-example.test "); await d.get_by_role("button",name="Send Invitation").click()
            await expect(d.get_by_role("status")).to_contain_text("Invitation email sent to noa@zz-example.test"); pt=mk.called("employees")
            assert pt and pt[-1]["body"]=={"email":"noa@zz-example.test"} and mk.fn[-1]["role"]=="employee", (pt,mk.fn[-1])
            await d.get_by_role("button",name="Done").click()
            passed("a person without an email needs a full work email, which is saved to their profile before the invitation")
            # 4. A current login with the same email is linked on request, with no email and no role change
            await row("ZZ Lin Existing").get_by_role("button",name="Invite To OS").click(); d=dlg("ZZ Lin Existing")
            await expect(d.get_by_text("This email already has a login in this business.")).to_be_visible(); await expect(d.get_by_text("Resource Manager, active.")).to_be_visible()
            await expect(d.get_by_label("Role")).to_have_count(0); n=len(mk.sent); await d.get_by_role("button",name="Link Existing Login").click()
            await expect(d.get_by_role("status")).to_contain_text("now linked to the login lin@zz-example.test. Its role (Resource Manager) was not changed.")
            lin=next(m for m in mk.members if m["email"]=="lin@zz-example.test"); assert mk.fn[-1]["mode"]=="link" and lin["role"]=="resource_manager" and len(mk.sent)==n and len([m for m in mk.members if m["email"]=="lin@zz-example.test"])==1
            await d.get_by_role("button",name="Done").click(); await expect(row("ZZ Lin Existing").get_by_text("Login active")).to_be_visible()
            passed("a matching login already in the business is linked only when asked, with no duplicate, no email and its role unchanged")
            # 5. A login from another business is added without an email; a suspended one is refused with where to fix it
            await row("ZZ Dee Elsewhere").get_by_role("button",name="Invite To OS").click(); d=dlg("ZZ Dee Elsewhere"); await d.get_by_role("button",name="Send Invitation").click()
            await expect(d.get_by_role("status")).to_contain_text("already has a login, so no email was sent. ZZ Dee Elsewhere signs in with their existing password"); assert len(mk.sent)==n
            await d.get_by_role("button",name="Done").click()
            await row("ZZ Kit Blocked").get_by_role("button",name="Invite To OS").click(); d=dlg("ZZ Kit Blocked"); await d.get_by_role("button",name="Send Invitation").click()
            await expect(d.get_by_role("alert")).to_contain_text("is suspended in this business. Reactivate it in Settings › Users"); await d.get_by_role("button",name="Cancel").click()
            await expect(row("ZZ Kit Blocked").get_by_text("Profile only")).to_be_visible()
            passed("someone with a login elsewhere is told to sign in as usual and gets no email; a suspended login is refused with where to reactivate it")
            # 6. Adding a person: Save and invite needs a work email; Save profile only never invites
            await main_.get_by_role("button",name="Add Person").click(); a=page.get_by_role("dialog",name="Add Person")
            await a.get_by_label("Create An Onboarding Plan").click(); await a.get_by_label("Full Name").fill("ZZ Tia New"); calls=len(mk.fn); posts=len(mk.called("employees"))
            await expect(a.get_by_label("Role")).to_have_text("Employee")
            await a.get_by_role("button",name="Save And Invite").click(); await expect(page.get_by_text("To invite this person, enter their full work email")).to_be_visible()
            assert len(mk.called("employees"))==posts and len(mk.fn)==calls
            await a.get_by_label("Work Email (Needed To Invite)").fill("tia@zz-example.test"); await a.get_by_role("button",name="Save And Invite").click()
            await expect(page.get_by_text(re.compile("Invitation email sent to tia@zz-example.test"))).to_be_visible(timeout=15000)
            assert mk.fn[-1]["role"]=="employee" and mk.sent[-1]=="tia@zz-example.test"; await expect(row("ZZ Tia New").get_by_text("Invitation pending")).to_be_visible()
            await main_.get_by_role("button",name="Add Person").click(); a=page.get_by_role("dialog",name="Add Person"); await a.get_by_label("Create An Onboarding Plan").click()
            await a.get_by_label("Full Name").fill("ZZ Uma Later"); await a.get_by_label("Work Email (Needed To Invite)").fill("uma@zz-example.test"); calls=len(mk.fn)
            await a.get_by_role("button",name="Save Profile Only").click(); await expect(row("ZZ Uma Later").get_by_text("Profile only")).to_be_visible(timeout=15000)
            assert len(mk.fn)==calls and "uma@zz-example.test" not in mk.sent
            passed("Add person offers Save and invite or Save profile only; inviting needs a work email and profile only sends nothing")
            # 7. The profile is kept when the invitation fails, and the person can be invited again from their row
            await main_.get_by_role("button",name="Add Person").click(); a=page.get_by_role("dialog",name="Add Person"); await a.get_by_label("Create An Onboarding Plan").click()
            await a.get_by_label("Full Name").fill("ZZ Vic Retry"); await a.get_by_label("Work Email (Needed To Invite)").fill("vic@zz-example.test"); mk.mail_fails=True
            await a.get_by_role("button",name="Save And Invite").click()
            await expect(page.get_by_text(re.compile("ZZ Vic Retry's profile was saved, but no invitation was sent"))).to_be_visible(timeout=15000); mk.mail_fails=False
            assert len([x for x in mk.people if x["full_name"]=="ZZ Vic Retry"])==1
            await row("ZZ Vic Retry").get_by_role("button",name="Invite To OS").click(); d=dlg("ZZ Vic Retry"); await d.get_by_role("button",name="Send Invitation").click()
            await expect(d.get_by_role("status")).to_contain_text("Invitation email sent to vic@zz-example.test"); await d.get_by_role("button",name="Done").click()
            assert len([x for x in mk.people if x["full_name"]=="ZZ Vic Retry"])==1 and mk.sent.count("vic@zz-example.test")==1
            passed("when the invitation fails after the profile is saved, the profile is kept once and the person is invited again from their row")
            # 8. The profile page: status, the button for a profile-only person, and Settings > Users still works
            await page.goto(f"{B}/t/{T}/people/{U(19)}"); await expect(main_.get_by_role("heading",name="OS Access")).to_be_visible(timeout=60000)
            await expect(main_.get_by_text("Profile only")).to_be_visible(); await expect(main_.get_by_role("button",name="Invite To OS")).to_be_visible()
            await page.goto(f"{B}/t/{T}/people/{U(13)}"); await expect(main_.get_by_text("Invitation pending")).to_be_visible(timeout=60000)
            await expect(main_.get_by_text(re.compile("Signs in as ivy@zz-example.test. They haven't signed in yet"))).to_be_visible(); await expect(main_.get_by_role("button",name="Invite To OS")).to_have_count(0)
            await page.goto(f"{B}/t/{T}/settings/users"); await expect(main_.get_by_role("button",name="Invite Person")).to_be_visible(timeout=60000); await expect(main_.get_by_role("cell",name="sam@zz-example.test",exact=True)).to_be_visible()
            passed("a profile shows its access status and Invite to OS when it has no login, and Settings > Users still lists and invites")
            # 9. A Resource Manager sees no access status, no Invite to OS and the plain Add person, and the server step refuses them
            mk.role="resource_manager"; mk.urls.clear(); calls=len(mk.fn); await page.goto(f"{B}/t/{T}/people")
            await expect(row("ZZ Kit Blocked")).to_be_visible(timeout=60000); await expect(main_.get_by_role("button",name="Invite To OS")).to_have_count(0); await expect(main_.get_by_text("Profile only")).to_have_count(0)
            await main_.get_by_role("button",name="Add Person").click(); a=page.get_by_role("dialog",name="Add Person")
            await expect(a.get_by_role("button",name="Add Person")).to_be_visible(); await expect(a.get_by_role("button",name="Save And Invite")).to_have_count(0); await expect(a.get_by_label("Role")).to_have_count(0)
            assert not [u for u in mk.urls if u.startswith("tenant_memberships") and "email" in u], [u[:120] for u in mk.urls if u.startswith("tenant_memberships")]
            assert mk.invite('"s":"%s","s":"kit@zz-example.test","s":"owner_admin","s":"invite"'%U(19))=={"result":"refused","code":"NOT_AUTHORISED"} and len(mk.sent)==4
            passed("a Resource Manager gets no access status, no Invite to OS and no invite option when adding, and login details are not requested for them")
        except Exception as e:
            print("FAIL", str(e).split("Call log")[0][:900]); print((await page.locator("body").aria_snapshot())[:3000]); print("fn",mk.fn[-2:])
        clean=mk.report(); print(f"width {W}: {ok} passed of {TOTAL};", "nothing reached the database; emails the stand-in would have sent:" if clean else "CHECK THE LISTS ABOVE", mk.sent)
        await page.unroute_all(behavior="ignoreErrors"); await b.close()
        assert clean and ok==TOTAL, f"{ok} checks passed"
if __name__=="__main__": asyncio.run(main())
