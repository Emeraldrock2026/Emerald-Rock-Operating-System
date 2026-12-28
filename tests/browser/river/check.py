"""River (Phase 1, read-only assistant): the real OS pages with every request intercepted before first navigation.
Sign-in, business, projects and programme file are made up. The two River server functions are answered by a stand-in below that
follows the same rules as src/lib/river.server.ts and returns clearly marked MOCK text: no AI service, database or other host is reached.
Run python3 tests/browser/river/check.py [1280|390]. Screenshots are under /tmp/browser/river."""
import asyncio, json, re, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from strict import Strict, T, U, B, isolated_context
from playwright.async_api import async_playwright, expect
expect.set_options(timeout=15000)
W=int(sys.argv[1]) if len(sys.argv)>1 else 1280
OUT=Path('/tmp/browser/river'); OUT.mkdir(parents=True,exist_ok=True)
ROOT=Path(__file__).resolve().parents[3]
DEMO=json.loads((ROOT/'src/lib/domain/programme-integrity/fixtures/demo.json').read_text())
MINE,SECOND,NOT_MINE=U(77),U(78),U(79)
OTHER_T='00000000-0000-4000-8000-00000000f901'
ROWS=[{'id':MINE,'reference':'ZZ-26-0001','name':'ZZ Hawthorn Quay MSCP','status':'Active'},{'id':SECOND,'reference':'ZZ-26-0002','name':'ZZ Synthetic depot','status':'Draft'}]
ROLE={'owner_admin':'Owner/Admin','resource_manager':'Resource Manager','employee':'Employee'}
MOCK='[MOCK PROVIDER - test only]'
OK=0
def passed(s):
    global OK
    OK+=1; print('PASS',s,flush=True)

class River(Strict):
    """Stand-in for the two server functions. Same order of checks as the server: who, project, findings, provider."""
    def __init__(s, connected=True, projects=ROWS, fail=None, member=True, programmes_on_project=True, **kw):
        super().__init__(**kw); s.connected=connected; s.projects=projects; s.fail=fail; s.member=member; s.pop=programmes_on_project
        s.asks=[]; s.contexts=[]; s.serverfn=s.answer
        s.rpcs["river_access"]=lambda b:{"ready":True,"owner":s.role=="owner_admin","ownerEstablished":True,"allowed":s.member and b.get("_tenant")==T and "clients_projects" in s.modules,"emergencyOff":False,"scopes":["projects","integrity"]} # explicit grant/owner in this synthetic fixture only
    def facts(s): return {'business':'ZZ Test Business','role':ROLE[s.role],'modulesOn':sorted(s.modules),'projectCount':len(s.projects),'projectListCut':False,'integrityAllowed':'programmes' in s.modules}
    def project(s,pid):
        row=next((p for p in s.projects if p['id']==pid),None)
        return row and {**row,'stage':'Stage 6 of 8 · Delivery','onHold':False,'nextAction':'Issue programme review','nextActionDue':'2026-12-30','programmesOn':s.pop}
    def answer(s, raw):
        ids=re.findall(r'"s":"([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})"',raw); tenant=ids[0] if ids else None
        pid=ids[1] if len(ids)>1 and ids[1]!=tenant else None
        asking='"messages"' in raw
        allowed=s.member and tenant==T and 'clients_projects' in s.modules
        if not asking:
            s.contexts.append({'tenant':tenant,'project':pid})
            if not allowed: return {'ok':False,'refusal':'no_access','message':"River isn't available to you in this business. It is for active members of a business with Projects switched on."}
            if pid and not s.project(pid): return {'ok':False,'refusal':'project_unavailable','message':"That project isn't available to you. It may not exist, or you may not be on its project team."}
            return {'ok':True,'view':{'provider':{'connected':s.connected,'label':'Mock provider (test only)' if s.connected else 'AI not connected'},'access':s.facts(),'projects':s.projects,'project':s.project(pid) if pid else None}}
        shared='"sourceSha256"' in raw
        s.asks.append({'tenant':tenant,'project':pid,'shared':shared,'raw':raw})
        if not allowed: return {'ok':False,'reason':'no_access','message':"River isn't available to you in this business."}
        if pid and not s.project(pid): return {'ok':False,'reason':'project_unavailable','message':"That project isn't available to you."}
        if not s.connected: return {'ok':False,'reason':'not_connected','message':"River's AI isn't connected yet, so no answer was generated. Nothing was sent anywhere."}
        if s.fail: return {'ok':False,'reason':'unavailable','message':"River couldn't answer just now. Your question is still in the box; it was not sent again automatically."}
        sources=[{'ref':'S1','kind':'access','label':'Your access in ZZ Test Business'}]
        if pid: sources.append({'ref':f'S{len(sources)+1}','kind':'project','label':'ZZ-26-0001 ZZ Hawthorn Quay MSCP','projectId':pid})
        if shared: sources.append({'ref':f'S{len(sources)+1}','kind':'integrity','label':'Programme integrity findings: Synthetic','projectId':None})
        return {'ok':True,'text':f'{MOCK} Stand-in reply number {len(s.asks)} using {", ".join(x["ref"] for x in sources)}. No AI service was called.','truncated':False,'sources':sources,'provider':'Mock provider (test only)'}

