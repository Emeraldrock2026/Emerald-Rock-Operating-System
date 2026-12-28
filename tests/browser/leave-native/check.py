"""Calendar-first leave, native days, manager recording, policy editing/upload/download and availability.
Only isolated fixtures: every data call and save is mocked before navigation. No real data, account or server function is used.
Run: python3 tests/browser/leave-native/check.py [1280|390]
"""
import asyncio, copy, datetime as dt, json, re, sys
from pathlib import Path
from urllib.parse import urlparse
sys.path.insert(0,'/dev-server/tests/browser')
from strict import Strict, T, U, B, isolated_context, Refuse, refusal
from playwright.async_api import async_playwright, expect
W=int(sys.argv[1]) if len(sys.argv)>1 else 1280
OUT=Path('/tmp/browser/leave-native');OUT.mkdir(parents=True,exist_ok=True)
expect.set_options(timeout=20000)
TODAY=dt.date.today(); Y=TODAY.year+1
F=f'{Y}-02-01'; TO=f'{Y}-02-05'; ME=U(11); REPORT=U(12)
uk=lambda s:dt.date.fromisoformat(s).strftime('%d/%m/%Y')
class World(Strict):
 def __init__(self, role='employee'):
  super().__init__(role=role);self.records=[];self.docs=[];self.checklist=None;self.files={};self.fail=False;self.reports=[]
  self.tables['employees']=[{'id':ME,'full_name':'ZZ Alex','job_title':'Planner','email':None,'active':True,'user_id':U(91),'version':1}]
  self.tables['working_patterns']=[{'id':U(51),'employee_id':ME,'effective_from':'2020-01-01',**dict(zip(['mon_hours','tue_hours','wed_hours','thu_hours','fri_hours','sat_hours','sun_hours'],[8,8,8,8,8,0,0]))}]
  self.tables['calendar_closures']=[]
  self.tables['leave_requests']=lambda q,u:self.records
  self.tables['leave_policy_documents']=lambda q,u:self.docs if self.role=='owner_admin' else [x for x in self.docs if x['status']=='released']
  self.tables['leave_checklists']=lambda q,u:self.checklist or []
  self.rpcs.update({'leave_overview':self.overview,'leave_policy':lambda b:{'full_time_days':25,'year_start_month':1,'half_days':True,'version':1,'saved':True,'service_step_years':5,'service_extra_days':1,'service_max_days':30,'birthday_leave':True},'company_availability':self.calendar,'leave_reports':lambda b:{'admin':self.role=='owner_admin','people':[{'id':REPORT,'full_name':'ZZ Report'}], 'records':self.reports},'leave_book':self.book,'leave_move':self.move,'withdraw_leave':self.withdraw,'save_leave_checklist':self.save_checklist,'leave_facts':lambda b:{'date_of_birth':None,'service_start':None,'version':0},'approval_summary':lambda b:{'approver':True,'admin':self.role=='owner_admin','time_on':False,'leave':len([r for r in self.records if r['status']=='pending']),'timesheets':0},'approval_inbox':self.inbox,'decide_leave':self.decide,'save_leave_policy_doc':self.save_doc,'set_leave_policy_pdf':self.pdf,'release_leave_policy_doc':self.release,'set_leave_rules':lambda b:2})
 def overview(self,b):
  y=b['_on'][:4];approved=sum(r['days'] for r in self.records if r['status']=='approved' and r['leave_type']=='annual');pending=sum(r['days'] for r in self.records if r['status']=='pending' and r['leave_type']=='annual')
  return {'today':TODAY.isoformat(),'entitlement':{'period_id':U(21),'period_version':1,'starts_on':f'{y}-01-01','ends_on':f'{y}-12-31','base':25,'days':25,'days_year_end':25,'service':0,'service_year_end':0,'service_from':None,'source':'hr','flags':[]},'approved':approved,'pending':pending,'legacy_requests':0,'birthday':{'enabled':True,'recorded':False,'windows':[]},'manager':{'name':'ZZ Manager','can_decide':True},'other_admins':1,'half_days':True,'policy_saved':True}
 def calendar(self,b):
  days=[{'employee_id':REPORT,'day':b['_from'],'state':'away','part':'am'}]; ds=[(dt.date.fromisoformat(b['_from'])+dt.timedelta(days=i)).isoformat() for i in range(56)]
  return {'me':ME,'people':[{'id':ME,'full_name':'ZZ Alex'},{'id':REPORT,'full_name':'ZZ Report'}], 'days':days,'closures':[{'day':ds[4],'name':'Bank Holiday','bank':True}], 'cover':[{'day':d,'due':2,'away':.5 if d==ds[0] else 0} for d in ds if d!=ds[4]]}
 def book(self,b):
  assert b['_tenant']==T and b['_request'];
  if self.fail:raise Refuse(refusal('LEAVE_OVERBOOKED','not enough days'))
  if b['_employee']==REPORT:
   rec={'id':U(101+len(self.reports)),'version':1,'kind':'sickness' if b['_type']=='sick' else 'leave','employee_id':REPORT,'type':b['_type'],'starts_on':b['_from'],'ends_on':b['_to'],'days':None if b['_type']=='sick' else 1,'status':'recorded' if b['_type']=='sick' else 'approved'};self.reports.append(rec);return {'id':rec['id'],'kind':rec['kind'],'status':rec['status']}
  days=sum(1 for i in range((dt.date.fromisoformat(b['_to'])-dt.date.fromisoformat(b['_from'])).days+1) if (dt.date.fromisoformat(b['_from'])+dt.timedelta(days=i)).weekday()<5)
  if b['_first']!='full':days-=.5
  if b['_last']!='full' and b['_to']!=b['_from']:days-=.5
  rec={'id':U(100+len(self.records)), 'version':1,'leave_type':b['_type'],'starts_on':b['_from'],'ends_on':b['_to'],'first_part':b['_first'],'last_part':b['_last'],'days':days,'day_hours':[],'on_behalf':False,'status':'pending','note':b['_note'],'decision_note':''};self.records.append(rec);return {'id':rec['id'],'status':'pending','days':days}
 def move(self,b):
  r=next(r for r in self.records if r['id']==b['_request']);assert r['version']==b['_version'];r.update(starts_on=b['_from'],ends_on=b['_to'],first_part=b['_first'],last_part=b['_last'],status='pending',version=r['version']+1,decision_note='Moved; new decision required.');return {'id':r['id'],'status':'pending','days':r['days']}
 def withdraw(self,b):next(r for r in self.records if r['id']==b['_request'])['status']='withdrawn';return None
 def save_checklist(self,b):self.checklist={'items':b['_items'],'handover_to':b['_handover_to']};return None
 def inbox(self,b):
  return {'admin':self.role=='owner_admin','time_on':False,'timesheets':[],'leave':[{'id':r['id'],'version':r['version'],'employee_id':REPORT,'person':'ZZ Report','starts_on':r['starts_on'],'ends_on':r['ends_on'],'hours':r['days']*8,'day_hours':[{'date':r['starts_on'],'hours':4,'part':'am'}],'days':r['days'],'leave_type':r['leave_type'],'note':r['note'],'requested_at':None,'moved':False} for r in self.records if r['status']=='pending']}
 def decide(self,b):next(r for r in self.records if r['id']==b['_request'])['status']='approved' if b['_approve'] else 'declined';return None
 def save_doc(self,b):
  d=next((d for d in self.docs if d['status']=='draft'),None)
  if not d:d={'id':U(301),'version':0,'version_no':len(self.docs)+1,'title':'','body':'','status':'draft','pdf_path':None,'pdf_name':None,'released_at':None,'updated_at':TODAY.isoformat()+'T10:00:00Z'};self.docs.append(d)
  assert b['_version']==d['version'];d.update(title=b['_title'],body=b['_body'],version=d['version']+1);return {'id':d['id'],'version':d['version'],'version_no':d['version_no']}
 def pdf(self,b):d=next(d for d in self.docs if d['status']=='draft');d.update(pdf_path=b['_path'],pdf_name=b['_name'],version=d['version']+1);return {'id':d['id'],'version':d['version']}
 def release(self,b):d=next(d for d in self.docs if d['status']=='draft');d.update(status='released',released_at=TODAY.isoformat()+'T10:00:00Z');return {'id':d['id'],'version_no':d['version_no']}
 async def handle(self,route):
  r=route.request;u=urlparse(r.url)
  if '/storage/v1/object/leave-policies/' in u.path:
   key=u.path.split('/leave-policies/')[1]
   if r.method=='POST':
    data=r.post_data_buffer;start=data.index(b'%PDF-');finish=data.rfind(b'%%EOF');self.files[key]=data[start:finish+5];return await route.fulfill(status=200,body=json.dumps({'Key':key}))
   if r.method=='GET':return await route.fulfill(status=200,content_type='application/pdf',body=self.files[key])
   if r.method=='DELETE':return await route.fulfill(status=200,body='[]')
  return await super().handle(route)
