"""Library: the real OS pages with every request intercepted before first navigation. The business, people and documents are made up and
held in this script only; the stand-in below follows the same rules as the database functions (which tests/db/local/library.py checks
for real). Nothing reaches the database or file store. Run python3 tests/browser/library/check.py [1280|390]."""
import asyncio, re, sys, copy
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from strict import Strict, T, U, B, isolated_context, Refuse, refusal
from playwright.async_api import async_playwright, expect
expect.set_options(timeout=15000)
W=int(sys.argv[1]) if len(sys.argv)>1 else 1280
OUT=Path('/tmp/browser/library'); OUT.mkdir(parents=True,exist_ok=True)
ME,REV,APP,EMP=U(91),U(92),U(93),U(94)
NAMES={ME:'ZZ Alex Owner',REV:'ZZ Bea Reviewer',APP:'ZZ Cy Approver',EMP:'ZZ Dee Staff'}
TYPE_OP,TYPE_PN=U(301),U(302)
SECTIONS=[{'heading':h,'hint':f'ZZ guidance for {h}'} for h in ['Purpose','Scope','Definitions','Responsibilities','Procedure','Records','Related Documents']]
OK=0
def passed(s):
    global OK
    OK+=1; print('PASS',s,flush=True)
def rev(n,status,**k):
    r={'id':U(400+n),'rev_no':n,'status':status,'title':'ZZ Site Induction','content':[{'heading':'Purpose','body':'ZZ released wording'}],'file_path':None,'file_name':None,'file_size':None,'change_description':'First issue',
       'issued_on':'2026-12-01' if status in('published','superseded') else None,'version':1,'content_hash':None,'author':NAMES[ME],'reviewed_by':'','approved_by':NAMES[APP] if status in('published','superseded') else '','approved_at':None,'published_at':None}
    r.update(k); return r
