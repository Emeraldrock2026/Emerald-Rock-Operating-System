"""People > Add person > "Save and invite", and the sign-in status beside each person, checked on the real People screen.
Sign-in is synthetic, every read and save is answered here from made-up people, and the invitation server call is answered
here too, so no invitation or reset email is sent and nothing reaches the database or the sign-in service. The handler is
installed before the first page is opened. Run: python3 tests/browser/people/add_and_invite.py [1280|390]."""
import asyncio, sys, os, json, re
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "onboarding"))
from urllib.parse import urlparse
from playwright.async_api import async_playwright, expect
from strict import Strict, T, B, U, isolated_context
from tss import dec, reply
W=int(sys.argv[1]) if len(sys.argv)>1 else 1280
OUT="/tmp/browser/add-and-invite"; os.makedirs(OUT, exist_ok=True)
ME=U(91); ELI_U,SUE_U,PIA_U=U(92),U(93),U(94)
ok=0
def passed(m):
    global ok; ok+=1; print("PASS",m)
P=lambda i,name,email,user=None,active=True:{"id":U(200+i),"full_name":name,"job_title":"ZZ Planner","email":email,"active":active,"user_id":user,"version":1}
M=lambda i,user,email,role,status:{"id":U(300+i),"user_id":user,"email":email,"role":role,"status":status,"commercial_access":False,"invited_at":"2026-12-23T09:00:00Z","activated_at":None if status=="invited" else "2026-12-23T09:05:00Z","version":1}
class World(Strict):
    def __init__(s, role="owner_admin"):
        super().__init__(role=role, commercial=role=="owner_admin", modules=("clients_projects","resource_planning","commercial","timesheets"))
        s.people=[P(1,"ZZ Olive Owner","owner@fictional.test",ME if role=="owner_admin" else U(90)),
                  P(2,"ZZ Eli Employee",None,ELI_U if role=="owner_admin" else ME),
                  P(3,"ZZ Sue Suspended","sue@fictional.test",SUE_U),
                  P(4,"ZZ Pia Pending","pia@fictional.test",PIA_U),
                  P(5,"ZZ Dee Duplicate","Dee@Fictional.test"),
                  P(6,"ZZ Ian Inactive","ian@fictional.test",active=False),
                  P(7,"ZZ Una Unlinked","una@fictional.test")]
        s.members=[M(1,ME,"owner@fictional.test","owner_admin","active"),M(2,ELI_U,"eli@fictional.test","employee","active"),
                   M(3,SUE_U,"sue@fictional.test","employee","suspended"),M(4,PIA_U,"pia@fictional.test","employee","invited"),
                   M(5,U(95),"dee@fictional.test","employee","active")]
        s.server=[]; s.fail_invite=False; s.next=400; s.requests={}
        s.tables["employees"]=s.employees
        s.posts["employees"]=s.insert
        s.rpcs["add_employee_with_onboarding"]=s.add_with_plan
    def new(s,name,email):
        s.next+=1; row=P(s.next-200,name,email); s.people.append(row); return row
    def insert(s,b):
        assert s.role!="employee" and b["tenant_id"]==T and set(b)=={"tenant_id","full_name","job_title","email"}, b
        return {"id":s.new(b["full_name"],b["email"])["id"]}
    def add_with_plan(s,b):
        assert s.role=="owner_admin" and b["_tenant"]==T
        if b["_request"] in s.requests: return {"plan_id":U(900),"employee_id":s.requests[b["_request"]],"existing":True}
        row=s.new(b["_full_name"],b["_email"]); s.requests[b["_request"]]=row["id"]
        return {"plan_id":U(900),"employee_id":row["id"],"existing":False}
    def employees(s,q,u):
        if "user_id" in q: return [p for p in s.people if p["user_id"]==ME][:1]
        return s.people if s.role!="employee" else [p for p in s.people if p["user_id"]==ME]
    def session(s,tail,u,one):
        if tail=="tenant_memberships" and "invited_at" in u:
            return s.members if s.role=="owner_admin" else []
        return super().session(tail,u,one)
    async def handle(s, route):
        pu=urlparse(route.request.url)
        if "/_serverFn/" in pu.path and (pu.hostname in("localhost","127.0.0.1")):
            data=dec(json.loads(route.request.post_data)["t"])["data"]
            assert s.role=="owner_admin", "a server call was made by someone who is not an Owner/Admin"
            assert set(data)<={"tenantId","email","role","employeeId"} and "email" in data, data
            s.server.append(data)
            if s.fail_invite:
                s.fail_invite=False; return await route.fulfill(status=500, content_type="application/json", body="{}")
            user=U(s.next); s.next+=1
            s.members.append(M(len(s.members)+1,user,data["email"],data["role"],"invited"))
            next(p for p in s.people if p["id"]==data["employeeId"])["user_id"]=user
            return await route.fulfill(headers={"content-type":"application/json","x-tss-serialized":"true"},body=reply({"membershipId":s.members[-1]["id"],"emailSent":True,"linked":True}))
        return await super().handle(route)
    def named(s,name): return [p for p in s.people if p["full_name"]==name]
