"""The owner's separate approval records for reading Xero's Profit & Loss (xero_pnl_controls), checked in private local
PostgreSQL. Made-up businesses and people only. No connection to the app's database or to Xero."""
import pathlib,sys
sys.path.insert(0,str(pathlib.Path(__file__).parent))
from pg import Checks,fresh,must,ROOT
T,T2='00000000-0000-0000-0000-00000000ec11','00000000-0000-0000-0000-00000000ec12'
O,O2,RM,OT='10000000-0000-0000-0000-00000000ec11','10000000-0000-0000-0000-00000000ec14','10000000-0000-0000-0000-00000000ec12','10000000-0000-0000-0000-00000000ec13'
V,V2,SHA,SHA2,OSHA='pnl-2027-01-10','pnl-2027-01-20','a'*64,'b'*64,'c'*64
found=sorted((ROOT/'drizzle/migrations').glob('*_xero_pnl_controls.sql'))
CHANGE=str(found[0].relative_to(ROOT)) if found else 'docs/xero/proposed/xero_pnl_controls.sql'
N=int(found[0].name[:4]) if found else 10**6
ROLLBACK='docs/xero/rollback/xero_pnl_controls_rollback.sql'
MIG=[f'drizzle/migrations/{f.name}' for f in sorted((ROOT/'drizzle/migrations').glob('*.sql')) if 115<int(f.name[:4])<N]
db=fresh('erc_xero_pnl',*MIG); c=Checks(db)
must(db,f"""
insert into auth.users(id,email) values ('{O}','owner@zz-pnl.test'),('{O2}','owner2@zz-pnl.test'),('{RM}','rm@zz-pnl.test'),('{OT}','other@zz-pnl.test');
insert into tenants(id,business_name,display_name,project_prefix,is_demo) values('{T}','PnL private','PnL','PLA',true),('{T2}','PnL other','PnL other','PLB',true);
update tenants set owner_user_id='{O}' where id='{T}';
update tenants set owner_user_id='{OT}' where id='{T2}';
update tenant_modules set enabled=true where tenant_id in('{T}','{T2}') and module_id in('clients_projects','commercial');
insert into tenant_memberships(tenant_id,user_id,email,role,status,commercial_access) values('{T}','{O}','owner@zz-pnl.test','owner_admin','active',true),('{T}','{O2}','owner2@zz-pnl.test','owner_admin','active',true),('{T}','{RM}','rm@zz-pnl.test','resource_manager','active',true),('{T2}','{OT}','other@zz-pnl.test','owner_admin','active',true);
""")
NEW="('xero_pnl_policy_versions','xero_pnl_assents','xero_pnl_audit_events')"
COUNT="select (select count(*) from information_schema.tables where table_schema='public')||'|'||(select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public')||'|'||(select count(*) from pg_policies where schemaname='public')"
SHAPE=f"select md5(string_agg(table_name||'.'||column_name||':'||data_type,',' order by table_name,ordinal_position)) from information_schema.columns where table_schema='public' and table_name not in{NEW}"
FUNCS="select md5(string_agg(p.proname||':'||md5(p.prosrc)||':'||coalesce(p.proacl::text,''),',' order by p.proname,p.oid)) from pg_proc p where p.pronamespace='public'::regnamespace and p.proname not in('xero_pnl_gate','record_xero_pnl_assent','xero_pnl_audit_write')"
POL=f"select md5(string_agg(tablename||':'||policyname||':'||coalesce(qual,'')||':'||coalesce(with_check,''),',' order by tablename,policyname)) from pg_policies where schemaname='public' and tablename not in{NEW}"
ORD="select (select count(*) from xero_policy_versions)||'|'||(select count(*) from xero_assents)||'|'||(select count(*) from xero_audit_events)||'|'||(select count(*) from xero_connections)||'|'||(select count(*) from xero_tokens)"
before=must(db,COUNT); shape=must(db,SHAPE); funcs=must(db,FUNCS); pol=must(db,POL)
def svc(label,sql,want): c.check(label,'',f"set role service_role;\n{sql}",want)
GATE=lambda t=T:f"select coalesce(g->>'policyVersion','none')||'|'||(g->>'assented') from xero_pnl_gate('{t}') g"
OGATE=lambda t=T:f"select coalesce(g->>'policyVersion','none')||'|'||(g->>'assented') from xero_gate('{t}') g"
ACC=lambda t=T,v=V,s=SHA:f"select (record_xero_pnl_assent('{t}','{v}','{s}') is not null)::text"

