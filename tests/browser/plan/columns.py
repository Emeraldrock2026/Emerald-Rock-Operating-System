"""Actual PDF column selection through Plan's preview, downloads, saved home export and appendix.
All business requests are intercepted by isolated fixtures; no live reads/writes.
"""
import asyncio,io,json,sys
from pathlib import Path
from pypdf import PdfReader
from playwright.async_api import async_playwright,expect
from check import World,BASE,P,OPP,T,B,isolated_context
W=int(sys.argv[1]) if len(sys.argv)>1 else 1280
OUT=Path('/tmp/browser/plan-columns');OUT.mkdir(parents=True,exist_ok=True)
COLS=['Duration','Start','Finish','Responsibility','Bar Colour','Follows']
expect.set_options(timeout=20000)
def headers(data):
 start=data.index(b"%PDF-");end=data.rindex(b"%%EOF")+5
 reader=PdfReader(io.BytesIO(data[start:end]));out=[]
 for p in reader.pages:
  h=float(p.mediabox.height);items=[]
  def visitor(t,cm,tm,f,z):
   if abs(tm[5]-(h-183))<.2 and t.strip() in ['Activity']+COLS:items.append(t.strip())
  p.extract_text(visitor_text=visitor);out.append(items)
 return out
async def main():
 async with async_playwright() as p:
  b=await p.chromium.launch(headless=True);w=World();w.records[P]['opportunity_id']=OPP
  ctx=await isolated_context(b,viewport={'width':W,'height':1800});await ctx.route('**/*',w.handle)
  page=await ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  async def preview(expected,name):
   await page.get_by_role('button',name='Preview PDF',exact=True).click();dlg=page.get_by_role('dialog')
   await expect(dlg.get_by_text('PDF Preview Ready',exact=True)).to_be_attached();await expect(dlg.get_by_label('PDF Page 1',exact=True)).to_be_visible()
   link=dlg.get_by_role('link',name='Open In New Tab',exact=True)
   href=await link.get_attribute('href');data=bytes(await page.evaluate('async u=>Array.from(new Uint8Array(await (await fetch(u)).arrayBuffer()))',href))
   assert headers(data)==[expected],(name,headers(data),expected)
   await page.screenshot(path=str(OUT/f'{name}-{W}.png'));(OUT/f'{name}-{W}.pdf').write_bytes(data)
   async with page.expect_download() as d:await dlg.get_by_role('button',name='Download PDF',exact=True).click()
   path=await (await d.value).path();download=Path(path).read_bytes();assert headers(download)==headers(data)
   await dlg.get_by_role('button',name='Back To Programme',exact=True).click()
   return data
  async def settings():
   await page.get_by_role('button',name='Calendar & Columns',exact=True).click();return page.get_by_role('region',name='Calendar And Columns',exact=True)
  try:
   await page.goto(f'{B}/t/{T}/plan/{P}');await expect(page.get_by_label('Activity Name 2',exact=True)).to_have_value('Review Documents')
   await preview(['Activity']+COLS,'all')
   await page.get_by_role('combobox',name='PDF Page Size',exact=True).click();await page.get_by_role('option',name='A3 Landscape',exact=True).click();await preview(['Activity']+COLS,'all-a3')
   await page.get_by_role('combobox',name='PDF Page Size',exact=True).click();await page.get_by_role('option',name='A4 Landscape',exact=True).click()
   await page.get_by_role('button',name='Attach PDF To Proposal',exact=True).click()
   await expect(page.get_by_text('Programme PDF attached to the proposal. Issued copies are unchanged.',exact=True)).to_be_visible()
   oldpath=w.appendix['storage_path'];oldbytes=w.files[oldpath];oldmeta=json.dumps(w.appendix,sort_keys=True)
   print('PASS all six columns appear in real preview/download and initial attached PDF',flush=True)
   sec=await settings();await expect(sec.get_by_text('These columns appear in the editor, PDF preview, exports and new proposal appendices in the same order. Activity and the timeline always remain visible. Previously attached appendices stay unchanged.',exact=True)).to_be_visible()
   # Rapid contradictory toggles; final selection must win over any unfinished PDF generation.
   for name in ['Start','Responsibility','Bar Colour']:
    box=sec.get_by_role('checkbox',name=name,exact=True);await box.uncheck();await box.check();await box.uncheck()
   await page.get_by_role('button',name='Calendar & Columns',exact=True).click()
   mixed=['Activity','Duration','Finish','Follows'];await preview(mixed,'mixed')
   assert w.files[oldpath]==oldbytes and json.dumps(w.appendix,sort_keys=True)==oldmeta and len(w.generated)==1
   print('PASS quick toggles rebuild latest real preview; prior attached snapshot stays unchanged',flush=True)
   await expect(page.get_by_label('Save Status',exact=True)).to_contain_text('All Changes Saved')
   await page.reload();await expect(page.get_by_label('Activity Name 2',exact=True)).to_have_value('Review Documents')
   await preview(mixed,'reopened')
   await page.goto(f'{B}/t/{T}/plan');saved=page.get_by_role('region',name='Saved Programmes',exact=True)
   await saved.get_by_role('button',name='Actions For Tender Programme',exact=True).click()
   async with page.expect_download() as d:await page.get_by_role('menuitem',name='Export PDF',exact=True).click()
   data=Path(await (await d.value).path()).read_bytes();assert headers(data)==[mixed];(OUT/f'home-{W}.pdf').write_bytes(data)
   await saved.get_by_role('link',name='Tender Programme',exact=True).click();await expect(page.get_by_label('Activity Name 2',exact=True)).to_have_value('Review Documents')
   await page.get_by_role('button',name='Attach PDF To Proposal',exact=True).click()
   await expect(page.get_by_text('Programme PDF attached to the proposal. Issued copies are unchanged.',exact=True)).to_be_visible()
   assert len(w.generated)==2 and headers(w.files[w.appendix['storage_path']])==[mixed]
   print('PASS save/reopen, home export and newly attached PDF all honour the saved selection',flush=True)
   sec=await settings()
   for name in ['Duration','Finish','Follows']:await sec.get_by_role('checkbox',name=name,exact=True).uncheck()
   await page.get_by_role('button',name='Calendar & Columns',exact=True).click();await preview(['Activity'],'none')
   await page.get_by_role('combobox',name='PDF Page Size',exact=True).click();await page.get_by_role('option',name='A3 Landscape',exact=True).click();await preview(['Activity'],'none-a3')
   print('PASS no optional columns leaves Activity and timeline; actual A4/A3 preview/downloads agree',flush=True)
   assert not errors,errors;assert not w.forwarded and not w.refused,(w.forwarded,w.refused)
   print(f'4 column workflow checks pass at {W}; no real business requests forwarded',flush=True)
  except Exception:
   print(await page.locator('body').aria_snapshot());raise
  finally:await ctx.close();await b.close()
if __name__=='__main__':asyncio.run(main())
