"""Programme integrity: real OS UI and local deterministic worker, synthetic files only. Every network request is intercepted before
first navigation: auth and data are synthetic, every outside host and server function is stopped. No real backend requests or uploads.
Run python3 tests/browser/programme-integrity/check.py [1280|390]. Screenshots and downloads are under /tmp/browser/programme-integrity."""
import asyncio, json, os, sys, re
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from strict import Strict, T, U, B, isolated_context
from playwright.async_api import async_playwright, expect
expect.set_options(timeout=15000)
W=int(sys.argv[1]) if len(sys.argv)>1 else 1280
OUT=Path('/tmp/browser/programme-integrity'); OUT.mkdir(parents=True,exist_ok=True)
ROOT=Path(__file__).resolve().parents[3]
FX=ROOT/'src/lib/domain/programme-integrity/fixtures'
DEMO=json.loads((FX/'demo.json').read_text())
P=U(77)
PROJECT={'id':P,'tenant_id':T,'reference':'ZZ-26-0001','name':'Synthetic quay works','client_id':None,'project_manager_id':None,'status':'active','start_date':'2026-12-14','planned_finish_date':'2027-03-05','scope':'Synthetic','version':1,'number_id':None,'sector_code':None,'service_code':None}
OK=0
MENU='Menu'

def passed(s):
    global OK
    OK+=1; print('PASS',s,flush=True)
def upload(name,obj):
    return {'name':name,'mimeType':'application/json','buffer':json.dumps(obj).encode()}
async def screenshot(page,name):
    await page.screenshot(path=str(OUT/f'{name}-{W}.png'))
async def section(page,name):
    nav=page.get_by_role('navigation',name='PlanSure Sections',exact=True)
    # Existing section tabs scroll horizontally on phones.
    await nav.get_by_role('button',name=name,exact=True).click()
async def open_from_menu(page):
    if W<1024:
        await page.get_by_role('button',name=MENU,exact=True).click()
        nav=page.get_by_role('dialog').get_by_role('navigation',name='Main',exact=True)
    else: nav=page.get_by_role('navigation',name='Main',exact=True).filter(visible=True)
    link=nav.get_by_role('link',name='PlanSure',exact=True)
    await expect(link).to_be_visible(); await link.hover(trial=True); box=await link.bounding_box()  # the drawer has finished sliding in
    assert box and box['x']>=0 and box['x']+box['width']<=W+1,box
    await link.click()
    await expect(page.get_by_role('button',name='Run Check',exact=True)).to_be_visible()
    if W>=1024: await expect(nav.get_by_role('link',name='PlanSure',exact=True)).to_have_attribute('aria-current','page')
def read_pdf(path):
    from pypdf import PdfReader
    raw=Path(path).read_bytes(); assert raw[:5]==b'%PDF-' and b'%%EOF' in raw[-1024:], raw[:20]
    r=PdfReader(str(path)); pages=[pg.extract_text() for pg in r.pages]
    return r,pages,'\n'.join(pages)
async def download(page,name,ext):
    async with page.expect_download() as d:
        await page.get_by_role('button',name=name,exact=True).click()
    file=await d.value; assert file.suggested_filename.endswith(ext), file.suggested_filename
    p=OUT/f'{ext[1:]}-{W}{ext}'; await file.save_as(p); return p
async def start(browser,role='owner_admin',modules=('clients_projects','programmes'),project=False):
    world=Strict(role=role,commercial=role=='owner_admin',modules=modules)
    world.rpcs['river_access']=lambda b:{'ready':True,'owner':role=='owner_admin','ownerEstablished':True,'allowed':b.get('_tenant')==T and 'clients_projects' in modules,'emergencyOff':False,'scopes':['projects','integrity']} # explicit synthetic grants for the assessment handoff
    if W==1280:
        world.tables['user_preferences']=lambda q,u: {'appearance':'dark'}
    if project:
        world.tables['projects']=lambda q,u: [PROJECT] if q.get('id',[''])[0]==f'eq.{P}' else []
        world.tables['project_modules']=[{'module_id':'programmes','enabled':True}]
        world.rpcs['my_project_client_names']=lambda b: []
    ctx=await isolated_context(browser,viewport={'width':W,'height':1800 if W==1280 else 844})
    await ctx.route('**/*',world.handle)
    page=await ctx.new_page(); errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    return world,ctx,page,errors