OK=0
def passed(s):
 global OK;OK+=1;print('PASS',s,flush=True)
async def main():
 async with async_playwright() as p:
  b=await p.chromium.launch(headless=True); w=World();ctx=await isolated_context(b,viewport={'width':W,'height':1800});await ctx.route('**/*',w.handle);page=await ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.on('dialog',lambda d:asyncio.create_task(d.accept()))
  try:
   await page.goto(f'{B}/t/{T}/people/me?section=leave',wait_until='domcontentloaded')
   await expect(page.get_by_role('form',name='Request leave',exact=True)).to_be_visible(); await expect(page.get_by_role('region',name='Leave balance in days')).to_contain_text('25 days')
   await expect(page.get_by_role('button',name='Report Sickness',exact=True)).to_have_count(0)
   await expect(page.get_by_role('region',name='Approver and sickness contact')).to_contain_text('ZZ Manager')
   datecal=page.get_by_role('region',name='Choose leave dates',exact=True)
   for i in range((Y-TODAY.year)*12+2-TODAY.month):await datecal.get_by_role('button',name='Next Month',exact=True).click()
   await datecal.get_by_role('button',name=f'Choose {uk(F)}',exact=True).click();await datecal.get_by_role('button',name=f'Choose {uk(TO)}',exact=True).click()
   await expect(page.get_by_label('From',exact=True)).to_have_value(F);await expect(page.get_by_label('To',exact=True)).to_have_value(TO)
   if W>500:
    a=await datecal.get_by_role('button',name=f'Choose {uk(F)}',exact=True).bounding_box();z=await datecal.get_by_role('button',name=f'Choose {uk(TO)}',exact=True).bounding_box()
    await page.mouse.move(a['x']+a['width']/2,a['y']+a['height']/2);await page.mouse.down();await page.mouse.move(z['x']+z['width']/2,z['y']+z['height']/2,steps=12);await page.mouse.up()
    await expect(page.get_by_label('From',exact=True)).to_have_value(F);await expect(page.get_by_label('To',exact=True)).to_have_value(TO)
   assert not w.called('leave_book')
   passed('calendar click and mouse range selection change dates without saving; date fields provide the keyboard alternative')
   await page.get_by_label('From',exact=True).fill(F); await page.get_by_label('To',exact=True).fill(TO)
   await expect(page.get_by_role('status').filter(has_text='Charge:')).to_contain_text('5 days')
   await page.get_by_label('First Day Is',exact=True).click();await page.get_by_role('option',name='Afternoon (PM)',exact=True).click()
   await page.get_by_label('Last Day Is',exact=True).click();await page.get_by_role('option',name='Morning (AM)',exact=True).click()
   await expect(page.get_by_role('status').filter(has_text='Charge:')).to_contain_text('4 days')
   await page.get_by_label('Private Message (Optional)',exact=True).fill('ZZ planned trip');await page.get_by_role('button',name='Confirm Leave Request',exact=True).click()
   await expect(page.get_by_role('region',name='Leave requests')).to_contain_text('4 days · Pending')
   assert len(w.called('leave_book'))==1 and w.records[0]['first_part']=='pm'
   passed('calendar-first employee leave shows days, half-day preview, named approver and no sickness reporting; confirmation saves once')
   w.fail=True
   await page.get_by_label('From',exact=True).fill(f'{Y}-02-15');await page.get_by_label('To',exact=True).fill(f'{Y}-02-19');await page.get_by_role('button',name='Confirm Leave Request',exact=True).click()
   await expect(page.get_by_text('not enough days',exact=False)).to_be_visible()
   await expect(page.get_by_label('From',exact=True)).to_have_value(f'{Y}-02-15');assert len(w.records)==1;w.fail=False
   passed('a server refusal stays visible and keeps entered dates without creating a false booking')
   await page.reload();await expect(page.get_by_role('region',name='Leave requests')).to_contain_text('4 days · Pending')
   await page.get_by_text('Going-On-Leave Checklist · Optional And Private',exact=True).click();await page.get_by_role('checkbox',name='Client informed well ahead',exact=True).check();await page.get_by_label('Handover Colleague',exact=True).fill('ZZ Colleague');await page.get_by_role('button',name='Save Checklist',exact=True).click()
   await expect(page.get_by_role('button',name='Save Checklist',exact=True)).to_be_disabled();assert w.checklist['items']['client']
   passed('saved request survives reload; personal optional checklist saves named handover without blocking approval')
   # Booked request changes go through explicit confirmation and return to pending.
   w.records[0]['status']='approved';await page.reload();await expect(page.get_by_role('region',name='Leave requests')).to_contain_text('Booked')
   if W>500:
    datecal=page.get_by_role('region',name='Choose leave dates',exact=True)
    for i in range((Y-TODAY.year)*12+2-TODAY.month):await datecal.get_by_role('button',name='Next Month',exact=True).click()
    await datecal.get_by_role('button',name=f'Booked leave on {uk(F)}, change dates',exact=True).drag_to(datecal.get_by_role('button',name=f'Choose {uk(f"{Y}-02-08")}',exact=True))
    await expect(page.get_by_role('button',name='Confirm Move And Reapply',exact=True)).to_be_visible();assert not w.called('leave_move')
    await page.get_by_role('button',name='Cancel Move',exact=True).click()
   await page.get_by_role('button',name='Change Dates',exact=True).click();await page.get_by_label('From',exact=True).fill(f'{Y}-02-08');await page.get_by_label('To',exact=True).fill(f'{Y}-02-12')
   await page.get_by_role('button',name='Confirm Move And Reapply',exact=True).click();await expect(page.get_by_role('region',name='Leave requests')).to_contain_text('new decision required')
   assert len(w.called('leave_move'))==1 and w.records[0]['status']=='pending'
   passed('changing booked dates asks for confirmation, revalidates and returns to pending approval')
   cal=page.get_by_role('region',name='Company availability',exact=True);await expect(cal.get_by_role('table')).to_have_count(8)
   snap=await cal.aria_snapshot();assert not re.search(r'sick|parental|ZZ planned trip|diagnos',snap,re.I)
   await expect(cal.get_by_role('cell',name=re.compile(r'ZZ Report,.*Away AM'))).to_be_visible()
   await cal.get_by_role('button',name='Next Week',exact=True).click();await expect(cal.get_by_role('heading',name=re.compile('Eight Weeks'))).to_contain_text(uk((TODAY-dt.timedelta(days=TODAY.weekday())+dt.timedelta(days=7)).isoformat()))
   await cal.get_by_role('button',name='Today',exact=True).click()
   passed('eight-week company calendar shares only discreet availability/halves and cover; navigation works')
   mgr=page.get_by_role('region',name='Record leave on behalf',exact=True);await mgr.get_by_role('combobox',name='Person',exact=True).click();await page.get_by_role('option',name='ZZ Report',exact=True).click()
   await mgr.get_by_role('combobox',name='Leave Type',exact=True).click();await page.get_by_role('option',name='Sick',exact=True).click();await mgr.get_by_label('Record From',exact=True).fill(TODAY.isoformat());await mgr.get_by_label('Record To',exact=True).fill(TODAY.isoformat());await mgr.get_by_role('button',name='Confirm And Record',exact=True).click()
   await page.get_by_text('Recently Recorded By You',exact=True).click();await expect(mgr).to_contain_text('Sick');assert w.reports[0]['kind']=='sickness' and w.called('leave_book')[-1]['_note']==''
   passed('line-manager on-behalf sickness records known dates with no diagnosis or message')
   await page.screenshot(path=str(OUT/f'employee-{W}.png'));assert await page.evaluate('document.documentElement.scrollWidth<=window.innerWidth+1')
   # Existing actionable approval inbox uses native day charge, not hour relabelling.
   await page.goto(f'{B}/t/{T}/approvals',wait_until='domcontentloaded');item=page.get_by_role('article',name='Leave request from ZZ Report',exact=True);await expect(item).to_contain_text('4 days · Annual');await item.get_by_role('button',name='Approve',exact=True).click();await expect(item).to_have_count(0)
   passed('manager approval inbox shows day charge and approves through the existing decision action')
   await ctx.close(); w=World('owner_admin');ctx=await isolated_context(b,viewport={'width':W,'height':1800});await ctx.route('**/*',w.handle);page=await ctx.new_page();page.on('dialog',lambda d:asyncio.create_task(d.accept()))
   await page.goto(f'{B}/t/{T}/people/me?section=leave',wait_until='domcontentloaded');sec=page.get_by_role('region',name='Leave policy and documents',exact=True);await expect(sec.get_by_role('textbox',name='Policy Wording',exact=True)).to_be_visible()
   await sec.get_by_label('Policy Title',exact=True).fill('ZZ Leave Policy');await sec.get_by_role('textbox',name='Policy Wording',exact=True).fill('ZZ policy wording. Statutory rights preserved. No invented pay rules.');await sec.get_by_role('button',name='Save Policy Draft',exact=True).click();await expect(sec.get_by_role('heading',name=re.compile('Draft · Version 1'))).to_be_visible();assert not w.called('release_leave_policy_doc')
   await page.reload();sec=page.get_by_role('region',name='Leave policy and documents',exact=True);await expect(sec.get_by_role('textbox',name='Policy Wording',exact=True)).to_have_value(w.docs[0]['body'])
   async with page.expect_download() as d:await sec.get_by_role('button',name='Download Draft Policy',exact=True).click()
   download=await d.value;await download.save_as(str(OUT/f'policy-generated-{W}.pdf'));data=(OUT/f'policy-generated-{W}.pdf').read_bytes();assert data.startswith(b'%PDF-')
   passed('Owner/Admin edits and saves a policy draft, reloads it and downloads a real PDF without releasing it')
   await sec.get_by_label('Upload Policy PDF',exact=True).set_input_files({'name':'ZZ existing policy.pdf','mimeType':'application/pdf','buffer':data});await expect(sec).to_contain_text('Draft PDF: ZZ existing policy.pdf')
   async with page.expect_download() as d:await sec.get_by_role('button',name='Download Draft Policy',exact=True).click()
   await (await d.value).save_as(str(OUT/f'policy-uploaded-{W}.pdf'));assert (OUT/f'policy-uploaded-{W}.pdf').read_bytes()==data
   passed('private PDF upload and download preserve exact bytes and tenant folder; no release happens on upload')
   await sec.get_by_label('Replace Policy PDF',exact=True).set_input_files({'name':'ZZ replacement policy.pdf','mimeType':'application/pdf','buffer':data})
   await expect(sec).to_contain_text('Draft PDF: ZZ replacement policy.pdf');assert len(w.files)==2 and len(w.called('set_leave_policy_pdf'))==2 and not w.called('release_leave_policy_doc')
   await sec.get_by_role('button',name='Release To Staff',exact=True).click();await expect(sec.get_by_text(re.compile('Current Staff Policy · Version 1'))).to_be_visible();assert len(w.called('release_leave_policy_doc'))==1
   passed('replacement uses a new private file and only explicit confirmed release makes a policy current')
   await page.screenshot(path=str(OUT/f'owner-{W}.png'));assert not w.refused and not w.forwarded;assert not errors,errors
  except Exception:
   print('FAILED at',page.url);print(await page.locator('body').aria_snapshot());await page.screenshot(path=str(OUT/f'failure-{W}.png'));raise
  await b.close();print(f'{OK} leave checks passed at {W}; all data and writes were isolated fixtures',flush=True)
if __name__=='__main__':asyncio.run(main())
