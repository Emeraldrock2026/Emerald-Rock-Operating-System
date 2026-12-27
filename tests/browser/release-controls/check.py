"""New leave and River controls; all auth/data/storage/server/provider requests mocked BEFORE first navigation.
No customer data, provider charges, live writes or emails. Uses the real UI and local deterministic checker.
Run python3 tests/browser/release-controls/check.py 1280 (or 390).
"""
import asyncio,json,sys,re
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'people'))
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'river'))
from strict import Strict,T,U,B,isolated_context,Refuse,refusal
from leave_allowance import World,PAT
import importlib.util
spec=importlib.util.spec_from_file_location('river_fixture',Path(__file__).resolve().parents[1]/'river'/'check.py');mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod);BaseRiver=mod.River
from playwright.async_api import async_playwright,expect
expect.set_options(timeout=15000)
W=int(sys.argv[1]) if len(sys.argv)>1 else 1280
OUT=Path('/tmp/browser/release-controls');OUT.mkdir(parents=True,exist_ok=True)
OK=0

def passed(s):
 global OK;OK+=1;print('PASS',s,flush=True)
async def context(browser,w):
 c=await isolated_context(browser,viewport={'width':W,'height':1800 if W==1280 else 844})
 await c.route('**/*',w.handle);p=await c.new_page();errors=[];p.on('pageerror',lambda e:errors.append(str(e)));return c,p,errors
async def snap(p):
 print('FAILED',p.url);print(await p.locator('body').aria_snapshot());await p.screenshot(path=str(OUT/f'failure-{W}.png'))
async def width(p):assert await p.evaluate('document.documentElement.scrollWidth<=window.innerWidth+1'),'sideways scrolling'

class Leave(World):
 def __init__(s):
  super().__init__();s.tables['tenants']={'id':T,'business_name':'ZZ Test Business Ltd','display_name':'ZZ Test Business','brand_colour':'#2F8C6C','accent_colour':'#0B2B22','logo_path':None,'logo_dark_path':None,'default_appearance':'light','version':1,'timezone':'Europe/London','base_currency':'GBP','status':'active','is_demo':True};s.policy={'full_time_days':25,'year_start_month':1,'half_days':True,'version':0,'saved':False};s.allow={};s.saved=[]
  s.periods[U(11)]=[{'id':U(990),'starts_on':'2027-01-01','ends_on':'2027-12-31','entitlement_hours':200,'note':'Existing contract','version':1}];s.requests[U(11)]=[]
  s.tables['tenant_calendar_settings']={'holiday_region':'england-and-wales','holidays_from':'2026-01-01','holidays_to':'2029-12-26','holidays_refreshed_at':'2026-12-26T12:00:00Z'}
  s.tables['calendar_closures']=[{'id':U(991),'kind':'bank_holiday','name':'Good Friday','starts_on':'2027-03-26','ends_on':'2027-03-26'}]
  s.tables['employee_leave_allowances']=lambda q,u:s.allow.get(q.get('employee_id',['eq.'])[0][3:],None)
  s.rpcs['leave_policy']=lambda b:s.policy
  s.rpcs['request_leave']=s.request
  s.rpcs['set_leave_policy']=s.policy_save
  s.rpcs['set_leave_allowance']=s.allow_save
 def session(s,tail,u,one):
  if tail=="tenants" and "brand_colour" in u:return {**super().session(tail,u,one),"brand_colour":"#2F8C6C","accent_colour":"#0B2B22"}
  return super().session(tail,u,one)
 def request(s,b):
  assert b['_tenant']==T and b['_first_part']==b['_last_part'] and b['_first_part'] in ('am','pm'),b
  part=b['_first_part'];day=b['_from'];assert day==b['_to']
  if any(r['starts_on']==day and r['day_hours'][0]['part']==part for r in s.requests[U(11)]):raise Refuse(refusal('LEAVE_OVERLAP','slot taken'))
  r={'id':U(992+len(s.saved)),'period_id':U(990),'starts_on':day,'ends_on':day,'hours':4,'day_hours':[{'date':day,'part':part,'hours':4}],'status':'pending','note':'','decision_note':'','requested_at':'2026-12-27T12:00:00Z','decided_at':None,'version':1}
  s.saved.append(b);s.requests[U(11)].append(r);return r['id']
 def policy_save(s,b):
  assert b['_version']==s.policy['version'];s.policy={'full_time_days':b['_days'],'year_start_month':b['_year_start_month'],'half_days':b['_half_days'],'version':s.policy['version']+1,'saved':True};return s.policy['version']
 def allow_save(s,b):
  assert b['_employee']==U(23) and b['_days']==18 and b['_tenant']==T,b
  s.allow[b['_employee']]={'annual_days':18,'note':b['_note'],'version':1};return 1

