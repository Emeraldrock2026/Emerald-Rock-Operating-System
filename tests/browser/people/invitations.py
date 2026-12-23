"""Inviting people: a made-up starter ("Megan") and a made-up director, checked on the real People and Users screens.
Sign-in is synthetic, every data read is answered here from made-up records, and the three server calls (invite, send again,
password reset) are answered here too, so no invitation or reset email is sent and nothing reaches the database or the sign-in
service. The handler is installed before the first page is opened. Run: python3 tests/browser/people/invitations.py [1280|390]."""
import asyncio, sys, os, json, re
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "onboarding"))
from urllib.parse import urlparse
from playwright.async_api import async_playwright, expect
from strict import Strict, T, B, U, isolated_context, Refuse, refusal
from tss import dec, reply
W=int(sys.argv[1]) if len(sys.argv)>1 else 1280
OUT="/tmp/browser/invitations"; os.makedirs(OUT, exist_ok=True)
ME=U(91); ELI_U=U(92); E_OWNER,E_MEGAN,E_ELI=U(201),U(202),U(203)
ok=0
def passed(m):
    global ok; ok+=1; print("PASS",m)
MEMBER=lambda i,user,email,role,status:{"id":U(300+i),"user_id":user,"email":email,"role":role,"status":status,"commercial_access":False,"invited_at":"2026-12-23T09:00:00Z","activated_at":"2026-12-23T09:05:00Z" if status=="active" else None,"version":1}
class World(Strict):
    def __init__(s, role="owner_admin"):
        super().__init__(role=role, commercial=role=="owner_admin", modules=("clients_projects","resource_planning","commercial","timesheets"))
        s.people=[{"id":E_OWNER,"full_name":"ZZ Olive Owner","job_title":"ZZ Director","email":"owner@fictional.test","active":True,"user_id":ME if role=="owner_admin" else U(90),"version":1},
                  {"id":E_MEGAN,"full_name":"ZZ Megan Starter","job_title":"ZZ Planner","email":"megan@fictional.test","active":True,"user_id":None,"version":1},
                  {"id":E_ELI,"full_name":"ZZ Eli Employee","job_title":"ZZ Planner","email":None,"active":True,"user_id":ELI_U if role=="owner_admin" else ME,"version":1}]
        s.members=[MEMBER(1,ME,"owner@fictional.test","owner_admin","active"),MEMBER(2,ELI_U,"eli@fictional.test","employee","active")]
        s.server=[]; s.expect=None; s.next_user=95
        s.tables["employees"]=s.employees
        s.rpcs["revoke_member_invitation"]=s.revoke
    def employees(s,q,u):
        if "user_id" in q: return [p for p in s.people if p["user_id"]==ME][:1]
        return s.people if s.role!="employee" else [p for p in s.people if p["user_id"]==ME]
    def session(s,tail,u,one):
        if tail=="tenant_memberships" and "invited_at" in u:
            # The database returns the membership list to Owner/Admins only; everyone else gets their own row.
            return s.members if s.role=="owner_admin" else []
        return super().session(tail,u,one)
    def revoke(s,b):
        m=next(x for x in s.members if x["id"]==b["_membership"])
        if m["status"]!="invited": raise Refuse(refusal("INVITE_NOT_PENDING","only a pending invitation can be withdrawn"))
        m["status"]="removed"; return None
    async def handle(s, route):
        pu=urlparse(route.request.url)
        if "/_serverFn/" in pu.path and (pu.hostname in("localhost","127.0.0.1")):
            data=dec(json.loads(route.request.post_data)["t"])["data"]
            assert s.role=="owner_admin", "a server call was made by someone who is not an Owner/Admin"
            assert not any(re.search("password|secret|key|token",k,re.I) for k in data), data
            if "email" in data:
                assert s.expect=="invite", s.expect
                user=U(s.next_user); s.next_user+=1
                s.members.append({**MEMBER(len(s.members)+1,user,data["email"],data["role"],"invited")})
                if data.get("employeeId"):
                    next(p for p in s.people if p["id"]==data["employeeId"])["user_id"]=user
                result={"membershipId":s.members[-1]["id"],"emailSent":True,"linked":bool(data.get("employeeId"))}
            elif s.expect=="resend":
                assert next(x for x in s.members if x["id"]==data["membershipId"])["status"]=="invited"; result={"emailSent":True}
            else:
                assert s.expect=="reset" and next(x for x in s.members if x["id"]==data["membershipId"])["status"]=="active"; result={"sent":"reset"}
            s.server.append((s.expect,data)); s.expect=None
            return await route.fulfill(headers={"content-type":"application/json","x-tss-serialized":"true"},body=reply(result))
        return await super().handle(route)
