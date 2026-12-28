"""P1.03 cohesive screens: recruitment and personal tasks. Fully mocked sign-in and every data/file request;
only local app code is loaded, no real service or record is touched. Run with 1280 and 390 widths."""
import asyncio,sys,json,uuid,re
from pathlib import Path
from urllib.parse import urlparse,parse_qs
sys.path.insert(0,'/dev-server/tests/browser')
from strict import Strict,isolated_context,B,T,U
from playwright.async_api import async_playwright,expect
W=int(sys.argv[1]) if len(sys.argv)>1 else 1280
OUT=Path('/tmp/browser/p103');OUT.mkdir(parents=True,exist_ok=True)
ME=U(301);V=U(401);A=U(402);C=U(403);P=U(404)
passed=0
def ok(s):
    global passed
    passed+=1;print('PASS',W,s)
class World:
    def __init__(s,role='owner_admin'):
        s.mk=Strict(role=role,commercial=False);s.tasks=[];s.saves=[];s.files={};s.n=500;s.off=None
        s.d={'vacancies':[],'candidates':[],'applications':[],'events':[],'people':[{'id':ME,'full_name':'ZZ HR Owner'}]}
        s.mk.tables['employees']=lambda q,u: {'id':ME,'full_name':'ZZ HR Owner','job_title':'Planner','email':None,'active':True,'user_id':U(91),'version':1} if 'user_id=eq' in u else [{'id':ME,'full_name':'ZZ HR Owner','job_title':'Planner','email':None,'active':True,'user_id':None,'version':1}]
        s.mk.tables['projects']=[{'id':P,'reference':'ZZ-26-0001','name':'ZZ Depot','status':'active','version':1}]
    def new(s): s.n+=1;return U(s.n)
    async def handle(s,route):
        r=route.request;pu=urlparse(r.url);tail=pu.path.split('/v1/')[-1]
        js=lambda x,status=200:route.fulfill(status=status,content_type='application/json',body=json.dumps(x))
        b={}
        if r.method in ('POST','PATCH','DELETE') and r.post_data and 'application/json' in r.headers.get('content-type',''): b=r.post_data_json
        if tail.startswith('rpc/offboarding_'):
            name=tail[4:];assert b['_tenant']==T
            if name=='offboarding_get':return await js(s.off)
            s.saves.append((name,b))
            if name=='offboarding_start':s.off={'id':U(800),'leaving_on':b['_leaving'],'status':'open','version':1,'items':[{'key':k,'done_at':None,'note':''} for k in ('handover','assets','access','knowledge')]}
            elif name=='offboarding_item':
                for i in s.off['items']:
                    if i['key']==b['_key']:i['done_at']='2026-12-28T20:00:00Z' if b['_done'] else None
                s.off['version']+=1
            elif name=='offboarding_close':s.off['status']=b['_status'];s.off['version']+=1
            else:raise AssertionError(name)
            return await js({'id':U(800)})
        if tail.startswith('rpc/recruitment_'):
            name=tail[4:];assert b['_tenant']==T
            if s.mk.role!='owner_admin': return await js({'code':'P0001','message':'NOT_AUTHORISED'},400)
            if name=='recruitment_overview':return await js(s.d)
            s.saves.append((name,b))
            if name=='recruitment_vacancy_save':
                x=b['_data'];v={'id':V,'reference':'VAC-0001','status':'open','notes':'','owner_employee_id':None,'opens_on':None,'closes_on':None,'salary_min':None,'salary_max':None,'archived_at':None,'version':1,**x}
                v['reference']=x.get('reference') or 'VAC-0001';v['salary_min']=int(x['salary_min']) if x.get('salary_min') else None;v['salary_max']=int(x['salary_max']) if x.get('salary_max') else None
                s.d['vacancies']=[v];return await js({'id':V,'reference':'VAC-0001','version':1})
            if name=='recruitment_application_save':
                x=b['_data'];s.d['candidates']=[{'id':C,'full_name':x['full_name'],'email':x['email'],'phone':x['phone'],'version':1}]
                if b['_id']:
                    a=s.d['applications'][0];a.update({k:v for k,v in x.items() if k not in ('full_name','email','phone')});a['version']+=1
                else:
                    a={'id':A,'vacancy_id':V,'candidate_id':C,'stage':'applied','outcome_reason':'','cv_path':None,'cv_name':None,'retention_review_on':None,'archived_at':None,'hired_employee_id':None,'handed_over_at':None,'version':1,**{k:v for k,v in x.items() if k not in ('full_name','email','phone')}};s.d['applications']=[a]
                return await js({'id':A,'candidate_id':C,'version':a['version']})
            if name=='recruitment_move':
                a=s.d['applications'][0];assert b['_version']==a['version'];a['stage']=b['_stage'];a['version']+=1;return await js({'id':A,'stage':a['stage'],'version':a['version']})
            if name=='recruitment_set_cv':
                a=s.d['applications'][0];assert b['_path'].startswith(T+'/'+A+'/');a['cv_path']=b['_path'];a['cv_name']=b['_name'];a['version']+=1;return await js({'id':A,'version':a['version'],'previous':None})
            if name=='recruitment_handover':
                a=s.d['applications'][0];assert a['stage']=='accepted';assert b['_start']=='2027-02-01';assert not any(k in b for k in ('notes','interview_feedback','cv_path','email'))
                a.update(stage='hired',hired_employee_id=U(700),handed_over_at='2026-12-28T20:00:00Z',version=a['version']+1);return await js({'employee_id':U(700),'plan_id':U(701)})
            raise AssertionError(name)
        if tail=='personal_tasks':
            if r.method=='GET':return await js(s.tasks)
            s.saves.append(('task',b));qs=parse_qs(pu.query)
            if r.method=='POST':s.tasks.append({'id':s.new(),'due_on':None,'priority':'normal','project_id':None,'done_at':None,'notes':'','created_at':'2026-12-28T20:00:00Z',**b});return await js(None,201)
            id=qs.get('id',[''])[0].removeprefix('eq.')
            if r.method=='PATCH':
                for t in s.tasks:
                    if t['id']==id:t.update(b);return await js([{'id':id}])
            if r.method=='DELETE':s.tasks=[t for t in s.tasks if t['id']!=id];return await js(None)
            raise AssertionError(r.method)
        if 'storage/v1/object/' in pu.path and 'recruitment-files' in pu.path:
            path=pu.path.split('recruitment-files/')[-1]
            if r.method=='POST':s.files[path]=b'private fixture';return await js({'Key':'recruitment-files/'+path,'Id':s.new()})
            if r.method=='GET':return await route.fulfill(status=200,content_type='application/pdf',body=b'%PDF-1.4\nfixture')
        return await s.mk.handle(route)
