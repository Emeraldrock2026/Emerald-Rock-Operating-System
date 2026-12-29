"""Finance > Profit & Loss (Xero) with a made-up sign-in and a made-up report. Nothing reaches the app server, the
database or Xero: the server's answers are supplied here, and any request to xero.com fails the check."""
import asyncio,json,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from strict import Strict,T,isolated_context
from playwright.async_api import async_playwright,expect
W=int(sys.argv[1]) if len(sys.argv)>1 else 1280
OUT=Path('/tmp/browser/xero-pnl');OUT.mkdir(parents=True,exist_ok=True)
OK=0
def passed(s):
 global OK
 OK+=1;print('PASS',s,flush=True)
def state(owner=True,ready=True):
 return {'ok':True,'owner':owner,'ordinaryReleased':owner,'released':owner and ready,'ordinaryNoticeAccepted':owner,'connected':owner,'permissionGranted':owner and ready,
  'notice':{'version':'pnl-2026-12-29','status':'published' if ready else 'awaiting-approval','publishedInDatabase':owner and ready,'accepted':owner and ready,'controlsInstalled':owner}}
def line(kind,name,pence): return {'key':f'{kind}:name:{name.lower()}','name':name,'pence':pence}
def report(sales,rent,net,extra=()):
 return {'from':'2026-11-01','to':'2026-11-30','flags':[],'markers':[{'label':'Net Profit','pence':net}],'sections':[
  {'title':'Income','kind':'income','totalLabel':'Total Income','reportedTotal':sales,'lines':[line('income','ZZ Consultancy Fees',sales)]},
  {'title':'Less Operating Expenses','kind':'expenses','totalLabel':'Total Operating Expenses','reportedTotal':rent+sum(p for _,p in extra),'lines':[line('expenses','ZZ Rent',rent)]+[line('expenses',n,p) for n,p in extra]}]}
PERIOD={'from':'2026-11-01','to':'2026-11-30','label':'Month: 01/11/2026 to 30/11/2026','partial':None,'prior':{'from':'2026-10-01','to':'2026-10-31','label':'Previous month: 01/10/2026 to 31/10/2026'}}
READ={'ok':True,'asOf':'2026-12-29T10:00:00.000Z','current':report(1000000,250000,650000,[('ZZ Recruitment',100000)]),'prior':report(900000,200000,700000),'priorProblem':None,'period':PERIOD}
def world(st,read=READ):
 w=Strict(role='owner_admin')
 w.serverfn=lambda raw:read if '"choice"' in raw else st
 return w
async def scenario(browser,name,w,run):
 ctx=await isolated_context(browser,viewport={'width':W,'height':1800});page=await ctx.new_page();outside=[]
 await page.route('**/*',w.handle)
 page.on('request',lambda r:outside.append(r.url) if 'xero.com' in r.url else None)
 await page.goto(f'http://localhost:8080/t/{T}/finance?view=pnl')
 try:
  await run(page,w)
  assert await page.evaluate('document.documentElement.scrollWidth<=document.documentElement.clientWidth+1'),'page scrolls sideways'
  assert not outside,outside
  assert not w.forwarded,w.forwarded
  await page.screenshot(path=str(OUT/f'{name}-{W}.png'))
 except Exception:
  print(await page.locator('body').aria_snapshot());await page.screenshot(path=str(OUT/f'failure-{name}-{W}.png'));raise
 finally: await ctx.close()

async def not_owner(page,w):
 await expect(page.get_by_text('Profit & Loss Is For The Verified Owner Only',exact=True)).to_be_visible()
 await expect(page.get_by_role('button',name='Refresh From Xero')).to_have_count(0)
 passed('anyone but the verified owner sees only that it is owner-only, with no controls and no figures')