async def open_page(browser, world):
    ctx=await isolated_context(browser, viewport={"width":W,"height":1800 if W>=1024 else 844})
    await ctx.route("**/*", world.handle)
    page=await ctx.new_page(); page.errors=[]
    page.on("pageerror", lambda e: page.errors.append(str(e)))
    page.on("dialog", lambda d: asyncio.ensure_future(d.accept()))
    return ctx,page
async def owner(browser):
    w=World(); ctx,page=await open_page(browser,w)
    try:
        await page.goto(f"{B}/t/{T}/people", wait_until="domcontentloaded")
        megan=page.get_by_role("row").filter(has_text="ZZ Megan Starter")
        await expect(megan.get_by_text("No sign-in", exact=True)).to_be_visible()
        await expect(page.get_by_role("row").filter(has_text="ZZ Eli Employee").get_by_text("Sign-in: active", exact=True)).to_be_visible()
        passed("People shows who has a sign-in and who does not")
        await megan.get_by_role("button", name="Invite ZZ Megan Starter to sign in", exact=True).click()
        dlg=page.get_by_role("dialog", name="Invite ZZ Megan Starter", exact=True)
        await expect(dlg.get_by_label("Email", exact=True)).to_have_value("megan@fictional.test")
        await expect(dlg.get_by_text("This sign-in will be linked to ZZ Megan Starter's profile in People.", exact=True)).to_be_visible()
        await expect(dlg.get_by_label(re.compile("password", re.I))).to_have_count(0)
        await page.screenshot(path=f"{OUT}/invite-{W}.png")
        w.expect="invite"; await dlg.get_by_role("button", name="Send invitation", exact=True).click()
        await expect(megan.get_by_text("Sign-in: invitation pending", exact=True)).to_be_visible()
        kind,data=w.server[-1]
        assert data=={"tenantId":T,"email":"megan@fictional.test","role":"employee","employeeId":E_MEGAN}, data
        passed("starter invited as Employee from her profile: pending, linked, no password asked for or sent")

        await page.goto(f"{B}/t/{T}/settings/users", wait_until="domcontentloaded")
        row=page.get_by_role("row").filter(has_text="megan@fictional.test")
        await expect(row.get_by_text("Invitation pending", exact=True)).to_be_visible()
        await expect(row.get_by_text("ZZ Megan Starter", exact=True)).to_be_visible()
        await expect(row.get_by_role("button", name="Send password reset", exact=True)).to_have_count(0)
        w.expect="resend"; await row.get_by_role("button", name="Resend invitation", exact=True).click()
        await expect(page.get_by_text("Invitation sent again to megan@fictional.test.", exact=True)).to_be_visible()
        assert w.server[-1]==("resend",{"tenantId":T,"membershipId":row and next(m["id"] for m in w.members if m["email"]=="megan@fictional.test")})
        passed("pending invitation sent again from Users")

        await page.get_by_role("button", name="Invite person", exact=True).click()
        dlg=page.get_by_role("dialog", name="Invite a person", exact=True)
        await dlg.get_by_label("Email", exact=True).fill("dora@fictional.test")
        await dlg.get_by_label("Role", exact=True).click()
        await page.get_by_role("option", name="Owner/Admin", exact=True).click()
        await expect(dlg.get_by_text("For directors: everything in this business, including fees, people and settings.", exact=True)).to_be_visible()
        await expect(dlg.get_by_label("Profile in People", exact=True)).to_have_text("No profile yet")
        w.expect="invite"; await dlg.get_by_role("button", name="Send invitation", exact=True).click()
        dora=page.get_by_role("row").filter(has_text="dora@fictional.test")
        await expect(dora.get_by_text("Invitation pending", exact=True)).to_be_visible()
        assert w.server[-1][1]=={"tenantId":T,"email":"dora@fictional.test","role":"owner_admin"}, w.server[-1]
        await expect(dora.get_by_text("Not linked", exact=True)).to_be_visible()
        passed("director invited as Owner/Admin with no profile: pending")
        await page.screenshot(path=f"{OUT}/users-{W}.png")
        await dora.get_by_role("button", name="Withdraw invitation", exact=True).click()
        await expect(dora.get_by_text("Removed", exact=True)).to_be_visible()
        await expect(dora.get_by_role("button")).to_have_count(0)
        assert w.called("revoke_member_invitation")==[{"_tenant":T,"_membership":next(m["id"] for m in w.members if m["email"]=="dora@fictional.test")}]
        passed("pending invitation withdrawn; nothing further can be done on it")

        # Megan chooses her password from her email and signs in: the same record is now active.
        for m in w.members:
            if m["email"]=="megan@fictional.test": m["status"]="active"; m["activated_at"]="2026-12-23T10:00:00Z"
        await page.reload(wait_until="domcontentloaded")
        row=page.get_by_role("row").filter(has_text="megan@fictional.test")
        await expect(row.get_by_text("Active", exact=True)).to_be_visible()
        await expect(row.get_by_role("button", name="Resend invitation", exact=True)).to_have_count(0)
        w.expect="reset"; await row.get_by_role("button", name="Send password reset", exact=True).click()
        await expect(page.get_by_text("Password reset email sent to megan@fictional.test.", exact=True)).to_be_visible()
        body=await page.locator("body").inner_text()
        assert not re.search(r"synthetic-password|service[_ ]role|sb_secret", body)
        passed("accepted: active, and a password reset can be requested without showing any password")
        assert [k for k,_ in w.server]==["invite","resend","invite","reset"], w.server
        assert not page.errors, page.errors
        assert w.report()
    except Exception:
        print("FAILED at", page.url); print(await page.locator("body").aria_snapshot()); await page.screenshot(path=f"{OUT}/failure.png"); raise
    finally: await ctx.close()