async def main():
  async with async_playwright() as p:
    browser=await p.chromium.launch(headless=True)
    w=World();ctx=await isolated_context(browser,viewport={'width':W,'height':1800});await ctx.route('**/*',w.handle);page=await ctx.new_page()
    try:
      await page.goto(f'{B}/t/{T}/people/recruitment',wait_until='domcontentloaded')
      await expect(page.get_by_role('button',name='New Vacancy',exact=True)).to_be_visible()
      await page.get_by_role('button',name='New Vacancy',exact=True).click()
      dlg=page.get_by_role('dialog',name='New Vacancy',exact=True)
      await dlg.get_by_label('Role',exact=True).fill('Senior Planning Consultant')
      await dlg.get_by_role('button',name='Add Vacancy',exact=True).click()
      await expect(page.get_by_role('heading',name='Senior Planning Consultant',exact=True)).to_be_visible()
      assert len(w.d['vacancies'])==1 and w.d['vacancies'][0]['reference']=='VAC-0001';ok('vacancy saved once with automatic reference')
      await page.get_by_role('button',name='View Applications',exact=True).click()
      await page.get_by_role('button',name='Record Application',exact=True).click()
      dlg=page.get_by_role('dialog',name='Record Application',exact=True)
      await dlg.get_by_label('Candidate Name',exact=True).fill('ZZ Cara Candidate')
      await dlg.get_by_label('Email',exact=True).fill('cara@fictional.test')
      await dlg.get_by_label('Notes',exact=True).fill('ZZ assessment stays here')
      await dlg.get_by_role('button',name='Record Application',exact=True).click()
      await expect(page.get_by_role('button',name='Open ZZ Cara Candidate',exact=True)).to_be_visible()
      assert len(w.d['applications'])==1 and w.d['applications'][0]['vacancy_id']==V;ok('application saved against the vacancy with private notes')
      await page.get_by_role('button',name='Open ZZ Cara Candidate',exact=True).click()
      dlg=page.get_by_role('dialog',name='ZZ Cara Candidate',exact=True)
      for label in ('Shortlisted','Interview','Offer','Accepted'):
        await dlg.get_by_role('button',name='Move To '+label,exact=True).click()
        await expect(dlg.get_by_role('region',name='Stage',exact=True)).to_contain_text(label)
        await expect(dlg.get_by_role('button',name='Hand Over To Onboarding' if label=='Accepted' else 'Move To '+{'Shortlisted':'Interview','Interview':'Offer','Offer':'Accepted'}[label],exact=True)).to_be_visible()
      assert w.d['applications'][0]['stage']=='accepted';ok('four forward stage moves persist, Hired requires handover')
      await dlg.get_by_label('CV file',exact=True).set_input_files({'name':'Cara CV.pdf','mimeType':'application/pdf','buffer':b'%PDF-1.4\nfixture'})
      await expect(dlg.get_by_text('Cara CV.pdf',exact=True)).to_be_visible()
      assert w.d['applications'][0]['cv_path'].startswith(T+'/'+A+'/');ok('CV uploaded and registered only in the application folder')
      async with page.expect_download() as di: await dlg.get_by_role('button',name='Download CV',exact=True).click()
      download=await di.value;assert download.suggested_filename=='Cara CV.pdf';ok('private CV download actually starts')
      await dlg.get_by_role('button',name='Hand Over To Onboarding',exact=True).click()
      ho=page.get_by_role('dialog',name='Hand Over To Onboarding',exact=True)
      await expect(ho.get_by_role('button',name='Confirm Handover',exact=True)).to_be_disabled()
      await ho.get_by_label('Start Date',exact=True).fill('2027-02-01')
      await ho.get_by_label('I confirm the offer was accepted and this person should be added to People.',exact=True).check()
      await ho.get_by_role('button',name='Confirm Handover',exact=True).click()
      await expect(dlg.get_by_role('link',name='Open Their Onboarding',exact=True)).to_be_visible()
      assert w.d['applications'][0]['stage']=='hired';assert len([n for n,b in w.saves if n=='recruitment_handover'])==1
      ok('confirmed one-time handover changes to Hired, offers real onboarding link, sends no notes or invite')
      await dlg.locator('form').get_by_role('button',name='Close',exact=True).click()
      await page.screenshot(path=str(OUT/f'recruitment-{W}.png'))
      await page.goto(f'{B}/t/{T}/people/me?section=todo',wait_until='domcontentloaded')
      await expect(page.get_by_label('New Task',exact=True)).to_be_visible()
      await page.get_by_label('New Task',exact=True).fill('ZZ prepare handover')
      await page.get_by_label('Due (Optional)',exact=True).fill('2026-12-01')
      await page.get_by_role('button',name='Add',exact=True).click()
      await expect(page.get_by_text('ZZ prepare handover',exact=True)).to_be_visible()
      await page.reload(wait_until='domcontentloaded')
      await expect(page.get_by_text('ZZ prepare handover',exact=True)).to_be_visible()
      await expect(page.get_by_text('Overdue · 01/12/2026',exact=True)).to_be_visible();ok('private task persists on reload and is overdue')
      await page.get_by_role('button',name='Edit ZZ prepare handover',exact=True).click()
      await page.get_by_label('Notes',exact=True).fill('ZZ private task note')
      await page.get_by_label('Priority',exact=True).click();await page.get_by_role('option',name='High',exact=True).click()
      await page.get_by_label('Project (Optional)',exact=True).click();await page.get_by_role('option',name='ZZ-26-0001 · ZZ Depot',exact=True).click()
      await page.get_by_role('button',name='Save Task',exact=True).click()
      await expect(page.get_by_role('link',name='ZZ-26-0001 · ZZ Depot',exact=True)).to_be_visible();ok('edit saves notes, priority and permitted project link')
      w.mk.tables['projects']=[]
      await page.reload(wait_until='domcontentloaded')
      await expect(page.get_by_text('Linked project no longer available to you',exact=True)).to_be_visible()
      await expect(page.get_by_role('link',name='ZZ-26-0001 · ZZ Depot',exact=True)).to_have_count(0)
      ok('revoked project link loses its name and link while the personal task stays')
      await page.get_by_label('Mark ZZ prepare handover done',exact=True).click()
      await expect(page.get_by_label('Reopen ZZ prepare handover',exact=True)).to_be_visible()
      await page.get_by_role('tab',name=re.compile('Completed')).click()
      await expect(page.get_by_text('ZZ prepare handover',exact=True)).to_be_visible()
      await page.get_by_label('Reopen ZZ prepare handover',exact=True).click()
      await expect(page.get_by_text('Nothing under Completed.',exact=True)).to_be_visible();ok('done, Completed and reopen work')
      await page.get_by_role('tab',name=re.compile('Overdue')).click()
      await expect(page.get_by_text('ZZ prepare handover',exact=True)).to_be_visible()
      page.once('dialog',lambda d:d.accept())
      await page.get_by_role('button',name='Remove ZZ prepare handover',exact=True).click()
      await expect(page.get_by_text('Nothing on your list yet.',exact=True)).to_be_visible();ok('confirmed removal removes only the personal task')
      assert not w.mk.forwarded and not w.mk.refused;await page.screenshot(path=str(OUT/f'tasks-{W}.png'))
      await page.goto(f'{B}/t/{T}/people/{ME}',wait_until='domcontentloaded')
      await expect(page.get_by_role('heading',name='Offboarding Checklist',exact=True)).to_be_visible()
      await page.get_by_label('Leaving Date',exact=True).fill('2027-01-31')
      await page.get_by_role('button',name='Start Checklist',exact=True).click()
      await expect(page.get_by_role('button',name='Complete Checklist',exact=True)).to_be_disabled()
      ok('offboarding starts on the existing person page, cannot complete with outstanding items')
      for label in ('Work Handover','Equipment And Assets Returned','Access Removed','Knowledge Transfer'):
        await page.get_by_label(label,exact=True).click()
        await expect(page.get_by_label(label,exact=True)).to_be_checked()
      await expect(page.get_by_role('link',name='Open Users To Remove Access',exact=True)).to_be_visible()
      assert not [n for n,b in w.saves if n=='tenant_memberships']
      ok('four checklist ticks, explicit existing Users link, no access action taken automatically')
      await page.get_by_role('button',name='Complete Checklist',exact=True).click()
      await expect(page.get_by_text('Last checklist completed (leaving date 31/01/2027).',exact=True)).to_be_visible()
      ok('completed checklist remains as history')
      await ctx.close()
      w=World('resource_manager');ctx=await isolated_context(browser,viewport={'width':W,'height':1800});await ctx.route('**/*',w.handle);page=await ctx.new_page()
      await page.goto(f'{B}/t/{T}/people/recruitment',wait_until='domcontentloaded')
      await expect(page.get_by_role('heading',name="Recruitment Isn't Available",exact=True)).to_be_visible()
      assert not w.saves;ok('Resource Manager gets no Recruitment data or controls')
    except Exception:
      print('FAILED at',page.url);print(await page.locator('body').aria_snapshot());await page.screenshot(path=str(OUT/f'failure-{W}.png'));raise
    finally: await browser.close()
  print(passed,'checks passed at',W,'all data/sign-in/files mocked')
asyncio.run(main())