async def open_page(browser, world):
    ctx=await isolated_context(browser, viewport={"width":W,"height":1800 if W>=1024 else 844})
    await ctx.route("**/*", world.handle)
    page=await ctx.new_page(); page.errors=[]
    page.on("pageerror", lambda e: page.errors.append(str(e)))
    return ctx,page
async def owner(browser):
    w=World(); ctx,page=await open_page(browser,w)
    row=lambda n: page.get_by_role("row").filter(has_text=n)
    try:
        await page.goto(f"{B}/t/{T}/people", wait_until="domcontentloaded")
        # Existing people: status and the one sensible next step.
        una=row("ZZ Una Unlinked")
        await expect(una.get_by_text("No sign-in", exact=True)).to_be_visible()
        btn=una.get_by_role("button", name="Invite ZZ Una Unlinked to sign in", exact=True)
        await expect(page.get_by_role("button", name="Add person", exact=True)).to_be_in_viewport(ratio=1)
        await btn.scroll_into_view_if_needed(); await expect(btn).to_be_in_viewport(ratio=1)
        eli=row("ZZ Eli Employee")
        await expect(eli.get_by_text("Sign-in: active", exact=True)).to_be_visible()
        await expect(eli.get_by_role("link", name="Password reset for ZZ Eli Employee in Settings, Users", exact=True)).to_have_attribute("href", f"/t/{T}/settings/users")
        await expect(eli.get_by_role("button")).to_have_count(0)
        pia=row("ZZ Pia Pending")
        await expect(pia.get_by_text("Sign-in: invitation pending", exact=True)).to_be_visible()
        await expect(pia.get_by_role("link", name="Resend or withdraw for ZZ Pia Pending in Settings, Users", exact=True)).to_be_visible()
        await expect(pia.get_by_role("button")).to_have_count(0)
        sue=row("ZZ Sue Suspended")
        await expect(sue.get_by_text("Sign-in: suspended", exact=True)).to_be_visible()
        await expect(sue.get_by_role("button")).to_have_count(0)
        await expect(sue.get_by_role("link", name=re.compile("Settings"))).to_have_count(0)
        passed("existing people: unlinked gets a visible Invite; active points to Users for a reset; pending and suspended cannot be invited again")
        dee=row("ZZ Dee Duplicate")
        await expect(dee.get_by_text("dee@fictional.test already has access (active).")).to_be_visible()
        await expect(dee.get_by_role("link", name="Link ZZ Dee Duplicate to their existing sign-in", exact=True)).to_have_attribute("href", f"/t/{T}/people/{U(205)}")
        await expect(dee.get_by_role("button")).to_have_count(0)
        await page.get_by_role("button", name="Show 1 inactive", exact=True).click()
        ian=row("ZZ Ian Inactive")
        await expect(ian.get_by_text("Inactive", exact=True)).to_be_visible()
        await expect(ian.get_by_role("button")).to_have_count(0)
        passed("an email that already has access is linked from the record, not invited twice; an inactive person has no Invite")
        await page.screenshot(path=f"{OUT}/people-{W}.png")

        # Save and invite needs an email; nothing is saved without one.
        await page.get_by_role("button", name="Add person", exact=True).click()
        dlg=page.get_by_role("dialog", name="Add person", exact=True)
        save=dlg.get_by_role("button", name="Save profile only", exact=True); both=dlg.get_by_role("button", name="Save and invite", exact=True)
        await expect(save).to_be_in_viewport(); await expect(both).to_be_in_viewport()
        await page.screenshot(path=f"{OUT}/add-{W}.png")
        await dlg.get_by_label("Full name", exact=True).fill("ZZ Nora New")
        await both.click()
        await expect(dlg.get_by_role("alert")).to_have_text("Add their work email to invite them, or choose Save profile only.")
        assert not w.calls and not w.server, (w.calls, w.server)
        passed("Save and invite without an email saves nothing and says why")

        # With an onboarding plan, double-clicked: one profile, then the invitation dialog on that profile. Nothing sent yet.
        await dlg.get_by_label("Email (optional)", exact=True).fill("nora@fictional.test")
        await both.dblclick()
        inv=page.get_by_role("dialog", name="Invite ZZ Nora New", exact=True)
        await expect(inv.get_by_label("Email", exact=True)).to_have_value("nora@fictional.test")
        await expect(inv.get_by_label("Role", exact=True)).to_have_text("Employee")
        await expect(inv.get_by_text("This sign-in will be linked to ZZ Nora New's profile in People.", exact=True)).to_be_visible()
        await expect(inv.get_by_role("button", name="Send invitation", exact=True)).to_be_in_viewport()
        await expect(dlg).to_have_count(0)
        assert len(w.called("add_employee_with_onboarding"))==1 and len(w.named("ZZ Nora New"))==1 and not w.server, (w.calls, w.server)
        await page.screenshot(path=f"{OUT}/review-{W}.png")
        passed("Save and invite, double-clicked: one profile with its onboarding plan, role review opens on Employee, nothing sent")

        # Cancel: the profile stays, with no sign-in and no invitation.
        await inv.get_by_role("button", name="Cancel", exact=True).click()
        await expect(inv).to_have_count(0)
        await expect(page.get_by_text("ZZ Nora New's profile is saved without a sign-in. Use Invite beside their name when you're ready.", exact=True)).to_be_visible()
        nora=row("ZZ Nora New")
        await expect(nora.get_by_text("No sign-in", exact=True)).to_be_visible()
        assert len(w.named("ZZ Nora New"))==1 and w.named("ZZ Nora New")[0]["user_id"] is None and not w.server
        passed("cancelled: profile kept once, no sign-in, no invitation")

        # Retry from the row: a failed send keeps the dialog and the profile; the second try sends once. No second profile.
        await nora.get_by_role("button", name="Invite ZZ Nora New to sign in", exact=True).click()
        inv=page.get_by_role("dialog", name="Invite ZZ Nora New", exact=True)
        w.fail_invite=True; await inv.get_by_role("button", name="Send invitation", exact=True).click()
        await expect(inv.get_by_role("alert")).to_be_visible()
        assert len(w.named("ZZ Nora New"))==1 and w.named("ZZ Nora New")[0]["user_id"] is None
        await inv.get_by_role("button", name="Send invitation", exact=True).click()
        await expect(nora.get_by_text("Sign-in: invitation pending", exact=True)).to_be_visible()
        await expect(nora.get_by_role("button")).to_have_count(0)
        NORA=w.named("ZZ Nora New")[0]["id"]
        assert w.server==[{"tenantId":T,"email":"nora@fictional.test","role":"employee","employeeId":NORA}]*2, w.server
        assert len(w.named("ZZ Nora New"))==1 and len(w.called("add_employee_with_onboarding"))==1 and not w.called("employees")
        passed("failed send keeps the profile and the dialog; retry invites the same profile once as Employee, now pending")

        # Without a plan: saved once, confirmed, sent to exactly that profile.
        await page.get_by_role("button", name="Add person", exact=True).click()
        await dlg.get_by_label("Full name", exact=True).fill("ZZ Pat Plain")
        await dlg.get_by_label("Email (optional)", exact=True).fill("pat@fictional.test")
        await dlg.get_by_role("checkbox", name="Create an onboarding plan", exact=True).click()
        await both.click()
        inv=page.get_by_role("dialog", name="Invite ZZ Pat Plain", exact=True)
        await expect(inv.get_by_label("Role", exact=True)).to_have_text("Employee")
        assert len(w.called("employees"))==1 and len(w.server)==2
        await inv.get_by_role("button", name="Send invitation", exact=True).click()
        await expect(row("ZZ Pat Plain").get_by_text("Sign-in: invitation pending", exact=True)).to_be_visible()
        assert w.server[-1]=={"tenantId":T,"email":"pat@fictional.test","role":"employee","employeeId":w.named("ZZ Pat Plain")[0]["id"]}, w.server[-1]
        assert len(w.named("ZZ Pat Plain"))==1 and len(w.called("add_employee_with_onboarding"))==1
        passed("Save and invite without a plan: one profile, sent only after confirmation, linked to that profile")

        # Save profile only still works, with and without a plan, and opens no invitation.
        await page.get_by_role("button", name="Add person", exact=True).click()
        await dlg.get_by_label("Full name", exact=True).fill("ZZ Sam Saved")
        await save.click()
        await expect(row("ZZ Sam Saved").get_by_text("No sign-in", exact=True)).to_be_visible()
        await page.get_by_role("button", name="Add person", exact=True).click()
        await dlg.get_by_label("Full name", exact=True).fill("ZZ Val Veteran")
        await dlg.get_by_role("checkbox", name="Create an onboarding plan", exact=True).click()
        await save.click()
        await expect(row("ZZ Val Veteran").get_by_text("No sign-in", exact=True)).to_be_visible()
        await expect(page.get_by_role("dialog")).to_have_count(0)
        assert len(w.called("add_employee_with_onboarding"))==2 and len(w.called("employees"))==2 and len(w.server)==3
        assert len(w.named("ZZ Sam Saved"))==1 and len(w.named("ZZ Val Veteran"))==1
        passed("Save profile only: onboarding plan and plain save both work, no invitation dialog, nothing sent")
        body=await page.locator("body").inner_text()
        assert not re.search(r"password\s*:|service[_ ]role|sb_secret", body, re.I)
        assert not page.errors, page.errors
        assert not w.refused, w.refused
        assert w.report()
    except Exception:
        print("FAILED at", page.url); print(await page.locator("body").aria_snapshot()); await page.screenshot(path=f"{OUT}/failure.png"); raise
    finally: await ctx.close()
