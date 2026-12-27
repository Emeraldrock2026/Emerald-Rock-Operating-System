"""Programme Integrity -> Ask River -> back: the finished check is kept in this tab's memory only, for the same person, business and
project, and is dropped on reload, Clear result, sign-out and loss of access. Everything is made up and every request is intercepted
before first navigation (see check.py and ../strict.py); River's answers come from the marked stand-in, so no AI service is reached.
Run python3 tests/browser/river/return_journey.py [1280|390]."""
import asyncio, json, re, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import check as R
from check import start, run_demo, main_nav, in_view, no_sideways_scroll, clean, fail, MINE, T, B, W, OUT
from playwright.async_api import async_playwright, expect
TOTAL=7; OK=0
def passed(s):
    global OK
    OK+=1; print('PASS',s,flush=True)
PRIVATE=['64.96','90.13','A100','Synthetic','demo.json']
async def nothing_stored(page,ctx):
    held=await page.evaluate("JSON.stringify([Object.entries(localStorage),Object.entries(sessionStorage)])")+json.dumps(await ctx.cookies())
    dbs=await page.evaluate("indexedDB.databases ? indexedDB.databases().then(d=>d.map(x=>x.name)) : []")
    for word in PRIVATE: assert word not in held,f'{word} is in browser storage'
    assert not [d for d in dbs if re.search('integrity|river|programme',d or '',re.I)],dbs
def result(page): return page.get_by_role('region',name='Assessment result',exact=True)
back=lambda page: page.get_by_role('complementary',name='Context',exact=True).get_by_role('link',name='Back to your programme check',exact=True)
KEPT='Result kept from earlier in this session.'
NONE='No check has been run in this session'
async def shown(page):
    await expect(result(page).get_by_text('64.96',exact=True)).to_be_visible(); await expect(result(page).get_by_text('90.13%',exact=True)).to_be_visible()

