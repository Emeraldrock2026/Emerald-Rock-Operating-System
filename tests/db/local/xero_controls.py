"""Xero compliance controls (applied 27/12/2026 as drizzle/migrations/0118_xero_compliance_controls.sql), checked in private local PostgreSQL.
Made-up businesses, people, invoices and fingerprints only. No connection to the app's database and no call to Xero."""
import pathlib,sys,threading
sys.path.insert(0,str(pathlib.Path(__file__).parent))
from pg import Checks,fresh,must,psql,ROOT
T,T2='00000000-0000-0000-0000-00000000e701','00000000-0000-0000-0000-00000000e702'
U={r:f'10000000-0000-0000-0000-00000000e7{i:02}' for i,r in enumerate(['owner','admin2','rm','employee','gone','other'],1)}
ROLE={'owner':'owner_admin','admin2':'owner_admin','rm':'resource_manager','employee':'employee','gone':'owner_admin','other':'owner_admin'}
PROPOSED='drizzle/migrations/0118_xero_compliance_controls.sql'; ROLLBACK='docs/xero/rollback/xero_compliance_controls_rollback.sql'
SHA,SHA2='a'*64,'b'*64; V1,V2='2026-12-27','2026-12-28'
db=fresh('erc_xero_controls','drizzle/migrations/0116_leave_policy_half_days.sql','drizzle/migrations/0117_river_owner_controls.sql'); c=Checks(db)
must(db,f"""
insert into auth.users(id,email) values {','.join(f"('{v}','{r}@zz-xero.test')" for r,v in U.items())};
insert into tenants(id,business_name,display_name,project_prefix,is_demo) values('{T}','Xero controls private','Xero controls','XCP',true),('{T2}','Xero controls other','Xero other','XCO',true);
update tenant_modules set enabled=true where tenant_id in('{T}','{T2}') and module_id in('clients_projects','commercial');
insert into tenant_memberships(tenant_id,user_id,email,role,status,commercial_access) values {','.join(f"('{T2 if r=='other' else T}','{v}','{r}@zz-xero.test','{ROLE[r]}','{'suspended' if r=='gone' else 'active'}',true)" for r,v in U.items())};
""")
O,A2,OT=U['owner'],U['admin2'],U['other']
svc=lambda sql:c.run('',f"set role service_role;\n{sql}")
def svc_check(label,sql,want):
    got=svc(sql); ok=(want.startswith('err:') and got.startswith('err:') and want[4:] in got) or (not want.startswith('err:') and not got.startswith('err:') and (want=='ok' or got==want))
    if ok: c.passed+=1
    else: c.failed.append(f"{label}: wanted {want!r}, got {got[:300]!r}")

# ---------- Old schema: the app has nothing to call, so it must refuse ----------
c.check('before the change there is no gate function',O,f"select xero_gate('{T}')",'err:does not exist')
svc_check('before the change there is no budget function',f"select xero_requests_reserve('{T}',1,null,true)",'err:does not exist')
before=must(db,"select count(*)||'|'||(select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public') from information_schema.tables where table_schema='public'")
must(db,file=str(ROOT/PROPOSED),one=True)
c.check('additive: five new tables, nine new functions, nothing else',"",f"select (count(*)-{before.split('|')[0]})||'|'||((select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public')-{before.split('|')[1]}) from information_schema.tables where table_schema='public'",'5|9')
c.check('every new table has row security on',"","select bool_and(relrowsecurity)::text from pg_class where relnamespace='public'::regnamespace and relname in('xero_policy_versions','xero_assents','xero_audit_events','xero_limits','xero_request_usage')",'true')
for f in ['xero_audit_write(uuid,uuid,text,text,integer)','xero_requests_reserve(uuid,integer,uuid,boolean)','xero_refresh_begin(uuid,integer)','xero_refresh_end(uuid,uuid,text,integer)','xero_note_rate_limit(uuid,integer)','xero_disconnect_purge(uuid)']:
    c.check(f'signed-in people cannot call {f.split("(")[0]}',"",f"select has_function_privilege('authenticated','public.{f}','execute')::text||has_function_privilege('anon','public.{f}','execute')::text||has_function_privilege('service_role','public.{f}','execute')::text",'falsefalsetrue')