c.check('before the change there is no Profit & Loss gate, so it is refused',O,GATE(),'err:does not exist')
must(db,"alter default privileges in schema public grant all on tables to service_role")
must(db,file=str(ROOT/CHANGE),one=True)
b=[int(x) for x in before.split('|')]
c.check('additive: three new tables, three new functions, two new read rules',"",COUNT,f"{b[0]+3}|{b[1]+3}|{b[2]+2}")
c.check('no existing table or column changed',"",SHAPE,shape)
c.check('no existing function or its grants changed, including the ordinary gate',"",FUNCS,funcs)
c.check('no existing access rule changed',"",POL,pol)
c.check('applying it publishes nothing, accepts nothing and logs nothing',"","select (select count(*) from xero_pnl_policy_versions)||'|'||(select count(*) from xero_pnl_assents)||'|'||(select count(*) from xero_pnl_audit_events)",'0|0|0')
c.check('all three tables have row security on',"",f"select bool_and(relrowsecurity)::text from pg_class where relnamespace='public'::regnamespace and relname in{NEW}",'true')
for t,want in [('xero_pnl_policy_versions',''),('xero_pnl_assents','select'),('xero_pnl_audit_events','select')]:
    c.check(f'signed-in people hold only {want or "nothing"} on {t}; signed-out visitors nothing',"",f"select coalesce(string_agg(p,','),'')||'|'||(select count(*) from unnest(array['select','insert','update','delete','truncate']) q where has_table_privilege('anon','public.{t}',q)) from unnest(array['select','insert','update','delete','truncate','references','trigger']) p where has_table_privilege('authenticated','public.{t}',p)",f'{want}|0')
    c.check(f'even with the hosted default of every right, the server role can only read {t}',"",f"select string_agg(p,',') from unnest(array['select','insert','update','delete','truncate']) p where has_table_privilege('service_role','public.{t}',p)",'select')
c.check('function rights: visitors none; signed-in people the gate and their own acceptance; audit writing is the server\'s alone',"","select has_function_privilege('anon','public.xero_pnl_gate(uuid)','execute')::text||'|'||has_function_privilege('anon','public.record_xero_pnl_assent(uuid,text,text)','execute')::text||'|'||has_function_privilege('authenticated','public.xero_pnl_audit_write(uuid,uuid,text,text,integer)','execute')::text||'|'||has_function_privilege('service_role','public.xero_pnl_audit_write(uuid,uuid,text,text,integer)','execute')::text",'false|false|false|true')

# Unpublished: nobody can accept.
c.check('unpublished: the verified owner is told there is no version and no acceptance',O,GATE(),'none|false')
c.check('unpublished: acceptance is refused',O,ACC(),'err:XERO_PNL_NOTICE_UNPUBLISHED')
for who,label in [(O2,'another Owner/Admin with Commercial on, who is not the verified owner'),(RM,'a Resource Manager with commercial access'),(OT,'the verified owner of another business')]:
    c.check(f'{label} cannot ask the gate for this business',who,GATE(),'err:XERO_NOT_NAMED')
    c.check(f'{label} cannot accept for this business',who,ACC(),'err:XERO_NOT_NAMED')
    c.check(f'{label} cannot read versions',who,"select count(*) from xero_pnl_policy_versions",'err:permission denied')
    c.check(f'{label} cannot write an audit line',who,f"select xero_pnl_audit_write('{T}','{who}','read','OK',1)",'err:permission denied')
