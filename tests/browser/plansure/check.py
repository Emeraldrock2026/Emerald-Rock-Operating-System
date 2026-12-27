"""PlanSure native-file UX with genuine synthetic MPP fixture bytes and intercepted server responses.
Nothing is sent to the app server, the database, or a parser host. The local MPXJ service is tested separately.
"""
import asyncio,json,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from strict import Strict,T,isolated_context
from playwright.async_api import async_playwright,expect
ROOT=Path(__file__).resolve().parents[3]; W=int(sys.argv[1]) if len(sys.argv)>1 else 1280
OUT=Path('/tmp/browser/plansure');OUT.mkdir(parents=True,exist_ok=True)
MPP=(ROOT/'tools/programme-integrity-worker/fixtures/mpp14relations.mpp').read_bytes()
ANSWER=json.loads((ROOT/'src/lib/domain/programme-integrity/fixtures/reader-mpp14relations.json').read_text())
OK=0
def passed(s):
 global OK
 OK+=1;print('PASS',s,flush=True)
def file(name='Native Rev A.mpp',body=MPP):return {'name':name,'mimeType':'application/octet-stream','buffer':body}
async def main():
 async with async_playwright() as p:
  browser=await p.chromium.launch(headless=True)
  for state in ['not_configured','not_released','unverified','unreachable','ready']:
   ctx=await isolated_context(browser,viewport={'width':W,'height':1800});page=await ctx.new_page()
   w=Strict(modules=('clients_projects','programmes'));w.plansure_state=state
   w.plansure_read=lambda raw:{'ok':True,'answer':json.dumps(ANSWER)}
   await page.route('**/*',w.handle)
   try:
    await page.goto(f'http://localhost:8080/t/{T}/integrity')
    await expect(page.get_by_role('button',name='Run Check',exact=True)).to_be_visible()
    current=page.get_by_label('Current Programme',exact=True)
    await expect(current).to_have_attribute('accept','.xer,.json,.pp,.mpp' if state=='ready' else '.xer,.json')
    if state=='not_configured':
     await current.set_input_files(file())
     await expect(page.get_by_role('alert').filter(has_text='has not been deployed')).to_be_visible()
     assert not w.called('plansure_read')
     passed('without a deployed reader native formats are not enabled or sent; genuine MPP is refused honestly')
     await page.screenshot(path=str(OUT/f'unavailable-{W}.png'))
     continue
    if state!='ready':
     await current.set_input_files(file())
     words={'not_released':'still being checked before release','unverified':'is not the validated version','unreachable':"isn't responding"}[state]
     await expect(page.get_by_role('alert').filter(has_text=words)).to_be_visible()
     await expect(page.get_by_role('alert').filter(has_text='Nothing was sent or read')).to_be_visible()
     assert not w.called('plansure_read')
     passed({'not_released':'release lock: where native files are not released they are not offered and nothing is sent','unverified':'a reader that is not the validated version is not offered and nothing is sent','unreachable':'an unreachable reader is not offered and nothing is sent'}[state])
     continue
    await current.set_input_files(file())
    consent=page.get_by_role('group',name='Send Native Rev A.mpp To The PlanSure Reader',exact=True)
    await expect(consent).to_be_visible();assert not w.called('plansure_read')
    await expect(consent.get_by_text('This file has to leave your browser to be read',exact=True)).to_be_visible()
    passed('genuine native file prompts for explicit consent before any upload')
    await consent.get_by_role('button',name="Don't Send",exact=True).click()
    await expect(page.get_by_role('alert').filter(has_text='Reading was cancelled')).to_be_visible()
    assert not w.called('plansure_read');passed('declining consent sends nothing and leaves no result')
    await current.set_input_files(file())
    await page.get_by_role('button',name='Send And Read',exact=True).click()
    await expect(page.get_by_text('6 activities · 4 relationships',exact=True)).to_be_visible()
    assert len(w.called('plansure_read'))==1
    raw=w.called('plansure_read')[0]
    assert 'Native Rev A.mpp' not in raw and 'programme.mpp' in raw
    await page.get_by_label('Confirm The Data Date',exact=True).fill('2006-09-21T08:00')
    await page.get_by_role('button',name='Run Check',exact=True).click()
    await expect(page.get_by_role('region',name='Assessment result',exact=True)).to_be_visible()
    passed('mocked server answer for genuine MPP is revalidated against its bytes and assessed deterministically, with file name kept local')
    async with page.expect_download() as dl:
     await page.get_by_role('button',name='PDF Report',exact=True).click()
    d=await dl.value
    assert d.suggested_filename.startswith('PlanSure-Programme-Integrity-'),d.suggested_filename
    target=OUT/f'native-{W}.pdf';await d.save_as(target)
    from pypdf import PdfReader
    text='\n'.join(pg.extract_text() for pg in PdfReader(str(target)).pages)
    for want in ['PlanSure — Programme Integrity Assessment','Native Rev A.mpp',ANSWER['source']['sha256'],'Microsoft Project .mpp','Not assessed']:
     assert want in text,want
    import re
    assert re.search(r'Data date\s+21/09/2006 08:00 \(confirmed by the person running the check\)',text) and re.search(r'Run date\s+\d{2}/\d{2}/\d{4} \d{2}:\d{2} \(UK time, Europe/London\)',text),text[:900]
    assert not re.search(r'\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}',text),'a year-first date is still printed'
    region=page.get_by_role('region',name='Assessment result',exact=True)
    await expect(region.get_by_text('data date 21/09/2006 08:00 (confirmed by you)',exact=False)).to_be_visible()
    await expect(region.get_by_text(re.compile(r'^\d{2}/\d{2}/\d{4} \d{2}:\d{2} \(UK time\)$'))).to_be_visible()
    passed('native PDF carries PlanSure filename/title, original fingerprint and unassessed evidence')
    passed('Microsoft Project result and PDF show the data date as DD/MM/YYYY HH:mm and the run time in UK time')
    await page.screenshot(path=str(OUT/f'assessed-{W}.png'))
    await current.set_input_files(file('wrong.pp'))
    await expect(page.get_by_role('alert').filter(has_text='named .pp but its contents')).to_be_visible()
    assert len(w.called('plansure_read'))==1
    await expect(page.get_by_role('region',name='Assessment result',exact=True)).to_have_count(0)
    passed('format mismatch is refused locally without sending bytes and clears the old result')
    bad=json.loads(json.dumps(ANSWER));bad['source']['sha256']='f'*64
    w.plansure_read=lambda raw:{'ok':True,'answer':json.dumps(bad)}
    await current.set_input_files(file());await page.get_by_role('button',name='Send And Read',exact=True).click()
    await expect(page.get_by_role('alert').filter(has_text="reader's answer did not pass")).to_be_visible()
    passed('an answer bound to different file bytes is discarded rather than assessed')
    w.plansure_read=lambda raw:{'ok':False,'code':'encrypted'}
    await current.set_input_files(file());await page.get_by_role('button',name='Send And Read',exact=True).click()
    await expect(page.get_by_role('alert').filter(has_text='password-protected')).to_be_visible()
    passed('reader encryption refusal is shown in plain words, with no retained assessment')
    release=asyncio.Event()
    async def waiting(raw):
     await release.wait()
     return {'ok':True,'answer':json.dumps(ANSWER)}
    w.plansure_read=waiting
    await current.set_input_files(file());await page.get_by_role('button',name='Send And Read',exact=True).click()
    await expect(page.get_by_role('button',name='Cancel Reading',exact=True)).to_be_visible()
    await page.get_by_role('button',name='Cancel Reading',exact=True).click()
    release.set()
    await expect(page.get_by_role('alert').filter(has_text='Reading was cancelled')).to_be_visible()
    await expect(page.get_by_role('region',name='Assessment result',exact=True)).to_have_count(0)
    passed('cancelling a pending read discards its answer and leaves no result')
    await page.screenshot(path=str(OUT/f'refused-{W}.png'))
    assert w.report()
   except Exception:
    print(await page.locator('body').aria_snapshot());raise
   finally:await ctx.close()
  await browser.close()
 print(f'{OK} checks passed at {W}')
asyncio.run(main())