async def journey(browser):
    world,ctx,page,errors=await start(browser)
    try:
        # Its own item in the OS menu (the right-hand drawer on a phone), reached from Home without opening the Project Register.
        await page.goto(f'{B}/t/{T}',wait_until='domcontentloaded')
        await open_from_menu(page)
        assert not [u for u in world.urls if u.startswith('projects?')], 'the menu route must not read the project register'
        await expect(page.get_by_role('button',name='Run Check',exact=True)).to_be_visible()
        await expect(page.get_by_role('heading',name='No check has been run in this session',exact=True)).to_be_visible()
        await expect(page.get_by_text('Session only',exact=False).first).to_be_visible()
        assert page.url.split('?')[0].endswith(f'/t/{T}/integrity'), page.url
        if W==1280: await expect(page.locator('html')).to_have_class(re.compile(r'\bdark\b'))
        passed('the dedicated Programme Integrity menu item opens the standalone checker, highlighted, with an honest empty and session-only state')
        await screenshot(page,'blank')
        await page.get_by_role('button',name='Run Check',exact=True).click()
        await expect(page.get_by_role('alert').filter(has_text='Choose the current programme file first.')).to_be_visible()
        await page.get_by_label('Current Programme',exact=True).set_input_files(upload('demo.json',DEMO))
        await expect(page.get_by_text('5 activities · 4 relationships',exact=True)).to_be_visible()
        await page.get_by_label('Revision (Optional)',exact=True).fill('Rev B')
        await page.get_by_label('Legitimate Open Starts',exact=True).fill('A100')
        await page.get_by_label('Legitimate Open Finishes',exact=True).fill('A140')
        await page.get_by_role('switch',name='Resource loading is required',exact=True).click()
        await page.get_by_role('button',name='Run Check',exact=True).click()
        result=page.get_by_role('region',name='Assessment result',exact=True)
        await expect(result.get_by_text('64.96',exact=True)).to_be_visible()
        await expect(result.get_by_text('90.13%',exact=True)).to_be_visible()
        await expect(result.get_by_text('Provisional',exact=True)).to_be_visible()
        await expect(result.get_by_role('button',name=re.compile('^Critical path test'))).to_contain_text('Not assessed')
        await expect(result.get_by_role('button',name=re.compile('^Critical Path Length Index'))).to_contain_text('Not assessed')
        passed('local worker gives the package fixture score 64.96, coverage 90.13%, provisional state and no pretend scheduler evidence')
        await result.get_by_role('button',name=re.compile('^High total float')).click()
        await expect(page.get_by_text('A130 · Drainage',exact=True).filter(visible=True)).to_be_visible()
        await expect(page.get_by_text(re.compile('Total float: 400 h')).filter(visible=True)).to_be_visible()
        passed('check opens real activity evidence with original hours and the profile day conversion')
        await result.get_by_role('button',name='Fail',exact=True).click()
        await expect(result.get_by_role('button',name=re.compile('^Finish-to-start relationships'))).to_have_count(0)
        assert 'status=fail' in page.url
        await page.get_by_label('Find A Check Or Activity',exact=True).fill('A130')
        await expect(result.get_by_role('button',name=re.compile('^High total float'))).to_be_visible()
        assert 'q=A130' in page.url
        await page.get_by_label('Find A Check Or Activity',exact=True).fill('nothingmatches')
        await expect(page.get_by_text('No checks match. Change the filter or the search.',exact=True)).to_be_visible()
        await page.get_by_label('Find A Check Or Activity',exact=True).fill('')
        await result.get_by_role('button',name='All',exact=True).click()
        passed('status filtering, activity search and no-matches state work and live in the URL')
        j=json.loads((await download(page,'Full Report (JSON)','.json')).read_text())
        assert j['report']['summary']['score']==64.96 and j['audit']['persisted'] is False and len(j['report']['checks'])==28
        csv=(await download(page,'Spreadsheet (CSV)','.csv')).read_text(encoding='utf-8-sig')
        assert 'Activity UID' in csv and 'notAssessed' in csv and 'A130' in csv
        pdf_path=await download(page,'PDF Report','.pdf')
        r,pages,text=read_pdf(pdf_path)
        assert len(pages)>=3 and len(pages)==len(r.pages), len(pages)
        for want in ['PlanSure — Programme Integrity Assessment','Synthetic construction demonstration','demo.json','No project selected','Revision','Rev B','Source format','Data date','Run date','64.96','90.13%','Provisional','not a DCMA certification',
                     'Profile and thresholds','Working hours per day','Check results','Findings and evidence by check','Critical path test','Not assessed','Total float: 400 h','Baseline comparison','About this report']:
            assert want in text,(want,text[:400])
        assert 'A130' in '\n'.join(pages[2:]), 'activity evidence should run onto later pages'
        for n,pg in enumerate(pages): assert f'Page {n+1} of {len(pages)}' in pg,(n,pg[-200:])
        # No logo is configured for this synthetic business: the business name is printed instead, and no image is embedded.
        assert 'ZZ Test Business' in pages[0] and not list(r.pages[0].images), 'typographic fallback expected'
        assert j['report']['summary']['score']==64.96 and str(j['report']['summary']['coverage']) in text
        await expect(page.get_by_text('PDF report downloaded. It has not been saved or sent to anyone.',exact=True)).to_be_visible()
        passed(f'PDF report is a genuine {len(pages)}-page PDF from the same result: header details, score, coverage, thresholds, every check, activity evidence, page numbers and name fallback')
        await page.evaluate("window.print = () => { window.__printed = true }")
        await page.get_by_role('button',name='Print',exact=True).click()
        assert await page.evaluate('window.__printed')
        passed('JSON and Excel-compatible CSV actually download, and Print invokes the browser print action')
        await screenshot(page,'result')
        await page.emulate_media(media='print')
        await page.pdf(path=str(OUT/f'print-{W}.pdf'),format='A4',print_background=True)
        await page.emulate_media(media='screen')
        # Same component survives section changes so the assessment is available to the comparison and bounded River payload.
        await section(page,'For River')
        await expect(page.get_by_role('heading',name='Findings For River',exact=True)).to_be_visible()
        payload=json.loads(await page.get_by_role('code').inner_text()) if await page.get_by_role('code').count() else json.loads(await page.get_by_label('Findings River may read',exact=True).inner_text())
        assert payload['binding']['tenantId']==T and payload['binding']['projectId'] is None
        assert all(len(f['sample'])<=15 and f['status'] not in ('pass','notApplicable') for f in payload['payload']['findings'])
        await expect(page.get_by_text('Nothing has been sent to River or to any other service.',exact=True)).to_be_visible()
        passed('River only shows bounded tenant-bound findings; no service is called')
        await section(page,'Revision Comparison')
        await expect(page.get_by_role('heading',name='No Baseline Was Supplied',exact=True)).to_be_visible()
        await section(page,'Contract Review')
        await expect(page.get_by_role('heading',name='Contract Review',exact=True)).to_be_visible()
        await page.get_by_label('Evidence You Relied On',exact=True).first.fill('Synthetic NEC4 clause 31, reviewed by the planner')
        item=page.get_by_role('listitem').filter(has=page.get_by_role('heading',name='Scope and programme inclusions',exact=True))
        await item.get_by_role('combobox',name='Your Finding',exact=True).click()
        await page.get_by_role('option',name='Reviewed',exact=True).click()
        await expect(item.get_by_text('Reviewed',exact=True).first).to_be_visible()
        await section(page,'Assessment')
        await expect(page.get_by_text('64.96',exact=True)).to_be_visible()
        j=json.loads((await download(page,'Full Report (JSON)','.json')).read_text())
        assert j['manualContractReview']['items'][0]['status']=='reviewed' and j['report']['summary']['score']==64.96
        passed('NEC4 manual review needs evidence, exports separately and never changes the score')
        baseline=json.loads(json.dumps(DEMO)); baseline['activities'][2]['finish']='2026-12-24T17:00:00'
        await page.get_by_label('Accepted Baseline (Optional)',exact=True).set_input_files(upload('accepted-a.json',baseline))
        await expect(page.get_by_text('accepted-a.json ·',exact=False).first).to_be_visible()
        await page.get_by_role('button',name='Run Check Again',exact=True).click()
        await expect(page.get_by_role('alert').filter(has_text='Confirm that the baseline file is the accepted baseline')).to_be_visible()
        await page.get_by_role('checkbox',name='I confirm this is the accepted baseline',exact=False).click()
        await page.get_by_role('button',name='Run Check Again',exact=True).click()
        await expect(page.get_by_text(re.compile('baseline accepted-a.json'))).to_be_visible()
        await section(page,'Revision Comparison')
        await expect(page.get_by_role('heading',name='Activities Changed (1)',exact=True)).to_be_visible()
        await expect(page.get_by_text('24/12/2026 17:00 → 19/02/2027 17:00',exact=False)).to_be_visible()
        await section(page,'Assessment')
        r,pages,text=read_pdf(await download(page,'PDF Report','.pdf'))
        for want in ['accepted-a.json','Activities changed (1)','24/12/2026 17:00','Manual contract review (NEC4)','Synthetic NEC4 clause 31, reviewed by the planner','64.96']: assert want in text,want
        passed('separate baseline confirmation and stable-ID revision comparison work, with original dates, and both appear in the PDF with the recorded contract review')
        await screenshot(page,'comparison')
        await section(page,'Assessment')
        # A new source file discards the earlier score; it can never be shown for another file.
        missing=json.loads(json.dumps(DEMO)); del missing['dataDate']
        await page.get_by_label('Current Programme',exact=True).set_input_files(upload('no-date.json',missing))
        await expect(page.get_by_label('Confirm The Data Date',exact=True)).to_be_visible()
        await expect(page.get_by_role('region',name='Assessment result',exact=True)).to_have_count(0)
        await page.get_by_role('button',name='Run Check',exact=True).click()
        await expect(page.get_by_role('alert').filter(has_text='Confirm the data date')).to_be_visible()
        await page.get_by_label('Confirm The Data Date',exact=True).fill('2026-12-26T17:00')
        await page.get_by_role('button',name='Run Check',exact=True).click()
        await expect(page.get_by_role('region',name='Assessment result',exact=True)).to_be_visible()
        await expect(page.get_by_role('region',name='Assessment result',exact=True).get_by_text('data date 26/12/2026 17:00 (confirmed by you)',exact=False)).to_be_visible()
        passed('missing data date stops scoring until confirmed, and changing the file clears the old score')
        # Malformed/unsupported/ambiguous cases, all through the native file picker and real reader.
        await page.get_by_label('Current Programme',exact=True).set_input_files({'name':'broken.json','mimeType':'application/json','buffer':b'{'})
        await expect(page.get_by_role('alert').filter(has_text='not valid JSON')).to_be_visible()
        await page.get_by_label('Current Programme',exact=True).set_input_files({'name':'binary.mpp','mimeType':'application/octet-stream','buffer':b'not a schedule'})
        await expect(page.get_by_role('alert').filter(has_text="can't be read here yet")).to_be_visible()
        await expect(page.get_by_role('region',name='Assessment result',exact=True)).to_have_count(0)
        passed('damaged JSON and unavailable MPP are refused, with no fake conversion or retained score')
        await page.get_by_label('Current Programme',exact=True).set_input_files(upload('demo-again.json',DEMO))
        await expect(page.get_by_text('5 activities · 4 relationships',exact=True)).to_be_visible()
        await page.get_by_label('Accepted Baseline (Optional)',exact=True).set_input_files({'name':'broken-baseline.json','mimeType':'application/json','buffer':b'{'})
        await expect(page.get_by_role('alert').filter(has_text='not valid JSON')).to_be_visible()
        await page.get_by_role('button',name='Run Check',exact=True).click()
        await expect(page.get_by_role('alert').filter(has_text="The baseline file couldn't be read.")).to_be_visible()
        await expect(page.get_by_role('region',name='Assessment result',exact=True)).to_have_count(0)
        passed('a damaged selected baseline cannot be silently ignored to produce a score')
        # Use the package synthetic XER file and add a second PROJECT row.
        xer=(FX/'synthetic.xer').read_text()
        multi=xer.replace('%T\tTASK\n','%R\t2\tOther project\t2026-12-26 17:00\n%T\tTASK\n')
        await page.get_by_label('Current Programme',exact=True).set_input_files({'name':'multi.xer','mimeType':'text/plain','buffer':multi.encode()})
        await expect(page.get_by_text('This XER holds 2 projects. Which one should be checked?',exact=True)).to_be_visible()
        await page.get_by_role('combobox',name='This XER holds 2 projects. Which one should be checked?',exact=True).click()
        await page.get_by_role('option',name='Demo (project ID 1)',exact=True).click()
        await expect(page.get_by_text('2 activities · 1 relationships',exact=True)).to_be_visible()
        await page.get_by_label('Accepted Baseline (Optional)',exact=True).set_input_files([])
        await page.get_by_label('Legitimate Open Starts',exact=True).fill('A100')
        await page.get_by_label('Legitimate Open Finishes',exact=True).fill('A110')
        await page.get_by_role('button',name='Run Check',exact=True).click()
        await expect(page.get_by_role('region',name='Assessment result',exact=True)).to_be_visible()
        await expect(page.get_by_role('heading',name=re.compile('^Import Notes'))).to_be_visible()
        await expect(page.get_by_role('button',name=re.compile('^Missing resources'))).to_contain_text('Not assessed')
        passed('multi-project XER asks which project, reads only the selected one and shows import warnings and unassessed coverage')
        # Mobile controls are never off-screen.
        for name in ['Run Check Again','PDF Report','Spreadsheet (CSV)','Full Report (JSON)','Print']:
            b=page.get_by_role('button',name=name,exact=True); await b.scroll_into_view_if_needed(); box=await b.bounding_box()
            assert box and box['x']>=0 and box['x']+box['width']<=W+1,(name,box)
        assert await page.evaluate('document.documentElement.scrollWidth <= window.innerWidth'), 'horizontal overflow'
        await screenshot(page,'xer')
        passed('all main controls fit at this width, with no page-wide horizontal overflow')
        # Refresh does not pretend to retain an assessment.
        await page.reload(wait_until='domcontentloaded')
        await expect(page.get_by_role('heading',name='No check has been run in this session',exact=True)).to_be_visible()
        assert not errors,errors
        assert world.report()
        passed('refresh returns to an honest empty session and no data request or write was forwarded')
    except Exception:
        print('FAILED at',page.url,errors); print(await page.locator('body').aria_snapshot()); await screenshot(page,'failure'); raise
    finally: await ctx.close()
