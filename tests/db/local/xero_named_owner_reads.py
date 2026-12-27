"""Proposed narrowing of who may read imported Xero rows (docs/xero/proposed/xero_named_owner_reads.sql), checked in
private local PostgreSQL. Made-up businesses, people and invoices only. No connection to the app's database or to Xero."""
import pathlib,sys
sys.path.insert(0,str(pathlib.Path(__file__).parent))
from pg import Checks,fresh,must,ROOT
T,T2='00000000-0000-0000-0000-00000000ea11','00000000-0000-0000-0000-00000000ea12'
O,O2,RM,EMP,OT='10000000-0000-0000-0000-00000000ea11','10000000-0000-0000-0000-00000000ea14','10000000-0000-0000-0000-00000000ea12','10000000-0000-0000-0000-00000000ea15','10000000-0000-0000-0000-00000000ea13'
RUN,RUN2='20000000-0000-0000-0000-00000000ea11','20000000-0000-0000-0000-00000000ea12'
PROPOSED='docs/xero/proposed/xero_named_owner_reads.sql'; ROLLBACK='docs/xero/rollback/xero_named_owner_reads_rollback.sql'
MIG=[f'drizzle/migrations/{f.name}' for f in sorted((ROOT/'drizzle/migrations').glob('*.sql')) if int(f.name[:4])>115]
db=fresh('erc_xero_named_reads',*MIG); c=Checks(db)
must(db,f"""
insert into auth.users(id,email) values ('{O}','owner@zz-nr.test'),('{O2}','owner2@zz-nr.test'),('{RM}','rm@zz-nr.test'),('{EMP}','emp@zz-nr.test'),('{OT}','other@zz-nr.test');
insert into tenants(id,business_name,display_name,project_prefix,is_demo) values('{T}','Named private','Named','NRA',true),('{T2}','Named other','Named other','NRB',true);
update tenants set owner_user_id='{O}' where id='{T}';
update tenants set owner_user_id='{OT}' where id='{T2}';
update tenant_modules set enabled=true where tenant_id in('{T}','{T2}') and module_id in('clients_projects','commercial');
insert into tenant_memberships(tenant_id,user_id,email,role,status,commercial_access) values('{T}','{O}','owner@zz-nr.test','owner_admin','active',true),('{T}','{O2}','owner2@zz-nr.test','owner_admin','active',true),
 ('{T}','{RM}','rm@zz-nr.test','resource_manager','active',true),('{T}','{EMP}','emp@zz-nr.test','employee','active',false),('{T2}','{OT}','other@zz-nr.test','owner_admin','active',true);
""")
for t,run,org in [(T,RUN,'org-a'),(T2,RUN2,'org-b')]:
    must(db,f"""
insert into xero_connections(tenant_id,status,xero_tenant_id,xero_tenant_name,current_run_id,last_success_at) values('{t}','connected','{org}','ZZ Fictional','{run}',now());
insert into xero_sync_runs(id,tenant_id,xero_tenant_id,status) values('{run}','{t}','{org}','complete');
insert into xero_invoice_snapshots(tenant_id,run_id,xero_invoice_id,invoice_number,contact_name,status,due_date,total,amount_paid,amount_credited,amount_due) values
 ('{t}','{run}','x-1','ZZ-1','ZZ Contact','AUTHORISED',current_date+10,100,0,0,100),('{t}','{run}','x-2','ZZ-2','ZZ Contact','PAID',current_date-10,50,50,0,0);
insert into xero_payment_snapshots(tenant_id,run_id,xero_payment_id,xero_invoice_id,payment_date,amount) values('{t}','{run}','p-1','x-2',current_date-5,50);
insert into xero_cash_selections(tenant_id,request_id,xero_tenant_id,xero_invoice_id,invoice_number,contact_name,due_date,total,amount_due) values('{t}',gen_random_uuid(),'{org}','x-1','ZZ-1','ZZ Contact',current_date+10,100,100);
""")
TABLES=['xero_connections','xero_sync_runs','xero_invoice_snapshots','xero_payment_snapshots','xero_cash_selections']
ROWS={'xero_connections':1,'xero_sync_runs':1,'xero_invoice_snapshots':2,'xero_payment_snapshots':1,'xero_cash_selections':1}
count=lambda t,tenant=T:f"select count(*) from {t} where tenant_id='{tenant}'"
COUNT="select (select count(*) from information_schema.tables where table_schema='public')||'|'||(select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public')||'|'||(select count(*) from pg_policies where schemaname='public')"
SHAPE="select md5(string_agg(table_name||'.'||column_name||':'||data_type,',' order by table_name,ordinal_position)) from information_schema.columns where table_schema='public'"
FUNCS="select md5(string_agg(p.proname||':'||md5(p.prosrc)||':'||coalesce(p.proacl::text,''),',' order by p.proname,p.oid)) from pg_proc p where p.pronamespace='public'::regnamespace and p.proname not in('xero_named_reader','xero_assent_owner_guard')"
OLD="select md5(string_agg(policyname||':'||coalesce(qual,'')||':'||permissive,',' order by tablename,policyname)) from pg_policies where schemaname='public' and policyname not like 'Only the verified owner reads%'"
DATA="select "+"||'|'||".join(f"(select count(*) from {t})" for t in TABLES)
CASH=lambda t=T:f"select jsonb_array_length(cash_position('{t}')->'xero'->'items')"
ALLF="select md5(string_agg(p.proname||':'||md5(p.prosrc)||':'||coalesce(p.proacl::text,''),',' order by p.proname,p.oid)) from pg_proc p where p.pronamespace='public'::regnamespace"
allf=must(db,ALLF); before=must(db,COUNT); shape=must(db,SHAPE); funcs=must(db,FUNCS); old=must(db,OLD); data=must(db,DATA)

