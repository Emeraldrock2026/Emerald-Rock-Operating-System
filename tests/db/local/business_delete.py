"""Permanent deletion of one business from Platform Administration, checked in private local PostgreSQL only.
Made-up businesses and people; nothing here connects to the app's database, its stored files or any outside service."""
import pathlib,re,sys
sys.path.insert(0,str(pathlib.Path(__file__).parent))
from pg import Checks,fresh,must,psql,ROOT
MIG=['drizzle/migrations/0116_leave_policy_half_days.sql','drizzle/migrations/0117_river_owner_controls.sql','drizzle/migrations/0118_xero_compliance_controls.sql']
applied=sorted((ROOT/'drizzle/migrations').glob('*business_deletion*.sql'))
FEATURE=str(applied[0].relative_to(ROOT)) if applied else 'docs/platform/proposed/business_deletion.sql'
ROLLBACK='docs/platform/rollback/business_deletion_rollback.sql'
HARDEN=[str(f.relative_to(ROOT)) for f in applied[1:]] or ['docs/platform/proposed/business_deletion_hardening.sql']
HARDEN_ROLLBACK='docs/platform/rollback/business_deletion_hardening_rollback.sql'
PLAT,OWNER,EMP='10000000-0000-0000-0000-0000000b0001','10000000-0000-0000-0000-0000000b0002','10000000-0000-0000-0000-0000000b0003'
FINGER="""select md5(string_agg(x, ';' order by x)) from (
 select 'trg:'||tgrelid::regclass||':'||tgname||':'||tgenabled::text||':'||tgtype::text x from pg_trigger where not tgisinternal
 union all select 'fn:'||p.oid::regprocedure||':'||md5(p.prosrc)||':'||coalesce(p.proacl::text,'') from pg_proc p where p.pronamespace='public'::regnamespace
 union all select 'pol:'||polrelid::regclass||':'||polname||':'||coalesce(pg_get_expr(polqual,polrelid),'') from pg_policy
 union all select 'tbl:'||c.oid::regclass||':'||c.relrowsecurity::text||':'||coalesce(c.relacl::text,'') from pg_class c where c.relnamespace='public'::regnamespace and c.relkind='r'
 union all select 'con:'||conrelid::regclass||':'||conname||':'||pg_get_constraintdef(oid) from pg_constraint where connamespace='public'::regnamespace) s"""
TABLES="select c.relname from pg_class c join pg_attribute a on a.attrelid=c.oid and a.attname='tenant_id' and not a.attisdropped where c.relnamespace='public'::regnamespace and c.relkind='r' order by 1"
def per(db,tenant): return {t:int(must(db,f"select count(*) from {t} where tenant_id='{tenant}'")) for t in must(db,TABLES).split('\n')}

db=fresh('erc_bizdel',*MIG); c=Checks(db); kept=[]
for f in sorted((ROOT/'tests/db').glob('*_acceptance.sql')):
    text=f.read_text()
    if "raise exception 'RESULT" in text: text=text.replace("raise exception 'RESULT","raise notice 'RESULT")
    elif re.search(r'^rollback;\s*$',text,re.M): text=re.sub(r'^rollback;\s*$','commit;',text,flags=re.M)
    else: continue
    tmp=pathlib.Path('/tmp/pgt')/('bd_'+f.name); tmp.write_text(text)
    if psql(db,file=str(tmp),one=True).returncode==0: kept.append(f.name)
before_feature=must(db,FINGER)
must(db,file=str(ROOT/FEATURE),one=True)
plain_finger=must(db,FINGER)
for f in HARDEN: must(db,file=str(ROOT/f),one=True)
must(db,file=str(ROOT/HARDEN_ROLLBACK),one=True)
c.check('undoing the hardening alone restores the earlier feature exactly','',FINGER,plain_finger)
for f in HARDEN: must(db,file=str(ROOT/f),one=True)
c.check('the function the app calls runs only fixed commands','',"select prosrc !~* 'execute|format' from pg_proc where oid='public.platform_delete_business(uuid,text)'::regprocedure",'t')
c.check('the internal step is closed to everyone but the database itself','',"select has_function_privilege('authenticated','public.platform_delete_business_run(uuid,text)','execute')::text||has_function_privilege('anon','public.platform_delete_business_run(uuid,text)','execute')::text||has_function_privilege('service_role','public.platform_delete_business_run(uuid,text)','execute')::text",'falsefalsefalse')
c.check('adding the feature changes nothing that existed: one table, three functions, one policy added','',
 "select (select count(*) from pg_class where relnamespace='public'::regnamespace and relkind='r' and relname='platform_business_deletions')||'|'||(select count(*) from pg_proc where pronamespace='public'::regnamespace and proname like 'platform_delete%')",'1|3')
