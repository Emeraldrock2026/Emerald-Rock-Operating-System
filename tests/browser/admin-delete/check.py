"""Run from /tmp/browser/admin-delete/check.py after copying this script there.
The Delete Permanently action on a business's admin page. Sign-in, businesses and the server's answer are all made up here."""
import asyncio,sys,re,json
from urllib.parse import urlparse
from playwright.async_api import async_playwright,expect
sys.path.insert(0,'/dev-server/tests/browser')
import strict
from strict import Strict,B,isolated_context
T=strict.T; NAME='ZZ Test Business'
class Mock(Strict):
 def __init__(s,admin,status):
  super().__init__();s.admin=admin;s.status=status;s.deleted=False;s.sent=[];s.fail=None
  def fn(raw):
   s.sent.append(raw)
   s.deleted=True;return {"rows":123,"filesRemoved":4,"filesLeft":0}
  s.serverfn=fn
 async def handle(s,route):
  p=urlparse(route.request.url).path
  if '/_serverFn/' in p and s.fail:
   s.sent.append(route.request.post_data or '');return await route.fulfill(status=500,content_type='application/json',body=json.dumps({'error':s.fail}))
  if p.endswith('/rpc/is_platform_admin') or p.endswith('/rpc/claim_platform_admin'): return await route.fulfill(content_type='application/json',body=json.dumps(s.admin))
  if p.endswith('/rpc/platform_tenant_overview'):
   rows=[] if s.deleted or not s.admin else [{"tenant_id":T,"business_name":NAME+' Ltd',"display_name":NAME,"project_prefix":"ZZT","status":s.status,"is_demo":True,"created_at":"2026-12-23T00:00:00Z","version":1,"owners_active":1,"owners_invited":0,"members_active":1,"modules_enabled":[]}]
   return await route.fulfill(content_type='application/json',body=json.dumps(rows))
  return await super().handle(route)
passed=0
def ok(m):
 global passed;passed+=1;print('PASS',m)
async def main():
 async with async_playwright() as p:
  b=await p.chromium.launch(headless=True)
  for w in (1280,390):
   size={'width':w,'height':1800 if w==1280 else 844}
   # active business: delete is offered but locked until suspended
   m=Mock(True,'active');c=await isolated_context(b,viewport=size);await c.route('**/*',m.handle);pg=await c.new_page()
   try:
    await pg.goto(B+'/admin/businesses/'+T,wait_until='domcontentloaded')
    await expect(pg.get_by_role('button',name='Suspend Business')).to_be_visible()
    await expect(pg.get_by_role('button',name='Delete Permanently',exact=True)).to_be_disabled()
    await expect(pg.get_by_text('Suspend the business first. Only a suspended business can be deleted.')).to_be_visible()
    assert await pg.evaluate('document.documentElement.scrollWidth <= innerWidth');assert not m.sent
    ok(f'{w} active business: Suspend offered, Delete Permanently locked with the reason shown')
   except Exception: print(await pg.locator('body').aria_snapshot());raise
   finally: await c.close()
   # suspended business: typed name required, then deleted and returned to the list
   m=Mock(True,'suspended');c=await isolated_context(b,viewport=size);await c.route('**/*',m.handle);pg=await c.new_page()
   try:
    await pg.goto(B+'/admin/businesses/'+T,wait_until='domcontentloaded')
    await expect(pg.get_by_role('button',name='Reactivate Business')).to_be_visible()
    await pg.get_by_role('button',name='Delete Permanently',exact=True).click()
    dlg=pg.get_by_role('alertdialog');await expect(dlg.get_by_role('heading',name=f'Permanently delete {NAME}?')).to_be_visible()
    go=dlg.get_by_role('button',name='Delete Permanently',exact=True);await expect(go).to_be_disabled()
    box=dlg.get_by_label(re.compile('to confirm'))
    for wrong in ('zz test business',NAME+' ',NAME[:-1]):
     await box.fill(wrong);await expect(go).to_be_disabled()
    await dlg.get_by_role('button',name='Cancel').click();await expect(dlg).to_have_count(0);assert not m.sent
    # a refusal from the server is shown and nothing changes
    m.fail='BUSINESS_HAS_XERO: this business holds Xero records, which this action never removes'
    await pg.get_by_role('button',name='Delete Permanently',exact=True).click();await expect(box).to_have_value('')
    await box.fill(NAME);await go.click();await expect(dlg.get_by_role('alert')).to_be_visible();await expect(pg).to_have_url(B+'/admin/businesses/'+T);assert not m.deleted
    m.fail=None;await go.click()
    await expect(pg.get_by_role('heading',name='Businesses',exact=True)).to_be_visible();await expect(pg).to_have_url(B+'/admin')
    await expect(pg.get_by_text('No businesses yet.')).to_be_visible();await expect(pg.get_by_text(f'{NAME} was permanently deleted, with 4 stored files.')).to_be_visible()
    assert len(m.sent)==2 and T in m.sent[-1] and NAME in m.sent[-1],m.sent
    ok(f'{w} suspended business: wrong or near-miss names keep the button locked, cancel sends nothing, a refusal is shown, the exact name deletes and returns to the list')
   except Exception: print(await pg.locator('body').aria_snapshot());raise
   finally: await c.close()
   # not a platform administrator: no page, no action
   m=Mock(False,'suspended');c=await isolated_context(b,viewport=size);await c.route('**/*',m.handle);pg=await c.new_page()
   await pg.goto(B+'/admin/businesses/'+T,wait_until='domcontentloaded');await expect(pg.get_by_role('heading',name='No Access')).to_be_visible()
   await expect(pg.get_by_role('button',name='Delete Permanently')).to_have_count(0);assert not m.sent;await c.close();ok(f'{w} business owner: no admin page and no delete action')
  await b.close();print(f'{passed} scenarios passed (synthetic sign-in and data only)')
asyncio.run(main())
