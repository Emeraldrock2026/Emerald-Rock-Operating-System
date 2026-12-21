-- Director-controlled project access (migrations 0100, 0101): only Owner/Admins see every project, create projects and decide project teams; everyone else,
-- managers included, sees a project only while on its team; bookings never give access; time and expenses only on assigned projects; pipeline Owner/Admin only.
-- Isolated fixtures only, every change names exact fixture ids; one stored-object row with an exact made-up path and no file behind it. The final RESULT exception rolls everything back. Expect fails={}.
-- Run through the privileged database query tool; sandbox psql cannot execute these helpers.
-- Each check: label | user (blank = privileged) | SQL | ok, n=<count>, rows=<affected> or err:<text>. {ts:<person>} becomes that person's timesheet id.
-- People: u owner, r resource manager with commercial access, w employee, wi login whose person record is inactive, x login with no person record,
-- ex person with no login, o owner of another business (t2). Projects p1, p2 in t; q1 in t2. w is booked on p1 and p2, r on p1, before anyone is assigned.
do $$
declare
 ids jsonb := '{"t":"00000000-0000-0000-0000-00000000d101","t2":"00000000-0000-0000-0000-00000000d102",
  "u":"10000000-0000-0000-0000-00000000d101","r":"10000000-0000-0000-0000-00000000d102","w":"10000000-0000-0000-0000-00000000d103","wi":"10000000-0000-0000-0000-00000000d104",
  "x":"10000000-0000-0000-0000-00000000d105","o":"10000000-0000-0000-0000-00000000d106",
  "eo":"20000000-0000-0000-0000-00000000d101","er":"20000000-0000-0000-0000-00000000d102","ew":"20000000-0000-0000-0000-00000000d103","ei":"20000000-0000-0000-0000-00000000d104",
  "ex":"20000000-0000-0000-0000-00000000d105","e2":"20000000-0000-0000-0000-00000000d106",
  "c":"30000000-0000-0000-0000-00000000d101","c2":"30000000-0000-0000-0000-00000000d102",
  "p1":"40000000-0000-0000-0000-00000000d101","p2":"40000000-0000-0000-0000-00000000d102","q1":"40000000-0000-0000-0000-00000000d103",
  "a1":"50000000-0000-0000-0000-00000000d101","a2":"50000000-0000-0000-0000-00000000d102","a3":"50000000-0000-0000-0000-00000000d103","a4":"50000000-0000-0000-0000-00000000d104",
  "op":"60000000-0000-0000-0000-00000000d101","rq":"60000000-0000-0000-0000-00000000d102",
  "a5":"50000000-0000-0000-0000-00000000d105","f1":"70000000-0000-0000-0000-00000000d101","pn":"80000000-0000-0000-0000-00000000d101",
  "s2":"90000000-0000-0000-0000-00000000d101","x2":"a0000000-0000-0000-0000-00000000d101"}';
 spec text[]; k text; q text; n bigint; passes int := 0; fails text[] := '{}'; sr record;
 specs text[] := array[
 ['setup tenants','',$q$insert into tenants(id,business_name,display_name,project_prefix,is_demo) values('{t}','Access SQL acceptance','Access SQL','ASQ',true),('{t2}','Access SQL other','Access other','ASO',true)$q$,'ok'],
 ['setup modules','',$q$update tenant_modules set enabled=true where tenant_id in('{t}','{t2}') and module_id in('clients_projects','resource_planning','timesheets','commercial')$q$,'ok'],
 ['setup members','',$q$insert into tenant_memberships(tenant_id,user_id,email,role,status,commercial_access) values('{t}','{u}','owner@asq.test','owner_admin','active',true),('{t}','{r}','rm@asq.test','resource_manager','active',true),('{t}','{w}','emp@asq.test','employee','active',false),('{t}','{wi}','inactive@asq.test','employee','active',false),('{t}','{x}','nolink@asq.test','employee','active',false),('{t2}','{o}','owner@aso.test','owner_admin','active',true)$q$,'ok'],
 ['setup people','',$q$insert into employees(id,tenant_id,full_name,user_id) values('{eo}','{t}','Access Owner','{u}'),('{er}','{t}','Access Manager','{r}'),('{ew}','{t}','Access Employee','{w}'),('{ei}','{t}','Access Leaver','{wi}'),('{ex}','{t}','Access No Login',null),('{e2}','{t2}','Other Owner','{o}')$q$,'ok'],
 ['setup clients','',$q$insert into clients(id,tenant_id,name) values('{c}','{t}','Access Client'),('{c2}','{t2}','Other Client')$q$,'ok'],
 ['setup projects','',$q$insert into projects(id,tenant_id,name,client_id,status,start_date,planned_finish_date) values('{p1}','{t}','Access project one','{c}','active','2026-01-05','2028-06-01'),('{p2}','{t}','Access project two','{c}','active','2026-01-05','2028-06-01'),('{q1}','{t2}','Other project','{c2}','active','2026-01-05','2028-06-01')$q$,'ok'],
 ['setup bookings made before anyone is assigned','',$q$insert into allocations(id,tenant_id,employee_id,project_id,allocation_date,hours,note) values('{a1}','{t}','{ew}','{p1}','{wk}',6,'Historic note'),('{a2}','{t}','{ew}','{p2}','{wk1}',4,null),('{a3}','{t}','{er}','{p1}','{wk}',3,null)$q$,'ok'],
 ['setup fee and budget hours','',$q$insert into project_commercials(project_id,tenant_id,agreed_fee,budget_hours) values('{p1}','{t}',5000,100)$q$,'ok'],
 ['setup an enquiry','',$q$insert into opportunities(id,tenant_id,request_id,client_id,title) values('{op}','{t}','{rq}','{c}','Access enquiry')$q$,'ok'],
 ['the leaver is inactive','',$q$update employees set active=false where id='{ei}' and tenant_id='{t}'$q$,'ok'],
 ['setup last week''s booking on project two','',$q$insert into allocations(id,tenant_id,employee_id,project_id,allocation_date,hours) values('{a5}','{t}','{ew}','{p2}','{wkp}',5)$q$,'ok'],
 ['setup the manager as the employee''s line manager for timesheets','',$q$insert into line_managers(tenant_id,employee_id,manager_employee_id,approve_leave,approve_timesheets) values('{t}','{ew}','{er}',false,true)$q$,'ok'],
 ['setup last week''s timesheet','',$q$insert into timesheets(id,tenant_id,employee_id,week_start) values('{s2}','{t}','{ew}','{wkp}')$q$,'ok'],
 ['setup its line on project two','',$q$insert into timesheet_lines(tenant_id,timesheet_id,work_date,kind,project_id,internal_category,actual_hours,private_note,client_narrative) values('{t}','{s2}','{wkp}','project_chargeable','{p2}',null,5,'','Hidden narrative')$q$,'ok'],
 ['setup: it was submitted before access was restricted','',$q$update timesheets set status='submitted',submitted_at=now() where id='{s2}' and tenant_id='{t}'$q$,'rows=1'],
 ['setup a submitted expense on project two','',$q$insert into expenses(id,tenant_id,employee_id,expense_date,project_id,category,details,cost_amount,status,submitted_at) values('{x2}','{t}','{ew}','{wkp}','{p2}','travel','Hidden trip',12,'submitted',now())$q$,'ok'],
 ['setup the documents module','',$q$update tenant_modules set enabled=true where tenant_id='{t}' and module_id='documents'$q$,'ok'],
 ['setup the documents module on project one','',$q$insert into project_modules(tenant_id,project_id,module_id,enabled) values('{t}','{p1}','documents',true) on conflict (project_id,module_id) do update set enabled=true$q$,'ok'],
 ['setup a file record on project one','',$q$insert into project_files(id,tenant_id,project_id,module_id,title) values('{f1}','{t}','{p1}','documents','Access file')$q$,'ok'],
 ['setup its stored object (a row only, no file)','',$q$insert into storage.objects(bucket_id,name) values('project-files','{t}/{p1}/documents/{f1}/v1.pdf')$q$,'ok'],
 ['setup a project number for project one','',$q$insert into project_numbers(id,tenant_id,number,year2,sector,service,reference,source,project_id) values('{pn}','{t}',9101,26,'BUI','TND','ASQ-26-9101-BUI-TND','historic','{p1}')$q$,'ok'],
 ['setup a fee history entry','',$q$insert into audit_log(tenant_id,category,action,record_table,record_id) values('{t}','commercial','update','project_commercials','{p1}')$q$,'ok'],
 ['nobody is on a project team to start with','',$q$select count(*) from project_team where tenant_id='{t}'$q$,'n=0'],

 -- Before assignment
 ['Owner/Admin sees every project','u',$q$select count(*) from projects where tenant_id='{t}'$q$,'n=2'],
 ['booked employee sees no project','w',$q$select count(*) from projects where tenant_id='{t}'$q$,'n=0'],
 ['booked employee cannot open a project by its id','w',$q$select count(*) from projects where id='{p1}'$q$,'n=0'],
 ['booked manager sees no project','r',$q$select count(*) from projects where tenant_id='{t}'$q$,'n=0'],
 ['manager gets no client names for projects','r',$q$select count(*) from my_project_client_names('{t}')$q$,'n=0'],
 ['booked employee gets no client names','w',$q$select count(*) from my_project_client_names('{t}')$q$,'n=0'],
 ['Owner/Admin gets client names','u',$q$select count(*) from my_project_client_names('{t}')$q$,'n=2'],
 ['manager sees no project team','r',$q$select count(*) from project_team where tenant_id='{t}'$q$,'n=0'],
 ['Owner/Admin sees every booking','u',$q$select count(*) from allocations where tenant_id='{t}'$q$,'n=4'],
 ['manager sees only their own booking','r',$q$select count(*) from allocations where tenant_id='{t}'$q$,'n=1'],
 ['manager gets other bookings as totals only','r',$q$select count(*) from planner_hidden_bookings('{t}','{wk}','{wk6}')$q$,'n=2'],
 ['those totals carry the hours','r',$q$select sum(hours)::int from planner_hidden_bookings('{t}','{wk}','{wk6}')$q$,'n=10'],
 ['employee keeps their own bookings','w',$q$select count(*) from allocations where tenant_id='{t}'$q$,'n=3'],
 ['employee gets no hidden totals','w',$q$select count(*) from planner_hidden_bookings('{t}','{wk}','{wk6}')$q$,'n=0'],
 ['manager cannot book work on an unassigned project','r',$q$insert into allocations(tenant_id,employee_id,project_id,allocation_date,hours) values('{t}','{ew}','{p1}','{wk2}',2)$q$,'err:row-level security'],
 ['manager cannot change a booking on an unassigned project','r',$q$update allocations set hours=1 where id='{a1}' and tenant_id='{t}'$q$,'rows=0'],
 ['manager cannot remove a booking on an unassigned project','r',$q$delete from allocations where id='{a1}' and tenant_id='{t}'$q$,'rows=0'],
 ['manager cannot change an unassigned project','r',$q$update projects set name='Changed' where id='{p1}' and tenant_id='{t}'$q$,'rows=0'],
 ['manager cannot create a project','r',$q$insert into projects(tenant_id,name,client_id,status) values('{t}','Manager project','{c}','draft')$q$,'err:row-level security'],
 ['employee cannot create a project','w',$q$insert into projects(tenant_id,name,client_id,status) values('{t}','Employee project','{c}','draft')$q$,'err:row-level security'],
 ['manager with commercial access sees no fees','r',$q$select count(*) from project_commercials where tenant_id='{t}'$q$,'n=0'],
 ['Owner/Admin sees fees','u',$q$select count(*) from project_commercials where tenant_id='{t}'$q$,'n=1'],
 ['manager with commercial access gets no project hours','r',$q$select count(*) from project_hours_review('{t}')$q$,'n=0'],
 ['manager cannot ask for an unassigned project''s hours','r',$q$select count(*) from project_hours_review('{t}','{p1}')$q$,'err:NOT_AUTHORISED'],
 ['manager with commercial access sees no enquiries','r',$q$select count(*) from opportunities where tenant_id='{t}'$q$,'n=0'],
 ['manager with commercial access gets no workload forecast','r',$q$select workload_forecast('{t}')$q$,'err:NOT_AUTHORISED'],
 ['Owner/Admin sees the enquiry','u',$q$select count(*) from opportunities where tenant_id='{t}'$q$,'n=1'],
 ['employee opens a draft timesheet','w',$q$select open_timesheet('{t}','{wk}',true)$q$,'ok'],
 ['bookings on unassigned projects are not pulled into it','',$q$select count(*) from timesheet_lines where tenant_id='{t}' and timesheet_id='{ts:{ew}}'$q$,'n=0'],
 ['booked employee cannot record time on an unassigned project','w',$q$select save_timesheet('{ts:{ew}}',(select version from timesheets where id='{ts:{ew}}'),jsonb_build_array(jsonb_build_object('work_date','{wk}','kind','project_chargeable','project_id','{p1}','actual_hours',2,'client_narrative','x')))$q$,'err:PROJECT_NOT_YOURS'],
 ['booked employee cannot record an expense on an unassigned project','w',$q$select save_expense('{t}',null,null,jsonb_build_object('expense_date','{wk}','project_id','{p1}','category','travel','details','Taxi','paid_by','employee','cost_amount',10))$q$,'err:PROJECT_NOT_YOURS'],
 ['manager cannot record an expense on an unassigned project','r',$q$select save_expense('{t}',null,null,jsonb_build_object('expense_date','{wk}','project_id','{p1}','category','travel','details','Taxi','paid_by','employee','cost_amount',10))$q$,'err:PROJECT_NOT_YOURS'],

 -- Before assignment: files, numbers, fee history, hidden totals and the person's own CV
 ['hidden totals name no project','r',$q$select count(*) from planner_hidden_bookings('{t}','{wk}','{wk6}') h where to_jsonb(h)::text ~ '{p1}|{p2}|Access project'$q$,'n=0'],
 ['booked employee sees no file record','w',$q$select count(*) from project_files where id='{f1}'$q$,'n=0'],
 ['booked employee cannot read the stored file','w',$q$select count(*) from storage.objects where bucket_id='project-files' and name='{t}/{p1}/documents/{f1}/v1.pdf'$q$,'n=0'],
 ['booked manager cannot read the stored file','r',$q$select count(*) from storage.objects where bucket_id='project-files' and name='{t}/{p1}/documents/{f1}/v1.pdf'$q$,'n=0'],
 ['Owner/Admin can read the stored file','u',$q$select count(*) from storage.objects where bucket_id='project-files' and name='{t}/{p1}/documents/{f1}/v1.pdf'$q$,'n=1'],
 ['booked employee cannot upload to the project','w',$q$insert into storage.objects(bucket_id,name) values('project-files','{t}/{p1}/documents/{f1}/v2.pdf')$q$,'err:row-level security'],
 ['Owner/Admin reads the number register','u',$q$select count(*) from project_numbers where tenant_id='{t}'$q$,'n=1'],
 ['manager with commercial access gets no number register','r',$q$select count(*) from project_numbers where tenant_id='{t}'$q$,'n=0'],
 ['employee gets no number register','w',$q$select count(*) from project_numbers where tenant_id='{t}'$q$,'n=0'],
 ['Owner/Admin reads the fee history','u',$q$select (count(*)>0)::int from audit_log where tenant_id='{t}' and category='commercial'$q$,'n=1'],
 ['manager with commercial access gets no fee history','r',$q$select count(*) from audit_log where tenant_id='{t}'$q$,'n=0'],
 ['employee gets no fee history','w',$q$select count(*) from audit_log where tenant_id='{t}'$q$,'n=0'],
 ['own CV lists no project before assignment','w',$q$select jsonb_array_length(employee_cv_source('{t}','{ew}')->'projects')$q$,'n=0'],
 ['own CV carries no project name, client or id','w',$q$select (employee_cv_source('{t}','{ew}')::text ~ 'Access project|Access Client|0000d101|0000d102')::int$q$,'n=0'],
 ['Owner/Admin preparing that CV still gets both projects','u',$q$select jsonb_array_length(employee_cv_source('{t}','{ew}')->'projects')$q$,'n=2'],
 ['manager cannot prepare someone else''s CV','r',$q$select employee_cv_source('{t}','{ew}')$q$,'err:NOT_AUTHORISED'],

 -- Who may assign
 ['employee cannot add themselves','w',$q$insert into project_team(tenant_id,project_id,employee_id,project_role) values('{t}','{p1}','{ew}','project_admin')$q$,'err:row-level security'],
 ['manager cannot add themselves','r',$q$insert into project_team(tenant_id,project_id,employee_id,project_role) values('{t}','{p1}','{er}','project_admin')$q$,'err:row-level security'],
 ['manager cannot add someone else','r',$q$insert into project_team(tenant_id,project_id,employee_id,project_role) values('{t}','{p1}','{ew}','member')$q$,'err:row-level security'],
 ['another business cannot add anyone','o',$q$insert into project_team(tenant_id,project_id,employee_id,project_role) values('{t}','{p1}','{ew}','member')$q$,'err:row-level security'],
 ['signed-out callers cannot add anyone','anon',$q$insert into project_team(tenant_id,project_id,employee_id,project_role) values('{t}','{p1}','{ew}','member')$q$,'err:'],
 ['Owner/Admin cannot add a person with no login','u',$q$insert into project_team(tenant_id,project_id,employee_id,project_role) values('{t}','{p1}','{ex}','member')$q$,'err:PROJECT_ACCESS_PERSON'],
 ['Owner/Admin cannot add an inactive person','u',$q$insert into project_team(tenant_id,project_id,employee_id,project_role) values('{t}','{p1}','{ei}','member')$q$,'err:PROJECT_ACCESS_PERSON'],
 ['Owner/Admin cannot add another business''s person','u',$q$insert into project_team(tenant_id,project_id,employee_id,project_role) values('{t}','{p1}','{e2}','member')$q$,'err:'],
 ['Owner/Admin adds the employee as a viewer','u',$q$insert into project_team(tenant_id,project_id,employee_id,project_role) values('{t}','{p1}','{ew}','viewer')$q$,'rows=1'],
 ['Owner/Admin adds the manager','u',$q$insert into project_team(tenant_id,project_id,employee_id,project_role) values('{t}','{p1}','{er}','member')$q$,'rows=1'],

 -- After assignment
 ['employee now sees the assigned project only','w',$q$select count(*) from projects where tenant_id='{t}'$q$,'n=1'],
 ['the other booked project stays hidden','w',$q$select count(*) from projects where id='{p2}'$q$,'n=0'],
 ['employee gets its client name','w',$q$select count(*) from my_project_client_names('{t}')$q$,'n=1'],
 ['employee sees who is on the team','w',$q$select count(*) from project_team where tenant_id='{t}' and project_id='{p1}'$q$,'n=2'],
 ['manager now sees the assigned project only','r',$q$select count(*) from projects where tenant_id='{t}'$q$,'n=1'],
 ['manager sees bookings on the assigned project','r',$q$select count(*) from allocations where tenant_id='{t}'$q$,'n=2'],
 ['the other project''s booking stays a total','r',$q$select count(*) from planner_hidden_bookings('{t}','{wk}','{wk6}')$q$,'n=1'],
 ['manager can book work on the assigned project','r',$q$insert into allocations(id,tenant_id,employee_id,project_id,allocation_date,hours) values('{a4}','{t}','{ew}','{p1}','{wk2}',2)$q$,'rows=1'],
 ['manager still cannot book work on the other project','r',$q$insert into allocations(tenant_id,employee_id,project_id,allocation_date,hours) values('{t}','{ew}','{p2}','{wk2}',2)$q$,'err:row-level security'],
 ['manager cannot move a booking to the other project','r',$q$update allocations set project_id='{p2}' where id='{a4}' and tenant_id='{t}'$q$,'err:row-level security'],
 ['manager keeps their duties on the assigned project','r',$q$update projects set scope='Agreed scope' where id='{p1}' and tenant_id='{t}'$q$,'rows=1'],
 ['a viewer cannot change the project','w',$q$update projects set scope='Viewer scope' where id='{p1}' and tenant_id='{t}'$q$,'rows=0'],
 ['manager with commercial access sees the assigned project''s fee only','r',$q$select count(*) from project_commercials where tenant_id='{t}'$q$,'n=1'],
 ['manager gets the assigned project''s hours','r',$q$select count(*) from project_hours_review('{t}','{p1}')$q$,'n=1'],
 ['manager still sees no enquiries','r',$q$select count(*) from opportunities where tenant_id='{t}'$q$,'n=0'],
 ['manager still cannot change the team','r',$q$update project_team set project_role='project_admin' where tenant_id='{t}' and project_id='{p1}' and employee_id='{er}'$q$,'rows=0'],
 ['a viewer cannot add themselves to the other project','w',$q$insert into project_team(tenant_id,project_id,employee_id,project_role) values('{t}','{p2}','{ew}','member')$q$,'err:row-level security'],
 ['employee records time on the assigned project','w',$q$select save_timesheet('{ts:{ew}}',(select version from timesheets where id='{ts:{ew}}'),jsonb_build_array(jsonb_build_object('work_date','{wk}','kind','project_chargeable','project_id','{p1}','actual_hours',2,'client_narrative','x')))$q$,'ok'],
 ['employee still cannot record time on the other booked project','w',$q$select save_timesheet('{ts:{ew}}',(select version from timesheets where id='{ts:{ew}}'),jsonb_build_array(jsonb_build_object('work_date','{wk1}','kind','project_chargeable','project_id','{p2}','actual_hours',2,'client_narrative','x')))$q$,'err:PROJECT_NOT_YOURS'],
 ['employee records an expense on the assigned project','w',$q$select save_expense('{t}',null,null,jsonb_build_object('expense_date','{wk}','project_id','{p1}','category','travel','details','Taxi','paid_by','employee','cost_amount',10))$q$,'ok'],

 ['viewer can read the stored file','w',$q$select count(*) from storage.objects where bucket_id='project-files' and name='{t}/{p1}/documents/{f1}/v1.pdf'$q$,'n=1'],
 ['viewer sees the file record','w',$q$select count(*) from project_files where id='{f1}'$q$,'n=1'],
 ['viewer still cannot upload','w',$q$insert into storage.objects(bucket_id,name) values('project-files','{t}/{p1}/documents/{f1}/v2.pdf')$q$,'err:row-level security'],
 ['assigned manager can read the stored file','r',$q$select count(*) from storage.objects where bucket_id='project-files' and name='{t}/{p1}/documents/{f1}/v1.pdf'$q$,'n=1'],
 ['assigned manager still gets no number register','r',$q$select count(*) from project_numbers where tenant_id='{t}'$q$,'n=0'],
 ['assigned manager still gets no fee history','r',$q$select count(*) from audit_log where tenant_id='{t}'$q$,'n=0'],
 ['own CV now lists the assigned project only','w',$q$select jsonb_array_length(employee_cv_source('{t}','{ew}')->'projects')$q$,'n=1'],
 ['own CV does not name the other project','w',$q$select (employee_cv_source('{t}','{ew}')::text ~ 'Access project two|0000d102')::int$q$,'n=0'],
 ['line manager sees the timesheet to approve','r',$q$select count(*) from jsonb_array_elements(approval_inbox('{t}')->'timesheets') s where s->>'id'='{s2}'$q$,'n=1'],
 ['its unshared project is not named and its description is withheld','r',$q$select count(*) from jsonb_array_elements(approval_inbox('{t}')->'timesheets') s, jsonb_array_elements(s->'lines') l where s->>'id'='{s2}' and l->>'project'='Project not open to you' and l->>'client_narrative'='' and (l->>'actual_hours')::numeric=5$q$,'n=1'],
 ['nothing in the approver''s list names project two','r',$q$select (approval_inbox('{t}')::text ~ 'Access project two|Hidden narrative|0000d102')::int$q$,'n=0'],
 ['Owner/Admin approver sees the project and description','u',$q$select count(*) from jsonb_array_elements(approval_inbox('{t}')->'timesheets') s, jsonb_array_elements(s->'lines') l where s->>'id'='{s2}' and l->>'project' like '%Access project two' and l->>'client_narrative'='Hidden narrative'$q$,'n=1'],
 ['line manager sees the expense without its project','r',$q$select count(*) from jsonb_array_elements(expense_inbox('{t}')) x where x->>'id'='{x2}' and x->>'project'='Project not open to you'$q$,'n=1'],
 ['nothing in the approver''s expenses names project two','r',$q$select (expense_inbox('{t}')::text ~ 'Access project two|0000d102')::int$q$,'n=0'],
 ['Owner/Admin approver sees the expense project','u',$q$select count(*) from jsonb_array_elements(expense_inbox('{t}')) x where x->>'id'='{x2}' and x->>'project' like '%Access project two'$q$,'n=1'],

 -- After removal
 ['manager cannot remove the employee','r',$q$delete from project_team where tenant_id='{t}' and project_id='{p1}' and employee_id='{ew}'$q$,'rows=0'],
 ['employee cannot remove the manager','w',$q$delete from project_team where tenant_id='{t}' and project_id='{p1}' and employee_id='{er}'$q$,'rows=0'],
 ['Owner/Admin removes the employee','u',$q$delete from project_team where tenant_id='{t}' and project_id='{p1}' and employee_id='{ew}'$q$,'rows=1'],
 ['employee no longer sees the project','w',$q$select count(*) from projects where tenant_id='{t}'$q$,'n=0'],
 ['employee no longer gets its client name','w',$q$select count(*) from my_project_client_names('{t}')$q$,'n=0'],
 ['employee keeps their own bookings','w',$q$select count(*) from allocations where tenant_id='{t}'$q$,'n=4'],
 ['the recorded time is kept','',$q$select count(*) from timesheet_lines where tenant_id='{t}' and timesheet_id='{ts:{ew}}' and project_id='{p1}' and actual_hours=2$q$,'n=1'],
 ['the earlier booking and its note are kept','',$q$select count(*) from allocations where id='{a1}' and tenant_id='{t}' and hours=6 and note='Historic note'$q$,'n=1'],
 ['employee cannot record more time on it','w',$q$select save_timesheet('{ts:{ew}}',(select version from timesheets where id='{ts:{ew}}'),jsonb_build_array(jsonb_build_object('work_date','{wk2}','kind','project_chargeable','project_id','{p1}','actual_hours',1,'client_narrative','x')))$q$,'err:PROJECT_NOT_YOURS'],
 ['employee cannot add hours to the line already there','w',$q$select save_timesheet('{ts:{ew}}',(select version from timesheets where id='{ts:{ew}}'),jsonb_build_array(jsonb_build_object('id',(select id from timesheet_lines where timesheet_id='{ts:{ew}}' and project_id='{p1}'),'work_date','{wk}','kind','project_chargeable','project_id','{p1}','actual_hours',3,'client_narrative','x')))$q$,'err:PROJECT_NOT_YOURS'],
 ['employee cannot reword the line already there','w',$q$select save_timesheet('{ts:{ew}}',(select version from timesheets where id='{ts:{ew}}'),jsonb_build_array(jsonb_build_object('id',(select id from timesheet_lines where timesheet_id='{ts:{ew}}' and project_id='{p1}'),'work_date','{wk}','kind','project_chargeable','project_id','{p1}','actual_hours',2,'client_narrative','changed')))$q$,'err:PROJECT_NOT_YOURS'],
 ['employee can save it unchanged','w',$q$select save_timesheet('{ts:{ew}}',(select version from timesheets where id='{ts:{ew}}'),jsonb_build_array(jsonb_build_object('id',(select id from timesheet_lines where timesheet_id='{ts:{ew}}' and project_id='{p1}'),'work_date','{wk}','kind','project_chargeable','project_id','{p1}','actual_hours',2,'client_narrative','x')))$q$,'ok'],
 ['employee cannot submit hours on the project','w',$q$select submit_timesheet('{ts:{ew}}',(select version from timesheets where id='{ts:{ew}}'))$q$,'err:PROJECT_NOT_YOURS'],
 ['employee can reduce those hours to nothing','w',$q$select save_timesheet('{ts:{ew}}',(select version from timesheets where id='{ts:{ew}}'),jsonb_build_array(jsonb_build_object('id',(select id from timesheet_lines where timesheet_id='{ts:{ew}}' and project_id='{p1}'),'work_date','{wk}','kind','project_chargeable','project_id','{p1}','actual_hours',0,'client_narrative','x')))$q$,'ok'],
 ['the line itself is kept','',$q$select count(*) from timesheet_lines where tenant_id='{t}' and timesheet_id='{ts:{ew}}' and project_id='{p1}' and actual_hours=0$q$,'n=1'],
 ['employee cannot change the expense already on the project','w',$q$select save_expense('{t}',(select id from expenses where tenant_id='{t}' and employee_id='{ew}' and project_id='{p1}'),(select version from expenses where tenant_id='{t}' and employee_id='{ew}' and project_id='{p1}'),jsonb_build_object('expense_date','{wk}','project_id','{p1}','category','travel','details','Taxi','paid_by','employee','cost_amount',99))$q$,'err:PROJECT_NOT_YOURS'],
 ['employee cannot submit that expense','w',$q$select move_expense('{t}',(select id from expenses where tenant_id='{t}' and employee_id='{ew}' and project_id='{p1}'),(select version from expenses where tenant_id='{t}' and employee_id='{ew}' and project_id='{p1}'),'submit')$q$,'err:PROJECT_NOT_YOURS'],
 ['the expense is kept as it was','',$q$select count(*) from expenses where tenant_id='{t}' and employee_id='{ew}' and project_id='{p1}' and cost_amount=10 and status='draft'$q$,'n=1'],
 ['employee can no longer read the stored file','w',$q$select count(*) from storage.objects where bucket_id='project-files' and name='{t}/{p1}/documents/{f1}/v1.pdf'$q$,'n=0'],
 ['employee no longer sees the file record','w',$q$select count(*) from project_files where id='{f1}'$q$,'n=0'],
 ['own CV lists no project again','w',$q$select jsonb_array_length(employee_cv_source('{t}','{ew}')->'projects')$q$,'n=0'],
 ['own CV again carries no project name, client or id','w',$q$select (employee_cv_source('{t}','{ew}')::text ~ 'Access project|Access Client|0000d101|0000d102')::int$q$,'n=0'],
 ['Owner/Admin still gets both projects for that CV','u',$q$select jsonb_array_length(employee_cv_source('{t}','{ew}')->'projects')$q$,'n=2'],
 ['the past booking behind the CV is kept','',$q$select count(*) from allocations where id='{a5}' and tenant_id='{t}' and hours=5$q$,'n=1'],
 ['the manager''s record becomes inactive','',$q$update employees set active=false where id='{er}' and tenant_id='{t}'$q$,'ok'],
 ['an inactive manager sees no project although still on the team','r',$q$select count(*) from projects where tenant_id='{t}'$q$,'n=0'],
 ['their team membership was not deleted','',$q$select count(*) from project_team where tenant_id='{t}' and project_id='{p1}' and employee_id='{er}'$q$,'n=1'],

 -- Other callers
 ['a login with no person record sees no project','x',$q$select count(*) from projects where tenant_id='{t}'$q$,'n=0'],
 ['another business sees none of these projects','o',$q$select count(*) from projects where tenant_id='{t}'$q$,'n=0'],
 ['another business sees only its own project','o',$q$select count(*) from projects$q$,'n=1'],
 ['another business gets no bookings','o',$q$select count(*) from allocations where tenant_id='{t}'$q$,'n=0'],
 ['another business gets no hidden totals','o',$q$select count(*) from planner_hidden_bookings('{t}','{wk}','{wk6}')$q$,'n=0'],
 ['another business gets no client names','o',$q$select count(*) from my_project_client_names('{t}')$q$,'n=0'],
 ['signed-out callers get no hidden totals','anon',$q$select count(*) from planner_hidden_bookings('{t}','{wk}','{wk6}')$q$,'err:permission denied'],
 ['an inactive manager can no longer read the stored file','r',$q$select count(*) from storage.objects where bucket_id='project-files' and name='{t}/{p1}/documents/{f1}/v1.pdf'$q$,'n=0'],
 ['an inactive line manager gets no approvals','r',$q$select count(*) from jsonb_array_elements(approval_inbox('{t}')->'timesheets')$q$,'n=0'],
 ['another business cannot read the stored file','o',$q$select count(*) from storage.objects where bucket_id='project-files' and name='{t}/{p1}/documents/{f1}/v1.pdf'$q$,'n=0'],
 ['another business gets no number register','o',$q$select count(*) from project_numbers where tenant_id='{t}'$q$,'n=0'],
 ['another business gets no fee history','o',$q$select count(*) from audit_log where tenant_id='{t}'$q$,'n=0'],
 ['another business cannot prepare the CV','o',$q$select employee_cv_source('{t}','{ew}')$q$,'err:NOT_AUTHORISED'],
 ['a login with no person record cannot read the stored file','x',$q$select count(*) from storage.objects where bucket_id='project-files' and name='{t}/{p1}/documents/{f1}/v1.pdf'$q$,'n=0'],
 ['Owner/Admin still sees everything','u',$q$select count(*) from projects where tenant_id='{t}'$q$,'n=2'],
 ['no team membership was created for anyone automatically','',$q$select count(*) from project_team where tenant_id in('{t}','{t2}')$q$,'n=1']
 ];
