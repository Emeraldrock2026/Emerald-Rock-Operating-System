"""The optional SharePoint Folder link on a project. Fully mocked (../strict.py and the made-up project in ../commission/delivery.py):
sign-in, the project and every answer are made up, nothing is written to the database and no request ever goes to Microsoft.
Run: python3 tests/browser/sharepoint-link/check.py"""
import asyncio, sys, os
ROOT="/dev-server/tests/browser"
for d in ("", "crm", "commission"): sys.path.insert(0, os.path.join(ROOT, d))
sys.argv=sys.argv[:1]
from playwright.async_api import async_playwright, expect
from strict import isolated_context, Refuse, T, B
import delivery
P=delivery.P2
GOOD="https://zzfictional.sharepoint.com/sites/Projects/Shared%20Documents/ZZ-9001"
PASTED="https://zzfictional.sharepoint.com/sites/Projects/Shared%20Documents/Forms/AllItems.aspx?id=%2Fsites%2FProjects%2FShared%20Documents%2FZZ%2D9001&viewid=1b2c3d4e-0000-4000-8000-123456789abc&ovuser=aaaa%2Cperson%40fictional.test&OR=Teams-HL"
TIDY="https://zzfictional.sharepoint.com/sites/Projects/Shared%20Documents/Forms/AllItems.aspx?id=%2Fsites%2FProjects%2FShared%20Documents%2FZZ-9001&viewid=1b2c3d4e-0000-4000-8000-123456789abc"
REFUSED=[("https://zzfictional.sharepoint.com/:f:/s/Projects/EaBcDeFgHiJkLmNoPq?e=AbC123","That is a sharing link"),("http://zzfictional.sharepoint.com/sites/Projects/Shared%20Documents/ZZ-9001","The link must start with https://"),
 ("https://zzfictional.sharepoint.com.evil.test/sites/Projects/Shared%20Documents/ZZ-9001","Only links to your organisation's SharePoint"),("https://zzfictional.sharepoint.com@evil.test/sites/Projects/Shared%20Documents/A","user name or password"),
 ("javascript:alert(1)","The link must start with https://"),("https://zzfictional.sharepoint.com/sites/Projects/Shared%20Documents/A?guestaccesstoken=abc","carries an access key"),("https://zzfictional-my.sharepoint.com/personal/zz/Documents/A","personal OneDrive link")]
def world(role, link, column=True, refuse_save=False):
    mk=delivery.world("delivery", role, role=="owner_admin"); mk.link=link; mk.saves=[]
    base=mk.tables.get("projects")
    def projects(q,u):
        if "sharepoint_folder_url" in u:
            if not column: raise Refuse({"code":"42703","message":"column projects.sharepoint_folder_url does not exist","details":None,"hint":None})
            return {"sharepoint_folder_url":mk.link}
        return base(q,u) if callable(base) else base
    mk.tables["projects"]=projects
    ver=lambda n,f:{"id":delivery.U(950+n),"version_no":1,"storage_path":f"{T}/{P}/documents/{f}","file_name":f,"mime_type":"application/pdf","size_bytes":2048,"note":"","uploaded_at":"2026-12-23T09:00:00+00:00"}
    mk.tables["project_files"]=lambda q,u:[{"id":delivery.U(940+n),"title":t,"caption":"","tags":[],"folder_id":None,"current_version":1,"updated_at":"2026-12-23T09:00:00+00:00","version":1,"project_file_versions":[ver(n,f)]} for n,(t,f) in enumerate((("ZZ Programme PDF","zz-prog.pdf"),("ZZ Narrative","zz-narrative.pdf")))]
    def patch(q,b):
        assert set(b)=={"sharepoint_folder_url"}, b
        assert q.get("tenant_id")==[f"eq.{T}"] and q.get("id")==[f"eq.{P}"], q
        mk.saves.append(b["sharepoint_folder_url"])
        if refuse_save: return []
        mk.link=b["sharepoint_folder_url"]; return [{"id":P}]
    mk.patches["projects"]=patch
    if role!="owner_admin": mk.rpcs["project_role_of"]=lambda b:"member"
    return mk
passed=0
def ok(m):
    global passed; passed+=1; print("PASS",m)
