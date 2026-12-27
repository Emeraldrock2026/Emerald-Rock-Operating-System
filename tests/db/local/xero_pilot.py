"""Applied storage for the restricted Xero pilot (drizzle/migrations/0124_xero_pilot_store.sql), checked in private local PostgreSQL.
Made-up businesses, people and sealed values only. No connection to the app's database and no call to Xero."""
import pathlib,sys
sys.path.insert(0,str(pathlib.Path(__file__).parent))
from pg import Checks,fresh,must,ROOT
T,T2='00000000-0000-0000-0000-00000000e901','00000000-0000-0000-0000-00000000e902'
O,RM,OT='10000000-0000-0000-0000-00000000e901','10000000-0000-0000-0000-00000000e902','10000000-0000-0000-0000-00000000e903'
ORG,CONN='20000000-0000-0000-0000-00000000e901','30000000-0000-0000-0000-00000000e901'
PROPOSED='drizzle/migrations/0124_xero_pilot_store.sql'; ROLLBACK='docs/xero/rollback/xero_pilot_store_rollback.sql'
db=fresh('erc_xero_pilot'); c=Checks(db)
must(db,f"""
insert into auth.users(id,email) values ('{O}','owner@zz-pilot.test'),('{RM}','rm@zz-pilot.test'),('{OT}','other@zz-pilot.test');
insert into tenants(id,business_name,display_name,project_prefix,is_demo) values('{T}','Pilot private','Pilot','PLP',true),('{T2}','Pilot other','Pilot other','PLO',true);
update tenant_modules set enabled=true where tenant_id in('{T}','{T2}') and module_id in('clients_projects','commercial');
insert into tenant_memberships(tenant_id,user_id,email,role,status,commercial_access) values('{T}','{O}','owner@zz-pilot.test','owner_admin','active',true),('{T}','{RM}','rm@zz-pilot.test','resource_manager','active',true),('{T2}','{OT}','other@zz-pilot.test','owner_admin','active',true);
""")
COUNT="select (select count(*) from information_schema.tables where table_schema='public')||'|'||(select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public')||'|'||(select count(*) from pg_policies where schemaname='public')"
SHAPE="select md5(string_agg(table_name||'.'||column_name||':'||data_type,',' order by table_name,ordinal_position)) from information_schema.columns where table_schema='public' and table_name not like 'xero_pilot_%'"
before=must(db,COUNT); shape=must(db,SHAPE)
svc=lambda sql:c.run('',f"set role service_role;\n{sql}")
def svc_check(label,sql,want):
    got=svc(sql); ok=(want.startswith('err:') and got.startswith('err:') and want[4:] in got) or (not want.startswith('err:') and not got.startswith('err:') and (want=='ok' or got==want))
    if ok: c.passed+=1
    else: c.failed.append(f"{label}: wanted {want!r}, got {got[:300]!r}")
ROW=lambda t=T,u=O:f"insert into xero_pilot_connections(tenant_id,user_id,xero_tenant_id,xero_connection_id,refresh_token_enc,access_token_enc,access_expires_at) values('{t}','{u}','{ORG}','{CONN}','v1.aa.bb','v1.cc.dd',now()+interval '30 minutes')"

c.check('before the change the pilot has nowhere to keep a sign-in',O,"select count(*) from xero_pilot_connections",'err:does not exist')
must(db,file=str(ROOT/PROPOSED),one=True)
b=[int(x) for x in before.split('|')]
c.check('additive: two new tables, no new function, no new policy',"",COUNT,f"{b[0]+2}|{b[1]}|{b[2]}")
c.check('no existing table or column changed',"",SHAPE,shape)
c.check('both tables have row security on',"","select bool_and(relrowsecurity)::text from pg_class where relnamespace='public'::regnamespace and relname in('xero_pilot_connections','xero_pilot_states')",'true')
c.check('the columns are exactly the ones the server uses, with no financial or name field',"","select string_agg(column_name,',' order by ordinal_position) from information_schema.columns where table_schema='public' and table_name='xero_pilot_connections'",
 'tenant_id,user_id,xero_tenant_id,xero_connection_id,xero_user_id,scopes,refresh_token_enc,access_token_enc,access_expires_at,refresh_lock_until,authorised_at,rotated_at,last_read_at,last_error,last_error_at')
