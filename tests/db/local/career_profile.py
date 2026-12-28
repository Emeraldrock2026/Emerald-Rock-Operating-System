"""Professional profile, skills, project experience, private photos and the Development Pathway, checked in private local PostgreSQL only.
Made-up businesses and people; nothing here connects to the app's database, its stored files or any outside service."""
import pathlib,sys
sys.path.insert(0,str(pathlib.Path(__file__).parent))
from pg import Checks,fresh,must,ROOT
# Isolate this prepared change at its predecessor (0135). The later People migration indexes a career table;
# replaying it before career would fail. Full-current integration is covered by people_p103.py.
MIG=[str(f.relative_to(ROOT)) for f in sorted((ROOT/'drizzle/migrations').glob('*.sql')) if 115 < int(f.name[:4]) < 136]
applied=sorted((ROOT/'drizzle/migrations').glob('*career*.sql'))
FEATURE=str(applied[0].relative_to(ROOT)) if applied else 'docs/career/proposed/career_profile.sql'
ROLLBACK='docs/career/rollback/career_profile_rollback.sql'
FINGER="""select md5(string_agg(x, ';' order by x)) from (
 select 'trg:'||tgrelid::regclass||':'||tgname||':'||tgenabled::text||':'||tgtype::text x from pg_trigger where not tgisinternal
 union all select 'fn:'||p.oid::regprocedure||':'||md5(p.prosrc)||':'||coalesce(p.proacl::text,'') from pg_proc p where p.pronamespace='public'::regnamespace
 union all select 'pol:'||polrelid::regclass||':'||polname||':'||coalesce(pg_get_expr(polqual,polrelid),'')||':'||coalesce(pg_get_expr(polwithcheck,polrelid),'') from pg_policy
 union all select 'tbl:'||c.oid::regclass||':'||c.relrowsecurity::text||':'||coalesce(c.relacl::text,'') from pg_class c where c.relnamespace='public'::regnamespace and c.relkind='r'
 union all select 'col:'||attrelid::regclass||':'||attname||':'||atttypid::regtype||':'||attnotnull::text from pg_attribute a join pg_class c on c.oid=a.attrelid where c.relnamespace='public'::regnamespace and c.relkind='r' and attnum>0 and not attisdropped
 union all select 'con:'||conrelid::regclass||':'||conname||':'||pg_get_constraintdef(oid) from pg_constraint where connamespace='public'::regnamespace) s"""
