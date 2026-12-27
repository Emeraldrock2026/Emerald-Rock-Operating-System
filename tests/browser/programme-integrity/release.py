"""Release check for the standalone Programme Integrity Checker with a fictional good/bad pair of Primavera P6 XER exports.
The real OS pages and the local deterministic engine run; sign-in, business, logo and project are made up and every request is
intercepted before first navigation. Nothing is uploaded, saved, converted or emailed.
Run python3 tests/browser/programme-integrity/release.py [1280|390]. Downloads and screenshots are under /tmp/browser/pi-release."""
import asyncio, base64, json, re, subprocess, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from strict import Strict, T, U, B, isolated_context
from playwright.async_api import async_playwright, expect
from pypdf import PdfReader
expect.set_options(timeout=15000)
W=int(sys.argv[1]) if len(sys.argv)>1 else 1280
OUT=Path('/tmp/browser/pi-release'); OUT.mkdir(parents=True,exist_ok=True)
ROOT=Path(__file__).resolve().parents[3]
FX=json.loads(subprocess.run(['bun','-e','import * as f from "./src/lib/domain/programme-integrity/fixtures/release-pair.ts"; console.log(JSON.stringify(f))'],cwd=ROOT,capture_output=True,text=True,check=True).stdout)
P=U(77)
PROJECT={'id':P,'tenant_id':T,'reference':'ZZ-26-0001','name':'ZZ Hawthorn Quay MSCP','client_id':None,'project_manager_id':None,'status':'active','start_date':'2027-01-04','planned_finish_date':'2027-06-11','scope':'Fictional','version':1,'number_id':None}
PNG=base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==')
DEFECTS=['B200','B230','B240','B250','B260','B270']
OK=0
def passed(s):
    global OK
    OK+=1; print('PASS',s,flush=True)
def xer(name,key): return {'name':name,'mimeType':'application/octet-stream','buffer':FX[key].encode()}
async def start(browser,role='owner_admin',project=None):
    w=Strict(role=role,commercial=role=='owner_admin',modules=('clients_projects','programmes'))
    original=w.session
    def session(tail,u,one):
        v=original(tail,u,one)
        if tail=='tenants' and isinstance(v,dict) and 'logo_path' in v: v={**v,'logo_path':f'{T}/logo-fictional.png'}
        return v
    w.session=session
    if project:
        w.tables['projects']=lambda q,u: [PROJECT] if q.get('id',[''])[0]==f'eq.{P}' else []
        w.tables['project_modules']=[{'module_id':'programmes','enabled':True}]
        w.rpcs['my_project_client_names']=lambda b: []
    ctx=await isolated_context(browser,viewport={'width':W,'height':1800 if W==1280 else 844})
    await ctx.route('**/*',w.handle)
    async def logo(route):
        if '/object/sign/' in route.request.url: return await route.fulfill(status=200,content_type='application/json',body=json.dumps({'signedURL':f'/object/sign/tenant-branding/{T}/logo-fictional.png?token=fictional'}))
        await route.fulfill(status=200,content_type='image/png',body=PNG)
    await ctx.route('**/storage/v1/object/**',logo)
    page=await ctx.new_page(); errors=[]; page.on('pageerror',lambda e: errors.append(str(e)))
    return w,ctx,page,errors
async def get(page,name,ext,tag):
    btn=page.get_by_role('button',name=name,exact=True); await btn.scroll_into_view_if_needed(); box=await btn.bounding_box()
    assert box and box['x']>=0 and box['x']+box['width']<=W+1,(name,box)
    async with page.expect_download() as d: await btn.click()
    f=await d.value; assert f.suggested_filename.endswith(ext),f.suggested_filename
    p=OUT/f'{tag}-{W}{ext}'; await f.save_as(p); return p
def pdf(path):
    raw=Path(path).read_bytes(); assert raw[:5]==b'%PDF-' and b'%%EOF' in raw[-1024:],raw[:20]
    r=PdfReader(str(path)); pages=[pg.extract_text() for pg in r.pages]; return r,pages,'\n'.join(pages)
