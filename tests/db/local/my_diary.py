"""My Diary (planned hours, private time blocks, first OS sign-in) and what managers may see, checked in private local PostgreSQL only.
Made-up businesses and people; nothing here connects to the app's database or any outside service."""
import pathlib,sys,time,json
sys.path.insert(0,str(pathlib.Path(__file__).parent))
from pg import Checks,fresh,must,ROOT
MIG=[str(f.relative_to(ROOT)) for f in sorted((ROOT/'drizzle/migrations').glob('*.sql')) if int(f.name[:4])>115 and 'my_diary' not in f.name]
applied=sorted((ROOT/'drizzle/migrations').glob('*my_diary*.sql'))
FEATURE=str(applied[0].relative_to(ROOT)) if applied else 'docs/diary/proposed/my_diary.sql'
ROLLBACK='docs/diary/rollback/my_diary_rollback.sql'
FINGER="""select md5(string_agg(x, ';' order by x)) from (
 select 'trg:'||tgrelid::regclass||':'||tgname||':'||tgenabled::text||':'||tgtype::text x from pg_trigger where not tgisinternal
 union all select 'fn:'||p.oid::regprocedure||':'||md5(p.prosrc)||':'||coalesce(p.proacl::text,'') from pg_proc p where p.pronamespace='public'::regnamespace
 union all select 'pol:'||polrelid::regclass||':'||polname||':'||coalesce(pg_get_expr(polqual,polrelid),'')||':'||coalesce(pg_get_expr(polwithcheck,polrelid),'') from pg_policy
 union all select 'tbl:'||c.oid::regclass||':'||c.relrowsecurity::text||':'||coalesce(c.relacl::text,'') from pg_class c where c.relnamespace='public'::regnamespace and c.relkind='r'
 union all select 'col:'||attrelid::regclass||':'||attname||':'||atttypid::regtype||':'||attnotnull::text from pg_attribute a join pg_class c on c.oid=a.attrelid where c.relnamespace='public'::regnamespace and c.relkind='r' and attnum>0 and not attisdropped
 union all select 'con:'||conrelid::regclass||':'||conname||':'||pg_get_constraintdef(oid) from pg_constraint where connamespace='public'::regnamespace) s"""
u=lambda n:f'10000000-0000-0000-0000-0000008d{n:04d}'
OWNER,RM,LM,ANNA,BEN,NOPERSON,OWNER_B,PLAT,OTHER_LM=[u(i) for i in range(1,10)]
db=fresh('erc_my_diary',*MIG); c=Checks(db)
people=[(OWNER,'owner','owner_admin'),(RM,'rm','resource_manager'),(LM,'lm','employee'),(ANNA,'anna','employee'),(BEN,'ben','employee'),(OTHER_LM,'otherlm','employee')]
allu=people+[(NOPERSON,'noperson','employee'),(OWNER_B,'ownerb','owner_admin'),(PLAT,'plat','')]
must(db,"insert into auth.users(id,email) values "+",".join(f"('{i}','{n}@zz-os.test')" for i,n,_ in allu)+f" on conflict do nothing; insert into platform_admins(user_id,email) values('{PLAT}','plat@zz-os.test') on conflict do nothing")
A=must(db,"insert into tenants(business_name,display_name,project_prefix) values('ZZ Diary A Ltd','ZZ Diary A','ZDA') returning id")
B=must(db,"insert into tenants(business_name,display_name,project_prefix) values('ZZ Diary B Ltd','ZZ Diary B','ZDB') returning id")
must(db,f"""insert into tenant_memberships(tenant_id,user_id,email,role,status) values {",".join(f"('{A}','{i}','{n}@zz-os.test','{r}','active')" for i,n,r in people)},
 ('{A}','{NOPERSON}','noperson@zz-os.test','employee','active'),('{B}','{OWNER_B}','ownerb@zz-os.test','owner_admin','active'),('{B}','{ANNA}','anna@zz-os.test','employee','active');
insert into employees(tenant_id,full_name,job_title,user_id) values {",".join(f"('{A}','ZZ {n.title()}','Planner','{i}')" for i,n,_ in people)},('{B}','ZZ Ownerb','Director','{OWNER_B}'),('{B}','ZZ Anna B','Planner','{ANNA}');""")
emp=lambda i,t=A:must(db,f"select id from employees where tenant_id='{t}' and user_id='{i}'")
E={k:emp(v) for k,v in dict(owner=OWNER,rm=RM,lm=LM,anna=ANNA,ben=BEN,otherlm=OTHER_LM).items()}; EB=emp(OWNER_B,B); EAB=emp(ANNA,B)
must(db,f"insert into line_managers(tenant_id,employee_id,manager_employee_id,approve_leave,approve_timesheets) values('{A}','{E['anna']}','{E['lm']}',false,false),('{A}','{E['ben']}','{E['otherlm']}',true,true)")
must(db,f"insert into diary_whereabouts(tenant_id,employee_id,day,place,detail) values('{A}','{E['anna']}','2027-03-01','client_office','ZZ Leeds'),('{A}','{E['ben']}','2027-03-01','remote','')")
must(db,f"insert into diary_entries(tenant_id,employee_id,author_id,entry_date,title,body) values('{A}','{E['anna']}','{ANNA}','2027-03-01','ZZ secret note','ZZ private words')")
before=must(db,FINGER); audit0=must(db,"select count(*) from audit_log")
must(db,file=str(ROOT/FEATURE),one=True)
NAMES="(diary_day_plans|diary_blocks|os_sign_ins|diary_block_guard|record_os_sign_in|diary_team_days)"
T="('diary_day_plans','diary_blocks','os_sign_ins')"
c.check('the change adds three tables, three functions, nine access rules and seven triggers, and nothing else','',
 f"select (select count(*) from pg_class where relnamespace='public'::regnamespace and relkind='r' and relname in {T})||'/'||(select count(*) from pg_proc where pronamespace='public'::regnamespace and proname in ('diary_block_guard','record_os_sign_in','diary_team_days'))||'/'||(select count(*) from pg_policy where polrelid::regclass::text in {T})||'/'||(select count(*) from pg_trigger where not tgisinternal and tgrelid::regclass::text in {T})",'3/3/9/7')
