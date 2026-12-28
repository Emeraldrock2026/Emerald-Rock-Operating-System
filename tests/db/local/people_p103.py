"""P1.03: recruitment, the personal to-do list and the offboarding checklist, checked in private local PostgreSQL only.
Made-up businesses and people; nothing here connects to the app's database, its stored files or any outside service."""
import pathlib,sys
sys.path.insert(0,str(pathlib.Path(__file__).parent))
from pg import Checks,fresh,must,ROOT
NAME='people_p103'
MIG=[str(f.relative_to(ROOT)) for f in sorted((ROOT/'drizzle/migrations').glob('*.sql')) if int(f.name[:4])>115 and NAME not in f.name and 'people_tasks_active' not in f.name]
applied=sorted((ROOT/'drizzle/migrations').glob(f'*{NAME}*.sql'))
FEATURE=str(applied[0].relative_to(ROOT)) if applied else f'docs/people/proposed/{NAME}.sql'
ROLLBACK=f'docs/people/rollback/{NAME}_rollback.sql'
FINGER="""select md5(string_agg(x, ';' order by x)) from (
 select 'trg:'||tgrelid::regclass||':'||tgname||':'||tgenabled::text x from pg_trigger where not tgisinternal
 union all select 'fn:'||p.oid::regprocedure||':'||md5(p.prosrc)||':'||coalesce(p.proacl::text,'') from pg_proc p where p.pronamespace='public'::regnamespace
 union all select 'pol:'||polrelid::regclass||':'||polname||':'||coalesce(pg_get_expr(polqual,polrelid),'')||':'||coalesce(pg_get_expr(polwithcheck,polrelid),'') from pg_policy
 union all select 'tbl:'||c.oid::regclass||':'||c.relrowsecurity::text||':'||coalesce(c.relacl::text,'') from pg_class c where c.relnamespace='public'::regnamespace and c.relkind in ('r','i')
 union all select 'col:'||attrelid::regclass||':'||attname||':'||atttypid::regtype||':'||attnotnull::text from pg_attribute a join pg_class c on c.oid=a.attrelid where c.relnamespace='public'::regnamespace and c.relkind='r' and attnum>0 and not attisdropped
 union all select 'con:'||conrelid::regclass||':'||conname||':'||pg_get_constraintdef(oid) from pg_constraint where connamespace='public'::regnamespace) s"""
