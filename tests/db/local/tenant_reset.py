"""Proposed full business reset (docs/tenant-reset/proposed/tenant_reset.sql), rehearsed in private local PostgreSQL only.
Made-up businesses and people. Nothing here connects to the app's database, its stored files or any outside service.

Part 1 fills a private copy with varied made-up data by keeping what the existing acceptance files create, runs the reset with
that copy's own business IDs put in place of the reviewed list, and then walks the first-run set-up of a new business.
Part 2 runs the file exactly as written against a private copy whose businesses carry the eight reviewed IDs, and proves each refusal."""
import pathlib,re,sys
sys.path.insert(0,str(pathlib.Path(__file__).parent))
from pg import Checks,fresh,must,psql,ROOT
FILE=ROOT/'docs/tenant-reset/proposed/tenant_reset.sql'; SQL=FILE.read_text()
MIG=['drizzle/migrations/0116_leave_policy_half_days.sql','drizzle/migrations/0117_river_owner_controls.sql','drizzle/migrations/0118_xero_compliance_controls.sql']
LIVE=re.findall(r"^\s+'([0-9a-f-]{36})'",SQL,re.M); assert len(LIVE)==8 and len(set(LIVE))==8, LIVE
DAN,OTHER='10000000-0000-0000-0000-0000000d0001','10000000-0000-0000-0000-0000000d0002'
CLOSURE="""with recursive ref as (select conrelid from pg_constraint where contype='f' and confrelid='public.tenants'::regclass
 union select c.conrelid from pg_constraint c join ref on c.confrelid=ref.conrelid where c.contype='f') select conrelid::regclass::text from ref where conrelid<>'public.tenants'::regclass order by 1"""
FINGER="""select md5(string_agg(x, ';' order by x)) from (
 select 'trg:'||tgrelid::regclass||':'||tgname||':'||tgenabled::text||':'||tgtype::text x from pg_trigger where not tgisinternal
 union all select 'fn:'||p.oid::regprocedure||':'||md5(p.prosrc)||':'||coalesce(p.proacl::text,'') from pg_proc p where p.pronamespace='public'::regnamespace
 union all select 'pol:'||polrelid::regclass||':'||polname||':'||coalesce(pg_get_expr(polqual,polrelid),'')||':'||coalesce(pg_get_expr(polwithcheck,polrelid),'') from pg_policy
 union all select 'tbl:'||c.oid::regclass||':'||c.relrowsecurity::text||':'||coalesce(c.relacl::text,'') from pg_class c where c.relnamespace='public'::regnamespace and c.relkind='r'
 union all select 'con:'||conrelid::regclass||':'||conname||':'||pg_get_constraintdef(oid) from pg_constraint where connamespace='public'::regnamespace) s"""
KEPT="select concat_ws('|',(select count(*) from auth.users),(select count(*) from platform_admins),(select count(*) from modules),(select count(*) from user_preferences),(select count(*) from storage.objects),(select count(*) from storage.buckets))"
def counts(db,tables): return {t:int(must(db,f"select count(*) from {t}")) for t in tables}
def run_reset(db,sql):
    p=pathlib.Path('/tmp/pgt')/f'reset_{db}.sql'; p.write_text(sql); r=psql(db,file=str(p)); return r.returncode,(r.stderr or r.stdout).strip()

# ---------- Part 1: varied made-up data, then the reset, then first-run set-up ----------
db=fresh('erc_reset_rich',*MIG); c=Checks(db); kept=[]
for f in sorted((ROOT/'tests/db').glob('*_acceptance.sql')):
    if f.name.startswith('xero'): continue  # the reset refuses any Xero rows by design, so the rehearsal holds none
    text=f.read_text()
    if "raise exception 'RESULT" in text: text=text.replace("raise exception 'RESULT","raise notice 'RESULT")
    elif re.search(r'^rollback;\s*$',text,re.M): text=re.sub(r'^rollback;\s*$','commit;',text,flags=re.M)
    else: continue
    tmp=pathlib.Path('/tmp/pgt')/('keep_'+f.name); tmp.write_text(text)
    if psql(db,file=str(tmp),one=True).returncode==0: kept.append(f.name)
