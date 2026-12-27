"""The optional SharePoint folder address on a project, checked in private local PostgreSQL only.
Made-up businesses, people and addresses; nothing here connects to the app's database, to Microsoft or to any outside service."""
import json,pathlib,sys
sys.path.insert(0,str(pathlib.Path(__file__).parent))
from pg import Checks,fresh,must,ROOT
MIG=[str(f.relative_to(ROOT)) for f in sorted((ROOT/'drizzle/migrations').glob('*.sql')) if int(f.name[:4])>115 and 'sharepoint' not in f.name]
applied=sorted((ROOT/'drizzle/migrations').glob('*sharepoint*.sql'))
FEATURE=str(applied[0].relative_to(ROOT)) if applied else 'docs/sharepoint/proposed/project_sharepoint_link.sql'
ROLLBACK='docs/sharepoint/rollback/project_sharepoint_link_rollback.sql'
CASES=json.loads((ROOT/'src/lib/domain/sharepoint-link.cases.json').read_text())
FINGER="""select md5(string_agg(x, ';' order by x)) from (
 select 'trg:'||tgrelid::regclass||':'||tgname||':'||tgenabled::text||':'||tgtype::text x from pg_trigger where not tgisinternal
 union all select 'fn:'||p.oid::regprocedure||':'||md5(p.prosrc)||':'||coalesce(p.proacl::text,'') from pg_proc p where p.pronamespace='public'::regnamespace
 union all select 'pol:'||polrelid::regclass||':'||polname||':'||coalesce(pg_get_expr(polqual,polrelid),'')||':'||coalesce(pg_get_expr(polwithcheck,polrelid),'') from pg_policy
 union all select 'tbl:'||c.oid::regclass||':'||c.relrowsecurity::text||':'||coalesce(c.relacl::text,'') from pg_class c where c.relnamespace='public'::regnamespace and c.relkind='r'
 union all select 'col:'||attrelid::regclass||':'||attname||':'||atttypid::regtype||':'||attnotnull::text||':'||coalesce(attacl::text,'') from pg_attribute a join pg_class c on c.oid=a.attrelid where c.relnamespace='public'::regnamespace and c.relkind='r' and attnum>0 and not attisdropped
 union all select 'con:'||conrelid::regclass||':'||conname||':'||pg_get_constraintdef(oid) from pg_constraint where connamespace='public'::regnamespace) s"""
u=lambda n:f'10000000-0000-0000-0000-0000005a{n:04d}'
OWNER,PADMIN,MEMBER,RM_ON,RM_OFF,OUTSIDE,OWNER_B,PLAT=[u(i) for i in range(1,9)]
GOOD=CASES['accepted'][0][1]; GOOD2=CASES['accepted'][3][1]
db=fresh('erc_sharepoint',*MIG); c=Checks(db)
people=[(OWNER,'owner','owner_admin'),(PADMIN,'padmin','employee'),(MEMBER,'member','employee'),(RM_ON,'rmon','resource_manager'),(RM_OFF,'rmoff','resource_manager'),(OUTSIDE,'outside','employee')]
must(db,"insert into auth.users(id,email) values "+",".join(f"('{i}','{n}@zz-sp.test')" for i,n,_ in people)+f",('{OWNER_B}','ownerb@zz-sp.test'),('{PLAT}','plat@zz-sp.test') on conflict do nothing; insert into platform_admins(user_id,email) values('{PLAT}','plat@zz-sp.test') on conflict do nothing;")
A=must(db,"insert into tenants(business_name,display_name,project_prefix) values('ZZ SharePoint A Ltd','ZZ SharePoint A','ZSA') returning id")
B=must(db,"insert into tenants(business_name,display_name,project_prefix) values('ZZ SharePoint B Ltd','ZZ SharePoint B','ZSB') returning id")
must(db,f"""insert into tenant_modules(tenant_id,module_id,enabled) values('{A}','clients_projects',true),('{B}','clients_projects',true) on conflict (tenant_id,module_id) do update set enabled=true;
insert into tenant_memberships(tenant_id,user_id,email,role,status) values {",".join(f"('{A}','{i}','{n}@zz-sp.test','{r}','active')" for i,n,r in people)},('{B}','{OWNER_B}','ownerb@zz-sp.test','owner_admin','active');
insert into employees(tenant_id,full_name,user_id) values {",".join(f"('{A}','ZZ {n}','{i}')" for i,n,_ in people)},('{B}','ZZ ownerb','{OWNER_B}');""")
before=must(db,FINGER)
# a project that exists before the feature arrives, to prove existing rows stay empty
PA=must(db,f"insert into projects(tenant_id,reference,name,start_date,planned_finish_date) values('{A}','','ZZ Project A','2027-01-04','2027-03-26') returning id")
must(db,file=str(ROOT/FEATURE),one=True)
PB=must(db,f"insert into projects(tenant_id,reference,name,start_date,planned_finish_date) values('{B}','','ZZ Project B','2027-01-04','2027-03-26') returning id")
emp=lambda i:f"(select id from employees where tenant_id='{A}' and user_id='{i}')"
must(db,f"insert into project_team(tenant_id,project_id,employee_id,project_role) values('{A}','{PA}',{emp(PADMIN)},'project_admin'),('{A}','{PA}',{emp(MEMBER)},'member'),('{A}','{PA}',{emp(RM_ON)},'member')")
c.check('the change adds exactly one column, one function, one constraint and one trigger','',
 "select (select count(*) from information_schema.columns where table_schema='public' and column_name='sharepoint_folder_url')||'|'||(select count(*) from pg_proc where proname='sharepoint_folder_url_ok')||'|'||(select count(*) from pg_constraint where conname='projects_sharepoint_folder_url_ok')||'|'||(select count(*) from pg_trigger where tgname='projects_audit_sharepoint')",'1|1|1|1')
