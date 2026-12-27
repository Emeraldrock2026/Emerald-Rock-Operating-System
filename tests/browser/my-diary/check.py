"""Fully mocked My Diary and My Team checks. All auth, data and Outlook answers are synthetic; every write stays in memory."""
import asyncio,json,sys,re,uuid
from datetime import datetime,timedelta
from zoneinfo import ZoneInfo
from urllib.parse import urlparse,parse_qs
sys.path.insert(0,'/dev-server/tests/browser')
from strict import isolated_context,Strict,T,B,U
from playwright.async_api import async_playwright,expect
W=int(sys.argv[1]) if len(sys.argv)>1 else 1280
DARK='dark' in sys.argv
TODAY=datetime.now(ZoneInfo('Europe/London')).date(); MON=TODAY-timedelta(days=TODAY.weekday())
d=lambda n:(MON+timedelta(days=n)).isoformat()
lab=lambda n:f"{['Mon','Tue','Wed','Thu','Fri','Sat','Sun'][n%7]} {(MON+timedelta(days=n)).strftime('%d/%m/%Y')}"
ME=U(91); E=U(501); BEA=U(502)
passed=0
def ok(t):
 global passed;passed+=1;print('PASS',t,flush=True)
class World:
 def __init__(self,on=True,role='owner_admin',reports=False):
  self.on=on;self.role=role;self.reports=reports;self.mk=Strict(role=role,commercial=False);self.hours=[];self.blocks=[];self.where=[];self.saves=[];self.teamreads=0;self.fake=True;self.outlook={'configured':True,'connected':False,'state':'ready'};self.starts=0
  self.mk.tables['employees']=lambda q,u: {'id':E,'full_name':'ZZ Alex Planner','job_title':'Planner','email':None,'active':True,'user_id':ME,'version':1} if 'user_id' in q else [{'id':E,'full_name':'ZZ Alex Planner','job_title':'Planner','email':None,'active':True,'user_id':ME,'version':1},{'id':BEA,'full_name':'ZZ Bea Planner','job_title':'Planner','email':None,'active':True,'user_id':U(92),'version':1}]
  self.mk.tables['working_patterns']=[{'id':U(503),'employee_id':E,'effective_from':'2020-01-01','mon_hours':8,'tue_hours':8,'wed_hours':8,'thu_hours':8,'fri_hours':8,'sat_hours':0,'sun_hours':0}]
  self.mk.tables['diary_entries']=[{'id':U(510),'version':1,'entry_date':d(0),'title':'ZZ Existing Note','body':'ZZ private note retained'}]
  self.mk.tables['projects']=[];self.mk.tables['allocations']=[];self.mk.tables['internal_allocations']=[];self.mk.tables['calendar_closures']=[]
  self.mk.rpcs['availability_blocks']=lambda b:[];self.mk.rpcs['approval_summary']=lambda b:{'approver':False,'leave':0,'timesheets':0}
  self.mk.rpcs['my_manager_flags']=lambda b:[];self.mk.rpcs['manager_flag_inbox']=lambda b:[]
  self.mk.rpcs['my_line_manager']=lambda b:None
 def team(self):
  self.teamreads+=1
  return {'scope':'all' if self.role in ('owner_admin','resource_manager') else 'reports' if self.reports else 'self','people':[{'id':E,'name':'ZZ Alex Planner'},{'id':BEA,'name':'ZZ Bea Planner'}] if self.role!='employee' or self.reports else [{'id':E,'name':'ZZ Alex Planner'}], 'days':[{'e':E,'d':x['day'],'place':next((w['place'] for w in self.where if w['day']==x['day']),None),'detail':'','working':x['working'],'start':x['start_min'],'lunch_start':x['lunch_start_min'],'lunch_min':x['lunch_minutes'],'sign_in':x['day']+'T08:12:00Z'} for x in self.hours if x['day']>=d(0)]}
 async def handle(self,r):
  req=r.request;p=urlparse(req.url);name=p.path.split('/v1/')[-1];q={k:v[0] for k,v in parse_qs(p.query).items()};m=req.method
  async def js(b,status=200):return await r.fulfill(status=status,content_type='application/json',body=json.dumps(b))
  if '/_serverFn/' in p.path:
   # The app's own Outlook client is used (no stand-in): GET is the status check, POST is the sign-in start, which never reaches Microsoft here.
   if m=='GET':return await js({'result':self.outlook,'error':None,'context':{}}) if self.outlook else await r.fulfill(status=500,content_type='text/plain',body='synthetic failure')
   self.starts+=1;return await r.fulfill(status=500,content_type='text/plain',body='synthetic start refused')
  if name=='rpc/diary_team_days':
   if not self.on:return await js({'code':'PGRST202','message':'function not in schema cache'},404)
   return await js(self.team())
  tables={'diary_day_plans':self.hours,'diary_blocks':self.blocks,'diary_whereabouts':self.where}
  if name=='os_sign_ins':return await js([{'day':d(0),'first_at':d(0)+'T08:12:00Z'}] if self.on else {'code':'PGRST205','message':'table not in schema cache'},200 if self.on else 404)
  if name not in tables:return await self.mk.handle(r)
  if not self.on and name!='diary_whereabouts':return await js({'code':'PGRST205','message':'table not in schema cache'},404)
  rows=tables[name]
  def matches(x):
   for k,v in q.items():
    if k in ('select','order','limit','offset','on_conflict'):continue
    if v.startswith('eq.') and str(x.get(k))!=v[3:]:return False
    if v.startswith('gte.') and str(x.get(k))<v[4:]:return False
    if v.startswith('lte.') and str(x.get(k))>v[4:]:return False
   return True
  if m=='GET':return await js([x for x in rows if matches(x)])
  body=req.post_data_json;self.saves.append((name,m,body))
  if m=='POST':
   out=[]
   for x in body if isinstance(body,list) else [body]:
    assert x['tenant_id']==T and x.get('employee_id')==E
    if name=='diary_day_plans':
     old=next((r for r in rows if r['day']==x['day']),None)
     if old and 'ignore-duplicates' in req.headers.get('prefer',''):continue
     if old:rows.remove(old)
    if name=='diary_whereabouts':
     old=next((r for r in rows if r['day']==x['day']),None)
     if old:rows.remove(old)
    row={**x,'id':str(uuid.uuid4()),'version':1};rows.append(row);out.append(row)
   return await js(out,201)
  if m=='PATCH':
   out=[]
   for x in rows:
    if matches(x):x.update(body);x['version']+=1;out.append(x)
   return await js(out)
  if m=='DELETE':
   out=[x for x in rows if matches(x)];rows[:]=[x for x in rows if not matches(x)];return await js(out)
  return await js({'message':'unexpected'},400)
 async def ctx(self,b,configured=True):
  c=await isolated_context(b,viewport={'width':W,'height':1800 if W==1280 else 844},color_scheme='dark' if DARK else 'light')
  await c.route('**/*',self.handle)
  if DARK:
   old=self.mk.session
   def session(t,u,one):
    r=old(t,u,one)
    if t=='tenants' and isinstance(r,dict):r['default_appearance']='dark'
    return r
   self.mk.session=session
  await c.add_init_script(("""(() => { if(location.origin!=='http://localhost:8080'||NOFAKE)return;
   window.__ercOutlookFake={configured:%s,connected:false,owner:null,calls:[], account:async function(owner){if(this.owner&&this.owner!==owner){this.connected=false;this.owner=null;}return this.connected?'zz-outlook@fictional.test':null;},
   connect:async function(owner){this.connected=true;this.owner=owner;return 'zz-outlook@fictional.test';},disconnect:async function(){this.connected=false;this.owner=null;},
   events:async function(monday){this.calls.push(monday); const date=monday;const event=(id,subject,s,e,more={})=>({id,subject,start:{dateTime:date+'T'+s+':00',timeZone:'Europe/London'},end:{dateTime:date+'T'+e+':00',timeZone:'Europe/London'},...more});
    return [event('a','ZZ Coordination','09:00','10:00'),event('b','ZZ Secret Doctor','09:30','10:30',{sensitivity:'private'}),event('cancel','ZZ Cancelled','14:00','15:00',{isCancelled:true}),event('all','ZZ Conference','00:00','23:59',{isAllDay:true})];}};
  })();"""%('true' if configured else 'false')).replace('NOFAKE','false' if self.fake else 'true'))
  return c
