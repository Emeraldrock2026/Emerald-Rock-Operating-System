"""Xero settings and callback pages with a made-up sign-in and stand-ins for every server and database answer.
Nothing reaches the app server, the database or Xero: server calls are answered here and any request to another host is stopped."""
import asyncio,base64,json,re,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]));sys.path.insert(0,str(Path(__file__).resolve().parent))
from strict import Strict,T,isolated_context
from ids import server_ids
from playwright.async_api import async_playwright,expect
W=int(sys.argv[1]) if len(sys.argv)>1 else 1280
OUT=Path('/tmp/browser/xero');OUT.mkdir(parents=True,exist_ok=True)
CODE='one-time-code-ZZ-93f1';STATE='s'*43
OK=0
def passed(s):
 global OK
 OK+=1;print('PASS',s,flush=True)
DEDICATED='https://id-preview--33227cd4-f4b1-569a-b159-ba78dade449c.lovable.app'
def readiness(released=False,controls=False,published=False,accepted=False,identity=(True,True,True),owner=True,release=None,callback='http://localhost:8080/xero/callback'):
 return {'ok':True,'owner':owner,'setup':{'missing':[],'redirectUri':callback,'redirectProblem':None},'release':release or ('open' if released else 'off'),'released':released,'controlsInstalled':controls,'identity':{'saved':identity[0],'namedPerson':identity[1],'namedBusiness':identity[2]},
  'policy':{'version':'2026-12-27-3','status':'published' if published else 'awaiting-approval','publishedInDatabase':published,'accepted':accepted}}
# Server actions are addressed by an opaque id. The page's first call is always the readiness question; the callback's call
# carries a code; any other id is the one action the scenario performs (named by the scenario).
# The restricted pilot's own actions are recognised by address; here they are never answered, so its panel stays hidden.
PILOT=server_ids('src/lib/xero-pilot.functions.ts')
def fn_name(url,body,first,action):
 ident=url.split('/_serverFn/')[1].split('?')[0]
 if ident in PILOT: return PILOT[ident]
 if '"code"' in body: return 'completeXero'
 if first.setdefault('id',ident)==ident: return 'xeroSetupState'
 return action or 'other'
async def page_for(browser,answers,role='owner_admin',action=None):
 ctx=await isolated_context(browser,viewport={'width':W,'height':1800});page=await ctx.new_page()
 w=Strict(role=role);calls=[];outside=[];first={}
 await page.route('**/*',w.handle)
 async def server(route):
  body=route.request.post_data or '';name=fn_name(route.request.url,body,first,action);calls.append((name,body))
  if name not in answers: return await route.abort()
  await route.fulfill(status=200,content_type='application/json',body=json.dumps({'result':answers[name],'error':None,'context':{}}))
 await page.route('**/_serverFn/**',server)
 page.on('request',lambda r:outside.append(r.url) if 'xero.com' in r.url else None)
 return ctx,page,calls,outside
async def no_overflow(page):
 assert await page.evaluate('document.documentElement.scrollWidth<=document.documentElement.clientWidth+1'),'page scrolls sideways'