async def run(page,key,name,count):
    await page.get_by_label('Current Programme',exact=True).set_input_files(xer(name,key))
    await expect(page.get_by_text(count,exact=True)).to_be_visible()
    await page.get_by_label('Legitimate Open Starts',exact=True).fill('M000')
    await page.get_by_label('Legitimate Open Finishes',exact=True).fill('M900')
    await page.get_by_role('button',name='Run Check',exact=True).click()
    result=page.get_by_role('region',name='Assessment result',exact=True); await expect(result).to_be_visible(); return result
async def counts(result):
    await expect(result.get_by_role('list',name='Checks by result',exact=True)).to_be_visible()
    return [re.sub(r'\s+',' ',t).strip() for t in await result.get_by_role('list',name='Checks by result',exact=True).get_by_role('listitem').all_inner_texts()]
async def fail(page,errs):
    print('FAILED at',page.url,errs); print(await page.locator('body').aria_snapshot()); await page.screenshot(path=str(OUT/f'failure-{W}.png'))

async def pair(browser):
    w,c,page,errs=await start(browser)
    try:
        await page.goto(f'{B}/t/{T}',wait_until='domcontentloaded')
        if W<1024:
            await page.get_by_role('button',name='Menu',exact=True).click(); nav=page.get_by_role('dialog').get_by_role('navigation',name='Main',exact=True)
        else: nav=page.get_by_role('navigation',name='Main',exact=True).filter(visible=True)
        link=nav.get_by_role('link',name='PlanSure',exact=True); await expect(link).to_be_visible(); await link.hover(trial=True); await link.click()
        await expect(page.get_by_role('heading',name='No check has been run in this session',exact=True)).to_be_visible()
        await expect(page.get_by_text('Earlier checks are not kept, so there is no history to show here.',exact=False)).to_be_visible()
        await expect(page.get_by_text('The PlanSure reader for Asta and Microsoft Project files is built and checked against sample files, but it is not available here yet, so those files are refused rather than sent or converted.',exact=False)).to_be_visible()
        passed('menu opens the standalone checker; it says plainly that no history is kept and what to do with an Asta or Microsoft Project file')
        # The defective programme.
        result=await run(page,'badXer','zz-bad.xer','16 activities · 21 relationships')
        assert await counts(result)==['Pass 11','Fail 10','Not assessed 5','Not applicable 2'],await counts(result)
        await expect(result.get_by_text('Provisional',exact=True)).to_be_visible(); await expect(result.get_by_text('80.41%',exact=True)).to_be_visible()
        await expect(result.get_by_text('This score is provisional and is not acceptance of the programme.',exact=True)).to_be_visible()
        j=json.loads((await get(page,'Full Report (JSON)','.json','bad')).read_text()); s=j['report']['summary']
        by={x['id']:x for x in j['report']['checks']}
        assert s['failed']==10 and s['coverage']==80.41 and s['provisional'] and j['audit']['persisted'] is False
        for cid,code in [('logic','B200'),('hardConstraints','B230'),('negativeFloat','B240'),('highDuration','B250'),('highFloat','B260'),('invalidDates','B270')]:
            assert by[cid]['status']=='fail' and [f.get('code') for f in by[cid]['findings']]==[code],(cid,by[cid]['findings'])
        for cid in ['criticalPathTest','cpli']: assert by[cid]['status']=='notAssessed' and by[cid]['value'] is None and not by[cid]['findings']
        await expect(result.get_by_text(str(s['score']),exact=True)).to_be_visible()
        csv=(await get(page,'Spreadsheet (CSV)','.csv','bad')).read_text()
        for code in DEFECTS: assert f'"{code}"' in csv,code
        r,pages,text=pdf(await get(page,'PDF Report','.pdf','bad'))
        flat=re.sub(r'\s+',' ',text)
        for want in ['PlanSure — Programme Integrity Assessment','ZZ-BAD Hawthorn Quay defects','zz-bad.xer','No project selected','Source format','Data date','Run date',str(s['score']),'80.41%','Provisional','not a DCMA cert','Critical path test','Critical Path Length Index','Not assessed',*DEFECTS,'ZZ Orphan survey','ZZ Late cladding']:
            assert want in flat,f'PDF is missing {want!r}'
        assert len(r.pages)>=3 and all(list(pg.images) for pg in r.pages),'several pages, each with the business logo'
        assert all(re.search(rf'Page {i+1} of {len(r.pages)}',re.sub(r'\s+',' ',pg)) for i,pg in enumerate(pages)),'every page is numbered'
        assert any(code in pg for pg in pages[1:] for code in DEFECTS),'activity evidence is on the later pages'
        for claim in ['Accepted programme','DCMA certified','Contractually accepted']: assert claim.lower() not in flat.lower(),claim
        assert s['score']<100
        await page.screenshot(path=str(OUT/f'bad-{W}.png'))
        passed(f'defective XER: 10 failed checks each naming its known activity, critical path test and CPLI Not assessed, score {s["score"]} and 80.41% on screen, in the JSON, the CSV and a {len(r.pages)}-page branded PDF')
        # The control programme, in the same session: the old result goes, nothing false is reported.
        await page.get_by_label('Current Programme',exact=True).set_input_files(xer('zz-good.xer','goodXer'))
        await expect(page.get_by_role('region',name='Assessment result',exact=True)).to_have_count(0)
        result=await run(page,'goodXer','zz-good.xer','8 activities · 7 relationships')
        assert await counts(result)==['Pass 21','Fail 0','Not assessed 5','Not applicable 2'],await counts(result)
        await expect(result.get_by_text('100',exact=True)).to_be_visible(); await expect(result.get_by_text('Provisional',exact=True)).to_be_visible()
        r,pages,text=pdf(await get(page,'PDF Report','.pdf','good')); flat=re.sub(r'\s+',' ',text)
        for want in ['ZZ-GOOD Hawthorn Quay control','zz-good.xer','80.41%','Provisional','Critical path test','Not assessed']: assert want in flat,want
        for code in ['B200','B210','B220','B230','B240','B250','B260','B270','ZZ-BAD']: assert code not in flat,f'{code} must not appear in the control report'
        assert all(list(pg.images) for pg in r.pages)
        j=json.loads((await get(page,'Full Report (JSON)','.json','good')).read_text())
        assert j['report']['summary']['score']==100 and j['report']['summary']['failed']==0 and not any(x['findings'] for x in j['report']['checks'] if x['status']=='fail')
        wide=await page.evaluate('document.documentElement.scrollWidth - window.innerWidth'); assert wide<=1,wide
        assert not errs,errs; assert w.report()
        passed('control XER: no failed check and no defect in the PDF, score 100 yet still provisional at 80.41% coverage with the same five checks Not assessed')
    except Exception:
        await fail(page,errs); raise
    finally: await c.close()