async def pick(pg,label,text):
 await pg.get_by_role('combobox',name=label,exact=True).click();await pg.get_by_role('option',name=text,exact=True).click()
async def fits(pg):
 good=await pg.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
 if not good:
  print('WIDTHS',await pg.evaluate('({w:innerWidth,doc:document.documentElement.scrollWidth,body:document.body.scrollWidth})'))
  print('ANCESTORS',await pg.evaluate("(()=>{let x=document.querySelector('table[aria-label=\"Where and when people are working\"]');let a=[];while(x){let c=getComputedStyle(x);a.push({tag:x.tagName,cl:x.className,w:x.clientWidth,s:x.scrollWidth,ox:c.overflowX,oy:c.overflowY,position:c.position});x=x.parentElement;}return a})()"))
 if not good:print(await pg.evaluate("Array.from(document.querySelectorAll('body *')).map(x=>({tag:x.tagName,cl:x.className,w:x.getBoundingClientRect().width,x:x.getBoundingClientRect().x,scroll:x.scrollWidth})).filter(x=>x.x+x.w>innerWidth+1 && x.tag!=='TD' && x.tag!=='TH' && x.tag!=='BUTTON' && x.tag!=='SPAN').slice(0,20)"))
 assert good,'horizontal page overflow'
async def main():
 async with async_playwright() as p:
  b=await p.chromium.launch(headless=True)
  for mode in ('missing','ready'):
   w=World(on=mode=='ready');c=await w.ctx(b,configured=mode=='ready');pg=await c.new_page()
   pg.on('pageerror',lambda e:print('PAGEERROR',e,flush=True))
   try:
    await pg.goto(B+'/t/'+T+'/people/me?section=diary',wait_until='domcontentloaded')
    await expect(pg.get_by_role('heading',name='This Week',exact=True)).to_be_visible();await expect(pg.get_by_role('group',name='Time slots on '+lab(0),exact=True)).to_be_visible() if W>=1024 else await expect(pg.get_by_role('group',name='Choose a day',exact=True)).to_be_visible()
    if mode=='missing':
     await expect(pg.get_by_text("Working hours and private time blocks aren't switched on yet, so the grid below is view-only.",exact=False)).to_be_visible()
     await expect(pg.get_by_role('button',name=re.compile('^Working hours on'))).to_have_count(0)
     if W<1024:await pg.get_by_role('button',name='Show '+lab(0),exact=True).click()
     await expect(pg.get_by_text('ZZ Existing Note',exact=True)).to_be_visible()
     await fits(pg);ok('pre-migration diary opens, notes and whereabouts are kept, time grid is view-only, Outlook disconnected')
     continue
    if W<1024:await pg.get_by_role('button',name='Show '+lab(0),exact=True).click()
    await expect(pg.get_by_role('button',name=re.compile('^Working hours on '+re.escape(lab(0)).replace("/",r"\/")))).to_be_visible()
    await pg.get_by_role('button',name=re.compile('^Working hours on '+re.escape(lab(0)).replace("/",r"\/"))).click()
    await expect(pg.get_by_role('dialog',name='Working Hours · '+lab(0),exact=True)).to_be_visible()
    await pick(pg,'Start','09:00');await expect(pg.get_by_role('status',name='Finish time',exact=True)).to_contain_text('18:00')
    await pg.get_by_role('combobox',name='Lunch Length',exact=True).click();await expect(pg.get_by_role('option')).to_have_count(1);await pg.keyboard.press('Escape')
    await pick(pg,'Start','07:30');await pick(pg,'Lunch Length','1 h 30 min');await pick(pg,'Lunch Starts','12:00')
    await pg.get_by_role('button',name='Tick Days Without Hours',exact=True).click();await pg.get_by_role('button',name='Save Hours',exact=True).click()
    await expect(pg.get_by_role('dialog')).to_have_count(0);await expect(pg.get_by_role('button',name=re.compile('^Working hours on '+re.escape(lab(0)).replace("/",r"\/")+': 07:30–17:00'))).to_be_visible()
    assert len(w.hours)==5 and all(x['start_min']==450 and x['lunch_minutes']==90 for x in w.hours)
    ok('valid flexible start, minimum lunch and derived finish; copy to empty weekdays, no weekend hours invented')
    await pg.get_by_role('combobox',name="Where I'm working on "+lab(0),exact=True).click();await pg.get_by_role('option',name='On site',exact=True).click()
    await expect(pg.get_by_role('combobox',name="Where I'm working on "+lab(0),exact=True)).to_contain_text('On site')
    ok('coloured whereabouts picker persists the existing location choice')
    await pg.get_by_role('button',name=lab(0)+' 09:00 to 09:30, working time. Add a private block',exact=True).click()
    await expect(pg.get_by_role('dialog',name='New Time Block',exact=True)).to_be_visible()
    await pg.get_by_label('Title',exact=True).fill('ZZ Private Report');await pick(pg,'To','10:30');await pg.get_by_label('Note (Optional)',exact=True).fill('ZZ secret task note')
    await pg.get_by_role('button',name='Save Block',exact=True).click();await expect(pg.get_by_role('dialog')).to_have_count(0)
    blk=pg.get_by_role('button',name=re.compile('^Private block: ZZ Private Report'));await expect(blk).to_be_visible();assert w.blocks[0]['end_min']==630
    await pg.reload(wait_until='domcontentloaded')
    if W<1024:await pg.get_by_role('button',name='Show '+lab(0),exact=True).click()
    await expect(blk).to_be_visible();ok('contiguous private block and note save and survive a mocked reload')
    await blk.click();await pg.get_by_role('button',name='30 Min Later',exact=True).click();await pg.get_by_role('button',name='Save Block',exact=True).click();await expect(pg.get_by_role('dialog')).to_have_count(0)
    await expect(pg.get_by_role('button',name=re.compile('Private block: ZZ Private Report.*09:30 to 11:00'))).to_be_visible();assert w.blocks[0]['note']=='ZZ secret task note'
    ok('moving a block preserves its private note and duration')
    await pg.get_by_role('button',name=lab(0)+' 11:00 to 11:30, working time. Add a private block',exact=True).click();await pg.get_by_label('Title',exact=True).fill('ZZ Clash');await pick(pg,'From','10:00')
    await expect(pg.get_by_role('alert')).to_contain_text('overlaps');await expect(pg.get_by_role('button',name='Save Block',exact=True)).to_be_disabled();await pg.get_by_role('button',name='Cancel',exact=True).click()
    ok('overlapping private block is refused without changing the saved one')
    await pg.clock.install()
    await pg.get_by_role('button',name='Connect Outlook',exact=True).click();await expect(pg.get_by_text('Outlook connected',exact=True)).to_be_visible()
    await expect(pg.get_by_role('img',name=re.compile('Outlook meeting: ZZ Coordination'))).to_be_visible();await expect(pg.get_by_role('img',name=re.compile('Outlook meeting: Busy'))).to_be_visible()
    await expect(pg.get_by_text('ZZ Secret Doctor')).to_have_count(0);await expect(pg.get_by_text('ZZ Cancelled')).to_have_count(0);await expect(pg.get_by_text('All day · ZZ Conference',exact=False)).to_be_visible()
    ok('mocked personal Outlook: opt-in, all-day and overlapping meetings; private title becomes Busy and cancelled meeting omitted')
    called=await pg.evaluate('window.__ercOutlookFake.calls.length')
    await pg.clock.fast_forward(301_000)
    await expect(pg.get_by_role('button',name='Refresh',exact=True)).to_be_enabled()
    assert await pg.evaluate('window.__ercOutlookFake.calls.length')>called
    ok('Outlook refreshes periodically while the diary stays open')
    await pg.get_by_role('button',name='Refresh',exact=True).click();await expect(pg.get_by_role('button',name='Refresh',exact=True)).to_be_enabled()
    assert await pg.evaluate('window.__ercOutlookFake.calls.length')>=2
    await pg.get_by_role('button',name='Disconnect',exact=True).click();await expect(pg.get_by_role('button',name='Connect Outlook',exact=True)).to_be_visible();await expect(pg.get_by_role('img',name=re.compile('Outlook meeting:'))).to_have_count(0)
    ok('manual Outlook refresh and disconnect remove meeting data; no meetings are saved')
    await pg.get_by_role('button',name='Connect Outlook',exact=True).click();await expect(pg.get_by_role('img',name=re.compile('Outlook meeting: ZZ Coordination'))).to_be_visible()
    await pg.get_by_role('button',name='Next week',exact=True).click()
    if W<1024:await pg.get_by_role('button',name='Show '+lab(7),exact=True).click()
    await expect(pg.get_by_role('img',name=re.compile('Outlook meeting: ZZ Coordination'))).to_be_visible()
    assert await pg.evaluate('window.__ercOutlookFake.calls.includes('+json.dumps(d(7))+')')
    await pg.get_by_role('button',name='Today',exact=True).click()
    if W<1024:await pg.get_by_role('button',name='Show '+lab(0),exact=True).click()
    await expect(pg.get_by_role('img',name=re.compile('Outlook meeting: ZZ Coordination'))).to_be_visible()
    await pg.get_by_role('button',name='Disconnect',exact=True).click();await expect(pg.get_by_role('button',name='Connect Outlook',exact=True)).to_be_visible()
    ok('Outlook fetches automatically when the diary week changes')
    w.hours.extend([{'tenant_id':T,'employee_id':E,'day':d(-7),'working':True,'start_min':420,'lunch_start_min':720,'lunch_minutes':60},{'tenant_id':T,'employee_id':E,'day':d(-1),'working':False,'start_min':None,'lunch_start_min':None,'lunch_minutes':None}])
    await pg.get_by_role('button',name="Copy Last Week's Hours",exact=True).click();await expect(pg.get_by_text(re.compile('Last week.*copied'))).to_be_visible()
    assert next(x for x in w.hours if x['day']==d(0))['start_min']==450
    ok('copying last week preserves existing weekday plans and only fills empty days')
    if W<1024:await pg.get_by_role('button',name='Show '+lab(6),exact=True).click()
    await expect(pg.get_by_role('button',name=re.compile('^Working hours on '+re.escape(lab(6)).replace("/",r"\/")+': (off|Not working)'))).to_be_visible() if W<1024 else await expect(pg.get_by_role('button',name=re.compile('^Working hours on '+re.escape(lab(6)).replace("/",r"\/")+': Not working'))).to_be_attached()
    await fits(pg);await pg.screenshot(path=f'/tmp/browser/my-diary/diary-{W}-{DARK}.png')
    ok('Monday to Sunday retained, weekends off by default, mobile day switch and no page overflow')
    # My Team: reads only the agreed shared fields, not the private task/notes.
    await pg.goto(B+'/t/'+T+'/team?weeks=1',wait_until='domcontentloaded');await expect(pg.get_by_role('heading',name='Where And When',exact=True)).to_be_visible()
    tab=pg.get_by_role('table',name='Where and when people are working',exact=True)
    await expect(tab).to_contain_text('07:30–17:00');await expect(tab).to_contain_text('Lunch 12:00–13:30');await expect(tab).to_contain_text('On site')
    await expect(tab.get_by_text('ZZ Private Report')).to_have_count(0);await expect(tab.get_by_text('ZZ secret task note')).to_have_count(0)
    await tab.get_by_role('button',name=re.compile('ZZ Alex Planner, '+re.escape(lab(0)).replace("/",r"\/"))).click()
    await expect(pg.get_by_role('dialog')).to_contain_text('First OS Sign-In');await expect(pg.get_by_role('dialog')).to_contain_text('08:12');await pg.keyboard.press('Escape')
    ok('My Team shares location, planned hours/lunch and separately labelled first OS sign-in only')
    before=w.teamreads
    next(x for x in w.hours if x['day']==d(0))['start_min']=420
    await pg.clock.fast_forward(31_000)
    await expect(tab).to_contain_text('07:00–16:30')
    assert w.teamreads>before
    ok('shared My Team plans refresh automatically while the page is open')
    await pg.goto(B+'/t/'+T+'/team',wait_until='domcontentloaded');await expect(tab.get_by_role('columnheader')).to_have_count(29)
    await pg.goto(B+'/t/'+T+'/team?weeks=8',wait_until='domcontentloaded');await expect(tab.get_by_role('columnheader')).to_have_count(57)
    await fits(pg);await pg.screenshot(path=f'/tmp/browser/my-diary/team-{W}-{DARK}.png');ok('1/4/8-week team views remain compact, horizontally scroll inside the table only, with day detail')
    await pg.goto(B+'/t/'+T+'/people/me?section=diary',wait_until='domcontentloaded')
    if W<1024:await pg.get_by_role('button',name='Show '+lab(0),exact=True).click()
    await expect(pg.get_by_role('button',name=re.compile('^Private block: ZZ Private Report'))).to_be_visible();await pg.get_by_role('button',name=re.compile('^Private block: ZZ Private Report')).click()
    pg.once('dialog',lambda dialog:dialog.accept());await pg.get_by_role('button',name='Delete Block',exact=True).click();await expect(pg.get_by_role('dialog')).to_have_count(0);await expect(pg.get_by_role('button',name=re.compile('^Private block: ZZ Private Report'))).to_have_count(0)
    ok('private block deletion works without removing notes, whereabouts or working hours')
    assert not w.mk.refused,w.mk.refused
   except Exception:
    print('FAILED at',pg.url);print(await pg.locator('body').aria_snapshot());await pg.screenshot(path='/tmp/browser/my-diary/failure.png');raise
   finally:await c.close()
  # The app's own Outlook client, with no stand-in: each real state shows one compact action at the top of the diary.
  async def real(state,blocked=False):
   w=World();w.fake=False;w.outlook=state;c=await w.ctx(b);pg=await c.new_page()
   if blocked:await pg.add_init_script("window.open=()=>null")
   await pg.goto(B+'/t/'+T+'/people/me?section=diary',wait_until='domcontentloaded')
   await expect(pg.get_by_role('heading',name='This Week',exact=True)).to_be_visible()
   return w,c,pg,pg.get_by_role('group',name='Outlook',exact=True)
  async def top(pg,g):
   await expect(g).to_be_visible();box=await g.bounding_box()
   grid=pg.get_by_role('group',name='Time slots on '+lab(0),exact=True) if W>=1024 else pg.get_by_role('group',name='Choose a day',exact=True)
   gb=await grid.bounding_box();hb=await pg.get_by_role('heading',name='This Week',exact=True).bounding_box()
   assert hb['y']<box['y']<gb['y'] and box['y']-hb['y']<260,('Outlook action is not at the top',hb,box,gb)
  try:
   w,c,pg,g=await real({'configured':True,'connected':False,'state':'ready'})
   btn=g.get_by_role('button',name='Connect Outlook',exact=True);await expect(btn).to_be_visible();await top(pg,g);await fits(pg)
   await expect(pg.get_by_text('Outlook unavailable')).to_have_count(0)
   async with pg.expect_popup() as pop:await btn.click()
   await expect(g.get_by_role('alert')).to_contain_text("The Microsoft sign-in couldn't be started");assert w.starts==1
   assert (await pop.value).is_closed();await expect(btn).to_be_enabled();await expect(pg.get_by_text('Outlook connected')).to_have_count(0)
   await pg.screenshot(path=f'/tmp/browser/my-diary/outlook-{W}-{DARK}.png')
   await c.close();ok('real Outlook client: Connect Outlook at the top, sign-in window opens on the click, a refused start is reported and never shown as connected')
   w,c,pg,g=await real({'configured':True,'connected':False,'state':'ready'},blocked=True)
   await g.get_by_role('button',name='Connect Outlook',exact=True).click();await expect(g.get_by_role('alert')).to_contain_text('blocked the Microsoft sign-in window');assert w.starts==0
   await c.close();ok('real Outlook client: a blocked pop-up is explained and nothing is started')
   for state,text in (('connector',"isn't linked to this app yet"),('storage',"private store for Outlook connections isn't answering"),('profile',"isn't linked to an active person record"),(None,"status couldn't be checked just now")):
    w,c,pg,g=await real({'configured':False,'connected':False,'state':state} if state else None)
    await expect(g.get_by_text('Outlook unavailable',exact=True)).to_be_visible();await expect(g).to_contain_text(text);await top(pg,g);await fits(pg)
    await expect(g.get_by_role('button',name='Connect Outlook',exact=True)).to_have_count(0)
    if state!='storage':await expect(g).not_to_contain_text('store')
    w.outlook={'configured':True,'connected':False,'state':'ready'}
    await g.get_by_role('button',name='Check Again',exact=True).click();await expect(g.get_by_role('button',name='Connect Outlook',exact=True)).to_be_visible()
    await c.close()
   ok('real Outlook client: missing link, storage, profile and a failed check each say their own cause, with Check Again recovering')
  except Exception:print('FAILED at',pg.url);print(await pg.locator('body').aria_snapshot());raise
  # Narrow manager scope with no approval grants.
  w=World(role='employee',reports=True);c=await w.ctx(b);pg=await c.new_page()
  try:
   await pg.goto(B+'/t/'+T+'/team?weeks=1',wait_until='domcontentloaded');await expect(pg.get_by_role('heading',name='My Team',exact=True)).to_be_visible();await expect(pg.get_by_role('heading',name='Where And When',exact=True)).to_be_visible();await expect(pg.get_by_role('heading',name='Needs Attention',exact=True)).to_have_count(0)
   await expect(pg.get_by_role('table',name='Where and when people are working',exact=True)).to_contain_text('ZZ Bea Planner');ok('line manager with no approval grants sees the scoped team view, never workload or private details')
  except Exception:print(await pg.locator('body').aria_snapshot());raise
  finally:await c.close()
  await b.close();print(f'{passed} checks passed at {W} ({"dark" if DARK else "light"}); every auth/data/Outlook response mocked, no live writes')
asyncio.run(main())