async def not_admin(browser, role):
    w=World(role); ctx,page=await open_page(browser,w)
    try:
        await page.goto(f"{B}/t/{T}/people", wait_until="domcontentloaded")
        await expect(page.get_by_role("link", name="ZZ Eli Employee", exact=True)).to_be_visible()
        await expect(page.get_by_text(re.compile("No sign-in|Sign-in:|already has access"))).to_have_count(0)
        await expect(page.get_by_role("button", name=re.compile("^Invite"))).to_have_count(0)
        await expect(page.get_by_role("link", name=re.compile("Settings, Users"))).to_have_count(0)
        if role=="employee":
            await expect(page.get_by_role("button", name="Add person", exact=True)).to_have_count(0)
        else:
            await page.get_by_role("button", name="Add person", exact=True).click()
            dlg=page.get_by_role("dialog", name="Add person", exact=True)
            await expect(dlg.get_by_role("button", name="Save profile only", exact=True)).to_be_visible()
            await expect(dlg.get_by_role("button", name="Save and invite", exact=True)).to_have_count(0)
            await dlg.get_by_label("Full name", exact=True).fill("ZZ Max Manual")
            await dlg.get_by_label("Email (optional)", exact=True).fill("max@fictional.test")
            await dlg.get_by_role("button", name="Save profile only", exact=True).click()
            await expect(page.get_by_role("link", name="ZZ Max Manual", exact=True)).to_be_visible()
            await expect(page.get_by_role("dialog")).to_have_count(0)
            assert len(w.called("employees"))==1
        assert not any("invited_at" in u for u in w.urls), "the membership list was requested"
        assert not w.server and not page.errors and not w.refused, (w.server, page.errors, w.refused)
        assert w.report()
        passed(f"{role}: no Save and invite, no Invite, no sign-in status, membership list never requested")
    except Exception:
        print("FAILED at", page.url); print(await page.locator("body").aria_snapshot()); raise
    finally: await ctx.close()
async def main():
    async with async_playwright() as p:
        browser=await p.chromium.launch(headless=True)
        await owner(browser); await not_admin(browser,"resource_manager"); await not_admin(browser,"employee")
        await browser.close()
    print(f"{ok} of 10 checks passed at {W}"); sys.exit(0 if ok==10 else 1)
asyncio.run(main())
