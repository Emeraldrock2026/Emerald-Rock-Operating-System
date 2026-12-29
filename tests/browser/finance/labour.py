"""P1.04B labour control screens with a made-up sign-in, people, rates and projects. Every answer is supplied here (tests/browser/strict.py);
nothing reaches the app server, the database or Xero. Run: python3 tests/browser/finance/labour.py [width]"""
import asyncio,sys,uuid
from datetime import datetime,timedelta
from zoneinfo import ZoneInfo
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from strict import Strict,T,isolated_context
from playwright.async_api import async_playwright,expect
W=int(sys.argv[1]) if len(sys.argv)>1 else 1280
OUT=Path('/tmp/browser/labour');OUT.mkdir(parents=True,exist_ok=True)
TD=datetime.now(ZoneInfo('Europe/London')).date();M=TD-timedelta(days=TD.weekday())
BOOK=M+timedelta(days=9)   # Wednesday of next week: always from today on
DOW=['Mon','Tue','Wed','Thu','Fri','Sat','Sun']
E1,E2=[str(uuid.UUID(int=0xE10+i)) for i in range(2)];P1,P2=[str(uuid.UUID(int=0xA10+i)) for i in range(2)]
OK=0
def passed(s):
 global OK
 OK+=1;print('PASS',s,flush=True)
def proj(i,ref,name,used,**fee):
 return {'project_id':i,'reference':ref,'name':name,'status':'active','client_id':None,'client_name':None,
  'fee':{'basis':'hourly','original_fee':8000,'original_hours':80,'agreed_fee':8000,'budget_hours':80,'unit_rate':100,'hours_per_day':None,'monthly_amount':None,'agreement_reference':'','approved':{'count':0,'fee':0,'hours':0},'pending':{'count':0,'fee':0,'hours':0,'unpriced':0},**fee},
  'time':{'approved_hours':used,'chargeable_hours':used,'labour_cost':used*25,'unrated_hours':0,'value_standard':used*90,'unrated_chargeable_hours':0,'value_agreed':used*100,'last_approved_date':'2026-12-10'},
  'expenses':{'count':0,'cost':0,'vat_unknown':0,'recharge':0,'unpriced':0},'budget':{'basis':None,'current':None},'planned':{'hours':20,'cost':500,'unrated_hours':0,'blocked_hours':0,'blocked_cost':0},'estimate':None,
  'charges':{'milestone_reached':0,'milestone_total':0,'milestone_open':0,'retainer_ended':0,'retainer_total':0,'instalment_total':0,'instalment_count':0},
  'drafts':{'count':0,'time':0,'fees':0,'expenses':0,'vat':0,'vat_unstated':0},
  'issued':{'count':0,'gross':0,'net_time':0,'net_fees':0,'net_expenses':0,'mismatch':0,'vat_unstated':0,'received':0,'outstanding':0,'overdue':0,'next_due':None,'reversed_count':0,'reversed':0,'cancelled_count':0,'cancelled_gross':0}}
PROJECTS=[proj(P1,'ZZ-26-0001','ZZ Tower Wharf',60),proj(P2,'ZZ-26-0002','ZZ Mill Lane',20)]
def financials(b):
 ps=[p for p in PROJECTS if not b.get('_project') or p['project_id']==b['_project']]
 return {'today':TD.isoformat(),'time_enabled':True,'projects':ps,'unlinked':{'count':0,'gross':0,'outstanding':0,'items':[]}}
def signals(b):
 out={'today':TD.isoformat(),'time_enabled':True,'planner_enabled':True,'levels':{'watch':70,'warn':85,'limit':100,'version':0},'people_without_rate':2,'period':None,
  'projects':[{'project_id':P1,'pending':{'hours':6,'cost':150,'unrated_hours':0},'draft_hours':3,'unrecovered':{'hours':2,'cost':50},
   'future':{'hours':20,'blocked_hours':0,'mode':'agreed_hourly','value':2000,'value_unrated_hours':0},'unrated_people':[{'id':E2,'name':'ZZ Bea Parttime'}],'po_state':'pending'}]}
 if b.get('_from'): out['period']={'from':b['_from'],'to':b['_to'],'approved_hours':100,'chargeable_hours':80,'labour_cost':2500,'unrated_hours':0,'pending_hours':6,'projects':[{'project_id':P1,'hours':100,'chargeable_hours':80,'cost':2500}]}
 return out