c.check('the sign-in states keep a hash, ids and times only',"","select string_agg(column_name,',' order by ordinal_position) from information_schema.columns where table_schema='public' and table_name='xero_pilot_states'",'state_hash,tenant_id,user_id,redirect_uri,expires_at,used_at,created_at')
for t in ['xero_pilot_connections','xero_pilot_states']:
    c.check(f'no grant of any kind on {t} to signed-in or signed-out people',"",f"select string_agg(p,'') from unnest(array['select','insert','update','delete','truncate','references','trigger']) p where has_table_privilege('authenticated','public.{t}',p) or has_table_privilege('anon','public.{t}',p)",'')
    c.check(f'the server can read and write {t}',"",f"select bool_and(has_table_privilege('service_role','public.{t}',p))::text from unnest(array['select','insert','update','delete']) p",'true')
svc_check('the server stores the one sign-in',ROW(),'ok')
svc_check('the server stores a pending sign-in',f"insert into xero_pilot_states(state_hash,tenant_id,user_id,redirect_uri,expires_at) values('{'a'*64}','{T}','{O}','https://zz.test/xero/callback',now()+interval '10 minutes')",'ok')
for who,label in [(O,'the Owner/Admin of that business'),(RM,'a Resource Manager with commercial access'),(OT,'an Owner/Admin of another business'),('anon','a signed-out visitor')]:
    c.check(f'{label} cannot read the sign-in',who,"select count(*) from xero_pilot_connections",'err:permission denied')
    c.check(f'{label} cannot read pending sign-ins',who,"select count(*) from xero_pilot_states",'err:permission denied')
    c.check(f'{label} cannot add a sign-in',who,ROW(T2,OT),'err:permission denied')
    c.check(f'{label} cannot change the sign-in',who,f"update xero_pilot_connections set xero_tenant_id='{CONN}'",'err:permission denied')
    c.check(f'{label} cannot remove the sign-in',who,"delete from xero_pilot_connections",'err:permission denied')
svc_check('a second sign-in for another business is refused',ROW(T2,OT),'err:xero_pilot_connections_single')
svc_check('a second sign-in for the same business is refused',ROW(),'err:duplicate key')
svc_check('an unsealed token is refused',"update xero_pilot_connections set refresh_token_enc='plain-refresh-token'",'err:check constraint')
svc_check('free text cannot be stored as the last problem',"update xero_pilot_connections set last_error='Fictional Client Ltd owes 1,234.56'",'err:check constraint')
svc_check('a short outcome code can',"update xero_pilot_connections set last_error='XERO_RATE_LIMIT',last_error_at=now()",'ok')
svc_check('a state that is not a hash is refused',f"insert into xero_pilot_states(state_hash,tenant_id,user_id,redirect_uri,expires_at) values('p.raw-state','{T}','{O}','https://zz.test/xero/callback',now())",'err:check constraint')
c.check('the ordinary connection tables hold nothing from the pilot',"","select (select count(*) from xero_connections)||'|'||(select count(*) from xero_tokens)||'|'||(select count(*) from xero_sync_runs)||'|'||(select count(*) from xero_oauth_states)",'0|0|0|0')
c.check('the Owner/Admin sees no connection through the ordinary screen either',O,f"select count(*) from xero_connections where tenant_id='{T}'",'0')
c.check('removing the business or the person removes the sign-in and pending sign-ins with it',"","select string_agg(distinct confdeltype::text,'')||'|'||count(*) from pg_constraint where contype='f' and conrelid in('public.xero_pilot_connections'::regclass,'public.xero_pilot_states'::regclass)",'c|4')
svc_check('the server removes the sign-in and pending sign-ins',"delete from xero_pilot_connections; delete from xero_pilot_states; select (select count(*) from xero_pilot_connections)||'|'||(select count(*) from xero_pilot_states)",'0|0')
must(db,file=str(ROOT/ROLLBACK),one=True)
c.check('the undo file removes both tables and nothing else',"",COUNT,before)
c.check('and leaves every other table as it was',"",SHAPE,shape)
c.done('xero pilot storage')