async def open_page(b, mk, w, tab="details"):
    ctx=await isolated_context(b, viewport={"width":w,"height":1800 if w>500 else 844}); await ctx.route("**/*", mk.handle)
    page=await ctx.new_page(); page.on("dialog", lambda d: asyncio.ensure_future(d.accept()))
    mk.outside=[]; page.on("request", lambda r: mk.outside.append(r.url) if "sharepoint.com" in r.url or "evil.test" in r.url else None)
    await page.goto(f"{B}/t/{T}/projects/{P}?tab={tab}", wait_until="domcontentloaded")
    return ctx,page,page.get_by_role("main")
async def fits(page): assert await page.evaluate("document.documentElement.scrollWidth<=window.innerWidth+1"), "the page scrolls sideways"
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(headless=True)
        for w in (1280,390):
            # 1. someone who manages the project: add, refuse unsafe links, save tidy, open safely, change, remove
            mk=world("owner_admin",None); ctx,page,m=await open_page(b,mk,w)
            try:
                sec=m.get_by_role("region",name="SharePoint Folder",exact=True); await expect(sec).to_be_visible(timeout=60000)
                await expect(m.get_by_role("region",name="Project overview")).to_be_visible()
                await expect(sec.get_by_text("No SharePoint folder is linked to this project yet.")).to_be_visible()
                await expect(sec.get_by_role("link")).to_have_count(0)
                await sec.get_by_role("button",name="Add SharePoint Folder Link",exact=True).click()
                box=sec.get_by_label("SharePoint Folder URL (Optional)",exact=True); await expect(box).to_be_visible()
                await expect(sec.get_by_text("Choose Copy Link, then set it to People With Existing Access.")).to_be_visible()
                save=sec.get_by_role("button",name="Save Link",exact=True)
                for bad,why in REFUSED:
                    await box.fill(bad); await save.click(); await expect(sec.get_by_role("alert")).to_contain_text(why); await expect(box).to_have_attribute("aria-invalid","true")
                await box.fill(""); await save.click(); await expect(sec.get_by_role("alert")).to_contain_text("Paste the folder's link")
                assert mk.saves==[], mk.saves
                await fits(page)
                await box.fill("  "+PASTED+" "); await save.click()
                link=sec.get_by_role("link",name="Open SharePoint Folder (opens in a new tab)",exact=True); await expect(link).to_be_visible()
                assert mk.saves==[TIDY], mk.saves
                await expect(link).to_have_attribute("href",TIDY); await expect(link).to_have_attribute("target","_blank")
                rel=await link.get_attribute("rel"); assert "noopener" in rel and "noreferrer" in rel, rel
                await expect(link).to_have_attribute("referrerpolicy","no-referrer")
                await expect(sec.get_by_text("zzfictional.sharepoint.com",exact=True)).to_be_visible()
                await sec.get_by_role("button",name="Change Link",exact=True).click()
                box=sec.get_by_label("SharePoint Folder URL (Optional)",exact=True); await expect(box).to_have_value(TIDY)
                await box.fill(GOOD); await sec.get_by_role("button",name="Save Link",exact=True).click()
                await expect(sec.get_by_role("link",name="Open SharePoint Folder (opens in a new tab)",exact=True)).to_have_attribute("href",GOOD)
                await sec.get_by_role("button",name="Remove Link",exact=True).click()
                await expect(sec.get_by_text("No SharePoint folder is linked to this project yet.")).to_be_visible()
                assert mk.saves==[TIDY,GOOD,None], mk.saves
                assert not mk.outside, mk.outside
                await fits(page)
                ok(f"{w} manager: seven unsafe links and an empty value refused without saving; a pasted address is saved tidy with the viewer's details dropped; opens in a new tab with no opener or referrer; changed and removed; no request to SharePoint")
            except Exception: print(await page.locator("body").aria_snapshot()); raise
            finally: await ctx.close()
            # 2. Documents: the open action sits above the existing documents list, which is unchanged
            mk=world("owner_admin",GOOD); ctx,page,m=await open_page(b,mk,w,"documents")
            try:
                bar=m.get_by_role("region",name="SharePoint Folder",exact=True); await expect(bar).to_be_visible(timeout=60000)
                await expect(bar.get_by_role("link",name="Open SharePoint Folder (opens in a new tab)",exact=True)).to_have_attribute("href",GOOD)
                await expect(bar.get_by_role("button")).to_have_count(0)
                await expect(m.get_by_text("ZZ Programme PDF").first).to_be_visible(); await expect(m.get_by_text("ZZ Narrative").first).to_be_visible()
                await fits(page); assert not mk.saves and not mk.outside
                ok(f"{w} Documents: Open SharePoint Folder shown above the existing documents, which still list as before")
            except Exception: print(await page.locator("body").aria_snapshot()); raise
            finally: await ctx.close()
            # 3. a team member: can open, cannot change; with no link sees nothing new
            mk=world("employee",GOOD); ctx,page,m=await open_page(b,mk,w)
            try:
                sec=m.get_by_role("region",name="SharePoint Folder",exact=True); await expect(sec).to_be_visible(timeout=60000)
                await expect(sec.get_by_role("link",name="Open SharePoint Folder (opens in a new tab)",exact=True)).to_have_attribute("href",GOOD)
                await expect(sec.get_by_role("button")).to_have_count(0)
                ok(f"{w} team member: can open the folder, has no Change or Remove")
            except Exception: print(await page.locator("body").aria_snapshot()); raise
            finally: await ctx.close()
            mk=world("employee",None); ctx,page,m=await open_page(b,mk,w)
            try:
                await expect(m.get_by_role("region",name="Project overview")).to_be_visible(timeout=60000)
                await expect(m.get_by_role("region",name="SharePoint Folder")).to_have_count(0); await expect(m.get_by_text("SharePoint")).to_have_count(0)
                ok(f"{w} team member, no link: nothing about SharePoint is shown")
            except Exception: print(await page.locator("body").aria_snapshot()); raise
            finally: await ctx.close()
            # 4. before the database update: project pages work, managers are told, others see nothing, documents unaffected
            for role in ("owner_admin","employee"):
                mk=world(role,None,column=False); ctx,page,m=await open_page(b,mk,w)
                try:
                    await expect(m.get_by_role("region",name="Project overview")).to_be_visible(timeout=60000)
                    if role=="owner_admin":
                        sec=m.get_by_role("region",name="SharePoint Folder",exact=True); await expect(sec).to_contain_text("isn't switched on yet")
                        await expect(sec.get_by_role("button")).to_have_count(0)
                    else: await expect(m.get_by_text("SharePoint")).to_have_count(0)
                    await page.goto(f"{B}/t/{T}/projects/{P}?tab=documents", wait_until="domcontentloaded")
                    await expect(m.get_by_text("ZZ Programme PDF").first).to_be_visible(timeout=60000); await expect(m.get_by_role("region",name="SharePoint Folder")).to_have_count(0)
                    await page.goto(f"{B}/t/{T}/projects", wait_until="domcontentloaded")
                    await expect(page.get_by_role("heading",level=1)).to_be_visible(timeout=60000); await expect(page.get_by_text("Something went wrong")).to_have_count(0)
                    assert not mk.saves
                    ok(f"{w} before the database update ({role}): project, documents and the project list work; {'a short notice only' if role=='owner_admin' else 'nothing about SharePoint is shown'}")
                except Exception: print(await page.locator("body").aria_snapshot()); raise
                finally: await ctx.close()
            # 5. the database refuses the save (no permission): said plainly, nothing changes
            mk=world("owner_admin",None,refuse_save=True); ctx,page,m=await open_page(b,mk,w)
            try:
                sec=m.get_by_role("region",name="SharePoint Folder",exact=True); await sec.get_by_role("button",name="Add SharePoint Folder Link",exact=True).click()
                await sec.get_by_label("SharePoint Folder URL (Optional)",exact=True).fill(GOOD); await sec.get_by_role("button",name="Save Link",exact=True).click()
                await expect(sec.get_by_role("alert")).to_contain_text("You don't have permission to change this project's SharePoint Folder link.")
                await expect(sec.get_by_role("link")).to_have_count(0); assert mk.saves==[GOOD] and mk.link is None
                ok(f"{w} a save the database refuses is reported and no link appears")
            except Exception: print(await page.locator("body").aria_snapshot()); raise
            finally: await ctx.close()
            # 6. a stored value that breaks the rules is never offered as a link
            mk=world("employee","https://zzfictional.sharepoint.com.evil.test/sites/a/b/c"); ctx,page,m=await open_page(b,mk,w)
            try:
                await expect(m.get_by_role("region",name="Project overview")).to_be_visible(timeout=60000)
                await expect(m.get_by_role("link",name="Open SharePoint Folder")).to_have_count(0); await expect(page.locator('a[href*="evil.test"]')).to_have_count(0); assert not mk.outside
                ok(f"{w} an unsafe stored address is not shown or opened")
            except Exception: print(await page.locator("body").aria_snapshot()); raise
            finally: await ctx.close()
        await b.close(); print(f"{passed} scenarios passed (synthetic sign-in and data only)")
asyncio.run(main())
