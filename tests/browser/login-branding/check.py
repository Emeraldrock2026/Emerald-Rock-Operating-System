"""Branding regression: fully synthetic login, demo/non-demo workspaces and administration.
Run: python3 tests/browser/login-branding/check.py [1280|390]. No real service request is forwarded.
"""
import asyncio, sys, json, re
from pathlib import Path
from urllib.parse import urlparse
from playwright.async_api import async_playwright, expect
ROOT=Path('/dev-server')
sys.path.insert(0,str(ROOT/'tests/browser'))
from strict import Strict, T, B, fake_session, isolated_context
WIDTH=int(sys.argv[1]) if len(sys.argv)>1 else 1280
class BrandingMock(Strict):
    def __init__(self,demo):
        super().__init__(); self.demo=demo; self.logins=0
    def session(self,tail,u,one):
        v=super().session(tail,u,one)
        def brand(row):
            if isinstance(row,dict):
                return {k: ('Fictional Rock Consulting' if k=='display_name' else 'Fictional Rock Consulting Ltd' if k=='business_name' else self.demo if k=='is_demo' else brand(val)) for k,val in row.items()}
            if isinstance(row,list): return [brand(x) for x in row]
            return row
        return brand(v)
    async def handle(self,route):
        path=urlparse(route.request.url).path
        # Every auth/data/storage request is fulfilled or aborted, never continued.
        if path.startswith('/auth/v1/token'):
            self.logins+=1
            return await route.fulfill(content_type='application/json',body=json.dumps(fake_session()))
        if path.endswith('/rpc/is_platform_admin') or path.endswith('/rpc/claim_platform_admin'):
            return await route.fulfill(content_type='application/json',body='true')
        return await super().handle(route)
async def branding(page):
    await expect(page.get_by_role('paragraph').filter(has_text=re.compile(r'^Emerald Rock OS$')).filter(visible=True)).to_be_visible()
    await expect(page.get_by_text(re.compile(r'Test environment|Live business|Production business'))).to_have_count(0)
async def run(browser,demo,login):
    mock=BrandingMock(demo)
    if login:
        ctx=await browser.new_context(viewport={'width':WIDTH,'height':1800 if WIDTH==1280 else 844})
    else:
        ctx=await isolated_context(browser,viewport={'width':WIDTH,'height':1800 if WIDTH==1280 else 844})
    await ctx.route('**/*',mock.handle)
    page=await ctx.new_page()
    page.on('pageerror',lambda e: print('PAGEERROR:',e))
    page.on('console',lambda m: m.type=='error' and print('CONSOLE ERROR:',m.text))
    try:
        destination=f'/t/{T}/projects'
        if login:
            await page.goto(B+'/auth?redirect='+destination,wait_until='domcontentloaded')
            await expect(page.get_by_role('heading',name='Welcome Back',exact=True)).to_be_visible()
            await branding(page)
            await page.get_by_label('Work Email',exact=True).fill('owner@fictional.test')
            await page.get_by_label('Password',exact=True).fill('synthetic-password-not-a-real-account')
            await expect(page.get_by_role('button',name='Sign In',exact=True)).to_be_enabled()
            await page.screenshot(path=f'/tmp/browser/login-branding/login-{WIDTH}.png')
            await page.get_by_role('button',name='Sign In',exact=True).click()
        else:
            await page.goto(B+destination,wait_until='domcontentloaded')
        await expect(page.get_by_role('button',name='New Projects',exact=True)).to_be_visible()
        if WIDTH<1024:
            await expect(page.get_by_text('Active business: Fictional Rock Consulting',exact=True)).to_be_visible()
            await page.get_by_role('button',name='Menu',exact=True).click()
        await branding(page)
        await expect(page.get_by_text('Fictional Rock Consulting',exact=True).filter(visible=True)).to_be_visible()
        if WIDTH<1024:
            await page.get_by_role('button',name='Close',exact=True).click()
        await expect(page.get_by_text('Demo business',exact=True)).to_have_count(1 if demo else 0)
        await page.screenshot(path=f'/tmp/browser/login-branding/{"demo" if demo else "non-demo"}-{WIDTH}.png')
        if login: assert mock.logins==1
        await page.goto(B+'/admin',wait_until='domcontentloaded')
        await expect(page.get_by_role('button',name='New Business',exact=True)).to_be_visible()
        await branding(page)
        await expect(page.get_by_text('Platform Administration',exact=True)).to_be_visible()
        await page.screenshot(path=f'/tmp/browser/login-branding/admin-{WIDTH}.png')
        assert mock.report()
        print(f'PASS {WIDTH}: {"demo" if demo else "non-demo"}, {"login and " if login else ""}workspace and administration branding; no real network forwarded')
    except Exception:
        print('FAILED at',page.url)
        print(await page.locator('body').aria_snapshot())
        await page.screenshot(path='/tmp/browser/login-branding/failure.png')
        raise
    finally: await ctx.close()
async def main():
    async with async_playwright() as p:
        browser=await p.chromium.launch(headless=True)
        await run(browser,False,True)
        await run(browser,True,False)
        await browser.close()
asyncio.run(main())