must(db,f"""insert into auth.users(id,email) values('{DAN}','dan@zz-reset.test'),('{OTHER}','other@zz-reset.test') on conflict do nothing;
insert into platform_admins(user_id,email) values('{DAN}','dan@zz-reset.test') on conflict do nothing;
insert into user_preferences(user_id,appearance) values('{DAN}','dark') on conflict do nothing;
insert into storage.buckets(id,name) values('project-files','project-files'),('tenant-branding','tenant-branding') on conflict do nothing;
insert into storage.objects(bucket_id,name) select 'project-files', id||'/made-up/file.pdf' from tenants;
insert into tenant_memberships(tenant_id,user_id,email,role,status) select id,'{OTHER}','other@zz-reset.test','employee','active' from tenants limit 1;""")
tables=must(db,CLOSURE).split('\n'); ids=must(db,"select id from tenants order by id").split('\n')
before=counts(db,tables+['tenants','project_record_counters']); filled=[t for t in tables if before[t]]
print(f"made-up data kept from {len(kept)} acceptance files: {len(ids)} businesses, {sum(before.values())} rows in {len(filled)} of {len(tables)} business tables")
c.check('152 business tables are linked to a business','',f"select {len(tables)}",'152')
c.check('the rehearsal data is varied (at least 60 tables hold rows)','',f"select {len(filled)}>=60",'t')
c.check('keep-forever records are in the rehearsal','',"select (select count(*) from audit_log)>0 and (select count(*) from budget_adjustments)+(select count(*) from milestone_baselines)+(select count(*) from commission_settings_history)>0",'t')
c.check('keep-forever records still refuse ordinary removal','',"delete from audit_log",'err:')
finger,keptb=must(db,FINGER),must(db,KEPT)
code,out=run_reset(db,SQL)
c.check('the file as written refuses a database with different businesses','',f"select {code}<>0 and position('TENANT_RESET_REFUSED' in $x${out}$x$)>0",'t')
c.check('a refusal changes nothing','',f"select {sum(counts(db,tables+['tenants','project_record_counters']).values())}",str(sum(before.values())))
sub=re.sub(r"array\[\n(?:\s+'[0-9a-f-]{36}',?[^\n]*\n)+\s*\]::uuid\[\]","array["+",".join(f"'{i}'" for i in ids)+"]::uuid[]",SQL); assert sub!=SQL
code,out=run_reset(db,sub); print('reset said:',out[-260:])
c.check('the reset completes on varied data','',f"select {code}",'0')
after=counts(db,tables+['tenants','project_record_counters'])
c.check('every business table, the businesses and the counters are empty','',f"select {sum(after.values())}",'0')
c.check('sign-in accounts, platform admin, modules, preferences and stored files are untouched','',KEPT,keptb)
c.check('schema, functions, policies, grants and every protection are exactly as before','',FINGER,finger)
c.check('keep-forever protection is back on','',f"insert into tenants(id,business_name,display_name,project_prefix) values('00000000-0000-0000-0000-0000000000f1','Probe','Probe','PRB'); delete from audit_log",'err:')
must(db,"select 1")
code,out=run_reset(db,SQL)
# the probe business above is not one of the eight, so the file must refuse again
c.check('the file refuses once any other business exists','',f"select {code}<>0",'t')

