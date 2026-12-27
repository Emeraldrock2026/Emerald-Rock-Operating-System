"""Real preview UI/worker/PDF, synthetic programmes and intercepted sign-in/data. No external calls or real accounts."""
import asyncio, json, re, subprocess, sys
from pathlib import Path
from playwright.async_api import async_playwright, expect
from pypdf import PdfReader
ROOT=Path('/dev-server')
sys.path.insert(0,str(ROOT/'tests/browser'))
from strict import Strict, T, B, isolated_context
expect.set_options(timeout=15000)
W=int(sys.argv[1]) if len(sys.argv)>1 else 1280
OUT=Path('/tmp/browser/plansure-comparison'); OUT.mkdir(parents=True,exist_ok=True)
FX=json.loads(subprocess.run(['bun','-e','import {mixedComparison} from "./src/lib/domain/programme-integrity/comparison-presentation.fixture.ts"; const {old,current}=mixedComparison(); console.log(JSON.stringify({old,current}));'],cwd=ROOT,capture_output=True,text=True,check=True).stdout)
OK=0
def passed(s):
    global OK
    OK+=1; print('PASS',s,flush=True)
def upload(name,obj):return {'name':name,'mimeType':'application/json','buffer':json.dumps(obj).encode()}
async def section(page,name):
    await page.get_by_role('navigation',name='PlanSure Sections',exact=True).get_by_role('button',name=name,exact=True).click()
async def journey(browser,theme):
    world=Strict(role='owner_admin',commercial=True,modules=('clients_projects','programmes'))
    world.tables['user_preferences']=lambda q,u:{'appearance':theme}
    ctx=await isolated_context(browser,viewport={'width':W,'height':1800 if W==1280 else 844})
    await ctx.route('**/*',world.handle)
    page=await ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    try:
        await page.goto(f'{B}/t/{T}/integrity',wait_until='domcontentloaded')
        await expect(page.get_by_role('button',name='Run Check',exact=True)).to_be_visible()
        await expect(page.locator('html')).to_have_class(re.compile(r'\bdark\b')) if theme=='dark' else await expect(page.locator('html')).not_to_have_class(re.compile(r'\bdark\b'))
        await page.get_by_label('Current Programme',exact=True).set_input_files(upload('mixed-b.json',FX['current']))
        await expect(page.get_by_text('6 activities · 1 relationships',exact=True)).to_be_visible()
        await page.get_by_label('Accepted Baseline (Optional)',exact=True).set_input_files(upload('mixed-a.json',FX['old']))
        await expect(page.get_by_role('checkbox',name='I confirm this is the accepted baseline',exact=False)).to_be_visible()
        await page.get_by_role('checkbox',name='I confirm this is the accepted baseline',exact=False).check()
        await page.get_by_role('button',name='Run Check',exact=True).click()
        await expect(page.get_by_role('region',name='Assessment result',exact=True)).to_be_visible()
        await section(page,'Revision Comparison')
        changed=page.get_by_role('region',name='Activities changed',exact=True)
        await expect(changed.get_by_text('Changed',exact=True)).to_have_count(2)
        await expect(changed.get_by_text('29/02/2028 → 01/03/2028',exact=False)).to_be_visible()
        await expect(changed.get_by_text('8 h (1 days at 8 h/day) → 16 h (2 days at 8 h/day)',exact=False)).to_be_visible()
        steady=page.get_by_role('region',name='Activities Unchanged',exact=True)
        await expect(steady.get_by_text('Unchanged',exact=True)).to_be_visible()
        logic=page.get_by_role('region',name='Activities With Relationship Changes Only',exact=True)
        await expect(logic.get_by_text('Changed',exact=True)).to_be_visible()
        for name,status in [('Activities added','Added'),('Activities removed','Deleted')]:
            area=page.get_by_role('region',name=name,exact=True)
            await expect(area.get_by_text(status,exact=True)).to_be_visible()
            await expect(area.get_by_text('Unchanged',exact=True)).to_have_count(0)
        passed(f'{theme}: date, duration, relationship-only, unchanged, added and deleted labels')
        for area,status,colour in [(changed,'Changed','destructive'),(logic,'Changed','destructive'),(steady,'Unchanged','success')]:
            row=area.get_by_role('listitem').filter(has_text={'Changed':'DATE · DATE' if area==changed else 'LOGIC · LOGIC','Unchanged':'STEADY · STEADY'}[status])
            badge=row.get_by_text(status,exact=True)
            await expect(badge).to_have_class(re.compile(f'text-{colour}'))
            await expect(row).to_have_class(re.compile(f'border-l-{colour}'))
            await row.scroll_into_view_if_needed()
            metrics=await badge.evaluate('''el=>{
              const canvas=document.createElement('canvas'), c=canvas.getContext('2d');
              const rgba=v=>{c.clearRect(0,0,1,1);c.fillStyle=v;c.fillRect(0,0,1,1);return [...c.getImageData(0,0,1,1).data].map(x=>x/255)};
              const over=(a,b)=>a.slice(0,3).map((x,i)=>x*a[3]+b[i]*(1-a[3]));
              let bg=[1,1,1];const parents=[];for(let p=el;p;p=p.parentElement)parents.unshift(p);
              for(const p of parents)bg=over(rgba(getComputedStyle(p).backgroundColor),bg);
              const fg=rgba(getComputedStyle(el).color).slice(0,3);
              const lum=a=>a.map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((s,x,i)=>s+x*[.2126,.7152,.0722][i],0);
              return {contrast:(Math.max(lum(fg),lum(bg))+.05)/(Math.min(lum(fg),lum(bg))+.05),background:getComputedStyle(el.closest('li')).backgroundColor,border:getComputedStyle(el.closest('li')).borderLeftWidth};
            }''')
            assert metrics['contrast']>=4.5,(theme,status,metrics)
            assert metrics['border']=='4px' and metrics['background']!='rgba(0, 0, 0, 0)',metrics
        await changed.screenshot(path=str(OUT/f'changed-{theme}-{W}.png'))
        await steady.screenshot(path=str(OUT/f'unchanged-{theme}-{W}.png'))
        passed(f'{theme}: actual red/green row tint, 4px accent and status contrast at least 4.5:1')
        assert await page.evaluate('document.documentElement.scrollWidth<=window.innerWidth'), 'page overflows phone width'
        await section(page,'Assessment')
        async with page.expect_download() as d: await page.get_by_role('button',name='PDF Report',exact=True).click()
        file=await d.value;p=OUT/f'mixed-{theme}-{W}.pdf';await file.save_as(p)
        text='\n'.join(pg.extract_text() for pg in PdfReader(str(p)).pages)
        for want in ['Activities changed (2)','Activities unchanged (1)','Changed','Unchanged','Added','Deleted','29/02/2028','01/03/2028','mixed-a.json','mixed-b.json']:
            assert want in text,want
        passed(f'{theme}: downloaded PDF contains all statuses, original comparison counts and UK dates')
        assert not errors,errors
        assert world.report()
    except Exception:
        print('FAILED at',page.url,errors);print(await page.locator('body').aria_snapshot());await page.screenshot(path=str(OUT/f'failure-{theme}-{W}.png'));raise
    finally:await ctx.close()
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(headless=True)
        await journey(b,'light');await journey(b,'dark');await b.close()
    print(f'{OK} checks passed at {W} (mocked sign-in/data)')
asyncio.run(main())
