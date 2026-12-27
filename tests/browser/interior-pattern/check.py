"""Run from /tmp/browser/interior-pattern/check.py after copying this script there. All business and auth requests are synthetic; only local app assets are loaded."""
import asyncio,sys,json,hashlib
from pathlib import Path
from playwright.async_api import async_playwright,expect
sys.path.insert(0,'/dev-server/tests/browser')
import strict
from strict import Strict,B,isolated_context
REAL='5ee27623-d3c2-4297-9129-01f24455bd09'
ASSET='/__l5e/assets-v1/ea67797c-bad4-45f6-ad1b-e99e061a1f8f/emerald-rock-construction-pattern.webp'
class Mock(Strict):
 def __init__(self,theme,custom=False):
  super().__init__();self.theme=theme;self.custom=custom;self.asset_reads=0
 def session(self,tail,u,one):
  v=super().session(tail,u,one)
  if tail=='tenants' and isinstance(v,dict) and 'brand_colour' in v:
   v.update(display_name='Emerald Rock',business_name='Emerald Rock Consultancy',brand_colour='#2F8C6C',accent_colour='#0B2B22' if not self.custom else '#123456',default_appearance=self.theme,is_demo=False)
  return v
 async def handle(self,route):
  if ASSET in route.request.url:
   self.asset_reads+=1
   return await route.continue_()
  return await super().handle(route)
async def main():
 async with async_playwright() as p:
  b=await p.chromium.launch(headless=True)
  for w in (1280,390):
   for theme in ('light','dark'):
    strict.T=REAL
    c=await isolated_context(b,viewport={'width':w,'height':1800 if w==1280 else 844},reduced_motion='reduce')
    m=Mock(theme);await c.route('**/*',m.handle)
    page=await c.new_page()
    try:
     await page.goto(B+'/t/'+REAL,wait_until='domcontentloaded')
     await expect(page.get_by_role('heading',level=1,name=__import__('re').compile('^Welcome'))).to_be_visible()
     img=page.locator('header.emerald-home-greeting img')
     await expect(img).to_have_count(1)
     await expect(page.locator('html')).to_have_class(__import__('re').compile(r'.*dark.*') if theme=='dark' else __import__('re').compile(r'^(?!.*dark).*$'))
     await expect(page.get_by_role('link',name='My Day Overview',exact=True)).to_be_visible()
     await img.evaluate('(i)=>i.decode()')
     assert await img.evaluate('(i)=>i.naturalWidth')==1672
     assert await img.evaluate('(i)=>getComputedStyle(i).animationName')=='none'
     assert await page.evaluate('document.documentElement.scrollWidth <= innerWidth')
     # Conservative contrast: image is black with no white pixels; even a white image behind the full-opacity text area remains >4.5.
     contrast=await page.get_by_role('heading',level=1,name=__import__('re').compile('^Welcome')).evaluate('''e=>{const c=document.createElement('canvas').getContext('2d'); const rgb=s=>{c.fillStyle=s;c.fillRect(0,0,1,1);return [...c.getImageData(0,0,1,1).data].slice(0,3)};const l=v=>v.map(x=>{x/=255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4}).reduce((a,x,i)=>a+x*[.2126,.7152,.0722][i],0);const a=l(rgb(getComputedStyle(e).color)),d=l(rgb(getComputedStyle(e.closest('header')).backgroundColor));return(Math.max(a,d)+.05)/(Math.min(a,d)+.05)}''')
     assert contrast>=4.5,contrast
     await page.screenshot(path=f'/tmp/browser/interior-pattern/home-{w}-{theme}.png')
     await page.get_by_role('link',name='My Day Overview',exact=True).click()
     await expect(page.get_by_role('heading',name='My Day',exact=True)).to_be_visible()
     await expect(page.locator('.emerald-home-pattern')).to_have_count(0)
     assert m.asset_reads==1
     assert m.report()
     print(f'PASS {w} {theme}: decoration, source dimensions, reduced motion, contrast {contrast:.2f}, cropping and navigation; synthetic session only')
    except Exception:
     print(await page.locator('body').aria_snapshot());raise
    finally:await c.close()
   for identity,custom in [('00000000-0000-4000-8000-00000000f900',False),(REAL,True)]:
    strict.T=identity;c=await isolated_context(b,viewport={'width':w,'height':1800 if w==1280 else 844});m=Mock('light',custom);await c.route('**/*',m.handle);pg=await c.new_page()
    await pg.goto(B+'/t/'+identity,wait_until='domcontentloaded');await expect(pg.get_by_role('heading',level=1,name=__import__('re').compile('^Welcome'))).to_be_visible();await expect(pg.locator('.emerald-home-pattern')).to_have_count(0);assert m.asset_reads==0;await c.close();print(f'PASS {w}: unrelated/custom tenant makes no pattern request')
   for theme in ('light','dark'):
    c=await b.new_context(viewport={'width':w,'height':1800 if w==1280 else 844});await c.add_init_script("if(location.origin==='http://localhost:8080')localStorage.setItem('ero:appearance', '%s')"%theme);m=Mock(theme);await c.route('**/*',m.handle);pg=await c.new_page();await pg.goto(B+'/auth',wait_until='domcontentloaded');await expect(pg.get_by_role('heading',name='Welcome Back',exact=True)).to_be_visible();await expect(pg.get_by_role('button',name='Sign In',exact=True)).to_be_visible();await pg.screenshot(path=f'/tmp/browser/interior-pattern/login-after-{w}-{theme}.png');assert m.asset_reads==0;await c.close();print(f'PASS {w} {theme}: login unchanged and no artwork request')
  await b.close()
asyncio.run(main())
