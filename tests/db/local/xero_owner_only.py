"""Only the verified owner manages Xero or sees anything from it, including inside the cash forecast
(xero_owner_only_management), checked in private local PostgreSQL. Made-up businesses, people and invoices only.
No connection to the app's database or to Xero."""
import pathlib,sys
sys.path.insert(0,str(pathlib.Path(__file__).parent))
from pg import Checks,fresh,must,ROOT
T,T2='00000000-0000-0000-0000-00000000eb11','00000000-0000-0000-0000-00000000eb12'
O,O2,RM,EMP,OT='10000000-0000-0000-0000-00000000eb11','10000000-0000-0000-0000-00000000eb14','10000000-0000-0000-0000-00000000eb12','10000000-0000-0000-0000-00000000eb15','10000000-0000-0000-0000-00000000eb13'
RUN,RUN2='20000000-0000-0000-0000-00000000eb11','20000000-0000-0000-0000-00000000eb12'
CL='30000000-0000-0000-0000-00000000eb11'
found=sorted((ROOT/'drizzle/migrations').glob('*_xero_owner_only_management.sql'))
CHANGE=str(found[0].relative_to(ROOT)) if found else 'docs/xero/proposed/xero_owner_only_management.sql'
N=int(found[0].name[:4]) if found else 10**6
ROLLBACK='docs/xero/rollback/xero_owner_only_management_rollback.sql'
MIG=[f'drizzle/migrations/{f.name}' for f in sorted((ROOT/'drizzle/migrations').glob('*.sql')) if 115<int(f.name[:4])<N]
db=fresh('erc_xero_owner_only',*MIG); c=Checks(db)
must(db,f"""
insert into auth.users(id,email) values ('{O}','owner@zz-oo.test'),('{O2}','owner2@zz-oo.test'),('{RM}','rm@zz-oo.test'),('{EMP}','emp@zz-oo.test'),('{OT}','other@zz-oo.test');
insert into tenants(id,business_name,display_name,project_prefix,is_demo) values('{T}','Owner only private','Owner only','OOA',true),('{T2}','Owner only other','Owner other','OOB',true);
update tenants set owner_user_id='{O}' where id='{T}';
update tenants set owner_user_id='{OT}' where id='{T2}';
update tenant_modules set enabled=true where tenant_id in('{T}','{T2}') and module_id in('clients_projects','commercial');
insert into tenant_memberships(tenant_id,user_id,email,role,status,commercial_access) values('{T}','{O}','owner@zz-oo.test','owner_admin','active',true),('{T}','{O2}','owner2@zz-oo.test','owner_admin','active',true),
 ('{T}','{RM}','rm@zz-oo.test','resource_manager','active',true),('{T}','{EMP}','emp@zz-oo.test','employee','active',false),('{T2}','{OT}','other@zz-oo.test','owner_admin','active',true);
insert into clients(id,tenant_id,name) values('{CL}','{T}','ZZ Client');
insert into cash_balances(tenant_id,balance_date,amount) values('{T}',current_date-3,1000);
""")
for t,run,org in [(T,RUN,'org-a'),(T2,RUN2,'org-b')]:
    must(db,f"""
insert into xero_connections(tenant_id,status,xero_tenant_id,xero_tenant_name,current_run_id,last_success_at) values('{t}','connected','{org}','ZZ Fictional Org','{run}',now());
insert into xero_sync_runs(id,tenant_id,xero_tenant_id,status) values('{run}','{t}','{org}','complete');
insert into xero_invoice_snapshots(tenant_id,run_id,xero_invoice_id,invoice_number,contact_name,status,due_date,total,amount_paid,amount_credited,amount_due) values
 ('{t}','{run}','x-1','ZZ-1','ZZ Contact','AUTHORISED',current_date+10,100,40,0,60),('{t}','{run}','x-2','ZZ-2','ZZ Contact','AUTHORISED',current_date+20,77,0,0,77);
insert into xero_payment_snapshots(tenant_id,run_id,xero_payment_id,xero_invoice_id,payment_date,amount) values('{t}','{run}','p-1','x-1',current_date-1,40);
insert into xero_cash_selections(tenant_id,request_id,xero_tenant_id,xero_invoice_id,invoice_number,contact_name,due_date,total,amount_due) values('{t}',gen_random_uuid(),'{org}','x-1','ZZ-1','ZZ Contact',current_date+10,100,60);
insert into xero_contact_links(tenant_id,client_id,xero_contact_id,xero_contact_name) select '{t}',id,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','ZZ Contact' from clients where tenant_id='{t}';
insert into xero_limits(tenant_id) values('{t}') on conflict do nothing;
insert into xero_request_usage(tenant_id,hour,requests) values('{t}',date_trunc('hour',now()),3);
insert into xero_write_settings(tenant_id,time_account_code,expense_account_code,tax_type) values('{t}','200','429','OUTPUT2');
insert into xero_audit_events(tenant_id,action,outcome) values('{t}','refresh','OK');
""")
SEL=must(db,f"select id from xero_cash_selections where tenant_id='{T}'")
MORE=['xero_audit_events','xero_contact_links','xero_limits','xero_request_usage','xero_write_settings']
count=lambda t,tenant=T:f"select count(*) from {t} where tenant_id='{tenant}'"
PATCHED="('cash_position','select_xero_invoices_for_cash','set_xero_cash_expected_date','remove_xero_cash_selection','set_xero_contact_link','set_xero_write_opt_in','set_xero_write_settings','xero_push_release','xero_write_ready','xero_owner_guard')"
ALLF="select md5(string_agg(p.proname||':'||md5(p.prosrc)||':'||coalesce((select string_agg(a::text,',' order by a::text) from unnest(p.proacl) a),''),',' order by p.proname,p.oid)) from pg_proc p where p.pronamespace='public'::regnamespace"
OTHERF=ALLF+f" and p.proname not in {PATCHED}"
COUNT="select (select count(*) from information_schema.tables where table_schema='public')||'|'||(select count(*) from pg_proc p where p.pronamespace='public'::regnamespace)||'|'||(select count(*) from pg_policies where schemaname='public')"
SHAPE="select md5(string_agg(table_name||'.'||column_name||':'||data_type,',' order by table_name,ordinal_position)) from information_schema.columns where table_schema='public'"
OLDPOL="select md5(string_agg(policyname||':'||coalesce(qual,'')||':'||permissive,',' order by tablename,policyname)) from pg_policies where schemaname='public' and policyname not in (select policyname from pg_policies where schemaname='public' and permissive='RESTRICTIVE' and tablename in ('xero_assents','xero_audit_events','xero_contact_links','xero_invoice_pushes','xero_limits','xero_request_usage','xero_write_settings'))"
ROWSQ="select "+"||'|'||".join(f"(select count(*) from {t})" for t in ['xero_connections','xero_invoice_snapshots','xero_payment_snapshots','xero_cash_selections']+MORE)
X=lambda k,t=T:f"select coalesce(cash_position('{t}')->'xero'->>'{k}','null')"
ITEMS=lambda t=T:f"select jsonb_array_length(cash_position('{t}')->'xero'->'items')"
REST=lambda t=T:f"select md5((cash_position('{t}') - 'xero')::text)"
LEAK=lambda t=T:f"select (cash_position('{t}')::text ~ 'ZZ|org-a|x-1|\"60|\"40')::text"
PICK=lambda t=T,run=RUN:f"select select_xero_invoices_for_cash('{t}','{run}',array['x-2'],gen_random_uuid())"
DATE=f"select set_xero_cash_expected_date('{T}','{SEL}',current_date+5,(select version from xero_cash_selections where id='{SEL}'))"
DATE_O2=f"select set_xero_cash_expected_date('{T}','{SEL}',current_date+5,1)"
REMOVE_O2=f"select remove_xero_cash_selection('{T}','{SEL}',1)"
MANAGE={
 'choose a Xero balance for the forecast':PICK(),
 'change the expected date of a chosen Xero balance':DATE_O2,
 'remove a chosen Xero balance':REMOVE_O2,
 'link a client to a Xero contact':f"select set_xero_contact_link('{T}','{CL}','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','ZZ Other')",
 'switch Xero draft creation on or off':f"select set_xero_write_opt_in('{T}',false,false)",
 'change Xero invoice settings':f"select set_xero_write_settings('{T}','201','430','OUTPUT2','',1)",
 'release a Xero push record':f"select xero_push_release('{T}',gen_random_uuid(),'ZZ reason text')",
}
before=must(db,COUNT); allf=must(db,ALLF); otherf=must(db,OTHERF); shape=must(db,SHAPE); oldpol=must(db,OLDPOL); rows=must(db,ROWSQ)
rest_owner=c.run(O,REST())