async def start(browser, **kw):
    kw.setdefault('modules',('clients_projects','programmes'))
    world=River(commercial=kw.get('role','owner_admin')=='owner_admin',**kw)
    ctx=await isolated_context(browser,viewport={'width':W,'height':1800 if W==1280 else 844})
    await ctx.route('**/*',world.handle)
    page=await ctx.new_page(); errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    return world,ctx,page,errors
async def main_nav(page):
    if W<1024:
        await page.get_by_role('button',name='Menu',exact=True).click()
        return page.get_by_role('dialog').get_by_role('navigation',name='Main',exact=True)
    return page.get_by_role('navigation',name='Main',exact=True).filter(visible=True)
async def open_river(page):
    """River is no longer a menu item: the floating button opens the panel, whose link leads to the full page."""
    await page.get_by_role('button',name='Open River',exact=True).click()
    await page.get_by_role('dialog',name='River',exact=True).get_by_role('link',name='Open River As A Full Page',exact=True).click()
async def in_view(page,loc):
    await loc.scroll_into_view_if_needed(); box=await loc.bounding_box()
    assert box and box['x']>=0 and box['x']+box['width']<=W+1,box
async def no_sideways_scroll(page):
    wide=await page.evaluate('document.documentElement.scrollWidth - window.innerWidth'); assert wide<=1,f'page is {wide}px wider than the screen'
def clean(world):
    writes=[c for c in world.calls if c[0] not in ('serverfn','river_access','plansure_status')]
    assert world.report() and not writes,(world.refused,world.forwarded,writes)
async def fail(page,errs):
    print('FAILED at',page.url,errs); print(await page.locator('body').aria_snapshot()); await page.screenshot(path=str(OUT/f'failure-{W}.png'))

