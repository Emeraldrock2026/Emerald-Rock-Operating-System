"""Library integration: editable crib cards, River's Library look-up and Assist With River, on the real OS pages with every
request intercepted. People, documents and the "AI" are made up and held in this script; the stand-ins follow the database rules
that tests/db/local/library_guidance.py checks for real. No AI service is called and nothing reaches the database.
Run python3 tests/browser/library/integration.py [1280|390]."""
import asyncio, json, re, sys
from pathlib import Path
from urllib.parse import urlparse
sys.path.insert(0, str(Path(__file__).resolve().parents[1])); sys.path.insert(0, str(Path(__file__).resolve().parent))
from strict import T, U, B, isolated_context, Refuse, refusal
from check import Lib, rev, W, ME, EMP
from playwright.async_api import async_playwright, expect
expect.set_options(timeout=15000)
OUT=Path('/tmp/browser/library'); OUT.mkdir(parents=True,exist_ok=True)
OK=0; MOCK='[MOCK PROVIDER]'
def passed(s):
    global OK
    OK+=1; print('PASS',s,flush=True)

class World(Lib):
    """Adds the guidance cards, River's gate and River's server calls to the Library stand-in."""
    def __init__(s, scopes=('projects','integrity'), connected=False, **kw):
        super().__init__(**kw); s.scopes=list(scopes); s.connected=connected; s.cards={}; s.saves=[]; s.fn=[]; s.still=None; s.people=[]; s.ctl=[]; s.path=''; s.ref=''
        s.rpcs['crib_cards']=s.crib; s.rpcs['crib_card_save']=s.crib_save; s.rpcs['crib_card_reset']=s.crib_reset; s.serverfn=s.server
        s.rpcs['river_access']=lambda b:{'ready':True,'owner':s.admin,'ownerEstablished':True,'allowed':bool(s.scopes),'emergencyOff':False,'scopes':s.scopes}
    def crib(s,b):
        out=[]
        for k,c in s.cards.items():
            docs=[{'id':d['id'],'reference':d['reference'],'title':d['title'],'rev_no':d['current']['rev_no']} for i in c['documents'] for d in [s.docs.get(i)] if d and d['state']=='active' and d['current'] and s.readable(d)]
            out.append({'key':k,'title':c['title'],'how':c['how'],'rules':c['rules'],'version':c['v'],'documents':docs,'selected':c['documents'] if s.admin else None})
        return {'admin':s.admin,'cards':out}
    def crib_save(s,b):
        s.saves.append(('save',b))
        if not s.admin: raise Refuse(refusal('NOT_AUTHORISED','only an Owner/Admin can change guidance cards'))
        old=s.cards.get(b['_key'])
        if (old['v'] if old else 0)!=b['_version']: raise Refuse(refusal('STALE_RECORD','changed'))
        s.cards[b['_key']]={**b['_content'],'v':(old['v'] if old else 0)+1}; return {'key':b['_key'],'version':s.cards[b['_key']]['v']}
    def crib_reset(s,b):
        s.saves.append(('reset',b))
        if not s.admin: raise Refuse(refusal('NOT_AUTHORISED','no'))
        s.cards.pop(b['_key'],None); return None
    def extracts(s):
        out=[]
        for d in s.docs.values():
            if d['state']=='active' and d['current'] and s.readable(d):
                out.append({'docId':d['id'],'reference':d['reference'],'title':d['title'],'revNo':d['current']['rev_no'],'issuedOn':'2026-12-01','classification':d['classification'],'externalOk':d['classification'] in('public','internal'),'section':1,'heading':'Purpose','extract':d['current']['content'][0]['body']})
        return out
    async def handle(s, route):
        s.path=urlparse(route.request.url).path; s.ref=urlparse(route.request.headers.get('referer') or '').path
        await super().handle(route)
    def server(s, raw):
        lib='library' in s.scopes
        if '"docIds"' in raw:
            s.fn.append(('still',raw)); cur={e['docId']:e['revNo'] for e in s.extracts()} if lib else {}
            return cur if s.still is None else {k:v for k,v in cur.items() if k in s.still}
        if '"query"' in raw:
            s.fn.append(('find',raw))
            if not lib: return {'ok':False,'reason':'library_off','message':"River's Library access isn't switched on for you."}
            return {'ok':True,'query':'mileage','extracts':s.extracts()}
        if '"instruction"' in raw:
            s.fn.append(('assist',raw))
            if not lib: return {'ok':False,'reason':'no_access','message':'River can only help the author with an open draft.'}
            if not s.connected: return {'ok':False,'reason':'not_connected','message':"River's AI isn't connected yet, so no answer was generated. Nothing was sent anywhere."}
            return {'ok':True,'text':f'{MOCK} ZZ suggested wording for review.','truncated':False,'provider':'Mock provider (test only)','sectionSent':'ZZ draft wording' in raw}
        if '"userId"' in raw and '"on"' in raw:
            s.fn.append(('set_library',raw)); s.people=[] if s.people else [s.me]; return {'ok':True}
        if s.ref.endswith('/control-centre'):
            if s.path not in s.ctl: s.ctl.append(s.path)
            if s.ctl.index(s.path)==0: return {'ok':True,'view':{'settings':{'emergency_off':False,'request_limit':None,'input_char_limit':None,'output_token_limit':None,'requested_credit_budget':None,'version':0},'people':[{'userId':EMP,'label':'ZZ Dee Staff','role':'employee','scopes':[],'version':0}],'events':[],'provider':'off','creditCeilingVerified':False,'usage':None}}
            return {'ok':True,'me':s.me,'people':s.people}
        s.fn.append(('context',raw))
        if not s.scopes: return {'ok':False,'refusal':'no_access','message':"River isn't available to you in this business."}
        return {'ok':True,'view':{'provider':{'connected':s.connected,'label':'Mock provider (test only)' if s.connected else 'AI not connected'},'access':{'business':'ZZ Test Business','role':'Owner/Admin' if s.admin else 'Employee','modulesOn':['Clients & Projects'],'projectCount':0,'projectListCut':False,'integrityAllowed':False,'libraryAllowed':lib},'projects':[],'project':None}}

