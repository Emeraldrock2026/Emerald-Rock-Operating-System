"""People > Add person: "Save and invite" and "Save profile only", with and without an onboarding plan, on the current People screen.
Sign-in is synthetic, every read and save is answered here from made-up people (see ../strict.py and the stand-in in invite.py),
and the invitation server step is answered by that stand-in too, so no invitation or reset email is sent and nothing reaches
the database or the sign-in service. The handler is installed before the first page is opened.
Run: python3 tests/browser/people/add_and_invite.py [1280|390]."""
import asyncio, sys, os, re
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.dirname(__file__))
from playwright.async_api import async_playwright, expect
from strict import isolated_context, T, B, U
from invite import World as Base
W=int(sys.argv[1]) if len(sys.argv)>1 else 1280
OUT="/tmp/browser/add-and-invite"; os.makedirs(OUT, exist_ok=True)
TOTAL=8; ok=0
def passed(m):
    global ok; ok+=1; print("PASS",m)
class World(Base):
    """invite.py's made-up business, plus the save that adds a person together with their onboarding plan."""
    def __init__(s, role="owner_admin"):
        super().__init__(); s.role=role; s.commercial=role=="owner_admin"; s.requests={}
        s.rpcs["add_employee_with_onboarding"]=s.add_with_plan; s.posts["employees"]=s.insert; s.tables["employees"]=s.employees
    def employees(s,q,u):
        mine=[p for p in s.people if p["user_id"]==U(91)]
        return mine[:1] if "user_id" in q else (mine if s.role=="employee" else s.people)
    def insert(s,b):
        assert s.role!="employee" and set(b)=={"tenant_id","full_name","job_title","email"} and b["tenant_id"]==T, b
        return s.add(b)
    def add_with_plan(s,b):
        assert s.role=="owner_admin" and b["_tenant"]==T, b
        if b["_request"] in s.requests: return {"plan_id":U(900),"employee_id":s.requests[b["_request"]],"existing":True}
        row=s.add({"full_name":b["_full_name"],"email":b["_email"],"job_title":b["_job_title"]}); s.requests[b["_request"]]=row["id"]
        return {"plan_id":U(900),"employee_id":row["id"],"existing":False}
    def named(s,name): return [p for p in s.people if p["full_name"]==name]
    def membership_list_asked(s): return [u[:120] for u in s.urls if u.startswith("tenant_memberships") and "tenants(" not in u and "email" in u]
async def open_page(browser, world):
    ctx=await isolated_context(browser, viewport={"width":W,"height":1800 if W>=1024 else 844})
    await ctx.route("**/*", world.handle)   # before any page is opened
    page=await ctx.new_page(); page.errors=[]
    page.on("pageerror", lambda e: page.errors.append(str(e)))
    return ctx,page
