"""Finance > Xero Reconciliation with a made-up sign-in and made-up Xero copy. Nothing reaches the app server, the
database or Xero: every read is answered here and a server call is answered only where a scenario says so."""
import asyncio,json,sys,datetime
from zoneinfo import ZoneInfo
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from strict import Strict,T,U,isolated_context
from playwright.async_api import async_playwright,expect
W=int(sys.argv[1]) if len(sys.argv)>1 else 1280
OUT=Path('/tmp/browser/xero-recon');OUT.mkdir(parents=True,exist_ok=True)
TODAY=datetime.datetime.now(ZoneInfo('Europe/London')).date()
d=lambda n:(TODAY+datetime.timedelta(days=n)).isoformat()
uk=lambda n:(TODAY+datetime.timedelta(days=n)).strftime('%d/%m/%Y')
RUN=U(500);OK=0
def passed(s):
 global OK
 OK+=1;print('PASS',s,flush=True)
def inv(i,number,contact,due,total,paid=0,credited=0,status='AUTHORISED'):
 return {'xero_invoice_id':f'x-{i}','invoice_number':number,'contact_name':contact,'status':status,'issue_date':d(-60),'due_date':due,'total':total,'amount_paid':paid,'amount_credited':credited,'amount_due':round(total-paid-credited,2)}
INVOICES=[inv(1,'INV-001','Northgate Rail',d(-45),1200),inv(2,'INV-002','Northgate Rail',d(3),600,paid=200),inv(3,'INV-003','Calder Water',d(20),900),
 inv(4,'INV-004','Calder Water',d(-30),500,paid=500,status='PAID'),inv(5,'INV-005','Harbour Estates',d(60),300,credited=100),inv(6,'INV-DUP','Harbour Estates',d(10),50),inv(7,'INV-DUP','Harbour Estates',d(10),50)]
PAYMENTS=[{'xero_payment_id':'p-1','xero_invoice_id':'x-2','payment_date':d(-2),'amount':200,'reference':'BACS ZZ1'},{'xero_payment_id':'p-2','xero_invoice_id':'x-4','payment_date':d(-5),'amount':500,'reference':'BACS ZZ2'}]
def manual(i,number,gross,outstanding):
 return {'id':U(600+i),'invoice_number':number,'client_id':U(1),'client_name':'ZZ Client','issue_date':d(-60),'due_date':d(10),'gross_total':gross,'received':gross-outstanding,'outstanding':outstanding,'expected_date':None,'follow_up_note':'','last_received_on':None,'version':1,'draft_id':None,'note':'','cancelled_at':None,'cancel_reason':None}
MANUAL=[manual(1,'INV-001',1200,1200),manual(2,'INV-002',600,600),manual(3,'ZZ-ONLY',700,700)]
def connection(run=RUN,age_hours=1,status='connected',error=None):
 when=(datetime.datetime.now(datetime.timezone.utc)-datetime.timedelta(hours=age_hours)).isoformat()
 return {'status':status,'xero_tenant_name':'ZZ Fictional Organisation','candidates':[],'scopes':'offline_access accounting.invoices.read accounting.payments.read','authorised_at':when,'current_run_id':run,'last_success_at':when if run else None,'last_error':error,'last_error_at':when if error else None}
def cash(items=()):
 return {'today':d(0),'opening':None,'reserve':None,'reserve_version':None,'actual_in':[],'actual_out':[],'open_invoices':[],'planned_out':[],
  'xero':{'status':'connected','organisation':'ZZ Fictional Organisation','last_success_at':None,'last_error':None,'paid_after_balance':None,'items':list(items)}}
def world(conn,role='owner_admin',invoices=INVOICES,payments=PAYMENTS,manual_rows=MANUAL):
 w=Strict(role=role)
 w.tables['xero_connections']=lambda q,u:conn
 w.tables['xero_sync_runs']=lambda q,u:{'skipped_other_currency':2,'paid_since':d(-400)}
 w.tables['xero_invoice_snapshots']=lambda q,u:invoices
 w.tables['xero_payment_snapshots']=lambda q,u:payments
 w.tables['issued_invoice_balances']=lambda q,u:manual_rows
 w.rpcs['cash_position']=lambda b:cash()
 return w