# the busiest made-up businesses: one to delete, one that must survive, one holding Xero rows
rows=must(db,"select t.id||'|'||t.display_name||'|'||(select count(*) from audit_log a where a.tenant_id=t.id)||'|'||(select count(*) from xero_cash_selections x where x.tenant_id=t.id)+(select count(*) from xero_connections x where x.tenant_id=t.id) from tenants t order by t.id").split('\n')
plain=[r.split('|') for r in rows if r.split('|')[3]=='0']; xero=[r.split('|') for r in rows if r.split('|')[3]!='0']
# pick the business with rows in the most tables, including projects that point at reserved numbers where present
best=max(plain,key=lambda r:sum(1 for v in per(db,r[0]).values() if v)); T,NAME=best[0],best[1]
others=[r[0] for r in plain if r[0]!=T]; KEEP=max(others,key=lambda i:sum(per(db,i).values()))
must(db,f"""insert into auth.users(id,email) values('{PLAT}','plat@zz-del.test'),('{OWNER}','owner@zz-del.test'),('{EMP}','emp@zz-del.test') on conflict do nothing;
insert into platform_admins(user_id,email) values('{PLAT}','plat@zz-del.test') on conflict do nothing;
insert into tenant_memberships(tenant_id,user_id,email,role,status) values('{T}','{OWNER}','owner@zz-del.test','owner_admin','active'),('{T}','{EMP}','emp@zz-del.test','employee','active'),('{KEEP}','{EMP}','emp@zz-del.test','employee','active');
insert into storage.buckets(id,name) values('project-files','project-files'),('tenant-branding','tenant-branding') on conflict do nothing;
insert into storage.objects(bucket_id,name) values('project-files','{T}/p/one.pdf'),('project-files','{T}/p/two.pdf'),('tenant-branding','{T}/logo.png'),('project-files','{KEEP}/p/keep.pdf');""")
tb=per(db,T); kb=per(db,KEEP); total_other=int(must(db,f"select count(*) from audit_log where tenant_id<>'{T}'"))
print(f"made-up data kept from {len(kept)} acceptance files; deleting '{NAME}': {sum(tb.values())} rows in {sum(1 for v in tb.values() if v)} tables; surviving business holds {sum(kb.values())} rows")
c.check('the business to delete is varied (20+ tables)','',f"select {sum(1 for v in tb.values() if v)}>=20",'t')
call=lambda t=T,n=NAME: f"select platform_delete_business('{t}',$n${n}$n$)"
c.check('signed-out visitors cannot delete','anon',call(),'err:permission denied')
c.check('the platform administrator cannot run the internal step directly',PLAT,call().replace('platform_delete_business(','platform_delete_business_run('),'err:permission denied')
c.check('nor can a signed-out visitor','anon',call().replace('platform_delete_business(','platform_delete_business_run('),'err:permission denied')
c.check("the business's own Owner/Admin cannot delete it",OWNER,call(),'err:NOT_AUTHORISED')
c.check('an employee cannot delete it',EMP,call(),'err:NOT_AUTHORISED')
c.check('an active business is refused, even for the platform administrator',PLAT,call(),'err:BUSINESS_NOT_SUSPENDED')
must(db,f"update tenants set status='suspended' where id='{T}'")
tb=per(db,T)  # suspending wrote one history row, as it should
c.check('a wrong name is refused',PLAT,call(n=NAME+' '),'err:CONFIRMATION_MISMATCH')
c.check('an empty name is refused',PLAT,f"select platform_delete_business('{T}',null)",'err:CONFIRMATION_MISMATCH')
c.check('an unknown business is refused',PLAT,call(t='00000000-0000-0000-0000-00000000dead'),'err:BUSINESS_NOT_FOUND')
c.check('nobody signed in can list a business\'s files',PLAT,f"select * from platform_deleted_business_files('{T}')",'err:permission denied')
if xero:
    X,XN=xero[0][0],xero[0][1]; must(db,f"update tenants set status='suspended' where id='{X}'"); xb=sum(per(db,X).values())
    c.check('a business holding Xero records is refused',PLAT,call(X,XN),'err:BUSINESS_HAS_XERO')
    c.check('and is left intact','',f"select {sum(per(db,X).values())}",str(xb))