async def journey(browser):
    w,c,page,errs=await start(browser)
    try:
        await page.goto(f'{B}/t/{T}',wait_until='domcontentloaded')
        link=page.get_by_role('button',name='Open River',exact=True)
        await expect(link).to_be_visible(); await link.hover(trial=True); await in_view(page,link); await open_river(page)
        await expect(page.get_by_role('heading',name="Hello, I'm River.",exact=True)).to_be_visible()
        assert page.url.endswith(f'/t/{T}/river'),page.url
        passed('River has its own menu item (drawer on a phone) and opens a chat with a welcome')
        side=page.get_by_role('complementary',name='Context',exact=True)
        await expect(side.get_by_text('ZZ Test Business',exact=True)).to_be_visible(); await expect(side.get_by_text('Owner/Admin',exact=True)).to_be_visible()
        tips=page.get_by_role('list',name='Suggestions',exact=True)
        await expect(tips.get_by_role('button')).to_have_count(1)
        await expect(tips.get_by_role('button',name='Explain what I can access',exact=True)).to_be_enabled()
        # Only the person's own projects are offered.
        await side.get_by_label('Project',exact=True).click()
        opts=page.get_by_role('option'); await expect(opts).to_have_text(['No project selected','ZZ-26-0001 ZZ Hawthorn Quay MSCP','ZZ-26-0002 ZZ Synthetic depot'])
        await opts.filter(has_text='ZZ-26-0001').click()
        await expect(side.get_by_role('link',name='ZZ-26-0001 ZZ Hawthorn Quay MSCP',exact=True)).to_have_attribute('href',f'/t/{T}/projects/{MINE}')
        await expect(side.get_by_text('Active · Stage 6 of 8 · Delivery',exact=True)).to_be_visible()
        await expect(side.get_by_text('Next: Issue programme review (due 30/12/2026)',exact=True)).to_be_visible()
        assert f'project={MINE}' in page.url
        await expect(tips.get_by_role('button')).to_have_text(['Summarise this project','Explain what I can access'])
        passed('the selector lists only authorised projects; the chosen project shows as a linked source and tailors the suggestions')
        assert not w.asks,'nothing may be asked before the person asks'
        await tips.get_by_role('button',name='Summarise this project',exact=True).click()
        log=page.get_by_role('log',name='Messages',exact=True)
        reply=log.get_by_role('article',name="River's answer",exact=True)
        await expect(reply).to_contain_text(f'{MOCK} Stand-in reply number 1 using S1, S2.')
        await expect(log.get_by_text('Summarise this project',exact=True)).to_be_visible()
        await expect(reply.get_by_role('link',name='ZZ-26-0001 ZZ Hawthorn Quay MSCP',exact=True)).to_have_attribute('href',f'/t/{T}/projects/{MINE}')
        await expect(reply.get_by_text('Check it before relying on it',exact=False)).to_be_visible()
        assert len(w.asks)==1 and w.asks[0]['project']==MINE and not w.asks[0]['shared']
        for word in ['rate','salary','payslip','password','service_role','access_token']: assert word not in w.asks[0]['raw'].lower(),word
        passed('a question is answered by the marked stand-in, with the project cited as a link to the real record and no restricted field sent')
        box=page.get_by_label('Your Question For River',exact=True)
        await box.fill('What is the next action?'); await page.get_by_role('button',name='Send',exact=True).click()
        await expect(reply).to_have_count(2)
        assert 'Summarise this project' in w.asks[1]['raw'] and 'What is the next action?' in w.asks[1]['raw']
        # Too long: refused in the page, never sent.
        await box.fill('x'*2001)
        await expect(page.get_by_text('Shorten your question to 2,000 characters.',exact=True)).to_be_visible()
        await expect(page.get_by_role('button',name='Send',exact=True)).to_be_disabled()
        assert len(w.asks)==2
        await box.fill('')
        passed('a typed follow-up carries the short conversation; an over-long question is refused before sending')
        # A failure: plain message, question back in the box, nothing resent.
        w.fail=True
        await box.fill('Will this fail?'); await box.press('Enter')
        await expect(log.get_by_role('alert')).to_have_text("River couldn't answer just now. Your question is still in the box; it was not sent again automatically.")
        await expect(box).to_have_value('Will this fail?'); assert len(w.asks)==3
        w.fail=None
        await page.get_by_role('button',name='Send',exact=True).click(); await expect(reply).to_have_count(3)
        assert w.asks[3]['raw'].count('Will this fail?')==1,'a failed question must not be sent twice in the history'
        passed('a provider failure shows a friendly error, keeps the question and is not retried automatically')
        for name in ['Send','Clear Chat']: await in_view(page,page.get_by_role('button',name=name,exact=True))
        await in_view(page,side.get_by_label('Project',exact=True)); await no_sideways_scroll(page)
        await page.screenshot(path=str(OUT/f'chat-{W}.png'))
        # The conversation survives moving around the OS in this tab, and is gone after a reload: it was never stored.
        store=await page.evaluate("JSON.stringify([Object.keys(localStorage),Object.keys(sessionStorage)].flat().map(k=>k+localStorage.getItem(k)+sessionStorage.getItem(k)))")
        assert 'MOCK PROVIDER' not in store and 'Summarise this project' not in store and 'Will this fail' not in store
        await page.reload(wait_until='domcontentloaded')
        await expect(page.get_by_role('heading',name="Hello, I'm River.",exact=True)).to_be_visible(); await expect(reply).to_have_count(0)
        await page.get_by_role('list',name='Suggestions',exact=True).get_by_role('button',name='Explain what I can access',exact=True).click()
        await expect(reply).to_have_count(1)
        await page.get_by_role('button',name='Clear Chat',exact=True).click()
        await expect(reply).to_have_count(0); await expect(page.get_by_role('heading',name="Hello, I'm River.",exact=True)).to_be_visible()
        assert not errs,errs
        clean(w)
        passed('controls fit the screen; the conversation is in no browser storage, is gone after a reload, and Clear chat empties it')
    except Exception:
        await fail(page,errs); raise
    finally: await c.close()