RATE={'id':str(uuid.UUID(int=0xB10)),'employee_id':E1,'effective_from':'2020-01-01','annual_salary':40000,'employer_ni':0,'employer_pension':0,'other_costs':0,'annual_productive_hours':1600,'charge_out_rate':90,'annual_cost':40000,'loaded_hourly_rate':25,'note':'','version':1}
def world(role='owner_admin',commercial=True):
 w=Strict(role=role,commercial=commercial)
 w.rpcs['project_financials']=financials;w.rpcs['project_labour_signals']=signals;w.rpcs['availability_blocks']=lambda b:[];w.rpcs['my_project_client_names']=lambda b:[]
 w.tables['employee_rates']=[RATE]
 w.tables['employees']=[{'id':i,'full_name':n,'job_title':'ZZ Planner','email':None,'active':True,'user_id':None,'version':1} for i,n in [(E1,'ZZ Alex Planner'),(E2,'ZZ Bea Parttime')]]
 w.tables['working_patterns']=[{'id':str(uuid.uuid4()),'employee_id':e,'effective_from':'2020-01-06',**{k+'_hours':h for k,h in zip(['mon','tue','wed','thu','fri','sat','sun'],[8,8,8,8,8,0,0])}} for e in (E1,E2)]
 w.tables['projects']=[{'id':p['project_id'],'reference':p['reference'],'name':p['name'],'client_id':None,'project_manager_id':None,'status':'active','start_date':(M-timedelta(days=200)).isoformat(),'planned_finish_date':(M+timedelta(days=400)).isoformat(),'scope':'','version':1,'number_id':None,'sector_code':None,'service_code':None} for p in PROJECTS]
 return w
async def scenario(browser,name,w,path,run):
 ctx=await isolated_context(browser,viewport={'width':W,'height':1800});page=await ctx.new_page()
 await page.route('**/*',w.handle)
 await page.goto(f'http://localhost:8080/t/{T}/{path}')
 try:
  await run(page,w)
  assert await page.evaluate('document.documentElement.scrollWidth<=document.documentElement.clientWidth+1'),'page scrolls sideways'
  assert not w.forwarded,w.forwarded
  await page.screenshot(path=str(OUT/f'{name}-{W}.png'))
 except Exception:
  print(await page.locator('body').aria_snapshot());await page.screenshot(path=str(OUT/f'failure-{name}-{W}.png'));raise
 finally: await ctx.close()

async def dashboard(page,w):
 cc=page.get_by_role('region',name='Commission control')
 await expect(cc.get_by_text('1 of 2 need a look.',exact=False)).to_be_visible()
 await expect(cc.get_by_text('2 active people have no rate for today',exact=False)).to_be_visible()
 await expect(cc.get_by_role('link',name='Set Rates')).to_be_visible()
 passed('the portfolio names how many live commissions need a look and that people have no rate, with a link to fix it')
 await expect(cc.get_by_text('No rate for ZZ Bea Parttime',exact=False)).to_be_visible()
 await expect(cc.get_by_text('75%',exact=True)).to_be_visible()
 await expect(cc.get_by_text('Budget Warning Levels (70% / 85% / 100%, standard)',exact=True)).to_be_visible()
 passed('the worst flag and burn are listed per commission, with the standard 70/85/100 warning levels')
 await cc.get_by_role('link',name='ZZ-26-0001 ZZ Tower Wharf').click()
 one=page.get_by_role('region',name='Commission control')
 await expect(one.get_by_text('Watch · 75%',exact=True)).to_be_visible()
 await expect(one.get_by_text('60 h',exact=True)).to_be_visible()
 await expect(one.get_by_text('£150.00 at cost · 3 h on drafts',exact=True)).to_be_visible()
 await expect(one.get_by_text('Not stated',exact=True)).to_be_visible()
 passed('one commission shows approved burn against revised hours, with waiting and draft time kept apart and progress not invented')
 acts=one.get_by_role('list',name='Commission actions')
 for t in ['No rate for ZZ Bea Parttime','75% of the revised hours are used',"purchase order is still awaited",'6 h submitted and waiting for approval','2 h of approved non-chargeable project time']:
  await expect(acts.get_by_text(t,exact=False)).to_be_visible()
 await expect(acts.get_by_role('link',name='Set Rates')).to_be_visible()
 await expect(acts.get_by_role('link',name='Open Approvals')).to_be_visible()
 passed('missing rates, the budget warning, the awaited purchase order, pending time and unrecovered time are flagged with links to where they are dealt with')
async def bell(page,w):
 await page.get_by_role('button',name='Action Centre',exact=False).click()
 ac=page.get_by_role('region',name='Action Centre')
 row=ac.get_by_role('link',name='ZZ-26-0001 ZZ Tower Wharf',exact=False)
 await expect(row).to_contain_text('No rate for ZZ Bea Parttime')
 await expect(ac.get_by_text('£',exact=False)).to_have_count(0)
 passed('the Action Centre lists the budget warning for the Owner/Admin with no money figure, linked to the project financials')