async def open_page(browser,w,tab=None):
 ctx=await isolated_context(browser,viewport={'width':W,'height':1800});page=await ctx.new_page();outside=[]
 await page.route('**/*',w.handle)
 page.on('request',lambda r:outside.append(r.url) if 'xero.com' in r.url else None)
 await page.goto(f'http://localhost:8080/t/{T}/finance?view=xero'+(f'&tab={tab}' if tab else ''))
 return ctx,page,outside
async def no_overflow(page):
 assert await page.evaluate('document.documentElement.scrollWidth<=document.documentElement.clientWidth+1'),'page scrolls sideways'
async def scenario(browser,name,w,run,tab=None):
 ctx,page,outside=await open_page(browser,w,tab)
 try:
  await run(page,w)
  await no_overflow(page)
  assert not outside,outside
  assert not w.forwarded,w.forwarded
  await page.screenshot(path=str(OUT/f'{name}-{W}.png'))
 except Exception:
  print(await page.locator('body').aria_snapshot());await page.screenshot(path=str(OUT/f'failure-{name}-{W}.png'));raise
 finally: await ctx.close()

async def not_connected(page,w):
 await expect(page.get_by_text('Not Connected To Xero',exact=True)).to_be_visible()
 await expect(page.get_by_text('Nothing has been read from Xero, so there are no figures to show.',exact=False)).to_be_visible()
 await expect(page.get_by_role('link',name='Settings > Xero')).to_be_visible()
 await expect(page.get_by_role('tablist')).to_have_count(0)
 await expect(page.get_by_text('£')).to_have_count(0)
 assert not [x for x in w.stopped if 'google' not in x and 'gstatic' not in x],w.stopped
 passed('not connected: a plain empty state with a link to Settings > Xero, no tabs, no money figure, no server call')
async def never_refreshed(page,w):
 await expect(page.get_by_text('Never refreshed',exact=True)).to_be_visible()
 await expect(page.get_by_text('Nothing has been read from Xero yet. Choose Refresh From Xero.')).to_be_visible()
 await expect(page.get_by_role('button',name='Refresh From Xero')).to_be_enabled()
 await expect(page.get_by_role('tablist')).to_have_count(0)
 await expect(page.get_by_text('£')).to_have_count(0)
 passed('connected but never refreshed: says so, offers the manual refresh, shows no figure')