class Lib(Strict):
    def __init__(s, admin=True, me=ME, **kw):
        super().__init__(role='owner_admin' if admin else 'employee', commercial=admin, modules=('clients_projects',), **kw)
        s.admin=admin; s.me=me; s.docs={}; s.n=0; s.acks=set(); s.log=[]
        for name in ['overview','document','summary','create','save_draft','transition','assign','acknowledge','document_action','revision']: s.rpcs['library_'+name]=getattr(s,name)
    def add(s, ref, title, current=None, working=None, owner=ME, author=ME, reviewer=None, approver=None, cls='internal', dist=(), state='active'):
        s.n+=1; d={'id':U(500+s.n),'reference':ref,'title':title,'type_id':TYPE_OP,'classification':cls,'state':state,'state_note':'','review_due':'2027-12-01' if current else None,'retention_review_on':None,'tags':[],'source':{},'version':1,
           'p':{'owner_id':owner,'author_id':author,'reviewer_id':reviewer,'approver_id':approver},'current':current,'working':working,'dist':list(dist),'events':[{'at':'2026-12-01T09:00:00Z','actor':NAMES[author],'action':'created','detail':{}}]}
        s.docs[d['id']]=d; return d
    def insider(s,d): return s.admin or s.me in d['p'].values()
    def readable(s,d): return s.insider(d) or (d['state']=='active' and d['current'] is not None and d['classification'] in('public','internal'))
    def overview(s,b):
        rows=[]
        for d in s.docs.values():
            if not s.readable(d): continue
            ins=s.insider(d)
            rows.append({'id':d['id'],'reference':d['reference'],'title':d['title'],'type_id':d['type_id'],'type_code':'OP','type_name':'Standard Operating Procedures','classification':d['classification'],'state':d['state'],'review_due':d['review_due'],'retention_review_on':None,'tags':d['tags'],'version':d['version'],
              'owner':NAMES[d['p']['owner_id']],'approver':NAMES.get(d['p']['approver_id'],''),'roles':[k[:-3] for k,v in d['p'].items() if v==s.me],'insider':ins,'controller':s.admin or d['p']['owner_id']==s.me,
              'current':d['current'] and {'id':d['current']['id'],'rev_no':d['current']['rev_no'],'issued_on':d['current']['issued_on']},'working':(d['working'] and {'id':d['working']['id'],'rev_no':d['working']['rev_no'],'status':d['working']['status']}) if ins else None,
              'must_acknowledge':s.me in d['dist'] and bool(d['current']) and (d['current']['id'],s.me) not in s.acks})
        return {'today':'2026-12-28','admin':s.admin,'me':s.me,'can_create':s.admin,'settings':{'prefix':'ZZ','creators':'managers','allow_author_approval':False,'reminder_days':30,'escalation_days':14,'version':1},
          'types':[{'id':TYPE_OP,'code':'OP','name':'Standard Operating Procedures','sections':SECTIONS,'external':False,'review_months':12,'retention_years':7,'active':True,'version':1,'used':bool(s.docs)},
                   {'id':TYPE_PN,'code':'PN','name':'Policies','sections':SECTIONS[:3],'external':False,'review_months':12,'retention_years':7,'active':True,'version':1,'used':False}],
          'members':[{'user_id':k,'name':v,'role':'employee'} for k,v in NAMES.items()] if s.admin else [],'documents':rows}
    def find(s,b):
        d=s.docs.get(b.get('_doc'))
        if not d or not s.readable(d) or b.get('_tenant')!=T: raise Refuse(refusal('LIBRARY_NOT_FOUND','that document is not available to you'))
        return d
    def document(s,b):
        d=s.find(b); ins=s.insider(d); p=d['p']
        return {'id':d['id'],'reference':d['reference'],'title':d['title'],'type_id':d['type_id'],'classification':d['classification'],'state':d['state'],'state_note':'','review_due':d['review_due'],'retention_review_on':None,'tags':d['tags'],'source':{},'version':d['version'],
          'insider':ins,'controller':s.admin or p['owner_id']==s.me,'admin':s.admin,'me':s.me,'people':{**p,'owner':NAMES[p['owner_id']],'author':NAMES[p['author_id']],'reviewer':NAMES.get(p['reviewer_id'],''),'approver':NAMES.get(p['approver_id'],'')},
          'current':d['current'],'working':d['working'] if ins else None,'acknowledged':bool(d['current']) and (d['current']['id'],s.me) in s.acks,'must_acknowledge':s.me in d['dist'],
          'revisions':[{'id':r['id'],'rev_no':r['rev_no'],'status':r['status'],'change_description':r['change_description'],'issued_on':r['issued_on'],'approved_by':r['approved_by'],'published_at':None,'has_file':False} for r in [d['working'] if ins else None,d['current']] if r],
          'events':d['events'] if ins else [],'access':[],'distribution':[{'user_id':u,'name':NAMES[u],'acknowledged_at':None} for u in d['dist']] if ins else []}
    def revision(s,b): raise Refuse(refusal('LIBRARY_NOT_FOUND','no'))
    def summary(s,b):
        o=s.overview(b)['documents']
        return {'approvals':sum(1 for x in o if x['working'] and ((x['working']['status']=='review' and 'reviewer' in x['roles']) or (x['working']['status']=='approval' and 'approver' in x['roles']))),'acknowledgements':sum(1 for x in o if x['must_acknowledge']),'reviews':0}
    def create(s,b):
        s.log.append(('create',b))
        if not s.admin: raise Refuse(refusal('NOT_AUTHORISED','no'))
        d=s.add(f"ZZOP-{len(s.docs)+1:04d}",b['_title'],working=rev(1,'draft',id=U(600+len(s.docs)),title=b['_title'],content=[{'heading':x['heading'],'hint':x['hint'],'body':''} for x in SECTIONS],change_description=''))
        return {'id':d['id'],'reference':d['reference']}
    def working(s,b):
        for d in s.docs.values():
            if d['working'] and d['working']['id']==b.get('_rev'):
                if d['working']['version']!=b.get('_version'): raise Refuse(refusal('STALE_RECORD','changed'))
                return d
        raise Refuse(refusal('LIBRARY_NOT_FOUND','no'))
    def save_draft(s,b):
        s.log.append(('save',b)); d=s.working(b); w=d['working']
        if w['status']!='draft' or not (s.admin or s.me in (d['p']['owner_id'],d['p']['author_id'])): raise Refuse(refusal('NOT_AUTHORISED','no'))
        w.update(title=b['_title'],content=b['_content'],change_description=b['_change'],version=w['version']+1); d['title']=b['_title'] if not d['current'] else d['title']
        return {'id':w['id'],'version':w['version']}
    def assign(s,b):
        s.log.append(('assign',b)); d=s.find(b); p=b['_patch']
        for k in ('owner_id','author_id','reviewer_id','approver_id'): d['p'][k]=p.get(k) or (d['p'][k] if k in('owner_id','author_id') else None)
        d['classification']=p['classification']; d['dist']=p['distribution']; d['tags']=p['tags']; d['version']+=1
        return {'id':d['id'],'version':d['version']}
    def transition(s,b):
        s.log.append(('step',b)); d=s.working(b); w=d['working']; a=b['_action']; p=d['p']
        ok={'submit':w['status']=='draft' and len(w['change_description'])>=5 and p['reviewer_id'] and p['approver_id'],'review_ok':w['status']=='review' and s.me==p['reviewer_id'],'approve':w['status']=='approval' and s.me==p['approver_id'] and s.me!=p['author_id'],
            'return':len(b.get('_note') or '')>=5,'publish':w['status']=='approved' and (s.admin or s.me==p['owner_id'])}.get(a)
        if not ok: raise Refuse(refusal('LIBRARY_STEP_REFUSED','no'))
        w['version']+=1; w['status']={'submit':'review','review_ok':'approval','approve':'approved','return':'draft','publish':'published'}[a]
        d['events'].insert(0,{'at':'2026-12-28T10:00:00Z','actor':NAMES[s.me],'action':a,'detail':{'rev_no':w['rev_no'],'note':b.get('_note') or ''}})
        if a=='publish': w.update(issued_on='2026-12-28',approved_by=NAMES[p['approver_id']]); d['current']=w; d['working']=None; d['review_due']='2027-12-28'; d['version']+=1
        return {'id':w['id'],'status':w['status']}
    def acknowledge(s,b):
        s.log.append(('ack',b)); s.acks.add((b['_rev'],s.me)); return {'revision_id':b['_rev']}
    def document_action(s,b):
        s.log.append(('action',b)); d=s.find(b)
        if b['_action']=='new_revision' and d['current'] and not d['working']: d['working']=rev(d['current']['rev_no']+1,'draft',id=U(700+d['current']['rev_no']),content=copy.deepcopy(d['current']['content']),change_description=''); d['version']+=1; return {'id':d['id']}
        raise Refuse(refusal('LIBRARY_STEP_REFUSED','no'))