async def owner(browser):
    w=World(); ctx,page=await open_page(browser,w)
    main_=page.get_by_role("main"); row=lambda n: main_.get_by_role("row").filter(has_text=n)
    add=page.get_by_role("dialog", name="Add Person", exact=True)
    both=add.get_by_role("button", name="Save And Invite", exact=True); only=add.get_by_role("button", name="Save Profile Only", exact=True)
    plans=lambda: len(w.called("add_employee_with_onboarding")); plain=lambda: len([c for c in w.called("employees") if "full_name" in c])
    async def open_add(name, email=None):
        await main_.get_by_role("button", name="Add Person", exact=True).click()
        await add.get_by_label("Full Name", exact=True).fill(name)
        if email: await add.get_by_label("Work Email (Needed To Invite)", exact=True).fill(email)
    try:
        await page.goto(f"{B}/t/{T}/people", wait_until="domcontentloaded")
        await expect(row("ZZ Sam Profile").get_by_text("Profile only")).to_be_visible(timeout=60000)

        # 1. The dialog: both choices reachable, Employee by default, no password asked for, and nothing saved without a work email.
        await open_add("ZZ Nora New")
        await expect(only).to_be_visible(); await expect(both).to_be_visible()
        await both.scroll_into_view_if_needed(); await expect(both).to_be_in_viewport(ratio=1); await expect(only).to_be_in_viewport(ratio=1)
        await expect(add.get_by_label("Role")).to_have_text("Employee")
        await expect(add.get_by_label("Create An Onboarding Plan")).to_be_checked()
        await expect(add.locator("input[type=password]")).to_have_count(0)
        if W<500: assert await page.evaluate("document.documentElement.scrollWidth<=window.innerWidth+1"), "Add person scrolls sideways on a phone"
        await page.screenshot(path=f"{OUT}/add-{W}.png")
        await both.click()
        await expect(page.get_by_text("To invite this person, enter their full work email, such as name@company.co.uk.", exact=True)).to_be_visible()
        await expect(add).to_be_visible()
        assert not w.calls and not w.fn and not w.named("ZZ Nora New"), (w.calls, w.fn)
        passed("Add person offers both choices within reach, Employee by default and no password; Save and invite without a work email saves nothing and says why")

        # 2. With an onboarding plan, pressed twice at once, with a chosen role: one profile, one plan, one invitation, now pending.
        await add.get_by_label("Work Email (Needed To Invite)", exact=True).fill(" Nora@ZZ-example.test ")
        await add.get_by_label("Role").click(); await page.get_by_role("option", name="Resource Manager").click()
        await expect(add.get_by_text(re.compile("^Elevated access"))).to_be_visible()
        await both.evaluate("b => { b.click(); b.click(); }")
        await expect(page.get_by_text(re.compile(r"Invitation email sent to nora@zz-example\.test\. ZZ Nora New follows the link in it to set their own password"))).to_be_visible()
        await expect(add).to_have_count(0)
        nora=w.named("ZZ Nora New"); assert len(nora)==1 and plans()==1 and plain()==0, (nora, w.calls)
        assert w.called("add_employee_with_onboarding")[0]["_email"]=="nora@zz-example.test"
        assert w.fn==[{"employee":nora[0]["id"],"email":"nora@zz-example.test","role":"resource_manager","mode":"invite"}] and w.sent==["nora@zz-example.test"], (w.fn, w.sent)
        await expect(row("ZZ Nora New").get_by_text("Invitation pending")).to_be_visible()
        await expect(row("ZZ Nora New").get_by_role("button", name="Invite To OS")).to_have_count(0)
        passed("Save and invite with an onboarding plan, pressed twice: one profile, one plan, one invitation in the chosen role to that exact profile, now pending")

        # 3. Without a plan: saved once with only the profile fields, invited once as Employee.
        await open_add("ZZ Pat Plain", "pat@zz-example.test")
        await expect(add.get_by_label("Role")).to_have_text("Employee")   # the role does not carry over from the last person
        await add.get_by_label("Create An Onboarding Plan").click(); await both.click()
        await expect(page.get_by_text(re.compile(r"Invitation email sent to pat@zz-example\.test"))).to_be_visible()
        pat=w.named("ZZ Pat Plain"); assert len(pat)==1 and plans()==1 and plain()==1, w.calls
        assert w.fn[-1]=={"employee":pat[0]["id"],"email":"pat@zz-example.test","role":"employee","mode":"invite"} and len(w.fn)==2 and w.sent[-1]=="pat@zz-example.test"
        await expect(row("ZZ Pat Plain").get_by_text("Invitation pending")).to_be_visible()
        passed("Save and invite without a plan: one profile saved with profile fields only, one Employee invitation to that profile")

        # 4. The email already has a login in this business: the profile is saved and nobody is invited twice. A login already used by another
        # profile is refused; an unused one is linked only on request.
        members=len(w.members); sent=list(w.sent)
        await open_add("ZZ Ivy Again", "ivy@zz-example.test")
        await add.get_by_label("Create An Onboarding Plan").click(); await both.click()
        await expect(page.get_by_text(re.compile(r"ZZ Ivy Again's profile was saved, but no invitation was sent\. The login with this email is already linked to another person in this business"))).to_be_visible()
        assert len(w.named("ZZ Ivy Again"))==1 and w.named("ZZ Ivy Again")[0]["user_id"] is None and len(w.members)==members and w.sent==sent
        await open_add("ZZ Lia Login", "lin@zz-example.test")
        await add.get_by_label("Create An Onboarding Plan").click(); await both.click()
        await expect(page.get_by_text(re.compile(r"ZZ Lia Login's profile was saved\. lin@zz-example\.test already has a login in this business, so no invitation was sent"))).to_be_visible()
        await row("ZZ Lia Login").get_by_role("button", name="Invite To OS").click()
        d=page.get_by_role("dialog", name="Invite ZZ Lia Login To OS")
        await expect(d.get_by_text("This email already has a login in this business.")).to_be_visible(); await expect(d.get_by_label("Role")).to_have_count(0)
        await d.get_by_role("button", name="Link Existing Login").click()
        await expect(d.get_by_role("status").filter(has_text="now linked")).to_contain_text("Its role (Resource Manager) was not changed.")
        await d.get_by_role("button", name="Done").click()
        lin=[m for m in w.members if m["email"]=="lin@zz-example.test"]
        assert len(lin)==1 and lin[0]["role"]=="resource_manager" and w.named("ZZ Lia Login")[0]["user_id"]==lin[0]["user_id"] and len(w.members)==members and w.sent==sent, (lin, w.sent)
        await expect(row("ZZ Lia Login").get_by_text("Login active")).to_be_visible()
        passed("an email that already has a login here: profile saved, no second invitation or login, linked only when asked and its role unchanged")

        # 5. The email fails after the profile and plan are saved: kept once, no access, invited again from the row once.
        w.mail_fails=True
        await open_add("ZZ Vic Retry", "vic@zz-example.test"); await both.click()
        await expect(page.get_by_text(re.compile("ZZ Vic Retry's profile was saved, but no invitation was sent"))).to_be_visible()
        w.mail_fails=False
        vic=w.named("ZZ Vic Retry"); assert len(vic)==1 and vic[0]["user_id"] is None and plans()==2 and "vic@zz-example.test" not in w.sent
        await expect(row("ZZ Vic Retry").get_by_text("Profile only")).to_be_visible()
        await row("ZZ Vic Retry").get_by_role("button", name="Invite To OS").click()
        d=page.get_by_role("dialog", name="Invite ZZ Vic Retry To OS")
        await expect(d.get_by_label("Work Email")).to_have_value("vic@zz-example.test")
        await d.get_by_role("button", name="Send Invitation").evaluate("b => { b.click(); b.click(); }")
        await expect(d.get_by_role("status")).to_contain_text("Invitation email sent to vic@zz-example.test"); await d.get_by_role("button", name="Done").click()
        assert len(w.named("ZZ Vic Retry"))==1 and plans()==2 and w.sent.count("vic@zz-example.test")==1 and w.fn[-1]["employee"]==vic[0]["id"]
        await expect(row("ZZ Vic Retry").get_by_text("Invitation pending")).to_be_visible()
        passed("a failed invitation keeps the profile and plan once with no access; inviting the same person from their row sends one invitation")

        # 6. Save profile only, with and without a plan: no invitation, no login, even with a work email typed.
        calls=len(w.fn); sent=list(w.sent)
        await open_add("ZZ Sam Saved", "saved@zz-example.test"); await only.click()
        await expect(row("ZZ Sam Saved").get_by_text("Profile only")).to_be_visible()
        await open_add("ZZ Val Veteran"); await add.get_by_label("Create An Onboarding Plan").click(); await only.click()
        await expect(row("ZZ Val Veteran").get_by_text("Profile only")).to_be_visible()
        await expect(page.get_by_role("dialog")).to_have_count(0)
        assert plans()==3 and plain()==4 and len(w.fn)==calls and w.sent==sent, (plans(), plain(), w.fn[calls:])
        assert len(w.named("ZZ Sam Saved"))==1 and len(w.named("ZZ Val Veteran"))==1 and w.named("ZZ Sam Saved")[0]["user_id"] is None
        body=await page.locator("body").inner_text()
        assert not re.search(r"password\s*:|service[_ ]role|sb_secret", body, re.I)
        await page.screenshot(path=f"{OUT}/people-{W}.png")
        assert not page.errors, page.errors
        assert w.report()
        passed("Save profile only, with a plan and without: profile saved once, no invitation, no login, nothing secret on the page")
    except Exception:
        print("FAILED at", page.url); print((await page.locator("body").aria_snapshot())[:4000]); print("fn",w.fn[-3:]); await page.screenshot(path=f"{OUT}/failure.png"); raise
    finally: await ctx.close()