u=lambda n:f'10000000-0000-0000-0000-0000007d{n:04d}'
OWNER,ANNA,BEN,MGR,RM,OWNER_B,PLAT,GONE=[u(i) for i in range(1,9)]
db=fresh('erc_p103',*MIG); c=Checks(db)
people=[(OWNER,'owner','owner_admin'),(ANNA,'anna','employee'),(BEN,'ben','employee'),(MGR,'mgr','employee'),(RM,'rm','resource_manager'),(GONE,'gone','owner_admin')]
must(db,"insert into auth.users(id,email) values "+",".join(f"('{i}','{n}@zz-p3.test')" for i,n,_ in people)+f",('{OWNER_B}','ownerb@zz-p3.test'),('{PLAT}','plat@zz-p3.test') on conflict do nothing; insert into platform_admins(user_id,email) values('{PLAT}','plat@zz-p3.test') on conflict do nothing;")
A=must(db,"insert into tenants(business_name,display_name,project_prefix) values('ZZ People A Ltd','ZZ People A','ZPA') returning id")
B=must(db,"insert into tenants(business_name,display_name,project_prefix) values('ZZ People B Ltd','ZZ People B','ZPB') returning id")
must(db,f"""insert into tenant_modules(tenant_id,module_id,enabled) values('{A}','clients_projects',true),('{B}','clients_projects',true) on conflict (tenant_id,module_id) do update set enabled=true;
insert into tenant_memberships(tenant_id,user_id,email,role,status) values {",".join(f"('{A}','{i}','{n}@zz-p3.test','{r}','{'suspended' if n=='gone' else 'active'}')" for i,n,r in people)},('{B}','{OWNER_B}','ownerb@zz-p3.test','owner_admin','active');
insert into employees(tenant_id,full_name,job_title,user_id,email) values {",".join(f"('{A}','ZZ {n}','Planner','{i}','{n}@zz-p3.test')" for i,n,_ in people)},('{B}','ZZ ownerb','Director','{OWNER_B}','ownerb@zz-p3.test');""")
emp=lambda i,t=A:must(db,f"select id from employees where tenant_id='{t}' and user_id='{i}'")
E={k:emp(v) for k,v in dict(owner=OWNER,anna=ANNA,ben=BEN,mgr=MGR,rm=RM).items()}; EB=emp(OWNER_B,B)
must(db,f"insert into line_managers(tenant_id,employee_id,manager_employee_id) values('{A}','{E['anna']}','{E['mgr']}')")
P1=must(db,f"insert into projects(tenant_id,reference,name,start_date,planned_finish_date,status) values('{A}','','ZZ Depot','2026-01-05','2027-06-25','active') returning id")
P2=must(db,f"insert into projects(tenant_id,reference,name,start_date,planned_finish_date,status) values('{A}','','ZZ Hidden','2026-01-05','2026-06-26','active') returning id")
PB=must(db,f"insert into projects(tenant_id,reference,name,start_date,planned_finish_date,status) values('{B}','','ZZ Other','2026-01-05','2026-06-26','active') returning id")
must(db,f"insert into project_team(tenant_id,project_id,employee_id,project_role) values('{A}','{P1}','{E['anna']}','member')")
must(db,"insert into storage.buckets(id,name) values('recruitment-files','recruitment-files') on conflict do nothing; grant select,insert,update,delete on storage.objects to anon")
before=must(db,FINGER); audit0=must(db,"select count(*) from audit_log"); members0=must(db,"select md5(string_agg(t::text,'|' order by id)) from tenant_memberships t"); users0=must(db,"select count(*) from auth.users")
must(db,file=str(ROOT/FEATURE),one=True)
active=sorted((ROOT/'drizzle/migrations').glob('*people_tasks_active*.sql'))
ACTIVE=str(active[0].relative_to(ROOT)) if active else 'docs/people/proposed/people_tasks_active.sql'
must(db,file=str(ROOT/ACTIVE),one=True)
NEW="'recruitment_vacancies','recruitment_candidates','recruitment_applications','recruitment_events','personal_tasks','employee_offboarding'"
c.check('six new tables, all with row rules on','',f"select count(*)||'|'||count(*) filter (where relrowsecurity) from pg_class where relnamespace='public'::regnamespace and relkind='r' and relname in ({NEW})",'6|6')
c.check('signed-out visitors hold no right on any new table','',f"select count(*) from unnest(array[{NEW}]) t, unnest(array['select','insert','update','delete']) p where has_table_privilege('anon','public.'||t,p)",'0')
c.check('signed-in people have no direct access to recruitment or offboarding tables','',"select count(*) from unnest(array['recruitment_vacancies','recruitment_candidates','recruitment_applications','recruitment_events','employee_offboarding']) t, unnest(array['select','insert','update','delete']) p where has_table_privilege('authenticated','public.'||t,p)",'0')
c.check('signed-out visitors can run none of the new functions','',"select count(*) from pg_proc p where p.pronamespace='public'::regnamespace and (p.proname like 'recruit%' or p.proname like 'offboarding%') and has_function_privilege('anon',p.oid,'execute')",'0')
# ---- vacancies
vac=lambda t,title='Senior Planning Consultant',extra='': f"select recruitment_vacancy_save('{t}',null,jsonb_build_object('title','{title}','status','open','opens_on','2026-12-01','closes_on','2027-01-31','owner_employee_id','{E['owner']}'{extra}),null)->>'reference'"
c.check('an Owner/Admin creates a vacancy and it takes the first reference',OWNER,vac(A,extra=",'salary_min','45000','salary_max','60000'"),'VAC-0001')
c.check('the next takes the next reference',OWNER,vac(A,'Planning Consultant'),'VAC-0002')
for who,label in ((ANNA,'an employee'),(MGR,'a line manager'),(RM,'a Resource Manager'),(OWNER_B,"another business's Owner/Admin"),(PLAT,'a platform administrator'),(GONE,'a suspended Owner/Admin')):
    c.check(f'{label} cannot create a vacancy',who,vac(A,'ZZ no'),'err:NOT_AUTHORISED')
    c.check(f'{label} cannot read recruitment',who,f"select recruitment_overview('{A}')",'err:NOT_AUTHORISED')
    c.check(f'{label} cannot read the tables directly',who,"select count(*) from recruitment_applications",'err:permission denied')