async def start(browser, **kw):
    w=Lib(**kw); ctx=await isolated_context(browser,viewport={'width':W,'height':1800 if W==1280 else 844},accept_downloads=True)
    await ctx.route('**/*',w.handle); page=await ctx.new_page(); errs=[]; page.on('pageerror',lambda e: errs.append(str(e)))
    return w,ctx,page,errs
async def fail(page,errs):
    print('FAILED at',page.url,errs); print((await page.locator('body').aria_snapshot())[-3500:]); await page.screenshot(path=str(OUT/f'failure-{W}.png'))
async def choose(page,label,option):
    await page.get_by_label(label,exact=True).click(); await page.get_by_role('option',name=option,exact=True).click()

async def owner(browser):
    w,c,page,errs=await start(browser)
    try:
        await page.goto(f'{B}/t/{T}/library',wait_until='domcontentloaded')
        tabs=page.get_by_role('tablist',name='Library sections',exact=True).get_by_role('tab')
        await expect(tabs).to_have_text(['Browse','Create','My Documents','Approvals','Register','Archive','Settings'])
        await expect(page.get_by_text('No documents have been published yet.',exact=True)).to_be_visible()
        await expect(page.get_by_role('region',name='Kept In Their Own Place',exact=True).get_by_role('link',name=re.compile('^Leave Policy'))).to_have_attribute('href',f'/t/{T}/people/absence')
        passed('Owner/Admin sees every Library tab, an honest empty shelf and links to the protected source modules')
        await page.get_by_role('tab',name='Create',exact=True).click()
        await expect(page.get_by_role('heading',name='Standard Operating Procedures Template',exact=True)).to_be_visible()
        await expect(page.get_by_role('button',name='Create The Draft Procedure',exact=True)).to_have_count(0)  # only inside the real Emerald Rock business
        make=page.get_by_role('button',name='Create Draft',exact=True); await expect(make).to_be_disabled()
        await page.get_by_label('Title',exact=True).fill('ZZ Site Induction')
        await make.click()
        await expect(page.get_by_role('heading',name='ZZ Site Induction',level=1)).to_be_visible(); await expect(page.get_by_text('ZZOP-0001',exact=True).first).to_be_visible()
        assert re.search(r'/library\?doc=[0-9a-f-]{36}$',page.url),page.url
        cr=w.log[0][1]; assert cr['_type']==TYPE_OP and cr['_classification']=='internal' and cr['_content'] is None and cr['_tenant']==T,cr
        work=page.get_by_role('region',name='Revision In Progress',exact=True)
        await expect(work.get_by_role('textbox',name=re.compile(r'^Section \d+ Heading$'))).to_have_count(7)
        await expect(work.get_by_text('ZZ guidance for Purpose',exact=True)).to_be_visible()
        passed('Create gives the next reference, revision 01 and the type template in a structured editor')
        await work.get_by_label('Section 1 Text',exact=True).fill('ZZ everyone is inducted before starting on site.')
        await expect(work.get_by_role('status')).to_have_text('Unsaved changes')
        submit=work.get_by_role('button',name='Submit For Review',exact=True); await expect(submit).to_be_disabled()
        await work.get_by_role('button',name='Save Draft',exact=True).click(); await expect(work.get_by_role('status')).to_have_text('All changes saved')
        sv=w.log[-1]; assert sv[0]=='save' and sv[1]['_content'][0]['body'].startswith('ZZ everyone') and len(sv[1]['_content'])==7,sv
        await expect(work.get_by_text('Describe what has changed (at least a few words).',exact=True)).to_be_visible()
        await work.get_by_label('What Has Changed In This Revision',exact=True).fill('First issue'); await work.get_by_role('button',name='Save Draft',exact=True).click()
        await expect(work.get_by_text('A reviewer and an approver must be assigned first.',exact=True)).to_be_visible(); await expect(submit).to_be_disabled()
        await page.reload(wait_until='domcontentloaded')
        await expect(page.get_by_role('region',name='Revision In Progress',exact=True).get_by_label('Section 1 Text',exact=True)).to_have_value('ZZ everyone is inducted before starting on site.')
        passed('a draft saves and reopens with its wording; submitting is held until a change description, reviewer and approver exist')
        ctl=page.get_by_role('region',name='Document Control',exact=True)
        await choose(page,'Reviewer','ZZ Bea Reviewer'); await choose(page,'Approver','ZZ Cy Approver'); await choose(page,'Classification','Confidential')
        await ctl.get_by_role('group',name='Roles Who May Read It',exact=True).get_by_label('Resource Manager',exact=True).check()
        await ctl.get_by_role('group',name='Must Read And Acknowledge Each Revision',exact=True).get_by_label('ZZ Dee Staff',exact=True).check()
        await ctl.get_by_label('Standards And Clauses',exact=True).fill('ISO 9001:2015 | 7.5')
        await ctl.get_by_role('button',name='Save Document Control',exact=True).click()
        await expect(page.get_by_text('Tagged to: ISO 9001:2015 7.5',exact=True)).to_be_visible()
        pt=next(b for k,b in reversed(w.log) if k=='assign')['_patch']
        assert pt['reviewer_id']==REV and pt['approver_id']==APP and pt['classification']=='confidential' and pt['access']==[{'role':'resource_manager'}] and pt['distribution']==[EMP] and pt['tags']==[{'standard':'ISO 9001:2015','clause':'7.5'}],pt
        passed('owner assigns reviewer and approver, sets Confidential access by role, a distribution list and a standards tag')
        work=page.get_by_role('region',name='Revision In Progress',exact=True)
        await work.get_by_role('button',name='Submit For Review',exact=True).click()
        await expect(work.get_by_text('Waiting for ZZ Bea Reviewer to review.',exact=True)).to_be_visible()
        await expect(work.get_by_role('button',name=re.compile('Approve|Review Complete|Publish|Save Draft'))).to_have_count(0)
        passed('after submitting, the author cannot edit, review, approve or publish their own revision')
        # The reviewer and approver act elsewhere (stand-in), then the owner publishes.
        d=next(iter(w.docs.values())); d['working'].update(status='approved',version=d['working']['version']+2)
        await page.reload(wait_until='domcontentloaded'); work=page.get_by_role('region',name='Revision In Progress',exact=True)
        await work.get_by_role('button',name='Publish',exact=True).click()
        cur=page.get_by_role('region',name='Current Revision 01',exact=True)
        await expect(cur.get_by_text('ZZ everyone is inducted before starting on site.',exact=True)).to_be_visible(); await expect(page.get_by_role('region',name='Revision In Progress',exact=True)).to_have_count(0)
        async with page.expect_download() as dl: await cur.get_by_role('button',name='Download PDF',exact=True).click()
        f=await dl.value; assert f.suggested_filename=='ZZOP-0001-Rev01-ZZ-Site-Induction.pdf',f.suggested_filename
        pdf=Path(await f.path()).read_bytes(); assert pdf[:5]==b'%PDF-' and len(pdf)>2000
        async with page.expect_download() as dl: await cur.get_by_role('button',name='Download Word',exact=True).click()
        f=await dl.value; assert f.suggested_filename=='ZZOP-0001-Rev01-ZZ-Site-Induction.docx',f.suggested_filename
        docx=Path(await f.path()).read_bytes(); assert docx[:2]==b'PK' and len(docx)>3000
        passed('publishing makes revision 01 current, and real PDF and Word files download with the reference and revision in their names')
        await expect(page.get_by_role('region',name='Audit Trail',exact=True).get_by_role('listitem').first).to_contain_text('Published (Rev 01) · ZZ Alex Owner')
        life=page.get_by_role('region',name='Review, Revise Or Withdraw',exact=True)
        await expect(life.get_by_role('button',name='Withdraw',exact=True)).to_be_disabled()
        await life.get_by_role('button',name='Start A New Revision',exact=True).click()
        work=page.get_by_role('region',name='Revision In Progress',exact=True)
        await expect(work.get_by_role('heading',name='Revision 02 In Progress',exact=True)).to_be_visible(); await expect(work.get_by_text('The current revision above stays in use until this one is published.')).to_be_visible()
        await expect(page.get_by_role('region',name='Current Revision 01',exact=True)).to_be_visible()
        passed('a new revision starts at 02 while revision 01 stays current; withdrawal needs a reason')
        await page.get_by_role('link',name='Back To Library',exact=True).click(); await page.get_by_role('tab',name='Register',exact=True).click()
        await page.get_by_label('Search The Library',exact=True).fill('7.5')
        await expect(page.get_by_role('list',name='Documents',exact=True).get_by_role('listitem')).to_have_count(1)
        async with page.expect_download() as dl: await page.get_by_role('button',name='Export Register (CSV)',exact=True).click()
        f=await dl.value; csv=Path(await f.path()).read_text(encoding='utf-8-sig')
        assert csv.splitlines()[1]=='ZZOP-0001,ZZ Site Induction,Standard Operating Procedures,Confidential,Active,01,28/12/2026,28/12/2027,02 Draft,ZZ Alex Owner,ZZ Cy Approver,ISO 9001:2015 7.5',csv
        await page.get_by_label('Search The Library',exact=True).fill('nothing here'); await expect(page.get_by_text('No document matches those filters.',exact=True)).to_be_visible()
        passed('the register filters and exports to CSV with revision, dates, people and tagged clauses')
        if W<1024: assert await page.evaluate('document.documentElement.scrollWidth<=window.innerWidth+1'),'sideways scroll'
        assert not errs,errs
        assert not w.refused,w.refused
        await page.screenshot(path=str(OUT/f'owner-{W}.png'))
    except Exception:
        await fail(page,errs); raise
    finally: await c.close()