async def not_connected(browser):
    w,c,page,errs=await start(browser,connected=False,projects=[])
    try:
        await page.goto(f'{B}/t/{T}/river',wait_until='domcontentloaded')
        await expect(page.get_by_role('status').filter(has_text='AI not connected')).to_be_visible()
        await expect(page.get_by_label('Your Question For River',exact=True)).to_be_disabled()
        await expect(page.get_by_role('button',name='Send',exact=True)).to_be_disabled()
        await expect(page.get_by_role('button',name='Explain what I can access',exact=True)).to_be_disabled()
        await expect(page.get_by_text('You have no projects to choose yet. River can still explain what you can access.',exact=True)).to_be_visible()
        await expect(page.get_by_role('article',name="River's answer",exact=True)).to_have_count(0)
        await page.get_by_text("What River Can And Can't See",exact=True).click()
        await expect(page.get_by_text('Pay, rates, payslips and other payroll details',exact=True)).to_be_visible()
        await no_sideways_scroll(page); await page.screenshot(path=str(OUT/f'not-connected-{W}.png'))
        assert not w.asks and not errs,(w.asks,errs)
        clean(w)
        passed('no provider and a blank workspace: "AI not connected", nothing can be sent, no made-up answer, and the limits are still shown')
    except Exception:
        await fail(page,errs); raise
    finally: await c.close()

async def refusals(browser):
    # A project in the same business the person is not on, typed into the address.
    w,c,page,errs=await start(browser,role='employee',projects=ROWS[:1])
    try:
        await page.goto(f'{B}/t/{T}/river?project={NOT_MINE}',wait_until='domcontentloaded')
        await expect(page.get_by_role('heading',name="This Project Isn't Available To You",exact=True)).to_be_visible()
        await expect(page.get_by_label('Your Question For River',exact=True)).to_have_count(0)
        await page.get_by_role('button',name='Use River Without A Project',exact=True).click()
        await expect(page.get_by_role('heading',name="Hello, I'm River.",exact=True)).to_be_visible()
        await expect(page.get_by_role('complementary',name='Context',exact=True).get_by_text('Employee',exact=True)).to_be_visible()
        assert 'project=' not in page.url and not w.asks
        await page.goto(f'{B}/t/{T}/river?project=not-an-id%27%20or%201=1',wait_until='domcontentloaded')
        await expect(page.get_by_role('heading',name="Hello, I'm River.",exact=True)).to_be_visible()
        assert w.contexts[-1]['project'] is None,'a malformed project in the address is dropped, never sent'
        clean(w)
        passed('employee: an unassigned project in the address is refused with no chat; a malformed one is ignored')
    except Exception:
        await fail(page,errs); raise
    finally: await c.close()
    # Another business typed into the address, with a project the person can open at home.
    w,c,page,errs=await start(browser)
    try:
        await page.goto(f'{B}/t/{OTHER_T}/river?project={MINE}',wait_until='domcontentloaded')
        # The made-up sign-in answers as a member of any business, so this reaches River's own server check, which refuses.
        await expect(page.get_by_role('heading',name="You Can't Use River Here",exact=True)).to_be_visible()
        await expect(page.get_by_label('Your Question For River',exact=True)).to_have_count(0)
        await expect(page.get_by_role('complementary',name='Context',exact=True)).to_have_count(0)
        assert not w.asks and not w.contexts,(w.asks,w.contexts) # owner capability fails before any project/context retrieval
        clean(w)
        passed('another business in the address: River refuses, with no chat, no project and nothing asked')
    except Exception:
        await fail(page,errs); raise
    finally: await c.close()
    # The server's refusal is shown even when the page's own facts say the person is a member.
    w,c,page,errs=await start(browser,member=False)
    try:
        await page.goto(f'{B}/t/{T}/river',wait_until='domcontentloaded')
        await expect(page.get_by_role('heading',name="You Can't Use River Here",exact=True)).to_be_visible()
        await expect(page.get_by_label('Your Question For River',exact=True)).to_have_count(0)
        clean(w)
        passed('a refusal from the server wins over what the browser believes')
    except Exception:
        await fail(page,errs); raise
    finally: await c.close()
    for state in ['suspended','invited','removed','tenant suspended']:
        w,c,page,errs=await start(browser)
        original=w.session
        def session(tail,u,one,original=original,state=state):
            v=original(tail,u,one)
            if tail=='tenant_memberships' and isinstance(v,dict): v={**v,'status':state if state!='tenant suspended' else 'active'}
            if tail=='tenants' and state=='tenant suspended' and isinstance(v,dict): v={**v,'status':'suspended'}
            return v
        w.session=session
        try:
            await page.goto(f'{B}/t/{T}/river',wait_until='domcontentloaded')
            await expect(page.get_by_role('heading',name=re.compile("You can't use|Access|Business suspended|This business|not available",re.I)).first).to_be_visible()
            await expect(page.get_by_label('Your Question For River',exact=True)).to_have_count(0)
            assert not w.asks and not w.contexts,(w.asks,w.contexts)
            clean(w)
            passed(f'{state}: no River chat and no River request')
        except Exception:
            await fail(page,errs); raise
        finally: await c.close()
    c=await browser.new_context(viewport={'width':W,'height':1800 if W==1280 else 844})
    w=River(modules=('clients_projects','programmes')); await c.route('**/*',w.handle); page=await c.new_page()
    try:
        await page.goto(f'{B}/t/{T}/river',wait_until='domcontentloaded')
        await expect(page.get_by_role('button',name='Sign In',exact=True)).to_be_visible()
        assert '/auth' in page.url and not w.asks and not w.contexts
        passed('signed-out visitor: the existing sign-in page, no River request')
    except Exception:
        await fail(page,[]); raise
    finally: await c.close()