c.check('signed-out visitors cannot read recruitment','anon',f"select recruitment_overview('{A}')",'err:permission denied')
V1=must(db,f"select id from recruitment_vacancies where reference='VAC-0001'"); V2=must(db,f"select id from recruitment_vacancies where reference='VAC-0002'")
c.check('a duplicate reference is refused',OWNER,f"select recruitment_vacancy_save('{A}',null,jsonb_build_object('title','ZZ dup','reference','vac-0001'),null)",'err:RECRUIT_REFERENCE')
c.check('a closing date before the opening date is refused',OWNER,f"select recruitment_vacancy_save('{A}',null,jsonb_build_object('title','ZZ','opens_on','2027-02-01','closes_on','2027-01-01'),null)",'err:RECRUIT_INVALID')
c.check('a reversed salary range is refused',OWNER,f"select recruitment_vacancy_save('{A}',null,jsonb_build_object('title','ZZ','salary_min','50000','salary_max','40000'),null)",'err:RECRUIT_INVALID')
c.check('an owner from another business is refused',OWNER,f"select recruitment_vacancy_save('{A}',null,jsonb_build_object('title','ZZ','owner_employee_id','{EB}'),null)",'err:RECRUIT_INVALID')
c.check('an impossible date is refused, not stored',OWNER,f"select recruitment_vacancy_save('{A}',null,jsonb_build_object('title','ZZ','opens_on','2027-02-31'),null)",'err:RECRUIT_INVALID')
c.check('editing with a stale version is refused',OWNER,f"select recruitment_vacancy_save('{A}','{V2}',jsonb_build_object('title','ZZ edit','status','open'),7)",'err:RECRUIT_VERSION')
c.check('editing keeps the reference and moves the version on',OWNER,f"select r->>'reference'||'|'||(r->>'version') from recruitment_vacancy_save('{A}','{V2}',jsonb_build_object('title','Planning Consultant','status','on_hold'),1) r",'VAC-0002|2')
c.check('the status change is in the dated history','',f"select from_value||'>'||to_value from recruitment_events where vacancy_id='{V2}' and kind='vacancy_status'",'open>on_hold')
c.check("another business's vacancy id is not found from this one",OWNER_B,f"select recruitment_vacancy_save('{B}','{V1}',jsonb_build_object('title','ZZ steal'),1)",'err:RECRUIT_NOT_FOUND')
# ---- applications and candidates
app=lambda v,name,email,extra='',cand='null': f"select recruitment_application_save('{A}',null,'{v}',{cand},jsonb_build_object('full_name','{name}','email','{email}','applied_on','2026-12-10','source','Referral'{extra}),null)->>'id'"
A1=c.run(OWNER,app(V1,'ZZ Cara Candidate','cara@zz-cand.test',",'notes','ZZ PRIVATE ASSESSMENT strong on NEC4','next_action','Phone screen','next_action_due','2026-12-12','owner_employee_id','"+E['owner']+"'"))
c.check('an Owner/Admin records an application','',f"select stage||'|'||source from recruitment_applications where id='{A1}'",'applied|Referral')
c.check('the same candidate cannot apply twice for the same vacancy',OWNER,app(V1,'ZZ Cara Again','CARA@zz-cand.test'),'err:RECRUIT_DUPLICATE')
A2=c.run(OWNER,app(V2,'ZZ Cara Candidate','cara@zz-cand.test'))
c.check('the same person applying for another vacancy reuses one candidate record','',"select count(*)||'|'||(select count(*) from recruitment_applications) from recruitment_candidates",'1|2')
A3=c.run(OWNER,app(V1,'ZZ Dev Other','dev@zz-cand.test'))
c.check('an employee cannot add an application',ANNA,app(V1,'ZZ X','x@zz-cand.test'),'err:NOT_AUTHORISED')
c.check('a malformed email is refused',OWNER,app(V1,'ZZ X','not-an-email'),'err:RECRUIT_INVALID')
c.check('an application date in the future is refused',OWNER,f"select recruitment_application_save('{A}',null,'{V1}',null,jsonb_build_object('full_name','ZZ X','applied_on','2031-01-01'),null)",'err:RECRUIT_INVALID')
c.check("an application cannot be added to another business's vacancy",OWNER_B,f"select recruitment_application_save('{B}',null,'{V1}',null,jsonb_build_object('full_name','ZZ X','applied_on','2026-12-10'),null)",'err:RECRUIT_NOT_FOUND')
c.check('editing the application updates interview details and the reusable contact',OWNER,f"select recruitment_application_save('{A}','{A1}',null,null,jsonb_build_object('full_name','ZZ Cara Candidate','email','cara@zz-cand.test','phone','07000 000000','applied_on','2026-12-10','interview_on','2026-12-20','interview_feedback','ZZ PRIVATE FEEDBACK','notes','ZZ PRIVATE ASSESSMENT'),1)->>'version'",'2')
c.check('and the phone number is on the one candidate record','',"select phone from recruitment_candidates where email='cara@zz-cand.test'",'07000 000000')
c.check('an edit cannot take another candidate\'s email',OWNER,f"select recruitment_application_save('{A}','{A3}',null,null,jsonb_build_object('full_name','ZZ Dev','email','cara@zz-cand.test','applied_on','2026-12-10'),1)",'err:RECRUIT_CANDIDATE_EMAIL')
# ---- stage moves
mv=lambda a,s,ver,reason='': f"select recruitment_move('{A}','{a}','{s}','{reason}',{ver})->>'stage'"
c.check('Applied to Shortlisted',OWNER,mv(A1,'shortlisted',2),'shortlisted')
c.check('Shortlisted to Interview',OWNER,mv(A1,'interview',3),'interview')
c.check('Interview to Offer',OWNER,mv(A1,'offer',4),'offer')
c.check('a stale version is refused',OWNER,mv(A1,'accepted',2),'err:RECRUIT_VERSION')
c.check('Hired cannot be set by a stage move',OWNER,mv(A1,'hired',5),'err:RECRUIT_STAGE')
c.check('an unknown stage is refused',OWNER,mv(A1,'promoted',5),'err:RECRUIT_STAGE')
c.check('an employee cannot move a stage',ANNA,mv(A1,'accepted',5),'err:NOT_AUTHORISED')
c.check('handover is refused before the offer is accepted',OWNER,f"select recruitment_handover('{A}','{A1}','2027-02-01',false,null,5)",'err:RECRUIT_NOT_ACCEPTED')
c.check('Offer to Accepted',OWNER,mv(A1,'accepted',5),'accepted')
c.check('Unsuccessful needs a reason',OWNER,mv(A3,'unsuccessful',1),'err:RECRUIT_REASON')
c.check('Unsuccessful with a reason is recorded and a retention review date is set',OWNER,mv(A3,'unsuccessful',1,'ZZ less experience'),'unsuccessful')
c.check('six months on, for review only','',f"select outcome_reason||'|'||(retention_review_on=(current_date + interval '6 months')::date) from recruitment_applications where id='{A3}'",'ZZ less experience|true')
c.check('reopening needs a reason',OWNER,mv(A3,'applied',2),'err:RECRUIT_REASON')
c.check('Withdrawn with a reason',OWNER,mv(A2,'withdrawn',1,'ZZ took another role'),'withdrawn')
c.check('every move is in the dated history in order','',f"select string_agg(coalesce(from_value,'-')||'>'||to_value,',' order by at,id) from recruitment_events where application_id='{A1}' and kind in ('application_added','stage')",'->applied,applied>shortlisted,shortlisted>interview,interview>offer,offer>accepted')
c.check('history cannot be edited, even with full database rights','',"update recruitment_events set note='x'",'err:RECRUIT_HISTORY')
c.check('nor deleted','',"delete from recruitment_events",'err:RECRUIT_HISTORY')
# ---- private CV files
cv=lambda t,a,n='00000000-0000-4000-8000-0000000000c1',ext='pdf': f"{t}/{a}/{n}.{ext}"
put=lambda name: f"insert into storage.objects(bucket_id,name) values('recruitment-files','{name}') returning 'stored'"
c.check('an Owner/Admin stores a CV in the application folder',OWNER,put(cv(A,A1)),'stored')
for who,label in ((ANNA,'an employee'),(MGR,'a line manager'),(RM,'a Resource Manager'),(OWNER_B,"another business's Owner/Admin"),(PLAT,'a platform administrator'),(GONE,'a suspended Owner/Admin'),('anon','a signed-out visitor')):
    c.check(f'{label} cannot store a CV',who,put(cv(A,A1,'00000000-0000-4000-8000-0000000000c2')),'err:row-level security')
    c.check(f'{label} cannot see any CV file, even its name',who,"select count(*) from storage.objects where bucket_id='recruitment-files'",'0')
    c.check(f'{label} cannot remove a CV',who,"delete from storage.objects where bucket_id='recruitment-files' returning 1",'')