c.check('signed-out people cannot ask the gate','anon',f"select xero_gate('{T}')",'err:permission denied')
c.check('signed-out people cannot record acceptance','anon',f"select record_xero_assent('{T}','{V1}','{SHA}')",'err:permission denied')

# ---------- Policy versions and acceptance ----------
c.check('no published text: gate reports none',O,f"select xero_gate('{T}')::text",'{"assented": false, "contentSha256": null, "policyVersion": null}')
c.check('no published text: acceptance refused',O,f"select record_xero_assent('{T}','{V1}','{SHA}')",'err:XERO_POLICY_UNPUBLISHED')
c.check('an Owner/Admin cannot publish a version themselves',O,f"insert into xero_policy_versions(version,content_sha256) values('{V1}','{SHA}')",'err:permission denied')
c.check('an Owner/Admin cannot read the versions table directly',O,"select count(*) from xero_policy_versions",'err:permission denied')
c.check('an Owner/Admin cannot write an acceptance directly',O,f"insert into xero_assents(tenant_id,user_id,policy_version,content_sha256) values('{T}','{O}','{V1}','{SHA}')",'err:permission denied')
c.check('a malformed version is refused even when privileged',"",f"insert into xero_policy_versions(version,content_sha256) values('draft','{SHA}')",'err:check constraint')
must(db,f"insert into xero_policy_versions(version,content_sha256,published_at) values('{V1}','{SHA}',now()-interval '2 days')")
for r in ['rm','employee','gone','other']:
    c.check(f'{r} cannot ask the gate for this business',U[r],f"select xero_gate('{T}')",'err:NOT_AUTHORISED')
    c.check(f'{r} cannot accept for this business',U[r],f"select record_xero_assent('{T}','{V1}','{SHA}')",'err:NOT_AUTHORISED')
c.check('acceptance of different wording refused',O,f"select record_xero_assent('{T}','{V1}','{SHA2}')",'err:XERO_POLICY_CHANGED')
c.check('acceptance of another version refused',O,f"select record_xero_assent('{T}','{V2}','{SHA}')",'err:XERO_POLICY_CHANGED')
c.check('before accepting: not accepted',O,f"select xero_gate('{T}')->>'assented'",'false')
c.check('owner accepts',O,f"select record_xero_assent('{T}','{V1}','{SHA}') is not null",'t')
first=must(db,f"select assented_at from xero_assents where tenant_id='{T}' and user_id='{O}'")
c.check('accepted, bound to this person and business',O,f"select xero_gate('{T}')->>'assented'",'true')
c.check('replay returns the first time and adds nothing',O,f"select record_xero_assent('{T}','{V1}','{SHA}')='{first}'::timestamptz",'t')
c.check('one acceptance row, one audit line',"",f"select (select count(*) from xero_assents where tenant_id='{T}')||'|'||(select count(*) from xero_audit_events where tenant_id='{T}' and action='assent' and actor_id='{O}' and policy_version='{V1}')",'1|1')
c.check('another Owner/Admin of the same business has not accepted',A2,f"select xero_gate('{T}')->>'assented'",'false')
c.check('acceptance does not carry to another business',OT,f"select xero_gate('{T2}')->>'assented'",'false')
c.check('the other business sees no acceptance rows from this one',OT,"select count(*) from xero_assents",'0')
c.check('a Resource Manager with commercial access sees no acceptance rows',U['rm'],"select count(*) from xero_assents",'0')
must(db,f"update tenant_memberships set status='suspended' where tenant_id='{T}' and user_id='{O}'")
c.check('a suspended Owner/Admin loses the gate at once',O,f"select xero_gate('{T}')",'err:NOT_AUTHORISED')
must(db,f"update tenant_memberships set status='active' where tenant_id='{T}' and user_id='{O}'; update tenant_modules set enabled=false where tenant_id='{T}' and module_id='commercial'")
c.check('Commercial switched off closes the gate',O,f"select xero_gate('{T}')",'err:NOT_AUTHORISED')
must(db,f"update tenant_modules set enabled=true where tenant_id='{T}' and module_id='commercial'")
c.check('an acceptance cannot be edited, even privileged',"",f"update xero_assents set assented_at=now() where tenant_id='{T}'",'err:XERO_APPEND_ONLY')
c.check('an acceptance cannot be deleted, even privileged',"",f"delete from xero_assents where tenant_id='{T}'",'err:XERO_APPEND_ONLY')
c.check('acceptances cannot be emptied, even privileged',"","truncate xero_assents",'err:XERO_APPEND_ONLY')
must(db,f"insert into xero_policy_versions(version,content_sha256,published_at) values('{V2}','{SHA2}',now()-interval '1 day')")
c.check('a new version withdraws the earlier acceptance',O,f"select (xero_gate('{T}')->>'policyVersion')||'|'||(xero_gate('{T}')->>'assented')",f'{V2}|false')
c.check('the earlier acceptance is still on record',"",f"select count(*) from xero_assents where tenant_id='{T}' and policy_version='{V1}'",'1')
c.check('the old version can no longer be accepted',O,f"select record_xero_assent('{T}','{V1}','{SHA}')",'err:XERO_POLICY_CHANGED')
c.check('owner accepts the new version',O,f"select record_xero_assent('{T}','{V2}','{SHA2}') is not null",'t')
must(db,f"update xero_policy_versions set retired_at=now() where version='{V2}'")
c.check('retiring the current version withdraws every acceptance',O,f"select xero_gate('{T}')::text",'{"assented": false, "contentSha256": null, "policyVersion": null}')
c.check('and nothing can be accepted until a new one is published',O,f"select record_xero_assent('{T}','{V2}','{SHA2}')",'err:XERO_POLICY_UNPUBLISHED')