c.check('the column is optional text with no default','',"select is_nullable||'|'||data_type||'|'||coalesce(column_default,'none') from information_schema.columns where table_name='projects' and column_name='sharepoint_folder_url'",'YES|text|none')
c.check('existing and new projects start with no address','',"select count(*) filter (where sharepoint_folder_url is null)||'/'||count(*) from projects where name like 'ZZ Project %'",'2/2')
setl=lambda p,v,t=A: f"update projects set sharepoint_folder_url={'null' if v is None else '$u$'+v+'$u$'} where tenant_id='{t}' and id='{p}' returning 'saved'"
read=lambda p: f"select coalesce(sharepoint_folder_url,'(none)') from projects where id='{p}'"
audit=lambda: int(must(db,f"select count(*) from audit_log where record_table='projects' and record_id='{PA}'"))
# who may change it
a0=audit()
c.check('an Owner/Admin sets the address',OWNER,setl(PA,GOOD),'saved')
c.check('the change is kept in the project history with who made it','',f"select count(*)||'|'||bool_and(actor_id='{OWNER}' and new_values->>'sharepoint_folder_url'=$u${GOOD}$u$) from audit_log where record_table='projects' and record_id='{PA}' and action='update' and (old_values->>'sharepoint_folder_url') is null and (new_values->>'sharepoint_folder_url') is not null",'1|true')
c.check('a project admin on the team changes it',PADMIN,setl(PA,GOOD2),'saved')
c.check('a Resource Manager on the team changes it',RM_ON,setl(PA,GOOD),'saved')
c.check('a team member cannot change it (nothing saved)',MEMBER,setl(PA,GOOD2),'')
c.check('a Resource Manager not on the team cannot change it',RM_OFF,setl(PA,GOOD2),'')
c.check('a person not on the project cannot change it',OUTSIDE,setl(PA,GOOD2),'')
c.check("another business's Owner/Admin cannot change it",OWNER_B,setl(PA,GOOD2),'')
c.check("nor by naming their own business against this project",OWNER_B,setl(PA,GOOD2,B),'')
c.check("an Owner/Admin cannot set it on another business's project",OWNER,setl(PB,GOOD,B),'')
c.check('a platform administrator with no membership cannot change it',PLAT,setl(PA,GOOD2),'')
c.check('signed-out visitors cannot change it','anon',setl(PA,GOOD2),'err:permission denied')
c.check('after all refusals the address is unchanged','',read(PA),GOOD)
# who may see it
c.check('the Owner/Admin sees it',OWNER,read(PA),GOOD)
c.check('a team member sees it',MEMBER,read(PA),GOOD)
c.check('the project admin sees it',PADMIN,read(PA),GOOD)
c.check('a Resource Manager not on the team sees no such project',RM_OFF,read(PA),'')
c.check('a person not on the project sees no such project',OUTSIDE,read(PA),'')
c.check("another business's Owner/Admin sees no such project",OWNER_B,read(PA),'')
c.check('a platform administrator with no membership sees no such project',PLAT,read(PA),'')
c.check('signed-out visitors cannot read projects','anon',read(PA),'err:permission denied')
c.check("the address never appears on another business's project",OWNER_B,read(PB),'(none)')
# what may be stored
for raw,tidy in CASES['accepted']:
    c.check(f'tidy address accepted: {tidy[:70]}','',f"select public.sharepoint_folder_url_ok($u${tidy}$u$)",'t')
    c.check(f'and saved by the Owner/Admin',OWNER,setl(PA,tidy),'saved')
