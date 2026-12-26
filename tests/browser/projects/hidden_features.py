"""Project features that are switched off: hidden from the project's menu, tabs, dashboard and shortcuts for everyone, still listed in
Setup for people who manage the project, and shown again when switched back on. Fully mocked (../strict.py and the made-up project in
../commission/delivery.py); the handler is installed before the first page is opened and nothing is deleted or written to the database.
Run: python3 tests/browser/projects/hidden_features.py [1280|390]."""
import asyncio, sys, os, re
ROOT="/dev-server/tests/browser"
for d in ("", "crm", "commission"): sys.path.insert(0, os.path.join(ROOT, d))
from playwright.async_api import async_playwright, expect
from strict import isolated_context, T, B
import delivery
W=int(sys.argv[1]) if len(sys.argv)>1 else 1280
OUT="/tmp/browser/hidden-features"; os.makedirs(OUT, exist_ok=True)
P2=delivery.P2; TOTAL=5; ok=0
def passed(m):
    global ok; ok+=1; print("PASS",m)
def world(role="owner_admin"):
    mk=delivery.world("delivery", role, role=="owner_admin")
    mk.modules=["clients_projects","resource_planning","commercial","programmes","documents","rfis","drawings"]
    mk.on={"programmes":True,"documents":True,"rfis":False,"drawings":False}   # RFIs and Drawings are off for this project; the business has them
    mk.tables["project_modules"]=lambda q,u:[{"module_id":k,"enabled":v} for k,v in mk.on.items()]
    def toggle(b):
        assert set(b)=={"tenant_id","project_id","module_id","enabled"} and b["project_id"]==P2, b
        mk.on[b["module_id"]]=b["enabled"]; return b
    mk.posts["project_modules"]=toggle
    return mk
async def sections(page):
    return page.get_by_role("navigation", name="ZZ-LEGACY-7", exact=True)
async def close(page):
    pass   # project sections are the tabs on the page at both widths, not the phone drawer