u=lambda n:f'10000000-0000-0000-0000-0000006c{n:04d}'
OWNER,ANNA,BEN,MGR,RM,OWNER_B,PLAT=[u(i) for i in range(1,8)]
db=fresh('erc_career',*MIG); c=Checks(db)
people=[(OWNER,'owner','owner_admin'),(ANNA,'anna','employee'),(BEN,'ben','employee'),(MGR,'mgr','employee'),(RM,'rm','resource_manager')]
must(db,"insert into auth.users(id,email) values "+",".join(f"('{i}','{n}@zz-cp.test')" for i,n,_ in people)+f",('{OWNER_B}','ownerb@zz-cp.test'),('{PLAT}','plat@zz-cp.test') on conflict do nothing; insert into platform_admins(user_id,email) values('{PLAT}','plat@zz-cp.test') on conflict do nothing;")
A=must(db,"insert into tenants(business_name,display_name,project_prefix) values('ZZ Career A Ltd','ZZ Career A','ZCA') returning id")
B=must(db,"insert into tenants(business_name,display_name,project_prefix) values('ZZ Career B Ltd','ZZ Career B','ZCB') returning id")
must(db,f"""insert into tenant_modules(tenant_id,module_id,enabled) values('{A}','clients_projects',true),('{B}','clients_projects',true),('{A}','resource_planning',true) on conflict (tenant_id,module_id) do update set enabled=true;
insert into tenant_memberships(tenant_id,user_id,email,role,status) values {",".join(f"('{A}','{i}','{n}@zz-cp.test','{r}','active')" for i,n,r in people)},('{B}','{OWNER_B}','ownerb@zz-cp.test','owner_admin','active');
insert into employees(tenant_id,full_name,job_title,user_id) values {",".join(f"('{A}','ZZ {n}','Planner','{i}')" for i,n,_ in people)},('{B}','ZZ ownerb','Director','{OWNER_B}');""")
emp=lambda i,t=A:must(db,f"select id from employees where tenant_id='{t}' and user_id='{i}'")
E={k:emp(v) for k,v in dict(owner=OWNER,anna=ANNA,ben=BEN,mgr=MGR,rm=RM).items()}; EB=emp(OWNER_B,B)
must(db,f"insert into line_managers(tenant_id,employee_id,manager_employee_id) values('{A}','{E['anna']}','{E['mgr']}')")
P1=must(db,f"insert into projects(tenant_id,reference,name,start_date,planned_finish_date,status,sector_code,contract_form) values('{A}','','ZZ Depot','2026-01-05','2027-06-25','active','LOG','NEC4 ECC Option A') returning id")
P2=must(db,f"insert into projects(tenant_id,reference,name,start_date,planned_finish_date,status) values('{A}','','ZZ Hidden','2026-01-05','2026-06-26','active') returning id")
P3=must(db,f"insert into projects(tenant_id,reference,name,start_date,planned_finish_date,status) values('{A}','','ZZ Future','2030-01-07','2030-06-28','active') returning id")
PB=must(db,f"insert into projects(tenant_id,reference,name,start_date,planned_finish_date,status) values('{B}','','ZZ Other','2026-01-05','2026-06-26','active') returning id")
must(db,f"insert into project_team(tenant_id,project_id,employee_id,project_role) values('{A}','{P1}','{E['anna']}','member'),('{A}','{P3}','{E['anna']}','member'),('{A}','{P2}','{E['ben']}','member')")
must(db,"insert into storage.buckets(id,name) values('employee-photos','employee-photos') on conflict do nothing")
before=must(db,FINGER); audit0=must(db,"select count(*) from audit_log")
must(db,file=str(ROOT/FEATURE),one=True)
c.check('the change adds seven tables, six functions and three stored-file rules, and nothing else','',
 "select (select count(*) from pg_class where relnamespace='public'::regnamespace and relkind='r' and relname in ('employee_career_profiles','employee_employment_history','employee_memberships','employee_skills','employee_project_experience','pathway_levels','employee_pathway_levels'))||'|'||(select count(*) from pg_proc where pronamespace='public'::regnamespace and proname in ('employee_skill_rated_by','employee_on_project','employee_experience_guard','employee_profile_projects','skills_matrix','employee_photo_access'))||'|'||(select count(*) from pg_policies where schemaname='storage' and policyname like '%profile photos')",'7|6|3')