async def standalone(browser):
    w,c,page,errs=await start(browser)
    try:
        await page.goto(f'{B}/t/{T}/integrity',wait_until='domcontentloaded')
        await expect(page.get_by_label('Revision (Optional)',exact=True)).to_be_visible(timeout=60000)
        await page.get_by_label('Revision (Optional)',exact=True).fill('Rev B')
        await run_demo(page)
        counts=await result(page).get_by_role('list').first.inner_text()
        await page.get_by_role('button',name='Ask River',exact=True).click()
        link=back(page); await expect(link).to_be_visible(); await in_view(page,link)
        box=await link.bounding_box(); assert box and box['height']>=40,box
        await expect(page.get_by_text('Not shared yet.',exact=True)).to_be_visible()
        await no_sideways_scroll(page); await page.screenshot(path=str(OUT/f'return-link-{W}.png'))
        await link.click()
        await shown(page)
        await expect(page.get_by_text(KEPT,exact=True)).to_be_visible()
        await expect(page.get_by_label('Revision (Optional)',exact=True)).to_have_value('Rev B')
        assert await result(page).get_by_role('list').first.inner_text()==counts
        assert not w.asks,'going to River and back sent nothing to the AI'
        await no_sideways_scroll(page); await page.screenshot(path=str(OUT/f'returned-{W}.png'))
        passed('River shows a clear way back; the same result, counts and revision label are there on return, and nothing was shared')

        # The kept result still makes the real report, and the file itself was not kept.
        async with page.expect_download() as d: await page.get_by_role('button',name='PDF Report',exact=True).click()
        pdf=Path(await (await d.value).path()).read_bytes()
        assert pdf[:5]==b'%PDF-' and len(pdf)>5000,len(pdf)
        for name in ['Spreadsheet (CSV)','Full Report (JSON)','Ask River','Clear Result']: await in_view(page,page.get_by_role('button',name=name,exact=True))
        await expect(page.get_by_text('5 activities · 4 relationships',exact=True)).to_have_count(0)
        await page.get_by_role('button',name='Run Check Again',exact=True).click()
        await expect(page.get_by_role('alert').filter(has_text='Choose the current programme file again')).to_be_visible()
        await shown(page)
        await nothing_stored(page,c)
        passed('the kept result still downloads a genuine PDF; the file is not kept, and nothing is in browser storage, cookies or a browser database')

        # Sharing stays opt-in after the round trip.
        await page.get_by_role('button',name='Ask River',exact=True).click()
        await expect(page.get_by_text('Not shared yet.',exact=True)).to_be_visible()
        await page.get_by_role('list',name='Suggestions',exact=True).get_by_role('button',name='Explain what I can access',exact=True).click()
        await expect(page.get_by_role('article',name="River's answer",exact=True)).to_have_count(1)
        assert len(w.asks)==1 and not w.asks[0]['shared'] and '64.96' not in w.asks[0]['raw'] and 'A100' not in w.asks[0]['raw']
        await back(page).click(); await shown(page)
        passed('after returning and asking again, findings are still unshared until confirmed, and the result is still there')

        # Clear result, then reload.
        await page.get_by_role('button',name='Clear Result',exact=True).click()
        await expect(page.get_by_role('heading',name=NONE,exact=True)).to_be_visible(); await expect(result(page)).to_have_count(0)
        nav=await main_nav(page); await nav.get_by_role('link',name='River',exact=True).click()
        await expect(page.get_by_role('complementary',name='Context',exact=True)).to_be_visible(); await expect(back(page)).to_have_count(0)
        nav=await main_nav(page); await nav.get_by_role('link',name='Programme Integrity',exact=True).click()
        await expect(page.get_by_role('heading',name=NONE,exact=True)).to_be_visible()
        await run_demo(page)
        await page.reload(wait_until='domcontentloaded')
        await expect(page.get_by_role('heading',name=NONE,exact=True)).to_be_visible(); await expect(result(page)).to_have_count(0)
        await page.goto(f'{B}/t/{T}/river',wait_until='domcontentloaded')
        await expect(page.get_by_role('heading',name="Hello, I'm River.",exact=True)).to_be_visible()
        await expect(back(page)).to_have_count(0); await expect(page.get_by_text('Programme integrity findings',exact=False)).to_have_count(0)
        assert not errs,errs
        clean(w)
        passed('Clear result and a reload each drop the kept result, and River then offers no way back to one')
    except Exception:
        await fail(page,errs); raise
    finally: await c.close()