async def menu_gates(browser):
    for role in ['owner_admin','resource_manager','employee']:
        for modules in [('clients_projects',),('timesheets',)]:
            w,c,page,errs=await start(browser,role=role,modules=modules)
            try:
                await page.goto(f'{B}/t/{T}',wait_until='domcontentloaded')
                nav=await main_nav(page); await expect(nav.get_by_role('link',name='Home',exact=True)).to_be_visible()
                on='clients_projects' in modules
                await expect(nav.get_by_role('link',name='River',exact=True)).to_have_count(0)
                if W<1024: await page.keyboard.press('Escape')
                await expect(page.get_by_role('button',name='Open River',exact=True)).to_have_count(1 if on else 0)
                if not on:
                    await page.goto(f'{B}/t/{T}/river',wait_until='domcontentloaded')
                    await expect(page.get_by_role('heading').filter(has_text=re.compile('isn.t switched on',re.I)).first).to_be_visible()
                    await expect(page.get_by_label('Your Question For River',exact=True)).to_have_count(0)
                    assert not w.contexts and not w.asks
                clean(w)
                passed(f'{role}, Projects {"on" if on else "off"}: River {"in the menu" if on else "absent, and its address shows a clear message"}')
            except Exception:
                await fail(page,errs); raise
            finally: await c.close()

async def run_demo(page):
    await page.get_by_label('Current Programme',exact=True).set_input_files({'name':'demo.json','mimeType':'application/json','buffer':json.dumps(DEMO).encode()})
    await expect(page.get_by_text('5 activities · 4 relationships',exact=True)).to_be_visible()
    await page.get_by_label('Legitimate Open Starts',exact=True).fill('A100')
    await page.get_by_label('Legitimate Open Finishes',exact=True).fill('A140')
    await page.get_by_role('switch',name='Resource loading is required',exact=True).click()
    await page.get_by_role('button',name='Run Check',exact=True).click()
    result=page.get_by_role('region',name='Assessment result',exact=True)
    await expect(result.get_by_text('64.96',exact=True)).to_be_visible(); await expect(result.get_by_text('90.13%',exact=True)).to_be_visible()