c.check('a file type other than PDF or Word is refused',OWNER,put(cv(A,A1,ext='exe')),'err:row-level security')
c.check('a folder for an application that does not exist is refused',OWNER,put(cv(A,'00000000-0000-4000-8000-00000000dead')),'err:row-level security')
c.check("an Owner/Admin cannot store into another business's folder",OWNER_B,put(cv(A,A1,'00000000-0000-4000-8000-0000000000c3')),'err:row-level security')
c.check('a CV cannot be registered before it is uploaded',OWNER,f"select recruitment_set_cv('{A}','{A1}','{cv(A,A1,'00000000-0000-4000-8000-0000000000c9')}','cv.pdf',6)",'err:RECRUIT_FILE')
c.check("nor from another application's folder",OWNER,f"select recruitment_set_cv('{A}','{A3}','{cv(A,A1)}','cv.pdf',2)",'err:RECRUIT_FILE')
c.check('the uploaded CV is registered',OWNER,f"select recruitment_set_cv('{A}','{A1}','{cv(A,A1)}','ZZ cara cv.pdf',6)->>'version'",'7')
c.check('the Owner/Admin can see it',OWNER,"select count(*) from storage.objects where bucket_id='recruitment-files'",'1')
c.check('a registered CV cannot be removed from the store',OWNER,"delete from storage.objects where bucket_id='recruitment-files' returning 1",'')
c.check('the file is still there','',"select count(*) from storage.objects where bucket_id='recruitment-files'",'1')
# ---- handover to onboarding
emp0=must(db,f"select count(*) from employees where tenant_id='{A}'")
c.check('an employee cannot hand over',ANNA,f"select recruitment_handover('{A}','{A1}','2027-02-01',true,array[4,8,12],7)",'err:NOT_AUTHORISED')
c.check('a stale version is refused',OWNER,f"select recruitment_handover('{A}','{A1}','2027-02-01',true,array[4,8,12],3)",'err:RECRUIT_VERSION')
c.check('the Owner/Admin hands the accepted candidate to onboarding',OWNER,f"select (r->>'employee_id') is not null and (r->>'plan_id') is not null from recruitment_handover('{A}','{A1}','2027-02-01',true,array[4,8,12],7) r",'t')
HE=must(db,f"select hired_employee_id from recruitment_applications where id='{A1}'")
c.check('one new person with only the name, the role and the email','',f"select full_name||'|'||job_title||'|'||email||'|'||(user_id is null)||'|'||active from employees where id='{HE}'",'ZZ Cara Candidate|Senior Planning Consultant|cara@zz-cand.test|true|true')
c.check('exactly one person and one onboarding plan were added','',f"select (select count(*) from employees where tenant_id='{A}')-{emp0}||'|'||(select count(*) from employee_onboarding_plans where employee_id='{HE}')",'1|1')
c.check('the application is Hired and linked','',f"select stage||'|'||(handed_over_at is not null) from recruitment_applications where id='{A1}'",'hired|true')
c.check('a second handover is refused',OWNER,f"select recruitment_handover('{A}','{A1}','2027-02-01',true,array[4,8,12],8)",'err:RECRUIT_HANDED_OVER')
c.check('and still only one person was added','',f"select (select count(*) from employees where tenant_id='{A}')-{emp0}",'1')
c.check('no login, membership or invitation was created','',f"select (select count(*) from auth.users)={users0} and (select md5(string_agg(t::text,'|' order by id)) from tenant_memberships t)='{members0}'",'t')
c.check('no assessment note or feedback reached any onboarding or people record','',f"select (select count(*) from employees e where e::text like '%ZZ PRIVATE%')+(select count(*) from employee_onboarding_plans p where p::text like '%ZZ PRIVATE%')+(select count(*) from employee_onboarding_tasks t where t::text like '%ZZ PRIVATE%')+(select count(*) from employee_onboarding_events t where t::text like '%ZZ PRIVATE%')",'0')
c.check('a hired application cannot be moved again',OWNER,mv(A1,'offer',8),'err:RECRUIT_STAGE')
A4=c.run(OWNER,app(V2,'ZZ Anna Clone','anna@zz-p3.test'))
c.run(OWNER,mv(A4,'accepted',1))
c.check('a candidate whose email is already a person in People is not handed over twice',OWNER,f"select recruitment_handover('{A}','{A4}','2027-02-01',false,null,2)",'err:RECRUIT_EMPLOYEE_EXISTS')
c.check('nothing in recruitment reached the history log','',f"select count(*) from audit_log a where row_to_json(a)::text like '%ZZ PRIVATE%' or row_to_json(a)::text like '%recruit%' or a.record_table like 'recruit%'",'0')
# ---- archive and retention
c.check('an application without an outcome cannot be archived',OWNER,f"select recruitment_archive('{A}','{A4}',true,2)",'err:RECRUIT_STILL_OPEN')
c.check('a closed application is archived',OWNER,f"select recruitment_archive('{A}','{A3}',true,2)->>'version'",'3')
c.check('an archived application cannot be edited or moved',OWNER,mv(A3,'applied',3,'ZZ reopen'),'err:RECRUIT_ARCHIVED')
c.check('it can be restored',OWNER,f"select recruitment_archive('{A}','{A3}',false,3)->>'version'",'4')
c.check('a vacancy with an open application cannot be archived',OWNER,f"select recruitment_vacancy_archive('{A}','{V2}',true,2)",'err:RECRUIT_STILL_OPEN')
c.check('an open vacancy cannot be archived',OWNER,f"select recruitment_vacancy_archive('{A}','{V1}',true,1)",'err:RECRUIT_STILL_OPEN')
c.run(OWNER,f"select recruitment_vacancy_save('{A}','{V1}',jsonb_build_object('title','Senior Planning Consultant','status','filled'),1)")
c.check('a filled vacancy with every application decided is archived',OWNER,f"select recruitment_vacancy_archive('{A}','{V1}',true,2)->>'version'",'3')
c.check('no application can be added to a filled, archived vacancy',OWNER,app(V1,'ZZ Late','late@zz-cand.test'),'err:RECRUIT_VACANCY_CLOSED')
c.check('the overview returns everything to the Owner/Admin',OWNER,f"select jsonb_array_length(r->'vacancies')||'|'||jsonb_array_length(r->'applications')||'|'||jsonb_array_length(r->'candidates') from recruitment_overview('{A}') r",'2|4|3')
c.check("the other business's Owner/Admin sees an empty recruitment of their own",OWNER_B,f"select jsonb_array_length(r->'vacancies')||'|'||jsonb_array_length(r->'applications') from recruitment_overview('{B}') r",'0|0')
# ---- personal to-do list
task=lambda t,title,extra_cols='',extra_vals='': f"insert into personal_tasks(tenant_id,title{extra_cols}) values('{t}','{title}'{extra_vals}) returning 'saved'"
c.check('a person adds a task',ANNA,task(A,'ZZ ring the client',",due_on,priority",",'2026-12-29','high'"),'saved')
c.check('with a link to a project they are on',ANNA,task(A,'ZZ depot note',",project_id",f",'{P1}'"),'saved')
c.check('a link to a project they cannot open is refused',ANNA,task(A,'ZZ hidden',",project_id",f",'{P2}'"),'err:TASK_PROJECT')
c.check("a link to another business's project is refused",ANNA,task(A,'ZZ other',",project_id",f",'{PB}'"),'err:')
c.check('a task cannot be created for someone else',ANNA,task(A,'ZZ for ben',",user_id",f",'{BEN}'"),'err:row-level security')
c.check('nor in a business the person is not in',ANNA,task(B,'ZZ elsewhere'),'err:row-level security')
c.check('a suspended member cannot add a task',GONE,task(A,'ZZ gone'),'err:row-level security')
c.check('signed-out visitors cannot','anon',task(A,'ZZ anon'),'err:permission denied')
c.check('the Owner/Admin adds their own',OWNER,task(A,'ZZ owner task'),'saved')
seen="select count(*) from personal_tasks"
c.check('the person sees only their own tasks',ANNA,seen,'2')
c.check('the Owner/Admin sees only their own, never an employee\'s',OWNER,seen,'1')
for who,label in ((MGR,"the person's line manager"),(BEN,'a colleague'),(RM,'a Resource Manager'),(OWNER_B,"another business's Owner/Admin"),(PLAT,'a platform administrator'),(GONE,'a suspended member')):
    c.check(f'{label} sees none',who,seen,'0')
    c.check(f"{label} cannot change or remove anyone's task",who,"with u as (update personal_tasks set title='ZZ hack' returning 1), d as (delete from personal_tasks returning 1) select (select count(*) from u)+(select count(*) from d)",'0')