async def main():
 async with async_playwright() as p:
  browser=await p.chromium.launch(headless=True)
  URL=f'http://localhost:8080/t/{T}/settings/xero'
  # 1. Default state: nothing released, safeguards absent, wording still a draft.
  ctx,page,calls,outside=await page_for(browser,{'xeroSetupState':readiness()})
  try:
   await page.goto(URL)
   box=page.get_by_role('region',name='Release and safeguards')
   await expect(box.get_by_text('Not Released',exact=True)).to_be_visible()
   await expect(box.get_by_text('Not Installed',exact=True)).to_be_visible()
   await expect(box.get_by_text('Awaiting Approval',exact=True)).to_be_visible()
   await expect(box.get_by_text('Matched',exact=True)).to_be_visible()
   await expect(box.get_by_text('Not Recorded',exact=True)).to_be_visible()
   connect=page.get_by_role('button',name='Connect To Xero',exact=True)
   await expect(connect).to_be_disabled()
   await expect(page.get_by_text('Connecting is switched off because the connection has not been released for use')).to_be_visible()
   passed('default: Not Released / Not Installed / Awaiting Approval shown and Connect To Xero is disabled')
   steps=page.get_by_role('region',name='Setup steps')
   await expect(steps.get_by_role('listitem')).to_have_count(8)
   await expect(steps).to_contain_text('2 of 8 done.')
   await expect(steps.get_by_role('listitem').filter(has_text='3. Safeguards In The Database')).to_contain_text('Next')
   await expect(steps.get_by_role('listitem').filter(has_text='5. Your Own Acceptance Recorded')).to_contain_text('never recorded for you')
   passed('setup steps: eight separate steps in order, the first unfinished one marked Next, acceptance shown as its own personal step')
   terms=page.get_by_role('region',name='Privacy notice and terms')
   await expect(terms.get_by_role('note')).to_contain_text('Awaiting Approval: Not In Force.')
   await expect(terms.get_by_role('note')).to_contain_text("Accepting any other Xero notice in this app does not count as accepting this one.")
   await expect(terms.get_by_role('checkbox')).to_have_count(0)
   await expect(page.get_by_role('button',name='Record My Acceptance')).to_have_count(0)
   await terms.get_by_text('Read The Proposed Wording (Version 2026-12-27-3)').click()
   await expect(terms.get_by_text('operated by EMERALD ROCK CONSULTANCY LIMITED',exact=False)).to_be_visible()
   await expect(terms.get_by_text('does not give data read from Xero',exact=False)).to_be_visible()
   await expect(terms.get_by_text('assessed and documented legitimate interests',exact=False)).to_be_visible()
   await expect(terms.get_by_text('Information Commissioner',exact=False)).to_be_visible()
   await expect(terms.get_by_text('[',exact=False)).to_have_count(0)
   passed('the proposed wording is readable under a Not In Force banner, has no placeholder, and cannot be accepted')
   await no_overflow(page)
   assert [c[0] for c in calls]==['xeroSetupState','xeroPilotState'] and not outside,(calls,outside)
   passed('only the two readiness questions were asked of the server; nothing went to Xero; no sideways scroll')
   await page.screenshot(path=str(OUT/f'default-{W}.png'))
  except Exception:
   print(await page.locator('body').aria_snapshot());raise
  finally: await ctx.close()
  # 2. Everything shown as ready, but the server still refuses: the page must not go to Xero.
  ctx,page,calls,outside=await page_for(browser,{'xeroSetupState':readiness(True,True,True,True),'startXero':{'ok':False,'code':'XERO_NOT_RELEASED'}},action='startXero')
  try:
   await page.goto(URL)
   connect=page.get_by_role('button',name='Connect To Xero',exact=True)
   await expect(connect).to_be_enabled()
   await connect.click()
   await expect(page.get_by_text('has not been released for use yet, so nothing was sent to Xero')).to_be_visible()
   assert page.url==URL and not outside,(page.url,outside)
   passed('a server refusal is shown in plain words and the browser never leaves for Xero')
  except Exception:
   print(await page.locator('body').aria_snapshot());raise
  finally: await ctx.close()
  # 3. Published wording, not yet accepted: acceptance needs the tick, then one server call.
  state={'accepted':False}
  ctx,page,calls,outside=await page_for(browser,{'xeroSetupState':readiness(True,True,True,False),'acceptXeroPolicy':{'ok':True}},action='acceptXeroPolicy')
  try:
   await page.goto(URL)
   terms=page.get_by_role('region',name='Privacy notice and terms')
   await expect(terms.get_by_role('note')).to_have_count(0)
   record=page.get_by_role('button',name='Record My Acceptance',exact=True)
   await expect(record).to_be_disabled()
   await expect(page.get_by_role('button',name='Connect To Xero',exact=True)).to_be_disabled()
   await terms.get_by_role('checkbox').check()
   await record.click()
   await expect(page.get_by_text('Your acceptance was recorded.')).to_be_visible()
   assert [c[0] for c in calls].count('acceptXeroPolicy')==1
   passed('published wording: Connect stays off until acceptance; acceptance needs the tick and is sent once')
  except Exception:
   print(await page.locator('body').aria_snapshot());raise
  finally: await ctx.close()
  # 3-now. Today's state (28/12/2026): published and registered, release off, not accepted. The owner can read and accept; Connect stays off.
  ctx,page,calls,outside=await page_for(browser,{'xeroSetupState':readiness(False,True,True,False),'acceptXeroPolicy':{'ok':True}},action='acceptXeroPolicy')
  try:
   await page.goto(URL)
   box=page.get_by_role('region',name='Release and safeguards')
   for badge in ['Not Released','Installed','Matched','Published','Not Recorded']:
    await expect(box.get_by_text(badge,exact=True)).to_be_visible()
   terms=page.get_by_role('region',name='Privacy notice and terms')
   await expect(terms.get_by_role('note')).to_have_count(0)
   await expect(terms.get_by_text('Awaiting Approval',exact=False)).to_have_count(0)
   await terms.get_by_text('Read (Version 2026-12-27-3)',exact=True).click()
   await expect(terms.get_by_text('operated by EMERALD ROCK CONSULTANCY LIMITED',exact=False)).to_be_visible()
   await expect(terms.get_by_role('checkbox')).not_to_be_checked()
   record=page.get_by_role('button',name='Record My Acceptance',exact=True)
   await expect(record).to_be_disabled()
   assert 'acceptXeroPolicy' not in [c[0] for c in calls],calls
   await terms.get_by_role('checkbox').check()
   await expect(record).to_be_enabled()
   await record.click()
   await expect(page.get_by_text('Your acceptance was recorded.')).to_be_visible()
   assert [c[0] for c in calls].count('acceptXeroPolicy')==1 and not outside,(calls,outside)
   await expect(page.get_by_role('button',name='Connect To Xero',exact=True)).to_be_disabled()
   await expect(page.get_by_text('Connecting is switched off because the connection has not been released for use')).to_be_visible()
   await no_overflow(page)
   passed('published with release off: Published / Not Released shown, wording readable, never pre-ticked, acceptance only after the tick and sent once, Connect To Xero stays off')
  except Exception:
   print(await page.locator('body').aria_snapshot());raise
  finally: await ctx.close()
  # 3-address. Released for the dedicated preview only, and this page is open somewhere else: a different reason, a link to the exact page, and a recheck.
  answers={'xeroSetupState':readiness(False,True,True,True,release='address',callback=DEDICATED+'/xero/callback')}
  ctx,page,calls,outside=await page_for(browser,answers)
  try:
   await page.goto(URL)
   box=page.get_by_role('region',name='Release and safeguards')
   await expect(box.get_by_text('Released For Another Address',exact=True)).to_be_visible()
   await expect(box.get_by_text('Not Released',exact=True)).to_have_count(0)
   connect=page.get_by_role('button',name='Connect To Xero',exact=True)
   await expect(connect).to_be_disabled()
   await expect(page.get_by_text('Connecting is switched off because it is released for the dedicated Xero preview address only, and this page was not opened there.')).to_be_visible()
   await expect(page.get_by_text('the connection has not been released for use')).to_have_count(0)
   await expect(page.get_by_role('region',name='Setup steps').get_by_role('listitem').filter(has_text='6. Connection Released For Use')).to_contain_text('only for the dedicated Xero preview address')
   link=page.get_by_role('note',name='Dedicated Xero preview').get_by_role('link',name='Open Dedicated Xero Preview',exact=True)
   assert await link.get_attribute('href')==f'{DEDICATED}/t/{T}/settings/xero',await link.get_attribute('href')
   assert await link.get_attribute('target')=='_blank' and 'noopener' in (await link.get_attribute('rel') or '')
   passed('released for another address: its own reason and badge, Connect off, and a new-tab link to exactly this Settings page at the saved callback address')
   # Coming back to the tab asks again without a reload; so does Check Again. The newest answer wins.
   before=len([c for c in calls if c[0]=='xeroSetupState'])
   await page.evaluate("window.dispatchEvent(new Event('visibilitychange'))")
   for _ in range(50):
    if len([c for c in calls if c[0]=='xeroSetupState'])>before: break
    await page.evaluate('new Promise(r=>requestAnimationFrame(()=>r(1)))')
   assert len([c for c in calls if c[0]=='xeroSetupState'])>before,calls
   answers['xeroSetupState']=readiness(True,True,True,True,callback=DEDICATED+'/xero/callback')
   await page.get_by_role('button',name='Check Again',exact=True).click()
   await expect(box.get_by_text('Released',exact=True)).to_be_visible()
   await expect(connect).to_be_enabled()
   await expect(page.get_by_role('button',name='Check Again')).to_have_count(0)
   assert len([c for c in calls if c[0]=='xeroSetupState'])>=3 and not outside,(calls,outside)
   passed('returning to the tab and Check Again each ask the server again; a newer answer replaces the old one without a reload; nothing went to Xero')
   await no_overflow(page)
   await page.screenshot(path=str(OUT/f'address-{W}.png'))
  except Exception:
   print(await page.locator('body').aria_snapshot());raise
  finally: await ctx.close()
  # 3-other. Switch off but a dedicated address saved: no link is offered, because opening it would not help.
  ctx,page,calls,outside=await page_for(browser,{'xeroSetupState':readiness(False,True,True,True,callback=DEDICATED+'/xero/callback')})
  try:
   await page.goto(URL)
   await expect(page.get_by_text('Connecting is switched off because the connection has not been released for use.')).to_be_visible()
   await expect(page.get_by_role('link',name='Open Dedicated Xero Preview')).to_have_count(0)
   await expect(page.get_by_role('button',name='Check Again',exact=True)).to_be_visible()
   passed('switch off: the plain not-released reason, no dedicated-address link, Check Again offered')
  except Exception:
   print(await page.locator('body').aria_snapshot());raise
  finally: await ctx.close()
  # 3a. A second Owner/Admin with Commercial on (not the verified owner), or an answer that does not say: nothing to manage, nothing read.
  for label,answer in [('a second Owner/Admin',readiness(True,True,True,True,owner=False)),('an answer that does not say who the owner is',{k:v for k,v in readiness(True,True,True,True).items() if k!='owner'})]:
   ctx,page,calls,outside=await page_for(browser,{'xeroSetupState':answer,'disconnectXero':{'ok':True,'confirmedByXero':True}})
   try:
    await page.goto(URL)
    note=page.get_by_role('note',name='Owner only')
    await expect(note.get_by_role('heading',name='Managed By The Verified Owner Only')).to_be_visible()
    for name in ['Connect To Xero','Disconnect','Record My Acceptance','Use This Organisation','Cancel And Disconnect']:
     await expect(page.get_by_role('button',name=name)).to_have_count(0)
    for region in ['Connection','Setup steps','Release and safeguards','Privacy notice and terms','Setup']:
     await expect(page.get_by_role('region',name=region,exact=True)).to_have_count(0)
    await expect(page.get_by_text('Restricted Pilot')).to_have_count(0)
    assert [c[0] for c in calls]==['xeroSetupState'],calls
    assert not outside,outside
    await no_overflow(page)
    passed(f'{label}: only an owner-only note is shown; no control, notice, setup or pilot panel; one readiness question and no other server call')
   except Exception:
    print(await page.locator('body').aria_snapshot());raise
   finally: await ctx.close()
  # 3b. Verified identity: everything else ready, but the settings are missing, or name someone else: Connect stays off.
  for label,ident,badge,reason in [('not saved',(False,False,False),'Not Saved','the verified business and Xero organisation are not saved on the server'),('another person',(True,False,True),'Not You Or Not This Business','the connection is limited to one named owner in one verified business')]:
   ctx,page,calls,outside=await page_for(browser,{'xeroSetupState':readiness(True,True,True,True,ident)})
   try:
    await page.goto(URL)
    await expect(page.get_by_role('region',name='Release and safeguards').get_by_text(badge,exact=True)).to_be_visible()
    await expect(page.get_by_role('button',name='Connect To Xero',exact=True)).to_be_disabled()
    await expect(page.get_by_text('Connecting is switched off because '+reason)).to_be_visible()
    body=await page.locator('body').inner_text()
    assert not re.search(r'[0-9a-f]{8}-[0-9a-f]{4}-',body),'an identifier is on the page'
    passed(f'verified identity {label}: shown as "{badge}", Connect To Xero stays off, and no identifier is on the page')
   except Exception:
    print(await page.locator('body').aria_snapshot());raise
   finally: await ctx.close()
  # 4. Failed callback: the one-time code and state leave the address before the failure is shown.
  ctx,page,calls,outside=await page_for(browser,{'completeXero':{'ok':False,'code':'XERO_NOT_RELEASED'}})
  try:
   await page.goto(f'http://localhost:8080/xero/callback?code={CODE}&state={STATE}')
   await expect(page.get_by_role('alert')).to_contain_text('has not been released for use yet')
   assert page.url=='http://localhost:8080/xero/callback',page.url
   assert await page.evaluate('location.search')==''
   body=await page.locator('body').inner_text()
   assert CODE not in body and STATE not in body
   done=[c for c in calls if c[0]=='completeXero']
   assert len(done)==1 and CODE in done[0][1],calls
   await page.reload()
   await expect(page.get_by_role('alert')).to_contain_text("Xero didn't send back what was needed")
   assert len([c for c in calls if c[0]=='completeXero'])==1
   passed('failed callback: code and state are gone from the address, are not on the page, were handed to the server once, and a reload cannot replay them')
   await page.goto('http://localhost:8080/xero/callback?error=access_denied&state='+STATE)
   await expect(page.get_by_role('alert')).to_contain_text('You cancelled the Xero sign-in')
   assert await page.evaluate('location.search')=='' and len([c for c in calls if c[0]=='completeXero'])==1
   passed('cancelled sign-in: nothing sent to the server and the address is cleaned')
   await page.screenshot(path=str(OUT/f'callback-{W}.png'))
  except Exception:
   print(await page.locator('body').aria_snapshot());raise
  finally: await ctx.close()
  # 5. A Resource Manager, even with commercial access, gets no Xero page and asks the server nothing.
  ctx,page,calls,outside=await page_for(browser,{'xeroSetupState':readiness(True,True,True,True)},role='resource_manager')
  try:
   await page.goto(URL)
   await expect(page.get_by_text('The Xero Connection Is For The Verified Owner')).to_be_visible()
   await expect(page.get_by_role('button',name='Connect To Xero')).to_have_count(0)
   assert not calls,calls
   passed('Resource Manager: refused on the page, no Xero server call made')
  except Exception:
   print(await page.locator('body').aria_snapshot());raise
  finally: await ctx.close()
  await browser.close()
 print(f'{OK} checks passed at {W}')
asyncio.run(main())