async def run(browser, role):
    mk=world(role); ctx=await isolated_context(browser, viewport={"width":W,"height":1800 if W>500 else 900})
    await ctx.route("**/*", mk.handle)   # before any page is opened
    page=await ctx.new_page(); errors=[]; page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("dialog", lambda d: asyncio.ensure_future(d.accept()))
    main_=page.get_by_role("main")
    try:
        await page.goto(f"{B}/t/{T}/projects/{P2}", wait_until="domcontentloaded")
        await expect(main_.get_by_role("region",name="Project essentials")).to_be_visible(timeout=60000)
        nav=await sections(page)
        await expect(nav.get_by_role("button",name="Programmes",exact=True)).to_be_visible(); await expect(nav.get_by_role("button",name="Documents",exact=True)).to_be_visible()
        for off in ("RFIs","Drawings","Photos"): await expect(nav.get_by_role("button",name=off,exact=True)).to_have_count(0)
        await close(page)
        await main_.get_by_role("button",name="Show Detailed Analytics",exact=True).click()
        cards=main_.get_by_role("button",name=re.compile("Open register$"))
        await expect(main_.get_by_role("button",name=re.compile("^Programmes:.*Open register$"))).to_be_visible()
        await expect(main_.get_by_role("button",name=re.compile("^(RFIs|Drawings)"))).to_have_count(0)
        if W<500: assert await page.evaluate("document.documentElement.scrollWidth<=window.innerWidth+1"), "the project page scrolls sideways on a phone"
        await page.screenshot(path=f"{OUT}/dashboard-{role}-{W}.png")
        # A direct link to a switched-off feature is still refused clearly, and nothing about it is read.
        mk.urls.clear()
        await page.goto(f"{B}/t/{T}/projects/{P2}?tab=rfis", wait_until="domcontentloaded")
        await expect(main_.get_by_role("region",name="Section not available")).to_contain_text("This section isn't available on this project.",timeout=60000)
        await page.goto(f"{B}/t/{T}/projects/{P2}?tab=drawings", wait_until="domcontentloaded")
        await expect(main_.get_by_role("region",name="Section not available")).to_be_visible(timeout=60000)
        assert not [u for u in mk.urls if u.startswith("project_records") and "rfis" in u] and not [u for u in mk.urls if u.startswith("drawing")], [u[:90] for u in mk.urls if "rfis" in u or u.startswith("drawing")]
        passed(f"{role}: switched-off RFIs and Drawings are in no menu, tab or dashboard card; a direct link is refused and their records are not read")
        if role=="owner_admin":
            await page.goto(f"{B}/t/{T}/projects/{P2}?tab=setup", wait_until="domcontentloaded")
            rfis=main_.get_by_role("switch",name="RFIs",exact=True); await expect(rfis).to_be_visible(timeout=60000)
            await expect(rfis).not_to_be_checked(); await expect(rfis).to_be_enabled()
            await expect(main_.get_by_role("switch",name="Photos",exact=True)).to_be_disabled(); await expect(main_.get_by_role("switch",name="Photos",exact=True)).not_to_be_checked()
            await expect(main_.get_by_role("switch",name="Drawings",exact=True)).not_to_be_checked(); await expect(main_.get_by_role("switch",name="Programmes",exact=True)).to_be_checked()
            await expect(main_.get_by_text("Switching one off hides it and stops new entries; nothing is deleted.")).to_be_visible()
            await rfis.scroll_into_view_if_needed(); await expect(rfis).to_be_in_viewport(ratio=1)
            await page.screenshot(path=f"{OUT}/setup-{W}.png")
            passed("project Setup still lists the switched-off features with their switches, for someone who manages the project")
            await rfis.click(); await expect(rfis).to_be_checked()
            assert mk.called("project_modules")==[{"tenant_id":T,"project_id":P2,"module_id":"rfis","enabled":True}], mk.called("project_modules")
            nav=await sections(page); await expect(nav.get_by_role("button",name="RFIs",exact=True)).to_be_visible(); await expect(nav.get_by_role("button",name="Drawings",exact=True)).to_have_count(0); await close(page)
            await main_.get_by_role("switch",name="Programmes",exact=True).click(); await expect(main_.get_by_role("switch",name="Programmes",exact=True)).not_to_be_checked()
            nav=await sections(page); await expect(nav.get_by_role("button",name="Programmes",exact=True)).to_have_count(0); await expect(nav.get_by_role("button",name="Setup",exact=True)).to_be_visible(); await close(page)
            assert [c for c in mk.called("project_modules")][-1]=={"tenant_id":T,"project_id":P2,"module_id":"programmes","enabled":False}
            assert not [n for n,_ in mk.calls if n.startswith("delete") or n=="project_records"], mk.calls
            passed("switching RFIs back on returns it to the menu at once; switching Programmes off removes it from the menu; only the switch is saved and nothing is deleted")
        else:
            nav=await sections(page); await expect(nav.get_by_role("button",name="Setup",exact=True)).to_have_count(0); await close(page)
            await page.goto(f"{B}/t/{T}/projects/{P2}?tab=setup", wait_until="domcontentloaded")
            await expect(main_.get_by_role("region",name="Section not available")).to_be_visible(timeout=60000)
            await expect(main_.get_by_role("switch")).to_have_count(0)
            assert not mk.called("project_modules")
            passed("employee: no Setup, no feature switches, even by direct link")
        assert not errors, errors
        assert mk.report()
    except Exception:
        print("FAILED at", page.url); print((await page.locator("body").aria_snapshot())[:5000]); print(mk.calls[-3:], mk.refused); await page.screenshot(path=f"{OUT}/failure.png"); raise
    finally: await ctx.close()
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(headless=True)
        await run(b,"owner_admin"); await run(b,"employee"); await b.close()
    print(f"{ok} of {TOTAL} checks passed at {W}"); sys.exit(0 if ok==TOTAL else 1)
if __name__=="__main__": asyncio.run(main())