c.check('the person marks a task done and reopens it',ANNA,"with a as (update personal_tasks set done_at=now() where title='ZZ ring the client' returning 1) select count(*) from a",'1')
c.check('a task cannot be handed to another person',ANNA,f"update personal_tasks set user_id='{BEN}' where title='ZZ ring the client'",'err:')
c.check('an over-long title is refused',ANNA,f"update personal_tasks set title=repeat('x',201) where title='ZZ ring the client'",'err:')
must(db,f"delete from project_team where tenant_id='{A}' and project_id='{P1}' and employee_id='{E['anna']}'")
c.check('after project access is withdrawn the task remains but the project cannot be read',ANNA,f"select (select count(*) from personal_tasks where project_id='{P1}')||'|'||(select count(*) from projects where id='{P1}')",'1|0')
c.check('the task can still be edited and completed',ANNA,"update personal_tasks set notes='ZZ done', done_at=now() where title='ZZ depot note' returning 'ok'",'ok')
c.check('but cannot be re-linked to a project that is closed to them',ANNA,f"update personal_tasks set project_id='{P2}' where title='ZZ depot note'",'err:TASK_PROJECT')
c.check('the person removes their own task',ANNA,"delete from personal_tasks where title='ZZ ring the client' returning 'gone'",'gone')
c.check('tasks never reach the history log','',f"select count(*) from audit_log where row_to_json(audit_log)::text like '%ZZ depot note%' or row_to_json(audit_log)::text like '%ZZ owner task%'",'0')
# A deactivated person record loses task access even with an active membership.
must(db,f"update employees set active=false where id='{E['anna']}'")
c.check('a deactivated person sees no tasks despite an active membership',ANNA,seen,'0')
c.check('a deactivated person cannot add a task',ANNA,task(A,'ZZ inactive'),'err:row-level security')
c.check('a deactivated person cannot change or remove existing tasks',ANNA,"with u as (update personal_tasks set notes='ZZ inactive' returning 1), d as (delete from personal_tasks returning 1) select (select count(*) from u)+(select count(*) from d)",'0')
must(db,f"update employees set active=true where id='{E['anna']}'")
c.check('reactivating the person restores only their own remaining task',ANNA,seen,'1')
# ---- offboarding
c.check('an Owner/Admin starts an offboarding checklist',OWNER,f"select (offboarding_start('{A}','{E['ben']}',current_date+30)->>'id') is not null",'t')
OB=must(db,"select id from employee_offboarding")
c.check('a second open checklist for the same person is refused',OWNER,f"select offboarding_start('{A}','{E['ben']}',current_date+30)",'err:OFFBOARD_OPEN')
for who,label in ((BEN,'the leaver'),(MGR,'a line manager'),(RM,'a Resource Manager'),(OWNER_B,"another business's Owner/Admin"),(PLAT,'a platform administrator')):
    c.check(f'{label} cannot read the checklist',who,f"select offboarding_get('{A}','{E['ben']}')",'err:NOT_AUTHORISED')
    c.check(f'{label} cannot tick it',who,f"select offboarding_item('{A}','{OB}','access',true,'',1)",'err:NOT_AUTHORISED')