async def start(browser, **kw):
    w=World(**kw); ctx=await isolated_context(browser,viewport={'width':W,'height':1800 if W==1280 else 844})
    await ctx.route('**/*',w.handle); page=await ctx.new_page(); errs=[]; page.on('pageerror',lambda e: errs.append(str(e)))
    return w,ctx,page,errs
async def fail(page,errs):
    print('FAILED at',page.url,errs); snap=await page.locator('body').aria_snapshot(); i=snap.find('Library Access'); print(snap[max(0,i-200):i+1500] if i>=0 else snap[-2500:]); await page.screenshot(path=str(OUT/f'integration-failure-{W}.png'))
def shelf(w):
    pub=w.add('ZZOP-0001','ZZ Expenses Procedure',current=rev(2,'published',content=[{'heading':'Purpose','body':'How ZZ mileage claims are made.'}]))
    conf=w.add('ZZOP-0002','ZZ SECRET Pricing Note',current=rev(1,'published',id=U(451),content=[{'heading':'Purpose','body':'ZZ-SECRET margin wording.'}]),cls='confidential',owner=ME,author=ME)
    draft=w.add('ZZOP-0003','ZZ SECRET Draft Only',working=rev(1,'draft',id=U(452),title='ZZ SECRET Draft Only',content=[{'heading':'Purpose','body':'ZZ draft wording'}],change_description=''))
    return pub,conf,draft
bulb=lambda page,title: page.get_by_role('button',name=f'Guidance For {title}',exact=True).filter(visible=True)
card=lambda page,title: page.get_by_role('group',name=f'Crib Card: {title}',exact=True)

