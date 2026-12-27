"""Applied storage for the restricted Xero pilot's own notice and acceptances (drizzle/migrations/0125_xero_pilot_policy.sql),
checked in private local PostgreSQL. Made-up businesses and people only. No connection to the app's database or to Xero."""
import pathlib,sys
sys.path.insert(0,str(pathlib.Path(__file__).parent))
from pg import Checks,fresh,must,ROOT
T,T2='00000000-0000-0000-0000-00000000e911','00000000-0000-0000-0000-00000000e912'
O,O2,RM,OT='10000000-0000-0000-0000-00000000e911','10000000-0000-0000-0000-00000000e914','10000000-0000-0000-0000-00000000e912','10000000-0000-0000-0000-00000000e913'
V,V2,SHA,SHA2,OSHA='pilot-2027-01-10','pilot-2027-01-20','a'*64,'b'*64,'c'*64
PROPOSED='drizzle/migrations/0125_xero_pilot_policy.sql'; ROLLBACK='docs/xero/rollback/xero_pilot_policy_rollback.sql'
MIG=[f'drizzle/migrations/{f.name}' for f in sorted((ROOT/'drizzle/migrations').glob('*.sql')) if 115<int(f.name[:4])<125]
db=fresh('erc_xero_pilot_policy',*MIG); c=Checks(db)
have=must(db,"select (to_regclass('public.xero_policy_versions') is not null)::text||'|'||(to_regclass('public.xero_pilot_connections') is not null)::text")
if have!='true|true': sys.exit(f"the private database lacks the applied Xero controls or pilot storage ({have}); the applied migrations after 0115 should have been replayed")
must(db,f"""
insert into auth.users(id,email) values ('{O}','owner@zz-pol.test'),('{O2}','owner2@zz-pol.test'),('{RM}','rm@zz-pol.test'),('{OT}','other@zz-pol.test');
insert into tenants(id,business_name,display_name,project_prefix,is_demo) values('{T}','Policy private','Policy','PPA',true),('{T2}','Policy other','Policy other','PPB',true);
update tenant_modules set enabled=true where tenant_id in('{T}','{T2}') and module_id in('clients_projects','commercial');
insert into tenant_memberships(tenant_id,user_id,email,role,status,commercial_access) values('{T}','{O}','owner@zz-pol.test','owner_admin','active',true),('{T}','{O2}','owner2@zz-pol.test','owner_admin','active',true),('{T}','{RM}','rm@zz-pol.test','resource_manager','active',true),('{T2}','{OT}','other@zz-pol.test','owner_admin','active',true);
""")
COUNT="select (select count(*) from information_schema.tables where table_schema='public')||'|'||(select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public')||'|'||(select count(*) from pg_policies where schemaname='public')"
SHAPE="select md5(string_agg(table_name||'.'||column_name||':'||data_type,',' order by table_name,ordinal_position)) from information_schema.columns where table_schema='public' and table_name not in('xero_pilot_policy_versions','xero_pilot_assents')"
FUNCS="select md5(string_agg(p.proname||':'||md5(p.prosrc)||':'||coalesce(p.proacl::text,''),',' order by p.proname,p.oid)) from pg_proc p where p.pronamespace='public'::regnamespace and p.proname not in('xero_pilot_policy_gate','record_xero_pilot_assent','xero_pilot_policy_version_guard')"
ORD="select (select count(*) from xero_policy_versions)||'|'||(select count(*) from xero_assents)||'|'||(select count(*) from xero_audit_events)"
before=must(db,COUNT); shape=must(db,SHAPE); funcs=must(db,FUNCS)
svc=lambda sql:c.run('',f"set role service_role;\n{sql}")
def svc_check(label,sql,want):
    got=svc(sql); ok=(want.startswith('err:') and got.startswith('err:') and want[4:] in got) or (not want.startswith('err:') and not got.startswith('err:') and (want=='ok' or got==want))
    if ok: c.passed+=1
    else: c.failed.append(f"{label}: wanted {want!r}, got {got[:300]!r}")
