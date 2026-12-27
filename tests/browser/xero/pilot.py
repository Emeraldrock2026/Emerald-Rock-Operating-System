"""The restricted Xero pilot panel in Settings > Xero, with a made-up sign-in and stand-ins for every server and database answer.
Nothing reaches the app server, the database or Xero: server calls are answered here by name and any request to another host is stopped.
Every name, number and amount is made up."""
import asyncio,json,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]));sys.path.insert(0,str(Path(__file__).resolve().parent))
from strict import Strict,T,isolated_context
from ids import server_ids
from playwright.async_api import async_playwright,expect
W=int(sys.argv[1]) if len(sys.argv)>1 else 1280
OUT=Path('/tmp/browser/xero-pilot');OUT.mkdir(parents=True,exist_ok=True)
IDS={**server_ids('src/lib/xero.functions.ts'),**server_ids('src/lib/xero-pilot.functions.ts')}
assert {'acceptXeroPilotPolicy','xeroSetupState','xeroPilotState','startXeroPilot','completeXeroPilot','readXeroPilot','disconnectXeroPilot','completeXero'}<=set(IDS.values()),IDS
CONTACT='Fictional Client ZZ Ltd';URL=f'http://localhost:8080/t/{T}/settings/xero'
OK=0
def passed(s):
 global OK
 OK+=1;print('PASS',s,flush=True)
SETUP={'ok':True,'setup':{'missing':[],'redirectUri':'http://localhost:8080/xero/callback','redirectProblem':None},'released':False,'controlsInstalled':True,'policy':{'version':'2026-12-27','status':'draft','publishedInDatabase':False,'accepted':False}}
SHA='5'*64
def notice(status='published',accepted_at=None,open_items=0):
 return {'version':'pilot-2027-01-10','status':status,'title':'Restricted Xero Pilot (Preview Only): Privacy Notice And Internal Terms','sha256':SHA,'openItems':open_items,'acceptedAt':accepted_at,
  'sections':[{'heading':'1. What This Covers','paragraphs':['Made-up pilot wording ZZ, first paragraph.']},{'heading':'2. What Is Stored','paragraphs':['Made-up pilot wording ZZ, second paragraph.']}]}
def pilot(policy='default',**over):
 r={'policyStore':True,'host':'trusted','switchOn':True,'ordinaryOff':True,'missingIds':[],'namedPerson':True,'namedBusiness':True,'appSettings':True,'safeguards':True,'storage':True,'ordinaryUnused':True,
  'policyPublished':True,'policyAccepted':True,'connected':False,'authorisedAt':None,'lastReadAt':None,'lastError':None}
 r.update(over)
 if policy=='default': policy=notice(accepted_at='2027-01-10T10:00:00.000Z' if r['policyAccepted'] else None,status='published' if r['policyPublished'] else 'draft',open_items=0 if r['policyPublished'] else 8)
 return {'ok':True,'readiness':r,'policy':policy}
# What the real preview answers today: the address is right and the Xero app settings are saved; nothing else is in place.
TODAY=pilot(policy=None,policyStore=False,switchOn=False,missingIds=['XERO_PILOT_USER_ID','XERO_PILOT_BUSINESS_ID','XERO_PILOT_ORGANISATION_ID'],namedPerson=False,namedBusiness=False,storage=False,policyPublished=False,policyAccepted=False)
VIEW={'ok':True,'readAt':'2026-12-27T20:00:00.000Z','requests':3,'skippedOtherCurrency':1,
 'invoices':[{'xero_invoice_id':'inv-1','invoice_number':'ZZ-001','contact_name':CONTACT,'status':'AUTHORISED','issue_date':'2026-12-01','due_date':'2026-12-31','total':1234.56,'amount_paid':0,'amount_credited':0,'amount_due':1234.56},
  {'xero_invoice_id':'inv-2','invoice_number':'ZZ-002','contact_name':CONTACT,'status':'PAID','issue_date':'2026-11-01','due_date':'2026-11-30','total':600,'amount_paid':600,'amount_credited':0,'amount_due':0}],
 'payments':[{'xero_payment_id':'pay-1','xero_invoice_id':'inv-2','payment_date':'2026-11-28','amount':600,'reference':'ZZ ref'}]}