c.check('every new table has row rules switched on','',f"select count(*) from pg_class where relnamespace='public'::regnamespace and relname in {T} and relrowsecurity",'3')
c.check('signed-out visitors hold no rights on the new tables or functions','',"select count(*) from (select has_table_privilege('anon','public.'||t,'select') x from unnest(array['diary_day_plans','diary_blocks','os_sign_ins']) t union all select has_function_privilege('anon',f,'execute') from unnest(array['public.record_os_sign_in()','public.diary_team_days(uuid,date,date)']) f) s where x",'0')
c.check('signed-in people cannot write sign-in times directly','',"select has_table_privilege('authenticated','public.os_sign_ins','insert')::text||has_table_privilege('authenticated','public.os_sign_ins','update')::text||has_table_privilege('authenticated','public.os_sign_ins','delete')::text",'falsefalsefalse')
c.check('every existing rule, table and function is untouched','',FINGER.replace(") s",f") s where x !~ '{NAMES}'"),before)

# ---- planned working hours
plan=lambda e,day,start=480,ls=720,lm=60,t=A:f"insert into diary_day_plans(tenant_id,employee_id,day,working,start_min,lunch_start_min,lunch_minutes) values('{t}','{e}','{day}',true,{start},{ls},{lm}) returning start_min+480+lunch_minutes"
off=lambda e,day,t=A:f"insert into diary_day_plans(tenant_id,employee_id,day,working) values('{t}','{e}','{day}',false) returning working"
c.check('a person saves 08:00 with lunch 12:00-13:00; the finish works out at 17:00',ANNA,plan(E['anna'],'2027-03-01'),'1020')
c.check('07:00 start is allowed',ANNA,plan(E['anna'],'2027-03-02',420,720,60),'960')
c.check('09:00 start with a one-hour lunch finishes exactly at 18:00',ANNA,plan(E['anna'],'2027-03-03',540,750,60),'1080')
c.check('07:30 with a two-hour lunch is allowed',ANNA,plan(E['anna'],'2027-03-04',450,720,120),'1050')
c.check('a start before 07:00 is refused',ANNA,plan(E['anna'],'2027-03-05',390,720,60),'err:diary_day_plans_hours')
c.check('a start after 09:00 is refused',ANNA,plan(E['anna'],'2027-03-05',570,750,60),'err:diary_day_plans_hours')
c.check('a start off the half hour is refused',ANNA,plan(E['anna'],'2027-03-05',495,720,60),'err:diary_day_plans_hours')
c.check('a lunch shorter than an hour is refused',ANNA,plan(E['anna'],'2027-03-05',480,720,30),'err:diary_day_plans_hours')
c.check('a lunch that pushes the finish past 18:00 is refused',ANNA,plan(E['anna'],'2027-03-05',540,750,90),'err:diary_day_plans_hours')
c.check('a lunch that starts with the day is refused',ANNA,plan(E['anna'],'2027-03-05',480,480,60),'err:diary_day_plans_hours')
c.check('a lunch that ends the day is refused',ANNA,plan(E['anna'],'2027-03-05',480,960,60),'err:diary_day_plans_hours')
c.check('a lunch off the half hour is refused',ANNA,plan(E['anna'],'2027-03-05',480,725,60),'err:diary_day_plans_hours')
c.check('a working day without times is refused',ANNA,f"insert into diary_day_plans(tenant_id,employee_id,day,working) values('{A}','{E['anna']}','2027-03-05',true)",'err:diary_day_plans_hours')
c.check('a non-working day is saved without times',ANNA,off(E['anna'],'2027-03-05'),'f')
c.check('a non-working day cannot carry times',ANNA,f"update diary_day_plans set start_min=480 where day='2027-03-05'",'err:diary_day_plans_hours')
c.check('one row per person per day',ANNA,plan(E['anna'],'2027-03-01'),'err:duplicate key')
c.check('the person changes their own day',ANNA,"update diary_day_plans set start_min=510, lunch_start_min=750 where day='2027-03-01' returning version",'2')
c.check('a changed day is still checked',ANNA,"update diary_day_plans set lunch_minutes=120, start_min=540 where day='2027-03-01'",'err:diary_day_plans_hours')
c.check('nobody can save hours for someone else',BEN,plan(E['anna'],'2027-03-08'),'err:row-level security')
c.check('an Owner/Admin cannot save hours for someone else',OWNER,plan(E['anna'],'2027-03-08'),'err:row-level security')
c.check("another business's owner cannot",OWNER_B,plan(E['anna'],'2027-03-08'),'err:row-level security')
c.check('a member with no person record cannot',NOPERSON,plan(E['anna'],'2027-03-08'),'err:row-level security')
c.check('signed-out visitors cannot','anon',plan(E['anna'],'2027-03-08'),'err:permission denied')
c.check('the table itself shows a person only their own hours',ANNA,"select count(*) from diary_day_plans",'5')
c.check('… a colleague none',BEN,"select count(*) from diary_day_plans",'0')
c.check('… an Owner/Admin none directly (they read through the team view)',OWNER,"select count(*) from diary_day_plans",'0')
c.check("a manager's edit of someone's hours changes nothing",OWNER,"update diary_day_plans set start_min=420 returning 1",'')
c.check("nor their removal",RM,"delete from diary_day_plans returning 1",'')
c.check('hours cannot be moved to another person',ANNA,f"update diary_day_plans set employee_id='{E['ben']}' where day='2027-03-02'",'err:')
c.check('the person clears a day',ANNA,"delete from diary_day_plans where day='2027-03-04' returning 1",'1')
c.check('the same person keeps separate hours in another business',ANNA,plan(EAB,'2027-03-01',540,750,60,B),'1080')

