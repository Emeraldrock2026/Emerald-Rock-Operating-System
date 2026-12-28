"""Plan: saved programmes, templates and the proposal appendix, checked in private local PostgreSQL only.
Made-up businesses, people, projects and enquiries; nothing here connects to the app's database or to any outside service."""
import pathlib,sys
sys.path.insert(0,str(pathlib.Path(__file__).parent))
from pg import Checks,fresh,must,ROOT
applied=sorted((ROOT/'drizzle/migrations').glob('*plan_programmes*.sql'))
MIG=[str(f.relative_to(ROOT)) for f in sorted((ROOT/'drizzle/migrations').glob('*.sql')) if int(f.name[:4])>115 and 'plan_programmes' not in f.name and 'plan_proposal_snapshot' not in f.name]
FEATURE=str(applied[0].relative_to(ROOT)) if applied else 'docs/plan/proposed/plan_programmes.sql'
ROLLBACK='docs/plan/rollback/plan_programmes_rollback.sql'
FINGER="""select md5(string_agg(x, ';' order by x)) from (
 select 'trg:'||tgrelid::regclass||':'||tgname||':'||tgenabled::text||':'||tgtype::text x from pg_trigger where not tgisinternal
 union all select 'fn:'||p.oid::regprocedure||':'||md5(p.prosrc)||':'||coalesce((select string_agg(a::text,',' order by a::text) from unnest(p.proacl) a),'') from pg_proc p where p.pronamespace='public'::regnamespace
 union all select 'pol:'||polrelid::regclass||':'||polname||':'||coalesce(pg_get_expr(polqual,polrelid),'')||':'||coalesce(pg_get_expr(polwithcheck,polrelid),'') from pg_policy
 union all select 'tbl:'||c.oid::regclass||':'||c.relrowsecurity::text||':'||coalesce(c.relacl::text,'') from pg_class c where c.relnamespace='public'::regnamespace and c.relkind='r'
 union all select 'col:'||attrelid::regclass||':'||attname||':'||atttypid::regtype||':'||attnotnull::text from pg_attribute a join pg_class c on c.oid=a.attrelid where c.relnamespace='public'::regnamespace and c.relkind='r' and a.attnum>0 and not a.attisdropped
 union all select 'con:'||conrelid::regclass||':'||conname||':'||pg_get_constraintdef(oid) from pg_constraint where connamespace='public'::regnamespace) s"""