async def page_for(browser,answers,role='owner_admin'):
 ctx=await isolated_context(browser,viewport={'width':W,'height':1800});page=await ctx.new_page()
 w=Strict(role=role);calls=[];outside=[]
 await page.route('**/*',w.handle)
 async def server(route):
  name=IDS.get(route.request.url.split('/_serverFn/')[1].split('?')[0],'unknown');calls.append(name)
  if name not in answers: return await route.abort()
  a=answers[name];a=a() if callable(a) else a
  await route.fulfill(status=200,content_type='application/json',body=json.dumps({'result':a,'error':None,'context':{}}))
 await page.route('**/_serverFn/**',server)
 page.on('request',lambda r:outside.append(r.url) if 'xero.com' in r.url else None)
 return ctx,page,calls,outside,w
async def no_overflow(page):
 assert await page.evaluate('document.documentElement.scrollWidth<=document.documentElement.clientWidth+1'),'page scrolls sideways'
async def scenario(browser,label,answers,body,role='owner_admin',url=URL):
 ctx,page,calls,outside,w=await page_for(browser,answers,role)
 try:
  await page.goto(url);await body(page,calls,outside,w)
  assert not outside,outside
 except Exception:
  print('IN',label);print(await page.locator('body').aria_snapshot());raise
 finally: await ctx.close()