# ---- private time blocks
blk=lambda e,day,s,en,title='ZZ write report',who=None,t=A:f"insert into diary_blocks(tenant_id,employee_id,day,start_min,end_min,title,note{',author_id' if who else ''}) values('{t}','{e}','{day}',{s},{en},'{title}','ZZ block note'{chr(44)+chr(39)+who+chr(39) if who else ''}) returning end_min-start_min"
c.check('a person adds a private block over three half-hours',ANNA,blk(E['anna'],'2027-03-01',540,630),'90')
c.check('the first slot of the day, 07:00',ANNA,blk(E['anna'],'2027-03-01',420,450,'ZZ early'),'30')
c.check('the last slot of the day, ending 18:00',ANNA,blk(E['anna'],'2027-03-01',1050,1080,'ZZ late'),'30')
c.check('before 07:00 is refused',ANNA,blk(E['anna'],'2027-03-01',390,420),'err:diary_blocks_slots')
c.check('after 18:00 is refused',ANNA,blk(E['anna'],'2027-03-01',1080,1110),'err:diary_blocks_slots')
c.check('off the half hour is refused',ANNA,blk(E['anna'],'2027-03-01',700,730),'err:diary_blocks_slots')
c.check('an end before the start is refused',ANNA,blk(E['anna'],'2027-03-01',720,690),'err:diary_blocks_slots')
c.check('an empty title is refused',ANNA,blk(E['anna'],'2027-03-01',660,690,'   '),'err:')
c.check('a block over one already there is refused',ANNA,blk(E['anna'],'2027-03-01',600,660),'err:DIARY_OVERLAP')
c.check('a block that touches the end of another is fine',ANNA,blk(E['anna'],'2027-03-01',630,660,'ZZ next'),'30')
c.check('moving a block onto another is refused',ANNA,"update diary_blocks set start_min=540, end_min=570 where title='ZZ next'",'err:DIARY_OVERLAP')
c.check('moving a block to a free time and day works',ANNA,"update diary_blocks set day='2027-03-02', start_min=600, end_min=690 where title='ZZ next' returning version",'2')
c.check('editing a block in place does not clash with itself',ANNA,"update diary_blocks set note='ZZ more' where title='ZZ write report' returning version",'2')
c.check('nobody can add a block to someone else\'s diary',BEN,blk(E['anna'],'2027-03-03',600,630),'err:row-level security')
c.check('nor by naming them as author',BEN,blk(E['anna'],'2027-03-03',600,630,who=ANNA),'err:row-level security')
c.check('an Owner/Admin cannot either',OWNER,blk(E['anna'],'2027-03-03',600,630),'err:row-level security')
for who,label in ((BEN,'a colleague'),(LM,'their line manager'),(RM,'a Resource Manager'),(OWNER,'an Owner/Admin'),(OWNER_B,"another business's owner"),(PLAT,'a platform administrator'),(NOPERSON,'a member with no person record')):
    c.check(f'{label} reads none of the private blocks',who,"select count(*) from diary_blocks",'0')