async def with_project(browser):
    w,c,page,errs=await start(browser)
    # The usual fixture always supplies a synthetic session. For this test, logout must actually remove it until an explicit mocked sign-in.
    await c.add_init_script('''(() => { const get=Storage.prototype.getItem; Storage.prototype.getItem=function(k){return window.zzSignedOut && k.startsWith('sb-') && k.endsWith('-auth-token') ? null : get.call(this,k);}; })();''')
    async def logout(route):
        await page.evaluate('window.zzSignedOut=true')
        await route.fulfill(status=204)
    async def signin(route):
        from strict import fake_session
        await page.evaluate('window.zzSignedOut=false')
        await route.fulfill(content_type='application/json',body=json.dumps(fake_session()))
    await c.route('**/auth/v1/logout**',logout)
    await c.route('**/auth/v1/token**',signin)
    project={'id':MINE,'reference':'ZZ-26-0001','name':'ZZ Hawthorn Quay MSCP'}; state={'team':True,'module':True}
    w.tables['projects']=lambda q,u: [project] if state['team'] and q.get('id',[''])[0]==f'eq.{MINE}' else []
    w.tables['project_modules']=lambda q,u: [{'module_id':'programmes','enabled':state['module']}]
    reads=lambda: len([u for u in w.urls if u.startswith('projects?') and MINE in u])
    try:
        await page.goto(f'{B}/t/{T}/integrity?project={MINE}',wait_until='domcontentloaded')
        await expect(page.get_by_label('Current Programme',exact=True)).to_be_visible(timeout=60000)
        await run_demo(page)
        await page.get_by_role('button',name='Ask River',exact=True).click()
        await expect(back(page)).to_have_attribute('href',re.compile(rf'/integrity\?project={MINE}$'))
        # Another project, or none, never shows this project's result; the result waits for its own project.
        nav=await main_nav(page); await nav.get_by_role('link',name='Programme Integrity',exact=True).click()
        await expect(page.get_by_role('heading',name=NONE,exact=True)).to_be_visible(); await expect(result(page)).to_have_count(0)
        nav=await main_nav(page); await nav.get_by_role('link',name='River',exact=True).click()
        before=reads(); await back(page).click()
        await shown(page); await expect(page.get_by_text(KEPT,exact=True)).to_be_visible()
        assert reads()>before,'the project was not asked for again on return'
        passed('a result run for a project comes back only under that project, after the project is checked again, never on the checker without a project')

        # Taken off the project team while on River: the return is refused and the result is gone for good.
        await page.get_by_role('button',name='Ask River',exact=True).click(); await expect(back(page)).to_be_visible()
        state['team']=False
        await back(page).click()
        await expect(page.get_by_role('heading',name="This Project Isn't Available To You",exact=True)).to_be_visible()
        await expect(result(page)).to_have_count(0); await expect(page.get_by_text('64.96',exact=True)).to_have_count(0)
        state['team']=True
        nav=await main_nav(page); await nav.get_by_role('link',name='River',exact=True).click()
        await expect(page.get_by_role('complementary',name='Context',exact=True)).to_be_visible(); await expect(back(page)).to_have_count(0)
        await page.go_back()
        await expect(page.get_by_role('heading',name=NONE,exact=True)).to_be_visible(); await expect(result(page)).to_have_count(0)
        passed('removed from the project team: the way back is refused, the kept result is dropped and does not return when access is restored')

        # Programmes switched off for the project has the same effect.
        await run_demo(page)
        await page.get_by_role('button',name='Ask River',exact=True).click(); await expect(back(page)).to_be_visible()
        state['module']=False
        await back(page).click()
        await expect(page.get_by_role('heading',name="Programmes Isn't Switched On For This Project",exact=True)).to_be_visible()
        await expect(result(page)).to_have_count(0)
        state['module']=True
        nav=await main_nav(page); await nav.get_by_role('link',name='River',exact=True).click()
        await expect(page.get_by_role('complementary',name='Context',exact=True)).to_be_visible(); await expect(back(page)).to_have_count(0)
        await page.go_back()
        # Signing out drops whatever is held, before the next person uses the tab.
        await expect(page.get_by_role('heading',name=NONE,exact=True)).to_be_visible()
        await run_demo(page)
        await page.get_by_role('button',name='Ask River',exact=True).click(); await back(page).click(); await shown(page)
        if W<1024: await page.get_by_role('button',name='Menu',exact=True).click()
        await page.get_by_role('button',name=re.compile('^Account menu')).filter(visible=True).click()
        await page.get_by_role('menuitem',name='Sign Out',exact=True).click()
        await expect(page).to_have_url(re.compile('/auth'))
        # Explicitly sign in again through the mocked form (same document, no reload), then history returns to River.
        await page.get_by_label('Work Email',exact=True).fill('owner@fictional.test')
        await page.get_by_label('Password',exact=True).fill('fictional-only-password')
        await page.get_by_role('button',name='Sign In',exact=True).click()
        await expect(page.get_by_role('heading',name='No Business Access Yet',exact=True)).to_be_visible()
        await page.go_back()
        await expect(page.get_by_role('complementary',name='Context',exact=True)).to_be_visible()
        await expect(back(page)).to_have_count(0); await expect(page.get_by_text('Programme integrity findings',exact=False)).to_have_count(0)
        await nothing_stored(page,c)
        assert not errs,errs
        clean(w)
        passed('Programmes switched off for the project drops the result too, and so does signing out')
    except Exception:
        await fail(page,errs); raise
    finally: await c.close()

async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(headless=True)
        await standalone(b); await with_project(b); await b.close()
    print(f'{OK} of {TOTAL} checks passed at {W}'); sys.exit(0 if OK==TOTAL else 1)
if __name__=='__main__': asyncio.run(main())