async def summary(page,w):
 cards=page.get_by_role('list',name='Receivables in Xero')
 for label,value,note in [('Outstanding In Xero','£2,800.00','6 invoices'),('Overdue','£1,200.00','1 invoice past the due date'),('Due In Next 7 Days','£400.00','1 invoice, today included'),('Due In Next 30 Days','£1,400.00','4 invoices, includes the next 7 days')]:
  card=cards.get_by_role('button',name=f'{label}: {value}. Show these invoices',exact=True)
  await expect(card).to_be_visible();await expect(card).to_contain_text(note)
 passed('summary: outstanding £2,800.00, overdue £1,200.00, due in 7 days £400.00 and in 30 days £1,400.00, each with its invoice count')
 ageing=page.get_by_role('region',name='Ageing of outstanding invoices')
 await expect(ageing.get_by_role('listitem').filter(has_text='Not Yet Due')).to_contain_text('£1,600.00')
 await expect(ageing.get_by_role('listitem').filter(has_text='31 To 60 Days Overdue')).to_contain_text('£1,200.00')
 await expect(ageing.get_by_role('listitem').filter(has_text='1 To 30 Days Overdue')).to_contain_text('£0.00')
 await expect(ageing.get_by_text('No Due Date In Xero')).to_have_count(0)
 conc=page.get_by_role('region',name='Customer concentration')
 await expect(conc).to_contain_text('The largest customer owes 57% of the outstanding amount.')
 await expect(conc.get_by_role('listitem').filter(has_text='Northgate Rail')).to_contain_text('£1,600.00')
 await expect(conc.get_by_role('listitem').filter(has_text='Harbour Estates')).to_contain_text('11%')
 passed('summary: ageing lines and customer concentration (largest 57%) match the made-up copy; the paid invoice is in neither')
 rec=page.get_by_role('region',name='Against your records')
 for label,n in [('Agree With Your Records','1'),('Differ From Your Records','1'),('In Xero, Not Recorded Here','5'),('Recorded Here, Not In Xero','1')]:
  await expect(rec.locator('div').filter(has=page.get_by_text(label,exact=True)).last).to_contain_text(n)
 await expect(rec.get_by_role('button',name='Review 8 Exceptions')).to_be_visible()
 await expect(page.get_by_text('2 invoices in other currencies were left out rather than converted.')).to_be_attached()
 await expect(page.get_by_role('tab',name='Exceptions 8')).to_be_visible()
 passed('summary: counts against your own records, 8 exceptions flagged, other-currency invoices reported as left out')
 # Drill-down: the overdue card opens the invoice list narrowed to overdue.
 await cards.get_by_role('button',name='Overdue: £1,200.00. Show these invoices',exact=True).click()
 await expect(page.get_by_role('tab',name='Invoices')).to_have_attribute('aria-selected','true')
 await expect(page.get_by_role('button',name='Overdue',exact=True)).to_have_attribute('aria-pressed','true')
 rows=page.get_by_role('list',name='Sales invoices in Xero').locator(':scope > li')
 await expect(rows).to_have_count(1)
 await expect(rows).to_contain_text('INV-001');await expect(rows).to_contain_text('Overdue by 45 days');await expect(rows).to_contain_text('Agrees With Your Record')
 await expect(page.get_by_role('status').filter(has_text='shown')).to_have_text('1 invoice shown, £1,200.00 outstanding in Xero.')
 assert 'tab=invoices' in page.url,page.url
 passed('drill-down: the Overdue card opens Invoices with the Overdue filter on, one row, overdue by 45 days')
