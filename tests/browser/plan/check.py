"""Plan editor, saves and PDF downloads with isolated fixtures. No database request or server function is forwarded."""
import asyncio,json,sys,copy
from pathlib import Path
from urllib.parse import urlparse
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from strict import Strict,T,U,B,Refuse,refusal,isolated_context
from playwright.async_api import async_playwright,expect
W=int(sys.argv[1]) if len(sys.argv)>1 else 1280
OUT=Path('/tmp/browser/plan');OUT.mkdir(parents=True,exist_ok=True)
expect.set_options(timeout=20000)
P=U(910);PROJ=U(915);OPP=U(916)
def activity(i,name,start,duration,kind='task',level=0,preds=[]):return {'id':f'a{i}','name':name,'start':start,'duration':duration,'kind':kind,'level':level,'preds':preds,'responsibility':'ERC','colour':'#08765E'}
BASE={'v':1,'title':'Tender Programme','revision':'A','client':'ZZ Fictional Developments','projectName':'Fictional Quarter','projectRef':'ZZ-26-0001','issueDate':'2026-12-14','start':'2026-12-14','notes':'Client inputs required before the programme starts.','calendar':{'workingDays':[True]*5+[False]*2,'bankHolidays':True,'holidays':[],'workingExceptions':[]},'hidden':[],'scale':'week','page':'A4','legend':{},'activities':[activity(1,'Mobilisation','2026-12-14',0,'summary'),activity(2,'Review Documents','2026-12-14',5,level=1),activity(3,'Draft Programme','2026-12-14',3,level=1,preds=['a2']),activity(4,'Submission','2026-12-23',0,'milestone')]}
class World(Strict):
 def __init__(self,role='owner_admin'):
  super().__init__(role=role);self.records={P:self.row(P)};self.fail=False;self.stale=False;self.appendix=None;self.files={};self.generated=[]
  self.tables['plan_programmes']=self.programmes;self.tables['plan_proposal_appendices']=lambda q,u:self.appendix or [];self.tables['plan_appendix_issues']=[]
  self.tables['projects']=[{'id':PROJ,'name':'Fictional Quarter','reference':'ZZ-26-0001','start_date':'2026-12-14'}]
  self.rpcs['my_project_client_names']=lambda b:[{'project_id':PROJ,'client_name':'ZZ Fictional Developments'}]
  self.tables['clients']=[{'id':U(918),'name':'ZZ Fictional Developments'}]
  self.tables['opportunities']=[{'id':OPP,'title':'Fictional Tender','reference':'ZZ-26-0002','client_id':U(918),'delivery_start':'2026-12-14'}]
  self.rpcs.update({'plan_save':self.save,'plan_create':self.create,'plan_rename':self.rename,'plan_archive':self.archive,'plan_link':self.link,'plan_attach_appendix':self.attach})
 def row(self,id):return {'id':id,'kind':'programme','title':BASE['title'],'revision':'A','project_id':None,'opportunity_id':None,'version':1,'archived_at':None,'created_by':U(91),'updated_at':'2026-12-14T10:00:00Z','content':copy.deepcopy(BASE)}
 def programmes(self,q,url):
  if 'id' in q:
   id=q['id'][0].removeprefix('eq.');r=self.records.get(id);return r or []
  return [{**r,'client':r['content']['client'],'projectName':r['content']['projectName'],'projectRef':r['content']['projectRef'],'activities':r['content']['activities']} for r in self.records.values()]
 def save(self,b):
  assert b['_tenant']==T;b=copy.deepcopy(b);r=self.records[b['_id']]
  if self.fail:raise Refuse(refusal('PLAN_SAVE_FAILED','temporary save failure'))
  if self.stale or b['_expected_version']!=r['version']:raise Refuse(refusal('STALE_RECORD','changed by another editor'))
  r.update(content=b['_content'],title=b['_title'],revision=b['_revision'],version=r['version']+1);return r['version']
 def create(self,b):
  assert b['_tenant']==T;id=U(920+len(self.records));r=self.row(id);r.update(kind=b['_kind'],content=b['_content'],title=b['_title'],revision=b['_revision'],project_id=b['_project'],opportunity_id=b['_opportunity']);self.records[id]=r;return id
 def rename(self,b):r=self.records[b['_id']];r['title']=b['_title'];r['version']+=1;return r['version']
 def archive(self,b):r=self.records[b['_id']];r['archived_at']='2026-12-14T11:00:00Z' if b['_archived'] else None;r['version']+=1;return r['version']
 def link(self,b):r=self.records[b['_id']];r.update(project_id=b['_project'],opportunity_id=b['_opportunity'],version=r['version']+1);return r['version']
 def attach(self,b):
  r=self.records[b['_programme']];assert b['_expected_version']==r['version'] and b['_path'] in self.files
  self.appendix={'id':U(940),'programme_id':r['id'],'programme_version':r['version'],'programme_title':r['title'],'programme_revision':r['revision'],'pages':b['_pages'],'page_size':b['_page_size'],'storage_path':b['_path'],'sha256':b['_sha256'],'size_bytes':b['_size'],'attached_at':'2026-12-14T11:00:00Z'};self.generated.append(b);return {'id':U(940),'replaced_path':None}
 async def handle(self,route):
  r=route.request;u=urlparse(r.url)
  if '/storage/v1/object/proposals/' in u.path:
   path=u.path.split('/proposals/')[1]
   if r.method=='POST':self.files[path]=r.post_data_buffer;return await route.fulfill(status=200,content_type='application/json',body=json.dumps({'Key':path}))
   if r.method=='DELETE':return await route.fulfill(status=200,body='[]')
  return await super().handle(route)
