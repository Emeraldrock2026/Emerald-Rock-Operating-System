"""A person's profile page: OS access status and the one sensible next step for each state, and who may see any of it.
Sign-in is synthetic and every read and save is answered from made-up people (the stand-in in add_and_invite.py and invite.py);
the handler is installed before the first page is opened, so nothing is sent and nothing reaches the database.
Run: python3 tests/browser/people/detail_sign_in.py [1280|390]."""
import asyncio, os, sys, re
sys.path.insert(0, os.path.dirname(__file__))
from playwright.async_api import async_playwright, expect
from add_and_invite import World, open_page, T, B, U
W=int(sys.argv[1]) if len(sys.argv)>1 else 1280
OUT='/tmp/browser/detail-sign-in'; os.makedirs(OUT,exist_ok=True)
TOTAL=6; ok=0
def passed(m):
    global ok; ok+=1; print('PASS',m)
async def check(browser,role):
    w=World(role); ctx,page=await open_page(browser,w)
    main_=page.get_by_role('main'); invite=main_.get_by_role('button',name='Invite To OS')
    async def person(n,name):
        await page.goto(f'{B}/t/{T}/people/{U(n)}',wait_until='domcontentloaded')
        await expect(main_.get_by_role('heading',name=name,exact=True)).to_be_visible(timeout=60000)
    try:
        if role=='owner_admin':
            await person(12,'ZZ Sam Profile')
            await expect(main_.get_by_role('heading',name='OS Access')).to_be_visible()
            await expect(main_.get_by_text('Profile only',exact=True)).to_be_visible()
            await expect(main_.get_by_text('This person has a profile but no login. Invite them to give them one.')).to_be_visible()
            await expect(main_.get_by_label('Linked Login',exact=True)).to_be_visible()
            await invite.scroll_into_view_if_needed(); await expect(invite).to_be_in_viewport(ratio=1)
            await invite.click()
            d=page.get_by_role('dialog',name='Invite ZZ Sam Profile To OS')
            await expect(d.get_by_label('Work Email')).to_have_value('sam@zz-example.test')
            await expect(d.get_by_label('Role')).to_have_text('Employee')
            await expect(d.locator('input[type=password]')).to_have_count(0)
            send=d.get_by_role('button',name='Send Invitation'); await send.scroll_into_view_if_needed(); await expect(send).to_be_in_viewport(ratio=1)
            if W<500: assert await page.evaluate('document.documentElement.scrollWidth<=window.innerWidth+1'), 'the profile page scrolls sideways on a phone'
            await page.screenshot(path=f'{OUT}/detail-{W}.png')
            await d.get_by_role('button',name='Cancel').click()
            await expect(d).to_have_count(0); await expect(invite).to_be_visible()
            assert not w.fn and not w.sent and not w.calls,(w.fn,w.sent,w.calls)
            passed('profile only: Invite To OS on that exact profile with its email and Employee by default; cancelling sends and saves nothing')

            await person(17,'ZZ Lin Existing')
            await invite.click(); d=page.get_by_role('dialog',name='Invite ZZ Lin Existing To OS')
            await expect(d.get_by_text('This email already has a login in this business.')).to_be_visible()
            await expect(d.get_by_role('button',name='Link Existing Login')).to_be_visible()
            await expect(d.get_by_role('button',name='Send Invitation')).to_have_count(0); await expect(d.get_by_label('Role')).to_have_count(0)
            await d.get_by_role('button',name='Cancel').click()
            assert not w.fn and not w.sent
            passed('an email that already has a login here is offered linking, never a second invitation')

            for n,name,badge,text in [(11,'ZZ Alex Owner','Login active','Signs in as owner@fictional.test.'),
                                      (13,'ZZ Ivy Pending','Invitation pending',re.compile(r"Signs in as ivy@zz-example\.test\. They haven't signed in yet")),
                                      (14,'ZZ Sue Paused','Login suspended','Their login is suspended. Reactivate it in Settings › Users.'),
                                      (15,'ZZ Ian Left','Profile only',"This person is inactive, so they can't be invited.")]:
                await person(n,name)
                await expect(main_.get_by_text(badge,exact=True)).to_be_visible()
                await expect(main_.get_by_text(text)).to_be_visible()
                await expect(invite).to_have_count(0)
            assert not w.fn and not w.sent
            passed('active, pending, suspended and inactive people each show their status and where to act, with no Invite To OS')

            await page.goto(f'{B}/t/{T}/people',wait_until='domcontentloaded')
            add=main_.get_by_role('button',name='Add Person',exact=True); await expect(add).to_be_visible(timeout=60000)
            for control in [add,main_.get_by_role('link',name='Leave & Absence Calendar'),main_.get_by_role('link',name='Performance & Development'),main_.get_by_role('link',name='Documents & Policies')]:
                await expect(control).to_be_in_viewport(ratio=1)
            assert await page.evaluate('document.documentElement.scrollWidth<=window.innerWidth+1'), 'the People page scrolls sideways'
            await page.screenshot(path=f'{OUT}/heading-{W}.png')
            passed('every People heading control fits on the screen')
        else:
            await person(11,'ZZ Alex Owner')
            await expect(main_.get_by_role('heading',name='OS Access')).to_have_count(0)
            await expect(main_.get_by_label('Linked Login',exact=True)).to_have_count(0)
            await expect(main_.get_by_text(re.compile('Profile only|Invitation pending|Login active|Login suspended|Signs in as'))).to_have_count(0)
            await expect(invite).to_have_count(0)
            assert not w.membership_list_asked(), w.membership_list_asked()
            assert not w.fn and not w.sent and not w.calls,(w.fn,w.sent,w.calls)
            passed(f'{role}: no OS access section, no linked login, no Invite To OS, and logins are never requested')
        assert not page.errors,page.errors
        assert w.report()
    except Exception:
        print('FAILED at',page.url); print((await page.locator('body').aria_snapshot())[:4000]); raise
    finally: await ctx.close()
async def main():
    async with async_playwright() as p:
        browser=await p.chromium.launch(headless=True)
        for role in ['owner_admin','resource_manager','employee']: await check(browser,role)
        await browser.close()
    print(f'{ok} of {TOTAL} checks passed at {W}'); sys.exit(0 if ok==TOTAL else 1)
if __name__=='__main__': asyncio.run(main())