async def employee(browser):
    w,c,page,errs=await start(browser,admin=False,me=EMP)
    pub=w.add('ZZOP-0001','ZZ Site Induction',current=rev(1,'published'),working=rev(2,'review',content=[{'heading':'Purpose','body':'ZZ SECRET DRAFT WORDING'}]),reviewer=REV,approver=APP,dist=[EMP])
    hidden=w.add('ZZPN-0002','ZZ SECRET Pay Policy',current=rev(1,'published'),cls='restricted')
    draft=w.add('ZZOP-0003','ZZ SECRET Draft Only',working=rev(1,'draft'))
    try:
        await page.goto(f'{B}/t/{T}/library',wait_until='domcontentloaded')
        await expect(page.get_by_role('tablist',name='Library sections',exact=True).get_by_role('tab')).to_have_text(['Browse','Approvals1'])
        rows=page.get_by_role('list',name='Documents',exact=True).get_by_role('listitem'); await expect(rows).to_have_count(1)
        await expect(rows.first).to_contain_text('ZZOP-0001'); await expect(rows.first).to_contain_text('Read And Acknowledge')
        await expect(page.get_by_text('SECRET')).to_have_count(0)
        passed('employee sees only Browse and Approvals, and only the permitted current document')
        await page.get_by_role('button',name=re.compile('^Action Centre, 1 waiting')).filter(visible=True).click()
        ac=page.get_by_role('region',name='Action Centre',exact=True)
        await ac.get_by_role('link',name=re.compile('1 Library document to read and acknowledge')).click()
        await expect(page).to_have_url(re.compile(r'/library\?tab=approvals$'))
        await page.get_by_role('region',name='To Read And Acknowledge',exact=True).get_by_role('link').click()
        await expect(page.get_by_role('region',name='Current Revision 01',exact=True)).to_contain_text('ZZ released wording')
        for name in ['Revision In Progress','Document Control','Audit Trail','Review, Revise Or Withdraw']: await expect(page.get_by_role('region',name=name,exact=True)).to_have_count(0)
        await expect(page.get_by_text('SECRET')).to_have_count(0)
        await expect(page.get_by_role('region',name='Revision Register',exact=True).get_by_role('row')).to_have_count(2)
        await page.get_by_role('button',name='I Have Read And Understood This',exact=True).click()
        await expect(page.get_by_text('You have acknowledged revision 01.',exact=True)).to_be_visible()
        assert w.log[-1]==('ack',{'_tenant':T,'_rev':pub['current']['id']}),w.log[-1]
        passed('the bell leads to the Library; the employee reads the current revision only, with no draft, history, audit or controls, and acknowledges it')
        for d in (hidden,draft):
            await page.goto(f"{B}/t/{T}/library?doc={d['id']}",wait_until='domcontentloaded')
            await expect(page.get_by_role('heading',name="This Document Isn't Available To You",exact=True)).to_be_visible(); await expect(page.get_by_text('SECRET')).to_have_count(0)
        await page.goto(f'{B}/t/{T}/library?tab=settings',wait_until='domcontentloaded')
        await expect(page.get_by_role('tab',name='Browse',exact=True)).to_have_attribute('aria-selected','true'); await expect(page.get_by_role('heading',name='Library Settings')).to_have_count(0)
        passed('direct links to a restricted document, a draft and Settings show nothing to an employee')
        assert not errs,errs
        await page.screenshot(path=str(OUT/f'employee-{W}.png'))
    except Exception:
        await fail(page,errs); raise
    finally: await c.close()