async def invoices(page,w):
 lst=page.get_by_role('list',name='Sales invoices in Xero');rows=lst.locator(':scope > li')
 await expect(page.get_by_role('button',name='Outstanding',exact=True)).to_have_attribute('aria-pressed','true')
 await expect(rows).to_have_count(6)
 await expect(lst.get_by_text('INV-004')).to_have_count(0)
 await page.get_by_role('button',name='All',exact=True).click()
 await expect(rows).to_have_count(7)
 await page.get_by_role('button',name='Paid',exact=True).click()
 await expect(rows).to_have_count(1);await expect(rows).to_contain_text('Paid in Xero')
 await page.get_by_role('button',name='Part Paid',exact=True).click()
 await expect(rows).to_have_count(1);await expect(rows).to_contain_text('INV-002');await expect(rows).to_contain_text('outstanding here £600.00')
 await page.get_by_role('button',name='Show details for INV-002').click()
 await expect(rows).to_contain_text('BACS ZZ1');await expect(rows).to_contain_text(uk(-2));await expect(rows).to_contain_text('Recorded by hand: counted there, not twice')
 await page.get_by_role('button',name='Credited',exact=True).click()
 await expect(rows).to_have_count(1);await expect(rows).to_contain_text('INV-005');await expect(rows).to_contain_text('£200.00');await expect(rows).to_contain_text('of £300.00')
 passed('filters: outstanding hides the paid invoice; paid, part-paid and credited each show the right invoice; details list the payment and the record held here')
 await page.get_by_role('button',name='All',exact=True).click()
 box=page.get_by_role('searchbox',name='Search invoices by number or contact')
 await box.fill('calder')
 await expect(rows).to_have_count(2)
 await box.fill('inv-dup')
 await expect(rows).to_have_count(2);await expect(rows.first).to_contain_text('This number is on more than one Xero invoice')
 await box.fill('no such invoice')
 await expect(page.get_by_text('Nothing matches. Choose another filter or clear the search.')).to_be_visible()
 await box.fill('')
 passed('search: by contact and by number, duplicates are flagged, and an empty result says so')
 # Cash forecast: only invoices not recorded by hand, with money owed, can be ticked.
 await expect(lst.get_by_role('checkbox')).to_have_count(4)
 await expect(lst.get_by_role('checkbox',name='Add INV-001 to the cash forecast')).to_have_count(0)
 await expect(lst.get_by_role('checkbox',name='Add INV-002 to the cash forecast')).to_have_count(0)
 await expect(lst.get_by_role('checkbox',name='Add INV-004 to the cash forecast')).to_have_count(0)
 add=page.get_by_role('button',name='Add Ticked To Cash Forecast')
 await expect(add).to_be_disabled()
 await lst.get_by_role('checkbox',name='Add INV-003 to the cash forecast').check()
 await expect(page.get_by_text('1 ticked, £900.00 outstanding in Xero.')).to_be_visible()
 w.rpcs['select_xero_invoices_for_cash']=lambda b:1
 await add.click()
 dialog=page.get_by_role('dialog')
 await expect(dialog).to_contain_text('1 invoice, £900.00 outstanding in Xero.')
 await dialog.get_by_role('button',name='Add 1 balance').click()
 await expect(page.get_by_text('Added to the cash forecast.').first).to_be_visible()
 sent=w.called('select_xero_invoices_for_cash')
 assert len(sent)==1 and sent[0]['_invoice_ids']==['x-3'] and sent[0]['_run']==RUN and sent[0]['_tenant']==T,sent
 passed('cash forecast: invoices recorded by hand or paid cannot be ticked; one chosen invoice is sent once, by its Xero identity, for the copy on screen')
async def customers(page,w):
 lst=page.get_by_role('list',name='Customer balances in Xero');rows=lst.locator(':scope > li')
 await expect(rows).to_have_count(3)
 await expect(rows.nth(0)).to_contain_text('Northgate Rail');await expect(rows.nth(0)).to_contain_text('£1,600.00');await expect(rows.nth(0)).to_contain_text('£1,200.00 overdue on 1 invoice')
 await expect(rows.nth(1)).to_contain_text('Calder Water');await expect(rows.nth(1)).to_contain_text('Nothing overdue');await expect(rows.nth(1)).to_contain_text('1 invoice')
 await expect(rows.nth(2)).to_contain_text('Harbour Estates');await expect(rows.nth(2)).to_contain_text('£300.00')
 await expect(page.get_by_text('3 customers with £2,800.00 outstanding in Xero.',exact=False)).to_be_visible()
 await lst.get_by_role('button',name='Show outstanding invoices for Harbour Estates').click()
 await expect(page.get_by_role('tab',name='Invoices')).to_have_attribute('aria-selected','true')
 await expect(page.get_by_text('Customer: Harbour Estates')).to_be_visible()
 await expect(page.get_by_role('list',name='Sales invoices in Xero').locator(':scope > li')).to_have_count(3)
 await page.get_by_role('button',name='Show every customer').click()
 await expect(page.get_by_role('list',name='Sales invoices in Xero').locator(':scope > li')).to_have_count(6)
 passed('customers: largest first with overdue amounts; a customer opens their outstanding invoices and the narrowing can be cleared')