async def not_admin(browser, role):
    w=World(role); ctx,page=await open_page(browser,w)
    main_=page.get_by_role("main")
    try:
        await page.goto(f"{B}/t/{T}/people", wait_until="domcontentloaded")
        await expect(main_.get_by_role("link", name="ZZ Alex Owner", exact=True)).to_be_visible(timeout=60000)
        await expect(main_.get_by_text(re.compile("Profile only|Invitation pending|Login active|Login suspended"))).to_have_count(0)
        await expect(main_.get_by_role("button", name="Invite To OS")).to_have_count(0)
        if role=="employee":
            await expect(page.get_by_role("button", name="Add Person", exact=True)).to_have_count(0)
            await expect(main_.get_by_role("link", name="ZZ Sam Profile", exact=True)).to_have_count(0)
        else:
            await main_.get_by_role("button", name="Add Person", exact=True).click()
            add=page.get_by_role("dialog", name="Add Person", exact=True)
            await expect(add.get_by_role("button", name="Add Person", exact=True)).to_be_visible()
            await expect(add.get_by_role("button", name="Save And Invite")).to_have_count(0); await expect(add.get_by_role("button", name="Save Profile Only")).to_have_count(0)
            await expect(add.get_by_label("Role")).to_have_count(0)
            await add.get_by_label("Full Name", exact=True).fill("ZZ Max Manual")
            await add.get_by_label("Email (Optional)", exact=True).fill("max@zz-example.test")
            await add.get_by_role("button", name="Add Person", exact=True).click()
            await expect(main_.get_by_role("link", name="ZZ Max Manual", exact=True)).to_be_visible()
            await expect(page.get_by_role("dialog")).to_have_count(0)
            assert len(w.called("employees"))==1 and not w.called("add_employee_with_onboarding")
        assert not w.membership_list_asked(), w.membership_list_asked()
        assert not w.fn and not w.sent and not page.errors, (w.fn, w.sent, page.errors)
        assert w.report()
        passed(f"{role}: no Save and invite, no Invite To OS, no access status, logins never requested, nothing sent")
    except Exception:
        print("FAILED at", page.url); print((await page.locator("body").aria_snapshot())[:4000]); raise
    finally: await ctx.close()
async def main():
    async with async_playwright() as p:
        browser=await p.chromium.launch(headless=True)
        await owner(browser); await not_admin(browser,"resource_manager"); await not_admin(browser,"employee")
        await browser.close()
    print(f"{ok} of {TOTAL} checks passed at {W}"); sys.exit(0 if ok==TOTAL else 1)
if __name__=="__main__": asyncio.run(main())