c.check('signed-out visitors read none','anon',"select count(*) from diary_blocks",'err:permission denied')
c.check('the author reads their own',ANNA,"select count(*) from diary_blocks",'4')
c.check("a manager's edit changes nothing",OWNER,"update diary_blocks set title='ZZ hack' returning 1",'')
c.check("a manager's removal removes nothing",OWNER,"delete from diary_blocks returning 1",'')
c.check('a block cannot be moved to another person',ANNA,f"update diary_blocks set employee_id='{E['ben']}' where title='ZZ early'",'err:')
c.check('the author removes a block',ANNA,"delete from diary_blocks where title='ZZ late' returning 1",'1')
c.check('a colleague plans the same time in their own diary',BEN,blk(E['ben'],'2027-03-01',540,630,'ZZ ben task'),'90')

# ---- first OS sign-in
NOW=int(time.time())
def signed(user,ts,method='password',extra=''):
    claims=json.dumps({"sub":user,"role":"authenticated","amr":[{"method":method,"timestamp":ts}]}) if ts is not None else json.dumps({"sub":user,"role":"authenticated"})
    return f"select set_config('request.jwt.claims','{claims}',false) \\gset i_\n{extra}select record_os_sign_in()"
ukday=lambda ts:must(db,f"select (to_timestamp({ts}) at time zone 'Europe/London')::date")
c.check('a fresh sign-in is recorded once for each business the person belongs to',ANNA,signed(ANNA,NOW-600),'2')
c.check('… under the UK date, with the sign-in time itself','',f"select day||'|'||extract(epoch from first_at)::bigint from os_sign_ins where tenant_id='{A}' and employee_id='{E['anna']}'",f"{ukday(NOW-600)}|{NOW-600}")
c.check('asking again (a reload) changes nothing',ANNA,signed(ANNA,NOW-600),'0')
c.check('a later sign-in the same day does not replace the first',ANNA,signed(ANNA,NOW-60),'0')
c.check('… the first time stands','',f"select extract(epoch from first_at)::bigint from os_sign_ins where tenant_id='{A}' and employee_id='{E['anna']}'",str(NOW-600))
c.check('a refreshed session is not a sign-in',BEN,signed(BEN,NOW-30,'token_refresh'),'0')
c.check('a session with no sign-in time records nothing; the current time is never used instead',BEN,signed(BEN,None),'0')
c.check('a sign-in time in the future is ignored',BEN,signed(BEN,NOW+86400),'0')
c.check('a sign-in older than a day is not backfilled',BEN,signed(BEN,NOW-3*86400),'0')
c.check('a made-up time is ignored',BEN,f"select set_config('request.jwt.claims','{{\"sub\":\"{BEN}\",\"amr\":[{{\"method\":\"password\",\"timestamp\":\"yesterday\"}}]}}',false) \\gset i_\nselect record_os_sign_in()",'0')
c.check('nothing was recorded for that person','',f"select count(*) from os_sign_ins where employee_id='{E['ben']}'",'0')
c.check('a member with no person record records nothing',NOPERSON,signed(NOPERSON,NOW-100),'0')
c.check('a platform administrator with no membership records nothing',PLAT,signed(PLAT,NOW-100),'0')
c.check('signed-out visitors cannot ask','anon',"select record_os_sign_in()",'err:permission denied')
c.check('a person cannot type a sign-in time',ANNA,f"insert into os_sign_ins(tenant_id,employee_id,day,first_at) values('{A}','{E['anna']}','2027-01-01',now())",'err:permission denied')
c.check('nor change one',ANNA,"update os_sign_ins set first_at=now()",'err:permission denied')
c.check('nor remove one',ANNA,"delete from os_sign_ins",'err:permission denied')
c.check('a person reads their own first sign-ins',ANNA,"select count(*) from os_sign_ins",'2')
c.check('a colleague reads none from the table',BEN,"select count(*) from os_sign_ins",'0')
c.check('an Owner/Admin reads none from the table (only through the team view)',OWNER,"select count(*) from os_sign_ins",'0')
must(db,f"update tenants set status='suspended' where id='{B}'")
c.check('a suspended business records nothing',OWNER_B,signed(OWNER_B,NOW-100),'0')
must(db,f"update tenants set status='active' where id='{B}'")
SD=ukday(NOW-600)