async def receipts_tab(page,w):
 await expect(page.get_by_text('Received In Last 30 Days').locator('..')).to_contain_text('£700.00')
 await expect(page.get_by_text('Part-Paid Invoices').locator('..')).to_contain_text('£200.00 received so far, still owed more')
 await expect(page.get_by_text('Credited In Xero').locator('..')).to_contain_text('£100.00')
 rows=page.get_by_role('list',name='Payments recorded in Xero').locator(':scope > li')
 await expect(rows).to_have_count(2)
 await expect(rows.nth(0)).to_contain_text('INV-002');await expect(rows.nth(0)).to_contain_text('£200.00');await expect(rows.nth(0)).to_contain_text('Part Payment')
 await expect(rows.nth(1)).to_contain_text('INV-004');await expect(rows.nth(1)).to_contain_text('£500.00');await expect(rows.nth(1).get_by_text('Part Payment')).to_have_count(0)
 await expect(page.get_by_text('Xero payments are never added to your bank balance here',exact=False)).to_be_visible()
 passed('receipts: newest first, the part-payment is marked, last 30 days £700.00, and a clear note that nothing is added to the bank balance')
async def exceptions_tab(page,w):
 await expect(page.get_by_text('8 differences to check.',exact=False)).to_be_visible()
 group=page.get_by_role('group',name='Kind of exception')
 for label in ['All (8)','Same Invoice Number More Than Once In Xero (2)','Outstanding Amounts Differ (1)','In Xero, Not Recorded Here (4)','Recorded Here, Not In This Xero Copy (1)']:
  await expect(group.get_by_role('button',name=label,exact=True)).to_be_visible()
 await expect(group.get_by_role('button',name='Totals Differ',exact=False)).to_have_count(0)
 rows=page.get_by_role('list',name='Exceptions').locator(':scope > li')
 await expect(rows).to_have_count(8)
 await group.get_by_role('button',name='Outstanding Amounts Differ (1)',exact=True).click()
 await expect(rows).to_have_count(1)
 await expect(rows).to_contain_text('INV-002');await expect(rows).to_contain_text('£400.00');await expect(rows).to_contain_text('£600.00');await expect(rows).to_contain_text('−£200.00')
 await group.get_by_role('button',name='Recorded Here, Not In This Xero Copy (1)',exact=True).click()
 await expect(rows).to_contain_text('ZZ-ONLY');await expect(rows).to_contain_text('£700.00')
 await group.get_by_role('button',name='In Xero, Not Recorded Here (4)',exact=True).click()
 await expect(rows.filter(has_text='INV-004')).to_have_count(0)
 await rows.get_by_role('button',name='Show invoice INV-003').click()
 await expect(page.get_by_role('list',name='Sales invoices in Xero').locator(':scope > li')).to_have_count(1)
 assert not w.refused,w.refused
 passed('exceptions: missing on each side, duplicates and the outstanding discrepancy (Xero £400.00, here £600.00, difference −£200.00); the paid invoice is not listed; nothing was saved')
async def stale(page,w):
 await expect(page.get_by_text('Older than 24 hours',exact=True)).to_be_visible()
 await expect(page.get_by_text('Last refresh failed',exact=False)).to_contain_text('Xero is limiting requests at the moment')
 await expect(page.get_by_text('This copy is older than 24 hours. Refresh from Xero before adding balances to the forecast.')).to_be_visible()
 lst=page.get_by_role('list',name='Sales invoices in Xero')
 await expect(lst.get_by_role('checkbox',name='Add INV-003 to the cash forecast')).to_be_disabled()
 await expect(page.get_by_role('button',name='Add Ticked To Cash Forecast')).to_be_disabled()
 w.serverfn=lambda raw:{'ok':False,'code':'XERO_NOT_RELEASED'}
 await page.get_by_role('button',name='Refresh From Xero').click()
 await expect(page.get_by_text('has not been released for use yet, so nothing was sent to Xero. The earlier copy is unchanged.',exact=False)).to_be_visible()
 await expect(lst.locator(':scope > li')).to_have_count(6)
 assert len(w.called('serverfn'))==1
 passed('stale copy with a failed refresh: both are shown, nothing can be added to the forecast, and a refused refresh keeps the earlier copy on screen')