# Before: what was still open after the read rules alone.
c.check('before: a second Owner/Admin with Commercial on sees the chosen Xero balance in the cash forecast',O2,ITEMS(),'1')
c.check('before: and sees the Xero organisation name there',O2,X('organisation'),'ZZ Fictional Org')
for t in MORE: c.check(f'before: a second Owner/Admin reads {t}',O2,f"select (count(*)>0)::text from {t} where tenant_id='{T}'",'true')

must(db,file=str(ROOT/CHANGE),one=True)
b=[int(x) for x in before.split('|')]
c.check('one new function, seven new policies, no new table',"",COUNT,f"{b[0]}|{b[1]+1}|{b[2]+7}")
c.check('no table or column changed',"",SHAPE,shape)
c.check('no other function or grant changed',"",OTHERF,otherf)
c.check('no existing policy changed or removed',"",OLDPOL,oldpol)
c.check('no row added, changed or removed',"",ROWSQ,rows)
c.check('the seven new policies are restrictive, read-only, for signed-in people',"","select count(*)||'|'||bool_and(cmd='SELECT')::text||'|'||bool_and(roles='{authenticated}')::text from pg_policies where schemaname='public' and permissive='RESTRICTIVE' and tablename in ('xero_assents','xero_audit_events','xero_contact_links','xero_invoice_pushes','xero_limits','xero_request_usage','xero_write_settings')",'7|true|true')
c.check('every patched function still has exactly one definition',"",f"select count(*) from pg_proc p where p.pronamespace='public'::regnamespace and p.proname in {PATCHED}",'10')
c.check('signed-out visitors cannot call the owner guard',"","select has_function_privilege('anon','public.xero_owner_guard(uuid)','execute')::text",'false')
c.check('a signed-in person can no longer ask whether draft creation is switched on',"","select has_function_privilege('authenticated','public.xero_write_ready(uuid)','execute')::text",'false')
c.check('the server still can',"","select has_function_privilege('service_role','public.xero_write_ready(uuid)','execute')::text",'true')