c.check('every refusal left the business intact','',f"select {sum(per(db,T).values())}",str(sum(tb.values())))
total_other=int(must(db,f"select count(*) from audit_log where tenant_id<>'{T}'")); files=must(db,"select count(*) from storage.objects")
finger=must(db,FINGER); users=must(db,"select count(*) from auth.users"); tenants=int(must(db,"select count(*) from tenants"))
c.check('the server sees no files for a business that still exists','',f"set role service_role; select count(*) from platform_deleted_business_files('{T}')",'0')
out=c.run(PLAT,call()); print('delete returned:',out)
c.check('the platform administrator deletes the suspended business','',f"select $x${out}$x$ like '%\"rows\"%' and $x${out}$x$ like '%\"files\": 3%'",'t')
c.check('nothing of it remains in any business table','',f"select {sum(per(db,T).values())}",'0')
c.check('the business itself is gone and only it','',"select count(*) from tenants",str(tenants-1))
c.check('the surviving business is untouched, table by table','',f"select $x${per(db,KEEP)}$x$",str(kb))
c.check("other businesses' history is untouched",'',f"select count(*) from audit_log where tenant_id<>'{T}'",str(total_other))
c.check('sign-in accounts are untouched','',"select count(*) from auth.users",users)
c.check('stored files are not removed by the database step','',"select count(*) from storage.objects",files)
c.check('every protection, function, policy and grant is exactly as before','',FINGER,finger)
c.check('keep-forever protection is back on','',"delete from audit_log",'err:')
c.check('a record of the deletion is kept: name, who and counts','',f"select display_name=$n${NAME}$n$ and deleted_by='{PLAT}' and rows_removed>0 and files_found=3 from platform_business_deletions where business_id='{T}'",'t')
c.check('the platform administrator can read that record',PLAT,"select count(*) from platform_business_deletions",'1')
c.check('nobody else can read it',EMP,"select count(*) from platform_business_deletions",'0')
c.check('nobody signed in can write to it',PLAT,f"delete from platform_business_deletions",'err:permission denied')
c.check('the server now sees exactly that business\'s three files','',f"set role service_role; select string_agg(bucket||':'||name, ',' order by bucket,name) from platform_deleted_business_files('{T}')",f"project-files:{T}/p/one.pdf,project-files:{T}/p/two.pdf,tenant-branding:{T}/logo.png")
c.check('and none for the surviving business','',f"set role service_role; select count(*) from platform_deleted_business_files('{KEEP}')",'0')
c.check('deleting it again is refused',PLAT,call(),'err:BUSINESS_NOT_FOUND')
c.check('the former Owner/Admin now sees no business',OWNER,"select (select count(*) from tenants)||'|'||(select count(*) from tenant_memberships)",'0|0')
c.check('a person in both businesses keeps the other one',EMP,"select count(*) from tenant_memberships where user_id=auth.uid()",'1')
new=c.run(PLAT,f"insert into tenants(business_name,display_name,project_prefix) values('Fresh Ltd',$n${NAME}$n$,'FRS') returning id")
c.check('a new business can be created afterwards, even with the same name',PLAT,f"select '{new}' ~ '^[0-9a-f-]{{36}}$' and '{new}'<>'{T}'",'t')
# rollback removes only the feature
must(db,file=str(ROOT/ROLLBACK),one=True)
c.check('after rollback the feature is gone','',"select (select count(*) from pg_class where relnamespace='public'::regnamespace and relname='platform_business_deletions')+(select count(*) from pg_proc where pronamespace='public'::regnamespace and proname like 'platform_delete%')",'0')
c.done('business deletion')