GATE=lambda t=T:f"select (g->>'scope')||'|'||coalesce(g->>'policyVersion','none')||'|'||(g->>'assented') from xero_pilot_policy_gate('{t}') g"
OGATE=lambda t=T:f"select coalesce(g->>'policyVersion','none')||'|'||(g->>'assented') from xero_gate('{t}') g"

c.check('before the change there is no pilot notice store, so the pilot is refused',O,GATE(),'err:does not exist')
# The hosted database grants the server role everything on new tables by default; the file must take that away again.
must(db,"alter default privileges in schema public grant all on tables to service_role")
must(db,file=str(ROOT/PROPOSED),one=True)
b=[int(x) for x in before.split('|')]
c.check('additive: two new tables, three new functions, no new policy',"",COUNT,f"{b[0]+2}|{b[1]+3}|{b[2]}")
c.check('no existing table or column changed',"",SHAPE,shape)
c.check('no existing function or its grants changed, including the ordinary gate',"",FUNCS,funcs)
c.check('applying it publishes nothing and records no acceptance',"","select (select count(*) from xero_pilot_policy_versions)||'|'||(select count(*) from xero_pilot_assents)",'0|0')
c.check('both tables have row security on and no policies',"","select bool_and(relrowsecurity)::text||'|'||(select count(*) from pg_policies where tablename in('xero_pilot_policy_versions','xero_pilot_assents')) from pg_class where relnamespace='public'::regnamespace and relname in('xero_pilot_policy_versions','xero_pilot_assents')",'true|0')
for t in ['xero_pilot_policy_versions','xero_pilot_assents']:
    c.check(f'no grant of any kind on {t} to signed-in or signed-out people',"",f"select string_agg(p,'') from unnest(array['select','insert','update','delete','truncate','references','trigger']) p where has_table_privilege('authenticated','public.{t}',p) or has_table_privilege('anon','public.{t}',p)",'')
c.check('even with the hosted default of every right for the server role, it cannot write, change or remove an acceptance directly',"","select string_agg(p,',') from unnest(array['select','insert','update','delete','truncate']) p where has_table_privilege('service_role','public.xero_pilot_assents',p)",'select')
c.check('signed-out visitors can call neither function; signed-in people can ask the gate but cannot record',"","select has_function_privilege('anon','public.xero_pilot_policy_gate(uuid)','execute')::text||'|'||has_function_privilege('anon','public.record_xero_pilot_assent(uuid,uuid,text,text)','execute')::text||'|'||has_function_privilege('authenticated','public.xero_pilot_policy_gate(uuid)','execute')::text||'|'||has_function_privilege('authenticated','public.record_xero_pilot_assent(uuid,uuid,text,text)','execute')::text||'|'||has_function_privilege('service_role','public.record_xero_pilot_assent(uuid,uuid,text,text)','execute')::text",'false|false|true|false|true')

# Unpublished: refused for everyone.
c.check('unpublished: the Owner/Admin is told there is no version and no acceptance',O,GATE(),'erc-restricted-pilot|none|false')
svc_check('unpublished: acceptance is refused',f"select record_xero_pilot_assent('{T}','{O}','{V}','{SHA}')",'err:XERO_PILOT_POLICY_UNPUBLISHED')
for who,label in [(RM,'a Resource Manager with commercial access'),(OT,'an Owner/Admin of another business'),('anon','a signed-out visitor')]:
    c.check(f'{label} cannot ask about this business',who,GATE(),'err:')
    c.check(f'{label} cannot call the acceptance function at all',who,f"select record_xero_pilot_assent('{T}','{O if who=='anon' else who}','{V}','{SHA}')",'err:permission denied')
    c.check(f'{label} cannot read versions',who,"select count(*) from xero_pilot_policy_versions",'err:permission denied')
    c.check(f'{label} cannot read acceptances',who,"select count(*) from xero_pilot_assents",'err:permission denied')
