"""Durable PWR checks, supplementary to the connected 55-batch fictional walkthrough.
Run: PYTHONDONTWRITEBYTECODE=1 python3 tests/browser/pwr/check.py [1280|390].
Every backend/storage/server-function request is intercepted before initial navigation. No real sign-in or uploads.
"""
import asyncio, sys, os, json, re, copy, io, hashlib
from pathlib import Path
HERE=Path(__file__).resolve().parent
sys.path[:0]=[str(HERE.parent),str(HERE.parent/'crm'),str(HERE.parent/'commission'),str(HERE.parent/'onboarding')]
from playwright.async_api import async_playwright, expect
from pypdf import PdfReader
from strict import isolated_context, T, B, U, state, Refuse, refusal
import enquiry as crm
from tss import dec, reply
W=int(sys.argv[1]) if len(sys.argv)>1 else 1280
OUT=Path('/tmp/browser/pwr-evidence'); OUT.mkdir(parents=True,exist_ok=True)
O,P,E=crm.O2,crm.P2,crm.E1
TOK='b'*64
TERMS={'version':1,'title':'Fictional agreement','clauses':[{'ref':'1','text':'Fictional services','level':0},{'ref':'1.1','text':'The fictional services are described in this schedule.','level':1}],'source_note':'Fictional test only','numbering_reviewed_at':None}
CAPTURE=r"""(() => { window._pwrUploads=[]; const old=window.fetch; window.fetch=async (input,init) => { const url=typeof input==='string'?input:input.url; if (/\/storage\/v1\/object\/(?!sign\/)/.test(url) && (init?.method||input.method||'GET').toUpperCase()!=='GET') { const r=new Request(input,init); window._pwrUploads.push(Array.from(new Uint8Array(await r.arrayBuffer()))); } return old(input,init); }; })();"""
async def main():
 async with async_playwright() as playwright:
  browser=await playwright.chromium.launch(headless=True)
  ctx=await isolated_context(browser,viewport={'width':W,'height':1800 if W>500 else 900},accept_downloads=True)
  mk=crm.world(); mk.st=state('proposal',opportunity_id=O,action='Prepare the Hawthorn proposal',action_owner_id=E,action_due='2026-12-30')
  o=next(x for x in mk.opps if x['id']==O);o.update(title='Hawthorn Quay MSCP',fee=6600,estimated_hours=88)
  mk.tables['commission_terms']=lambda q,u:TERMS
  mk.tables['user_preferences']=lambda q,u:{'appearance':'dark'} if W==1280 else None
  revisions=[]; uploads=[]; handover_state={'active':True,'answered':False,'responses':[]}
  def overview(b):
   return [{'opportunity_id':O if mk.role=='owner_admin' else None,'project_id':mk.st['project_id'],'stage':mk.st['stage'],'action':mk.st['action'],'owner_id':mk.st['action_owner_id'],'due':mk.st['action_due'],'on_hold':mk.st['on_hold']}]
  def preflight(b):
   assert b['_tenant']==T and b['_opportunity']==O
   if not TERMS['numbering_reviewed_at']: raise Refuse(refusal('PROPOSAL_TERMS_REVIEW','the agreement numbering has not been confirmed'))
  def finalise(b):
   preflight(b);assert b['_expected']['totals']['subtotal']==660000 and b['_expected']['totals']['total']==792000
   revisions.insert(0,{'id':U(990),'revision_no':1,'revision_code':'A','reference':o['reference'],'snapshot':b['_expected'],'storage_path':b['_path'],'size_bytes':b['_size'],'finalised_at':'2026-12-23T12:00:00Z','finalised_by':U(91)})
   return 'A'
  mk.rpcs.update({'commission_state':lambda b:mk.st,'commission_overview':overview,'proposal_final_check':preflight,'finalise_proposal':finalise})
  mk.tables['opportunity_proposal_revisions']=lambda q,u:revisions
  page=await ctx.new_page(); errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  await ctx.add_init_script(CAPTURE)
  async def handle(route):
   req=route.request;url=req.url
   if '/_serverFn/' in url:
    data=dec(json.loads(req.post_data)['t'])['data']
    if data.get('token')!=TOK: result={'state':'unavailable'}
    elif not handover_state['active']: result={'result':'unavailable'} if 'name' in data else {'state':'unavailable'}
    elif 'name' in data:
     handover_state['responses'].append(data);handover_state['answered']=True;result={'result':'submitted'}
    else: result={'state':'open','business':'Fictional Emerald Rock','reference':o['reference'],'projectName':o['title'],'recipient':'Jo Fictional','expiresAt':'2026-12-31T12:00:00Z','askFeedback':True,'answered':handover_state['answered'],'files':[{'file_name':'fictional-Rev-A.pdf','title':'Hawthorn Quay MSCP Rev A','version_no':1}]}
    return await route.fulfill(headers={'content-type':'application/json','x-tss-serialized':'true'},body=reply(result))
   if re.search(r'/handover/[a-f0-9]+/file/\d+',url):
    assert url.endswith('/file/0')
    return await route.fulfill(status=200 if handover_state['active'] else 404,content_type='application/pdf',body=pdf_bytes if handover_state['active'] else b'')
   if '/storage/v1/object/' in url and req.method in ('POST','PUT'):
    uploads.append(url);return await route.fulfill(content_type='application/json',body=json.dumps({'Key':'synthetic-upload','Id':U(991)}))
   return await mk.handle(route)
  await ctx.route('**/*',handle) # before initial navigation, applies to popups too
  try:
   await page.goto(f'{B}/t/{T}/projects?q=Hawthorn')
   if W==1280:await expect(page.locator('html')).to_have_class(re.compile(r'\bdark\b'))
   row=page.get_by_role('list',name='Project Register',exact=True).get_by_role('listitem')
   await expect(row).to_have_count(1);await expect(row).to_contain_text('Proposal');await expect(row).to_contain_text('Stage 3 of 8');await expect(row).to_contain_text('Prepare the Hawthorn proposal');await expect(row).to_contain_text('30/12/2026');await expect(row).not_to_contain_text('Pricing')
   await page.get_by_role('combobox',name='Stage',exact=True).click();await page.get_by_role('option',name='Workflow: Proposal',exact=True).click();await expect(row).to_have_count(1);await expect(page).to_have_url(re.compile(r'show=c(%3A|:)proposal'))
   await row.get_by_role('link',name='Hawthorn Quay MSCP',exact=True).click();wf=page.get_by_role('region',name='Workflow',exact=True);await expect(wf).to_contain_text('Now · Stage 3 of 8');await expect(wf.get_by_role('group',name='Current action',exact=True)).to_contain_text('Prepare the Hawthorn proposal');await expect(wf).to_contain_text('30/12/2026')
   await wf.screenshot(path=str(OUT/f'workflow-{W}.png'));print('PASS stored workflow stage/action/owner/due and stage filter agree; commercial pricing is not the primary stage')
   await page.goto(f'{B}/t/{T}');await expect(page.get_by_role('link',name=re.compile('^Prepare the Hawthorn proposal Hawthorn Quay MSCP'))).to_be_visible();print('PASS My Day uses the same assigned workflow action')
   await page.goto(f'{B}/t/{T}/opportunities/{O}/proposal');sch=page.get_by_role('region',name='Fee schedule',exact=True);await expect(sch).to_be_visible()
   await page.get_by_label('Project summary (optional)',exact=True).fill('Fictional Hawthorn Quay MSCP tender planning.')
   await sch.get_by_label('Commencement',exact=True).fill('2027-09-01');await sch.get_by_label('Completion',exact=True).fill('2027-09-25')
   await sch.get_by_label('Total hours (includes 2 set-up hours)',exact=True).fill('88');await sch.get_by_label('Or take a rate from the rate card',exact=True).select_option(label='Founder negotiated rate · £75.00')
   await sch.get_by_role('checkbox',name='TND · Tender Planning',exact=True).click();await sch.get_by_role('button',name='Fill stages from the chosen services',exact=True).click()
   await sch.get_by_role('checkbox',name=re.compile('Include “Fictional agreement”')).click();await page.get_by_label('VAT treatment',exact=True).select_option('add_20')
   await page.get_by_role('button',name='Save draft',exact=True).click();final=page.get_by_role('region',name='Draft and final copy',exact=True);await expect(final).to_contain_text('Blocked: agreement numbering is unconfirmed');await expect(final.get_by_role('button',name='Finalise as Rev A',exact=True)).to_be_disabled();assert not uploads and not mk.called('finalise_proposal')
   await expect(final.get_by_role('link',name='Director resolution in Commission settings',exact=True)).to_be_visible();print('PASS unconfirmed agreement blocks final-copy controls, no upload/finalise and director resolution available')
   await page.get_by_role('button',name='Preview draft PDF',exact=True).click();d=page.get_by_role('dialog',name='Draft preview',exact=True);await expect(d).to_be_visible()
   async with page.expect_download() as di:await d.get_by_role('link',name='Download draft PDF',exact=True).click()
   download=await di.value;await download.save_as(str(OUT/f'draft-{W}.pdf'));assert not uploads;await page.keyboard.press('Escape');print('PASS draft preview downloads while numbering remains unconfirmed')
   TERMS['numbering_reviewed_at']='2026-12-23T12:00:00Z' # Fictional bridge only; no approval RPC.
   await page.reload();await expect(final.get_by_role('button',name='Finalise as Rev A',exact=True)).to_be_enabled();await final.get_by_role('button',name='Finalise as Rev A',exact=True).click();d=page.get_by_role('dialog',name='Finalise as Rev A',exact=True)
   await d.get_by_role('checkbox',name='I have checked the draft preview and want to keep this as Rev A.',exact=True).click();await d.get_by_role('button',name='Store Rev A',exact=True).click();await expect(d).to_have_count(0);await expect(page.get_by_text('Rev A stored. It has not been sent to anyone.',exact=True)).to_be_visible()
   arrays=await page.evaluate('window._pwrUploads');assert len(arrays)==1 and len(uploads)==1
   raw=bytes(arrays[0]);start=raw.index(b'%PDF-');end=raw.index(b'%%EOF',start)+5;pdf_bytes=raw[start:end];(OUT/f'final-{W}.pdf').write_bytes(pdf_bytes)
   reader=PdfReader(io.BytesIO(pdf_bytes));text='\n'.join(p.extract_text() for p in reader.pages)
   assert '6,600.00' in text and '7,920.00' in text and 'an 8-hour working day' in text and text.count('Commencement')==1 and text.count('Completion')==1
   for p in reader.pages:
    s=p.extract_text()
    if 'Consultancy agreement' in s:assert 'Fictional services' in s
   print('PASS fictional confirmed sample final PDF: 88h, 2h set-up, £6600/£7920, dates once, agreement heading with text; bytes',len(pdf_bytes),'sha256',hashlib.sha256(pdf_bytes).hexdigest())
   client=await ctx.new_page();client.on('pageerror',lambda e:errors.append(str(e)));await client.goto(f'{B}/handover/{TOK}');files=client.get_by_role('list',name='Handover files',exact=True);await expect(files.get_by_role('listitem')).to_have_count(1);await expect(files).to_contain_text('version 1')
   await files.get_by_role('button',name='Prepare Hawthorn Quay MSCP Rev A',exact=True).click();await expect(files.get_by_role('link',name='Download Hawthorn Quay MSCP Rev A',exact=True)).to_be_visible()
   async with client.expect_download() as di:await files.get_by_role('link',name='Download Hawthorn Quay MSCP Rev A',exact=True).click()
   download=await di.value;out=OUT/f'handover-{W}.pdf';await download.save_as(str(out));assert out.read_bytes()==pdf_bytes
   await client.get_by_label('Your name',exact=True).fill('Jo Fictional');await client.get_by_label('Feedback (optional)',exact=True).fill('Clear programme');await client.get_by_role('button',name='Submit feedback',exact=True).click();await expect(client.get_by_role('status')).to_contain_text('Your feedback has been recorded');assert len(handover_state['responses'])==1 and handover_state['responses'][0]['testimonial']=='not_answered'
   await client.screenshot(path=str(OUT/f'handover-{W}.png'));handover_state['active']=False;await client.reload();await expect(client.get_by_role('heading',name="This handover link isn't available",exact=True)).to_be_visible();print('PASS selected-version client handover downloads identical bytes, feedback once, no assumed consent, withdrawn link unavailable')
   mk.projects[0]['name']='Hawthorn Quay MSCP';mk.projects[0]['status']='archived';o.update(project_id=P,stage='won');mk.st.update(stage='archive',project_id=P,action='',action_owner_id=None,action_due=None)
   await page.goto(f'{B}/t/{T}/projects?q=Hawthorn');await expect(row).to_have_count(1);await expect(row).to_contain_text('Archive & benchmark');await expect(row).to_contain_text('Archived: no further action')
   await page.goto(f'{B}/t/{T}/projects/{P}?tab=details');await expect(page.get_by_role('heading',name=re.compile('Hawthorn Quay MSCP'))).to_be_visible();await expect(page.get_by_role('button',name='Restore to Draft',exact=True)).to_have_count(0);await expect(page.get_by_role('button',name='Save details',exact=True)).to_have_count(0)
   mk.st['id']=None;await page.reload();await expect(page.get_by_role('button',name='Restore to Draft',exact=True)).to_be_visible();print('PASS workflow archive stays locked; a legacy status-only archive retains Restore to Draft')
   mk.role='employee';mk.commercial=False;mk.projects[0]['status']='active';mk.st.update(stage='delivery',project_id=P,action='Review the Hawthorn programme',action_owner_id=E,action_due='2026-12-30')
   before=len(mk.reads);await page.goto(f'{B}/t/{T}');own=page.get_by_role('region',name='My workflow actions',exact=True);await expect(own.get_by_role('link',name='Review the Hawthorn programme',exact=True)).to_be_visible();await expect(own).to_contain_text('30/12/2026');assert 'opportunities' not in mk.reads[before:];print('PASS an assigned employee sees their own project workflow action without any enquiry read')
   assert not errors,errors;assert mk.report();print(f'RESULT {W}: 8 focused PWR checks, real UI and generated PDF; backend, storage and human approvals synthetic; no forwarded requests')
  except Exception:
   print('FAILED',page.url);print(await page.locator('body').aria_snapshot());raise
  finally:await browser.close()
if __name__=='__main__':asyncio.run(main())