u=lambda n:f'10000000-0000-0000-0000-0000009a{n:04d}'
OWNER,ADMIN2,RM,MEMBER,OUTSIDE,OWNER_B,SUSP=[u(i) for i in range(1,8)]
db=fresh('erc_plan',*MIG); c=Checks(db)
people=[(OWNER,'owner','owner_admin','active'),(ADMIN2,'admin2','owner_admin','active'),(RM,'rm','resource_manager','active'),(MEMBER,'member','employee','active'),(OUTSIDE,'outside','employee','active'),(SUSP,'susp','employee','suspended')]
must(db,"insert into auth.users(id,email) values "+",".join(f"('{i}','{n}@zz-plan.test')" for i,n,_,_ in people)+f",('{OWNER_B}','ownerb@zz-plan.test') on conflict do nothing")
A=must(db,"insert into tenants(business_name,display_name,project_prefix) values('ZZ Plan A Ltd','ZZ Plan A','ZPA') returning id")
B=must(db,"insert into tenants(business_name,display_name,project_prefix) values('ZZ Plan B Ltd','ZZ Plan B','ZPB') returning id")
must(db,f"""insert into tenant_modules(tenant_id,module_id,enabled) values('{A}','clients_projects',true),('{A}','commercial',true),('{B}','clients_projects',true),('{B}','commercial',true) on conflict (tenant_id,module_id) do update set enabled=true;
insert into tenant_memberships(tenant_id,user_id,email,role,status) values {",".join(f"('{A}','{i}','{n}@zz-plan.test','{r}','{s}')" for i,n,r,s in people)},('{B}','{OWNER_B}','ownerb@zz-plan.test','owner_admin','active');
insert into employees(tenant_id,full_name,user_id) values {",".join(f"('{A}','ZZ {n}','{i}')" for i,n,_,_ in people)},('{B}','ZZ ownerb','{OWNER_B}');""")
CA=must(db,f"insert into clients(tenant_id,name) values('{A}','ZZ Client A') returning id"); CB=must(db,f"insert into clients(tenant_id,name) values('{B}','ZZ Client B') returning id")
PA=must(db,f"insert into projects(tenant_id,reference,name,client_id,start_date,planned_finish_date) values('{A}','','ZZ Project A','{CA}','2027-01-04','2027-03-26') returning id")
PB=must(db,f"insert into projects(tenant_id,reference,name,client_id,start_date,planned_finish_date) values('{B}','','ZZ Project B','{CB}','2027-01-04','2027-03-26') returning id")
emp=lambda i:f"(select id from employees where tenant_id='{A}' and user_id='{i}')"
must(db,f"insert into project_team(tenant_id,project_id,employee_id,project_role) values('{A}','{PA}',{emp(MEMBER)},'member')")
opp=lambda t,cl,title,stage='pricing': must(db,f"insert into opportunities(tenant_id,request_id,client_id,title,scope,stage,next_action,close_reason) values('{t}',gen_random_uuid(),'{cl}','{title}','ZZ scope','{stage}','','') returning id")
OA=opp(A,CA,'ZZ Enquiry A'); OA2=opp(A,CA,'ZZ Enquiry A2'); OB=opp(B,CB,'ZZ Enquiry B')
before=must(db,FINGER); rows_before=must(db,"select (select count(*) from audit_log)||'|'||(select count(*) from opportunities)||'|'||(select count(*) from projects)")
must(db,file=str(ROOT/FEATURE),one=True)
c.check('the change adds three tables and nothing else changes shape','',"select string_agg(tablename,',' order by tablename) from pg_tables where schemaname='public' and tablename like 'plan\\_%'",'plan_appendix_issues,plan_programmes,plan_proposal_appendices')
c.check('every new table has row security on and no write grant for signed-in people','',"select string_agg(c.relname||':'||c.relrowsecurity||':'||(select count(*) from information_schema.role_table_grants g where g.table_name=c.relname and g.grantee='authenticated' and g.privilege_type<>'SELECT'),',' order by c.relname) from pg_class c where c.relnamespace='public'::regnamespace and c.relname like 'plan\\_%' and c.relkind='r'",'plan_appendix_issues:true:0,plan_programmes:true:0,plan_proposal_appendices:true:0')
c.check('signed-out visitors can run none of the functions','',"select count(*) from pg_proc p where p.pronamespace='public'::regnamespace and p.proname like 'plan\\_%' and has_function_privilege('anon',p.oid,'execute')",'0')
c.check('the internal helpers are not callable by signed-in people','',"select string_agg(p.proname,',' order by p.proname) from pg_proc p where p.pronamespace='public'::regnamespace and p.proname like 'plan\\_%' and not has_function_privilege('authenticated',p.oid,'execute')",'plan_appendix_issue_locked,plan_check_links,plan_content_ok,plan_locked,plan_note')
c.check('existing rows are untouched','',"select (select count(*) from audit_log)||'|'||(select count(*) from opportunities)||'|'||(select count(*) from projects)",rows_before)
CONTENT='{"v":1,"title":"ZZ Programme","activities":[{"id":"a","name":"ZZ activity","kind":"task","level":0,"start":"2027-01-04","duration":5,"responsibility":"ZZ","colour":"#08765E","preds":[]}]}'
rid=lambda n:f'20000000-0000-0000-0000-0000000{n:05d}'
create=lambda t,n,kind='programme',proj='null',op='null',title='ZZ Programme',content=CONTENT: f"select plan_create('{t}','{rid(n)}','{kind}','{title}','A',{proj if proj=='null' else repr(proj)},{op if op=='null' else repr(op)},$j${content}$j$::jsonb)"
# who may create
P1=c.run(MEMBER,create(A,1)); c.check('an employee creates an independent programme',MEMBER,f"select count(*) from plan_programmes where id='{P1}'",'1')
c.check('the same request never creates a second programme',MEMBER,create(A,1),P1)
c.check('and there is still one row','',f"select count(*) from plan_programmes where tenant_id='{A}'",'1')
c.check('a suspended member cannot create',SUSP,create(A,2),'err:NOT_AUTHORISED')
c.check("another business's Owner/Admin cannot create here",OWNER_B,create(A,3),'err:NOT_AUTHORISED')
c.check('signed-out visitors cannot create','anon',create(A,4),'err:permission denied')
c.check('nobody can insert a row directly',OWNER,f"insert into plan_programmes(tenant_id,request_id,title,content,created_by,updated_by) values('{A}',gen_random_uuid(),'x','{{}}','{OWNER}','{OWNER}')",'err:permission denied')
c.check('or change one directly',MEMBER,f"update plan_programmes set title='x' where id='{P1}'",'err:permission denied')
c.check('or delete one directly',OWNER,f"delete from plan_programmes where id='{P1}'",'err:permission denied')
c.check('an oversized document is refused',MEMBER,create(A,5,content='{"activities":['+','.join(['{"id":"x"}']*1001)+']}'),'err:PLAN_TOO_LARGE')
c.check('a document without an activity list is refused',MEMBER,create(A,6,content='{"v":1}'),'err:PLAN_TOO_LARGE')
c.check('a blank title is refused',MEMBER,create(A,7,title='   '),'err:')
# who may read
read=lambda p:f"select count(*) from plan_programmes where id='{p}'"
c.check('its author reads it',MEMBER,read(P1),'1'); c.check('an Owner/Admin reads it',OWNER,read(P1),'1')
c.check('a Resource Manager who did not write it does not',RM,read(P1),'0'); c.check('another employee does not',OUTSIDE,read(P1),'0')
c.check("another business's Owner/Admin does not",OWNER_B,read(P1),'0'); c.check('a suspended member does not',SUSP,read(P1),'0'); c.check('signed-out visitors cannot','anon',read(P1),'err:permission denied')
# project links
c.check('a person cannot tie a programme to a project they cannot see',OUTSIDE,create(A,10,proj=PA),'err:PLAN_LINK_REFUSED')
c.check("nor to another business's project",OWNER,create(A,11,proj=PB),'err:PLAN_LINK_REFUSED')
c.check("nor by naming the other business",OWNER,create(B,12,proj=PB),'err:NOT_AUTHORISED')
P2=c.run(MEMBER,create(A,13,proj=PA)); c.check('a team member ties a programme to their project',MEMBER,f"select project_id from plan_programmes where id='{P2}'",PA)
c.check('a Resource Manager who is not on the project cannot read the project programme',RM,read(P2),'0')
must(db,f"insert into project_team(tenant_id,project_id,employee_id,project_role) values('{A}','{PA}',{emp(RM)},'member')")
c.check('once on the project team, they can read it',RM,read(P2),'1')
c.check('someone not on the project cannot',OUTSIDE,read(P2),'0')
c.check('a reader who is not the author cannot change it',RM,f"select plan_save('{A}','{P2}',1,'x','A',$j${CONTENT}$j$::jsonb)",'err:NOT_AUTHORISED')
c.check('someone who cannot see it is told it is not available',OUTSIDE,f"select plan_save('{A}','{P2}',1,'x','A',$j${CONTENT}$j$::jsonb)",'err:PLAN_NOT_FOUND')
# saving
c.check('the author saves, and the version moves on',MEMBER,f"select plan_save('{A}','{P1}',1,'ZZ Programme v2','B',$j${CONTENT}$j$::jsonb)",'2')
c.check('a save from an older copy is refused',MEMBER,f"select plan_save('{A}','{P1}',1,'stale','B',$j${CONTENT}$j$::jsonb)",'err:STALE_RECORD')
c.check('nothing was overwritten','',f"select title||'|'||revision||'|'||version from plan_programmes where id='{P1}'",'ZZ Programme v2|B|2')
c.check('an Owner/Admin may save it too',OWNER,f"select plan_save('{A}','{P1}',2,'ZZ Programme v3','B',$j${CONTENT}$j$::jsonb)",'3')
c.check("another business cannot save it, even naming its own business",OWNER_B,f"select plan_save('{B}','{P1}',3,'x','B',$j${CONTENT}$j$::jsonb)",'err:PLAN_NOT_FOUND')
c.check('a bad revision label is refused',MEMBER,f"select plan_save('{A}','{P1}',3,'x','<b>',$j${CONTENT}$j$::jsonb)",'err:')
c.check('rename moves the version on',MEMBER,f"select plan_rename('{A}','{P1}',3,'ZZ Renamed')",'4')
c.check('archive, then a save is refused until restored',MEMBER,f"select plan_archive('{A}','{P1}',4,true); select plan_save('{A}','{P1}',5,'x','B',$j${CONTENT}$j$::jsonb)",'err:PLAN_ARCHIVED')
c.check('restore',MEMBER,f"select plan_archive('{A}','{P1}',5,false)",'6')
c.check('the history records who created, renamed and archived, without the document','',f"select string_agg(new_values->>'event',',' order by id)||'|'||bool_and(actor_id='{MEMBER}' and not new_values ? 'content') from audit_log where record_table='plan_programmes' and record_id='{P1}'",'plan_created,plan_renamed,plan_archived,plan_restored|true')
# templates
T1=c.run(MEMBER,create(A,20,kind='template',title='ZZ Template'))
c.check('a template is shared with every member who may use Plan',OUTSIDE,read(T1),'1')
c.check('but not with another business',OWNER_B,read(T1),'0')
c.check('only its author or an Owner/Admin changes it',OUTSIDE,f"select plan_rename('{A}','{T1}',1,'x')",'err:NOT_AUTHORISED')
c.check('a template cannot be tied to a project',MEMBER,create(A,21,kind='template',proj=PA),'err:PLAN_TEMPLATE_LINK')
c.check('nor later',MEMBER,f"select plan_link('{A}','{T1}',1,'{PA}',null)",'err:PLAN_TEMPLATE_LINK')
# proposal links: pipeline rule (Owner/Admin with Commercial)
c.check('an employee cannot tie a programme to an enquiry',MEMBER,f"select plan_link('{A}','{P1}',6,null,'{OA}')",'err:PLAN_LINK_REFUSED')
c.check('a Resource Manager cannot either',RM,create(A,30,op=OA),'err:PLAN_LINK_REFUSED')
c.check("an Owner/Admin cannot tie one to another business's enquiry",OWNER,create(A,31,op=OB),'err:PLAN_LINK_REFUSED')
P3=c.run(OWNER,create(A,32,proj=PA,op=OA)); c.check('an Owner/Admin ties a programme to a project and an enquiry',OWNER,f"select project_id||'|'||opportunity_id from plan_programmes where id='{P3}'",f'{PA}|{OA}')
c.check('the other Owner/Admin reads it',ADMIN2,read(P3),'1')
c.check('a team member of the project does not: the pipeline rule wins',MEMBER,read(P3),'0')
c.check('nor a Resource Manager',RM,read(P3),'0')
c.check('an Owner/Admin ties the employee\'s programme to an enquiry; its author then loses sight of it',OWNER,f"select plan_link('{A}','{P1}',6,null,'{OA2}')",'7')
c.check('(author cannot read)',MEMBER,read(P1),'0'); c.check('(author cannot save)',MEMBER,f"select plan_save('{A}','{P1}',7,'x','B',$j${CONTENT}$j$::jsonb)",'err:PLAN_NOT_FOUND')
c.check('untying gives it back',OWNER,f"select plan_link('{A}','{P1}',7,null,null)",'8'); c.check('(author reads again)',MEMBER,read(P1),'1')
# appendix
path=lambda o,n,t=A:f"{t}/{o}/30000000-0000-0000-0000-{n:012d}.pdf"
SHA='a'*64; SHA2='b'*64
store=lambda p,owner:must(db,f"insert into storage.objects(bucket_id,name,owner,owner_id) values('proposals','{p}','{owner}','{owner}')")
attach=lambda prog,ver,p,sha=SHA,t=A:f"select plan_attach_appendix('{t}','{prog}',{ver},'{p}','{sha}',24000,1,'A4')->>'replaced_path'"
store(path(OA,1),OWNER)
c.check('an employee cannot attach an appendix',MEMBER,attach(P3,1,path(OA,1)),'err:NOT_AUTHORISED')
c.check('a programme not tied to a proposal cannot be attached',OWNER,attach(P1,8,path(OA,1)),'err:PLAN_NOT_LINKED')
c.check('a file that was never stored is refused',OWNER,attach(P3,1,path(OA,2)),'err:PLAN_APPENDIX_FILE')
c.check("a file under another enquiry's folder is refused",OWNER,attach(P3,1,path(OA2,1)),'err:PLAN_APPENDIX_FILE')
store(path(OA,3),ADMIN2)
c.check("a file stored by someone else is refused",OWNER,attach(P3,1,path(OA,3)),'err:PLAN_APPENDIX_FILE')
c.check('a PDF built from an older saved version is refused',OWNER,attach(P3,0,path(OA,1)),'err:STALE_RECORD')
c.check('the Owner/Admin attaches the stored PDF of the saved programme',OWNER,attach(P3,1,path(OA,1)),'')
c.check('it is recorded once with what it was built from','',f"select programme_title||'|'||programme_revision||'|'||programme_version||'|'||pages||'|'||page_size from plan_proposal_appendices where opportunity_id='{OA}'",'ZZ Programme|A|1|1|A4')
c.check('employees and managers cannot see the attachment',RM,f"select count(*) from plan_proposal_appendices",'0')
c.check("another business cannot",OWNER_B,f"select count(*) from plan_proposal_appendices",'0')
c.check('nobody can write the attachment directly',OWNER,f"update plan_proposal_appendices set pages=2",'err:permission denied')
c.check('an attached programme cannot be moved to another proposal',OWNER,f"select plan_link('{A}','{P3}',1,'{PA}','{OA2}')",'err:PLAN_ATTACHED')
store(path(OA,4),OWNER)
c.check('attaching again replaces it and reports the old file',OWNER,attach(P3,1,path(OA,4),SHA2),path(OA,1))
c.check('still one attachment per enquiry','',f"select count(*)||'|'||min(sha256) from plan_proposal_appendices where opportunity_id='{OA}'",f'1|{SHA2}')
# issue record against a final copy
rev=lambda o,who,age='0 minutes',no=1:must(db,f"insert into opportunity_proposal_revisions(tenant_id,opportunity_id,revision_no,revision_code,snapshot,basis,storage_path,sha256,size_bytes,request_id,finalised_at,finalised_by) values('{A}','{o}',{no},chr(64+{no}),'{{}}','{{}}','{A}/{o}/'||gen_random_uuid()||'.pdf','{'c'*64}',50000,gen_random_uuid(),now()-interval '{age}','{who}') returning id")
R1=rev(OA,OWNER)
issue=lambda o,r,sha=SHA2:f"select count(*) from (select plan_record_appendix_issue('{A}','{o}','{r}','{sha}')) x"
c.check('the record is refused if the attachment changed while the copy was made',OWNER,issue(OA,R1,SHA),'err:PLAN_APPENDIX_ISSUE')
c.check('someone who did not make the final copy cannot record it',ADMIN2,issue(OA,R1),'err:PLAN_APPENDIX_ISSUE')
c.check('an employee cannot',MEMBER,issue(OA,R1),'err:NOT_AUTHORISED')
c.check('the person who made the final copy records what it carried',OWNER,issue(OA,R1),'1')
c.check('recording again changes nothing',OWNER,issue(OA,R1),'1')
c.check('one record per final copy','',f"select count(*)||'|'||min(programme_revision)||'|'||min(sha256) from plan_appendix_issues where revision_id='{R1}'",f'1|A|{SHA2}')
R_OLD=rev(OA,OWNER,'2 hours',2)
c.check('an older final copy cannot be given an appendix afterwards',OWNER,issue(OA,R_OLD),'err:PLAN_APPENDIX_ISSUE')
c.check('the issued record cannot be changed, even by the database owner','',f"update plan_appendix_issues set pages=9 where revision_id='{R1}'",'err:PLAN_APPENDIX_ISSUED')
c.check('or removed','',f"delete from plan_appendix_issues where revision_id='{R1}'",'err:PLAN_APPENDIX_ISSUED')
c.check('removing the attachment returns its file and leaves the issued record',OWNER,f"select plan_remove_appendix('{A}','{OA}')",path(OA,4))
c.check('(issued record kept, attachment gone)','',f"select (select count(*) from plan_appendix_issues)||'|'||(select count(*) from plan_proposal_appendices)",'1|0')
c.check('removing when nothing is attached does nothing',OWNER,f"select coalesce(plan_remove_appendix('{A}','{OA}'),'none')",'none')
c.check('an employee cannot remove',MEMBER,f"select plan_remove_appendix('{A}','{OA}')",'err:NOT_AUTHORISED')
must(db,f"update opportunities set stage='lost' where id='{OA2}'")
P4=c.run(OWNER,create(A,40,op=OA2)); store(path(OA2,9),OWNER)
c.check('nothing can be attached to a closed enquiry',OWNER,attach(P4,1,path(OA2,9)),'err:PROPOSAL_CLOSED')
c.check('the commercial history records attach, replace, issue and remove','',f"select string_agg(new_values->>'event',',' order by id) from audit_log where record_table in ('plan_proposal_appendices','plan_appendix_issues')",'plan_appendix_attached,plan_appendix_attached,plan_appendix_issued,plan_appendix_removed')
# module switch
must(db,f"update tenant_modules set enabled=false where tenant_id='{A}' and module_id<>'clients_projects'; update tenant_modules set enabled=false where tenant_id='{A}' and module_id='clients_projects'")
c.check('with Clients & Projects switched off nobody reads programmes',OWNER,f"select count(*) from plan_programmes",'0')
c.check('or creates them',OWNER,create(A,50),'err:NOT_AUTHORISED')
must(db,f"update tenant_modules set enabled=true where tenant_id='{A}' and module_id='clients_projects'; update tenant_modules set enabled=true where tenant_id='{A}' and module_id='commercial'")
# rollback restores the schema exactly; re-apply works
must(db,f"alter table plan_appendix_issues disable trigger plan_appendix_issues_locked")
must(db,file=str(ROOT/ROLLBACK),one=True)
c.check('the rollback removes everything it added and nothing else','',FINGER,before)
must(db,file=str(ROOT/FEATURE),one=True)
c.check('it can be applied again','',"select count(*) from pg_tables where schemaname='public' and tablename like 'plan\\_%'",'3')
# deleting a whole business (platform administrator only) still works when it holds programmes, an attachment and an issued record
PLAT=u(9); must(db,f"insert into auth.users(id,email) values('{PLAT}','plat@zz-plan.test'); insert into platform_admins(user_id,email) values('{PLAT}','plat@zz-plan.test') on conflict do nothing")
P5=c.run(OWNER,create(A,60,op=OA)); store(path(OA,60),OWNER); c.run(OWNER,attach(P5,1,path(OA,60)))
R2=rev(OA,OWNER,'0 minutes',3); c.run(OWNER,issue(OA,R2,SHA))
c.check('(fixture: programme, attachment and issued record exist)','',f"select (select count(*) from plan_programmes where tenant_id='{A}')>0 and (select count(*) from plan_proposal_appendices where tenant_id='{A}')=1 and (select count(*) from plan_appendix_issues where tenant_id='{A}')=1",'t')
must(db,f"update tenants set status='suspended' where id='{A}'")
out=c.run(PLAT,f"select platform_delete_business('{A}','ZZ Plan A')")
c.check('the business and all its Plan rows are removed together','',f"select (select count(*) from plan_programmes where tenant_id='{A}')||'|'||(select count(*) from plan_proposal_appendices where tenant_id='{A}')||'|'||(select count(*) from plan_appendix_issues where tenant_id='{A}')||'|'||(select count(*) from tenants where id='{A}')||'|'||$x${out[:60]}$x$",'0|0|0|0|'+out[:60])
c.check('the keep-forever guard on issued records is back on afterwards','',"select tgenabled from pg_trigger where tgname='plan_appendix_issues_locked'",'O')
c.done('plan programmes')