# The cash forecast.
c.check('owner: still sees the chosen Xero balance in the forecast',O,ITEMS(),'1')
c.check('owner: still sees the organisation',O,X('organisation'),'ZZ Fictional Org')
c.check('owner: still sees Xero payments after the opening balance',O,X('paid_after_balance'),'40.00')
c.check('owner: the Xero part is not marked as withheld',O,X('restricted'),'false')
c.check('owner: the rest of the forecast is unchanged by this change',O,REST(),rest_owner)
c.check('second Owner/Admin: the forecast still opens',O2,f"select (cash_position('{T}')->'opening'->>'amount')",'1000.00')
c.check('second Owner/Admin: no chosen Xero balance',O2,ITEMS(),'0')
c.check('second Owner/Admin: no connection status',O2,X('status'),'null')
c.check('second Owner/Admin: no organisation name',O2,X('organisation'),'null')
c.check('second Owner/Admin: no refresh time',O2,X('last_success_at'),'null')
c.check('second Owner/Admin: no Xero payment total',O2,X('paid_after_balance'),'null')
c.check('second Owner/Admin: told the Xero part was withheld',O2,X('restricted'),'true')
c.check('second Owner/Admin: no Xero name, number, identifier or amount anywhere in the answer',O2,LEAK(),'false')
c.check('second Owner/Admin: everything that is not from Xero is exactly what the owner sees',O2,REST(),rest_owner)
c.check('a Resource Manager is still refused the cash forecast',RM,ITEMS(),'err:NOT_AUTHORISED')
c.check('an employee is still refused the cash forecast',EMP,ITEMS(),'err:NOT_AUTHORISED')
c.check('the owner of another business is refused this forecast',OT,ITEMS(),'err:NOT_AUTHORISED')
c.check('that owner still sees their own Xero balance',OT,ITEMS(T2),'1')

# Managing.
for what,sql in MANAGE.items():
    c.check(f'second Owner/Admin cannot {what}',O2,sql,'err:XERO_NOT_NAMED')
    c.check(f'Resource Manager cannot {what}',RM,sql,'err:')
    c.check(f'employee cannot {what}',EMP,sql,'err:')
    c.check(f'owner of another business cannot {what}',OT,sql,'err:')
    c.check(f'signed-out visitor cannot {what}','anon',sql,'err:')
