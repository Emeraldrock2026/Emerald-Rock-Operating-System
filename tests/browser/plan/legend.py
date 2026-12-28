"""Plan legend items: add, validate, merge, edit, undo, apply, reload, remove, reset, read-only, and the same legend
in the real preview, download, home export, new appendix and a duplicated revision.
All business requests are answered by isolated fixtures; nothing is read from or written to a real database.
"""
import asyncio,io,copy,sys
from pathlib import Path
from pypdf import PdfReader
from playwright.async_api import async_playwright,expect
from check import World,P,OPP,T,B,U,isolated_context
W=int(sys.argv[1]) if len(sys.argv)>1 else 1280
OUT=Path('/tmp/browser/plan-legend');OUT.mkdir(parents=True,exist_ok=True)
EMPTY=U(911);OLD=U(912)
expect.set_options(timeout=20000)
def pdf_text(data):
 start=data.index(b"%PDF-");end=data.rindex(b"%%EOF")+5
 return [p.extract_text() for p in PdfReader(io.BytesIO(data[start:end])).pages]
def has(data,*labels,absent=()):
 pages=pdf_text(data)
 for page in pages:
  for l in labels:assert l in page,(l,page[-600:])
  for l in absent:assert l not in page,(l,page[-600:])
 return pages
async def main():
 async with async_playwright() as p:
  b=await p.chromium.launch(headless=True);w=World();w.records[P]['opportunity_id']=OPP
  e=w.row(EMPTY);e['title']='Blank Programme';e['content']['title']='Blank Programme';e['content']['activities']=[];w.records[EMPTY]=e
  o=w.row(OLD);o['title']='Archived Programme';o['content']['title']='Archived Programme';o['archived_at']='2026-12-14T11:00:00Z';o['content']['legendItems']=[{'colour':'#6B46C1','label':'Design Team'}];w.records[OLD]=o
  ctx=await isolated_context(b,viewport={'width':W,'height':1800});await ctx.route('**/*',w.handle)
  page=await ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  legend=page.get_by_role('region',name='Legend',exact=True)
  saved=lambda:expect(page.get_by_label('Save Status',exact=True)).to_contain_text('All Changes Saved')
  async def preview(name):
   await page.get_by_role('button',name='Preview PDF',exact=True).click();dlg=page.get_by_role('dialog')
   await expect(dlg.get_by_text('PDF Preview Ready',exact=True)).to_be_attached();await expect(dlg.get_by_label('PDF Page 1',exact=True)).to_be_visible()
   href=await dlg.get_by_role('link',name='Open In New Tab',exact=True).get_attribute('href')
   data=bytes(await page.evaluate('async u=>Array.from(new Uint8Array(await (await fetch(u)).arrayBuffer()))',href))
   await page.screenshot(path=str(OUT/f'{name}-{W}.png'));(OUT/f'{name}-{W}.pdf').write_bytes(data)
   async with page.expect_download() as d:await dlg.get_by_role('button',name='Download PDF',exact=True).click()
   down=Path(await (await d.value).path()).read_bytes();assert pdf_text(down)==pdf_text(data)
   await dlg.get_by_role('button',name='Back To Programme',exact=True).click()
   return data
  async def add(code,label):
   await legend.get_by_role('button',name='Add Legend Item',exact=True).click();form=legend.get_by_role('form',name='New Legend Item',exact=True)
   await form.get_by_label('New Legend Colour Code',exact=True).fill(code);await form.get_by_label('New Legend Label',exact=True).fill(label)
   await form.get_by_role('button',name='Add To Legend',exact=True).click();return form
  try:
   # 1. Before any activity exists.
   await page.goto(f'{B}/t/{T}/plan/{EMPTY}');await expect(legend.get_by_role('button',name='Add Legend Item',exact=True)).to_be_enabled()
   await expect(legend.get_by_text('Colours used by your activities appear here automatically.',exact=False)).to_be_visible()
   form=await add('#6b46c1','   ');await expect(form.get_by_role('alert')).to_have_text('Give the legend item a label.')
   await form.get_by_label('New Legend Colour Code',exact=True).fill('purple');await form.get_by_label('New Legend Label',exact=True).fill('Design Team')
   await form.get_by_role('button',name='Add To Legend',exact=True).click();await expect(form.get_by_role('alert')).to_have_text('Choose a colour, written like #08765E.')
   await form.get_by_role('button',name='Use #6B46C1',exact=True).click();await form.get_by_role('button',name='Add To Legend',exact=True).click()
   await expect(legend.get_by_label('Legend #6B46C1',exact=True)).to_have_value('Design Team');await expect(legend.get_by_text('Added · Not Used By An Activity Yet · #6B46C1',exact=True)).to_be_visible()
   await saved();assert w.records[EMPTY]['content']['legendItems']==[{'colour':'#6B46C1','label':'Design Team'}] and w.records[EMPTY]['content']['activities']==[]
   has(await preview('empty'),'Design Team','No activities yet.')
   print('PASS a legend item can be added, validated and printed before any activity exists',flush=True)
   # 2. With activities: add, duplicate refusal, case-insensitive merge.
   await page.goto(f'{B}/t/{T}/plan/{P}');await expect(legend.get_by_label('Legend #08765E',exact=True)).to_have_value('ERC')
   await add('#b7791f','Client Review');await expect(legend.get_by_label('Legend #B7791F',exact=True)).to_have_value('Client Review')
   form=await add('#B7791F','Again');await expect(form.get_by_role('alert')).to_have_text('That colour already has a legend item. Edit that one instead.')
   await form.get_by_role('button',name='Cancel',exact=True).click()
   await legend.get_by_role('button',name='Add Legend Item',exact=True).click();form=legend.get_by_role('form',name='New Legend Item',exact=True)
   await form.get_by_label('New Legend Colour Code',exact=True).fill('#08765e');await expect(form.get_by_text('Activities already use this colour.',exact=False)).to_be_visible()
   await form.get_by_label('New Legend Label',exact=True).fill('ERC Team');await form.get_by_role('button',name='Add To Legend',exact=True).click()
   await expect(legend.get_by_label('Legend #08765E',exact=True)).to_have_count(1);await expect(legend.get_by_label('Legend #08765E',exact=True)).to_have_value('ERC Team')
   await expect(legend.get_by_role('listitem')).to_have_count(2);await expect(legend.get_by_text('Added · In Use · #08765E',exact=True)).to_be_visible()
   await saved();c=w.records[P]['content'];assert [a['colour'] for a in c['activities']]==['#08765E']*4 and len(c['activities'])==4,c['activities']
   assert c['legendItems']==[{'colour':'#B7791F','label':'Client Review'},{'colour':'#08765E','label':'ERC Team'}],c['legendItems']
   print('PASS added items merge with a matching colour once, refuse duplicates and leave activities untouched',flush=True)
   # 3. Edit, undo/redo, use as a bar colour.
   await legend.get_by_label('Legend #B7791F',exact=True).fill('Client Sign-Off')
   await page.get_by_role('button',name='Undo',exact=True).click();await expect(legend.get_by_label('Legend #B7791F',exact=True)).to_have_value('Client Review')
   await page.get_by_role('button',name='Redo',exact=True).click();await expect(legend.get_by_label('Legend #B7791F',exact=True)).to_have_value('Client Sign-Off')
   await expect(legend.get_by_role('button',name='Use Client Sign-Off For Selected Activity',exact=True)).to_be_disabled()
   await page.get_by_label('Activity Name 3',exact=True).click();await legend.get_by_role('button',name='Use Client Sign-Off For Selected Activity',exact=True).click()
   await expect(legend.get_by_text('Added · In Use · #B7791F',exact=True)).to_be_visible()
   await saved();c=w.records[P]['content'];assert [a['colour'] for a in c['activities']]==['#08765E','#08765E','#B7791F','#08765E'],c['activities']
   first=has(await preview('edited'),'ERC Team','Client Sign-Off',absent=('Client Review',))
   print('PASS label edits undo and redo; a legend colour can be used for the selected bar; real preview and download agree',flush=True)
   # 4. Reload, home export, new appendix.
   await page.reload();await expect(legend.get_by_label('Legend #B7791F',exact=True)).to_have_value('Client Sign-Off');await expect(legend.get_by_label('Legend #08765E',exact=True)).to_have_value('ERC Team')
   assert pdf_text(await preview('reloaded'))==first
   await page.get_by_role('button',name='Attach PDF To Proposal',exact=True).click()
   await expect(page.get_by_text('Programme PDF attached to the proposal. Issued copies are unchanged.',exact=True)).to_be_visible()
   attached=w.files[w.appendix['storage_path']];assert pdf_text(attached)==first
   await page.goto(f'{B}/t/{T}/plan');home=page.get_by_role('region',name='Saved Programmes',exact=True)
   await home.get_by_role('button',name='Actions For Tender Programme',exact=True).click()
   async with page.expect_download() as d:await page.get_by_role('menuitem',name='Export PDF',exact=True).click()
   data=Path(await (await d.value).path()).read_bytes();assert pdf_text(data)==first;(OUT/f'home-{W}.pdf').write_bytes(data)
   print('PASS the legend survives reload; home export and a newly attached appendix carry the same legend',flush=True)
   # 5. Remove and reset never touch activities; the earlier attachment stays as it was.
   await home.get_by_role('link',name='Tender Programme',exact=True).click();await expect(legend.get_by_label('Legend #08765E',exact=True)).to_have_value('ERC Team')
   await legend.get_by_role('button',name='Remove Legend Item ERC Team',exact=True).click();await expect(legend.get_by_label('Legend #08765E',exact=True)).to_have_value('ERC')
   await expect(legend.get_by_text('Automatic · #08765E',exact=True)).to_be_visible()
   await legend.get_by_label('Legend #08765E',exact=True).fill('Emerald Rock');await expect(legend.get_by_text('Automatic · Your Wording · #08765E',exact=True)).to_be_visible()
   await legend.get_by_role('button',name='Reset Legend Emerald Rock',exact=True).click();await expect(legend.get_by_label('Legend #08765E',exact=True)).to_have_value('ERC')
   await legend.get_by_role('button',name='Remove Legend Item Client Sign-Off',exact=True).click()
   await expect(legend.get_by_label('Legend #B7791F',exact=True)).to_have_value('ERC');await expect(legend.get_by_text('Automatic · #B7791F',exact=True)).to_be_visible()
   await expect(page.get_by_label('Activity Name 4',exact=True)).to_have_value('Submission')
   await saved();c=w.records[P]['content'];assert [a['colour'] for a in c['activities']]==['#08765E','#08765E','#B7791F','#08765E'] and c['legendItems']==[] and c['legend']=={},(c['legendItems'],c['legend'])
   assert w.files[w.appendix['storage_path']]==attached
   has(await preview('removed'),'ERC',absent=('ERC Team','Client Sign-Off','Emerald Rock'))
   print('PASS removing or resetting legend entries keeps every activity and colour; the attached copy is unchanged',flush=True)
   # 6. Duplicate And Revise keeps added items.
   await add('#2b6cb0','Third Party');await expect(legend.get_by_label('Legend #2B6CB0',exact=True)).to_have_value('Third Party');await saved();before=set(w.records)
   await page.get_by_role('button',name='Duplicate And Revise',exact=True).click();await expect(page.get_by_label('Revision',exact=True)).to_have_value('B')
   await expect(legend.get_by_label('Legend #2B6CB0',exact=True)).to_have_value('Third Party')
   new=[k for k in w.records if k not in before];assert len(new)==1 and w.records[new[0]]['content']['legendItems']==[{'colour':'#2B6CB0','label':'Third Party'}]
   has(await preview('revised'),'Third Party')
   print('PASS a duplicated revision carries its added legend items',flush=True)
   # 7. Read-only.
   await page.goto(f'{B}/t/{T}/plan/{OLD}');await expect(page.get_by_label('Save Status',exact=True)).to_have_text('Read Only')
   await expect(legend.get_by_label('Legend #6B46C1',exact=True)).to_be_disabled();await expect(legend.get_by_role('button',name='Add Legend Item',exact=True)).to_be_disabled()
   await expect(legend.get_by_role('button',name='Remove Legend Item Design Team',exact=True)).to_be_disabled();await expect(legend.get_by_label('Legend Colour Design Team',exact=True)).to_be_disabled()
   has(await preview('readonly'),'Design Team');assert w.records[OLD]['version']==1
   print('PASS a read-only programme shows and prints its legend but cannot change it',flush=True)
   assert not errors,errors;assert not w.forwarded and not w.refused,(w.forwarded,w.refused)
   print(f'7 legend checks pass at {W}; no real business requests forwarded',flush=True)
  except Exception:
   print(await legend.aria_snapshot() if await legend.count() else await page.locator('body').aria_snapshot());raise
  finally:await ctx.close();await b.close()
if __name__=='__main__':asyncio.run(main())