c.check('every new table has row rules switched on','',"select count(*) from pg_class where relnamespace='public'::regnamespace and relname in ('employee_career_profiles','employee_employment_history','employee_memberships','employee_skills','employee_project_experience','pathway_levels','employee_pathway_levels') and relrowsecurity",'7')
c.check('signed-out visitors can use none of the new tables or functions','',"select count(*) from (select has_table_privilege('anon','public.'||t,'select') x from unnest(array['employee_career_profiles','employee_employment_history','employee_memberships','employee_skills','employee_project_experience','pathway_levels','employee_pathway_levels']) t union all select has_function_privilege('anon',p.oid,'execute') from pg_proc p where p.pronamespace='public'::regnamespace and p.proname in ('employee_on_project','employee_profile_projects','skills_matrix','employee_photo_access')) s where x",'0')
# ---- professional profile
prof=lambda t,e,title='Senior Planner': f"insert into employee_career_profiles(tenant_id,employee_id,professional_title,summary,years_experience) values('{t}','{e}','{title}','ZZ summary',12) returning 'saved'"
c.check('a person saves their own professional profile',ANNA,prof(A,E['anna']),'saved')
c.check('an Owner/Admin can save one for a person',OWNER,prof(A,E['ben']),'saved')
c.check("a person cannot write a colleague's profile",BEN,prof(A,E['mgr']),'err:row-level security')
c.check("a Resource Manager cannot write someone else's",RM,prof(A,E['mgr']),'err:row-level security')
c.check("another business's Owner/Admin cannot write here",OWNER_B,prof(A,E['mgr']),'err:row-level security')
c.check("nor by naming their own business with this person",OWNER_B,prof(B,E['mgr']),'err:')
c.check('a platform administrator with no membership cannot write',PLAT,prof(A,E['mgr']),'err:row-level security')
c.check('signed-out visitors cannot write','anon',prof(A,E['mgr']),'err:permission denied')
readp="select count(*) from employee_career_profiles"
c.check('the person reads only their own profile',ANNA,readp,'1')
c.check('the Owner/Admin reads both',OWNER,readp,'2')
c.check("a line manager cannot read a report's profile rows",MGR,readp,'0')
c.check('a Resource Manager reads none',RM,readp,'0')
c.check("another business's Owner/Admin reads none",OWNER_B,readp,'0')
c.check('a platform administrator reads none',PLAT,readp,'0')
c.check('a person edits their own, and the version moves on',ANNA,f"update employee_career_profiles set summary='ZZ new' where employee_id='{E['anna']}' returning version",'2')
c.check("a colleague's edit changes nothing",BEN,f"update employee_career_profiles set summary='ZZ hack' where employee_id='{E['anna']}' returning 1",'')
c.check('a profile cannot be moved to another person',OWNER,f"update employee_career_profiles set employee_id='{E['mgr']}' where employee_id='{E['anna']}'",'err:HR_IMMUTABLE')
c.check('years of experience must be sensible',ANNA,f"update employee_career_profiles set years_experience=120 where employee_id='{E['anna']}'",'err:')
c.check('a profile cannot be deleted by a signed-in person',ANNA,"delete from employee_career_profiles",'err:permission denied')
# ---- private photo
ph=lambda t,e,n='00000000-0000-4000-8000-0000000000a1': f"{t}/{e}/{n}.jpg"
put=lambda name: f"insert into storage.objects(bucket_id,name) values('employee-photos','{name}') returning 'stored'"
c.check('a person stores a photo in their own folder',ANNA,put(ph(A,E['anna'])),'stored')
c.check('an Owner/Admin can store one for a person',OWNER,put(ph(A,E['ben'])),'stored')
c.check("a person cannot store into a colleague's folder",BEN,put(ph(A,E['anna'],'00000000-0000-4000-8000-0000000000a2')),'err:row-level security')
c.check("another business's Owner/Admin cannot",OWNER_B,put(ph(A,E['anna'],'00000000-0000-4000-8000-0000000000a3')),'err:row-level security')
c.check('a file type other than .jpg is refused',ANNA,put(ph(A,E['anna']).replace('.jpg','.svg')),'err:row-level security')
c.check('a path outside the person folder is refused',ANNA,put(f"{A}/photo.jpg"),'err:row-level security')
c.check('a person in one business cannot use a folder named for another business',ANNA,put(ph(B,E['anna'])),'err:row-level security')
seen="select count(*) from storage.objects where bucket_id='employee-photos'"
c.check('the person sees only their own photo',ANNA,seen,'1')
c.check('the Owner/Admin sees both',OWNER,seen,'2')
c.check('a line manager sees none',MGR,seen,'0'); c.check('a Resource Manager sees none',RM,seen,'0')
c.check("another business's Owner/Admin sees none",OWNER_B,seen,'0'); c.check('a platform administrator sees none',PLAT,seen,'0')
c.check('the photo rule answers false, never unknown, for nonsense','',"select public.employee_photo_access(null)::text||public.employee_photo_access('x')::text",'falsefalse')
c.check('the profile accepts only a path in that person\'s folder',ANNA,f"update employee_career_profiles set photo_path='{ph(A,E['anna'])}' where employee_id='{E['anna']}' returning 'ok'",'ok')
c.check("and refuses someone else's path",ANNA,f"update employee_career_profiles set photo_path='{ph(A,E['ben'])}' where employee_id='{E['anna']}'",'err:')
c.check("a colleague cannot remove the photo",BEN,f"delete from storage.objects where name='{ph(A,E['anna'])}' returning 1",'')
c.check('the person removes their own photo',ANNA,f"delete from storage.objects where name='{ph(A,E['anna'])}' returning 'gone'",'gone')
# ---- history and memberships
c.check('a person adds employment history',ANNA,f"insert into employee_employment_history(tenant_id,employee_id,employer,role,started_on,ended_on) values('{A}','{E['anna']}','ZZ Builder Ltd','Planner','2015-09-01','2019-03-31') returning 'saved'",'saved')
c.check('an end before the start is refused',ANNA,f"insert into employee_employment_history(tenant_id,employee_id,employer,started_on,ended_on) values('{A}','{E['anna']}','ZZ X','2019-01-01','2018-01-01')",'err:')
c.check('an empty employer is refused',ANNA,f"insert into employee_employment_history(tenant_id,employee_id,employer) values('{A}','{E['anna']}','  ')",'err:')
c.check('a person adds a membership with postnominals and renewal',ANNA,f"insert into employee_memberships(tenant_id,employee_id,body,grade,postnominals,renewal_on) values('{A}','{E['anna']}','ZZ Institute','Member','MZZI','2027-06-30') returning 'saved'",'saved')
for tbl in ('employee_employment_history','employee_memberships'):
    c.check(f'{tbl}: a colleague reads none',BEN,f"select count(*) from {tbl}",'0')
    c.check(f'{tbl}: another business reads none',OWNER_B,f"select count(*) from {tbl}",'0')
    c.check(f'{tbl}: a colleague cannot add for the person',BEN,f"insert into {tbl}(tenant_id,employee_id,{'employer' if 'history' in tbl else 'body'}) values('{A}','{E['anna']}','ZZ hack')",'err:row-level security')
    c.check(f'{tbl}: a colleague cannot remove',BEN,f"delete from {tbl} returning 1",'')