c.check('nothing was changed by those attempts',"",ROWSQ,rows)
c.check('owner: can choose a Xero balance',O,PICK(),'1')
c.check('owner: can change its expected date',O,DATE,'2')
c.check('owner: can link a client to a Xero contact',O,MANAGE['link a client to a Xero contact'],'')
c.check('owner: can change Xero invoice settings',O,MANAGE['change Xero invoice settings'],'2')
c.check('owner: can switch draft creation off',O,MANAGE['switch Xero draft creation on or off'],'')
c.check('owner: release reaches its own rule, not the owner refusal',O,MANAGE['release a Xero push record'],'err:XERO_PUSH_STATUS')
c.check('owner: can remove a chosen balance',O,f"select remove_xero_cash_selection('{T}','{SEL}',2)",'')
c.check('owner: forecast now shows the one remaining chosen balance',O,ITEMS(),'1')
c.check('second Owner/Admin: still none',O2,ITEMS(),'0')

# The remaining tables.
for t in MORE:
    c.check(f'owner reads {t}',O,f"select (count(*)>0)::text from {t} where tenant_id='{T}'",'true')
    c.check(f'second Owner/Admin reads nothing from {t}',O2,count(t),'0')
    c.check(f'Resource Manager reads nothing from {t}',RM,count(t),'0')
    c.check(f'owner of another business reads nothing of this business from {t}',OT,count(t),'0')
    c.check(f'signed-out visitor is refused {t}','anon',count(t),'err:permission denied')
V,SHA='2027-01-11','b'*64
must(db,f"insert into xero_policy_versions(version,content_sha256) values('{V}','{SHA}')")
c.check('owner accepts the notice',O,f"select (record_xero_assent('{T}','{V}','{SHA}') is not null)::text",'true')
c.check('owner reads their acceptance',O,count('xero_assents'),'1')
c.check('second Owner/Admin reads no acceptance',O2,count('xero_assents'),'0')
c.check('second Owner/Admin still gets an answer from the gate, showing not accepted',O2,f"select xero_gate('{T}')->>'assented'",'false')

# The double-counting rule is kept for everyone.
c.check('the rule against recording by hand a number already counted from Xero is still installed',"","select count(*) from pg_trigger t join pg_proc p on p.oid=t.tgfoid where p.proname='guard_issued_vs_xero' and not t.tgisinternal",'1')

# Ownership alone is not enough, and no owner means nobody.
must(db,f"update tenant_memberships set status='suspended' where tenant_id='{T}' and user_id='{O}'")
c.check('a suspended owner is refused the forecast altogether',O,ITEMS(),'err:NOT_AUTHORISED')
c.check('a suspended owner cannot manage Xero',O,PICK(),'err:')
c.check('a suspended owner reads no Xero audit line',O,count('xero_audit_events'),'0')
must(db,f"update tenant_memberships set status='active' where tenant_id='{T}' and user_id='{O}'")
must(db,f"update tenants set owner_user_id=null where id='{T}'")
c.check('no verified owner recorded: the former owner sees no Xero balance (fail closed)',O,ITEMS(),'0')
c.check('no verified owner recorded: marked as withheld',O,X('restricted'),'true')
c.check('no verified owner recorded: nobody can manage Xero',O,PICK(),'err:XERO_NOT_NAMED')
c.check('no verified owner recorded: nobody reads the audit trail',O,count('xero_audit_events'),'0')
must(db,f"update tenants set owner_user_id='{O}' where id='{T}'")
c.check('an Owner/Admin cannot make themselves the verified owner',O2,f"update tenants set owner_user_id='{O2}' where id='{T}'",'err:')
c.check('owner restored: sees the Xero balance again',O,ITEMS(),'1')

must(db,file=str(ROOT/ROLLBACK),one=True)
c.check('undo: counts are back to where they started',"",COUNT,before)
c.check('undo: every function and grant is exactly as before',"",ALLF,allf)
c.check('undo: no existing policy changed',"",OLDPOL,oldpol)
c.check('undo: the second Owner/Admin sees the Xero balance in the forecast again, as before',O2,ITEMS(),'1')
r=must(db,file=str(ROOT/CHANGE),one=True)
c.check('the change can be applied again after an undo',O2,ITEMS(),'0')
c.done('xero owner-only management')