c.check('the Owner/Admin cannot publish a version themselves',O,f"insert into xero_pilot_policy_versions(version,tenant_id,content_sha256) values('{V}','{T}','{SHA}')",'err:permission denied')
c.check('the Owner/Admin cannot write an acceptance row directly',O,f"insert into xero_pilot_assents(tenant_id,user_id,policy_version,content_sha256) values('{T}','{O}','{V}','{SHA}')",'err:permission denied')

# Version naming keeps the two stores apart.
svc_check('an ordinary-style version name is refused in the pilot store',f"insert into xero_pilot_policy_versions(version,tenant_id,content_sha256) values('2027-01-10','{T}','{SHA}')",'err:check constraint')
svc_check('a pilot version name is refused in the ordinary store',f"insert into xero_policy_versions(version,content_sha256) values('{V}','{SHA}')",'err:check constraint')
svc_check('a fingerprint that is not a hash is refused',f"insert into xero_pilot_policy_versions(version,tenant_id,content_sha256) values('{V}','{T}','not-a-hash')",'err:check constraint')

# Published for ONE business.
svc_check('the server publishes a version for one business',f"insert into xero_pilot_policy_versions(version,tenant_id,content_sha256) select '{V}',t.id,'{SHA}' from tenants t where t.id='{T}'",'ok')
svc_check('the publication statement does nothing for a business that does not exist',f"insert into xero_pilot_policy_versions(version,tenant_id,content_sha256) select 'pilot-2027-03-01',t.id,'{SHA}' from tenants t where t.id='00000000-0000-0000-0000-00000000ffff'; select count(*) from xero_pilot_policy_versions",'1')
c.check('published, not yet accepted',O,GATE(),f'erc-restricted-pilot|{V}|false')
c.check('it does not apply to another business',OT,GATE(T2),'erc-restricted-pilot|none|false')
svc_check('another business cannot accept it',f"select record_xero_pilot_assent('{T2}','{OT}','{V}','{SHA}')",'err:XERO_PILOT_POLICY_UNPUBLISHED')
c.check('it is not the ordinary connection\'s version',O,OGATE(),'none|false')
svc_check('accepting a different wording is refused',f"select record_xero_pilot_assent('{T}','{O}','{V}','{SHA2}')",'err:XERO_PILOT_POLICY_CHANGED')
svc_check('accepting a different version is refused',f"select record_xero_pilot_assent('{T}','{O}','{V2}','{SHA}')",'err:XERO_PILOT_POLICY_CHANGED')
c.check('the Owner/Admin cannot record an acceptance by calling the database themselves',O,f"select record_xero_pilot_assent('{T}','{O}','{V}','{SHA}')",'err:permission denied')
svc_check('the server cannot record one for a Resource Manager',f"select record_xero_pilot_assent('{T}','{RM}','{V}','{SHA}')",'err:NOT_AUTHORISED')
svc_check('nor for an Owner/Admin of another business',f"select record_xero_pilot_assent('{T}','{OT}','{V}','{SHA}')",'err:NOT_AUTHORISED')
svc_check('nor for nobody',f"select record_xero_pilot_assent('{T}',null,'{V}','{SHA}')",'err:NOT_AUTHORISED')
must(db,f"update tenant_modules set enabled=false where tenant_id='{T}' and module_id='commercial'")
svc_check('nor with Commercial switched off for the business',f"select record_xero_pilot_assent('{T}','{O}','{V}','{SHA}')",'err:NOT_AUTHORISED')
must(db,f"update tenant_modules set enabled=true where tenant_id='{T}' and module_id='commercial'")
c.check('nothing was recorded by those refusals',"","select count(*) from xero_pilot_assents",'0')
svc_check('the Owner/Admin records their own acceptance',f"select (record_xero_pilot_assent('{T}','{O}','{V}','{SHA}') is not null)::text",'true')
c.check('and is then shown as having accepted',O,GATE(),f'erc-restricted-pilot|{V}|true')
svc_check('accepting twice keeps one record',f"select (record_xero_pilot_assent('{T}','{O}','{V}','{SHA}') is not null)::text",'true')
c.check('one acceptance, for that person and business only',"",f"select count(*)||'|'||min(user_id::text)||'|'||min(tenant_id::text) from xero_pilot_assents",f'1|{O}|{T}')
c.check('a second Owner/Admin of the same business has NOT accepted: acceptance is personal',O2,GATE(),f'erc-restricted-pilot|{V}|false')
c.check('the pilot acceptance does not satisfy the ordinary gate',O,OGATE(),'none|false')
c.check('and wrote nothing to the ordinary versions, acceptances or audit trail',"",ORD,'0|0|0')