async def leave(browser):
 w=Leave();c,p,err=await context(browser,w)
 try:
  await p.goto(f'{B}/t/{T}/people/me?section=leave',wait_until='domcontentloaded')
  form=p.get_by_role('form',name='Request leave',exact=True)
  await expect(form).to_be_visible();await form.get_by_label('First Day',exact=True).fill('2027-03-01');await form.get_by_label('Last Day',exact=True).fill('2027-03-01')
  await form.get_by_label('Part Of Day',exact=True).click();await p.get_by_role('option',name='Morning (AM)',exact=True).click()
  await expect(form.get_by_role('status')).to_contain_text('4 h (0.5 days)');await expect(form.get_by_role('status')).to_contain_text('196 h (24.5 days)')
  await expect(form.get_by_role('button',name='Request Leave',exact=True)).to_be_enabled();await width(p)
  await form.get_by_role('button',name='Request Leave',exact=True).click();await expect(p.get_by_role('region',name='Requests',exact=True)).to_contain_text('Morning (AM)');assert len(w.saved)==1
  passed('AM request previews 0.5 day and 4 h, saves once through the mocked function and updates the balance')
  await form.get_by_label('First Day',exact=True).fill('2027-03-01');await form.get_by_label('Last Day',exact=True).fill('2027-03-01');await form.get_by_label('Part Of Day',exact=True).click();await p.get_by_role('option',name='Morning (AM)',exact=True).click()
  await expect(form.get_by_role('alert')).to_contain_text('Two requests can share a day only as a morning and an afternoon.');await expect(form.get_by_role('button',name='Request Leave',exact=True)).to_be_disabled()
  await form.get_by_label('Part Of Day',exact=True).click();await p.get_by_role('option',name='Afternoon (PM)',exact=True).click();await expect(form.get_by_role('button',name='Request Leave',exact=True)).to_be_enabled();await form.get_by_role('button',name='Request Leave',exact=True).click()
  await expect(p.get_by_role('region',name='Requests',exact=True)).to_contain_text('Afternoon (PM)');assert len(w.saved)==2
  passed('same-slot conflict is refused; complementary PM request is permitted without adding a whole day')
  for day in ['2027-03-26','2027-03-27']:
   await form.get_by_label('First Day',exact=True).fill(day);await form.get_by_label('Last Day',exact=True).fill(day);await form.get_by_label('Part Of Day',exact=True).click();await p.get_by_role('option',name='Morning (AM)',exact=True).click();await expect(form.get_by_role('alert')).to_contain_text("A half day has to fall on a working day that isn't a closure day.");await expect(form.get_by_role('button',name='Request Leave',exact=True)).to_be_disabled()
  passed('bank holidays and weekend half days are refused without charging or saving')
  await form.get_by_label('First Day',exact=True).fill('2027-04-12');await form.get_by_label('Last Day',exact=True).fill('2027-04-14');await form.get_by_label('First Day Is',exact=True).click();await p.get_by_role('option',name='Afternoon Only (PM)',exact=True).click();await form.get_by_label('Last Day Is',exact=True).click();await p.get_by_role('option',name='Morning Only (AM)',exact=True).click();await expect(form.get_by_role('status')).to_contain_text('16 h (2 days)');assert len(w.saved)==2
  passed('multi-day request can start PM and end AM, with full days between')
  w.tables['tenant_calendar_settings']={'holiday_region':'england-and-wales','holidays_from':'2026-01-01','holidays_to':'2026-12-28'}
  await p.reload(wait_until='domcontentloaded');await expect(form).to_be_visible();await form.get_by_label('First Day',exact=True).fill('2027-04-12');await form.get_by_label('Last Day',exact=True).fill('2027-04-12');await expect(form.get_by_role('note')).to_contain_text('Import the official England and Wales calendar');await expect(form.get_by_role('button',name='Request Leave',exact=True)).to_be_disabled()
  passed('unknown calendar year fails closed with an actionable import message')
  await p.goto(f'{B}/t/{T}/settings/calendar',wait_until='domcontentloaded');policy=p.get_by_role('region',name='Annual Leave Policy',exact=True);await expect(policy).to_be_visible();await policy.get_by_label('Full-Time Days A Year',exact=True).fill('28');await policy.get_by_label('Leave Year Starts',exact=True).click();await p.get_by_role('option',name='1 April',exact=True).click();await policy.get_by_role('button',name='Save Leave Policy',exact=True).click();await expect(p.get_by_text('Leave policy saved. Existing periods and balances were not changed.',exact=True)).to_be_visible();assert w.policy['full_time_days']==28 and w.policy['year_start_month']==4 and w.periods[U(11)][0]['entitlement_hours']==200
  passed('tenant policy save changes defaults only, not existing contractual entitlement')
  await p.goto(f'{B}/t/{T}/people/{U(23)}?section=leave',wait_until='domcontentloaded');region=p.get_by_role('region',name='Leave Periods And Entitlement',exact=True);await expect(region).to_be_visible();await region.get_by_role('button',name='Set Own Allowance',exact=True).click();await region.get_by_label('Days A Year',exact=True).fill('18');await region.get_by_label('Where The Figure Comes From',exact=True).fill('Fictional contract dated 01/01/2027');await region.get_by_role('button',name='Save Allowance',exact=True).click();await expect(region.get_by_text('Own allowance: 18 days a year.',exact=True)).to_be_visible();await region.get_by_role('button',name='Use Standard Allowance',exact=True).click();await expect(region.get_by_label('Entitlement (Hours)',exact=True)).to_have_value('144');await expect(region.get_by_label('Period Starts',exact=True)).to_have_value('2026-04-01');await width(p);await p.screenshot(path=str(OUT/f'leave-{W}.png'));assert not err and w.report()
  passed('explicit person allowance overrides part-time pro-rata and remains a pre-fill until a period is added')
 except Exception:await snap(p);raise
 finally:await c.close()