c.check('a signed-out visitor cannot ask the gate','anon',GATE(),'err:permission denied')
c.check('a signed-out visitor cannot accept','anon',ACC(),'err:permission denied')
c.check('the verified owner cannot publish a version themselves',O,f"insert into xero_pnl_policy_versions(tenant_id,version,content_sha256) values('{T}','{V}','{SHA}')",'err:permission denied')
c.check('nor write an acceptance row directly',O,f"insert into xero_pnl_assents(tenant_id,user_id,policy_version,content_sha256) values('{T}','{O}','{V}','{SHA}')",'err:permission denied')
svc('the server role cannot publish a version either',f"insert into xero_pnl_policy_versions(tenant_id,version,content_sha256) values('{T}','{V}','{SHA}')",'err:permission denied')
svc('nor write an acceptance row',f"insert into xero_pnl_assents(tenant_id,user_id,policy_version,content_sha256) values('{T}','{O}','{V}','{SHA}')",'err:permission denied')
svc('the server cannot accept on anyone\'s behalf: with no signed-in person it is refused',ACC(),'err:NOT_AUTHORISED')

# Version names keep the stores apart.
c.check('an ordinary-style version name is refused in the Profit & Loss store',"",f"insert into xero_pnl_policy_versions(tenant_id,version,content_sha256) values('{T}','2027-01-10','{SHA}')",'err:check constraint')
c.check('a pilot-style version name is refused too',"",f"insert into xero_pnl_policy_versions(tenant_id,version,content_sha256) values('{T}','pilot-2027-01-10','{SHA}')",'err:check constraint')
c.check('a Profit & Loss version name is refused in the ordinary store',"",f"insert into xero_policy_versions(version,content_sha256) values('{V}','{SHA}')",'err:check constraint')

# Published for ONE business by a reviewed database change.
c.check('a reviewed change publishes a version for one business',"",f"insert into xero_pnl_policy_versions(tenant_id,version,content_sha256) values('{T}','{V}','{SHA}')",'ok')
c.check('published, not yet accepted',O,GATE(),f'{V}|false')
c.check('it does not apply to another business',OT,GATE(T2),'none|false')
c.check('the other business\'s owner cannot accept it for their business',OT,ACC(T2),'err:XERO_PNL_NOTICE_UNPUBLISHED')
c.check('it is not the ordinary connection\'s version',O,OGATE(),'none|false')
c.check('accepting different wording is refused',O,ACC(s=SHA2),'err:XERO_PNL_NOTICE_CHANGED')
c.check('accepting a different version is refused',O,ACC(v=V2),'err:XERO_PNL_NOTICE_CHANGED')
c.check('another Owner/Admin still cannot accept once it is published',O2,ACC(),'err:XERO_NOT_NAMED')
must(db,f"update tenant_modules set enabled=false where tenant_id='{T}' and module_id='commercial'")
c.check('with Commercial switched off, even the verified owner is refused',O,ACC(),'err:XERO_NOT_NAMED')
must(db,f"update tenant_modules set enabled=true where tenant_id='{T}' and module_id='commercial'")
c.check('nothing was recorded by those refusals',"","select (select count(*) from xero_pnl_assents)||'|'||(select count(*) from xero_pnl_audit_events)",'0|0')
c.check('the verified owner records their own acceptance',O,ACC(),'true')
c.check('and is then shown as having accepted',O,GATE(),f'{V}|true')
c.check('accepting twice keeps one record and one audit line',O,ACC(),'true')
c.check('one acceptance and one audit line, for that person and business',"",f"select (select count(*)||'|'||min(user_id::text) from xero_pnl_assents)||'|'||(select count(*)||'|'||min(action)||'|'||min(policy_version) from xero_pnl_audit_events where tenant_id='{T}')",f'1|{O}|1|assent|{V}')
c.check('the Profit & Loss acceptance does not satisfy the ordinary gate',O,OGATE(),'none|false')
c.check('and wrote nothing to the ordinary versions, acceptances, audit trail, connection or tokens',"",ORD,'0|0|0|0|0')
c.check('the ordinary notice is published (fixture)',"",f"insert into xero_policy_versions(version,content_sha256) values('2027-01-10','{OSHA}')",'ok')
c.check('an ordinary version and wording cannot be accepted through the Profit & Loss function',O,ACC(v='2027-01-10',s=OSHA),'err:XERO_PNL_NOTICE_CHANGED')
must(db,f"update tenants set owner_user_id='{O2}' where id='{T}'")
c.check('acceptance is personal: a newly verified owner has not accepted',O2,GATE(),f'{V}|false')
c.check('and the previous owner can no longer ask',O,GATE(),'err:XERO_NOT_NAMED')
c.check('the new owner accepting the ordinary notice does not satisfy the Profit & Loss gate',O2,f"select (record_xero_assent('{T}','2027-01-10','{OSHA}') is not null)::text; {GATE()}",f'true\n{V}|false')
must(db,f"update tenants set owner_user_id='{O}' where id='{T}'")