async def intake(browser):
    w,c,page,errs=await start(browser)
    try:
        await page.goto(f'{B}/t/{T}/integrity',wait_until='domcontentloaded')
        current=page.get_by_label('Current Programme',exact=True)
        # Two projects in one export: nothing is read until one is chosen, and they are never merged.
        await current.set_input_files(xer('zz-pair.xer','pairXer'))
        await expect(page.get_by_text('This XER holds 2 projects. Which one should be checked?',exact=True)).to_be_visible()
        await page.get_by_role('button',name='Run Check',exact=True).click()
        await expect(page.get_by_role('region',name='Assessment result',exact=True)).to_have_count(0)
        await page.get_by_role('combobox').filter(has_text='Choose a project').click()
        await expect(page.get_by_role('option')).to_have_text(['ZZ-GOOD Hawthorn Quay control (project ID 1)','ZZ-BAD Hawthorn Quay defects (project ID 2)'])
        await page.get_by_role('option',name='ZZ-BAD Hawthorn Quay defects (project ID 2)',exact=True).click()
        await expect(page.get_by_text('16 activities · 21 relationships',exact=True)).to_be_visible()
        await page.get_by_label('Legitimate Open Starts',exact=True).fill('M000'); await page.get_by_label('Legitimate Open Finishes',exact=True).fill('M900')
        await page.get_by_role('button',name='Run Check',exact=True).click()
        result=page.get_by_role('region',name='Assessment result',exact=True)
        assert await counts(result)==['Pass 11','Fail 10','Not assessed 5','Not applicable 2'],await counts(result)
        passed('an XER holding two projects waits for a choice, then gives the chosen project the same result as its own file')
        # No data date in the file.
        await current.set_input_files(xer('zz-undated.xer','undatedXer'))
        await expect(page.get_by_text('8 activities · 7 relationships',exact=True)).to_be_visible()
        await page.get_by_role('button',name='Run Check',exact=True).click()
        await expect(page.get_by_role('alert').filter(has_text='Confirm the data date')).to_be_visible()
        await expect(result).to_have_count(0)
        await page.get_by_label('Confirm The Data Date',exact=True).fill('2027-01-04T08:00')
        await page.get_by_role('button',name='Run Check',exact=True).click()
        assert await counts(result)==['Pass 21','Fail 0','Not assessed 5','Not applicable 2'],await counts(result)
        await expect(result.get_by_text('data date 04/01/2027 08:00 (confirmed by you)',exact=False)).to_be_visible()
        await expect(result.get_by_text('The file carried no readable data date. 04/01/2027 08:00 was confirmed',exact=False)).to_be_visible()
        await expect(result.get_by_text(re.compile(r'^\d{2}/\d{2}/\d{4} \d{2}:\d{2} \(UK time\)$'))).to_be_visible()
        assert not re.search(r'\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}', await result.inner_text()), 'a year-first date is still shown on screen'
        passed('an XER with no data date is not scored until one is confirmed, and the result says who supplied it')
        # Unusable files: each is refused in plain words and the earlier result is removed, never left to look current.
        for name,body,words in [('cut.xer',FX['goodXer'][:900].encode(),'Nothing was assessed'),('renamed.xer',b'PK\x03\x04 not a programme','Nothing was assessed'),('empty.xer',b'','This file is empty.'),('notes.pdf',b'%PDF-1.4','Choose a Primavera P6 .xer export, an Asta .pp file, a Microsoft Project .mpp file or a normalised .json programme'),
                                ('zz-programme.pp',b'ASTA','export it from your planning tool as a Primavera P6 .xer file'),('zz-programme.mpp',b'MSP',"can't be read here yet"),('zz-programme.xml',b'<Project/>','Nothing was read or converted')]:
            await current.set_input_files({'name':name,'mimeType':'application/octet-stream','buffer':body})
            await expect(page.get_by_role('alert').filter(has_text=words)).to_be_visible()
            await expect(result).to_have_count(0)
            await page.get_by_role('button',name='Run Check',exact=True).click()
            await expect(result).to_have_count(0)
        alert=page.get_by_role('alert').filter(has_text="XML programme files"); box=await alert.bounding_box()
        assert box and box['x']>=0 and box['x']+box['width']<=W+1,box
        await page.screenshot(path=str(OUT/f'unsupported-{W}.png'))
        assert not errs,errs; assert w.report()
        passed('cut-off, mislabelled, empty and wrong-type files are refused; .pp, .mpp and .xml say they are not converted and point to a P6 .xer export; no result is shown')
    except Exception:
        await fail(page,errs); raise
    finally: await c.close()