class River(BaseRiver):
 def __init__(s,owner=True,grant=False,ready=True,off=False,**kw):
  super().__init__(connected=False,**kw);s.owner=owner;s.grant=grant;s.ready=ready;s.off=off;s.controls={'emergency_off':off,'request_limit':None,'input_char_limit':None,'output_token_limit':None,'requested_credit_budget':None,'version':0};s.control_calls=[]
  s.rpcs['river_access']=s.gate
 def session(s,tail,u,one):
  if tail=="tenants" and "brand_colour" in u:return {**super().session(tail,u,one),"brand_colour":"#2F8C6C","accent_colour":"#0B2B22"}
  return super().session(tail,u,one)
 def gate(s,b):return {'ready':s.ready,'owner':s.owner and s.ready,'ownerEstablished':s.ready,'allowed':s.ready and (s.owner or s.grant) and not s.off and b.get('_tenant')==T,'emergencyOff':s.off,'scopes':['projects','integrity'] if s.owner or s.grant else []}
 def answer(s,raw):
  # Control Centre calls have no projectId/messages key. All real server functions remain intercepted.
  if '"projectId"' not in raw and '"messages"' not in raw:
   if not s.owner or not s.ready:return {'ok':False,'message':'Control Centre unavailable'}
   if '"scopes"' in raw:
    revoke='"s":"projects"' not in raw and '"s":"integrity"' not in raw;s.grant=not revoke;s.control_calls.append('revoke' if revoke else 'grant');return {'ok':True}
   if '"off"' in raw:
    # Inspect the serialized boolean from the real RPC, not a simulated production endpoint.
    s.off=not s.off;s.controls['emergency_off']=s.off;s.controls['version']+=1;s.control_calls.append('settings');return {'ok':True}
   return {'ok':True,'view':{'settings':s.controls,'people':[{'userId':U(92),'label':'ZZ Granted Person','role':'employee','scopes':['projects','integrity'] if s.grant else [],'version':1 if s.grant else 0}],'events':[],'provider':'off','creditCeilingVerified':False,'usage':None}}
  return super().answer(raw)