async def branded(browser):
    """The business's own logo, read through the app's existing private branding path (answered here by a synthetic PNG), is placed in the PDF."""
    import base64
    png=base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==')
    for kind in ['logo','unreadable logo']:
        world,ctx,page,errors=await start(browser,role='employee',project=True)
        original=world.session
        def session(tail,u,one):
            v=original(tail,u,one)
            if tail=='tenants' and isinstance(v,dict) and 'logo_path' in v: v={**v,'logo_path':f'{T}/logo-synthetic.png'}
            return v
        world.session=session; asked=[]
        async def logo(route):
            asked.append(route.request.url)
            if '/object/sign/' in route.request.url: return await route.fulfill(status=200,content_type='application/json',body=json.dumps({'signedURL':f'/object/sign/tenant-branding/{T}/logo-synthetic.png?token=synthetic'}))
            await route.fulfill(status=200,content_type='image/png',body=png if kind=='logo' else b'not an image')
        await ctx.route('**/storage/v1/object/**',logo)
        try:
            # The old address still works and lands on the new one, keeping the project.
            await page.goto(f'{B}/t/{T}/projects/integrity?project={P}',wait_until='domcontentloaded')
            await expect(page.get_by_role('button',name='Run Check',exact=True)).to_be_visible()
            assert f'/t/{T}/integrity?project={P}' in page.url, page.url
            await page.get_by_label('Current Programme',exact=True).set_input_files(upload('demo.json',DEMO))
            await expect(page.get_by_text('5 activities · 4 relationships',exact=True)).to_be_visible()
            await page.get_by_role('button',name='Run Check',exact=True).click()
            await expect(page.get_by_role('region',name='Assessment result',exact=True)).to_be_visible()
            r,pages,text=read_pdf(await download(page,'PDF Report','.pdf'))
            images=list(r.pages[0].images)
            assert all(T in u and 'logo-synthetic.png' in u for u in asked) and asked, asked
            assert 'ZZ-26-0001' in text and 'Synthetic quay works' in text and 'Not stated' in text
            if kind=='logo': assert len(images)==1 and all(list(pg.images) for pg in r.pages), 'logo expected on every page'
            else: assert not images and 'ZZ Test Business' in pages[0], 'name fallback expected when the logo cannot be read'
            assert not errors,errors
            assert world.report()
            passed(f'{kind}: old address redirects with the project; PDF carries the selected project reference and {"the business logo on every page" if kind=="logo" else "falls back to the business name"}')
        except Exception:
            print('FAILED at',page.url,errors); print(await page.locator('body').aria_snapshot()); raise
        finally: await ctx.close()