c.check("another business cannot start one for this business's person",OWNER_B,f"select offboarding_start('{B}','{E['ben']}',current_date+30)",'err:OFFBOARD_INVALID')
c.check('four items: handover, assets, access removal, knowledge transfer',OWNER,f"select string_agg(i->>'key',',' order by n) from jsonb_array_elements(offboarding_get('{A}','{E['ben']}')->'items') with ordinality x(i,n)",'handover,assets,access,knowledge')
c.check('it cannot be completed with items outstanding',OWNER,f"select offboarding_close('{A}','{OB}','completed',1)",'err:OFFBOARD_INCOMPLETE')
for n,k in enumerate(('handover','assets','access','knowledge'),1):
    c.check(f'ticking {k}',OWNER,f"select offboarding_item('{A}','{OB}','{k}',true,'ZZ done',{n})->>'version'",str(n+1))
c.check('ticking access removal changed nobody\'s access or person record','',f"select (select md5(string_agg(t::text,'|' order by id)) from tenant_memberships t)='{members0}' and (select active and user_id='{BEN}' from employees where id='{E['ben']}')",'t')
c.check('the checklist is completed',OWNER,f"select offboarding_close('{A}','{OB}','completed',5)->>'version'",'6')
c.check('a completed checklist cannot be changed',OWNER,f"select offboarding_item('{A}','{OB}','assets',false,'',6)",'err:OFFBOARD_INVALID')
# ---- deletion and rollback
must(db,f"update tenants set status='suspended' where id='{A}'")
c.check('permanent deletion of a business still works with all of this saved',PLAT,f"select (platform_delete_business('{A}','ZZ People A')->>'rows')::int > 0",'t')
c.check("and removes that business's recruitment, tasks and checklists",'',"select (select count(*) from recruitment_vacancies)+(select count(*) from recruitment_candidates)+(select count(*) from recruitment_applications)+(select count(*) from recruitment_events)+(select count(*) from personal_tasks)+(select count(*) from employee_offboarding)",'0')
must(db,file=str(ROOT/ROLLBACK),one=True)
must(db,'drop function public.personal_tasks_access(uuid)')
c.check('after rollback the database structure is exactly as before the change','',FINGER,before)
c.done('people P1.03')