async def cards(browser):
    w,c,page,errs=await start(browser)
    pub,conf,draft=shelf(w)
    try:
        await page.goto(f'{B}/t/{T}/time?view=expenses',wait_until='domcontentloaded')
        await bulb(page,'Expenses').click()
        await expect(card(page,'Expenses')).to_contain_text('Mileage on new work is 55p a mile.')
        await expect(card(page,'Expenses').get_by_role('region',name='Library Documents')).to_have_count(0)
        await card(page,'Expenses').get_by_role('button',name='Edit This Card',exact=True).click()
        dlg=page.get_by_role('dialog',name='Edit Card: Expenses',exact=True)
        await expect(dlg.get_by_label('ZZOP-0001 ZZ Expenses Procedure',exact=True)).to_be_visible()
        await expect(dlg.get_by_text('Draft Only')).to_have_count(0)   # a document with no issued revision is never offered
        await dlg.get_by_label('Title',exact=True).fill('ZZ Expenses Guide')
        await dlg.get_by_label('How To',exact=True).fill('ZZ add the receipt first.\nZZ then submit.')
        await dlg.get_by_label('Rules',exact=True).fill('')
        await dlg.get_by_label('ZZOP-0001 ZZ Expenses Procedure',exact=True).check(); await dlg.get_by_label('ZZOP-0002 ZZ SECRET Pricing Note',exact=True).check()
        await dlg.get_by_role('button',name='Save Card',exact=True).click()
        await bulb(page,'ZZ Expenses Guide').click()
        own=card(page,'ZZ Expenses Guide')
        await expect(own).to_contain_text('ZZ add the receipt first.'); await expect(own).not_to_contain_text('55p')
        link=own.get_by_role('link',name=re.compile('^ZZOP-0001 ZZ Expenses Procedure Rev 02$'))
        await expect(link).to_have_attribute('href',f"/t/{T}/library?doc={pub['id']}")
        await expect(own.get_by_role('link',name='My Space',exact=True)).to_be_visible()   # page links stay standard
        await expect(own.get_by_role('region',name='Rules')).to_have_count(0)
        assert w.saves==[('save',{'_tenant':T,'_key':'expenses','_content':{'title':'ZZ Expenses Guide','how':['ZZ add the receipt first.','ZZ then submit.'],'rules':[],'documents':[pub['id'],conf['id']]},'_version':0})],w.saves
        passed('Owner/Admin edits the Expenses card for the business, links issued Library documents by id, and sees the current revision')
        # The linked document is withdrawn: it leaves the card for everyone without anyone editing the card.
        pub['state']='withdrawn'
        await page.reload(wait_until='domcontentloaded'); await bulb(page,'ZZ Expenses Guide').click()
        await expect(card(page,'ZZ Expenses Guide').get_by_role('link',name=re.compile('ZZOP-0001'))).to_have_count(0)
        await card(page,'ZZ Expenses Guide').get_by_role('button',name='Edit This Card',exact=True).click()
        dlg=page.get_by_role('dialog',name='Edit Card: Expenses',exact=True)
        await expect(dlg.get_by_text('1 linked document is no longer issued and already hidden from everyone.')).to_be_visible()
        await dlg.get_by_role('button',name='Reset To Standard',exact=True).click()
        await bulb(page,'Expenses').click(); await expect(card(page,'Expenses')).to_contain_text('Mileage on new work is 55p a mile.')
        assert w.saves[-1]==('reset',{'_tenant':T,'_key':'expenses'}),w.saves[-1]
        passed('a withdrawn document disappears from the card by itself, and Reset To Standard puts the standard wording back')
        await page.keyboard.press('Escape')
        await page.goto(f'{B}/t/{T}/time',wait_until='domcontentloaded')
        await expect(page.get_by_role('main').get_by_text('Planned hours come from the resource plan')).to_have_count(0)
        await bulb(page,'Time').click(); await expect(card(page,'Time')).to_contain_text('Planned hours come from the resource plan')
        passed('optional explanation moved off the Time page and into its card')
        assert not errs,errs
        await page.screenshot(path=str(OUT/f'cards-{W}.png'))
    except Exception:
        await fail(page,errs); raise
    finally: await c.close()

async def staff_cards(browser):
    w,c,page,errs=await start(browser,admin=False,me=EMP)
    pub,conf,draft=shelf(w)
    w.cards['expenses']={'title':'ZZ Expenses Guide','how':['ZZ add the receipt first.'],'rules':[],'documents':[pub['id'],conf['id'],draft['id']],'v':1}
    try:
        await page.goto(f'{B}/t/{T}/time?view=expenses',wait_until='domcontentloaded')
        await bulb(page,'ZZ Expenses Guide').click(); own=card(page,'ZZ Expenses Guide')
        await expect(own.get_by_role('region',name='Library Documents').get_by_role('link')).to_have_count(1)
        await expect(own.get_by_role('link',name=re.compile('^ZZOP-0001'))).to_be_visible()
        await expect(page.get_by_text('SECRET')).to_have_count(0); await expect(own.get_by_role('button',name='Edit This Card')).to_have_count(0)
        assert not w.saves,w.saves
        passed('an employee sees the business wording and only the linked document they may read; no confidential or draft title, and no Edit')
        assert not errs,errs
    except Exception:
        await fail(page,errs); raise
    finally: await c.close()

