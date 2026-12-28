"""OS refinement phase 1: slim menu rail, floating River, crib cards and the Action Centre, on the real OS pages with every
request intercepted before first navigation. Sign-in, business, projects and approvals are made up; River's two server
functions are answered by the stand-in from tests/browser/river/check.py. Nothing reaches the database or an AI service.
Run python3 tests/browser/os-refinement/phase1.py [1280|390]."""
import asyncio, re, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1])); sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'river'))
from strict import T, B
import check as river
from check import start, MINE, W
from playwright.async_api import async_playwright, expect
expect.set_options(timeout=15000)
OUT=Path('/tmp/browser/os-refinement'); OUT.mkdir(parents=True,exist_ok=True)
ALL=('clients_projects','resource_planning','commercial','timesheets','programmes')
PHONE=W<1024
OK=0
def passed(s):
    global OK
    OK+=1; print('PASS',s,flush=True)
async def nav_of(page):
    if PHONE:
        await page.get_by_role('button',name='Menu',exact=True).click()
        return page.get_by_role('dialog')
    return page.get_by_role('complementary').filter(has=page.get_by_role('navigation',name='Main',exact=True)).filter(visible=True)
async def labels(page):
    side=await nav_of(page)
    main=side.get_by_role('navigation',name='Main',exact=True)
    await expect(main.get_by_role('link',name='Home',exact=True)).to_be_visible()
    names=[(await l.inner_text()).strip() for l in await main.get_by_role('link').all()]
    foot=[(await l.inner_text()).strip() for l in await side.get_by_role('navigation',name='Settings',exact=True).get_by_role('link').all()]
    if PHONE: await page.keyboard.press('Escape')
    return names,foot
async def fail(page,errs):
    print('FAILED at',page.url,errs); print(await page.locator('body').aria_snapshot()); await page.screenshot(path=str(OUT/f'failure-{W}.png'))

async def owner(browser):
    w,c,page,errs=await start(browser,modules=ALL)
    w.rpcs['approval_summary']=lambda b:{'approver':True,'admin':True,'time_on':True,'timesheets':2,'leave':1}
    try:
        await page.goto(f'{B}/t/{T}',wait_until='domcontentloaded')
        names,foot=await labels(page)
        assert names==['Home','Opportunities','Projects','Resources','Plan','PlanSure','Time','Finance','People','Library','My Space'],names
        assert foot==['Settings'],foot
        passed('owner menu is in lifecycle order with Settings at the foot and no River item')
        if not PHONE:
            rail=page.get_by_role('complementary').filter(has=page.get_by_role('navigation',name='Main',exact=True))
            box=await rail.bounding_box(); assert box['width']<=80 and box['x']+box['width']>=W-1,box
            time=rail.get_by_role('link',name='Time',exact=True)
            tb=await time.bounding_box(); assert tb['width']<=48,tb
            await time.focus(); await expect(page.get_by_role('tooltip',name='Time',exact=True)).to_be_visible()
            await expect(rail.get_by_role('link',name='ZZ Test Business Home',exact=True)).to_be_visible()
            await expect(page.get_by_role('link',name='ZZ Test Business Home',exact=True)).to_have_count(2)
            await time.click(); await expect(page).to_have_url(re.compile(r'/time$'))
            await expect(rail.get_by_role('link',name='Time',exact=True)).to_have_attribute('aria-current','page')
            await expect(rail.get_by_role('button',name=re.compile('^Account menu for'))).to_be_visible()
            passed('desktop rail is slim, icon-only, named on focus, marks the active area and keeps the account menu')
            await page.keyboard.press('Control+k'); await expect(page.get_by_role('combobox',name='Search pages')).to_be_visible()
            await page.get_by_role('combobox',name='Search pages').fill('River'); await expect(page.get_by_role('option',name='River',exact=True)).to_be_visible()
            await page.keyboard.press('Escape'); await expect(page.get_by_role('combobox',name='Search pages')).to_be_hidden()
            passed('Ctrl+K opens search, which still finds the River full page')
        else:
            await page.get_by_role('button',name='Menu',exact=True).click()
            d=page.get_by_role('dialog'); await expect(d.get_by_role('link',name='Finance',exact=True)).to_contain_text('Finance')
            await d.get_by_role('link',name='Time',exact=True).click(); await expect(page).to_have_url(re.compile(r'/time$')); await expect(d).to_be_hidden()
            passed('phone drawer lists the same areas with their labels and closes on selection')
        # Action Centre
        bell=page.get_by_role('button',name='Action Centre, 3 waiting',exact=True).filter(visible=True)
        await bell.click(); ac=page.get_by_role('region',name='Action Centre',exact=True)
        rows=ac.get_by_role('listitem'); await expect(rows).to_have_count(2)
        await expect(rows.nth(0)).to_contain_text('2 timesheets are waiting for your decision'); await expect(rows.nth(1)).to_contain_text('1 leave request is waiting for your decision')
        assert page.url.endswith('/time'),page.url
        await rows.nth(1).get_by_role('link').click(); await expect(page).to_have_url(re.compile(r'/approvals$')); await expect(ac).to_be_hidden()
        passed('bell opens the Action Centre in place with the real pending approvals, each linking to its source')
        # Crib card and Ask River
        await page.goto(f'{B}/t/{T}/plan',wait_until='domcontentloaded')
        search=page.get_by_label('Search Programmes',exact=True); await search.fill('zz unsaved text')
        await page.get_by_role('button',name='Guidance For Plan',exact=True).click()
        card=page.get_by_role('group',name='Crib Card: Plan',exact=True)
        await expect(card.get_by_role('region',name='How To',exact=True).get_by_role('listitem')).to_have_count(2)
        await expect(card.get_by_role('region',name='Rules',exact=True)).to_contain_text('fixed snapshot')
        await expect(card.get_by_role('region',name='Related Pages',exact=True).get_by_role('link')).to_have_text(['PlanSure','Opportunities','Projects'])
        await card.get_by_role('button',name='Ask River',exact=True).click()
        panel=page.get_by_role('dialog',name='River',exact=True); await expect(panel.get_by_role('heading',name="Hello, I'm River.",exact=True)).to_be_visible()
        await expect(panel.get_by_role('textbox',name='Your Question For River',exact=True)).to_have_value('What can you do with a PlanSure check I choose to share?')
        assert not w.asks, w.asks
        await expect(panel.get_by_role('list',name='Suggestions',exact=True).get_by_role('button')).to_have_text(['What can you do with a PlanSure check I choose to share?','Explain what I can access'])
        assert page.url.endswith('/plan'),page.url
        await page.keyboard.press('Escape'); await expect(panel).to_be_hidden()
        await expect(search).to_have_value('zz unsaved text')
        passed('lightbulb crib card shows how-to, rules and permitted links; Ask River opens the panel with a starter, sends nothing and keeps the page text')
        # Floating River on a project
        await page.goto(f'{B}/t/{T}/projects/{MINE}',wait_until='domcontentloaded')
        dock=page.get_by_role('button',name='Open River',exact=True)
        await expect(dock).to_be_visible(); b=await dock.bounding_box(); vh=page.viewport_size['height']
        assert b['width']<=48 and b['y']+b['height']<=vh and b['x']+b['width']<=(W if PHONE else W-72),b
        await dock.click(); panel=page.get_by_role('dialog',name='River',exact=True)
        await expect(panel.get_by_role('link',name='ZZ-26-0001 ZZ Hawthorn Quay MSCP',exact=True)).to_be_visible()
        assert w.contexts[-1]=={'tenant':T,'project':MINE},w.contexts[-1]
        tips=panel.get_by_role('list',name='Suggestions',exact=True)
        await tips.get_by_role('button',name='Summarise this project',exact=True).click()
        await expect(panel.get_by_role('article',name="River's answer")).to_contain_text(river.MOCK)
        assert w.asks[-1]['project']==MINE and w.asks[-1]['tenant']==T
        await panel.get_by_role('button',name='Close').click(); await expect(panel).to_be_hidden(); await expect(dock).to_be_focused()
        assert page.url.endswith(f'/projects/{MINE}'),page.url
        await dock.click(); await panel.get_by_role('link',name='Open River As A Full Page',exact=True).click()
        await expect(page).to_have_url(re.compile(rf'/river\?project={MINE}$')); await expect(page.get_by_role('button',name='Open River',exact=True)).to_have_count(0)
        await expect(page.get_by_role('article',name="River's answer")).to_contain_text(river.MOCK)
        passed('floating River opens the real read-only conversation for the project on show, returns focus, and deep-links to the full page')
        assert not errs,errs
        assert not w.refused,w.refused
        await page.goto(f'{B}/t/{T}/time',wait_until='domcontentloaded'); await expect(page.get_by_role('button',name='Guidance For Time',exact=True)).to_be_visible()
        await page.screenshot(path=str(OUT/f'owner-{W}.png'))
    except Exception:
        await fail(page,errs); raise
    finally: await c.close()