# Reading: owner only.
c.check('the verified owner reads their acceptance and the audit trail',O,"select (select count(*) from xero_pnl_assents)||'|'||(select count(*) from xero_pnl_audit_events)",'1|1')
for who,label in [(O2,'another Owner/Admin'),(RM,'a Resource Manager'),(OT,'another business\'s owner')]:
    c.check(f'{label} sees no acceptance and no audit line',who,"select (select count(*) from xero_pnl_assents)||'|'||(select count(*) from xero_pnl_audit_events)",'0|0')
c.check('a signed-out visitor cannot read either','anon',"select count(*) from xero_pnl_assents",'err:permission denied')

# Audit trail and immutability.
svc('the server writes an audit line for a read',f"select xero_pnl_audit_write('{T}','{O}','read','OK',2); select count(*) from xero_pnl_audit_events where action='read'",'1')
svc('an unknown step is refused',f"select xero_pnl_audit_write('{T}','{O}','refresh','OK',2)",'err:check constraint')
svc('free text in the outcome is refused',f"select xero_pnl_audit_write('{T}','{O}','read','Net profit 12,000',2)",'err:check constraint')
c.check('an acceptance cannot be changed, even by a privileged change',"",f"update xero_pnl_assents set content_sha256='{SHA2}'",'err:XERO_APPEND_ONLY')
c.check('nor removed',"","delete from xero_pnl_assents",'err:XERO_APPEND_ONLY')
c.check('an audit line cannot be changed',"","update xero_pnl_audit_events set outcome='OK'",'err:XERO_APPEND_ONLY')
c.check('nor removed',"","delete from xero_pnl_audit_events",'err:XERO_APPEND_ONLY')
c.check('nor emptied',"","truncate xero_pnl_audit_events",'err:XERO_APPEND_ONLY')
c.check('a version with an acceptance cannot be deleted',"",f"delete from xero_pnl_policy_versions where version='{V}'",'err:')
c.check('an acceptance for a business the version was not published for cannot exist',"",f"insert into xero_pnl_assents(tenant_id,user_id,policy_version,content_sha256) values('{T2}','{OT}','{V}','{SHA}')",'err:xero_pnl_assents_version')

# A new version withdraws the earlier acceptance; retiring closes it.
c.check('a new version is published for the business',"",f"insert into xero_pnl_policy_versions(tenant_id,version,content_sha256,published_at) values('{T}','{V2}','{SHA2}',now()+interval '1 second')",'ok')
c.check('the earlier acceptance no longer counts',O,GATE(),f'{V2}|false')
c.check('the old version can no longer be accepted',O,ACC(),'err:XERO_PNL_NOTICE_CHANGED')
c.check('the current version is retired',"",f"update xero_pnl_policy_versions set retired_at=now() where version='{V2}'",'ok')
c.check('with the current version retired, nothing is published',O,GATE(),'none|false')
c.check('and nothing can be accepted',O,ACC(v=V2,s=SHA2),'err:XERO_PNL_NOTICE_UNPUBLISHED')
c.check('the ordinary Xero stores still hold only the fixture rows',"",ORD,'1|1|1|0|0')

# Rollback removes exactly what was added (triggers are lifted first, in the copy only, so the rows can go with their tables).
must(db,file=str(ROOT/ROLLBACK),one=True)
c.check('rollback returns the table, function and rule counts to where they were',"",COUNT,before)
c.check('and leaves every other table as it was',"",SHAPE,shape)
c.check('and every other function',"",FUNCS,funcs)
c.done('xero profit and loss approval records')