async def not_admin(browser, role):
    w=World(role); ctx,page=await open_page(browser,w)
    try:
        await page.goto(f"{B}/t/{T}/settings/users", wait_until="domcontentloaded")
        await expect(page.get_by_text("Only an Owner/Admin can manage users.", exact=True)).to_be_visible()
        await expect(page.get_by_role("button", name="Invite person", exact=True)).to_have_count(0)
        await page.goto(f"{B}/t/{T}/people", wait_until="domcontentloaded")
        await expect(page.get_by_role("link", name="ZZ Eli Employee", exact=True)).to_be_visible()
        await expect(page.get_by_text(re.compile("No sign-in|Sign-in:"))).to_have_count(0)
        await expect(page.get_by_role("button", name=re.compile("^Invite"))).to_have_count(0)
        if role=="employee": await expect(page.get_by_text("ZZ Megan Starter")).to_have_count(0)
        assert not any("invited_at" in u for u in w.urls), "the membership list was requested"
        assert not w.server and not page.errors, (w.server, page.errors)
        assert w.report()
        passed(f"{role}: no invite, resend, withdraw or reset controls, and the membership list is never requested")
    except Exception:
        print("FAILED at", page.url); print(await page.locator("body").aria_snapshot()); raise
    finally: await ctx.close()
async def main():
    async with async_playwright() as p:
        browser=await p.chromium.launch(headless=True)
        await owner(browser); await not_admin(browser,"resource_manager"); await not_admin(browser,"employee")
        await browser.close()
    print(f"{ok} of 8 checks passed at {W}"); sys.exit(0 if ok==8 else 1)
asyncio.run(main())