# ---- what managers may see
team=lambda f='2027-03-01',t='2027-03-07',ten=A:f"diary_team_days('{ten}','{f}','{t}')"
names=lambda who_sql:f"select string_agg(p->>'name',',' order by p->>'name') from jsonb_array_elements(({who_sql})->'people') p"
c.check('an Owner/Admin sees every active person',OWNER,names("select "+team()),'ZZ Anna,ZZ Ben,ZZ Lm,ZZ Otherlm,ZZ Owner,ZZ Rm')
c.check('… and is told the scope is everyone',OWNER,f"select {team()}->>'scope'",'all')
c.check('a Resource Manager sees every active person',RM,f"select jsonb_array_length({team()}->'people')",'6')
c.check('a line manager sees their direct report and themselves only',LM,names("select "+team()),'ZZ Anna,ZZ Lm')
c.check('… and is told the scope is their reports',LM,f"select {team()}->>'scope'",'reports')
c.check('an employee who manages nobody sees only themselves',BEN,names("select "+team()),'ZZ Ben')
c.check('… scope self',BEN,f"select {team()}->>'scope'",'self')
c.check("the line manager sees the report's place, start, lunch and finish inputs",LM,f"select d->>'place'||'|'||(d->>'detail')||'|'||(d->>'start')||'|'||(d->>'lunch_start')||'|'||(d->>'lunch_min') from jsonb_array_elements({team()}->'days') d where d->>'e'='{E['anna']}' and d->>'d'='2027-03-01'",'client_office|ZZ Leeds|510|750|60')
c.check("a non-working day is shown as such",LM,f"select d->>'working' from jsonb_array_elements({team()}->'days') d where d->>'e'='{E['anna']}' and d->>'d'='2027-03-05'",'false')
c.check("the line manager sees the report's first sign-in",LM,f"select extract(epoch from (d->>'sign_in')::timestamptz)::bigint from jsonb_array_elements({team(SD,SD)}->'days') d where d->>'e'='{E['anna']}'",str(NOW-600))
c.check("another line manager sees nothing of someone who is not their report",OTHER_LM,f"select count(*) from jsonb_array_elements({team()}->'days') d where d->>'e'='{E['anna']}'",'0')
c.check('the team view never carries private blocks, notes or titles',OWNER,f"select ({team()})::text ~ '(ZZ write report|ZZ block note|ZZ secret note|ZZ private words|ZZ early)'",'f')
c.check('… only the agreed fields per day',OWNER,f"select string_agg(distinct k,',' order by k) from jsonb_array_elements({team()}->'days') d, jsonb_object_keys(d) k",'d,detail,e,lunch_min,lunch_start,place,sign_in,start,working')
c.check('… and only id and name per person',OWNER,f"select string_agg(distinct k,',' order by k) from jsonb_array_elements({team()}->'people') p, jsonb_object_keys(p) k",'id,name')
must(db,f"delete from line_managers where tenant_id='{A}' and employee_id='{E['anna']}'")
c.check('a line manager who is removed loses the view at once',LM,names("select "+team()),'ZZ Lm')
must(db,f"insert into line_managers(tenant_id,employee_id,manager_employee_id,approve_leave,approve_timesheets) values('{A}','{E['anna']}','{E['lm']}',false,false); update employees set active=false where id='{E['lm']}'")
c.check('an inactive line manager sees nobody',LM,f"select jsonb_array_length({team()}->'people')",'0')
must(db,f"update employees set active=true where id='{E['lm']}'")
c.check("another business's owner is refused",OWNER_B,f"select {team()}",'err:NOT_AUTHORISED')
c.check('a platform administrator with no membership is refused',PLAT,f"select {team()}",'err:NOT_AUTHORISED')
c.check('signed-out visitors are refused','anon',f"select {team()}",'err:permission denied')
c.check('a member with no person record sees nobody',NOPERSON,f"select jsonb_array_length({team()}->'people')",'0')
c.check('more than nine weeks is refused',OWNER,f"select {team('2027-01-01','2027-06-01')}",'err:DIARY_RANGE')
c.check('an end before the start is refused',OWNER,f"select {team('2027-03-07','2027-03-01')}",'err:DIARY_RANGE')
c.check('eight weeks is allowed',OWNER,f"select {team('2027-03-01','2027-04-25')}->>'scope'",'all')
c.check("the other business sees only its own people",OWNER_B,names("select "+team(ten=B)),'ZZ Anna B,ZZ Ownerb')
c.check("… and its own hours for the shared person, not the first business's",OWNER_B,f"select d->>'start' from jsonb_array_elements({team(ten=B)}->'days') d where d->>'d'='2027-03-01'",'540')
must(db,f"update tenants set status='suspended' where id='{A}'")
c.check('a suspended business shows nothing',OWNER,f"select {team()}",'err:NOT_AUTHORISED')
must(db,f"update tenants set status='active' where id='{A}'")

