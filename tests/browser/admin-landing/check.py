"""Run from /tmp/browser/admin-landing/check.py after copying this script there.
Where people land after sign-in. Every sign-in, business and admin answer is made up here; nothing reaches the real service."""
import asyncio,sys,re,json
from urllib.parse import urlparse
from playwright.async_api import async_playwright,expect
sys.path.insert(0,'/dev-server/tests/browser')
import strict
from strict import Strict,B,U,isolated_context
T1=strict.T; T2='00000000-0000-4000-8000-00000000f901'
NAMES={T1:'ZZ Test Business',T2:'ZZ Second Business'}
class Mock(Strict):
 def __init__(s,admin,tenants,role='owner_admin'):
  super().__init__(role=role);s.admin=admin;s.tenants=tenants;s.overview=0
 def session(s,tail,u,one):
  if tail=='tenant_memberships' and ('tenants(' in u or 'tenants%28' in u):
   return [{"id":U(10+i),"tenant_id":t,"role":s.role,"status":"active","tenants":{"display_name":NAMES[t],"business_name":NAMES[t]+' Ltd',"status":"active","is_demo":True}} for i,t in enumerate(s.tenants)]
  if tail=='tenant_memberships' and not s.tenants: return []
  return super().session(tail,u,one)
 async def handle(s,route):
  p=urlparse(route.request.url).path
  if p.endswith('/rpc/is_platform_admin') or p.endswith('/rpc/claim_platform_admin'):
   return await route.fulfill(content_type='application/json',body=json.dumps(s.admin))
  if p.endswith('/rpc/platform_tenant_overview'):
   s.overview+=1
   if not s.admin: return await route.fulfill(status=403,content_type='application/json',body=json.dumps({"code":"42501","message":"NOT_AUTHORISED"}))
   rows=[{"tenant_id":t,"business_name":NAMES[t]+' Ltd',"display_name":NAMES[t],"project_prefix":"ZZT","status":"active","is_demo":True,"created_at":"2026-12-23T00:00:00Z","version":1,"owners_active":1,"owners_invited":0,"members_active":1,"modules_enabled":[]} for t in s.tenants]
   return await route.fulfill(content_type='application/json',body=json.dumps(rows))
  return await super().handle(route)
passed=0
def ok(msg):
 global passed;passed+=1;print('PASS',msg)
async def ctx(b,w,m,remember=None):
 c=await isolated_context(b,viewport={'width':w,'height':1800 if w==1280 else 844})
 if remember: await c.add_init_script("if(location.origin==='http://localhost:8080')localStorage.setItem('ero:last-tenant:%s','%s')"%(U(91),remember))
 await c.route('**/*',m.handle);return c
admin_heading=lambda pg:pg.get_by_role('heading',name='Businesses',exact=True)
async def open_account(pg,w):
 if w==390: await pg.get_by_role('button',name='Menu',exact=True).click()
 await pg.get_by_role('button',name=re.compile('^Account menu for ')).filter(visible=True).click()