async def river_library(browser):
    w,c,page,errs=await start(browser,scopes=('projects','integrity','library'))
    pub,conf,draft=shelf(w)
    try:
        await page.goto(f'{B}/t/{T}/library',wait_until='domcontentloaded')
        await page.get_by_role('button',name='Open River',exact=True).click()
        panel=page.get_by_role('dialog',name='River',exact=True)
        await expect(panel.get_by_text('AI not connected',exact=True)).to_be_visible()
        await expect(panel.get_by_role('complementary',name='Context')).to_contain_text('Library: short extracts of current issued documents you may read')
        find=panel.get_by_role('button',name='Find In Library',exact=True); await expect(find).to_be_disabled()
        await panel.get_by_label('Your Question For River',exact=True).fill('mileage'); await find.click()
        got=panel.get_by_role('article',name='Library extracts',exact=True)
        cite=got.get_by_role('link',name='ZZOP-0001 Rev 02, section 1 “Purpose”',exact=True)
        await expect(cite).to_have_attribute('href',f"/t/{T}/library?doc={pub['id']}")
        await expect(got).to_contain_text('How ZZ mileage claims are made.'); await expect(got).to_contain_text('No AI was used and nothing was sent anywhere.')
        await expect(got.get_by_role('listitem').filter(has_text='ZZOP-0002')).to_contain_text('Confidential · never sent to AI')
        await expect(got).not_to_contain_text('Draft Only'); await expect(panel.get_by_role('article',name="River's answer")).to_have_count(0)
        assert [k for k,_ in w.fn if k in('find','assist')]==['find'] and not any('"messages"' in r for _,r in w.fn),[k for k,_ in w.fn]
        passed('with the Library scope on and AI off, Find In Library shows cited extracts of current revisions, flags confidential text, and makes no AI call')
        # The document is withdrawn while the extracts are on screen: the next recheck clears it.
        w.still=[conf['id']]
        await expect(got.get_by_role('link',name=re.compile('^ZZOP-0001'))).to_have_count(0)
        await expect(got.get_by_role('link',name=re.compile('^ZZOP-0002'))).to_be_visible()
        passed('an extract is cleared from the conversation once its document is withdrawn or replaced')
        # The owner switches this person's Library access off.
        w.scopes=['projects','integrity']
        await expect(panel.get_by_role('button',name='Find In Library')).to_have_count(0)
        await expect(panel.get_by_role('article',name='Library extracts')).to_have_count(0); await expect(panel.get_by_text('SECRET')).to_have_count(0)
        passed('switching the Library scope off removes the look-up and clears every Library extract already shown')
        assert not errs,errs
        await page.screenshot(path=str(OUT/f'river-library-{W}.png'))
    except Exception:
        await fail(page,errs); raise
    finally: await c.close()

async def scope_off(browser):
    w,c,page,errs=await start(browser)
    pub,conf,draft=shelf(w)
    try:
        await page.goto(f"{B}/t/{T}/library?doc={draft['id']}",wait_until='domcontentloaded')
        await expect(page.get_by_label('Section 1 Heading',exact=True)).to_have_value('Purpose')
        await expect(page.get_by_role('button',name='Assist With River')).to_have_count(0)
        await page.get_by_role('button',name='Open River',exact=True).click()
        panel=page.get_by_role('dialog',name='River',exact=True)
        await expect(panel.get_by_role('complementary',name='Context')).to_contain_text('Your access in this business')
        await expect(panel.get_by_role('button',name='Find In Library')).to_have_count(0); await expect(panel.get_by_text('Library:')).to_have_count(0)
        assert not [k for k,_ in w.fn if k in('find','assist','still')],w.fn
        passed('by default (scope off, even for the owner) River has no Library look-up and the editor has no Assist With River')
        assert not errs,errs
    except Exception:
        await fail(page,errs); raise
    finally: await c.close()