# Before: the existing rule. Any Owner/Admin with Commercial on reads the copy; this is the gap the proposal closes.
for t in TABLES:
    c.check(f'before: the verified owner reads {t}',O,count(t),str(ROWS[t]))
    c.check(f'before: a second Owner/Admin with Commercial on also reads {t}',O2,count(t),str(ROWS[t]))
    c.check(f'before: a Resource Manager with commercial access reads nothing from {t}',RM,count(t),'0')

must(db,file=str(ROOT/PROPOSED),one=True)
b=[int(x) for x in before.split('|')]
c.check('additive: no new table, two new functions, five new policies',"",COUNT,f"{b[0]}|{b[1]+2}|{b[2]+5}")
c.check('no table or column changed',"",SHAPE,shape)
c.check('no existing function or its grants changed',"",FUNCS,funcs)
c.check('no existing policy changed or removed',"",OLD,old)
c.check('no row added, changed or removed',"",DATA,data)
c.check('all five new policies are restrictive, for reading only, for signed-in people only',"","select count(*)||'|'||bool_and(permissive='RESTRICTIVE')::text||'|'||bool_and(cmd='SELECT')::text||'|'||bool_and(roles='{authenticated}')::text from pg_policies where policyname like 'Only the verified owner reads%'",'5|true|true|true')
c.check('signed-out visitors cannot call the new function',"","select has_function_privilege('anon','public.xero_named_reader(uuid)','execute')::text",'false')
c.check('the helper answers true or false, never null, even for a business that does not exist',O,"select xero_named_reader('00000000-0000-0000-0000-000000000000')::text",'false')

for t in TABLES:
    c.check(f'after: the verified owner still reads {t}',O,count(t),str(ROWS[t]))
    c.check(f'after: a second Owner/Admin with Commercial on reads nothing from {t}',O2,count(t),'0')
    c.check(f'after: a Resource Manager with commercial access reads nothing from {t}',RM,count(t),'0')
    c.check(f'after: an employee reads nothing from {t}',EMP,count(t),'0')
    c.check(f'after: the verified owner of another business reads nothing from this business in {t}',OT,count(t),'0')
    c.check(f'after: that other owner still reads their own business in {t}',OT,count(t,T2),str(ROWS[t]))
    c.check(f'after: the verified owner of this business reads nothing from the other business in {t}',O,count(t,T2),'0')
    c.check(f'after: a signed-out visitor is refused {t}','anon',count(t),'err:permission denied')
    c.check(f'after: nobody signed in can write to {t}',O,f"delete from {t} where tenant_id='{T}'",'err:permission denied')

