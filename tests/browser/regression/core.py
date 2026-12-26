"""Regression sweep after the invitation work: Project Register, Resource planner, My week (timesheets), Expenses, My space
(diary and personal sections) and the menu, as an Owner/Admin and as an Employee. Sign-in is synthetic and every data request is
answered here (unknown reads come back empty), so nothing is read from or written to the database. It checks that each page
opens without an error and that the menu matches the role. Run: python3 tests/browser/regression/core.py [1280|390]."""
import asyncio, sys, os, re
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from playwright.async_api import async_playwright, expect
from strict import Strict, T, B, U, isolated_context
W=int(sys.argv[1]) if len(sys.argv)>1 else 1280
PHONE=W<1024
OUT="/tmp/browser/regression"; os.makedirs(OUT, exist_ok=True)
ME=U(91); ok=0
def passed(m):
    global ok; ok+=1; print("PASS",m)
PERSON={"id":U(201),"full_name":"ZZ Sam Sweep","job_title":"ZZ Planner","email":None,"active":True,"user_id":ME,"version":1}
MENU={"owner_admin":["Home","Projects","Resources","People","My Space","Business"],"employee":["Home","My Projects","My Work","My Space"]}
PAGES=[("projects",None,{"owner_admin":("button","New Projects"),"employee":("heading",re.compile("Projects",re.I))}),
       ("planner",None,{"owner_admin":("heading","Resource Planner"),"employee":("heading","My Work")}),
       ("time",None,{"owner_admin":("heading","My Week"),"employee":("heading","My Week")}),
       ("time?view=expenses","Record what you spent or drove for work",{"owner_admin":("heading","Expenses"),"employee":("heading","Expenses")}),
       ("people/me","My Diary",{"owner_admin":("heading","My Space"),"employee":("heading","My Space")})]
async def sweep(browser, role):
    w=Strict(role=role, commercial=role=="owner_admin", modules=("clients_projects","resource_planning","commercial","timesheets"))
    w.tables["employees"]=lambda q,u: [PERSON]
    ctx=await isolated_context(browser, viewport={"width":W,"height":1800 if not PHONE else 844})
    await ctx.route("**/*", w.handle)
    page=await ctx.new_page(); errors=[]
    page.on("pageerror", lambda e: errors.append(str(e)))
    try:
        for path,text,want in PAGES:
            await page.goto(f"{B}/t/{T}/{path}", wait_until="domcontentloaded")
            kind,name=want[role]
            await expect(page.get_by_role(kind, name=name, exact=isinstance(name,str)).filter(visible=True).first).to_be_visible()
            if text: await expect(page.get_by_text(re.compile(text)).first).to_be_visible()
            await expect(page.get_by_text(re.compile("Something went wrong|Page not found|Unexpected error", re.I))).to_have_count(0)
            assert not errors, (path, errors)
            await page.screenshot(path=f"{OUT}/{role}-{path.split('?')[-1].replace('/','-').replace('=','-')}-{W}.png")
            passed(f"{role}: {path} opens")
        if PHONE: await page.get_by_role("button", name="Menu", exact=True).click()
        nav=page.get_by_role("navigation", name=re.compile("Main|Primary", re.I)).filter(visible=True).first
        for label in MENU[role]: await expect(nav.get_by_role("link", name=label, exact=True)).to_be_visible()
        for label in set(MENU["owner_admin"])-set(MENU[role]): await expect(nav.get_by_role("link", name=label, exact=True)).to_have_count(0)
        passed(f"{role}: menu shows {', '.join(MENU[role])} and nothing else from the full menu")
        assert w.report(), "a save was attempted or a request was forwarded"
    except Exception:
        print("FAILED at", page.url, errors); print((await page.locator("body").aria_snapshot())[:3500]); raise
    finally: await ctx.close()
async def main():
    async with async_playwright() as p:
        browser=await p.chromium.launch(headless=True)
        await sweep(browser,"owner_admin"); await sweep(browser,"employee")
        await browser.close()
    print(f"{ok} of 12 checks passed at {W}"); sys.exit(0 if ok==12 else 1)
asyncio.run(main())