begin
 ids := ids || jsonb_build_object('wk', date_trunc('week', current_date)::date::text, 'wk1', (date_trunc('week', current_date)::date + 1)::text, 'wk2', (date_trunc('week', current_date)::date + 2)::text, 'wk6', (date_trunc('week', current_date)::date + 6)::text, 'wkp', (date_trunc('week', current_date)::date - 7)::text);
 foreach spec slice 1 in array specs loop
  q := spec[3];
  for k in select jsonb_object_keys(ids) loop q := replace(q, '{' || k || '}', ids->>k); end loop;
  begin
   execute 'reset role';
   perform set_config('request.jwt.claims','',true);
   for sr in select s.employee_id, s.id from timesheets s where s.tenant_id = (ids->>'t')::uuid order by s.week_start desc loop
    q := replace(q, '{ts:' || sr.employee_id || '}', sr.id::text);
   end loop;
   if spec[2] = '' then null;
   elsif spec[2] = 'anon' then
    perform set_config('request.jwt.claims','{"role":"anon"}',true);
    execute 'set local role anon';
   else
    perform set_config('request.jwt.claims',json_build_object('sub',ids->>spec[2],'role','authenticated')::text,true);
    execute 'set local role authenticated';
   end if;
   if spec[4] like 'n=%' then
    execute q into n;
    if n = substr(spec[4],3)::bigint then passes := passes + 1; else fails := fails || (spec[1] || ' (got ' || n || ')'); end if;
   else
    execute q; get diagnostics n = row_count;
    if spec[4] = 'ok' then passes := passes + 1;
    elsif spec[4] like 'rows=%' then
     if n = substr(spec[4],6)::bigint then passes := passes + 1; else fails := fails || (spec[1] || ' (rows ' || n || ')'); end if;
    else fails := fails || (spec[1] || ' (was allowed)');
    end if;
   end if;
  exception when others then
   if spec[4] like 'err:%' and sqlerrm ilike '%' || substr(spec[4],5) || '%' then passes := passes + 1;
   else fails := fails || (spec[1] || ': ' || left(sqlerrm, 120)); end if;
  end;
 end loop;
 execute 'reset role';
 perform set_config('request.jwt.claims','',true);
 raise exception 'RESULT passes=% fails=%',passes,fails;
end $$;