async def assist(browser):
    w,c,page,errs=await start(browser,scopes=('projects','integrity','library'),connected=True)
    pub,conf,draft=shelf(w)
    try:
        await page.goto(f"{B}/t/{T}/library?doc={draft['id']}",wait_until='domcontentloaded')
        body=page.get_by_label('Section 1 Text',exact=True); await expect(body).to_have_value('ZZ draft wording')
        await page.get_by_role('button',name='Assist With River',exact=True).click()
        box=page.get_by_role('group',name='Assist With River For Section 1',exact=True)
        go=box.get_by_role('button',name='Suggest Wording',exact=True); await expect(go).to_be_disabled()
        await box.get_by_label('What Should This Section Cover?',exact=True).fill('Who approves a document')
        await expect(box.get_by_label(re.compile("^Include this section's current text"))).not_to_be_checked()
        await go.click()
        tip=box.get_by_role('group',name="River's Suggested Wording",exact=True)
        await expect(tip).to_contain_text(f'{MOCK} ZZ suggested wording for review.'); await expect(tip).to_contain_text("without any of the document's text")
        await expect(body).to_have_value('ZZ draft wording')
        assert 'ZZ draft wording' not in w.fn[-1][1] and w.fn[-1][0]=='assist',w.fn[-1]
        assert not [x for x in w.log if x[0]!='create'],w.log   # nothing saved, submitted, approved or published
        passed('Assist With River returns a suggestion beside the section, sends no document text by default and changes nothing')
        await tip.get_by_role('button',name='Add Below Current Text',exact=True).click()
        await expect(body).to_have_value(f'ZZ draft wording\n\n{MOCK} ZZ suggested wording for review.')
        await expect(page.get_by_role('button',name='Save Draft',exact=True)).to_be_enabled()
        assert not [x for x in w.log if x[0]!='create'],w.log
        passed('the author places the suggestion themselves; it stays unsaved until they press Save Draft')
        # A confidential draft: the screen says its text is never sent and offers no way to include it.
        d2=w.add('ZZOP-0004','ZZ Confidential Draft',working=rev(1,'draft',id=U(453),title='ZZ Confidential Draft',content=[{'heading':'Purpose','body':'ZZ-SECRET unpublished wording'}],change_description=''),cls='confidential')
        page.once('dialog',lambda d: asyncio.ensure_future(d.accept()))
        await page.goto(f"{B}/t/{T}/library?doc={d2['id']}",wait_until='domcontentloaded')
        await page.get_by_role('button',name='Assist With River',exact=True).click()
        box=page.get_by_role('group',name='Assist With River For Section 1',exact=True)
        await expect(box).to_contain_text('This document is Confidential or Restricted, so none of its text is sent, not even this heading.')
        await expect(box.get_by_role('checkbox')).to_have_count(0)
        await box.get_by_label('What Should This Section Cover?',exact=True).fill('Pricing approach'); await box.get_by_role('button',name='Suggest Wording',exact=True).click()
        await expect(box.get_by_role('group',name="River's Suggested Wording",exact=True)).to_be_visible()
        assert 'ZZ-SECRET' not in w.fn[-1][1],w.fn[-1][1][:400]
        passed("a Confidential draft's text is never included in the request")
        w.connected=False
        await box.get_by_role('button',name='Suggest Wording',exact=True).click()
        await expect(box.get_by_role('alert')).to_contain_text("River's AI isn't connected yet")
        passed('with AI off, Assist says so plainly and shows no made-up wording')
        assert not errs,errs
        await page.screenshot(path=str(OUT/f'assist-{W}.png'))
    except Exception:
        await fail(page,errs); raise
    finally: await c.close()

async def control(browser):
    w,c,page,errs=await start(browser)
    try:
        await page.goto(f'{B}/t/{T}/control-centre',wait_until='domcontentloaded')
        sec=page.get_by_role('region',name='River Library Access',exact=True)
        await expect(sec).to_contain_text('Off for everyone until you switch it on, including for you.')
        mine=sec.get_by_label('You (verified owner)',exact=True); await expect(mine).not_to_be_checked(); await expect(sec.get_by_label('ZZ Dee Staff',exact=True)).not_to_be_checked()
        await mine.click(); await expect(mine).to_be_checked()
        assert w.fn[-1][0]=='set_library' and ME in w.fn[-1][1],w.fn[-1]
        await expect(page.get_by_role('region',name='River Readiness',exact=True)).to_contain_text('Provider: Off')
        passed('the owner sees the Library switch off for everyone including themselves, and switching it on leaves the AI provider off')
        assert not errs,errs
    except Exception:
        await fail(page,errs); raise
    finally: await c.close()

async def main():
    async with async_playwright() as p:
        browser=await p.chromium.launch(headless=True)
        for step in (cards,staff_cards,river_library,scope_off,assist,control): await step(browser)
        await browser.close()
    print(f'{OK} Library integration checks passed at {W}; every record and the "AI" were made-up fixtures')
if __name__=='__main__': asyncio.run(main())