refused=[r for r,_ in CASES['refused'] if r.strip()]
for raw,why in CASES['refused']:
    if not raw.strip(): continue
    c.check(f'refused by the database ({why}): {raw[:60]}',OWNER,setl(PA,raw),'err:projects_sharepoint_folder_url_ok')
# untidy forms of otherwise acceptable links are refused too: only the tidy address is ever stored
for raw,tidy in CASES['accepted']:
    if raw!=tidy: c.check(f'untidy form refused: {raw.strip()[:50]}',OWNER,setl(PA,raw),'err:projects_sharepoint_folder_url_ok')
for extra,label in ((GOOD+'?csf=1&csf=0','a repeated field'),(GOOD+'?e=AbC123','a short code'),(GOOD+'?csf=1?web=1','two question marks'),(GOOD+'?','an empty query'),(GOOD+'#x','a fragment'),('https://emeraldrock.sharepoint.com/sites/P/Lib/'+'a'*2000,'an over-long address'),('',"an empty string (use no value instead)")):
    c.check(f'refused: {label}',OWNER,setl(PA,extra),'err:projects_sharepoint_folder_url_ok')
c.check('the checking function answers false, never unknown, for a missing value','',"select public.sharepoint_folder_url_ok(null)",'f')
last=CASES['accepted'][-1][1]
c.check('refusals left the last good address in place','',read(PA),last)
# removing and the rest of the project
v=must(db,f"select version||'|'||name||'|'||reference||'|'||status from projects where id='{PA}'")
c.check('the address can be removed',PADMIN,setl(PA,None),'saved')
c.check('and is then empty for everyone on the project',MEMBER,read(PA),'(none)')
c.check('removal is in the history too','',f"select count(*) from audit_log where record_table='projects' and record_id='{PA}' and (old_values->>'sharepoint_folder_url') is not null and (new_values->>'sharepoint_folder_url') is null",'1')
c.check('nothing else about the project changed','',f"select name||'|'||reference||'|'||status from projects where id='{PA}'",v.split('|',1)[1])
c.check('other project edits still work and leave the address alone',OWNER,f"update projects set sharepoint_folder_url=$u${GOOD}$u$ where id='{PA}'; update projects set scope='ZZ scope' where id='{PA}'; select sharepoint_folder_url from projects where id='{PA}'",GOOD)
c.check('a status change still writes one history row, not two',OWNER,f"with a as (select count(*) n from audit_log where record_id='{PA}'), u as (update projects set status='active', sharepoint_folder_url=null where id='{PA}' returning 1) select 1",'1')
c.check('(one row for that combined change)','',f"select count(*) from audit_log where record_table='projects' and record_id='{PA}' and old_values->>'status'='draft' and new_values->>'status'='active'",'1')
# module switch and deletion still behave
must(db,f"update projects set sharepoint_folder_url=$u${GOOD}$u$ where id='{PA}'")
must(db,f"update tenant_modules set enabled=false where tenant_id='{A}' and module_id='clients_projects'")
c.check('with Clients & Projects switched off nobody reads the project or its address',OWNER,read(PA),'')
must(db,f"update tenant_modules set enabled=true where tenant_id='{A}' and module_id='clients_projects'")
c.check('a business with no projects and a brand-new business are unaffected',PLAT,"insert into tenants(business_name,display_name,project_prefix) values('ZZ Fresh Ltd','ZZ Fresh','ZZF') returning status",'active')
must(db,f"update tenants set status='suspended' where id='{A}'")
c.check('permanent deletion of a business still works with an address saved',PLAT,f"select (platform_delete_business('{A}','ZZ SharePoint A')->>'rows')::int > 0",'t')
c.check('and takes the address with the project; the other business is untouched','',f"select (select count(*) from projects where id='{PA}')||'|'||(select count(*) from projects where id='{PB}')",'0|1')
must(db,file=str(ROOT/ROLLBACK),one=True)
c.check('after rollback the database structure is exactly as before the change','',FINGER,before)
c.done('SharePoint folder address')