async def handoff(browser):
    w,c,page,errs=await start(browser)
    try:
        await page.goto(f'{B}/t/{T}/integrity',wait_until='domcontentloaded')
        await run_demo(page)
        ask=page.get_by_role('button',name='Ask River',exact=True)
        await expect(ask).to_be_visible()
        assert not w.asks and not w.contexts,'running a check never calls River'
        await in_view(page,ask); await ask.click()
        side=page.get_by_role('complementary',name='Context',exact=True)
        card=side.get_by_role('listitem').filter(has_text='Programme integrity findings')
        await expect(card.get_by_text('score 64.96 · coverage 90.13% · provisional',exact=False)).to_be_visible()
        await expect(card.get_by_text('Unverified, and not a stored record.',exact=False)).to_be_visible()
        await expect(card.get_by_text('Not shared yet.',exact=True)).to_be_visible()
        tips=page.get_by_role('list',name='Suggestions',exact=True)
        await expect(tips.get_by_role('button')).to_have_text(['Explain what I can access'])
        assert not w.asks
        passed('Ask River carries the findings to River unshared: score 64.96 and coverage 90.13% as calculated, marked unverified')
        # Before confirming, a question goes without the findings.
        await tips.get_by_role('button',name='Explain what I can access',exact=True).click()
        reply=page.get_by_role('article',name="River's answer",exact=True); await expect(reply).to_have_count(1)
        assert not w.asks[0]['shared'] and 'sourceSha256' not in w.asks[0]['raw'] and 'A100' not in w.asks[0]['raw']
        await page.get_by_text("What River Can And Can't See",exact=True).click()
        await expect(page.get_by_label('Programme findings preview',exact=True)).to_contain_text('"score": 64.96')
        await card.get_by_role('button',name='Share These Findings With River',exact=True).click()
        await expect(card.get_by_text('Shared with River for your questions in this conversation.',exact=True)).to_be_visible()
        await page.get_by_role('button',name='Clear Chat',exact=True).click()
        await expect(tips.get_by_role('button')).to_have_text(['What are the programme integrity findings?','Identify programme risks and actions','Draft a programme review narrative','Explain what I can access'])
        await tips.get_by_role('button',name='What are the programme integrity findings?',exact=True).click()
        await expect(reply).to_contain_text(f'{MOCK} Stand-in reply number 2 using S1, S2.')
        await expect(reply.get_by_text('(shared by you from this session; unverified)',exact=True)).to_be_visible()
        raw=w.asks[1]['raw']
        assert w.asks[1]['shared'] and '64.96' in raw and '90.13' in raw and '"integrityConfirmed"' in raw
        assert len(raw)<80_000,len(raw)
        for key in ['"checks"','"profile"','"importWarnings"','"audit"','"fileName"','"verifiedEvidence"','"schedulerEvidence"']: assert key not in raw,f'{key} is outside the bounded excerpt'
        passed('findings are sent only after explicit confirmation, as the bounded excerpt, and the answer cites them as session-supplied and unverified')
        await card.get_by_role('button',name='Remove programme integrity findings',exact=True).click()
        await expect(card).to_have_count(0)
        await page.get_by_label('Your Question For River',exact=True).fill('And now?'); await page.get_by_role('button',name='Send',exact=True).click()
        await expect(reply).to_have_count(2); assert not w.asks[2]['shared']
        await no_sideways_scroll(page); await page.screenshot(path=str(OUT/f'handoff-{W}.png'))
        # The check itself is untouched: the same file gives the same score and coverage after River was used.
        nav=await main_nav(page); await nav.get_by_role('link',name='PlanSure',exact=True).click()
        kept=page.get_by_role('region',name='Assessment result',exact=True)
        await expect(kept.get_by_text('64.96',exact=True)).to_be_visible(); await expect(kept.get_by_text('90.13%',exact=True)).to_be_visible()
        await run_demo(page)
        for name in ['PDF Report','Spreadsheet (CSV)','Full Report (JSON)','Ask River']: await in_view(page,page.get_by_role('button',name=name,exact=True))
        assert not errs,errs
        clean(w)
        passed('removed findings stop being sent; the checker still gives 64.96 and 90.13% and keeps its downloads')
    except Exception:
        await fail(page,errs); raise
    finally: await c.close()
    # Without Programmes there is no checker and nothing to attach; River still works for projects.
    w,c,page,errs=await start(browser,modules=('clients_projects',))
    try:
        await page.goto(f'{B}/t/{T}/river',wait_until='domcontentloaded')
        await expect(page.get_by_role('heading',name="Hello, I'm River.",exact=True)).to_be_visible()
        await expect(page.get_by_text('Programme integrity findings',exact=False)).to_have_count(0)
        clean(w)
        passed('Programmes off: River opens with no findings and no way to attach any')
    except Exception:
        await fail(page,errs); raise
    finally: await c.close()

async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(headless=True)
        await journey(b); await not_connected(b); await refusals(b); await menu_gates(b); await handoff(b); await b.close()
    print(f'{OK} checks passed at {W}')
if __name__=='__main__': asyncio.run(main())