# The reverse: an ordinary publication and acceptance does not satisfy the pilot.
svc_check('the ordinary notice is published (fixture)',f"insert into xero_policy_versions(version,content_sha256) values('2027-01-10','{OSHA}')",'ok')
c.check('the second Owner/Admin accepts the ordinary notice',O2,f"select (record_xero_assent('{T}','2027-01-10','{OSHA}') is not null)::text",'true')
c.check('which satisfies the ordinary gate for them',O2,OGATE(),'2027-01-10|true')
c.check('but not the pilot gate',O2,GATE(),f'erc-restricted-pilot|{V}|false')
c.check('and the pilot acceptance still does not satisfy the ordinary gate for the first Owner/Admin',O,OGATE(),'2027-01-10|false')
svc_check('an ordinary version and fingerprint cannot be accepted through the pilot',f"select record_xero_pilot_assent('{T}','{O2}','2027-01-10','{OSHA}')",'err:XERO_PILOT_POLICY_CHANGED')

# Immutability.
svc_check('an acceptance for a business the version was not published for cannot exist',f"set role postgres; insert into xero_pilot_assents(tenant_id,user_id,policy_version,content_sha256) values('{T2}','{OT}','{V}','{SHA}')",'err:xero_pilot_assents_version_business')
svc_check('the server cannot change an acceptance',f"set role postgres; update xero_pilot_assents set content_sha256='{SHA2}'",'err:XERO_APPEND_ONLY')
svc_check('the server cannot remove an acceptance',"set role postgres; delete from xero_pilot_assents",'err:XERO_APPEND_ONLY')
svc_check('published wording cannot be altered in place',f"update xero_pilot_policy_versions set content_sha256='{SHA2}' where version='{V}'",'err:XERO_APPEND_ONLY')
svc_check('a published version cannot be moved to another business',f"update xero_pilot_policy_versions set tenant_id='{T2}' where version='{V}'",'err:')
svc_check('a published version cannot be deleted',f"delete from xero_pilot_policy_versions where version='{V}'",'err:')

# A new version withdraws the earlier acceptance; retiring closes the pilot.
svc_check('a new version is published for the business',f"insert into xero_pilot_policy_versions(version,tenant_id,content_sha256,published_at) values('{V2}','{T}','{SHA2}',now()+interval '1 second')",'ok')
c.check('the earlier acceptance no longer counts',O,GATE(),f'erc-restricted-pilot|{V2}|false')
svc_check('the old version can no longer be accepted',f"select record_xero_pilot_assent('{T}','{O}','{V}','{SHA}')",'err:XERO_PILOT_POLICY_CHANGED')
svc_check('the current version is retired',f"update xero_pilot_policy_versions set retired_at=now() where version='{V2}'",'ok')
c.check('with the current version retired, nothing is published and nothing can be accepted',O,GATE(),'erc-restricted-pilot|none|false')
svc_check('retired: acceptance refused',f"select record_xero_pilot_assent('{T}','{O}','{V2}','{SHA2}')",'err:XERO_PILOT_POLICY_UNPUBLISHED')
svc_check('a retirement cannot be undone',f"update xero_pilot_policy_versions set retired_at=null where version='{V2}'",'err:XERO_APPEND_ONLY')
c.check('the pilot sign-in storage was never touched',"","select (select count(*) from xero_pilot_connections)||'|'||(select count(*) from xero_pilot_states)",'0|0')
c.done('xero pilot notice storage')
