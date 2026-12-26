"""Synthetic-only People detail and heading checks. All network interception precedes navigation."""
import asyncio, os, sys, re
from pathlib import Path
from playwright.async_api import async_playwright, expect
ROOT=Path(os.environ.get('PROJECT_ROOT','/dev-server'))
fixture=ROOT/'tests/browser/people/add_and_invite.py'
ns={'__file__':str(fixture),'__name__':'fixture'}
exec(compile(fixture.read_text().rsplit('asyncio.run(main())',1)[0],str(fixture),'exec'),ns)
World,open_page,T,B= (ns[k] for k in ('World','open_page','T','B'))
W=int(sys.argv[1]) if len(sys.argv)>1 else 1280
OUT=Path('/tmp/browser/detail-sign-in'); OUT.mkdir(parents=True,exist_ok=True)
async def check(browser,role):
    w=World(role); ctx,page=await open_page(browser,w)
    try:
        async def person(name):
            p=w.named(name)[0]
            await page.goto(f'{B}/t/{T}/people/{p["id"]}',wait_until='domcontentloaded')
            await expect(page.get_by_role('heading',name=name,exact=True)).to_be_visible()
            return p
        if role=='owner_admin':
            await person('ZZ Una Unlinked')
            login=page.get_by_label('Linked login',exact=True)
            await expect(login).to_be_visible()
            invite=page.get_by_role('button',name='Invite ZZ Una Unlinked to sign in',exact=True)
            await expect(invite).to_be_visible()
            await invite.click()
            dlg=page.get_by_role('dialog',name='Invite ZZ Una Unlinked',exact=True)
            await expect(dlg.get_by_label('Email',exact=True)).to_have_value('una@fictional.test')
            await expect(dlg.get_by_label('Role',exact=True)).to_have_text('Employee')
            assert not w.server
            await dlg.get_by_role('button',name='Cancel',exact=True).click()
            await expect(dlg).to_have_count(0)
            await expect(invite).to_be_visible()
            await page.screenshot(path=str(OUT/f'detail-{W}.png'))
            print('PASS detail Invite on exact saved profile, Employee review, cancel sends nothing')
            await person('ZZ Dee Duplicate')
            await expect(page.get_by_text('Select their email in Linked login above',exact=True)).to_be_visible()
            await expect(page.get_by_role('button',name=re.compile('^Invite'))).to_have_count(0)
            print('PASS matching membership prompts linking instead of inviting')
            for name,status,action in [('ZZ Eli Employee','active','Password reset'),('ZZ Pia Pending','invitation pending','Resend or withdraw'),('ZZ Sue Suspended','suspended',None),('ZZ Ian Inactive',None,None)]:
                await person(name)
                await expect(page.get_by_role('button',name=re.compile('^Invite'))).to_have_count(0)
                if status: await expect(page.get_by_text('Sign-in: '+status,exact=True)).to_be_visible()
                if action:
                    await expect(page.get_by_role('link',name=f'{action} for {name} in Settings, Users',exact=True)).to_have_attribute('href',f'/t/{T}/settings/users')
                else: await expect(page.get_by_role('link',name=re.compile('Settings, Users'))).to_have_count(0)
            print('PASS active/pending Users links and suspended/inactive protections')
            await page.goto(f'{B}/t/{T}/people',wait_until='domcontentloaded')
            await expect(page.get_by_role('button',name='Add person',exact=True)).to_be_visible()
            header=page.locator('header').filter(has=page.get_by_role('heading',name='People',exact=True))
            controls=header.get_by_role('link').or_(header.get_by_role('button'))
            assert await controls.count()>=4
            for control in await controls.all():
                await expect(control).to_be_in_viewport(ratio=1)
            box=await header.bounding_box(); assert box and box['x']>=0 and box['x']+box['width']<=W
            await header.screenshot(path=str(OUT/f'heading-{W}.png'))
            print('PASS every People heading control fits in viewport')
        else:
            await person('ZZ Eli Employee')
            await expect(page.get_by_label('Linked login',exact=True)).to_have_count(0)
            await expect(page.get_by_text(re.compile('Sign-in:|No sign-in|already has access'))).to_have_count(0)
            await expect(page.get_by_role('button',name=re.compile('^Invite'))).to_have_count(0)
            assert not any('invited_at' in u for u in w.urls)
            print(f'PASS {role}: no sign-in controls or membership-list request')
        assert not w.server and not w.calls and not page.errors,(w.server,w.calls,page.errors)
        assert w.report()
    except Exception:
        print('FAILED at',page.url); print(await page.locator('body').aria_snapshot()); raise
    finally: await ctx.close()
async def main():
    async with async_playwright() as p:
        browser=await p.chromium.launch(headless=True)
        for role in ['owner_admin','resource_manager','employee']: await check(browser,role)
        await browser.close()
    print(f'6 checks passed at {W}')
if __name__=='__main__': asyncio.run(main())