async def menu_gates(browser):
    # The menu item follows the Programmes switch and is no longer a Project Register tool.
    for role in ['owner_admin','resource_manager','employee']:
        for modules in [('clients_projects','programmes'),('clients_projects',)]:
            w,c,p,errs=await start(browser,role=role,modules=modules)
            try:
                await p.goto(f'{B}/t/{T}',wait_until='domcontentloaded')
                if 'programmes' in modules: await open_from_menu(p); await expect(p.get_by_role('button',name='Run Check',exact=True)).to_be_visible()
                else:
                    if W<1024:
                        await p.get_by_role('button',name=MENU,exact=True).click(); nav=p.get_by_role('dialog').get_by_role('navigation',name='Main',exact=True)
                    else: nav=p.get_by_role('navigation',name='Main',exact=True).filter(visible=True)
                    await expect(nav.get_by_role('link',name='Home',exact=True)).to_be_visible()
                    await expect(nav.get_by_role('link',name='PlanSure',exact=True)).to_have_count(0)
                assert not errs,errs
                assert w.report()
                passed(f'{role}, Programmes {"on" if "programmes" in modules else "off"}: menu item {"shown and opens the checker" if "programmes" in modules else "absent"}')
            except Exception:
                print('FAILED at',p.url,errs);print(await p.locator('body').aria_snapshot());raise
            finally: await c.close()