# ---- the rest of the app is unaffected
c.check('existing whereabouts rules are unchanged: a line manager still cannot read the table',LM,"select count(*) from diary_whereabouts",'0')
c.check('private notes stay private',OWNER,"select count(*) from diary_entries",'0')
c.check('none of this is written to the history log','',f"select count(*) from audit_log a where to_jsonb(a)::text ~ '(diary_day_plans|diary_blocks|os_sign_ins|ZZ write report|ZZ block note)'",'0')
c.check('no role or access changed','',f"select string_agg(role::text,',' order by email) from tenant_memberships where tenant_id='{A}'",'employee,employee,employee,employee,employee,owner_admin,resource_manager')
must(db,f"update tenants set status='suspended' where id='{A}'")
c.check('permanent deletion of a business still works with all of this saved',PLAT,f"select (platform_delete_business('{A}','ZZ Diary A')->>'rows')::int > 0",'t')
c.check('… and nothing of it is left','',f"select (select count(*) from diary_day_plans where tenant_id='{A}')+(select count(*) from diary_blocks where tenant_id='{A}')+(select count(*) from os_sign_ins where tenant_id='{A}')",'0')
c.check('… while the other business keeps its hours and sign-in','',"select (select count(*) from diary_day_plans)||'/'||(select count(*) from os_sign_ins)",'1/1')
must(db,file=str(ROOT/ROLLBACK),one=True)
c.check('after rollback the database structure is exactly as before the change','',FINGER,before)
c.done('my diary')