c.check('the person removes their own history entry',ANNA,"delete from employee_employment_history returning 'gone'",'gone')
# ---- skills
sk=lambda e,name,level,cat='software': f"insert into employee_skills(tenant_id,employee_id,category,name,level,rated_by) values('{A}','{e}','{cat}','{name}',{level},'admin') returning rated_by"
c.check('a person rates a software skill; it is recorded as self-rated whatever the screen sends',ANNA,sk(E['anna'],'Primavera P6',4),'self')
c.check('a custom professional skill with no rating is kept as not rated',ANNA,sk(E['anna'],'Delay analysis','null','professional'),'self')
c.check('the same skill cannot be listed twice, ignoring capitals and spaces',ANNA,sk(E['anna'],' primavera p6 ',2),'err:employee_skills_one_per_name')
c.check('a level outside 1 to 5 is refused',ANNA,sk(E['anna'],'TILOS',6),'err:')
c.check('an unknown category is refused',ANNA,sk(E['anna'],'TILOS',3,'other'),'err:')
c.check('an Owner/Admin rating is recorded as theirs, not self-rated',OWNER,sk(E['ben'],'Asta Powerproject',5),'admin')
c.check('when an Owner/Admin changes a level the source changes too',OWNER,f"update employee_skills set level=3 where employee_id='{E['anna']}' and name='Primavera P6' returning rated_by",'admin')
c.check('renaming without changing the level keeps who rated it',ANNA,f"update employee_skills set name='Oracle Primavera P6' where employee_id='{E['anna']}' and level=3 returning rated_by",'admin')
c.check('the person re-rating makes it self-rated again',ANNA,f"update employee_skills set level=4 where employee_id='{E['anna']}' and level=3 returning rated_by",'self')
c.check("a colleague cannot rate someone else",BEN,sk(E['anna'],'Excel',5),'err:row-level security')
c.check("a line manager cannot rate a report",MGR,sk(E['anna'],'Excel',5),'err:row-level security')
c.check('a skill cannot be moved to another person',OWNER,f"update employee_skills set employee_id='{E['mgr']}' where employee_id='{E['anna']}'",'err:HR_IMMUTABLE')
mx=lambda: "select (m->>'scope')||'|'||(m->>'can_edit')||'|'||jsonb_array_length(m->'people')||'|'||jsonb_array_length(m->'skills') from (select skills_matrix('%s') m) s"
c.check('the matrix gives an Owner/Admin every active person and all ratings',OWNER,mx()%A,'all|true|5|3')
c.check("a line manager gets only the direct report's ratings, read-only",MGR,mx()%A,'reports|false|1|2')
c.check('ratings in the matrix carry level and who rated',MGR,f"select string_agg((s->>'name')||':'||coalesce(s->>'level','none')||':'||(s->>'rated_by'), ',' order by s->>'name') from jsonb_array_elements(skills_matrix('{A}')->'skills') s",'Delay analysis:none:self,Oracle Primavera P6:4:self')
c.check('a person who manages nobody gets nobody',BEN,mx()%A,'none|false|0|0')
c.check('a Resource Manager gets nobody',RM,mx()%A,'none|false|0|0')
c.check("another business's Owner/Admin is refused",OWNER_B,mx()%A,'err:NOT_AUTHORISED')
c.check('and sees none of these ratings in their own matrix',OWNER_B,mx()%B,'all|true|1|0')
c.check('a platform administrator is refused',PLAT,mx()%A,'err:NOT_AUTHORISED')
c.check('signed-out visitors are refused','anon',mx()%A,'err:permission denied')
c.check('the existing training matrix still answers as before',OWNER,f"select training_matrix('{A}')->>'scope'",'all')
c.check('the person removes a skill',ANNA,"delete from employee_skills where name='Delay analysis' returning 'gone'",'gone')
# ---- project experience
lp=lambda t,e: f"select coalesce(string_agg((p->>'name')||':'||(p->>'contract_form')||':'||coalesce(p->>'sector_code','')||':'||(p->>'ongoing'), ',' order by p->>'name'),'(none)') from jsonb_array_elements(employee_profile_projects('{t}','{e}')) p"
c.check('linked projects: only started projects the person is on, with contract form, never future work as experience',ANNA,lp(A,E['anna']),'ZZ Depot:NEC4 ECC Option A::true')
c.check('the Owner/Admin gets the same list for that person',OWNER,lp(A,E['anna']),'ZZ Depot:NEC4 ECC Option A::true')
c.check('the list carries no money or contact fields',ANNA,f"select string_agg(k, ',' order by k) from (select jsonb_object_keys(p) k from jsonb_array_elements(employee_profile_projects('{A}','{E['anna']}')) p) s",'client,contract_form,first_on,last_on,name,ongoing,project_id,reference,sector_code')
c.check("a colleague cannot list someone else's projects",BEN,lp(A,E['anna']),'err:NOT_AUTHORISED')
c.check("a line manager cannot either",MGR,lp(A,E['anna']),'err:NOT_AUTHORISED')
c.check("another business's Owner/Admin cannot",OWNER_B,lp(A,E['anna']),'err:NOT_AUTHORISED')
xp=lambda e,project,name='',extra='': f"insert into employee_project_experience(tenant_id,employee_id,project_id,name,contract_type,role,responsibilities{',value_gbp' if extra else ''}) values('{A}','{e}',{project},'{name}','NEC4 ECC Option B','Lead Planner','ZZ did the work'{extra}) returning 'saved'"
c.check('a person adds a historic entry with a contract type and value',ANNA,xp(E['anna'],'null','ZZ Old Hospital',',25000000'),'saved')
c.check('a historic entry needs a name',ANNA,xp(E['anna'],'null','  '),'err:')
c.check('a person adds their contribution to a linked project',ANNA,xp(E['anna'],f"'{P1}'"),'saved')
c.check('the same linked project cannot be added twice',ANNA,xp(E['anna'],f"'{P1}'"),'err:employee_project_experience_one_per_project')
c.check('a project the person is not on cannot be linked',ANNA,xp(E['anna'],f"'{P2}'"),'err:row-level security')
c.check("another business's project cannot be linked",ANNA,xp(E['anna'],f"'{PB}'"),'err:')
c.check('an Owner/Admin cannot link a project the person is not on either',OWNER,xp(E['anna'],f"'{P2}'"),'err:row-level security')
c.check('an entry cannot be pointed at a different project afterwards',ANNA,f"update employee_project_experience set project_id='{P3}' where project_id='{P1}'",'err:EXPERIENCE_LINK_FIXED')
c.check('editing a contribution never changes the project itself',ANNA,f"update employee_project_experience set contract_type='JCT Design and Build', sector='ZZ sector' where project_id='{P1}'; select contract_form||'|'||coalesce(sector_code,'') from projects where id='{P1}'",'NEC4 ECC Option A|')
c.check('a negative value is refused',ANNA,"update employee_project_experience set value_gbp=-1",'err:')
c.check('a colleague reads none of it',BEN,"select count(*) from employee_project_experience",'0')
c.check('the Owner/Admin reads both entries',OWNER,"select count(*) from employee_project_experience",'2')
c.check("another business reads none",OWNER_B,"select count(*) from employee_project_experience",'0')
c.check('the person removes a historic entry',ANNA,"delete from employee_project_experience where project_id is null returning 'gone'",'gone')
# ---- Development Pathway
lv=lambda t,name,pos: f"insert into pathway_levels(tenant_id,name,role_summary,responsibilities,position) values('{t}','{name}','ZZ role','ZZ duties',{pos}) returning id"
c.check('no levels exist until someone defines them','',"select count(*) from pathway_levels",'0')
L1=c.run(OWNER,lv(A,'ZZ Level One',1)); L2=c.run(OWNER,lv(A,'ZZ Level Two',2)); LB=c.run(OWNER_B,lv(B,'ZZ B Level',1))
c.check('an Owner/Admin creates levels','',f"select count(*) from pathway_levels where id in ('{L1}','{L2}','{LB}')",'3')
c.check('an employee cannot create a level',ANNA,lv(A,'ZZ Mine',3),'err:row-level security')
c.check('a Resource Manager cannot create a level',RM,lv(A,'ZZ Mine',3),'err:row-level security')
c.check("another business's Owner/Admin cannot create one here",OWNER_B,lv(A,'ZZ Theirs',3),'err:row-level security')
c.check('a platform administrator cannot create one',PLAT,lv(A,'ZZ Plat',3),'err:row-level security')
c.check('two levels cannot share a name',OWNER,lv(A,' zz level one ',9),'err:pathway_levels_one_per_name')
c.check('every active member of the business reads its levels',ANNA,"select count(*) from pathway_levels",'2')
c.check("and never another business's",OWNER_B,"select string_agg(name, ',') from pathway_levels",'ZZ B Level')
c.check('a platform administrator reads none',PLAT,"select count(*) from pathway_levels",'0')
c.check('an employee cannot edit or reorder a level',ANNA,f"update pathway_levels set position=9 where id='{L1}' returning 1",'')
c.check('an Owner/Admin reorders and edits a level',OWNER,f"update pathway_levels set position=3, responsibilities='ZZ more' where id='{L1}' returning position",'3')
asg=lambda e,l,t=A: f"insert into employee_pathway_levels(tenant_id,employee_id,level_id) values('{t}','{e}','{l}') returning 'assigned'"
c.check('an Owner/Admin assigns a current level',OWNER,asg(E['anna'],L2),'assigned')
c.check('a person cannot assign themselves a level',BEN,asg(E['ben'],L2),'err:row-level security')
c.check('a person cannot change their own level',ANNA,f"update employee_pathway_levels set level_id='{L1}' where employee_id='{E['anna']}' returning 1",'')
c.check('a line manager cannot assign or read a report\'s level',MGR,"select count(*) from employee_pathway_levels",'0')
c.check("a level from another business cannot be assigned",OWNER,asg(E['ben'],LB),'err:')
c.check('the person sees their own level',ANNA,"select count(*) from employee_pathway_levels",'1')
c.check('a colleague does not',BEN,"select count(*) from employee_pathway_levels",'0')
c.check('a level in use cannot be removed',OWNER,f"delete from pathway_levels where id='{L2}'",'err:')
c.check('an unused level can be removed',OWNER,f"delete from pathway_levels where id='{L1}' returning 'gone'",'gone')
c.check('assigning a level changes nobody\'s access role','',f"select string_agg(role::text, ',' order by email) from tenant_memberships where tenant_id='{A}'",'employee,employee,employee,owner_admin,resource_manager')
# ---- nothing leaks into history, and the rest still works
c.check('none of this is written to the history log','',"select count(*) from audit_log",audit0)
c.check('the existing CV source still answers and is unchanged in shape',ANNA,f"select string_agg(k, ',' order by k) from jsonb_object_keys(employee_cv_source('{A}','{E['anna']}')) k",'person,project_history,projects,training')
c.check('a brand-new business starts with nothing and can still be created',PLAT,"insert into tenants(business_name,display_name,project_prefix) values('ZZ Fresh Ltd','ZZ Fresh','ZZF') returning status",'active')
must(db,f"update tenants set status='suspended' where id='{A}'")
c.check('permanent deletion of a business still works with all of this saved',PLAT,f"select (platform_delete_business('{A}','ZZ Career A')->>'rows')::int > 0",'t')
c.check('and removes only that business\'s career records','',"select (select count(*) from employee_career_profiles)+(select count(*) from employee_skills)+(select count(*) from employee_project_experience)+(select count(*) from employee_pathway_levels)||'|'||(select count(*) from pathway_levels)",'0|1')
must(db,file=str(ROOT/ROLLBACK),one=True)
c.check('after rollback the database structure is exactly as before the change','',FINGER,before)
c.done('career profile')