async def gates(browser):
    for role in ['owner_admin','resource_manager','employee']:
        w,c,p,errs=await start(browser,role=role,project=True)
        try:
            await p.goto(f'{B}/t/{T}/integrity?project={P}',wait_until='domcontentloaded')
            await expect(p.get_by_role('button',name='Run Check',exact=True)).to_be_visible()
            await expect(p.get_by_role('link',name='← ZZ-26-0001 Synthetic quay works · Programmes',exact=True)).to_be_visible()
            assert not errs,errs
            reads=[u for u in w.urls if u.startswith('projects?')]
            assert reads and all('tenant_id=eq.'+T in u and 'id=eq.'+P in u and ('select=id%2Creference%2Cname' in u or 'select=id%2C+reference%2C+name' in u) for u in reads), reads
            # Another tenant / unassigned project returns nothing through the same mocked restricted read.
            await p.goto(f'{B}/t/{T}/integrity?project={U(78)}',wait_until='domcontentloaded')
            await expect(p.get_by_role('heading',name="This Project Isn't Available To You",exact=True)).to_be_visible()
            await expect(p.get_by_role('button',name='Run Check',exact=True)).to_have_count(0)
            await expect(p.get_by_label('Current Programme',exact=True)).to_have_count(0)
            assert w.report()
            passed(f'{role}: readable assigned project allowed, unavailable/cross-tenant project never labelled or checked')
        except Exception:
            print('FAILED at',p.url,errs);print(await p.locator('body').aria_snapshot());raise
        finally: await c.close()
    for modules in [('clients_projects',),('clients_projects','programmes')]:
        w,c,p,errs=await start(browser,modules=modules,project=True)
        if 'programmes' in modules: w.tables['project_modules']=[]
        try:
            await p.goto(f'{B}/t/{T}/integrity?project={P}',wait_until='domcontentloaded')
            title="Programmes Isn't Switched On" if 'programmes' not in modules else "Programmes Isn't Switched On For This Project"
            await expect(p.get_by_role('heading',name=title,exact=True)).to_be_visible()
            await expect(p.get_by_role('button',name='Run Check',exact=True)).to_have_count(0)
            assert w.report()
            passed(f'module gate: {title}')
        except Exception:
            print('FAILED at',p.url,errs);print(await p.locator('body').aria_snapshot());raise
        finally: await c.close()