async def others(browser):
    # A manager with commercial access: no pipeline, no Finance; Business stays.
    w,c,page,errs=await start(browser,role='resource_manager',modules=ALL)
    try:
        await page.goto(f'{B}/t/{T}',wait_until='domcontentloaded')
        names,foot=await labels(page)
        assert names==['Home','My Projects','Resources','Plan','PlanSure','Time','Business','People','Library','My Space'],names
        passed('manager sees managed areas only: no Opportunities and no Finance')
    except Exception:
        await fail(page,errs); raise
    finally: await c.close()
    # An employee without River: assigned work only, no floating River and no Ask River on crib cards; nothing waiting.
    w,c,page,errs=await start(browser,role='employee',modules=ALL,member=False)
    try:
        await page.goto(f'{B}/t/{T}/projects',wait_until='domcontentloaded')
        names,foot=await labels(page)
        assert names==['Home','My Projects','My Work','Plan','PlanSure','Time','Library','My Space'] and foot==['Settings'],(names,foot)
        await expect(page.get_by_role('button',name='Open River',exact=True)).to_have_count(0)
        await page.get_by_role('button',name='Guidance For Projects',exact=True).click()
        card=page.get_by_role('group',name='Crib Card: Projects',exact=True)
        await expect(card.get_by_role('button',name='Ask River',exact=True)).to_have_count(0)
        links=card.get_by_role('region',name='Related Pages',exact=True).get_by_role('link')
        await expect(links).to_have_text(['Resources','Plan'])
        await page.keyboard.press('Escape')
        await page.get_by_role('button',name='Action Centre',exact=True).filter(visible=True).click()
        ac=page.get_by_role('region',name='Action Centre',exact=True)
        await expect(ac).to_contain_text('Nothing is waiting for you.'); await expect(ac.get_by_role('listitem')).to_have_count(0)
        assert not w.contexts and not w.asks,(w.contexts,w.asks)
        passed('employee sees own areas only, no River control without the grant, crib links limited to their menu, and no invented counts')
        assert not errs,errs
    except Exception:
        await fail(page,errs); raise
    finally: await c.close()

async def main():
    async with async_playwright() as p:
        browser=await p.chromium.launch(headless=True)
        await owner(browser); await others(browser)
        await browser.close()
    print(f'{OK} checks passed at {W}')
if __name__=='__main__': asyncio.run(main())