async def empty_copy(page,w):
 await expect(page.get_by_role('button',name='Outstanding In Xero: £0.00. Show these invoices',exact=True)).to_be_visible()
 await expect(page.get_by_text('Nothing is outstanding in this Xero copy, so there is no ageing or customer breakdown to show.')).to_be_visible()
 await expect(page.get_by_role('button',name='No Exceptions To Review')).to_be_visible()
 await page.get_by_role('tab',name='Exceptions').click()
 await expect(page.get_by_text('There is nothing to compare yet: this Xero copy has no invoices and none are recorded here.')).to_be_visible()
 await page.get_by_role('tab',name='Receipts').click()
 await expect(page.get_by_text('This copy holds no payments against its invoices.')).to_be_visible()
 await page.get_by_role('tab',name='Customers').click()
 await expect(page.get_by_text('Nothing is outstanding in this Xero copy, so no customer has a balance.')).to_be_visible()
 await page.get_by_role('tab',name='Invoices').click()
 await expect(page.get_by_text('Xero returned no authorised or paid GBP sales invoices.')).to_be_visible()
 passed('an empty copy: true noughts and a plain empty state in every section, no invented figure')
async def refused(page,w):
 await expect(page.get_by_text('Finance Is For Owner/Admins')).to_be_visible()
 assert not [r for r in w.reads if r.startswith('xero_')],w.reads
 passed('Resource Manager: refused on the page and no Xero table is asked for')
async def second_admin(page,w):
 await expect(page.get_by_text('Xero Is For The Verified Owner Only',exact=True)).to_be_visible()
 await expect(page.get_by_role('button',name='Refresh From Xero')).to_have_count(0)
 await expect(page.get_by_role('tab')).to_have_count(0)
 body=await page.locator('body').inner_text()
 for leak in ['ZZ Fictional Organisation','INV-001','£']: assert leak not in body,leak
 passed('a second Owner/Admin: told Xero is for the verified owner only; no figure, organisation, tab or Refresh button')
async def second_admin_cash(page,w):
 await page.goto(f'http://localhost:8080/t/{T}/finance?view=cash')
 await expect(page.get_by_text("Balances from Xero are shown only to the business's verified owner")).to_be_visible()
 body=await page.locator('body').inner_text()
 assert 'ZZ Fictional Organisation' not in body
 await expect(page.get_by_role('button',name='Expected Date')).to_have_count(0)
 passed('a second Owner/Admin in the cash forecast: told Xero balances are withheld; none shown and none can be changed')
def withheld():
 # What the database gives anyone who is not the verified owner: no Xero rows at all, and a forecast marked as withheld.
 w=world(None)
 c=cash(); c['xero']={'status':None,'organisation':None,'last_success_at':None,'last_error':None,'paid_after_balance':None,'items':[],'restricted':True}
 w.rpcs['cash_position']=lambda b:c
 for t in ['xero_sync_runs','xero_invoice_snapshots','xero_payment_snapshots']: w.tables[t]=lambda q,u:[]
 return w
async def main():
 async with async_playwright() as p:
  browser=await p.chromium.launch(headless=True)
  await scenario(browser,'not-connected',world(None),not_connected)
  await scenario(browser,'never-refreshed',world(connection(run=None)),never_refreshed)
  await scenario(browser,'summary',world(connection()),summary)
  await scenario(browser,'invoices',world(connection()),invoices,'invoices')
  await scenario(browser,'customers',world(connection()),customers,'customers')
  await scenario(browser,'receipts',world(connection()),receipts_tab,'receipts')
  await scenario(browser,'exceptions',world(connection()),exceptions_tab,'exceptions')
  await scenario(browser,'stale',world(connection(age_hours=30,error='XERO_RATE_LIMIT')),stale,'invoices')
  await scenario(browser,'empty',world(connection(),invoices=[],payments=[],manual_rows=[]),empty_copy)
  await scenario(browser,'refused',world(connection(),role='resource_manager'),refused)
  await scenario(browser,'second-admin',withheld(),second_admin)
  await scenario(browser,'second-admin-cash',withheld(),second_admin_cash)
  await browser.close()
 print(f'{OK} checks passed at {W}')
asyncio.run(main())