async def river(browser):
 for role in ['owner_admin','resource_manager','employee']:
  w=River(owner=False,role=role);c,p,err=await context(browser,w)
  try:
   await p.goto(f'{B}/t/{T}/river',wait_until='domcontentloaded');await expect(p.get_by_role('heading',name="You Can't Use River Here",exact=True)).to_be_visible();await expect(p.get_by_label('Your Question For River',exact=True)).to_have_count(0);assert not w.asks and not w.contexts
   await p.goto(f'{B}/t/{T}/control-centre',wait_until='domcontentloaded');await expect(p.get_by_role('heading',name='Control Centre Unavailable',exact=True)).to_be_visible();assert not w.control_calls and not err and w.report()
   passed(f'ungranted {role}: direct River and Control Centre denied, no context or provider request')
  except Exception:await snap(p);raise
  finally:await c.close()
 w=River(ready=False);c,p,err=await context(browser,w)
 try:
  await p.goto(f'{B}/t/{T}/river',wait_until='domcontentloaded');await expect(p.get_by_role('heading',name="You Can't Use River Here",exact=True)).to_be_visible();await p.goto(f'{B}/t/{T}/control-centre',wait_until='domcontentloaded');await expect(p.get_by_role('heading',name='Control Centre Unavailable',exact=True)).to_be_visible();assert not w.asks and not w.control_calls
  passed('old schema or unestablished owner fails closed; no pretend persistence')
 except Exception:await snap(p);raise
 finally:await c.close()
 w=River();c,p,err=await context(browser,w)
 try:
  await p.goto(f'{B}/t/{T}/river',wait_until='domcontentloaded');await expect(p.get_by_role('heading',name="Hello, I'm River.",exact=True)).to_be_visible();await expect(p.get_by_text('AI not connected',exact=True)).to_be_visible();await expect(p.get_by_role('button',name='Send',exact=True)).to_be_disabled();await p.get_by_role('link',name='Control Centre',exact=True).click();await expect(p.get_by_role('heading',name='Control Centre',exact=True)).to_be_visible();await expect(p.get_by_role('button',name='Activate AI — Unavailable',exact=True)).to_be_disabled();await expect(p.get_by_label('Requested Monthly Credit Budget',exact=True)).to_have_value('');await width(p)
  passed('verified owner sees real Control Centre UI; AI off, budget blank and actual spend unavailable')
  card=p.get_by_label('River Access For ZZ Granted Person',exact=True)
  await card.get_by_label('Read-Only Projects',exact=True).click();await card.get_by_role('button',name='Save Access',exact=True).click();await expect(card.get_by_role('button',name='Revoke Access',exact=True)).to_be_visible();assert w.control_calls==['grant'];await card.get_by_role('button',name='Revoke Access',exact=True).click();await expect(card.get_by_role('button',name='Revoke Access',exact=True)).to_have_count(0);assert w.control_calls==['grant','revoke']
  passed('owner can save and revoke a scoped grant through mocked authenticated controls')
  await p.get_by_role('button',name='Disable River Now',exact=True).click();await expect(p.get_by_role('button',name='Restore River Access',exact=True)).to_be_visible();await p.get_by_role('link',name='Back To River',exact=True).click();await expect(p.get_by_role('heading',name="You Can't Use River Here",exact=True)).to_be_visible();await p.goto(f'{B}/t/{T}/control-centre',wait_until='domcontentloaded');await expect(p.get_by_role('button',name='Restore River Access',exact=True)).to_be_visible();await p.screenshot(path=str(OUT/f'control-{W}.png'));assert not w.asks and not err and w.report()
  passed('emergency disable denies River, but owner controls remain accessible; no AI or live writes')
 except Exception:await snap(p);raise
 finally:await c.close()
 w=River(owner=False,grant=True,role='employee');c,p,err=await context(browser,w)
 try:
  await p.goto(f'{B}/t/{T}/river',wait_until='domcontentloaded');await expect(p.get_by_role('heading',name="Hello, I'm River.",exact=True)).to_be_visible();w.grant=False;await p.reload(wait_until='domcontentloaded');await expect(p.get_by_role('heading',name="You Can't Use River Here",exact=True)).to_be_visible();assert not w.asks
  passed('explicitly granted employee can preview bounded sources; revocation denies access on revalidation')
 except Exception:await snap(p);raise
 finally:await c.close()

async def main():
 async with async_playwright() as p:
  b=await p.chromium.launch(headless=True)
  try:await leave(b);await river(b)
  finally:await b.close()
 print(f'{OK} checks passed at {W}')
if __name__=='__main__':asyncio.run(main())
