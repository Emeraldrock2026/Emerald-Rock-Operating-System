"""The optional SharePoint Folder question when a project is first set up (New Project Without An Enquiry). Fully mocked (../strict.py):
sign-in, the business and every answer are made up, nothing is written to the database and no request ever goes to Microsoft.
Run: python3 tests/browser/sharepoint-link/setup.py"""
import asyncio, sys, os
ROOT="/dev-server/tests/browser"
for d in ("", "crm", "commission"): sys.path.insert(0, os.path.join(ROOT, d))
sys.argv=sys.argv[:1]
from playwright.async_api import async_playwright, expect
from strict import isolated_context, T, B
import delivery
NEW=delivery.U(990)
PASTED="https://zzfictional.sharepoint.com/sites/Projects/Shared%20Documents/Forms/AllItems.aspx?id=%2Fsites%2FProjects%2FShared%20Documents%2FZZ%2D9001&viewid=1b2c3d4e-0000-4000-8000-123456789abc&ovuser=aaaa%2Cperson%40fictional.test&OR=Teams-HL"
TIDY="https://zzfictional.sharepoint.com/sites/Projects/Shared%20Documents/Forms/AllItems.aspx?id=%2Fsites%2FProjects%2FShared%20Documents%2FZZ-9001&viewid=1b2c3d4e-0000-4000-8000-123456789abc"
SHARING="https://zzfictional.sharepoint.com/:f:/s/Projects/EaBcDeFgHiJkLmNoPq?e=AbC123"
def world(refuse_link=False):
    mk=delivery.world("delivery","owner_admin",True); mk.created=[]; mk.links=[]
    def post(b):
        assert "sharepoint_folder_url" not in b, b
        mk.created.append(b); return {"id":NEW,"reference":"ZZ-0099"}
    def patch(q,b):
        assert set(b)=={"sharepoint_folder_url"} and q.get("tenant_id")==[f"eq.{T}"] and q.get("id")==[f"eq.{NEW}"], (q,b)
        mk.links.append(b["sharepoint_folder_url"]); return [] if refuse_link else [{"id":NEW}]
    mk.posts["projects"]=post; mk.patches["projects"]=patch
    return mk
passed=0
def ok(m):
    global passed; passed+=1; print("PASS",m)
async def dialog(b, mk, w):
    ctx=await isolated_context(b, viewport={"width":w,"height":1800 if w>500 else 844}); await ctx.route("**/*", mk.handle)
    page=await ctx.new_page(); mk.outside=[]
    page.on("request", lambda r: mk.outside.append(r.url) if "sharepoint.com" in r.url else None)
    await page.goto(f"{B}/t/{T}/projects", wait_until="domcontentloaded")
    await page.get_by_role("main").get_by_role("button",name="More project tools").click(timeout=60000)
    await page.get_by_role("menuitem",name="New Project Without An Enquiry").click()
    dlg=page.get_by_role("dialog"); await expect(dlg.get_by_role("heading",name="New Project",exact=True)).to_be_visible()
    box=dlg.get_by_label("SharePoint Folder Link (Optional)",exact=True); await expect(box).to_be_visible()
    await expect(dlg.get_by_text("Leave blank to skip; you can add it later from the project's Details.")).to_be_visible()
    assert await page.evaluate("document.documentElement.scrollWidth<=window.innerWidth+1"), "the page scrolls sideways"
    await dlg.get_by_label("Sector",exact=True).select_option(label="INF · Infrastructure"); await dlg.get_by_label("Service",exact=True).select_option(label="AUD · Programme Audit")
    return ctx,page,dlg,box
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(headless=True)
        for w in (1280,390):
            mk=world(); ctx,page,dlg,box=await dialog(b,mk,w)
            try:
                await dlg.get_by_label("Project Name",exact=True).fill("ZZ Skipped Link")
                await dlg.get_by_role("button",name="Create Project",exact=True).click()
                await expect(page.get_by_text("Project ZZ-0099 created as Draft.")).to_be_visible()
                assert len(mk.created)==1 and mk.links==[] and mk.outside==[], (mk.created,mk.links,mk.outside)
                ok(f"{w}: leaving the link blank skips it: the project is created and nothing about SharePoint is saved or requested")
            except Exception:
                print(await page.locator("body").aria_snapshot()); raise
            finally: await ctx.close()
            mk=world(); ctx,page,dlg,box=await dialog(b,mk,w)
            try:
                await dlg.get_by_label("Project Name",exact=True).fill("ZZ Bad Link"); await box.fill(SHARING)
                await dlg.get_by_role("button",name="Create Project",exact=True).click()
                await expect(dlg.get_by_role("alert").filter(has_text="sharing link")).to_be_visible()
                await expect(dlg.get_by_role("heading",name="New Project",exact=True)).to_be_visible()
                assert mk.created==[] and mk.links==[], (mk.created,mk.links)
                ok(f"{w}: a sharing link is refused with a reason before any project is created")
                await box.fill(PASTED); await dlg.get_by_role("button",name="Create Project",exact=True).click()
                await expect(page.get_by_text("Project ZZ-0099 created as Draft.")).to_be_visible()
                assert len(mk.created)==1 and mk.links==[TIDY] and mk.outside==[], (mk.created,mk.links,mk.outside)
                ok(f"{w}: a pasted folder address is saved tidy against the new project only, with no request to SharePoint")
            except Exception:
                print(await page.locator("body").aria_snapshot()); raise
            finally: await ctx.close()
            mk=world(refuse_link=True); ctx,page,dlg,box=await dialog(b,mk,w)
            try:
                await dlg.get_by_label("Project Name",exact=True).fill("ZZ Refused Link"); await box.fill(TIDY)
                await dlg.get_by_role("button",name="Create Project",exact=True).click()
                await expect(page.get_by_text("The project was created, but its SharePoint Folder link wasn't saved. Add it from the project's Details.")).to_be_visible()
                assert len(mk.created)==1 and mk.links==[TIDY], (mk.created,mk.links)
                ok(f"{w}: if the link cannot be saved the project still exists and the person is told to add it from Details")
            except Exception:
                print(await page.locator("body").aria_snapshot()); raise
            finally: await ctx.close()
        await b.close()
    print(f"{passed} set-up checks passed; every record was a made-up fixture")
asyncio.run(main())