async def awaiting(page,w):
 await expect(page.get_by_role('heading',name='Before Anything Is Read')).to_be_visible()
 await expect(page.get_by_text('awaiting your review and has not been published',exact=False).first).to_be_visible()
 await expect(page.get_by_role('button',name='Refresh From Xero')).to_be_disabled()
 await expect(page.get_by_role('button',name='I Have Read And Accept This Notice')).to_have_count(0)
 await expect(page.get_by_role('button',name='Add Profit & Loss Permission')).to_have_count(0)
 await expect(page.get_by_text('No Profit & Loss figures are available. Nothing is shown in their place.',exact=True)).to_be_visible()
 await expect(page.get_by_text('£',exact=False)).to_have_count(0)
 passed('with the notice awaiting review nothing can be accepted, requested or read, and no figure is shown')
 assert len(w.called('serverfn'))==1,w.called('serverfn')
 passed('only the readiness question was asked of the server')
async def ready(page,w):
 await expect(page.get_by_role('heading',name='Before Anything Is Read')).to_have_count(0)
 await expect(page.get_by_text('Nothing has been read from Xero in this visit.',exact=False)).to_be_visible()
 passed('nothing is read on opening the page: refresh is manual')
 await page.get_by_role('button',name='Financial Year To Date').click()
 await expect(page.get_by_text("ERC's financial year ends 31 January",exact=False)).to_be_visible()
 await expect(page.get_by_text('Part year',exact=False)).to_be_visible()
 passed('financial year to date is labelled as a part year ending 31 January')
 await page.get_by_role('button',name='Month',exact=True).click()
 await page.get_by_role('button',name='Refresh From Xero').click()
 figures=page.get_by_role('list',name='Profit and loss headline figures')
 await expect(figures.get_by_text('£6,500.00',exact=True)).to_be_visible()
 await expect(figures.get_by_text('−£500.00 against the prior period',exact=True)).to_be_visible()
 await expect(page.get_by_text('65.0%',exact=False).first).to_be_visible()
 await expect(page.get_by_text('Lines agree with Xero',exact=True)).to_be_visible()
 await expect(page.get_by_text('Read from Xero',exact=False)).to_be_visible()
 passed("Xero's net profit, the change against the prior period, margin, the check and the as-at time are shown")
 river=page.get_by_role('region',name="River's reading")
 await expect(river.get_by_text('Xero reports a net profit of £6,500.00 for 01/11/2026 to 30/11/2026.',exact=True)).to_be_visible()
 await expect(river.get_by_text('No AI model is used',exact=False)).to_be_visible()
 await expect(river.get_by_text('Largest adverse movement: ZZ Recruitment',exact=False)).to_be_visible()
 passed("River's Reading explains the figures by fixed rules and names the largest movement")
 adverse=page.get_by_role('region',name='Adverse Movements')
 await expect(adverse.get_by_role('listitem')).to_have_count(2)
 await adverse.get_by_role('button',name='ZZ Recruitment',exact=False).click()
 await expect(page.get_by_role('row',name='ZZ Recruitment',exact=False)).to_have_attribute('aria-current','true')
 passed('a ranked movement opens the report line it rests on')
 await expect(page.get_by_text("Xero's total, not added again",exact=False).first).to_be_visible()
 await expect(page.get_by_text('Operating Signals From Projects',exact=True)).to_be_visible()
 passed("Xero's own totals are labelled as not added again, and operating signals are kept separate")
 assert len(w.called('serverfn'))==2,len(w.called('serverfn'))
 passed('one readiness question and one read: nothing else was asked of the server')
async def refused(page,w):
 await page.get_by_role('button',name='Refresh From Xero').click()
 await expect(page.get_by_text('Reading Profit & Loss from Xero has not been switched on yet',exact=False)).to_be_visible()
 await expect(page.get_by_role('list',name='Profit and loss headline figures')).to_have_count(0)
 passed('a refused read says why and shows no figure')
async def main():
 async with async_playwright() as p:
  browser=await p.chromium.launch(headless=True)
  await scenario(browser,'not-owner',world(state(owner=False)),not_owner)
  await scenario(browser,'awaiting',world(state(ready=False)),awaiting)
  await scenario(browser,'ready',world(state()),ready)
  await scenario(browser,'refused',world(state(),read={'ok':False,'code':'XERO_PNL_NOT_RELEASED'}),refused)
  await browser.close()
 print(f'{OK} checks passed at {W}')
asyncio.run(main())