async def main():
 async with async_playwright() as p:
  browser=await p.chromium.launch(headless=True)
  box=lambda page:page.get_by_role('region',name='Restricted pilot',exact=True)
  async def locked(page,calls,outside,w):
   b=box(page)
   await expect(b.get_by_text('Locked',exact=True)).to_be_visible()
   await expect(b.get_by_role('button',name='Connect Pilot To Xero',exact=True)).to_be_disabled()
   for code in ['XERO_PILOT_USER_ID','XERO_PILOT_BUSINESS_ID','XERO_PILOT_ORGANISATION_ID']: await expect(b.get_by_text(code,exact=True)).to_be_visible()
   await expect(b.get_by_text('The pilot is switched off. Hosting answers, the pilot\'s final notice and terms, and a separate decision to switch it on are still required')).to_be_visible()
   needed=await b.get_by_role('list',name='Pilot requirements').get_by_text('Needed',exact=True).count()
   assert needed==8,needed
   await expect(b.get_by_role('button',name='Read Invoices And Payments Now')).to_have_count(0)
   await expect(b.get_by_role('button',name='Disconnect Pilot')).to_have_count(0)
   await no_overflow(page)
   assert calls==['xeroSetupState','xeroPilotState'],calls
   await page.screenshot(path=str(OUT/f'locked-{W}.png'))
   passed("today's state: Locked, eight requirements still needed, the three setting names listed, Connect off, nothing sent anywhere")
  await scenario(browser,'locked',{'xeroSetupState':SETUP,'xeroPilotState':TODAY},locked)

  async def published(page,calls,outside,w):
   await expect(page.get_by_role('region',name='Release and safeguards')).to_be_visible()
   await expect(page.get_by_role('button',name='Connect To Xero',exact=True)).to_be_disabled()
   assert 'xeroPilotState' in calls,calls
   await expect(box(page)).to_have_count(0)
   assert 'pilot' not in (await page.locator('main').inner_text()).lower()
   passed('away from the preview (server answers "preview only"): the pilot is not mentioned at all; the ordinary page is unchanged')
  await scenario(browser,'published',{'xeroSetupState':SETUP,'xeroPilotState':{'ok':False,'code':'XERO_PILOT_PREVIEW_ONLY'}},published)

  async def other_owner(page,calls,outside,w):
   b=box(page)
   await expect(b.get_by_text('Locked',exact=True)).to_be_visible()
   await expect(b.get_by_role('button',name='Connect Pilot To Xero',exact=True)).to_be_disabled()
   row=b.get_by_role('listitem').filter(has_text='You are the named person')
   await expect(row.get_by_text('Needed',exact=True)).to_be_visible()
   passed('another Owner/Admin, everything else in place: Locked, Connect off, told only that they are not the named person')
  await scenario(browser,'other owner',{'xeroSetupState':SETUP,'xeroPilotState':pilot(namedPerson=False)},other_owner)

  async def manager(page,calls,outside,w):
   await expect(page.get_by_text('The Xero Connection Is For Owner/Admins')).to_be_visible()
   await expect(box(page)).to_have_count(0)
   assert not calls,calls
   passed('Resource Manager: no pilot panel and no server call')
  await scenario(browser,'manager',{'xeroSetupState':SETUP,'xeroPilotState':pilot()},manager,role='resource_manager')

  async def refused_connect(page,calls,outside,w):
   b=box(page)
   await expect(b.get_by_text('Ready To Connect',exact=True)).to_be_visible()
   await b.get_by_role('button',name='Connect Pilot To Xero',exact=True).click()
   await expect(page.get_by_text('has not been released for use yet, so nothing was sent to Xero')).to_be_visible()
   assert page.url==URL and calls.count('startXeroPilot')==1,(page.url,calls)
   passed('screen says ready but the server refuses: the refusal is shown and the browser never leaves for Xero')
  await scenario(browser,'refused connect',{'xeroSetupState':SETUP,'xeroPilotState':pilot(),'startXeroPilot':{'ok':False,'code':'XERO_NOT_RELEASED'}},refused_connect)

  CONNECTED=pilot(connected=True,authorisedAt='2026-12-27T19:00:00.000Z')
  async def read(page,calls,outside,w):
   b=box(page)
   await expect(b.get_by_text('Signed In, Read-Only',exact=True)).to_be_visible()
   await expect(b.get_by_role('button',name='Connect Pilot To Xero')).to_have_count(0)
   await b.get_by_role('button',name='Read Invoices And Payments Now',exact=True).click()
   result=b.get_by_role('status')
   await expect(result).to_contain_text('using 3 requests to Xero: 2 sales invoices, 1 payment; £1,234.56 outstanding on 1. 1 not in GBP left out. Shown on this screen only and not saved')
   await expect(b.get_by_role('cell',name='ZZ-001',exact=True)).to_be_visible()
   await expect(b.get_by_role('cell',name=CONTACT,exact=True).first).to_be_visible()
   await expect(b.get_by_role('cell',name='31/12/2026',exact=True)).to_be_visible()
   await expect(b.get_by_role('cell',name='ZZ ref',exact=True)).to_be_visible()
   await no_overflow(page)
   kept=await page.evaluate("JSON.stringify([Object.entries(localStorage),Object.entries(sessionStorage),document.cookie])")
   assert CONTACT not in kept and 'ZZ-001' not in kept and '1234.56' not in kept,kept
   assert calls.count('readXeroPilot')==1,calls
   # Nothing read from the pilot may be asked of, or sent to, the database from the browser.
   assert not [u for u in w.urls if 'xero_pilot' in u],w.urls
   await page.screenshot(path=str(OUT/f'read-{W}.png'))
   passed('manual read: figures shown in a table with UK dates and GBP, nothing kept in browser storage or cookies, one server call, no sideways scroll')
   await page.reload()
   await expect(box(page).get_by_text('Signed In, Read-Only',exact=True)).to_be_visible()
   await expect(page.get_by_text(CONTACT)).to_have_count(0)
   assert calls.count('readXeroPilot')==1,calls
   passed('after a reload the figures are gone and nothing is read again on its own')
   await box(page).get_by_role('button',name='Read Invoices And Payments Now',exact=True).click()
   await expect(box(page).get_by_role('cell',name='ZZ-001',exact=True)).to_be_visible()
   await box(page).get_by_role('button',name='Clear From Screen',exact=True).click()
   await expect(page.get_by_text(CONTACT)).to_have_count(0)
   passed('Clear From Screen removes the figures')
  await scenario(browser,'read',{'xeroSetupState':SETUP,'xeroPilotState':CONNECTED,'readXeroPilot':VIEW},read)

  async def read_refused(page,calls,outside,w):
   await box(page).get_by_role('button',name='Read Invoices And Payments Now',exact=True).click()
   await expect(page.get_by_text('It is too soon to ask Xero again')).to_be_visible()
   await expect(box(page).get_by_role('table')).to_have_count(0)
   passed('a refused read shows the reason and no figures')
  await scenario(browser,'read refused',{'xeroSetupState':SETUP,'xeroPilotState':CONNECTED,'readXeroPilot':{'ok':False,'code':'XERO_COOLDOWN'}},read_refused)

  grp=lambda page:box(page).get_by_role('group',name='Pilot notice and terms',exact=True)
  ORDINARY=lambda page:page.get_by_role('region',name='Privacy notice and terms',exact=True)
  async def draft_notice(page,calls,outside,w):
   g=grp(page)
   await expect(g.get_by_text('Draft For Review',exact=True)).to_be_visible()
   await expect(g.get_by_role('note')).to_contain_text('Draft For Review: Not In Force.')
   await expect(g.get_by_role('note')).to_contain_text('8 items in square brackets are still to be settled. Its acceptance storage has not been added to the database.')
   await expect(g.get_by_text('accepting one never counts for the other')).to_be_visible()
   await g.get_by_text('Read The Draft (Version pilot-2027-01-10)',exact=True).click()
   await expect(g.get_by_text('Made-up pilot wording ZZ, second paragraph.',exact=True)).to_be_visible()
   await expect(g.get_by_text(SHA,exact=True)).to_be_visible()
   await expect(g.get_by_role('checkbox')).to_have_count(0)
   await expect(g.get_by_role('button')).to_have_count(0)
   await expect(box(page).get_by_role('button',name='Connect Pilot To Xero',exact=True)).to_be_disabled()
   # The ordinary connection's own draft is still on the page, separately, and is not the pilot's wording.
   await expect(ORDINARY(page)).to_be_visible()
   await expect(ORDINARY(page).get_by_text('Made-up pilot wording ZZ')).to_have_count(0)
   await no_overflow(page)
   assert 'acceptXeroPilotPolicy' not in calls and 'acceptXeroPolicy' not in calls,calls
   await page.screenshot(path=str(OUT/f'notice-draft-{W}.png'))
   passed('draft pilot notice: readable with its version and fingerprint, marked not in force, no tick box or accept button, pilot stays locked, ordinary draft shown separately')
  await scenario(browser,'draft notice',{'xeroSetupState':SETUP,'xeroPilotState':pilot(switchOn=False,policyStore=False,policyPublished=False,policyAccepted=False)},draft_notice)

  seen={'accepted':False,'bodies':[]}
  async def accept(page,calls,outside,w):
   page.on('request',lambda r:seen['bodies'].append(r.post_data or '') if '/_serverFn/' in r.url and r.method=='POST' else None)
   g=grp(page)
   await expect(g.get_by_text('Awaiting Your Acceptance',exact=True)).to_be_visible()
   await expect(box(page).get_by_role('button',name='Connect Pilot To Xero',exact=True)).to_be_disabled()
   tick=g.get_by_role('checkbox');send=g.get_by_role('button',name='Record My Acceptance Of The Pilot Terms',exact=True)
   await expect(tick).not_to_be_checked();await expect(tick).to_be_disabled();await expect(send).to_be_disabled()
   await expect(g.get_by_text('Open and read the notice and terms above before accepting.',exact=True)).to_be_visible()
   await g.get_by_text('Read The Pilot Notice And Terms (Version pilot-2027-01-10)',exact=True).click()
   await expect(tick).to_be_enabled();await expect(tick).not_to_be_checked();await expect(send).to_be_disabled()
   assert 'acceptXeroPilotPolicy' not in calls,calls
   await tick.check();seen['accepted']=True
   await send.click()
   await expect(page.get_by_text('Your acceptance of the pilot notice and terms was recorded.')).to_be_visible()
   await expect(g.get_by_text('Accepted By You',exact=True)).to_be_visible()
   await expect(g.get_by_text('You accepted version pilot-2027-01-10 for this business on 10/01/2027')).to_be_visible()
   await expect(g.get_by_role('checkbox')).to_have_count(0)
   await expect(box(page).get_by_text('Ready To Connect',exact=True)).to_be_visible()
   assert calls.count('acceptXeroPilotPolicy')==1 and 'acceptXeroPolicy' not in calls,calls
   sent=[b for b in seen['bodies'] if SHA in b]
   assert len(sent)==1 and 'pilot-2027-01-10' in sent[0] and 'confirm' in sent[0],sent
   await no_overflow(page)
   await page.screenshot(path=str(OUT/f'notice-accepted-{W}.png'))
   passed('published pilot notice: tick box locked until the text is opened, never pre-ticked, one acceptance sent with the version and fingerprint shown, never the ordinary acceptance')
  await scenario(browser,'accept',{'xeroSetupState':SETUP,'xeroPilotState':lambda:pilot(policyAccepted=seen['accepted']),'acceptXeroPilotPolicy':{'ok':True,'acceptedAt':'2027-01-10T10:00:00.000Z'}},accept)

  async def accept_refused(page,calls,outside,w):
   g=grp(page)
   await g.get_by_text('Read The Pilot Notice And Terms (Version pilot-2027-01-10)',exact=True).click()
   await g.get_by_role('checkbox').check()
   await g.get_by_role('button',name='Record My Acceptance Of The Pilot Terms',exact=True).click()
   await expect(page.get_by_text("The pilot's notice and terms changed after this page was opened.")).to_be_visible()
   await expect(g.get_by_text('Awaiting Your Acceptance',exact=True)).to_be_visible()
   await expect(g.get_by_role('checkbox')).not_to_be_checked()
   passed('a refused acceptance shows the reason, records nothing as accepted and clears the tick')
  await scenario(browser,'accept refused',{'xeroSetupState':SETUP,'xeroPilotState':pilot(policyAccepted=False),'acceptXeroPilotPolicy':{'ok':False,'code':'XERO_PILOT_POLICY_CHANGED'}},accept_refused)

  async def not_named(page,calls,outside,w):
   g=grp(page)
   await expect(g.get_by_text('Only the named person can accept, at the preview address registered with Xero.',exact=True)).to_be_visible()
   await expect(g.get_by_role('checkbox')).to_have_count(0)
   passed('another Owner/Admin of the named business can read the published pilot notice but is offered no way to accept it')
  await scenario(browser,'not named',{'xeroSetupState':SETUP,'xeroPilotState':pilot(namedPerson=False,policyAccepted=False)},not_named)
  async def other_business(page,calls,outside,w):
   await expect(box(page).get_by_text('Locked',exact=True)).to_be_visible()
   await expect(grp(page)).to_have_count(0)
   assert 'pilot wording' not in (await page.locator('main').inner_text()).lower()
   passed('a business that is not the named one is sent no pilot wording and shown no notice section')
  await scenario(browser,'other business',{'xeroSetupState':SETUP,'xeroPilotState':pilot(policy=None,namedBusiness=False,namedPerson=False,policyPublished=False,policyAccepted=False)},other_business)

  state={'connected':True}
  async def closed(page,calls,outside,w):
   b=box(page)
   await expect(b.get_by_role('button',name='Read Invoices And Payments Now',exact=True)).to_be_disabled()
   await expect(b.get_by_text('Reading is switched off because something above is still needed; disconnecting still works.')).to_be_visible()
   await b.get_by_role('button',name='Disconnect Pilot',exact=True).click()
   dialog=page.get_by_role('alertdialog')
   await expect(dialog).to_contain_text('No invoices or payments were saved')
   state['connected']=False
   await dialog.get_by_role('button',name='Disconnect Pilot',exact=True).click()
   await expect(page.get_by_text('Pilot disconnected. Xero confirmed and the stored sign-in was removed.')).to_be_visible()
   await expect(b.get_by_role('button',name='Disconnect Pilot')).to_have_count(0)
   await expect(b.get_by_text('Locked',exact=True)).to_be_visible()
   assert calls.count('disconnectXeroPilot')==1,calls
   passed('pilot switched off with a sign-in still held: reading is off, Disconnect works after confirmation and is sent once')
  await scenario(browser,'closed',{'xeroSetupState':SETUP,'xeroPilotState':lambda:pilot(switchOn=False,connected=state['connected'],authorisedAt='2026-12-27T19:00:00.000Z' if state['connected'] else None),'disconnectXeroPilot':{'ok':True,'confirmedByXero':True}},closed)

  async def callback(page,calls,outside,w):
   await expect(page.get_by_role('alert')).to_contain_text('limited to one named person in one named business')
   assert calls==['completeXeroPilot'],calls
   assert await page.evaluate('location.search')==''
   passed('a pilot-marked sign-in returning from Xero goes only to the pilot, once, and the code leaves the address')
  await scenario(browser,'callback',{'completeXeroPilot':{'ok':False,'code':'XERO_PILOT_NOT_ALLOWED'},'completeXero':{'ok':False,'code':'XERO_NOT_RELEASED'}},callback,url='http://localhost:8080/xero/callback?code=one-time-code-ZZ&state=p.'+'s'*43)
  async def ordinary_callback(page,calls,outside,w):
   await expect(page.get_by_role('alert')).to_contain_text('has not been released for use yet')
   assert calls==['completeXero'],calls
   passed('an ordinary sign-in returning from Xero never reaches the pilot')
  await scenario(browser,'ordinary callback',{'completeXeroPilot':{'ok':False,'code':'XERO_PILOT_NOT_ALLOWED'},'completeXero':{'ok':False,'code':'XERO_NOT_RELEASED'}},ordinary_callback,url='http://localhost:8080/xero/callback?code=one-time-code-ZZ&state='+'s'*43)
  await browser.close()
 print(f'{OK} checks passed at {W}')
asyncio.run(main())