# ---------- Audit trail: metadata only, append only ----------
c.check('audit columns hold identifiers, codes, counts and times only',"","select string_agg(column_name||':'||data_type,',' order by ordinal_position) from information_schema.columns where table_schema='public' and table_name='xero_audit_events'",'id:bigint,tenant_id:uuid,actor_id:uuid,action:text,outcome:text,request_count:integer,policy_version:text,created_at:timestamp with time zone')
svc_check('the server writes an audit line',f"select xero_audit_write('{T}','{O}','refresh','OK',4)",'ok')
svc_check('and one for a refusal',f"select xero_audit_write('{T}','{O}','refresh','XERO_RATE_LIMIT',2)",'ok')
svc_check('an unknown step is refused',f"select xero_audit_write('{T}','{O}','export','OK',0)",'err:check constraint')
for label,bad in [('a name','Acme Developments Ltd'),('an amount','1250.00'),('a Xero identifier','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),('a token-like value','eyJhbGciOiJSUzI1NiJ9.abc'),('a long code','X'*41)]:
    svc_check(f'{label} cannot be written as an outcome',f"select xero_audit_write('{T}','{O}','refresh','{bad}',0)",'err:check constraint')
svc_check('an impossible call count is refused',f"select xero_audit_write('{T}','{O}','refresh','OK',5000)",'err:check constraint')
c.check('an Owner/Admin cannot write audit lines',O,f"insert into xero_audit_events(tenant_id,action,outcome) values('{T}','refresh','OK')",'err:permission denied')
c.check('an Owner/Admin reads this business\'s lines',O,"select count(*) from xero_audit_events",'4')
c.check('another business reads none of them',OT,"select count(*) from xero_audit_events",'0')
c.check('a Resource Manager reads none',U['rm'],"select count(*) from xero_audit_events",'0')
c.check('an employee reads none',U['employee'],"select count(*) from xero_audit_events",'0')
svc_check('the server cannot edit an audit line',f"update xero_audit_events set outcome='OK' where tenant_id='{T}'",'err:XERO_APPEND_ONLY')
svc_check('the server cannot delete an audit line',f"delete from xero_audit_events where tenant_id='{T}'",'err:XERO_APPEND_ONLY')
c.check('audit lines cannot be emptied, even privileged',"","truncate xero_audit_events",'err:XERO_APPEND_ONLY')

# ---------- Request budget ----------
svc_check('first call counted against the default 800',f"select xero_requests_reserve('{T}',1,null,true)",'799')
c.check('the budget can never be set above Xero\'s 1,000 a day',"",f"update xero_limits set daily_budget=1001 where tenant_id='{T}'",'err:check constraint')
c.check('an Owner/Admin cannot change the budget',O,f"update xero_limits set daily_budget=1000 where tenant_id='{T}'",'err:permission denied')
must(db,f"update xero_limits set daily_budget=5 where tenant_id='{T}'")
svc_check('four more calls fit',f"select xero_requests_reserve('{T}',4,null,true)",'0')
svc_check('the next call is refused before it is sent',f"select xero_requests_reserve('{T}',1,null,true)",'err:XERO_DAILY_BUDGET')
svc_check('a refused call is not counted',f"select sum(requests) from xero_request_usage where tenant_id='{T}'",'5')
svc_check('disconnect is counted but never refused',f"select xero_requests_reserve('{T}',2,null,false)",'0')
svc_check('usage now shows the disconnect calls',f"select sum(requests) from xero_request_usage where tenant_id='{T}'",'7')
svc_check('zero or oversized batches are refused',f"select xero_requests_reserve('{T}',0,null,true)",'err:XERO_LIMIT_INPUT')
svc_check('the other business has its own budget',f"select xero_requests_reserve('{T2}',1,null,true)",'799')
must(db,f"update xero_request_usage set hour=hour-interval '26 hours' where tenant_id='{T}'")
svc_check('calls older than a day no longer count',f"select xero_requests_reserve('{T}',1,null,true)",'4')
c.check('an Owner/Admin can read usage for their business only',O,"select count(distinct tenant_id) from xero_request_usage",'1')
c.check('a Resource Manager cannot read usage',U['rm'],"select count(*) from xero_request_usage",'0')

# ---------- Refresh lease, cooldown, 429 ----------
must(db,f"update xero_limits set daily_budget=800 where tenant_id='{T}'")
lease=svc(f"select xero_refresh_begin('{T}',3)")
c.check('a refresh takes the lease',"",f"select ('{lease}' ~ '^[0-9a-f-]{{36}}$')::text",'true')
svc_check('a second refresh is refused while the first runs',f"select xero_refresh_begin('{T}',3)",'err:XERO_BUSY')
svc_check('calls with the lease are allowed',f"select xero_requests_reserve('{T}',1,'{lease}',true)>0",'t')
svc_check('calls quoting another lease are refused',f"select xero_requests_reserve('{T}',1,gen_random_uuid(),true)",'err:XERO_BUSY')
svc_check('ending with the wrong lease changes nothing',f"select xero_refresh_end('{T}',gen_random_uuid(),'ok',null)",'f')
svc_check('still held',f"select xero_refresh_begin('{T}',3)",'err:XERO_BUSY')
svc_check('the holder ends it',f"select xero_refresh_end('{T}','{lease}','ok',null)",'t')
svc_check('ending it again (replay) does nothing',f"select xero_refresh_end('{T}','{lease}','failed',null)",'f')
svc_check('a five-minute cooldown follows a success',f"select (extract(epoch from cooldown_until-now()) between 290 and 300)::text from xero_limits where tenant_id='{T}'",'true')
svc_check('refreshing again straight away is refused',f"select xero_refresh_begin('{T}',3)",'err:XERO_COOLDOWN')
svc_check('the finished refresh can no longer send calls',f"select xero_requests_reserve('{T}',1,'{lease}',true)",'err:XERO_BUSY')
must(db,f"update xero_limits set cooldown_until=now()-interval '1 second' where tenant_id='{T}'")
# Partial failure: two calls made, then the refresh fails.
lease=svc(f"select xero_refresh_begin('{T}',3)"); used=svc(f"select sum(requests) from xero_request_usage where tenant_id='{T}' and hour>now()-interval '25 hours'")
svc(f"select xero_requests_reserve('{T}',2,'{lease}',true)")
svc_check('a failed refresh releases the lease',f"select xero_refresh_end('{T}','{lease}','failed',null)",'t')
svc_check('its calls stay counted',f"select sum(requests)-{used} from xero_request_usage where tenant_id='{T}' and hour>now()-interval '25 hours'",'2')
svc_check('a one-minute cooldown follows a failure',f"select (extract(epoch from cooldown_until-now()) between 50 and 60)::text||'|'||(lease_id is null)::text from xero_limits where tenant_id='{T}'",'true|true')
must(db,f"update xero_limits set cooldown_until=null where tenant_id='{T}'")
# Rate limited: Retry-After is honoured for every call, not only the next refresh.
for given,want_lo,want_hi,label in [('120',110,120,'the time Xero gave'),('null',890,900,'15 minutes when Xero gave none'),('5',50,60,'never less than a minute'),('999999',86390,86400,'never more than a day')]:
    must(db,f"update xero_limits set cooldown_until=null,blocked_until=null where tenant_id='{T}'")
    lease=svc(f"select xero_refresh_begin('{T}',3)"); svc(f"select xero_refresh_end('{T}','{lease}','rate_limited',{given})")
    svc_check(f'after a rate limit nothing is sent for {label}',f"select (extract(epoch from blocked_until-now()) between {want_lo} and {want_hi})::text from xero_limits where tenant_id='{T}'",'true')
svc_check('a call outside a refresh is refused while Xero\'s wait runs',f"select xero_requests_reserve('{T}',1,null,true)",'err:XERO_COOLDOWN')
svc_check('a refresh is refused while Xero\'s wait runs',f"select xero_refresh_begin('{T}',3)",'err:XERO_COOLDOWN')
svc_check('disconnect is still not refused',f"select xero_requests_reserve('{T}',1,null,false)>=0",'t')
must(db,f"update xero_limits set cooldown_until=null,blocked_until=null where tenant_id='{T}'")
svc_check('a rate limit during sign-in is noted too',f"select xero_note_rate_limit('{T}',300)",'ok')
svc_check('and blocks the next call',f"select xero_requests_reserve('{T}',1,null,true)",'err:XERO_COOLDOWN')
svc_check('a shorter later notice never shortens the wait',f"select xero_note_rate_limit('{T}',60); select (extract(epoch from blocked_until-now())>280)::text from xero_limits where tenant_id='{T}'",'true')
must(db,f"update xero_limits set cooldown_until=null,blocked_until=null where tenant_id='{T}'")
# A refresh that never ends (crashed server): the lease lapses and its calls stop.
lease=svc(f"select xero_refresh_begin('{T}',3)"); must(db,f"update xero_limits set lease_until=now()-interval '1 second' where tenant_id='{T}'")
svc_check('a lapsed lease can send nothing more',f"select xero_requests_reserve('{T}',1,'{lease}',true)",'err:XERO_BUSY')
svc_check('and a new refresh can start',f"select xero_refresh_begin('{T}',3) is not null",'t')
must(db,f"update xero_limits set lease_id=null,lease_until=null,cooldown_until=null where tenant_id='{T}'")
svc_check('no refresh starts when the budget cannot cover one',f"update xero_limits set daily_budget=(select coalesce(sum(requests),0)+2 from xero_request_usage where tenant_id='{T}' and hour>now()-interval '25 hours') where tenant_id='{T}'; select xero_refresh_begin('{T}',3)",'err:XERO_DAILY_BUDGET')
# Concurrency.
must(db,f"update xero_limits set daily_budget=800 where tenant_id='{T}'")
out=[]
def begin(): out.append(svc(f"select xero_refresh_begin('{T}',3)"))
th=[threading.Thread(target=begin) for _ in range(12)]; [t.start() for t in th]; [t.join() for t in th]
won=[o for o in out if not o.startswith('err:')]; busy=sum(1 for o in out if 'XERO_BUSY' in o)
c.check('12 refreshes at once: exactly one runs, 11 are refused',"",f"select '{len(won)}|{busy}'",'1|11')
svc(f"select xero_refresh_end('{T}','{won[0] if won else T}','ok',null)"); must(db,f"update xero_limits set cooldown_until=null where tenant_id='{T}'")
must(db,f"update xero_limits set daily_budget=(select coalesce(sum(requests),0)+7 from xero_request_usage where tenant_id='{T}' and hour>now()-interval '25 hours') where tenant_id='{T}'")
out=[]
def one(): out.append(svc(f"select xero_requests_reserve('{T}',1,null,true)"))
th=[threading.Thread(target=one) for _ in range(30)]; [t.start() for t in th]; [t.join() for t in th]
okc=sum(1 for o in out if not o.startswith('err:')); no=sum(1 for o in out if 'XERO_DAILY_BUDGET' in o)
c.check('30 calls at once with room for 7: exactly 7 sent, 23 refused',"",f"select '{okc}|{no}'",'7|23')
svc_check('the budget was not passed in the race',f"select (select coalesce(sum(requests),0) from xero_request_usage where tenant_id='{T}' and hour>now()-interval '25 hours')=(select daily_budget from xero_limits where tenant_id='{T}')",'t')

# ---------- Disconnect purge and its effect on the cash forecast ----------
R,R2,C1='40000000-0000-0000-0000-00000000e701','40000000-0000-0000-0000-00000000e702','30000000-0000-0000-0000-00000000e701'
must(db,f"""
insert into clients(id,tenant_id,name) values('{C1}','{T}','Fictional Developments');
insert into xero_connections(tenant_id,status,xero_tenant_id,xero_tenant_name,xero_connection_id,xero_user_id,current_run_id,last_success_at) values
 ('{T}','connected','org-1','Fictional Org','c-1','xu-1','{R}',now()),('{T2}','connected','org-2','Other Org','c-2','xu-2','{R2}',now());
insert into xero_tokens(tenant_id,refresh_token_enc,access_token_enc,access_expires_at) values('{T}','v1.sealed.r','v1.sealed.a',now()+interval '20 minutes'),('{T2}','v1.sealed.r2','v1.sealed.a2',now()+interval '20 minutes');
insert into xero_oauth_states(state_hash,tenant_id,user_id,redirect_uri,expires_at) values('h-1','{T}','{O}','https://os.example/xero/callback',now()+interval '5 minutes');
insert into xero_sync_runs(id,tenant_id,xero_tenant_id,status) values('{R}','{T}','org-1','complete'),('{R2}','{T2}','org-2','complete');
insert into xero_invoice_snapshots(tenant_id,run_id,xero_invoice_id,invoice_number,contact_name,status,due_date,total,amount_paid,amount_credited,amount_due) values
 ('{T}','{R}','x1','INV-100','Fictional','AUTHORISED',current_date+10,1000,600,0,400),('{T}','{R}','x2','INV-200','Fictional','AUTHORISED',current_date+20,250,0,0,250),('{T2}','{R2}','y1','INV-900','Other','AUTHORISED',current_date+5,70,0,0,70);
insert into xero_payment_snapshots(tenant_id,run_id,xero_payment_id,xero_invoice_id,payment_date,amount) values('{T}','{R}','p1','x1',current_date-2,600);
insert into xero_cash_selections(tenant_id,request_id,xero_tenant_id,xero_invoice_id,invoice_number,contact_name,due_date,total,amount_due,selected_by) values
 ('{T}',gen_random_uuid(),'org-1','x1','INV-100','Fictional',current_date+10,1000,400,'{O}'),('{T2}',gen_random_uuid(),'org-2','y1','INV-900','Other',current_date+5,70,70,'{OT}');
insert into xero_cash_selections(tenant_id,request_id,xero_tenant_id,xero_invoice_id,invoice_number,contact_name,due_date,total,amount_due,selected_by,removed_at,removed_by) values
 ('{T}',gen_random_uuid(),'org-1','x2','INV-200','Fictional',current_date+20,250,250,'{O}',now(),'{O}');
insert into xero_contact_links(tenant_id,client_id,xero_contact_id,xero_contact_name) values('{T}','{C1}','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Fictional Developments');
insert into cash_balances(tenant_id,balance_date,amount,recorded_by) values('{T}',current_date,5000,'{O}');
""")
pos=lambda:c.run(O,f"select (cash_position('{T}') - 'xero')::text")
xero=lambda:c.run(O,f"select coalesce((select string_agg((x->>'invoice_number')||':'||(x->>'state')||':'||(x->>'amount_due'),',') from jsonb_array_elements(cash_position('{T}')->'xero'->'items') x),'none')")
own_before=pos()
c.check('before disconnect: one Xero balance counts in the forecast',O,f"select '{xero()}'",'INV-100:counted:400.00')
c.check('the forecast reads without error',O,f"select ('{own_before[:4]}'<>'err:')::text",'true')
audit_before=must(db,f"select count(*) from xero_audit_events where tenant_id='{T}'")
svc_check('purge reports counts only',f"select xero_disconnect_purge('{T}')::text",'{"invoices": 2, "payments": 1, "selections": 2, "contactLinks": 1}')
c.check('every copy taken from Xero is gone for this business',"",f"select concat_ws('|',(select count(*) from xero_connections where tenant_id='{T}'),(select count(*) from xero_tokens where tenant_id='{T}'),(select count(*) from xero_oauth_states where tenant_id='{T}'),(select count(*) from xero_sync_runs where tenant_id='{T}'),(select count(*) from xero_invoice_snapshots where tenant_id='{T}'),(select count(*) from xero_payment_snapshots where tenant_id='{T}'),(select count(*) from xero_cash_selections where tenant_id='{T}'),(select count(*) from xero_contact_links where tenant_id='{T}'))",'0|0|0|0|0|0|0|0')
c.check('the other business is untouched',"",f"select concat_ws('|',(select count(*) from xero_connections where tenant_id='{T2}'),(select count(*) from xero_tokens where tenant_id='{T2}'),(select count(*) from xero_invoice_snapshots where tenant_id='{T2}'),(select count(*) from xero_cash_selections where tenant_id='{T2}'))",'1|1|1|1')
c.check('records made in the OS are untouched',"",f"select concat_ws('|',(select count(*) from clients where tenant_id='{T}'),(select count(*) from cash_balances where tenant_id='{T}'))",'1|1')
c.check('the audit trail, acceptances and request counters are kept',"",f"select concat_ws('|',(select count(*) from xero_audit_events where tenant_id='{T}')={audit_before},(select count(*) from xero_assents where tenant_id='{T}'),(select count(*)>0 from xero_request_usage where tenant_id='{T}'),(select count(*) from xero_limits where tenant_id='{T}'))",'t|2|t|1')
c.check('forecast effect: the Xero balance no longer appears',O,f"select '{xero()}'",'none')
c.check('forecast effect: every figure recorded in the OS is identical',O,f"select ($a${own_before}$a$=$a${pos()}$a$)::text",'true')
svc_check('purging again (replay) finds nothing and fails nothing',f"select xero_disconnect_purge('{T}')::text",'{"invoices": 0, "payments": 0, "selections": 0, "contactLinks": 0}')
svc_check('reconnecting cannot reset the request budget',f"select (select coalesce(sum(requests),0) from xero_request_usage where tenant_id='{T}' and hour>now()-interval '25 hours')>0",'t')

# ---------- Rollback ----------
must(db,file=str(ROOT/ROLLBACK),one=True)
c.check('after rollback the gate is gone (the app refuses)',O,f"select xero_gate('{T}')",'err:does not exist')
c.check('after rollback the schema is exactly as before',"",f"select count(*)||'|'||(select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public') from information_schema.tables where table_schema='public'",before)
c.check('after rollback the existing Xero tables and the other business remain',"",f"select count(*) from xero_connections where tenant_id='{T2}'",'1')
r=psql(db,file=str(ROOT/PROPOSED),one=True)
c.check('the change can be applied again after a rollback',"",f"select '{r.returncode}'",'0')
c.done('xero_controls')