async def reviewer(browser):
    w,c,page,errs=await start(browser,admin=False,me=REV)
    d=w.add('ZZOP-0001','ZZ Site Induction',working=rev(1,'review'),reviewer=REV,approver=APP)
    try:
        await page.goto(f"{B}/t/{T}/library?doc={d['id']}",wait_until='domcontentloaded')
        work=page.get_by_role('region',name='Revision In Progress',exact=True)
        back=work.get_by_role('button',name='Return For Changes',exact=True); await expect(back).to_be_disabled()
        await expect(work.get_by_role('button',name=re.compile('^(Approve|Publish|Save Draft)$'))).to_have_count(0)
        await work.get_by_label('Reason (Needed To Return For Changes)',exact=True).fill('Clarify who signs the form'); await back.click()
        await expect(work.get_by_text('Draft',exact=True)).to_be_visible()
        assert w.log[-1][1]['_action']=='return' and w.log[-1][1]['_note']=='Clarify who signs the form',w.log[-1]
        await expect(page.get_by_role('region',name='Document Control',exact=True)).to_have_count(0)
        passed('a reviewer can only complete the review or return it with a reason; they cannot approve, publish, edit or reassign')
        assert not errs,errs
    except Exception:
        await fail(page,errs); raise
    finally: await c.close()

async def main():
    async with async_playwright() as p:
        browser=await p.chromium.launch(headless=True)
        await owner(browser); await employee(browser); await reviewer(browser)
        await browser.close()
    print(f'{OK} Library checks passed at {W}; every record was a made-up fixture')
if __name__=='__main__': asyncio.run(main())