# The owner must stay an active Owner/Admin with Commercial on: ownership alone is not enough.
must(db,f"update tenant_modules set enabled=false where tenant_id='{T}' and module_id='commercial'")
c.check('with Commercial switched off for the business, the verified owner is not a Finance admin and reads nothing',O,f"select finance_admin('{T}')::text||'|'||xero_named_reader('{T}')::text||'|'||(select count(*) from xero_invoice_snapshots where tenant_id='{T}')",'false|false|0')
must(db,f"update tenant_modules set enabled=true where tenant_id='{T}' and module_id='commercial'")
must(db,f"update tenant_memberships set status='suspended' where tenant_id='{T}' and user_id='{O}'")
c.check('a suspended owner reads nothing',O,count('xero_invoice_snapshots'),'0')
must(db,f"update tenant_memberships set status='active' where tenant_id='{T}' and user_id='{O}'")
must(db,f"update tenants set owner_user_id=null where id='{T}'")
c.check('with no verified owner recorded, nobody reads the copy (fail closed)',O,count('xero_invoice_snapshots'),'0')
c.check('with no verified owner recorded, the second Owner/Admin still reads nothing',O2,count('xero_invoice_snapshots'),'0')
must(db,f"update tenants set owner_user_id='{O}' where id='{T}'")
c.check('an Owner/Admin cannot make themselves the verified owner',O2,f"update tenants set owner_user_id='{O2}' where id='{T}'",'err:')
c.check('with the owner restored, the owner reads the copy again',O,count('xero_invoice_snapshots'),'2')

# Acceptance: only the verified owner's can be recorded, however the function is reached.
V,SHA='2027-01-10','a'*64
must(db,f"insert into xero_policy_versions(version,content_sha256) values('{V}','{SHA}')")
ASSENT=lambda t=T:f"select (record_xero_assent('{t}','{V}','{SHA}') is not null)::text"
c.check('a second Owner/Admin with Commercial on cannot record acceptance by calling the database directly',O2,ASSENT(),'err:XERO_NOT_NAMED')
c.check('a Resource Manager cannot record acceptance',RM,ASSENT(),'err:')
c.check('the verified owner of another business cannot record acceptance for this one',OT,ASSENT(),'err:')
c.check('nothing was recorded by those attempts',"","select (select count(*) from xero_assents)||'|'||(select count(*) from xero_audit_events)",'0|0')
c.check('the verified owner records their own acceptance',O,ASSENT(),'true')
c.check('and the gate then shows it as accepted for the owner only',O,f"select xero_gate('{T}')->>'assented'",'true')
c.check('the second Owner/Admin is still shown as not accepted',O2,f"select xero_gate('{T}')->>'assented'",'false')
c.check('exactly one acceptance and one audit line exist',"","select (select count(*) from xero_assents)||'|'||(select count(*) from xero_audit_events)",'1|1')
must(db,f"update tenants set owner_user_id=null where id='{T2}'")
c.check('with no verified owner recorded for a business, nobody can record acceptance for it',OT,ASSENT(T2),'err:XERO_NOT_NAMED')
must(db,f"update tenants set owner_user_id='{OT}' where id='{T2}'")
c.check('the guard cannot be called directly by a signed-in person',O,"select has_function_privilege('authenticated','public.xero_assent_owner_guard()','execute')::text",'false')

# Stated limitation: the cash forecast function runs with its owner's rights, so a second Owner/Admin still sees chosen balances there.
c.check('limitation kept visible: the verified owner sees the chosen balance in the cash forecast',O,CASH(),'1')
c.check('limitation kept visible: a second Owner/Admin with Commercial on still sees it there (not closed by this file)',O2,CASH(),'1')
c.check('a Resource Manager is still refused the cash forecast',RM,CASH(),'err:')

must(db,file=str(ROOT/ROLLBACK),one=True)
c.check('undo: counts are back to where they started',"",COUNT,before)
c.check('undo: every function and grant is as before',"",ALLF,allf)
c.check('undo: the second Owner/Admin reads the copy again, as before',O2,count('xero_invoice_snapshots'),'2')
c.check('undo: no row was lost',"",DATA,data)
c.check('undo: the acceptance already recorded is kept',"","select count(*) from xero_assents",'1')
c.done('xero named-owner reads')