async def main():
 async with async_playwright() as p:
  b=await p.chromium.launch(headless=True)
  for w in (1280,390):
   # ---- platform administrator: zero, one, many businesses; remembered, stale and no remembered business ----
   for tenants,remember,label in [([],None,'no businesses'),([],T1,'no businesses, stale remembered'),([T1],None,'one business'),([T1],T1,'one business, remembered'),([T1,T2],T2,'many businesses, remembered'),([T1,T2],'gone','many, stale remembered')]:
    m=Mock(True,tenants);c=await ctx(b,w,m,remember);pg=await c.new_page()
    try:
     for start in ('/','/auth','/select-business'):
      await pg.goto(B+start,wait_until='domcontentloaded');await expect(admin_heading(pg)).to_be_visible();await expect(pg).to_have_url(B+'/admin')
     await expect(pg.get_by_role('button',name='New Business')).to_be_visible()
     if not tenants: await expect(pg.get_by_text('No businesses yet.')).to_be_visible()
     await pg.reload(wait_until='domcontentloaded');await expect(admin_heading(pg)).to_be_visible();await expect(pg).to_have_url(B+'/admin')
     # explicit navigation is never bounced back
     await pg.get_by_role('link',name='My Businesses').click()
     await expect(pg.get_by_role('heading',name='Choose A Business' if tenants else 'No Business Access Yet')).to_be_visible();await expect(pg).to_have_url(re.compile(r'/select-business\?choose='))
     await expect(pg.get_by_role('link',name='Platform Administration')).to_be_visible()
     if tenants:
      await pg.get_by_role('link',name=re.compile('^'+NAMES[tenants[-1]])).click()
      await expect(pg.get_by_role('heading',level=1,name=__import__('re').compile('^Welcome'))).to_be_visible();await expect(pg).to_have_url(B+'/t/'+tenants[-1])
      await pg.reload(wait_until='domcontentloaded');await expect(pg.get_by_role('heading',level=1,name=__import__('re').compile('^Welcome'))).to_be_visible();await expect(pg).to_have_url(B+'/t/'+tenants[-1])
      await open_account(pg,w);await pg.get_by_role('menuitem',name='Platform Administration').click()
      await expect(admin_heading(pg)).to_be_visible();await expect(pg).to_have_url(B+'/admin')
      # a deep link asked for before sign-in is still honoured
      await pg.goto(B+'/auth?redirect=%2Ft%2F'+tenants[0],wait_until='domcontentloaded');await expect(pg.get_by_role('heading',level=1,name=__import__('re').compile('^Welcome'))).to_be_visible()
     ok(f'{w} platform admin, {label}: lands on /admin from /, /auth and /select-business; reload stays; chooser, business and return to admin without bouncing')
    except Exception: print(await pg.locator('body').aria_snapshot());raise
    finally: await c.close()
   # ---- everyone else keeps the normal landing and never reaches admin ----
   for role,tenants,remember,want,label in [('owner_admin',[T1],None,T1,'owner, one business'),('employee',[T1],None,T1,'employee, one business'),('owner_admin',[T1,T2],T2,T2,'owner, many, remembered'),('owner_admin',[T1,T2],None,None,'owner, many, none remembered'),('employee',[T1,T2],'gone',None,'employee, many, stale remembered'),('employee',[],T1,None,'outsider with no business, stale remembered')]:
    m=Mock(False,tenants,role);c=await ctx(b,w,m,remember);pg=await c.new_page()
    try:
     for start in ('/','/auth','/select-business'):
      await pg.goto(B+start,wait_until='domcontentloaded')
      if want: await expect(pg.get_by_role('heading',level=1,name=__import__('re').compile('^Welcome'))).to_be_visible();await expect(pg).to_have_url(B+'/t/'+want)
      else:
       await expect(pg.get_by_role('heading',name='Choose A Business' if tenants else 'No Business Access Yet')).to_be_visible()
       await expect(pg.get_by_role('link',name='Platform Administration')).to_have_count(0)
     if want:
      await open_account(pg,w);await expect(pg.get_by_role('menuitem',name='Sign Out')).to_be_visible();await expect(pg.get_by_role('menuitem',name='Platform Administration')).to_have_count(0)
      await pg.keyboard.press('Escape')
     for path in ('/admin','/admin/businesses/'+T2):
      await pg.goto(B+path,wait_until='domcontentloaded');await expect(pg.get_by_role('heading',name='No Access')).to_be_visible()
      await expect(pg.get_by_text('ZZ Second Business')).to_have_count(0);await expect(pg.get_by_role('button',name='New Business')).to_have_count(0)
     assert m.overview==0,'a non-admin page asked for the list of businesses'
     ok(f'{w} {label}: normal landing, no admin link, /admin and a business admin page refuse and never ask for business names')
    except Exception: print(await pg.locator('body').aria_snapshot());raise
    finally: await c.close()
   # ---- an invited platform admin must still set a password first ----
   old=strict.FAKE_USER;strict.FAKE_USER={**old,"invited_at":"2026-12-23T00:00:00Z"}
   try:
    m=Mock(True,[T1]);c=await ctx(b,w,m);pg=await c.new_page();await pg.goto(B+'/select-business',wait_until='domcontentloaded')
    await expect(pg).to_have_url(re.compile(r'/reset-password\?welcome='));await expect(admin_heading(pg)).to_have_count(0);await c.close();ok(f'{w} invitation completion still comes before any landing')
   finally: strict.FAKE_USER=old
   # ---- signed out: admin pages send to sign-in and show nothing ----
   c=await b.new_context(viewport={'width':w,'height':1800 if w==1280 else 844});m=Mock(True,[T1,T2]);await c.route('**/*',lambda r:r.abort() if urlparse(r.request.url).hostname not in('localhost','127.0.0.1') else r.continue_());pg=await c.new_page()
   for path in ('/admin','/select-business','/t/'+T1):
    await pg.goto(B+path,wait_until='domcontentloaded');await expect(pg.get_by_role('button',name='Sign In',exact=True)).to_be_visible();await expect(pg).to_have_url(re.compile(r'/auth\?redirect='))
    await expect(pg.get_by_text('ZZ Second Business')).to_have_count(0)
   await pg.screenshot(path=f'/tmp/browser/admin-landing/login-{w}.png')
   await c.close();ok(f'{w} signed out: /admin, chooser and a business all go to sign-in with nothing shown')
  await b.close();print(f'{passed} scenarios passed (synthetic sign-in and data only)')
asyncio.run(main())