# First run on an emptied copy
db1=fresh('erc_reset_first',*MIG); f1=Checks(db1)
must(db1,f"""insert into auth.users(id,email) values('{DAN}','dan@zz-reset.test'),('{OTHER}','other@zz-reset.test');
insert into platform_admins(user_id,email) values('{DAN}','dan@zz-reset.test');
insert into tenants(id,business_name,display_name,project_prefix) select x::uuid,'Old '||n,'Old '||n,'O'||chr(64+n::int)||'X' from unnest(array[{','.join(f"'{i}'" for i in LIVE)}]) with ordinality u(x,n);
insert into tenant_memberships(tenant_id,user_id,email,role,status) values('{LIVE[7]}','{DAN}','dan@zz-reset.test','owner_admin','active'),('{LIVE[0]}','{OTHER}','other@zz-reset.test','owner_admin','active');
insert into storage.buckets(id,name) values('project-files','project-files'); insert into storage.objects(bucket_id,name) values('project-files','{LIVE[1]}/made-up/file.pdf');""")
f1.check('before: the other person sees only their own business',OTHER,"select count(*) from tenants",'1')
fing1=must(db1,FINGER)
# refusals on copies
must('postgres',"drop database if exists erc_reset_x with (force)"); must('postgres',f"create database erc_reset_x template {db1}")
must('erc_reset_x',f"insert into xero_audit_events(tenant_id,action,outcome) values('{LIVE[7]}','assent','OK')")
n0=must('erc_reset_x',"select (select count(*) from tenants)||'|'||(select count(*) from tenant_modules)||'|'||(select count(*) from audit_log)")
code,out=run_reset('erc_reset_x',SQL)
f1.check('refuses when a Xero record exists, leaving its protection alone','',f"select {code}<>0 and position('Xero records are never removed' in $x${out}$x$)>0",'t')
f1.check('that refusal changed nothing','',f"select $x${must('erc_reset_x',"select (select count(*) from tenants)||'|'||(select count(*) from tenant_modules)||'|'||(select count(*) from audit_log)")}$x$",n0)
must('postgres',"drop database if exists erc_reset_y with (force)"); must('postgres',f"create database erc_reset_y template {db1}")
must('erc_reset_y',"alter table tenant_memberships disable trigger user; delete from tenant_memberships where tenant_id=(select id from tenants where id::text like '0000%' limit 1); alter table tenant_memberships enable trigger user")
code,out=run_reset('erc_reset_y',SQL.replace(f"'{LIVE[0]}',","",1))
f1.check('refuses when the reviewed list and the businesses differ by one','',f"select {code}<>0 and position('not exactly the eight' in $x${out}$x$)>0",'t')
# exact file
code,out=run_reset(db1,SQL); print('exact file said:',out[-260:])
f1.check('the file exactly as written completes on the eight reviewed IDs','',f"select {code}",'0')
f1.check('no businesses, memberships or audit rows remain','',"select (select count(*) from tenants)+(select count(*) from tenant_memberships)+(select count(*) from audit_log)+(select count(*) from tenant_modules)",'0')
f1.check('both sign-in accounts and the platform admin remain','',"select (select count(*) from auth.users)||'|'||(select count(*) from platform_admins)",'2|1')
f1.check('stored files are not touched by the SQL','',"select count(*) from storage.objects",'1')
f1.check('schema and protections unchanged','',FINGER,fing1)
code,out=run_reset(db1,SQL)
f1.check('running it again does nothing','',f"select {code}=0 and position('nothing to do' in $x${out}$x$)>0",'t')
f1.check('Dan signs in to no businesses',DAN,"select (select count(*) from tenants)||'|'||(select count(*) from tenant_memberships)",'0|0')
f1.check('Dan is still the platform admin',DAN,"select count(*) from platform_admins where user_id=auth.uid()",'1')
f1.check('the other person sees nothing',OTHER,"select (select count(*) from tenants)||'|'||(select count(*) from tenant_memberships)||'|'||(select count(*) from audit_log)",'0|0|0')
f1.check('the other person cannot create a business',OTHER,"insert into tenants(business_name,display_name,project_prefix) values('Nope','Nope','NOP')",'err:')
f1.check('signed-out visitors cannot create a business','anon',"insert into tenants(business_name,display_name,project_prefix) values('Nope','Nope','NOP')",'err:')
new=f1.run(DAN,"insert into tenants(business_name,display_name,project_prefix) values('Emerald Rock Consultancy','Emerald Rock','ERC') returning id")
f1.check('Dan creates the new business from the admin route',DAN,f"select '{new}' ~ '^[0-9a-f-]{{36}}$'",'t')
f1.check('the new business has a new ID, not an old one','',f"select not ('{new}' = any(array[{','.join(f"'{i}'" for i in LIVE)}]))",'t')
f1.check('it starts active and not a demo','',f"select status||'|'||is_demo from tenants where id='{new}'",'active|false')
f1.check('every module is listed for it','',f"select (select count(*) from tenant_modules where tenant_id='{new}')=(select count(*) from modules where kind is distinct from 'project') or (select count(*) from tenant_modules where tenant_id='{new}')=(select count(*) from modules)",'t')
print('new business defaults:',must(db1,f"select string_agg(t||'='||n, ', ' order by t) from (select c.relname t,(xpath('/row/n/text()',query_to_xml(format('select count(*) n from public.%I where tenant_id=%L',c.relname,'{new}'),false,true,'')))[1]::text::int n from pg_class c join pg_attribute a on a.attrelid=c.oid and a.attname='tenant_id' where c.relnamespace='public'::regnamespace and c.relkind='r') s where n>0"))
print('modules switched on at creation:',must(db1,f"select coalesce(string_agg(module_id, ', ' order by module_id),'none') from tenant_modules where tenant_id='{new}' and enabled"))
f1.check('Dan adds himself as Owner/Admin',DAN,f"select add_member_invitation('{new}','dan@zz-reset.test','owner_admin') is not null",'t')
f1.run(DAN,"select activate_my_memberships()")
f1.check('Dan is an active Owner/Admin of the new business',DAN,f"select role||'|'||status from tenant_memberships where tenant_id='{new}' and user_id=auth.uid()",'owner_admin|active')
f1.check('the other person still sees nothing of it',OTHER,f"select (select count(*) from tenants)||'|'||(select count(*) from tenant_memberships)||'|'||(select count(*) from tenant_modules)",'0|0|0')
f1.check('the new business writes its own audit trail','',f"select count(*)>0 from audit_log where tenant_id='{new}'",'t')
f1.check('project numbering starts unconfirmed for the new business','',f"select count(*) from project_numbering_settings where tenant_id='{new}'",'ok')
f1.failed+=c.failed; f1.passed+=c.passed
f1.done('tenant reset rehearsal')
