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
def readiness(released=False,controls=False,published=False,accepted=False):
 return {'ok':True,'setup':{'missing':[],'redirectUri':'http://localhost:8080/xero/callback','redirectProblem':None},'released':released,'controlsInstalled':controls,
  'policy':{'version':'2026-12-27','status':'published' if published else 'draft','publishedInDatabase':published,'accepted':accepted}}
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
   await expect(box.get_by_text('Draft For Review',exact=True)).to_be_visible()
   await expect(box.get_by_text('Not Recorded',exact=True)).to_be_visible()
   connect=page.get_by_role('button',name='Connect To Xero',exact=True)
   await expect(connect).to_be_disabled()
   await expect(page.get_by_text('Connecting is switched off because the connection has not been released for use')).to_be_visible()
   passed('default: Not Released / Not Installed / Draft For Review shown and Connect To Xero is disabled')
   terms=page.get_by_role('region',name='Privacy notice and terms')
   await expect(terms.get_by_role('note')).to_contain_text('Draft For Review: Not In Force.')
   await expect(terms.get_by_role('checkbox')).to_have_count(0)
   await expect(page.get_by_role('button',name='Record My Acceptance')).to_have_count(0)
   await terms.get_by_text('Read The Draft (Version 2026-12-27)').click()
   await expect(terms.get_by_text('operated by EMERALD ROCK CONSULTANCY LIMITED',exact=False)).to_be_visible()
   await expect(terms.get_by_text('never given to River',exact=False)).to_be_visible()
   await expect(terms.get_by_text('[Lawful basis, controller/processor allocation',exact=False)).to_be_visible()
   passed('the draft wording is readable under a Not In Force banner, with no way to accept it')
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
   await expect(page.get_by_text('The Xero Connection Is For Owner/Admins')).to_be_visible()
   await expect(page.get_by_role('button',name='Connect To Xero')).to_have_count(0)
   assert not calls,calls
   passed('Resource Manager: refused on the page, no Xero server call made')
  except Exception:
   print(await page.locator('body').aria_snapshot());raise
  finally: await ctx.close()
  await browser.close()
 print(f'{OK} checks passed at {W}')
asyncio.run(main())