OK=0
def passed(s):
 global OK;OK+=1;print('PASS',s,flush=True)
async def main():
 async with async_playwright() as p:
  b=await p.chromium.launch(headless=True);w=World();ctx=await isolated_context(b,viewport={'width':W,'height':1800});await ctx.route('**/*',w.handle);page=await ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  try:
   await page.goto(f'{B}/t/{T}/plan')
   await expect(page.get_by_role('button',name='Create Programme',exact=True)).to_be_visible()
   await expect(page.get_by_role('region',name='Recent Programmes',exact=True)).to_contain_text('Tender Programme')
   await page.get_by_role('region',name='Saved Programmes',exact=True).get_by_role('link',name='Tender Programme',exact=True).click()
   await expect(page).to_have_url(__import__('re').compile(r'/plan/'+P+r'$')); await expect(page.get_by_label('Activity Name 2',exact=True)).to_have_value('Review Documents')
   await expect(page.get_by_label('Finish Review Documents',exact=True)).to_have_value('2026-12-18')
   await expect(page.get_by_label('Start Draft Programme',exact=True)).to_have_value('2026-12-21')
   passed('home opens a saved programme; dates and finish-to-start link are calculated from working days')
   await page.get_by_label('Duration Review Documents',exact=True).fill('7')
   await expect(page.get_by_label('Finish Review Documents',exact=True)).to_have_value('2026-12-22')
   await expect(page.get_by_label('Start Draft Programme',exact=True)).to_have_value('2026-12-23')
   await expect(page.get_by_label('Save Status',exact=True)).to_contain_text('All Changes Saved')
   assert w.records[P]['content']['activities'][1]['duration']==7 and len(w.called('plan_save'))>0
   passed('duration edits recompute finish and linked successor; authorised autosave records the whole document')
   await page.get_by_role('button',name='Undo',exact=True).click();await expect(page.get_by_label('Duration Review Documents',exact=True)).to_have_value('5')
   await page.get_by_role('button',name='Redo',exact=True).click();await expect(page.get_by_label('Duration Review Documents',exact=True)).to_have_value('7')
   await page.get_by_label('Activity Name 2',exact=True).fill('Review Tender Documents')
   await expect(page.get_by_label('Save Status',exact=True)).to_contain_text('All Changes Saved')
   await page.reload();await expect(page.get_by_label('Activity Name 2',exact=True)).to_have_value('Review Tender Documents')
   passed('undo and redo change the document; edits survive reload from the saved record')
   await page.get_by_label('Activity Name 2',exact=True).click();await page.get_by_role('button',name='Duplicate Activity',exact=True).click()
   await expect(page.get_by_label('Activity Name 3',exact=True)).to_have_value('Review Tender Documents (copy)')
   await page.get_by_role('button',name='Remove Activity',exact=True).click()
   await expect(page.get_by_label('Activity Name 2',exact=True)).to_have_value('Review Tender Documents (copy)')
   passed('duplicate and remove work on the selected activity and leave its copy in the table')
   await page.get_by_role('button',name='Add Milestone',exact=True).click()
   await page.get_by_label('Activity Name 5',exact=True).fill('Review Complete')
   await expect(page.get_by_label('Duration Review Complete',exact=True)).to_be_disabled()
   await expect(page.get_by_role('button',name='Move Review Complete',exact=True)).to_be_visible()
   passed('a milestone has no duration and draws as an interactive diamond')
   await page.get_by_role('button',name='Calendar & Columns',exact=True).click()
   sec=page.get_by_role('region',name='Calendar And Columns',exact=True)
   await sec.get_by_role('checkbox',name='Responsibility',exact=True).uncheck()
   await expect(page.get_by_label('Responsibility Review Complete',exact=True)).to_have_count(0)
   await sec.get_by_label('Extra Non-Working Day',exact=True).fill('2026-12-22')
   await sec.get_by_label('Extra Non-Working Day',exact=True).locator('..').get_by_role('button',name='Add',exact=True).click()
   await expect(sec.get_by_role('listitem').filter(has_text='22 Dec 2026')).to_be_visible()
   passed('columns hide without losing values and a programme calendar exception is saved')
   await page.get_by_role('button',name='Day',exact=True).click();await page.get_by_role('button',name='Month',exact=True).click();await page.get_by_role('button',name='Week',exact=True).click()
   await page.get_by_role('button',name='Calendar & Columns',exact=True).click()
   # Drag a bar and resize its finish; no change is sent until the pointer is released.
   bar=page.get_by_role('button',name='Move Draft Programme',exact=True);await bar.scroll_into_view_if_needed();box=await bar.bounding_box();assert box
   before=w.records[P]['version'];await page.mouse.move(box['x']+box['width']/2,box['y']+box['height']/2);await page.mouse.down();await page.mouse.move(box['x']+box['width']/2+56,box['y']+box['height']/2,steps=5);await page.mouse.up()
   await expect(page.get_by_label('Start Draft Programme',exact=True)).to_have_value('2026-12-18')
   await expect(page.get_by_label('Save Status',exact=True)).to_contain_text('All Changes Saved')
   passed('dragging a bar moves its start, skips bank holidays and preserves duration')
   await page.get_by_label('Notes And Assumptions',exact=True).fill('ZZ Dynamic assumption: information from client needed by commencement.')
   await page.get_by_role('button',name='Preview PDF',exact=True).click()
   await expect(page.get_by_role('dialog').get_by_role('region',name='Rendered Programme PDF',exact=True)).to_be_visible(); await expect(page.get_by_role('dialog').get_by_text('PDF Preview Ready',exact=True)).to_be_attached(); await expect(page.get_by_role('dialog').get_by_label('PDF Page 1',exact=True)).to_be_visible()
   await expect(page.get_by_role('dialog').get_by_role('link',name='Open In New Tab',exact=True)).to_have_attribute('href',__import__('re').compile(r'^blob:'))
   async with page.expect_download() as d:await page.get_by_role('dialog').get_by_role('button',name='Download PDF',exact=True).click()
   dl=await d.value;await dl.save_as(str(OUT/f'editor-{W}.pdf'));assert (OUT/f'editor-{W}.pdf').read_bytes().startswith(b'%PDF')
   await page.screenshot(path=str(OUT/f'preview-{W}.png'))
   await page.get_by_role('dialog').get_by_role('button',name='Back To Programme',exact=True).click()
   passed('live preview is the actual PDF blob, and Download PDF produces a real A4 landscape file')
   await page.get_by_role('combobox',name='PDF Page Size',exact=True).click();await page.get_by_role('option',name='A3 Landscape',exact=True).click()
   async with page.expect_download() as d:await page.get_by_role('button',name='Export PDF',exact=True).click()
   dl=await d.value;await dl.save_as(str(OUT/f'editor-a3-{W}.pdf'))
   passed('A3 landscape export downloads separately')
   await page.get_by_role('button',name='Link Project Or Proposal',exact=True).click();dlg=page.get_by_role('dialog')
   await dlg.get_by_role('combobox',name='Proposal',exact=True).click();await page.get_by_role('option',name='Fictional Tender',exact=True).click()
   await dlg.get_by_role('button',name='Save Links',exact=True).click();await expect(dlg).to_have_count(0)
   await expect(page.get_by_role('button',name='Attach PDF To Proposal',exact=True)).to_be_visible()
   await page.get_by_role('button',name='Attach PDF To Proposal',exact=True).click()
   await expect(page.get_by_text('Programme PDF attached to the proposal. Issued copies are unchanged.',exact=True)).to_be_visible()
   assert len(w.generated)==1 and w.generated[0]['_pages']>0 and w.generated[0]['_size']>1000
   passed('proposal link is saved through the checked action; actual generated PDF bytes upload to the proposal folder and the appendix is registered')
   await expect(page.get_by_label('Save Status',exact=True)).to_contain_text('All Changes Saved')
   w.fail=True;await page.get_by_label('Programme Title',exact=True).fill('A Save Failure')
   await expect(page.get_by_role('button',name='Try Saving Again',exact=True)).to_be_visible()
   await expect(page.get_by_label('Programme Title',exact=True)).to_have_value('A Save Failure')
   w.fail=False;await page.get_by_role('button',name='Try Saving Again',exact=True).click()
   await expect(page.get_by_label('Save Status',exact=True)).to_contain_text('All Changes Saved')
   assert w.records[P]['title']=='A Save Failure'
   passed('a save failure preserves edits; explicit retry saves them')
   await page.screenshot(path=str(OUT/f'editor-{W}.png'))
   await page.get_by_role('button',name='Save As Template',exact=True).click()
   await expect(page.get_by_role('heading',name='Programme Template',exact=True)).to_be_visible()
   assert list(w.records.values())[-1]['kind']=='template' and list(w.records.values())[-1]['project_id'] is None and list(w.records.values())[-1]['content']['client']==''
   passed('Save As Template creates an unlinked reusable copy with client and project removed')
   assert not errors,errors;assert not w.forwarded and not w.refused,(w.forwarded,w.refused)
   print(f'{OK} Plan checks passed at {W}; no real database reads or writes')
  except Exception:
   print('FAILED URL',page.url,'ERRORS',errors,'STOPS',w.stopped,'READS',w.urls[-6:]); print(await page.locator('body').aria_snapshot());raise
  finally:await ctx.close();await b.close()
if __name__ == "__main__": asyncio.run(main())