async def restricted(browser):
    for state in ['suspended','invited','removed','tenant suspended']:
        w,c,p,errs=await start(browser)
        original=w.session
        def session(tail,u,one):
            v=original(tail,u,one)
            if tail=='tenant_memberships' and isinstance(v,dict):
                v={**v,'status':state if state!='tenant suspended' else 'active'}
            if tail=='tenants' and state=='tenant suspended' and isinstance(v,dict): v={**v,'status':'suspended'}
            return v
        w.session=session
        try:
            await p.goto(f'{B}/t/{T}/integrity',wait_until='domcontentloaded')
            await expect(p.get_by_role('heading',name=re.compile("You can't use|Access|Business suspended|This business|not available",re.I)).first).to_be_visible()
            await expect(p.get_by_label('Current Programme',exact=True)).to_have_count(0)
            assert w.report()
            passed(f'{state}: no programme file controls')
        except Exception:
            print('FAILED at',p.url,errs);print(await p.locator('body').aria_snapshot());raise
        finally: await c.close()
    # A signed-out client/visitor has no staff session and is taken to the existing sign-in page.
    c=await browser.new_context(viewport={'width':W,'height':1800 if W==1280 else 844})
    w=Strict(modules=('clients_projects','programmes'))
    await c.route('**/*',w.handle)
    p=await c.new_page()
    try:
        await p.goto(f'{B}/t/{T}/integrity',wait_until='domcontentloaded')
        await expect(p.get_by_role('button',name='Sign In',exact=True)).to_be_visible()
        await expect(p.get_by_label('Current Programme',exact=True)).to_have_count(0)
        assert '/auth' in p.url and w.report()
        passed('signed-out visitor/client: existing sign-in gate, no file controls or private data')
    except Exception:
        print('FAILED at',p.url);print(await p.locator('body').aria_snapshot());raise
    finally: await c.close()

async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(headless=True)
        await journey(b);await branded(b);await menu_gates(b);await gates(b);await restricted(b);await b.close()
    print(f'{OK} checks passed at {W}')
asyncio.run(main())