async def with_project(browser):
    w,c,page,errs=await start(browser,role='employee',project=True)
    try:
        await page.goto(f'{B}/t/{T}/integrity?project={P}',wait_until='domcontentloaded')
        await expect(page.get_by_role('link',name='← ZZ-26-0001 ZZ Hawthorn Quay MSCP · Programmes',exact=True)).to_be_visible()
        await run(page,'badXer','zz-bad.xer','16 activities · 21 relationships')
        r,pages,text=pdf(await get(page,'PDF Report','.pdf','project')); flat=re.sub(r'\s+',' ',text)
        assert 'ZZ-26-0001' in flat and 'ZZ Hawthorn Quay MSCP' in flat and 'No project selected' not in flat
        reads=[u for u in w.urls if u.startswith('projects?')]
        assert reads and all('tenant_id=eq.'+T in u and 'id=eq.'+P in u for u in reads),reads
        await page.goto(f'{B}/t/{T}/integrity?project={U(78)}',wait_until='domcontentloaded')
        await expect(page.get_by_role('heading',name="This Project Isn't Available To You",exact=True)).to_be_visible()
        await expect(page.get_by_label('Current Programme',exact=True)).to_have_count(0)
        assert not errs,errs; assert w.report()
        passed('employee with an assigned project: the PDF carries that project reference; an unassigned project in the address offers no file controls')
    except Exception:
        await fail(page,errs); raise
    finally: await c.close()

async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(headless=True)
        await pair(b); await intake(b); await with_project(b); await b.close()
    print(f'{OK} checks passed at {W}')
asyncio.run(main())