async def no_bell(page,w):
 await expect(page.get_by_role('heading',level=1).first).to_be_visible()
 await page.get_by_role('button',name='Action Centre',exact=False).click()
 ac=page.get_by_role('region',name='Action Centre')
 await expect(ac.get_by_text('ZZ Tower Wharf',exact=False)).to_have_count(0)
 assert not w.called('project_labour_signals') and not w.called('project_financials') and 'employee_rates' not in w.reads,(w.reads,[n for n,_ in w.calls])
 passed('a Resource Manager with commercial access gets no budget warning, and no rate, labour or project financial read is even asked for')
async def planner(page,w,finance=True):
 day=page.get_by_role('button',name=f"ZZ Alex Planner, {DOW[BOOK.weekday()]} {BOOK.strftime('%d/%m/%Y')}",exact=False).filter(visible=True)
 await day.click()
 dlg=page.get_by_role('dialog')
 await dlg.get_by_role('button',name='Add Work').click()
 await dlg.get_by_label('Project Or Internal Activity').select_option(label='ZZ-26-0001 · ZZ Tower Wharf')
 await dlg.get_by_label('Hours').fill('4')
 imp=dlg.get_by_role('region',name='Finance impact of this booking')
 if not finance:
  await expect(dlg.get_by_role('button',name='Confirm And Save')).to_be_visible()
  await expect(imp).to_have_count(0)
  await expect(dlg.get_by_text('£',exact=False)).to_have_count(0)
  assert 'employee_rates' not in w.reads and not w.called('project_financials'),w.reads
  passed('a planner without finance access books work with no cost, rate or margin shown or requested')
  return
 await expect(imp.get_by_text('£100.00',exact=True)).to_be_visible()
 await expect(imp.get_by_text('£400.00',exact=True)).to_be_visible()
 await expect(imp.get_by_text('Agreed rate of £100.00 an hour, which takes precedence',exact=False)).to_be_visible()
 passed('booking 4 h shows its cost at the loaded rate (£100) apart from its charge value at the agreed rate (£400)')
 await expect(imp.get_by_text('£2,100.00',exact=True)).to_be_visible()
 await expect(imp.get_by_text('£5,900.00',exact=True)).to_be_visible()
 await expect(imp.get_by_text('24 h booked from today',exact=True)).to_be_visible()
 await expect(imp.get_by_text('Booking is not stopped',exact=False)).to_be_visible()
 passed('the preview moves forecast cost, profit and hours left, and warns without stopping the booking')
 await dlg.get_by_label('Hours').fill('2')
 await expect(imp.get_by_text('£50.00',exact=True)).to_be_visible()
 await expect(imp.get_by_text('£2,050.00',exact=True)).to_be_visible()
 passed('changing the hours updates the impact straight away')
async def planner_plain(page,w): await planner(page,w,False)
async def pnl(page,w):
 op=page.get_by_role('region',name='Operating signals from projects',exact=True)
 await expect(op.get_by_text('100 h',exact=True)).to_be_visible()
 await expect(op.get_by_text('£2,500.00',exact=True)).to_be_visible()
 await expect(op.get_by_text('80%',exact=True)).to_be_visible()
 await expect(op.get_by_text("already inside Xero's expenses",exact=False)).to_be_visible()
 await expect(op.get_by_text('no cause is claimed',exact=False)).to_be_visible()
 await expect(op.get_by_text('No AI service is used',exact=False)).to_be_visible()
 await expect(op.get_by_text('ZZ-26-0001 ZZ Tower Wharf: 100 h approved in the period',exact=False)).to_be_visible()
 passed("beside Xero's Profit & Loss, same-period approved hours and work cost are shown as operational figures, with no cause claimed and no double counting of salaries")
 assert len(w.called('serverfn'))==1,len(w.called('serverfn'))
 passed('showing them asked nothing of Xero: only the readiness question went to the server')
async def main():
 st={'ok':True,'owner':True,'ordinaryReleased':True,'released':True,'ordinaryNoticeAccepted':True,'connected':True,'permissionGranted':True,'notice':{'version':'pnl-2026-12-29','status':'published','publishedInDatabase':True,'accepted':True,'controlsInstalled':True}}
 nxt=(M+timedelta(days=7)).isoformat()
 async with async_playwright() as p:
  browser=await p.chromium.launch(headless=True)
  await scenario(browser,'dashboard',world(),'finance?view=dashboard',dashboard)
  await scenario(browser,'bell',world(),'finance?view=rates',bell)
  await scenario(browser,'no-bell',world(role='resource_manager'),'planner',no_bell)
  await scenario(browser,'planner',world(),f'planner?from={nxt}',planner)
  await scenario(browser,'planner-plain',world(role='resource_manager'),f'planner?from={nxt}',planner_plain)
  w=world();w.serverfn=lambda raw:st
  await scenario(browser,'pnl',w,'finance?view=pnl',pnl)
  await browser.close()
 print(f'{OK} checks passed at {W}')
asyncio.run(main())
